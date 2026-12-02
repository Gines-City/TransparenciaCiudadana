// What the minor-contract notices say about how each contract was made: tramitación
// (ordinary, urgent, emergency), type, plazo de ejecución and órgano de contratación. The
// notices store them as printed (src/contracts.ts); this file groups and converts them when a
// page is built, so a better rule applies to every contract without reading them again.
// Used by /contratos (src/contractsPage.ts) and the chips next to each contract.

import I from "@instancia/instancia";
import type { MinorContract } from "./fiestas";
import { tenures } from "./government";
import type { Delegacion } from "./instance";
import { esc } from "./pages";

export const LAW = "https://www.boe.es/eli/es/l/2017/11/08/9";

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9ñ]+/g, " ")
    .trim();

// ---------------------------------------------------------------------------------------
// Tramitación (Ley 9/2017, arts. 116–120)

export type Tramitacion = "Ordinaria" | "Urgente" | "Emergencia";
export const TRAMITACIONES: Tramitacion[] = ["Ordinaria", "Urgente", "Emergencia"];

// The three kinds of the law; any other wording is returned as printed, so it shows up.
export function tramitacionOf(c: MinorContract): string | null {
  const raw = c.tramitacion?.trim();
  if (!raw) return null;
  const f = fold(raw);
  if (f.startsWith("ordinari")) return "Ordinaria";
  if (f.startsWith("urgen")) return "Urgente";
  if (f.startsWith("emergen")) return "Emergencia";
  return raw;
}

// ---------------------------------------------------------------------------------------
// Plazo de ejecución: free text ("60 días", "seis meses", "1 AÑO", "del 23 de junio al 4 de
// septiembre", "10"). Only an amount with its unit is converted to days; dates, bare numbers
// and anything else are kept apart, never guessed. A month counts as 30 days, a year as 365.

export type Plazo = {
  tipo: "plazo" | "fechas" | "sin-unidad" | "otro";
  dias: number | null;
  etiqueta: string; // "4 meses", "60 días"; for the rest, the text as printed (shortened)
  texto: string;
};

const WORDS: Record<string, number> = {
  un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9,
  diez: 10, once: 11, doce: 12, quince: 15, veinte: 20, treinta: 30
};
const UNITS: { re: RegExp; days: number; one: string; many: string }[] = [
  { re: /^horas?$/, days: 1 / 24, one: "hora", many: "horas" },
  { re: /^(?:dias?|jornadas?)$/, days: 1, one: "día", many: "días" },
  { re: /^semanas?$/, days: 7, one: "semana", many: "semanas" },
  { re: /^mes(?:es)?$/, days: 30, one: "mes", many: "meses" },
  { re: /^anos?$/, days: 365, one: "año", many: "años" }
];
const NUM = `(\\d+(?:[.,]\\d+)?|${Object.keys(WORDS).sort((a, b) => b.length - a.length).join("|")})`;
const UNIT = "(horas?|dias?|jornadas?|semanas?|mes(?:es)?|anos?)";
// "4 meses", "1año", "tres meses y medio", "2 MESES Y 10 DÍAS".
// Groups: 1 number, 2 unit, 3 "medio" or a second amount, 4 and 5 its number and unit.
const AMOUNT = new RegExp(`(?:^|[^a-z0-9])${NUM}\\s*${UNIT}(?![a-z])(?:\\s+y\\s+(medio|${NUM}\\s*${UNIT}(?![a-z])))?`);
const MONTHS = /\b(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\b/;
const NUMERIC_DATE = /\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/;

const number = (s: string) => WORDS[s] ?? Number(s.replace(",", "."));
const unitOf = (s: string) => UNITS.find((u) => u.re.test(s))!;
const shown = (n: number) => n.toLocaleString("es-ES", { maximumFractionDigits: 1 });
const short = (s: string, max = 40) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

export function plazoOf(text: string | null | undefined): Plazo | null {
  const texto = text?.replace(/\s+/g, " ").trim();
  if (!texto) return null;
  // Lowercase without accents ("AÑO" → "ano"), same length as the original.
  const f = texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  // "1 2 meses": 2 months or a mistyped 12? Not guessed.
  const ambiguous = new RegExp(`\\d\\s+\\d+(?:[.,]\\d+)?\\s*${UNIT}(?![a-z])`).test(f);
  if (ambiguous) return { tipo: "otro", dias: null, etiqueta: short(texto), texto };
  const m = AMOUNT.exec(f);
  if (m) {
    const n = number(m[1]);
    const u = unitOf(m[2]);
    let dias = n * u.days;
    let etiqueta = `${shown(n)} ${n === 1 ? u.one : u.many}`;
    if (m[3] === "medio") {
      dias += 0.5 * u.days;
      etiqueta += " y medio";
    } else if (m[3]) {
      const n2 = number(m[4]);
      const u2 = unitOf(m[5]);
      dias += n2 * u2.days;
      etiqueta += ` y ${shown(n2)} ${n2 === 1 ? u2.one : u2.many}`;
    }
    if (Number.isFinite(dias) && dias > 0) return { tipo: "plazo", dias: Math.max(1, Math.round(dias)), etiqueta, texto };
  }
  if (MONTHS.test(f) || NUMERIC_DATE.test(f)) return { tipo: "fechas", dias: null, etiqueta: short(texto), texto };
  if (/^\d+(?:[.,]\d+)?(?:\s|\(|$)/.test(f)) return { tipo: "sin-unidad", dias: null, etiqueta: short(texto), texto };
  return { tipo: "otro", dias: null, etiqueta: short(texto), texto };
}

// Bands of the plazo in days. A minor contract can't last more than a year (art. 29.8).
export const TRAMOS: { key: string; label: string; max: number }[] = [
  { key: "dia", label: "Un día", max: 1 },
  { key: "semana", label: "Hasta una semana", max: 7 },
  { key: "mes", label: "Hasta un mes", max: 31 },
  { key: "trimestre", label: "Hasta tres meses", max: 92 },
  { key: "semestre", label: "Hasta seis meses", max: 184 },
  { key: "anio", label: "Hasta un año", max: 366 },
  { key: "mas", label: "Más de un año", max: Infinity }
];
export const OTROS_PLAZOS: Record<Exclude<Plazo["tipo"], "plazo">, string> = {
  fechas: "Fechas concretas",
  "sin-unidad": "Número sin unidad",
  otro: "Otro texto"
};
export const tramoOf = (p: Plazo) => (p.dias === null ? null : TRAMOS.find((t) => p.dias! <= t.max)!);
export const overYear = (p: Plazo | null) => Boolean(p && p.dias !== null && p.dias > 366);

// ---------------------------------------------------------------------------------------
// Órgano de contratación and who answers for it

// "Alcalde", "Alcalde.", "ALCALDÍA" → "Alcalde"; a delegación as the decree names it; other
// wording as printed.
export function organoOf(c: MinorContract): string | null {
  const raw = c.organo?.replace(/\s+/g, " ").replace(/[.\s]+$/, "").trim();
  if (!raw) return null;
  const f = fold(raw);
  if (/^alcald/.test(f)) return "Alcalde";
  const known = (I.delegaciones ?? []).find((d) => fold(d.nombre) === f);
  return known?.nombre ?? raw;
}

export type Responsable =
  | { tipo: "alcalde"; nombre: string; slug: string }
  | { tipo: "delegacion"; d: Delegacion }
  // The órgano names a delegación that had ended (or not started) on the contract's date.
  | { tipo: "sin-delegado"; d: Delegacion };

// Who held the órgano on the date of the award, from the mayors' list and the delegation
// decrees. Null when the date or the órgano is unknown.
export function responsableOf(organo: string | null, fecha: string | null): Responsable | null {
  if (!organo || !fecha) return null;
  if (organo === "Alcalde") {
    const t = tenures.find((x) => x.from <= fecha && fecha < x.to);
    return t ? { tipo: "alcalde", nombre: t.nombre, slug: t.slug } : null;
  }
  const same = (I.delegaciones ?? []).filter((d) => d.nombre === organo);
  const current = same.find((d) => d.desde <= fecha && (!d.hasta || fecha < d.hasta));
  if (current) return { tipo: "delegacion", d: current };
  const last = same.filter((d) => d.desde <= fecha).sort((a, b) => b.desde.localeCompare(a.desde))[0] ?? same[0];
  return last ? { tipo: "sin-delegado", d: last } : null;
}

// ---------------------------------------------------------------------------------------
// Chips next to a contract: urgent or emergency processing, over a year, and the plazo.
// Ordinary processing is the norm and gets no chip. The symbol is decoration: the word says it.

export function contractChips(c: MinorContract): string {
  const chips: string[] = [];
  const t = tramitacionOf(c);
  if (t === "Emergencia") chips.push(`<span class="chip chip-emergencia" title="Tramitación de emergencia (Ley 9/2017, art. 120)"><span aria-hidden="true">⚠︎ </span>Emergencia</span>`);
  else if (t === "Urgente") chips.push(`<span class="chip chip-urgente" title="Tramitación urgente (Ley 9/2017, art. 119)"><span aria-hidden="true">» </span>Urgente</span>`);
  else if (t && t !== "Ordinaria") chips.push(`<span class="chip">${esc(t)}</span>`);
  const p = plazoOf(c.duracion);
  if (p) {
    const over = overYear(p);
    const title = p.tipo === "plazo" ? `Plazo de ejecución: ${p.texto}` : `Plazo de ejecución, tal como lo dice el anuncio: ${p.texto}`;
    chips.push(`<span class="chip chip-plazo${over ? " chip-emergencia" : ""}" title="${esc(title)}"><span aria-hidden="true">◷ </span><span class="sr-only">Plazo: </span>${esc(p.etiqueta)}${over ? " · más de un año" : ""}</span>`);
  }
  return chips.length ? `<span class="chips">${chips.join("")}</span>` : "";
}

// The grouped values, for /api/contratos (only for the notices that state them).
export function contractFacets(c: MinorContract): { tramitacionNormalizada?: string; plazoDias?: number | null; organoNormalizado?: string } {
  const t = tramitacionOf(c);
  const p = plazoOf(c.duracion);
  const o = organoOf(c);
  return { ...(t ? { tramitacionNormalizada: t } : {}), ...(p ? { plazoDias: p.dias } : {}), ...(o ? { organoNormalizado: o } : {}) };
}
