// Weekly update of the Pleno minutes (actas) from the e-office transparency category in the
// instance config (actasPleno): new minutes are downloaded, archived in R2 under actas/<id>,
// read (all pages) and parsed with src/pleno.ts. Parsing a long PDF is CPU-heavy, so a run
// handles a few new minutes, and archives a few copies of minutes loaded from the seed.
// KV: "plenos" (sessions), "plenosSync" ({count, omitidos}), "plenosStatus".

import I from "@instancia/instancia";
import { expectedCount, listCategory, listedAt, Session, type ListingState } from "./contracts";
import { Cortacircuitos, Descartados, mensajeDe, type EstadoDescartados } from "./fallos";
import { completeGroups, isMinutes, PARSER_VERSION, parseSession, type Sesion } from "./pleno";

export type SesionPublicada = Sesion & { enlace: string; titulo: string; copia?: string };

const NEW_PER_RUN = 2;
const COPIES_PER_RUN = 6;
// Sessions parsed by an older parser, re-read from their archived copy (CPU-heavy: a few per run).
const REPARSE_PER_RUN = 18; // daily (3 an hour until 2026-12-17)

type Deps = {
  userAgent: string;
  fetchDocumentDetails: (link: string) => Promise<{ title: string; html: string; pdfUrl: string | null; cookie: string | null; problem?: string }>;
  downloadDocument: (url: string, referer: string, cookie: string | null) => Promise<
    { ok: false; problem: string } | { ok: true; isPdf: boolean; buffer: ArrayBuffer | null; type: string; filename: string | null; size: number; stream: ReadableStream | null }
  >;
  archive: (base: string, source: string, html: string, download: any, fields: Record<string, unknown>) => Promise<{ estado: string; clave?: string }>;
  extractPdfText: (buffer: ArrayBuffer, limits?: { pages?: number; chars?: number }) => Promise<string>;
  readArchive?: (key: string) => Promise<ArrayBuffer | null>;
};

const isStale = (s: SesionPublicada) => Boolean(s.copia) && (s.version ?? 1) < PARSER_VERSION;

async function reparseStale(sessions: SesionPublicada[], deps: Pick<Deps, "extractPdfText" | "readArchive">, perRun = REPARSE_PER_RUN): Promise<number> {
  if (!deps.readArchive) return 0;
  let reparsed = 0;
  for (const s of sessions.filter(isStale).slice(0, perRun)) {
    const buffer = await deps.readArchive(s.copia!);
    const text = buffer ? await deps.extractPdfText(buffer, { pages: 400, chars: 2_000_000 }).catch(() => "") : "";
    // A copy that cannot be read keeps its data, and does not hold up the others.
    if (!text) { s.version = PARSER_VERSION; continue; }
    delete s.sinGrupo;
    delete s.gruposDeducidos;
    Object.assign(s, parseSession(text, s.id, s.titulo));
    reparsed += 1;
  }
  return reparsed;
}

// Hourly between the weekly runs: after a parser change, the stored sessions are parsed again
// from their archived copy, a few at a time, without visiting the e-office. Nothing to do once
// they are all current.
export async function reparsePlenos(kv: KVNamespace, deps: Pick<Deps, "extractPdfText" | "readArchive">, perRun?: number) {
  const sessions = await loadSessions(kv);
  const pending = sessions.filter(isStale).length;
  if (!pending) return { reparsed: 0, pending: 0 };
  const reparsed = await reparseStale(sessions, deps, perRun);
  await kv.put("plenos", JSON.stringify(dedupe(sessions)));
  const left = sessions.filter(isStale).length;
  // For the admin page: how many are still to be read again.
  const status = JSON.parse((await kv.get("plenosStatus")) ?? "{}");
  await kv.put("plenosStatus", JSON.stringify({ ...status, porReleer: left, releido: new Date().toISOString() }));
  return { reparsed, pending: left };
}

export async function loadSessions(kv: KVNamespace): Promise<SesionPublicada[]> {
  const raw = await kv.get("plenos");
  try {
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// The same minutes are sometimes published twice (and as a censored copy): one per date+number.
export function dedupe(list: SesionPublicada[]): SesionPublicada[] {
  const seen = new Map<string, SesionPublicada>();
  for (const s of list) {
    const key = `${s.fecha}|${s.numero}`;
    const prev = seen.get(key);
    if (!prev || (/censurad/i.test(prev.titulo) && !/censurad/i.test(s.titulo))) seen.set(key, s);
  }
  return completeGroups([...seen.values()].sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? "")));
}

export async function syncPlenos(kv: KVNamespace, deps: Deps, options: { force?: boolean } = {}) {
  const startedAt = new Date().toISOString();
  if (!I.actasPleno) return { lastRun: startedAt, skipped: "no actasPleno in the instance config" };
  const sessions = await loadSessions(kv);
  const state = (JSON.parse((await kv.get("plenosSync")) ?? "{}") as ListingState & EstadoDescartados) ?? {};
  const omitted = new Descartados(state);
  const sede = new Cortacircuitos();
  const known = new Set(sessions.map((s) => s.id));
  let added = 0;
  let copies = 0;
  let reparsed = 0;
  let lastError: string | null = null;
  let count = state.count ?? null;
  let completo = state.completo;
  try {
    const pendingCopies = sessions.filter((s) => !s.copia).length;
    // The portal sometimes answers a section click with the wrong page: retry with a fresh session.
    let listing: Awaited<ReturnType<typeof listCategory>> | null = null;
    for (let attempt = 1; !listing; attempt += 1) {
      try {
        listing = await listCategory(new Session(deps.userAgent), I.actasPleno, expectedCount(state, { force: options.force, pending: pendingCopies > 0 }));
      } catch (error) {
        if (attempt >= 3) throw error;
      }
    }
    count = listing.count;
    const linkOf = (id: string) => listing.links.find((l) => l.endsWith(id));
    // 1. New minutes: archive, read and parse.
    for (const link of listing.links) {
      if (added >= NEW_PER_RUN || sede.abierto) break;
      const id = link.slice(-36);
      if (known.has(id) || omitted.has(id)) continue;
      // Minutes that cannot be read now are left for the next run, and never stop the others.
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
        if (!download.isPdf || !download.buffer) { omitted.descarta(id); continue; } // videos, too large
        const buffer = download.buffer.slice(0);
        const text = await deps.extractPdfText(download.buffer, { pages: 400, chars: 2_000_000 });
        const record = await deps.archive(`actas/${id}`, link, details.html, { ...download, buffer }, { id, titulo: details.title, enlace: link });
        if (!text || !isMinutes(text)) { omitted.descarta(id); continue; } // scans, certificates of recordings
        sessions.push({ ...parseSession(text, id, details.title), enlace: link, titulo: details.title, copia: record.clave });
        omitted.leido(id);
        known.add(id);
        added += 1;
      } catch (error) {
        failed(mensajeDe(error));
      }
    }
    completo = listedAt(state, listing, startedAt, omitted.pendientes);
    // 2. Copies of minutes that came from the seed (no parsing).
    for (const s of sessions) {
      if (copies >= COPIES_PER_RUN || sede.abierto) break;
      if (s.copia) continue;
      const link = linkOf(s.id) ?? s.enlace;
      const details = await deps.fetchDocumentDetails(link);
      if (!details.pdfUrl) { sede.anota(details.problem); continue; }
      const download = await deps.downloadDocument(details.pdfUrl, link, details.cookie);
      sede.anota(download.ok ? null : download.problem);
      if (!download.ok || !download.isPdf) continue;
      const record = await deps.archive(`actas/${s.id}`, link, details.html, download, { id: s.id, titulo: s.titulo, enlace: link });
      if (record.clave) s.copia = record.clave;
      copies += 1;
    }
    // 3. Sessions from an older parser: parse their archived copy again.
    reparsed = await reparseStale(sessions, deps);
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error);
  }
  await kv.put("plenos", JSON.stringify(dedupe(sessions)));
  await kv.put("plenosSync", JSON.stringify({ count, completo, ...omitted.estado() }));
  const status = { lastRun: startedAt, listed: count, sessions: dedupe(sessions).length, added, copies, reparsed, porReleer: sessions.filter(isStale).length, lastError };
  await kv.put("plenosStatus", JSON.stringify(status));
  return status;
}
