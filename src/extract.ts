// Text extraction shared by the Worker and the reproduction tool (tools/replicar.ts):
// PDF text in reading order, the AI prompt and schema, and the deterministic parsers
// (agenda items, case-file and resolution numbers). Keep it free of Worker-only APIs.

import DOMMatrix from "dommatrix";
import I from "@instancia/instancia";
import type { Detalles, Punto, Refs } from "./worker";

export const PDF_TEXT_LIMIT = 20000;
export const PDF_PAGE_LIMIT = 8;
// Which model and prompt wrote an AI summary, stored with each entry.
// ocr: the text was read from scanned page images by a vision model (src/ocr.ts).
export type AiProvenance = { modelo: string; prompt: string; generadoEn: string; ocr?: { modelo: string; paginas: number } };

export const SUMMARY_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

// Text of the first pages in reading order. Notices are short; Pleno minutes need all pages.
export async function extractPdfText(buffer: ArrayBuffer, limits: { pages?: number; chars?: number } = {}): Promise<string> {
  const pages = await extractPdfPages(buffer, limits);
  const combined = pages.join("\n\n").trim();
  const maxChars = limits.chars ?? PDF_TEXT_LIMIT;
  return combined.length > maxChars ? combined.slice(0, maxChars) : combined;
}

// The text of each page (empty for a scanned page), and the page count of the document.
export async function extractPdfPages(buffer: ArrayBuffer, limits: { pages?: number } = {}): Promise<string[]> {
  if (!("DOMMatrix" in globalThis)) {
    (globalThis as typeof globalThis & { DOMMatrix: typeof DOMMatrix }).DOMMatrix = DOMMatrix;
  }

  // pdfjs v5 has no disableWorker option and Workers can't spawn a web worker.
  // Exposing the worker module on globalThis makes pdfjs run it in-thread ("fake worker").
  const scope = globalThis as typeof globalThis & { pdfjsWorker?: unknown };
  if (!scope.pdfjsWorker) {
    scope.pdfjsWorker = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  }
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf = await getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: false,
    isEvalSupported: false
  } as Parameters<typeof getDocument>[0]).promise;
  const pageCount = Math.min(pdf.numPages, limits.pages ?? PDF_PAGE_LIMIT);
  const pages: string[] = [];

  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    pages.push(pageToText(content.items as TextItem[]));
  }
  return pages;
}

export type TextItem = { str?: string; transform?: number[]; width?: number; fontName?: string };

// Characters a font without a Unicode map comes out as (Type 3 fonts in some 2023 BOP
// bulletins): the glyph codes themselves, mostly C0 control characters.
const CONTROL = /[\x00-\x08\x0b\x0e-\x1f\x7f]/g;

// Private-use characters that are letters of a font with no Unicode map (one 2019 ordinance:
// "Ayun\ue01bamien\ue01bo"), as opposed to the Symbol and Wingdings glyphs at U+F020–F0FF.
const UNMAPPED = /[\ue000-\uf01f\uf100-\uf8ff]/g;

// Text as the parsers expect it: composed accents ("o" + U+0301 → "ó", so /resoluci[oó]n/
// matches), ligatures spelled out, no soft hyphens or zero-width characters. Symbol and
// Wingdings fonts put their glyphs at U+F020–F0FF: U+F020 is their space, and the rest are list
// bullets (U+F0B7, F0A7, F0D8, a doubled minus U+F02D…), so one "•". Unmapped letters are
// dropped, as a bullet inside a word reads worse than a missing letter (src/normativa.ts warns
// about the missing letters).
export function normalizeText(value: string): string {
  return mapCharacters(value).replace(UNMAPPED, "");
}

// normalizeText, but keeping the unmapped letters: pageToText drops them only after joining
// runs, so a word split around one is not taken for two words.
function mapCharacters(value: string): string {
  return value
    .normalize("NFC")
    .replace(/[\ufb00-\ufb06]/g, (lig) => lig.normalize("NFKC"))
    .replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, "")
    .replace(/[\uf021-\uf0ff][\uf020-\uf0ff\s]*/g, "• ")
    .replace(/\uf020/g, " ")
    .replace(CONTROL, "");
}

// Rebuild reading order from text positions: the order of runs inside a PDF often
// differs from the visual order (justified lines, page breaks), which scrambles lists.
// Rotated runs (the vertical validation stamp in the margin) are dropped unless a page
// has nothing else. Slanted runs (synthetic italics: a skewed but horizontal baseline,
// as in quoted reports in Junta minutes) are kept. Runs in a font without a Unicode map
// are dropped: their text is glyph codes, not words.
// Runs on a line are joined without a space when they touch: justified text is often split
// into runs mid-word ("apro badas", "a bste nción d e", "A lcaldía"), which broke words for
// the parsers and the AI alike. pdftotext reads these files the same way.
export function pageToText(items: TextItem[]): string {
  const garbled = unmappedFonts(items);
  const runs = items
    .filter((item) => typeof item.str === "string" && item.str.trim() && Array.isArray(item.transform))
    .filter((item) => !garbled.has(item.fontName ?? ""))
    .map((item) => {
      const [a, b, , d, x, y] = item.transform!;
      const text = mapCharacters(item.str!);
      return { text, x, y, width: item.width ?? 0, height: Math.abs(d) || Math.abs(a) || 10, upright: a > 0 && Math.abs(b) < 1e-3 * a };
    })
    .filter((run) => run.text.trim());
  const upright = runs.filter((run) => run.upright);
  if (upright.length === 0) return cleanText(runs.map((run) => run.text).join(" ").replace(UNMAPPED, ""));

  upright.sort((p, q) => q.y - p.y || p.x - q.x);
  const lines: { y: number; runs: typeof upright }[] = [];
  for (const run of upright) {
    const line = lines[lines.length - 1];
    if (line && Math.abs(line.y - run.y) <= Math.max(2, run.height * 0.4)) line.runs.push(run);
    else lines.push({ y: run.y, runs: [run] });
  }
  const join = (list: typeof upright) =>
    list.reduce((out, run, i) => {
      if (i === 0) return run.text;
      const prev = list[i - 1];
      const gap = run.x - (prev.x + prev.width);
      // A space when the runs are apart (or the width is unknown) or one already has it, and
      // between a list number or a comma and a word, which some PDFs set with no gap at all
      // ("1." + "CRÉDITOS…", "S.L.," + "licencia").
      const space =
        !prev.width ||
        gap > run.height * 0.12 ||
        /\s$/.test(prev.text) ||
        /^\s/.test(run.text) ||
        (/(?:[,;:)]|(?:^|\s)\d{1,3}(?:\.\d{1,3})*\.)$/.test(prev.text) && /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(run.text));
      return out + (space ? " " : "") + run.text;
    }, "");
  return lines
    .map((line) => cleanText(join(line.runs.sort((p, q) => p.x - q.x)).replace(UNMAPPED, "").replace(/•(?:\s*•)+/g, "•")))
    .filter(Boolean)
    .join("\n");
}

// Fonts whose runs are mostly control characters on this page.
function unmappedFonts(items: TextItem[]): Set<string> {
  const counts = new Map<string, { chars: number; control: number }>();
  for (const item of items) {
    if (typeof item.str !== "string" || !item.fontName) continue;
    const count = counts.get(item.fontName) ?? { chars: 0, control: 0 };
    count.chars += item.str.replace(/\s/g, "").length;
    count.control += item.str.match(CONTROL)?.length ?? 0;
    counts.set(item.fontName, count);
  }
  return new Set([...counts].filter(([, c]) => c.chars >= 5 && c.control / c.chars > 0.2).map(([font]) => font));
}

export const EXTRACTION_PROMPT = `Extraes la información clave de documentos del ${I.ayuntamiento} para que cualquier vecino los entienda. Responde solo con JSON.
- "titulo": un título descriptivo de 4 a 12 palabras que diga de qué trata el documento, sin fecha ni nombre del Ayuntamiento (por ejemplo "Convocatoria del Pleno ordinario de diciembre", "Bases del concurso de fotografía del Mercado Medieval", "Lista definitiva de admitidos para la plaza de Administrativo").
- "resumen": 1 o 2 frases en español claro: qué es y qué supone para el vecino. No repitas los datos ni los puntos.
- "datos": hechos concretos que aparezcan en el texto y sean útiles para el vecino: fecha y hora, lugar, plazo para presentar solicitudes o alegaciones, importes, requisitos, a quién va dirigido. Cada etiqueta es texto normal en español, corto, con espacios y mayúscula inicial, y dice qué es el dato ("Fecha y hora", "Lugar", "Plazo de solicitudes", "Premios"); no repitas etiquetas. Pon fecha y hora juntas en un mismo dato. Si hay primera y segunda convocatoria, usa las etiquetas "Primera convocatoria" y "Segunda convocatoria". Como máximo 6. No incluyas la fecha del propio documento, resolución o informe, ni plazos legales internos, teléfonos, direcciones del Ayuntamiento, códigos de validación, hashes, firmas ni fechas de firma. Si no hay, devuelve [].
- "puntos": solo si el documento tiene un orden del día o una lista numerada de asuntos o acuerdos. Para cada punto: su número original, el apartado al que pertenece si lo hay (por ejemplo "Parte resolutiva" o "Actividad de control"), el número de expediente si aparece (formato 1234/2026, si no, "") y el texto del asunto copiado literalmente, sin resumir ni cambiar mayúsculas. No cuentes como puntos los apartados o artículos de unas bases, reglamentos o pliegos. Ignora encabezados y pies de página. Si no hay lista, devuelve [].
No escribas nombres, DNI ni otros datos de personas particulares (aspirantes, solicitantes, vecinos, personas notificadas): refiérete a ellas de forma genérica ("la persona aspirante", "las personas admitidas"). Solo puedes nombrar a cargos electos (alcalde, concejales) cuando actúan como tales; no nombres a empleados municipales ni a miembros de tribunales o mesas.
No inventes nada que no esté en el texto.`;

export const EXTRACTION_SCHEMA = {
  type: "object",
  properties: {
    titulo: { type: "string" },
    resumen: { type: "string" },
    datos: {
      type: "array",
      items: {
        type: "object",
        properties: { etiqueta: { type: "string" }, valor: { type: "string" } },
        required: ["etiqueta", "valor"]
      }
    },
    puntos: {
      type: "array",
      items: {
        type: "object",
        properties: {
          numero: { type: "integer" },
          apartado: { type: "string" },
          expediente: { type: "string" },
          texto: { type: "string" }
        },
        required: ["numero", "texto"]
      }
    }
  },
  required: ["resumen", "datos", "puntos"]
};

export function tidyLabel(value: string): string {
  const words = value
    .replace(/([a-záéíóúñ])([A-ZÁÉÍÓÚÑ])/g, "$1 $2")
    .replace(/([A-ZÁÉÍÓÚÑ])([A-ZÁÉÍÓÚÑ][a-záéíóúñ])/g, "$1 $2") // "FechaYHora"
    .replace(/[_]+/g, " ")
    .replace(/\s*\d+$/, "")
    .trim()
    .toLocaleLowerCase("es");
  return words.slice(0, 40);
}

export function safeJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

// The model's output is checked against the source: expediente numbers must appear in the
// text, items are put back in numeric order and each item inherits its section heading.
export function normalizeExtraction(value: unknown, text: string): { resumen: string; titulo?: string; detalles: Detalles } | null {
  const data = value as { titulo?: unknown; resumen?: unknown; datos?: unknown; puntos?: unknown };
  const resumen = typeof data.resumen === "string" ? data.resumen.trim() : "";
  if (!resumen) return null;

  const str = (v: unknown, max: number) => (typeof v === "string" ? cleanText(v).slice(0, max) : "");
  const datos = (Array.isArray(data.datos) ? data.datos : [])
    .map((d) => ({ etiqueta: tidyLabel(str(d?.etiqueta, 60)), valor: str(d?.valor, 300) }))
    .filter((d) => d.etiqueta && d.valor && !/^(no (aplica|consta|especificad[oa]|indicad[oa])|n\/a|ninguno|-)$/i.test(d.valor))
    .map((d) => ({ ...d, etiqueta: d.etiqueta[0].toUpperCase() + d.etiqueta.slice(1) }))
    .reduce<{ etiqueta: string; valor: string }[]>((merged, dato) => {
      const same = merged.find((m) => m.etiqueta.toLowerCase() === dato.etiqueta.toLowerCase());
      // "Fecha y hora" repeating "Primera convocatoria": keep the more specific label.
      const duplicate = merged.findIndex((m) => m.valor.toLowerCase() === dato.valor.toLowerCase());
      if (duplicate >= 0 && !same) {
        if (/^fecha/i.test(merged[duplicate].etiqueta)) merged[duplicate] = dato;
        return merged;
      }
      if (!same) merged.push(dato);
      else if (!same.valor.includes(dato.valor)) same.valor = `${same.valor}; ${dato.valor}`;
      return merged;
    }, [])
    .slice(0, 8);

  const known = new Set(findExpedientes(text));
  // Item wording and section headings come from the document itself: the model only
  // says whether there is a list. It rewrites casing and makes typos in names otherwise.
  const source = parseNumberedList(text);
  const seen = new Set<number>();
  const puntos: Punto[] = [];
  for (const item of Array.isArray(data.puntos) ? data.puntos : []) {
    const numero = Number(item?.numero);
    let texto = str(item?.texto, 600);
    if (!Number.isInteger(numero) || numero < 0 || seen.has(numero) || !texto) continue;
    seen.add(numero);
    const original = source.get(numero);
    if (original) texto = original.texto;
    const expediente = normalizeExpediente(str(item?.expediente, 20)) ?? (original ? normalizeExpediente(original.texto) : null);
    texto = texto.replace(ORDINAL_PREFIX, "").replace(/^(?:expediente|expte\.?)\s*(?:n\.?\s*[º°o]\.?)?\s*:?\s*\d{1,6}\s*\/\s*20\d{2}\s*[.:,-]?\s*/i, "");
    const punto: Punto = { numero, texto: texto[0].toUpperCase() + texto.slice(1) };
    const apartado = original ? original.apartado : str(item?.apartado, 80);
    if (apartado) punto.apartado = apartado;
    if (expediente && known.has(expediente)) punto.expediente = expediente;
    puntos.push(punto);
  }
  puntos.sort((a, b) => a.numero - b.numero);
  if (source.size === 0) {
    for (let i = 1; i < puntos.length; i += 1) {
      if (!puntos[i].apartado && puntos[i - 1].apartado) puntos[i].apartado = puntos[i - 1].apartado;
    }
  }

  const titulo = typeof data.titulo === "string" ? cleanText(data.titulo).replace(/[.]$/, "").slice(0, 140) : "";
  return {
    resumen,
    titulo: titulo ? titulo[0].toUpperCase() + titulo.slice(1) : undefined,
    detalles: { datos, puntos: puntos.slice(0, 80) }
  };
}

// "PRIMERO.-", "SEGUNDO:" ... in front of resolution items, redundant with the number.
// "DÉCIMO TERCERO", "Decimotercero": the whole compound, not "ercero" left behind.
export const ORDINAL_PREFIX =
  /^(?:primero|segundo|tercero|cuarto|quinto|sexto|s[eé]ptimo|octavo|noveno|d[eé]cimo(?:\s*(?:primero|segundo|tercero|cuarto|quinto|sexto|s[eé]ptimo|octavo|noveno))?|und[eé]cimo|duod[eé]cimo)\s*[.:]?\s*[-–]?\s*/i;

export const FOOTER_LINE = /^(documento firmado|c[oó]d\. validaci[oó]n|verificaci[oó]n:|p[aá]gina \d+ de \d+)/i;
const COUNCIL_LINE = new RegExp(`^${I.ayuntamiento.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&")}$`, "i");
export const SECTION_LINE = /^([A-Z])\)\s+(.+)$/;
export const ITEM_LINE = /^(\d{1,3})\s*[.)-]\s+(.+)$/;

// The longest run of consecutively numbered lines ("1. ...", "2. ...") with their
// continuation lines and the "A) SECTION" heading each one falls under.
// A decree's next clause ("TERCERO.- Que se lleven a cabo…"), in capitals: it ends the agenda.
const CLAUSE = /(?:^|\s)(?:PRIMERO|SEGUNDO|TERCERO|CUARTO|QUINTO|SEXTO|S[ÉE]PTIMO|OCTAVO|NOVENO|D[ÉE]CIMO)\s*[.:]\s*[-–]/;

export function parseNumberedList(text: string): Map<number, { texto: string; apartado?: string }> {
  let best: Map<number, { texto: string; apartado?: string }> = new Map();
  let current: typeof best = new Map();
  let last = 0;
  let section: string | undefined;
  let open: { texto: string; apartado?: string } | null = null;

  const finish = () => {
    if (current.size > best.size) best = current;
  };

  const lines = text.split("\n").map((line) => line.trim());
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) continue;
    // The page footer starts with the council's name on its own line, followed by its address.
    const footerName = COUNCIL_LINE.test(line) && I.direccion.test(lines[i + 1] ?? "");
    if (footerName || FOOTER_LINE.test(line) || I.direccion.test(line)) {
      open = null;
      continue;
    }
    const heading = line.match(SECTION_LINE);
    if (heading && heading[2] === heading[2].toUpperCase()) {
      section = sentenceCase(heading[2]);
      open = null;
      continue;
    }
    const item = line.match(ITEM_LINE);
    const numero = item ? Number(item[1]) : 0;
    if (item && numero === last + 1 && current.size > 0) {
      open = { texto: item[2], apartado: section };
      current.set(numero, open);
      last = numero;
    } else if (item && numero === 1) {
      finish();
      current = new Map();
      open = { texto: item[2], apartado: section };
      current.set(1, open);
      last = 1;
    } else if (open) {
      if (CLAUSE.test(line) && line.search(CLAUSE) === 0) {
        open = null;
        continue;
      }
      open.texto = `${open.texto} ${line}`;
    }
  }
  finish();
  for (const value of best.values()) {
    const cut = value.texto.search(CLAUSE);
    if (cut > 0) value.texto = value.texto.slice(0, cut).trim();
  }
  for (const value of best.values()) value.texto = value.texto.slice(0, 600);
  return best.size >= 2 ? best : new Map();
}

export function sentenceCase(value: string): string {
  const lower = value.toLocaleLowerCase("es");
  return lower[0].toLocaleUpperCase("es") + lower.slice(1);
}

export const EXPEDIENTE_PATTERN = /\b(?:expediente|expte\.?)\s*(?:n\.?\s*[º°o]\.?)?\s*:?\s*(\d{1,6})\s*\/\s*(20\d{2})\b/gi;

// "Resolución de Alcaldía n.º 3499 /2026", "Resolución n.º 2026-3423", "Decreto n.º 3484-2026".
export const RESOLUCION_PATTERN =
  /\b(?:resoluci[oó]n|decreto)(?:\s+de\s+(?:la\s+)?alcald[ií]a(?:\s*-\s*presidencia)?)?\s*(?:n\.?\s*[º°o]\.?|n[uú]m(?:ero|\.)?)\s*:?\s*(?:(20\d{2})\s*[-\/]\s*(\d{1,5})|(\d{1,5})\s*[-\/]\s*(20\d{2}))\b/gi;

// The number alone, with the date it was signed: "Resolución de Alcaldía n.º 849 de fecha 19 de
// abril de 2024", "Decreto n.º 849, de 19/04/2024" (BOP notices). Numbers start again every year,
// so the date's year completes it. Not a "Real Decreto n.º 1098, de 12 de octubre de 2001".
export const RESOLUCION_FECHA_PATTERN =
  /(?<!\breal\s)\b(?:resoluci[oó]n|decreto)(?:\s+de\s+(?:la\s+)?alcald[ií]a(?:\s*-\s*presidencia)?)?\s*(?:n\.?\s*[º°o]\.?|n[uú]m(?:ero|\.)?)\s*:?\s*(\d{1,5})\s*,?\s*de\s+(?:fecha\s+)?(?:\d{1,2}\s+de\s+[a-záéíóú]+\s+(?:de\s+|del\s+)?|\d{1,2}[\/.-]\d{1,2}[\/.-])(20\d{2})\b/gi;

export function findReferences(text: string): Refs {
  const resoluciones = new Set<string>();
  for (const match of text.matchAll(RESOLUCION_PATTERN)) {
    const year = match[1] ?? match[4];
    const number = Number(match[2] ?? match[3]);
    resoluciones.add(`${year}-${number}`);
  }
  for (const match of text.matchAll(RESOLUCION_FECHA_PATTERN)) resoluciones.add(`${match[2]}-${Number(match[1])}`);
  return { expedientes: findExpedientes(text), resoluciones: [...resoluciones] };
}

export function findExpedientes(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(EXPEDIENTE_PATTERN)) {
    found.add(`${Number(match[1])}/${match[2]}`);
  }
  return [...found];
}

export function normalizeExpediente(value: string): string | null {
  const match = value.match(/(\d{1,6})\s*\/\s*(20\d{2})/);
  return match ? `${Number(match[1])}/${match[2]}` : null;
}

// ---------------------------------------------------------------------------
// Boletín Oficial de la Provincia de Sevilla (BOP)
//
// Each bulletin has a public page listing all its notices with the issuing town
// (one request per day; days without a bulletin answer 404). The notice search is
// behind a reCAPTCHA and is not used. Gines notices are archived like board documents
// and linked to board entries through shared expediente / resolution numbers.

// Minor contracts from the e-office, weekly (Mondays 05:00 UTC). See src/contracts.ts.

export function cleanText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

// Short fingerprint of the prompt and schema: changes whenever either changes, so every
// summary can be traced to the exact instructions the model got (see git history).
let promptHash: Promise<string> | null = null;
export function promptVersion(): Promise<string> {
  promptHash ??= crypto.subtle
    .digest("SHA-256", new TextEncoder().encode(EXTRACTION_PROMPT + JSON.stringify(EXTRACTION_SCHEMA)))
    .then((d) => [...new Uint8Array(d)].slice(0, 6).map((b) => b.toString(16).padStart(2, "0")).join(""));
  return promptHash;
}
