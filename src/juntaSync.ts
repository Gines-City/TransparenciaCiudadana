// Hourly update of the Junta de Gobierno Local minutes from the e-office transparency category in
// the instance config (actasJunta): new minutes are downloaded, archived in R2 under junta/<id>,
// read and parsed with src/junta.ts. Minutes loaded from the seed (parsed offline with the same
// code) get their archive copy a few per run; scans wait for their text (OCR, posted to
// /admin/junta/texto by .github/workflows/ocr-junta.yml); older parser versions are re-read from
// the archived copy. KV: "junta" (sessions), "juntaSync" ({count, omitidos}), "juntaStatus".

import I from "@instancia/instancia";
import { expectedCount, listCategory, listedAt, Session, type ListingState } from "./contracts";
import { Cortacircuitos, Descartados, esTransitorio, mensajeDe, type EstadoDescartados } from "./fallos";
import { dateFromTitle, fechaConNumero, isJuntaMinutes, JUNTA_PARSER_VERSION, parseJunta, type SesionJunta } from "./junta";

// copiaFallos: failed attempts to copy the minutes (3 or more: failed, shown as such in the
// footer status line, and tried after the rest).
// A new reading that finds no items where the old one found some is a reading problem, not
// an empty session: the old items stay (with the new version, so it is not tried again).
export function keepItems(old: SesionJunta, fresh: SesionJunta): SesionJunta {
  if (fresh.puntos.length || !old.puntos.length) return fresh;
  console.error(`junta ${old.id}: the new reading has no items; the old ${old.puntos.length} are kept`);
  // Only the items: the attendance and the chair always come from the new reading, so a fix to
  // them (identity numbers once read into names) cannot be undone by an old copy; and a copy
  // flagged for showing identity numbers stays flagged.
  return { ...old, asistentes: fresh.asistentes, presidente: fresh.presidente, dniVisibles: old.dniVisibles || fresh.dniVisibles, version: fresh.version };
}

export type SesionJuntaPublicada = SesionJunta & { enlace: string; titulo: string; copia?: string; ocr?: boolean; copiaFallos?: number };

export const JUNTA_COPY_MAX_FAILURES = 3;

// Once a day (hourly until 2026-12-17), so a day's worth per run.
const NEW_PER_RUN = 20;
const COPIES_PER_RUN = 100;
// Re-reading after a parser change: from the OCR text (a KV read and a ~3 ms parse) or from the
// archived PDF (an R2 read and ~70 ms of text extraction, measured locally). At 4 an hour a parser
// change took four days to reach every session, and the next change started it over.
const REPARSE_OCR_PER_RUN = 300;
const REPARSE_PDF_PER_RUN = 100;
const RUN_BUDGET_MS = 300_000;

type Deps = {
  userAgent: string;
  fetchDocumentDetails: (link: string) => Promise<{ title: string; html: string; pdfUrl: string | null; cookie: string | null; problem?: string }>;
  downloadDocument: (url: string, referer: string, cookie: string | null) => Promise<
    { ok: false; problem: string } | { ok: true; isPdf: boolean; buffer: ArrayBuffer | null; type: string; filename: string | null; size: number; stream: ReadableStream | null }
  >;
  archive: (base: string, source: string, html: string, download: any, fields: Record<string, unknown>) => Promise<{ estado: string; clave?: string }>;
  extractPdfText: (buffer: ArrayBuffer, limits?: { pages?: number; chars?: number }) => Promise<string>;
  readArchive?: (key: string) => Promise<ArrayBuffer | null>;
  // Natural persons who won contracts: never named in extracts.
  hide: () => Promise<string[]>;
  // OCR text for scans, posted by the OCR workflow (KV "junta-ocr/<id>").
  ocrText?: (id: string) => Promise<string | null>;
};

let memo: { at: number; data: SesionJuntaPublicada[] } | null = null;

// Pages use a five-minute in-memory copy; writers (the sync, the OCR intake) read fresh.
export async function loadJunta(kv: KVNamespace, fresh = false): Promise<SesionJuntaPublicada[]> {
  if (!fresh && memo && Date.now() - memo.at < 300000) return memo.data;
  const raw = await kv.get("junta");
  let data: SesionJuntaPublicada[] = [];
  try {
    const parsed = raw ? JSON.parse(raw) : [];
    data = Array.isArray(parsed) ? parsed : [];
  } catch {
    data = [];
  }
  memo = { at: Date.now(), data };
  return data;
}

// One per date (the same minutes are sometimes published twice); the most complete wins.
export function dedupeJunta(list: SesionJuntaPublicada[]): SesionJuntaPublicada[] {
  const seen = new Map<string, SesionJuntaPublicada>();
  for (const s of list) {
    const key = s.fecha ? `${s.fecha}|${s.numero ?? ""}` : s.id;
    const prev = seen.get(key);
    if (!prev || (prev.escaneada && !s.escaneada) || s.puntos.length > prev.puntos.length) seen.set(key, s);
  }
  return [...seen.values()].sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? ""));
}

export async function saveJunta(kv: KVNamespace, sessions: SesionJuntaPublicada[]) {
  const sorted = sessions.slice().sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? ""));
  await kv.put("junta", JSON.stringify(sorted));
  memo = { at: Date.now(), data: sorted };
}

export async function syncJunta(kv: KVNamespace, deps: Deps, options: { force?: boolean } = {}) {
  const startedAt = new Date().toISOString();
  const started = Date.now();
  if (!I.actasJunta) return { lastRun: startedAt, skipped: "no actasJunta in the instance config" };
  const sessions = await loadJunta(kv, true);
  const state = (JSON.parse((await kv.get("juntaSync")) ?? "{}") as ListingState & EstadoDescartados) ?? {};
  const omitted = new Descartados(state);
  const sede = new Cortacircuitos();
  const known = new Set(sessions.map((s) => s.id));
  let added = 0;
  let copies = 0;
  let reparsed = 0;
  let reparsedPdf = 0;
  let lastError: string | null = null;
  let count = state.count ?? null;
  let completo = state.completo;
  let hide: string[] | null = null;
  const names = async () => (hide ??= await deps.hide());
  const timeLeft = () => Date.now() - started < RUN_BUDGET_MS;
  try {
    const pendingCopies = sessions.filter((s) => !s.copia).length;
    let listing: Awaited<ReturnType<typeof listCategory>> | null = null;
    for (let attempt = 1; !listing; attempt += 1) {
      try {
        listing = await listCategory(new Session(deps.userAgent), I.actasJunta, expectedCount(state, { force: options.force, pending: pendingCopies > 0 }));
      } catch (error) {
        if (attempt >= 3) throw error;
      }
    }
    count = listing.count;
    const linkOf = (id: string) => listing.links.find((l) => l.endsWith(id));
    // 1. New minutes (newest first): archive, read and parse.
    for (const link of [...listing.links].reverse()) {
      if (added >= NEW_PER_RUN || !timeLeft() || sede.abierto) break;
      const id = link.slice(-36);
      if (known.has(id) || omitted.has(id)) continue;
      // A document that cannot be read now is left for the next run, and never stops the others.
      const failed = (problem: string) => {
        lastError = `${id}: ${problem}`;
        sede.anota(problem);
        omitted.falla(id, problem);
      };
      try {
        const details = await deps.fetchDocumentDetails(link);
        if (!details.pdfUrl) { failed(details.problem ?? "no download link"); continue; }
        const download = await deps.downloadDocument(details.pdfUrl, link, details.cookie);
        if (!download.ok) { failed(download.problem); continue; }
        sede.anota(null);
        if (!download.isPdf || !download.buffer) { omitted.descarta(id); continue; }
        const buffer = download.buffer.slice(0);
        const text = await deps.extractPdfText(download.buffer, { pages: 400, chars: 3_000_000 });
        if (!isJuntaMinutes(text)) { omitted.descarta(id); continue; }
        const record = await deps.archive(`junta/${id}`, link, details.html, { ...download, buffer }, { id, titulo: details.title, enlace: link });
        sessions.push({ ...parseJunta(text, id, details.title, await names()), enlace: link, titulo: details.title, copia: record.clave });
        omitted.leido(id);
        known.add(id);
        added += 1;
      } catch (error) {
        failed(mensajeDe(error));
      }
    }
    completo = listedAt(state, listing, startedAt, omitted.pendientes);
    // 2. Copies of minutes that came from the seed (no parsing). Those that failed before go
    // last, so they do not take each run's time from the rest.
    const uncopied = sessions.filter((s) => !s.copia).sort((a, b) => (a.copiaFallos ?? 0) - (b.copiaFallos ?? 0));
    for (const s of uncopied) {
      if (copies >= COPIES_PER_RUN || !timeLeft() || sede.abierto) break;
      // The e-office out of reach costs the minutes no try.
      const failed = (problem?: string) => {
        sede.anota(problem);
        if (!esTransitorio(problem)) s.copiaFallos = (s.copiaFallos ?? 0) + 1;
      };
      const link = linkOf(s.id) ?? s.enlace;
      const details = await deps.fetchDocumentDetails(link);
      // The seed has no e-office title; scans take their date from it.
      if (details.title) {
        s.titulo = details.title;
        if (!s.fecha) s.fecha = fechaConNumero(dateFromTitle(details.title), s.numero);
      }
      if (!details.pdfUrl) {
        failed(details.problem);
        continue;
      }
      const download = await deps.downloadDocument(details.pdfUrl, link, details.cookie);
      if (!download.ok || !download.isPdf) {
        failed(download.ok ? undefined : download.problem);
        continue;
      }
      sede.anota(null);
      const record = await deps.archive(`junta/${s.id}`, link, details.html, download, { id: s.id, titulo: s.titulo, enlace: link });
      if (record.clave) {
        s.copia = record.clave;
        delete s.copiaFallos;
      } else failed();
      copies += 1;
    }
    // 3. Scans with OCR text waiting, and sessions from an older parser.
    for (const s of sessions) {
      if (reparsed >= REPARSE_OCR_PER_RUN + REPARSE_PDF_PER_RUN || !timeLeft()) break;
      // Scans: read from their OCR text when it arrives, and again from it after a parser
      // change. Never from the PDF: its text layer is missing or garbage (custom-encoded fonts),
      // and parsing it would wipe the items the OCR gave.
      if (s.escaneada || s.ocr) {
        if (!s.escaneada && s.version >= JUNTA_PARSER_VERSION) continue;
        if (reparsed - reparsedPdf >= REPARSE_OCR_PER_RUN) continue;
        const ocr = deps.ocrText ? await deps.ocrText(s.id) : null;
        if (ocr) {
          Object.assign(s, keepItems(s, parseJunta(ocr, s.id, s.titulo, await names())), { ocr: true });
          reparsed += 1;
        }
        continue;
      }
      if (!s.copia || s.version >= JUNTA_PARSER_VERSION || !deps.readArchive || reparsedPdf >= REPARSE_PDF_PER_RUN) continue;
      const buffer = await deps.readArchive(s.copia);
      const text = buffer ? await deps.extractPdfText(buffer, { pages: 400, chars: 3_000_000 }).catch(() => "") : "";
      if (!text) continue;
      Object.assign(s, keepItems(s, parseJunta(text, s.id, s.titulo, await names())));
      reparsed += 1;
      reparsedPdf += 1;
    }
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error);
  }
  await saveJunta(kv, sessions);
  await kv.put("juntaSync", JSON.stringify({ count, completo, ...omitted.estado() }));
  const previous = JSON.parse((await kv.get("juntaStatus")) ?? "null") as { lastRun?: string; lastError?: string | null; failingSince?: string | null } | null;
  const status = {
    lastRun: startedAt,
    listed: count,
    sessions: sessions.length,
    scans: sessions.filter((s) => s.escaneada).length,
    withoutCopy: sessions.filter((s) => !s.copia && (s.copiaFallos ?? 0) < JUNTA_COPY_MAX_FAILURES).length,
    copyFailed: sessions.filter((s) => !s.copia && (s.copiaFallos ?? 0) >= JUNTA_COPY_MAX_FAILURES).length,
    added,
    copies,
    reparsed,
    lastError,
    failingSince: lastError ? (previous?.lastError ? previous.failingSince ?? previous.lastRun ?? startedAt : startedAt) : null
  };
  await kv.put("juntaStatus", JSON.stringify(status));
  return status;
}
