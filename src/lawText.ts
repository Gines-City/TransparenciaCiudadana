// Turning the PDF of a municipal regulation into structured, linkable text (src/normativa.ts):
// repair text printed with a shifted font, cut the town's notice out of a provincial bulletin
// page, separate the council's agreement from the regulation itself, and split the regulation
// into its preamble, titles, chapters, articles and provisions. All deterministic: the text is
// shown in full and must be the published one.

// ---------------------------------------------------------------------------------------
// Shifted font. Some BOP pages embed a font whose codes are 29 below the letters ("GHXQ" is
// "deun") and whose spaces are not characters at all. A run is shifted when it has almost no
// vowels but decodes to text with a normal share of them.

const SHIFT_SPECIAL: Record<string, string> = { y: "ó", t: "í", p: "é", i: "á", x: "ú", q: "ñ", "¿": "fi", "©": "«", "ª": "»" };
const vowelShare = (s: string) => (s.match(/[aeiouáéíóúAEIOUÁÉÍÓÚ]/g)?.length ?? 0) / Math.max(1, s.replace(/[^\p{L}]/gu, "").length);
const decodeShifted = (s: string) => [...s].map((c) => (c >= "!" && c <= "]" ? String.fromCharCode(c.charCodeAt(0) + 29) : SHIFT_SPECIAL[c] ?? c)).join("");

export type ShiftedRun = { start: number; end: number; decoded: string };

// Runs of shifted text in a line, decoded but without spaces (they were never in the PDF).
export function shiftedRuns(line: string): ShiftedRun[] {
  const out: ShiftedRun[] = [];
  for (const m of line.matchAll(/[!-\]yt pixq¿©ª]{6,}/g)) {
    const run = m[0].replace(/\s+$/, "");
    if (run.includes(" ") || run.length < 6) continue;
    const decoded = decodeShifted(run);
    // Shifted lower-case letters are capitals in the PDF ("GHXQ"): a run made mostly of digits
    // and signs is a figure or a law number ("720,00", "2/2004,", "38/2003,"), never shifted.
    const letters = run.match(/[A-Z\]]/g)?.length ?? 0;
    if (letters < 4 || letters / run.length < 0.6) continue;
    if (vowelShare(run) < 0.25 && vowelShare(decoded) > 0.3 && /^[\p{L}\d«»,.;:()\-–—'"/%ºª]+$/u.test(decoded)) out.push({ start: m.index!, end: m.index! + run.length, decoded });
  }
  return out;
}

export function hasShiftedText(text: string): boolean {
  return text.split("\n").some((line) => shiftedRuns(line).length > 0);
}

// Replace the shifted runs of a text; respace(decoded) may put the missing spaces back (a model
// does it in src/normativa.ts); its answer is used only if it changes nothing but spaces.
export async function repairShifted(text: string, respace?: (runs: string[]) => Promise<string[] | null>): Promise<string> {
  const lines = text.split("\n");
  const found = lines.map(shiftedRuns);
  const all = found.flat().map((r) => r.decoded);
  if (!all.length) return text;
  const spaced = respace ? await respace(all).catch(() => null) : null;
  const strip = (s: string) => s.replace(/\s+/g, "");
  let k = 0;
  return lines
    .map((line, i) => {
      let out = "";
      let at = 0;
      for (const run of found[i]) {
        const candidate = spaced?.[k];
        const fixed = candidate && strip(candidate) === strip(run.decoded) ? candidate.trim() : run.decoded;
        out += line.slice(at, run.start) + fixed;
        at = run.end;
        k += 1;
      }
      return out + line.slice(at);
    })
    .join("\n");
}

// ---------------------------------------------------------------------------------------
// Bulletin pages: the PDF often is a page of the Boletín Oficial de la Provincia with notices of
// other towns. The town's notice starts at a line with its name in capitals and ends at the
// notice reference ("36W-6907").

const BOP_HEADER = /^(?:\d+\s+)?Bolet[íi]n Oficial de la provincia de [A-Za-zÁÉÍÓÚáéíóúñ]+\.? N[úu]mero \d+.*$|^.*\d{4}\s+Bolet[íi]n Oficial de la provincia de [A-Za-zÁÉÍÓÚáéíóúñ]+\.? N[úu]mero \d+(?:\s+\d+)?$/i;
const NOTICE_END = /^\d{1,4}[A-Z]{1,3}-\d{2,6}(?:[A-Z])?$/;
const SEPARATOR = /^[—–\-_\s]{3,}$/;

export function isolateNotice(text: string, town: string): string {
  const lines = text.split("\n");
  if (!lines.some((l) => BOP_HEADER.test(l.trim()))) return text;
  const name = town.toUpperCase();
  const starts = lines.map((l, i) => (l.trim().toUpperCase() === name ? i : -1)).filter((i) => i >= 0);
  if (!starts.length) return text;
  // The longest notice of the town on these pages is the regulation.
  const notices = starts.map((s) => {
    let e = lines.findIndex((l, i) => i > s && NOTICE_END.test(l.trim()));
    if (e < 0) e = lines.length;
    return lines.slice(s + 1, e);
  });
  const notice = notices.sort((a, b) => b.join("\n").length - a.join("\n").length)[0];
  return notice.filter((l) => !BOP_HEADER.test(l.trim()) && !SEPARATOR.test(l.trim())).join("\n");
}

// Page furniture of the council's own PDFs (e-office footers, validation codes) and the
// department letterhead repeated at the top of every page ("INTERVENCIÓN").
const FURNITURE = /^(?:P[áa]gina \d+ de un total de \d+|Cód\.? Validación:.*|Verificación:.*|Documento firmado electrónicamente.*|P[áa]gina \d+ de \d+|(?:Calle|C\/|Plaza|Pza\.|Avda\.|Avenida)\s.{5,90}Tfno\..*|HASH:.*|Fecha Firma:.*|Número: \d{4}-\d+ Fecha: .*|INTERVENCI[ÓO]N|SECRETAR[ÍI]A(?: GENERAL)?|TESORER[ÍI]A)$/i;
// The footer's first line, "Ayuntamiento de Gines", only next to the address line: alone it
// may be the end of a sentence that wrapped ("… aprobada por el" / "Ayuntamiento de Gines").
const FOOTER_NAME = /^Ayuntamiento de [A-ZÁÉÍÓÚ][\wáéíóú]+$/;
const ADDRESS = /^(?:Calle|C\/|Plaza|Pza\.|Avda\.|Avenida)\s.{5,90}Tfno\./i;

export function stripFurniture(text: string): string {
  const lines = text.split("\n");
  return lines
    .filter((l, i) => {
      const t = l.trim();
      if (FURNITURE.test(t) || BOP_HEADER.test(t)) return false;
      return !(FOOTER_NAME.test(t) && (ADDRESS.test(lines[i + 1]?.trim() ?? "") || ADDRESS.test(lines[i - 1]?.trim() ?? "")));
    })
    .join("\n");
}

// ---------------------------------------------------------------------------------------
// Structure

export type Block = {
  tipo: "titulo" | "capitulo" | "seccion" | "articulo" | "disposicion" | "anexo" | "preambulo";
  etiqueta: string; // "Artículo 12", "Capítulo II", "Disposición final primera"
  titulo: string | null; // "Objeto", "Disposiciones generales"
  ancla: string; // "articulo-12", "capitulo-2", "disposicion-final-primera"
  parrafos: string[];
};

export type Regulation = {
  titulo: string | null; // as printed in the text ("ORDENANZA MUNICIPAL REGULADORA DE …")
  anuncio: string[]; // the agreement around it (approval, public information)
  bloques: Block[];
};

const UPPER_SHARE = (s: string) => (s.match(/[A-ZÁÉÍÓÚÑ]/g)?.length ?? 0) / Math.max(1, s.match(/\p{L}/gu)?.length ?? 1);
// The regulation's title; the council's tax ordinances are numbered and may start with the
// tax itself: "NÚMERO 14.- TASA POR EL SERVICIO DE ESCUELA …" (only after the number).
const DOC_TITLE = /^[“"«']?\s*(?:N[ÚU]M(?:ERO|\.)\s*\d+\s*[.\-–—]+\s*(?:TASAS?|IMPUESTOS?|PRECIOS?\s+P[ÚU]BLICOS?)\b|(?:N[ÚU]M(?:ERO|\.)\s*\d+\s*[.\-–—]+\s*)?(?:TEXTO\s+(?:ÍNTEGRO|DEFINITIVO)\s+DE\s+LA\s+)?(?:ORDENANZA|REGLAMENTO|ESTATUTOS?|BASES|NORMAS|NORMATIVA|PLAN|CARTA)\b)/i;
const ROMAN = "[IVXLC]+";
const ORDINALS = "primer[oa]?|segund[oa]|tercer[oa]?|cuart[oa]|quint[oa]|sext[oa]|s[ée]ptim[oa]|octav[oa]|noven[oa]|d[ée]cim[oa]|[úu]nic[oa]";

const H_TITULO = new RegExp(`^T[ÍI]TULO\\s+(${ROMAN}|PRELIMINAR|\\d+|${ORDINALS})\\b\\.?\\s*[.:\\-–—]*\\s*(.*)$`, "i");
const H_CAPITULO = new RegExp(`^CAP[ÍI]TULO\\s+(${ROMAN}|\\d+(?:\\.\\d+)?|${ORDINALS})\\b\\.?\\s*[.:\\-–—]*\\s*(.*)$`, "i");
// Parts numbered in Roman numerals, in capitals, above the articles of some tax ordinances:
// "I.- FUNDAMENTO, NATURALEZA Y OBJETO.", "II. HECHO IMPONIBLE".
const H_PARTE = new RegExp(`^(${ROMAN})\\s*[.\\-–—]+\\s*([A-ZÁÉÍÓÚÑ][^a-z]{3,140})$`);
const H_SECCION = new RegExp(`^SECCI[ÓO]N\\s+(\\d+|${ROMAN}|${ORDINALS})[ªºa]?\\.?\\s*[.:\\-–—]*\\s*(.*)$`, "i");
// "Artículo 12. Objeto.", "ARTÍCULO 1.- DENOMINACIÓN.-", "Art. 3.º", "Artículo 7 bis." — not
// "artículo 10.1 como …" (a reference that wrapped to the start of a line).
const H_ARTICULO = /^(?:Art[íi]culo|ART[ÍI]CULO|Art\.)\s*(\d{1,3})\s*(?:\.?\s*[ºo°])?\s*((?:bis|ter|qu[aá]ter)\b)?(?!\s*\.\d|\d|\s+de\s|\s+del\s)\s*[.:\-–—]*\s*(.*)$/;
const H_DISPOSICION = new RegExp(`^DISPOSICI[ÓO]N(ES)?\\s+(ADICIONAL|TRANSITORIA|DEROGATORIA|FINAL)(?:ES)?\\s*(${ORDINALS}|\\d+)?\\b\\.?\\s*[.:\\-–—]*\\s*(.*)$`, "i");
const H_ANEXO = new RegExp(`^ANEXO\\s*(${ROMAN}|\\d+|[ÚU]NICO)?\\b\\.?\\s*[.:\\-–—]*\\s*(.*)$`, "i");
// Bases: "Base 1. Objeto.", "BASE IV.", "Base primera.-"
const H_BASE = new RegExp(`^BASE\\s+(\\d{1,2}|${ROMAN}|${ORDINALS})[ªº]?\\b\\.?\\s*[.:\\-–—]*\\s*(.*)$`, "i");
// Numbered headings in capitals: "5.- ANULACIÓN EN CASOS DE RIESGOS CLIMATOLÓGICOS"
const H_NUMBERED = /^(\d{1,2})\s*[.ºª]?\s*[-–—.)]\s*([A-ZÁÉÍÓÚÑ][^a-z]{3,140})$/;
const H_PREAMBULO = /^(?:EXPOSICI[ÓO]N\s+DE\s+MOTIVOS|PRE[ÁA]MBULO|INTRODUCCI[ÓO]N)\s*[.:]?\s*$/i;
// After the regulation, the agreement goes on ("Segundo. Someter a información pública …").
const AGREEMENT_TAIL = /^(?:SEGUNDO|TERCERO|CUARTO|QUINTO|Segundo|Tercero|Cuarto|Quinto)\s*[.:\-–—]+\s*(?:Someter|Exponer|Publicar|Ordenar|Dar|Facultar|Notificar|Remitir|Considerar|Que)|^Lo que se hace p[úu]blico|^En [A-ZÁÉÍÓÚ][\wáéíóúñ]+,? a \d{1,2} de [a-z]+ de \d{4}/;

const slug = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// Word boundaries are written (?<!\p{L}) and not \b: in JavaScript \b treats accented letters
// as non-word characters, so "tipología" would end in the word "a" and "año" in "o".

// Headings printed in capitals read better in sentence case.
// Names that keep their capitals: the town, its council and common acronyms.
const PROPER = [/\bayuntamiento\b/g, /\bgines\b/g, /\bandaluc[ií]a\b/g, /\bsevilla\b/g, /\bespaña\b/g];
const KEEP = [/polic[íi]a local/, /junta de gobierno local/, /seguridad social/, /casa de (?:la )?cultura/, /carlos cano/];
const ACRONYMS = /\b(vmp|iva|ibi|bop|boe|boja|dni|nif|cif|api|pgou|lbrl|lpacap)\b/g;

// Headings typed In Title Case ("Fundamento, Naturaleza y Hecho Imponible") read like the rest,
// in sentence case; and the stray space before a comma or missing after a full stop goes
// ("Exenciones , Reducciones", "Fiscales.Exenciones"). Letters and words are not changed.
export function headingCase(s: string): string {
  let t = s.replace(/\s+,/g, ",").replace(/,(?=\p{L})/gu, ", ").replace(/(\p{Ll})\.(\p{Lu})/gu, "$1. $2").replace(/\s{2,}/g, " ");
  const words = t.split(" ").slice(1).filter((w) => /^\p{L}{4,}/u.test(w));
  const titled = words.filter((w) => /^\p{Lu}\p{Ll}+/u.test(w));
  if (!titled.length || titled.length * 2 < words.length) return t;
  const original = t;
  t = t.replace(/(?<=\s)(\p{Lu})(\p{Ll}*)(?!\p{L})/gu, (_, c: string, rest: string) => c.toLowerCase() + rest);
  // Names keep their capitals, as printed.
  for (const re of [...PROPER, ...KEEP]) {
    for (const m of original.matchAll(new RegExp(re.source, "giu"))) t = t.slice(0, m.index) + m[0] + t.slice(m.index + m[0].length);
  }
  return t.replace(/([.:]\s+)(\p{Ll})/gu, (_, sep: string, c: string) => sep + c.toUpperCase());
}

export function sentenceCase(s: string): string {
  const t = s.replace(/[.\-–—:\s]+$/, "").trim();
  const capitalFirst = (x: string) => x.replace(/\p{L}/u, (c) => c.toUpperCase());
  if (UPPER_SHARE(t) < 0.8) return capitalFirst(t);
  let lower = t.toLowerCase();
  for (const re of PROPER) lower = lower.replace(re, (w) => w.charAt(0).toUpperCase() + w.slice(1));
  lower = lower.replace(ACRONYMS, (w) => w.toUpperCase());
  // A heading of two sentences ("ACTIVIDADES RECREATIVAS. TERRAZAS Y VELADORES").
  lower = lower.replace(/([.:]\s+)(\p{Ll})/gu, (_, sep: string, c: string) => sep + c.toUpperCase());
  return capitalFirst(lower);
}

// "Objeto. La presente …" on the heading line: a short first sentence is the article's title.
function splitHeadingRest(rest: string): { titulo: string | null; texto: string } {
  const r = rest.trim();
  if (!r) return { titulo: null, texto: "" };
  const m = r.match(/^(.{2,110}?)[.:](?:[-–—]+)?(?:\s+|$)(.*)$/);
  if (m && !/(?<!\p{L})(?:de|del|la|el|los|las|y|en|a|por|con)$/iu.test(m[1]) && m[1].split(" ").length <= 14) return { titulo: sentenceCase(m[1]), texto: m[2] };
  // "Artículo 1.- Objeto": a short heading with no sentence after it.
  if (!/[.;:,]/.test(r) && r.split(" ").length <= 12 && !/(?<!\p{L})(?:de|del|la|el|los|las|y|en|a|por|con)$/iu.test(r)) return { titulo: sentenceCase(r), texto: "" };
  // In capitals, a heading may list several things: "EXENCIONES, REDUCCIONES Y BONIFICACIONES".
  if (UPPER_SHARE(r) > 0.85 && !/[.;:]/.test(r) && r.split(" ").length <= 16) return { titulo: sentenceCase(r), texto: "" };
  return { titulo: null, texto: r };
}

// Lines → paragraphs. A new paragraph starts with a line that starts like one (capital, number,
// list marker) when the text before it ends a sentence, when the line before stopped well short
// of the usual width (the PDF broke the paragraph there), or when the line carries the next
// number or letter of a list ("2." after "1.", "b)" after "a)") even if "1." ends without a stop.
const LIST_MARK = /^(?:(\d{1,3})[.)º°ª]|([a-zñ])\))\s/;
function paragraphs(lines: string[]): string[] {
  const out: string[] = [];
  const widths = lines.map((l) => l.trim().length).filter((n) => n >= 20).sort((a, b) => a - b);
  // The usual line width of this text; with few lines it can't be told, and the rule is off.
  const usual = widths.length >= 6 ? widths[Math.floor(widths.length * 0.75)] : Infinity;
  let current = "";
  let prevLine = "";
  let lastMark: { n: number | null; letter: string | null } | null = null;
  const nextInList = (line: string) => {
    const m = line.match(LIST_MARK);
    if (!m || !lastMark) return false;
    if (m[1] && lastMark.n !== null) return Number(m[1]) === lastMark.n + 1;
    if (m[2] && lastMark.letter) return m[2].charCodeAt(0) === lastMark.letter.charCodeAt(0) + 1;
    return false;
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      if (current) out.push(current), (current = "");
      prevLine = "";
      continue;
    }
    const startsNew = /^(?:[A-ZÁÉÍÓÚÑ¿¡«"“(]|\d+[.)º°ª]|[a-zñ]\)|[–—•·\-]\s)/.test(line);
    const ended = /[.:;»”)]$/.test(current);
    // A short line ending in a comma or a word that needs what follows ("de los", "el") was cut
    // by the layout, not by the end of the paragraph.
    const shortBefore = prevLine.length > 0 && prevLine.length < usual * 0.6 && !/(?:[a-záéíóúñ]-|,|(?<!\p{L})(?:de|del|la|el|lo|los|las|un|una|unos|unas|al|a|en|y|e|o|u|ni|que|por|para|con|sin|sobre|entre|su|sus|se|cuyo|cuya))$/iu.test(prevLine);
    if (current && ((ended || shortBefore) && startsNew || nextInList(line))) {
      out.push(current);
      current = line;
    } else if (current) {
      // Words cut at the end of a line ("adminis-" + "tración"), else a space.
      current = /[a-záéíóúñ]-$/.test(current) && /^[a-záéíóúñ]/.test(line) ? current.slice(0, -1) + line : `${current} ${line}`;
    } else current = line;
    if (current === line) {
      const m = line.match(LIST_MARK);
      if (m) lastMark = { n: m[1] ? Number(m[1]) : null, letter: m[2] ?? null };
    }
    prevLine = line;
  }
  if (current) out.push(current);
  return out.map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean);
}

type Heading = Omit<Block, "parrafos"> & { texto: string; crudo?: string };

function heading(line: string, prev: string): Heading | null {
  const l = line.trim();
  // A heading starts after the end of a sentence (or a previous heading), never mid-sentence.
  const afterBreak = !prev || /[.:;»”)\]]$/.test(prev.trim()) || UPPER_SHARE(prev) > 0.8 || prev.trim().length < 60 || (prev !== line && heading(prev, "") !== null);
  // "Artículo 32. Ejecución subsidiaria." at the start of a line is a heading even after a list
  // item without its full stop, unless the line before leads into it ("previsto en / Artículo 5").
  const articleAtStart = H_ARTICULO.test(l) && !/(?:,|(?<!\p{L})(?:de|del|el|la|los|las|al|a|en|y|e|o|según|conforme|por|con|sus?))$/iu.test(prev.trim());
  if (!afterBreak && !articleAtStart) return null;
  let m: RegExpMatchArray | null;
  if (H_PREAMBULO.test(l)) {
    // Written as printed, with its accent ("PREAMBULO" → "Preámbulo").
    const name = /motivos/i.test(l) ? "Exposición de motivos" : /introduc/i.test(l) ? "Introducción" : "Preámbulo";
    return { tipo: "preambulo", etiqueta: name, titulo: null, ancla: "preambulo", texto: "" };
  }
  if ((m = l.match(H_TITULO))) {
    const { titulo, texto } = splitHeadingRest(m[2]);
    return { tipo: "titulo", etiqueta: `Título ${m[1].toUpperCase()}`, titulo: titulo ?? (m[2] ? sentenceCase(m[2]) : null), ancla: `titulo-${slug(m[1])}`, texto: titulo ? texto : "", crudo: m[2] };
  }
  if ((m = l.match(H_CAPITULO))) {
    return { tipo: "capitulo", etiqueta: `Capítulo ${m[1].toUpperCase()}`, titulo: m[2] ? sentenceCase(m[2]) : null, ancla: `capitulo-${slug(m[1])}`, texto: "", crudo: m[2] };
  }
  if ((m = l.match(H_PARTE)) && UPPER_SHARE(m[2]) > 0.85 && /^(?:I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII|XIV|XV)$/.test(m[1])) {
    return { tipo: "capitulo", etiqueta: m[1], titulo: sentenceCase(m[2]), ancla: `parte-${m[1].toLowerCase()}`, texto: "", crudo: m[2] };
  }
  if ((m = l.match(H_SECCION))) {
    return { tipo: "seccion", etiqueta: `Sección ${m[1]}`, titulo: m[2] ? sentenceCase(m[2]) : null, ancla: `seccion-${slug(m[1])}`, texto: "", crudo: m[2] };
  }
  if ((m = l.match(H_ARTICULO))) {
    const num = `${Number(m[1])}${m[2] ? ` ${m[2].toLowerCase()}` : ""}`;
    const { titulo, texto } = splitHeadingRest(m[3]);
    return { tipo: "articulo", etiqueta: `Artículo ${num}`, titulo, ancla: `articulo-${slug(num)}`, texto };
  }
  if ((m = l.match(H_BASE))) {
    const n = m[1];
    const { titulo, texto } = splitHeadingRest(m[2]);
    return { tipo: "articulo", etiqueta: `Base ${/^\d+$/.test(n) ? Number(n) : n.toUpperCase()}`, titulo, ancla: `base-${slug(n)}`, texto, ...(texto ? {} : { crudo: m[2].replace(/[.:]\s*$/, "") }) };
  }
  if ((m = l.match(H_NUMBERED)) && UPPER_SHARE(m[2]) > 0.85) {
    return { tipo: "articulo", etiqueta: String(Number(m[1])), titulo: sentenceCase(m[2]), ancla: `apartado-${Number(m[1])}`, texto: "", crudo: m[2] };
  }
  if ((m = l.match(H_DISPOSICION))) {
    // "DISPOSICIONES FINALES": one heading over several provisions, kept in the plural.
    const plural = Boolean(m[1]);
    const kind = m[2].toLowerCase();
    const n = m[3] ? m[3].toLowerCase() : "";
    const { titulo, texto } = splitHeadingRest(m[4]);
    const name = plural ? `Disposiciones ${kind === "final" ? "finales" : `${kind}s`}` : `Disposición ${kind}${n ? ` ${n}` : ""}`;
    return { tipo: "disposicion", etiqueta: name, titulo, ancla: `${plural ? "disposiciones" : "disposicion"}-${slug(`${plural ? name.split(" ")[1] : kind} ${n}`)}`, texto };
  }
  if ((m = l.match(H_ANEXO)) && (l.length < 120 || UPPER_SHARE(l) > 0.7)) {
    return { tipo: "anexo", etiqueta: `Anexo${m[1] ? ` ${m[1].toUpperCase()}` : ""}`, titulo: m[2] ? sentenceCase(m[2]) : null, ancla: `anexo-${slug(m[1] ?? "unico")}`, texto: "" };
  }
  return null;
}

// A printed table of contents ("ÍNDICE", then the headings with leader dots and page numbers):
// the regulation's own headings follow it, so it goes from the "Índice" line to the second time
// the first heading after it appears. Left as it is when that can't be found.
function dropPrintedIndex(lines: string[]): string[] {
  const at = lines.findIndex((l) => /^[ÍI]NDICE:?$/i.test(l));
  if (at < 0) return lines;
  const first = lines.findIndex((l, i) => i > at && heading(l.replace(/[\s_.…·]+\d{1,3}$/, ""), "") !== null);
  if (first < 0 || first > at + 6) return lines;
  const label = heading(lines[first].replace(/[\s_.…·]+\d{1,3}$/, ""), "")!.etiqueta;
  const body = lines.findIndex((l, i) => i > first && !/[_.…·]{3,}\s*\d{1,3}$/.test(l) && heading(l, lines[i - 1] ?? "")?.etiqueta === label);
  return body < 0 ? lines : [...lines.slice(0, at), ...lines.slice(body)];
}

export function parseRegulation(text: string): Regulation {
  const lines = dropPrintedIndex(text.split("\n").map((l) => l.trim()));
  // Where the regulation starts: its title in capitals, else the first article or preamble.
  // Not a line that continues a sentence ("… Aprobar inicialmente la ORDENANZA … DE LAS" / "BASES PARA …").
  let start = lines.findIndex((l, i) => DOC_TITLE.test(l) && UPPER_SHARE(l) > 0.7 && l.length > 12 && i < lines.length - 5 && !/(?<!\p{L})(?:de|del|la|las|el|los|a|y|en)$/iu.test(lines[i - 1] ?? ""));
  let titulo: string | null = null;
  if (start >= 0) {
    let end = start;
    while (end + 1 < lines.length && !/\.["”»]?$/.test(lines[end]) && UPPER_SHARE(lines[end + 1]) > 0.8 && lines[end + 1].length >= 2 && !heading(lines[end + 1], lines[end])) end += 1;
    titulo = sentenceCase(lines.slice(start, end + 1).join(" ").replace(/^[“"«'\s]+|[”"»'.\s]+$/g, ""));
    start = end + 1;
  } else {
    start = lines.findIndex((l, i) => heading(l, lines[i - 1] ?? "") !== null);
    if (start < 0) start = 0;
  }
  const anuncio = lines.slice(0, Math.max(0, start - (titulo ? 1 : 0)));
  const bloques: Block[] = [];
  let tail: string[] = [];
  let current: (Block & { lines: string[] }) | null = null;
  const intro: string[] = [];
  for (let i = start; i < lines.length; i += 1) {
    const line = lines[i];
    if (bloques.length && AGREEMENT_TAIL.test(line)) {
      tail = lines.slice(i);
      // A bulletin page goes on with the next town's notice after the signature and the notice's
      // registration code ("… Romualdo Garrido Sánchez 15W-5092").
      const code = tail.findIndex((l) => /\b\d{1,2}[A-Z]{1,2}-\d{3,6}\b/.test(l));
      if (code >= 0) tail = tail.slice(0, code + 1);
      break;
    }
    const h = heading(line, lines[i - 1] ?? "");
    if (h) {
      // A heading in capitals that wraps onto the next line(s): "… DEL SERVICIO DE" / "DEPORTES MUNICIPAL."
      // Bases in capitals too: "BASE XI. VALORACIÓN Y ADJUDICACIÓN DE LAS FINCAS" / "RESULTANTES."
      const capsBase = h.tipo === "articulo" && h.etiqueta.startsWith("Base ") && !h.texto;
      const structural = h.tipo === "capitulo" || h.tipo === "titulo" || h.tipo === "seccion" || h.tipo === "anexo" || (h.tipo === "articulo" && /^\d+$/.test(h.etiqueta)) || capsBase;
      if (structural && h.titulo && UPPER_SHARE(line) > 0.8) {
        let raw = h.crudo ?? h.titulo;
        // Lines in capitals up to the next heading belong to this one, even after a full stop
        // ("… RUIDO VECINAL." / "INSTALACIONES EDIFICACIONES.").
        const capsUntilHeading = (k: number) => {
          let j = k;
          while (lines[j] && UPPER_SHARE(lines[j]) > 0.8 && lines[j].length < 120 && !heading(lines[j], lines[j - 1] ?? "")) j += 1;
          return j > k && j - k <= 2 && lines[j] !== undefined && heading(lines[j], lines[j - 1] ?? "") !== null;
        };
        while (lines[i + 1] && UPPER_SHARE(lines[i + 1]) > 0.8 && lines[i + 1].length < 120 && !heading(lines[i + 1], lines[i]) && (!/[.:]$/.test(lines[i]) || capsUntilHeading(i + 1))) {
          raw = `${raw} ${lines[i + 1]}`;
          i += 1;
        }
        h.titulo = sentenceCase(raw);
        h.texto = "";
      }
      // A heading in mixed case that wraps: "Capítulo I. Trabajos … susceptibles de" / "producir
      // ruidos y/o vibraciones." (the second line starts in lower case and ends the heading).
      if ((structural || h.tipo === "articulo") && h.titulo && !h.texto && !/[.:]$/.test(line) && lines[i + 1] && /^\p{Ll}/u.test(lines[i + 1]) && lines[i + 1].length < 90 && /[.:]$/.test(lines[i + 1]) && !heading(lines[i + 1], line)) {
        h.titulo = sentenceCase(`${h.titulo} ${lines[i + 1].replace(/[.:]$/, "")}`);
        i += 1;
      }
      // A chapter or title whose name is on the next line, in capitals.
      // Or in mixed case, alone and short, when a heading follows it ("Título II" / "Limpieza de la
      // vía pública" / "Capítulo 2.1. …").
      if ((h.tipo === "capitulo" || h.tipo === "titulo" || h.tipo === "seccion" || h.tipo === "anexo") && !h.titulo && lines[i + 1] && !heading(lines[i + 1], line) && lines[i + 1].length < 120 && (UPPER_SHARE(lines[i + 1]) > 0.8 || (lines[i + 1].length < 80 && !/[.,;:]$/.test(lines[i + 1]) && lines[i + 2] !== undefined && heading(lines[i + 2], lines[i + 1]) !== null))) {
        h.titulo = sentenceCase(lines[i + 1]);
        i += 1;
      }
      // An article whose title goes on to the next line ("Artículo 83: Infracciones relativas a
      // actividades … sujetas o no a licencia de" / "actividad."): joined when that line ends the
      // title with a full stop and the whole reads as a title.
      if (h.tipo === "articulo" && !h.titulo && h.texto && !/[.:;]/.test(h.texto) && lines[i + 1] && lines[i + 1].length < 90 && /[.:]$/.test(lines[i + 1]) && !heading(lines[i + 1], line)) {
        const joined = `${h.texto} ${lines[i + 1]}`.replace(/[.:]$/, "");
        if (joined.split(" ").length <= 22 && !/[.;:]/.test(joined)) {
          h.titulo = sentenceCase(joined);
          h.texto = "";
          i += 1;
        }
      }
      // An article whose title is alone on the next line ("Artículo 1." / "Objeto.").
      if (h.tipo === "articulo" && !h.titulo && !h.texto && lines[i + 1] && lines[i + 1].length < 90 && /\.$/.test(lines[i + 1]) && lines[i + 1].split(" ").length <= 12) {
        h.titulo = sentenceCase(lines[i + 1]);
        i += 1;
      }
      current = { tipo: h.tipo, etiqueta: h.etiqueta, titulo: h.titulo, ancla: h.ancla, parrafos: [], lines: h.texto ? [h.texto] : [] };
      bloques.push(current);
      continue;
    }
    if (current) current.lines.push(line);
    else intro.push(line);
  }
  // Text between the title and the first heading is a preamble.
  const introText = intro.filter(Boolean);
  // A single short line with no full stop is an unnumbered heading ("Disposiciones generales"
  // above Artículo 1, where the printed text forgot "Título I"), not a preamble.
  if (introText.length === 1 && introText[0].length < 60 && !/[.;:,]$/.test(introText[0]) && bloques.length) {
    bloques.unshift({ tipo: "titulo", etiqueta: sentenceCase(introText[0]), titulo: null, ancla: slug(introText[0]), parrafos: [], lines: [] } as Block & { lines: string[] });
  } else if (introText.length) bloques.unshift({ tipo: "preambulo", etiqueta: "Preámbulo", titulo: null, ancla: "preambulo", parrafos: [], lines: intro } as Block & { lines: string[] });
  // A table of contents at the start repeats the headings with at most a short line each: an
  // entry whose heading appears again later with more text is dropped.
  const size = (b: Block) => ((b as Block & { lines?: string[] }).lines ?? []).join(" ").length;
  for (let i = bloques.length - 1; i >= 0; i -= 1) {
    const b = bloques[i];
    if (size(b) > 160) continue;
    // Same label and title (a regulation may number two different titles alike).
    const key = (x: Block) => `${x.tipo}|${x.etiqueta}|${slug(x.titulo ?? "").slice(0, 24)}`;
    const structural = b.tipo === "titulo" || b.tipo === "capitulo" || b.tipo === "seccion";
    const again = bloques.slice(i + 1).find((x) => (structural ? key(x) === key(b) : x.etiqueta === b.etiqueta && x.tipo === b.tipo));
    const beforeFirst = i < bloques.findIndex((x) => x.etiqueta === "Artículo 1");
    if (again && (structural || beforeFirst || size(again) >= size(b))) bloques.splice(i, 1);
  }
  // Unique anchors (a reform may repeat "Artículo 1").
  const seen = new Map<string, number>();
  for (const b of bloques as (Block & { lines?: string[] })[]) {
    if (b.titulo) b.titulo = headingCase(b.titulo);
    // A space typed before a comma ("Exenciones , reducciones") is not part of the text.
    b.parrafos = paragraphs(b.lines ?? []).map((x) => x.replace(/(?<=\S) +,/g, ","));
    delete b.lines;
    const n = (seen.get(b.ancla) ?? 0) + 1;
    seen.set(b.ancla, n);
    if (n > 1) b.ancla = `${b.ancla}-${n}`;
  }
  return { titulo, anuncio: paragraphs([...anuncio, ...(tail.length ? ["", ...tail] : [])]), bloques };
}

// ---------------------------------------------------------------------------------------
// Laws cited in the text, linked to their official consolidated text in the BOE through the
// European Legislation Identifier, built from the number and date in the citation itself.

const MONTHS: Record<string, string> = { enero: "01", febrero: "02", marzo: "03", abril: "04", mayo: "05", junio: "06", julio: "07", agosto: "08", septiembre: "09", setiembre: "09", octubre: "10", noviembre: "11", diciembre: "12" };
const CITATION = /\b(Ley Orgánica|Ley|Real Decreto Legislativo|Real Decreto-ley|Real Decreto|Decreto Legislativo|Decreto)\s+(\d{1,4})\/(\d{4}),?\s+de\s+(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\b/gi;

export type Citation = { start: number; end: number; url: string; norma: string };

export function citations(text: string): Citation[] {
  const out: Citation[] = [];
  for (const m of text.matchAll(CITATION)) {
    const kind = m[1].toLowerCase();
    const [num, year, day, month] = [m[2], m[3], m[4].padStart(2, "0"), MONTHS[m[5].toLowerCase()]];
    // Andalusian norms ("… de Andalucía", "andaluz…" just after the citation) are in BOJA.
    const after = text.slice(m.index! + m[0].length, m.index! + m[0].length + 160);
    const andalusian = /andaluc|andaluz/i.test(after.split(/[;)]|\.\s/)[0]) && (kind === "ley" || kind.startsWith("decreto"));
    const type = kind === "ley orgánica" ? "lo" : kind === "ley" ? "l" : kind === "real decreto legislativo" ? "rdlg" : kind === "real decreto-ley" ? "rdl" : kind === "real decreto" ? "rd" : kind === "decreto legislativo" ? "dlg" : "d";
    // The BOE republishes Andalusian laws (es-an) but not regional decrees; plain "Decreto" is regional.
    if (type === "d" || type === "dlg" || (andalusian && type !== "l")) continue;
    const url = `https://www.boe.es/eli/${andalusian ? "es-an" : "es"}/${type}/${year}/${month}/${day}/${num}`;
    out.push({ start: m.index!, end: m.index! + m[0].length, url, norma: m[0] });
  }
  return out;
}
