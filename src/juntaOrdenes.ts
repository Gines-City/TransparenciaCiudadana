// Agendas of the Junta de Gobierno Local (orden del día, the "Anuncio de la convocatoria" the
// mayor signs a day or two before each session), from the e-office transparency category in the
// instance config (ordenesJunta). The minutes come weeks later: the agenda is what the Junta is
// about to decide, or decided and has not published yet. Read in the daily Junta run.
// KV: "juntaOrdenes" (agendas), "juntaOrdenesSync" ({count, completo, omitidos} and the run's
// status: lastRun, lastError, failingSince).
//
// Privacy: the items go through the same redaction as the minutes (src/junta.ts redact): no
// "D./Dª Name" of private individuals, identity numbers, contacts, or natural persons who won
// contracts.

import { Cortacircuitos, Descartados, mensajeDe, type EstadoDescartados } from "./fallos";
import I from "@instancia/instancia";
import { expectedCount, listCategory, listedAt, Session, type ListingState } from "./contracts";
import { redact } from "./junta";
import type { SesionJuntaPublicada } from "./juntaSync";

export const ORDEN_PARSER_VERSION = 1;

export type PuntoOrden = { numero: string; titulo: string; seccion: string | null; expediente: string | null };

export type OrdenJunta = {
  id: string;
  version: number;
  enlace: string;
  numero: string | null; // "JGL/2026/58"
  fecha: string | null; // first call, ISO date
  hora: string | null; // "13:00"
  tipo: string | null; // "ordinaria", "extraordinaria", "extraordinaria urgente"
  puntos: PuntoOrden[];
};

const MONTHS: Record<string, number> = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const clean = (s: string) => s.replace(/\s+/g, " ").replace(/\s+([.,;:])/g, "$1").trim();

// The signature margin, letterhead and footer, wherever the text extraction puts them.
// "Ayuntamiento de Gines" alone is the letterhead only above its address line: an item can end
// with it ("…para Protección Civil del / Ayuntamiento de Gines").
const LETTERHEAD = /^Ayuntamiento de Gines$/;
const FURNITURE = /^(?:ANUNCIO|DOCUMENTO FIRMADO ELECTR[ÓO]NICAMENTE|Calle Conde de Ofalia, 2, Gines.*|C[óo]d\. Validaci[óo]n.*|Verificaci[óo]n:.*|Documento firmado electr[óo]nicamente.*|Fecha Firma.*|HASH.*|Alcalde(?:sa)?(?: accidental)?|[A-ZÁÉÍÓÚÑ ]+\(\d+ de \d+\)|P[áa]gina \d+ de \d+|--)$/;

export function isJuntaAgenda(text: string): boolean {
  return /DATOS DE LA CONVOCATORIA/i.test(text) && /ASUNTOS DE LA CONVOCATORIA/i.test(text) && /Junta de Gobierno/i.test(text);
}

export function parseOrden(text: string, id: string, enlace: string, hide: string[] = []): OrdenJunta {
  const flat = text.replace(/\s+/g, " ");
  const numero = flat.match(/\b(JGL\/\d{4}\/\d+)\b/)?.[1] ?? null;
  const call = flat.match(/1[ªa]\s*convocatoria:?\s*(\d{1,2})\s+de\s+([a-záéíóú]+)\s+(?:de\s+)?(\d{4})(?:\s+a\s+las\s+(\d{1,2})[:.](\d{2}))?/i);
  const month = call ? MONTHS[fold(call[2])] : 0;
  const fecha = call && month ? `${call[3]}-${String(month).padStart(2, "0")}-${call[1].padStart(2, "0")}` : null;
  const hora = call?.[4] ? `${call[4].padStart(2, "0")}:${call[5]}` : null;
  // "Tipo Convocatoria: Ordinaria", or "Tipo Ordinaria Convocatoria" in the 2023 layout.
  const tipoMatch = flat.match(/Tipo\s+(?:Convocatoria:?\s+)?(Extraordinaria(?:\s+(?:y\s+)?urgente)?|Ordinaria)\b/i);
  const tipo = tipoMatch ? fold(tipoMatch[1]).replace(/\s+y\s+/, " ") : null;

  const start = text.search(/ASUNTOS DE LA CONVOCATORIA/i);
  const lines = (start >= 0 ? text.slice(start).split("\n").slice(1) : [])
    .map((l) => l.trim())
    .filter((l, i, all) => l && !FURNITURE.test(l) && !(LETTERHEAD.test(l) && (i + 1 >= all.length || FURNITURE.test(all[i + 1].trim()))));
  const puntos: PuntoOrden[] = [];
  let seccion: string | null = null;
  let current: { numero: string; parts: string[]; seccion: string | null } | null = null;
  const flush = () => {
    if (!current) return;
    const raw = clean(current.parts.join(" "));
    const expediente = raw.match(/^Expediente\s+(\d{1,6}\/\d{4})\.?\s*/i);
    const titulo = redact(expediente ? raw.slice(expediente[0].length) : raw, new Set(), hide).trim().slice(0, 400);
    if (titulo) puntos.push({ numero: current.numero, titulo, seccion: current.seccion, expediente: expediente?.[1] ?? null });
    current = null;
  };
  for (const line of lines) {
    const head = line.match(/^([A-H])\)\s*(.+)$/);
    if (head) {
      flush();
      const s = clean(head[2]);
      seccion = s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
      continue;
    }
    // Items are numbered in sequence; any other number starting a line belongs to the item
    // being read.
    const item = line.match(/^(\d{1,2})\s*[.\-)]+\s*(.*)$/);
    const last = current ? Number(current.numero) : puntos.length ? Number(puntos[puntos.length - 1].numero) : null;
    // A bare number is the end of the line before ("…n.º / 4.").
    if (item && (last === null || Number(item[1]) === last + 1) && !(current && !item[2].trim())) {
      flush();
      current = { numero: item[1], parts: [item[2]], seccion };
      continue;
    }
    if (/^No hay asuntos\.?$/i.test(line)) {
      flush();
      continue;
    }
    if (current) current.parts.push(line);
  }
  flush();
  return { id, version: ORDEN_PARSER_VERSION, enlace, numero, fecha, hora, tipo, puntos };
}

// Standing items (the previous minutes, urgent matters, the session held online): not news.
export const isRoutine = (p: PuntoOrden) =>
  /acta de la sesi[óo]n anterior|inclusi[óo]n por (?:la )?(?:v[íi]a|raz[óo]n|razones) de urgencia|car[áa]cter (?:telem[áa]tico|urgente)|^ruegos y preguntas/i.test(p.titulo);

// Agendas the minutes have not caught up with: sessions to come, and held ones whose minutes
// are not published yet (up to `days` back). Matched by session number, or by date when one has none.
export function pendingAgendas(ordenes: OrdenJunta[], sessions: Pick<SesionJuntaPublicada, "fecha" | "numero">[], today: string, days = 120): OrdenJunta[] {
  const numbers = new Set(sessions.map((s) => s.numero).filter(Boolean));
  const dates = new Set(sessions.map((s) => s.fecha).filter(Boolean));
  const since = new Date(Date.parse(today) - days * 86400000).toISOString().slice(0, 10);
  return ordenes
    .filter((o) => o.fecha && o.fecha >= since && !(o.numero && numbers.has(o.numero)) && !dates.has(o.fecha))
    .sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? ""));
}

// The agenda of a session whose minutes are published (to link it from the session page).
export function agendaOf(ordenes: OrdenJunta[], s: Pick<SesionJuntaPublicada, "fecha" | "numero">): OrdenJunta | null {
  return ordenes.find((o) => (s.numero && o.numero === s.numero) || (s.fecha && o.fecha === s.fecha)) ?? null;
}

let memo: { at: number; data: OrdenJunta[] } | null = null;

export async function loadOrdenes(kv: KVNamespace, fresh = false): Promise<OrdenJunta[]> {
  if (!fresh && memo && Date.now() - memo.at < 300000) return memo.data;
  let data: OrdenJunta[] = [];
  try {
    const parsed = JSON.parse((await kv.get("juntaOrdenes")) ?? "[]");
    data = Array.isArray(parsed) ? parsed : [];
  } catch {
    data = [];
  }
  memo = { at: Date.now(), data };
  return data;
}

const NEW_PER_RUN = 60;
const RUN_BUDGET_MS = 150_000;

type Deps = {
  userAgent: string;
  fetchDocumentDetails: (link: string) => Promise<{ html: string; pdfUrl: string | null; cookie: string | null; problem?: string }>;
  downloadDocument: (url: string, referer: string, cookie: string | null) => Promise<{ ok: false; problem: string } | { ok: true; isPdf: boolean; buffer: ArrayBuffer | null }>;
  extractPdfText: (buffer: ArrayBuffer, limits?: { pages?: number; chars?: number }) => Promise<string>;
  hide: () => Promise<string[]>;
};

// New agendas, newest first, a few per run (the first runs fill in the back catalogue). An error
// is returned for the Junta status line, not thrown: the minutes must not wait on the agendas.
export async function syncOrdenes(kv: KVNamespace, deps: Deps): Promise<{ added: number; total: number; error: string | null }> {
  if (!I.ordenesJunta) return { added: 0, total: 0, error: null };
  const started = Date.now();
  const now = new Date().toISOString();
  const ordenes = await loadOrdenes(kv, true);
  const state = (JSON.parse((await kv.get("juntaOrdenesSync")) ?? "{}") as ListingState & EstadoDescartados) ?? {};
  const omitted = new Descartados(state);
  const sede = new Cortacircuitos();
  const known = new Set(ordenes.map((o) => o.id));
  let added = 0;
  let error: string | null = null;
  let count = state.count;
  let completo = state.completo;
  let hide: string[] | null = null;
  try {
    const listing = await listCategory(new Session(deps.userAgent), I.ordenesJunta, expectedCount(state, { pending: false }));
    count = listing.count ?? count;
    for (const link of [...listing.links].reverse()) {
      if (added >= NEW_PER_RUN || Date.now() - started > RUN_BUDGET_MS || sede.abierto) break;
      const id = link.slice(-36);
      if (known.has(id) || omitted.has(id)) continue;
      const failed = (problem: string) => {
        error = `orden del día ${id}: ${problem}`;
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
        const text = await deps.extractPdfText(download.buffer, { pages: 10, chars: 60000 });
        if (!isJuntaAgenda(text)) { omitted.descarta(id); continue; }
        ordenes.push(parseOrden(text, id, link, (hide ??= await deps.hide())));
        omitted.leido(id);
        known.add(id);
        added += 1;
      } catch (e) {
        failed(mensajeDe(e));
      }
    }
    completo = listedAt(state, listing, now, omitted.pendientes);
  } catch (e) {
    error = `órdenes del día: ${e instanceof Error ? e.message : String(e)}`;
  }
  if (added) {
    ordenes.sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? ""));
    await kv.put("juntaOrdenes", JSON.stringify(ordenes));
    memo = { at: Date.now(), data: ordenes };
  }
  const previous = state as { lastError?: string | null; failingSince?: string | null; lastRun?: string };
  const failingSince = error ? (previous.lastError ? previous.failingSince ?? previous.lastRun ?? now : now) : null;
  await kv.put("juntaOrdenesSync", JSON.stringify({ count, completo, ...omitted.estado(), lastRun: now, lastError: error, failingSince }));
  return { added, total: ordenes.length, error };
}
