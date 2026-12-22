// Municipal regulations (ordenanzas, reglamentos, estatutos, bases) from the e-office
// transparency sections in the instance config (normativa): each document is archived in R2
// under normativa/<id>, its text read (OCR page by page for scans), cut out of the bulletin
// page and split into articles (src/lawText.ts). KV: "normativa" (index), "norma:<id>"
// (structure), "normativaSync" (listing and OCR progress).
//
// Parsing a long PDF is CPU-heavy: a run reads a couple of documents and a few scanned pages;
// the listing is refreshed weekly.

import { Cortacircuitos, esTransitorio, mensajeDe } from "./fallos";
import I from "@instancia/instancia";
import { listCategory, Session } from "./contracts";
import { citations, hasShiftedText, isolateNotice, parseRegulation, repairShifted, sentenceCase, stripFurniture, type Regulation } from "./lawText";
import { FULL_PAGE_MAX_NEURONS, OCR_MODEL, scanPages, transcribePage } from "./ocr";

// Bump when the text processing changes: documents are re-read from their archived copy.
export const NORMATIVA_VERSION = 7;
// Once a day (hourly with smaller batches until 2026-12-17): the AI budget, not these, limits the OCR.
const NEW_PER_RUN = 20;
const BOP_PER_RUN = 15;
const REDO_PER_RUN = 30;
const OCR_PAGES_PER_RUN = 30;
const LIST_EVERY_DAYS = 7;
// Stop starting new documents after this long, so the run saves its progress well within limits.
const RUN_BUDGET_MS = 300_000;

export type Tipo = "Ordenanza fiscal" | "Ordenanza" | "Reglamento" | "Estatutos" | "Bases" | "Otras disposiciones";

// A common question, answered in plain words from the text; the articles it comes from are linked.
export type Pregunta = { pregunta: string; respuesta: string; articulos: string[] };

export type Norma = {
  id: string;
  slug: string;
  titulo: string;
  tituloSede: string;
  tipo: Tipo;
  estado: "Publicada" | "En tramitación";
  seccion: string;
  enlace: string;
  copia?: string;
  boletin?: string; // "BOP de Sevilla n.º 254, 3 de noviembre de 2022"
  articulos: number;
  lectura: { ocr: boolean; paginas: number; pendientes?: number; aviso?: string };
  // Every publication of this regulation (initial and final approval, amendments), in the
  // e-office and the BOP; the text shown is the most complete one.
  publicaciones?: Publicacion[];
  // From the hand-reviewed data (src/normativaCurada.ts), never stored in KV.
  numero?: number; // number of the tax ordinance ("Ordenanza fiscal n.º 27")
  resumen?: string; // what it is about, in plain words
  temas?: string[]; // words people search it by
  situacion?: string; // its real status, when the listing says less
  preguntas?: Pregunta[]; // what people ask about it, answered from its articles
  claves?: string[]; // phrases that name it in other documents ("limpieza viaria"), for links
  version: number;
  actualizado: string;
};

export type NormaTexto = Regulation & { citas: { norma: string; url: string }[] };

export type Publicacion = { titulo: string; enlace: string; fuente: string; boletin?: string; estado: Norma["estado"] };

type Listed = { id: string; link: string; seccion: string; estado: Norma["estado"]; boletin?: string };
type SyncState = { version?: number; listado?: Listed[]; listadoEn?: string; ocr?: Record<string, { textos: string[]; total: number }>; fallos?: Record<string, number>; bop?: Record<string, number> };

// A BOP notice as stored by the BOP sync (src/worker.ts).
export type BopRef = { cve: string; fecha: string; boletin: string; titulo: string; url: string; metadato?: string; archivo?: { estado: string; clave?: string } };

export type NormativaDeps = {
  userAgent: string;
  fetchDocumentDetails: (link: string) => Promise<{ title: string; html: string; pdfUrl: string | null; cookie: string | null; problem?: string }>;
  downloadDocument: (url: string, referer: string, cookie: string | null) => Promise<{ ok: false; problem: string } | { ok: true; isPdf: boolean; buffer: ArrayBuffer | null; type: string; filename: string | null; size: number; stream: ReadableStream | null }>;
  archive: (base: string, source: string, html: string, download: any, fields: Record<string, unknown>) => Promise<{ estado: string; clave?: string }>;
  readArchive: (key: string) => Promise<ArrayBuffer | null>;
  loadBop: () => Promise<BopRef[]>;
  extractPdfPages: (buffer: ArrayBuffer, limits: { pages?: number }) => Promise<string[]>;
  ai: Ai;
  aiBudgetAllows: (need: number) => Promise<boolean>;
  recordAiUsage: (usage: { prompt_tokens?: number; completion_tokens?: number; neurons?: number } | undefined, kind: "ocr" | "text") => Promise<void>;
  respaceModel: string;
  // Scanned pages read per run (default OCR_PAGES_PER_RUN).
  ocrPagesPerRun?: number;
};

export async function loadNormativa(kv: KVNamespace): Promise<Norma[]> {
  try {
    const parsed = JSON.parse((await kv.get("normativa")) ?? "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function loadNormaTexto(kv: KVNamespace, id: string): Promise<NormaTexto | null> {
  const raw = await kv.get(`norma:${id}`);
  return raw ? (JSON.parse(raw) as NormaTexto) : null;
}

// ---------------------------------------------------------------------------------------

const slugOf = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function shortSlug(title: string, taken: Set<string>): string {
  let base = slugOf(title.replace(/\b(?:del|de la|de los|de las|del ayuntamiento de \w+|municipal(?:es)?)\b/gi, " "));
  if (base.length > 80) base = base.slice(0, 80).replace(/-[^-]*$/, "");
  let slug = base || "norma";
  for (let n = 2; taken.has(slug); n += 1) slug = `${base}-${n}`;
  return slug;
}

// Regulation notices in the BOP: by the bulletin's category (since 2023) or by the title.
const BOP_CATEGORIES = /^(?:Fiscales|Municipales y Reguladoras|Reglamentos)$/i;
export const isRegulationNotice = (n: BopRef) =>
  (n.metadato ? BOP_CATEGORIES.test(n.metadato) : false) ||
  (/\b(?:ordenanzas?|reglamento|estatutos)\b/i.test(n.titulo) && !/padr[óo]n|calendario|cobranza|matr[íi]cula|liquidaci[óo]n|delegaci[óo]n/i.test(n.titulo));
const isInitial = (title: string) => /aprobaci[óo]n\s+inicial|aprobada?\s+inicialmente|informaci[óo]n\s+p[úu]blica|exposici[óo]n\s+(?:al\s+)?p[úu]blic/i.test(title);

// Publications of the same regulation share this key: its title without the words that vary
// between notices ("municipal", "reguladora de la", "del Ayuntamiento de Gines").
export function claveOf(title: string): string {
  const town = slugOf(I.municipio);
  return slugOf(title)
    .split("-")
    .filter((w) => w.length > 2 && !["municipal", "municipales", "reguladora", "reguladoras", "del", "las", "los", "por", "para", "ayuntamiento", town, "texto", "integro", "modificacion", "aprobacion", "definitiva", "inicial"].includes(w))
    .join("-");
}

const FISCAL_TEXT = /ordenanza\s+fiscal|hecho\s+imponible|sujetos?\s+pasivos?|precio\s+p[úu]blico|cuota\s+tributaria/i;

export function tipoOf(title: string): Tipo {
  if (/ordenanza\s+fiscal|\btasa\b|\bimpuesto\b|precio p[úu]blico/i.test(title)) return "Ordenanza fiscal";
  if (/ordenanza/i.test(title)) return "Ordenanza";
  if (/reglamento/i.test(title)) return "Reglamento";
  if (/estatutos?/i.test(title)) return "Estatutos";
  if (/\bbases\b/i.test(title)) return "Bases";
  return "Otras disposiciones";
}

// The e-office titles are often just "ANUNCIO APROBACIÓN DEFINITIVA": tidy them as a fallback.
function cleanSedeTitle(title: string): string {
  const t = title
    .replace(/^(?:BOP\s+|ANUNCIO\s+(?:DE\s+)?|EDICTO\s+|Anuncio Portal Transparencia\s+|DEFINITIVO\s+|APROBACI[ÓO]N\s+(?:INICIAL|DEFINITIVA)\s+(?:DE\s+(?:LA\s+)?)?|APROB\.\s+DEFINITIVA\s+)+/i, "")
    .replace(/,?\s*BOP\b.*$/i, "")
    // e-office titles written like file names: "ORDENANZA-nº 22 POR-TASA-DE-…"
    .replace(/(?<=\p{L})-(?=\p{L})/gu, " ")
    .replace(/[.\s]+$/, "")
    .trim();
  const lower = t === t.toUpperCase() ? t.toLowerCase() : t;
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

const MONTHS = "enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre";
function bulletinOf(text: string): string | undefined {
  const m = text.match(new RegExp(`Bolet[íi]n Oficial de la provincia de (\\w+)\\.? N[úu]mero (\\d+)\\s+\\w+ (\\d{1,2} de (?:${MONTHS}) de \\d{4})`, "i"));
  return m ? `BOP de ${m[1]} n.º ${m[2]}, ${m[3]}` : undefined;
}

// The text model puts back the spaces of runs printed with a shifted font (lawText.ts checks
// that it changed nothing else).
async function respace(deps: NormativaDeps, runs: string[]): Promise<string[] | null> {
  if (!runs.length || !(await deps.aiBudgetAllows(2000))) return null;
  const response = (await deps.ai.run(deps.respaceModel as Parameters<Ai["run"]>[0], {
    messages: [
      { role: "system", content: "Recibes fragmentos de texto en español a los que les faltan los espacios entre palabras. Devuelve cada fragmento con los espacios en su sitio, sin cambiar, añadir ni quitar ninguna letra, número o signo. Responde solo con un array JSON de cadenas, en el mismo orden." },
      { role: "user", content: JSON.stringify(runs.slice(0, 200)) }
    ],
    max_tokens: 4000
  } as never)) as { response?: string | string[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
  await deps.recordAiUsage(response.usage, "text");
  const raw = typeof response.response === "string" ? response.response : JSON.stringify(response.response ?? []);
  try {
    const parsed = JSON.parse(raw.slice(raw.indexOf("["), raw.lastIndexOf("]") + 1));
    return Array.isArray(parsed) ? parsed.map(String) : null;
  } catch {
    return null;
  }
}

// The text of a regulation from the text of its pages: no network, no state (also run by
// tools/normativa/revisar.ts on local copies, to check the result against the PDF).
export async function readRegulation(pages: string[], respaceRuns?: (runs: string[]) => Promise<string[] | null>) {
  const raw = pages.join("\n");
  const shifted = hasShiftedText(raw);
  const text = await repairShifted(isolateNotice(stripFurniture(raw), I.municipio), shifted ? respaceRuns : undefined);
  return { raw, text, shifted, regulation: parseRegulation(text) };
}

async function build(deps: NormativaDeps, pages: string[], listed: Listed, tituloSede: string, ocr: boolean, taken: Set<string>, previous?: Norma): Promise<{ norma: Norma; texto: NormaTexto }> {
  const { raw, text, shifted, regulation } = await readRegulation(pages, (runs) => respace(deps, runs));
  const boletin = listed.boletin ?? bulletinOf(raw);
  // "Número 16. Ordenanza fiscal reguladora de …" → "Ordenanza fiscal reguladora de … (n.º 16)"
  const numbered = regulation.titulo?.match(/^N[úu]m(?:ero|\.)\s*(\d+)\s*[.\-–—]+\s*(.+)$/i);
  const titulo = numbered ? `${sentenceCase(numbered[2])} (n.º ${numbered[1]})` : regulation.titulo ?? cleanSedeTitle(tituloSede);
  // A regulation with no recognisable structure is shown as full text.
  if (!regulation.bloques.length) regulation.bloques.push({ tipo: "preambulo", etiqueta: "Texto", titulo: null, ancla: "texto", parrafos: regulation.anuncio.splice(0) });
  const lost = /\b(?:conra|esablec|presene|arculo|ámbio)\w*/i.test(text);
  const seen = new Set<string>();
  const citas = citations(text).filter((c) => !seen.has(c.url) && seen.add(c.url)).map(({ norma, url }) => ({ norma, url }));
  const norma: Norma = {
    id: listed.id,
    slug: previous?.slug || shortSlug(titulo, taken),
    titulo,
    tituloSede,
    // A tax ordinance whose title says only "Ordenanza nº 14" is told apart by its text.
    tipo: ((t) => (t === "Ordenanza" && FISCAL_TEXT.test(text) ? "Ordenanza fiscal" : t))(tipoOf(`${titulo} ${tituloSede}`)),
    estado: listed.estado,
    seccion: listed.seccion,
    enlace: listed.link,
    copia: previous?.copia,
    boletin,
    articulos: regulation.bloques.filter((b) => b.tipo === "articulo").length,
    lectura: {
      ocr,
      paginas: pages.length,
      ...(lost ? { aviso: "El PDF publicado ha perdido algunas letras (un error de su tipografía): el texto puede tener palabras incompletas." } : shifted ? { aviso: "Parte del PDF usa una tipografía defectuosa; se ha reconstruido el texto." } : {})
    },
    version: NORMATIVA_VERSION,
    actualizado: new Date().toISOString()
  };
  taken.add(norma.slug);
  return { norma, texto: { ...regulation, citas } };
}

// A scan: little text once the page furniture (validation code, signature stamp, page numbers)
// is gone, and a page-sized image on most pages.
function isScan(pages: string[], buffer: ArrayBuffer): boolean {
  if (!pages.length) return false;
  const text = stripFurniture(pages.join("\n"))
    .split("\n")
    .filter((l) => l.trim().length >= 25)
    .join("");
  if (text.length / pages.length > 300) return false;
  return scanPages(buffer, 400).length >= pages.length * 0.6;
}

// A document with the text of a regulation (articles, or its title in the text), or a scan
// still being read; an announcement or a cover page is not one.
const isRegulation = (n: Norma, t: NormaTexto) => n.articulos > 0 || t.titulo !== null || n.lectura.ocr;

// A regulation that holds the document `id` as one of its publications (joined by save()).
const joinedTo = (n: Norma, id: string) => n.copia === `normativa/${id}.pdf` || (n.publicaciones ?? []).some((p) => p.enlace.includes(id));
export const isJoined = (normas: Iterable<Norma>, id: string) => [...normas].some((n) => n.id !== id && joinedTo(n, id));

export async function syncNormativa(kv: KVNamespace, deps: NormativaDeps, options: { forceList?: boolean } = {}) {
  const startedAt = new Date().toISOString();
  const sections = I.normativa ?? [];
  if (!sections.length) return { lastRun: startedAt, skipped: "no normativa in the instance config" };
  const index = await loadNormativa(kv);
  const state = (JSON.parse((await kv.get("normativaSync")) ?? "{}") as SyncState) ?? {};
  state.ocr ??= {};
  state.fallos ??= {};
  // A new version may read what an older one rejected as "not a regulation" (marked 3).
  if (state.version !== NORMATIVA_VERSION) {
    for (const [id, n] of Object.entries(state.fallos)) if (n >= 3) delete state.fallos[id];
    state.bop = {};
    state.version = NORMATIVA_VERSION;
  }
  const taken = new Set(index.map((n) => n.slug));
  const byId = new Map(index.map((n) => [n.id, n]));
  let added = 0;
  let redone = 0;
  let ocrPages = 0;
  let lastError: string | null = null;
  const t0 = Date.now();
  const timeLeft = () => Date.now() - t0 < RUN_BUDGET_MS;
  const ocrPerRun = deps.ocrPagesPerRun ?? OCR_PAGES_PER_RUN;
  const pubOf = (n: Norma): Publicacion => ({ titulo: n.tituloSede, enlace: n.enlace, fuente: n.seccion, boletin: n.boletin, estado: n.estado });
  // Another publication of a regulation already here joins it; its text replaces the current
  // one only if it is more complete (an amendment has fewer articles than the full text).
  const save = async (norma: Norma, texto: NormaTexto) => {
    const clave = claveOf(norma.titulo);
    const same = clave.length > 8 ? [...byId.values()].find((n) => n.id !== norma.id && claveOf(n.titulo) === clave) : undefined;
    if (!same) {
      norma.publicaciones = [pubOf(norma)];
      await kv.put(`norma:${norma.id}`, JSON.stringify(texto));
      byId.set(norma.id, norma);
      return;
    }
    const pubs = [...(same.publicaciones ?? [pubOf(same)]).filter((p) => p.enlace !== norma.enlace), pubOf(norma)];
    if (norma.articulos > same.articulos || (!same.articulos && norma.lectura.paginas > same.lectura.paginas)) {
      await kv.put(`norma:${same.id}`, JSON.stringify(texto));
      Object.assign(same, { titulo: norma.titulo, tipo: norma.tipo, articulos: norma.articulos, lectura: norma.lectura, enlace: norma.enlace, copia: norma.copia, boletin: norma.boletin, seccion: norma.seccion, tituloSede: norma.tituloSede });
    }
    same.publicaciones = pubs;
    // In force once any publication is not a draft.
    same.estado = pubs.some((p) => p.estado === "Publicada") ? "Publicada" : "En tramitación";
    same.actualizado = new Date().toISOString();
    if (byId.has(norma.id) && norma.id !== same.id) {
      byId.delete(norma.id);
      await kv.delete(`norma:${norma.id}`);
    }
  };

  try {
    // 1. The listing of every section, weekly.
    const stale = !state.listadoEn || Date.now() - Date.parse(state.listadoEn) > LIST_EVERY_DAYS * 86400000;
    if (options.forceList || stale || !state.listado?.length) {
      const listado: Listed[] = [];
      for (const s of sections) {
        const listing = await listCategory(new Session(deps.userAgent), s.ruta, {});
        for (const link of listing.links) listado.push({ id: link.slice(-36), link, seccion: s.nombre, estado: s.estado ?? "Publicada" });
      }
      state.listado = listado;
      state.listadoEn = startedAt;
    }

    // 2. New documents: archive, read, parse (scans wait for OCR). A document joined to another
    // publication of the same regulation (save()) is not in the index under its own id, but it is
    // not new: read again, a scan would go back to the OCR queue every run, page by page.
    const sede = new Cortacircuitos();
    for (const listed of state.listado ?? []) {
      if (added >= NEW_PER_RUN || !timeLeft() || sede.abierto) break;
      if (byId.has(listed.id) || isJoined(byId.values(), listed.id) || state.ocr[listed.id] || (state.fallos[listed.id] ?? 0) >= 3) continue;
      const details = await deps.fetchDocumentDetails(listed.link);
      const download = details.pdfUrl ? await deps.downloadDocument(details.pdfUrl, listed.link, details.cookie) : null;
      if (!download?.ok || !download.isPdf || !download.buffer) {
        const problem = details.problem ?? (download && !download.ok ? download.problem : "not a PDF");
        // The e-office out of reach costs the document no try.
        if (!esTransitorio(problem)) state.fallos[listed.id] = (state.fallos[listed.id] ?? 0) + 1;
        sede.anota(problem);
        lastError = `${listed.id}: ${problem}`;
        continue;
      }
      sede.anota(null);
      const buffer = download.buffer.slice(0);
      const record = await deps.archive(`normativa/${listed.id}`, listed.link, details.html, { ...download, buffer: buffer.slice(0) }, { id: listed.id, titulo: details.title, enlace: listed.link });
      // A PDF that cannot be opened counts against that PDF, and does not hold up the rest.
      const pages = await deps.extractPdfPages(download.buffer, { pages: 400 }).catch((error) => {
        state.fallos![listed.id] = (state.fallos![listed.id] ?? 0) + 1;
        lastError = `${listed.id}: ${mensajeDe(error)}`;
        return null;
      });
      if (!pages) continue;
      const scanned = isScan(pages, buffer);
      if (scanned) {
        const total = scanPages(buffer, 400).length;
        if (total) state.ocr[listed.id] = { textos: [], total };
        // The placeholder keeps the document listed while it is read.
        const { norma, texto } = await build(deps, [], listed, details.title, true, taken);
        norma.copia = record.clave;
        norma.lectura.pendientes = total;
        await save(norma, texto);
      } else {
        const { norma, texto } = await build(deps, pages, listed, details.title, false, taken);
        norma.copia = record.clave;
        // Not a regulation: remembered so it is not downloaded again.
        if (!isRegulation(norma, texto)) state.fallos[listed.id] = 3;
        else await save(norma, texto);
      }
      added += 1;
    }

    // 2b. Regulation notices in the BOP archive (src/worker.ts reads the bulletin back to 2022).
    state.bop ??= {};
    let fromBop = 0;
    for (const n of (await deps.loadBop()).filter(isRegulationNotice)) {
      if (fromBop >= BOP_PER_RUN || !timeLeft()) break;
      if (state.bop[n.cve] !== undefined || byId.has(n.cve) || n.archivo?.estado !== "guardado" || !n.archivo.clave?.endsWith(".pdf")) continue;
      const buffer = await deps.readArchive(n.archivo.clave);
      if (!buffer) continue;
      const pages = await deps.extractPdfPages(buffer, { pages: 400 });
      const listed: Listed = { id: n.cve, link: n.url, seccion: "BOP de Sevilla", estado: isInitial(n.titulo) ? "En tramitación" : "Publicada", boletin: `BOP de Sevilla n.º ${n.boletin}, ${n.fecha}` };
      state.bop[n.cve] = 1;
      // Scanned notices are left out for now (their text would need OCR of every page).
      if (pages.every((p) => p.replace(/\s+/g, "").length < 40)) continue;
      const { norma, texto } = await build(deps, pages, listed, n.titulo, false, taken);
      norma.copia = n.archivo.clave;
      // A notice without the regulation's text (an announcement, a delegation) is not one.
      if (!norma.articulos && !texto.titulo) continue;
      await save(norma, texto);
      fromBop += 1;
    }

    // 3. Scanned documents: a few pages per run, within the AI budget. Those already read in
    // full (by Tesseract, POST /admin/normativa/texto) go first: they need no AI.
    const ocrQueue = Object.entries(state.ocr).sort(([, a], [, b]) => Number(b.textos.length >= b.total) - Number(a.textos.length >= a.total));
    for (const [id, progress] of ocrQueue) {
      if (!timeLeft()) break;
      if (progress.textos.length < progress.total && ocrPages >= ocrPerRun) continue;
      // A document joined to another publication of the same regulation is no longer listed on
      // its own: it is found through its archived copy, and rebuilt as itself so save() joins it
      // again (its text replaces the other's only if more complete).
      const own = byId.get(id);
      const joined = own ? undefined : [...byId.values()].find((n) => joinedTo(n, id));
      const norma = own ?? joined;
      const listedOwn = (state.listado ?? []).find((l) => l.id === id);
      const buffer = await deps.readArchive(own?.copia ?? `normativa/${id}.pdf`);
      // Neither listed in the index nor joined to another (a placeholder that was lost): built
      // from the e-office listing, with the title kept next to its archived copy.
      if (!buffer || (!norma && !listedOwn)) continue;
      let tituloSede = norma?.tituloSede;
      if (!tituloSede) {
        const record = await deps.readArchive(`normativa/${id}.json`);
        try {
          tituloSede = record ? (JSON.parse(new TextDecoder().decode(record)) as { titulo?: string }).titulo : undefined;
        } catch {
          tituloSede = undefined;
        }
      }
      while (progress.textos.length < progress.total && ocrPages < ocrPerRun && timeLeft()) {
        if (!(await deps.aiBudgetAllows(FULL_PAGE_MAX_NEURONS))) break;
        const [page] = scanPages(buffer, 1, progress.textos.length);
        if (!page) break;
        // A busy or failing model ("Capacity temporarily exceeded"): try again next run.
        const result = await transcribePage(deps.ai, page).catch((error) => {
          lastError = `OCR ${id}: ${error instanceof Error ? error.message : String(error)}`;
          return null;
        });
        if (!result) break;
        await deps.recordAiUsage(result.usage, "ocr");
        progress.textos.push(result.text);
        ocrPages += 1;
      }
      if (!progress.textos.length) continue;
      const listed = listedOwn ?? { id, link: own ? norma!.enlace : (norma!.publicaciones ?? []).find((p) => p.enlace.includes(id))?.enlace ?? norma!.enlace, seccion: norma!.seccion, estado: norma!.estado };
      const { norma: built, texto } = await build(deps, progress.textos, listed, tituloSede ?? "Documento escaneado", true, taken, own);
      built.copia = own?.copia ?? `normativa/${id}.pdf`;
      if (progress.textos.length < progress.total) built.lectura.pendientes = progress.total - progress.textos.length;
      else {
        delete state.ocr[id];
        // Read in full and not a regulation after all (an announcement): drop it.
        if (!built.articulos && texto.titulo === null) {
          byId.delete(id);
          await kv.delete(`norma:${id}`);
          state.fallos[id] = 3;
          continue;
        }
      }
      await save(built, texto);
    }

    // 4. Documents read by an older version: again from the archived copy.
    // Regulations taken from the BOP too: their notice is the archived copy, and the bulletin
    // reference is kept from the first reading.
    for (const norma of [...byId.values()].filter((n) => n.version < NORMATIVA_VERSION && !n.lectura.ocr).slice(0, REDO_PER_RUN)) {
      if (!timeLeft()) break;
      const buffer = norma.copia ? await deps.readArchive(norma.copia) : null;
      if (!buffer) continue;
      const listed = (state.listado ?? []).find((l) => l.id === norma.id) ?? { id: norma.id, link: norma.enlace, seccion: norma.seccion, estado: norma.estado, boletin: norma.boletin };
      const pages = await deps.extractPdfPages(buffer, { pages: 400 });
      // The slug is kept: these pages are linked and shared.
      const { norma: built, texto } = await build(deps, pages, listed, norma.tituloSede, false, taken, norma);
      built.copia = norma.copia;
      redone += 1;
      if (!isRegulation(built, texto)) {
        byId.delete(norma.id);
        await kv.delete(`norma:${norma.id}`);
        state.fallos[norma.id] = 3;
        continue;
      }
      // Rebuilt: its title may have changed (and with it, the regulation it belongs to).
      byId.delete(norma.id);
      await save(built, texto);
    }
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error);
    console.error("syncNormativa failed", error);
  }

  const list = [...byId.values()].sort((a, b) => a.titulo.localeCompare(b.titulo, "es"));
  await kv.put("normativa", JSON.stringify(list));
  // A complete reading posted while this run was going (POST /admin/normativa/texto, local
  // OCR) is kept, not overwritten by this run's older copy of the state.
  const latest = ((JSON.parse((await kv.get("normativaSync")) ?? "{}") ?? {}) as SyncState).ocr ?? {};
  for (const [id, p] of Object.entries(latest)) {
    const mine = state.ocr[id];
    if (mine && p.textos.length === p.total && mine.textos.length < mine.total) state.ocr[id] = p;
  }
  await kv.put("normativaSync", JSON.stringify(state));
  const previous = lastError ? (JSON.parse((await kv.get("normativaStatus")) ?? "null") as { lastRun?: string; lastError?: string | null; failingSince?: string | null } | null) : null;
  const failingSince = lastError ? (previous?.lastError ? previous.failingSince ?? previous.lastRun ?? startedAt : startedAt) : null;
  const status = { lastRun: startedAt, listed: state.listado?.length ?? 0, normas: list.length, added, fromBop: Object.keys(state.bop ?? {}).length, redone, ocrPages, ocrPending: Object.keys(state.ocr).length, lastError, failingSince, ocrModel: OCR_MODEL };
  await kv.put("normativaStatus", JSON.stringify(status));
  console.log("syncNormativa", JSON.stringify(status));
  return status;
}
