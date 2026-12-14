// Where the company behind each minor contract had its registered office on the day of the
// award, as the Registro Mercantil published it (BORME, province edition): the office printed when
// the company was founded ("Domicilio: … (GINES).") or last moved ("Cambio de domicilio social. …
// (BORMUJOS)."). instancias/<slug>/domicilios.json, built by tools/borme/domicilios.py.
//
// Nothing is guessed: no postcode, no CIF digits, no similar names. A contract is matched to a
// company only by its exact name once legal form, accents and punctuation are dropped (or through
// another spelling with the same CIF), and only to a name that belongs to one company in the
// register. Everything else is "sin dato": self-employed people, associations, cooperatives and
// foundations (not in the Registro Mercantil), and companies with no office published since 2009.

import raw from "@instancia/domicilios.json";
import type { MinorContract } from "./fiestas";

// One BORME entry about the office: the municipality, the province it left for, or ilegible when
// BORME cut the field short (the office from then on is unknown).
type Entrada = { fecha: string; municipio?: string; provincia?: string; ilegible?: boolean; fuente: string; entrada: string };
export type DomiciliosData = {
  generado: string;
  fuente: string;
  provincia: string;
  desde: string;
  hasta: string;
  municipio: string;
  sociedades: Record<string, { nombres: string[]; domicilios: Entrada[]; cambiosNombre?: { fecha: string; nombre: string; fuente: string; entrada: string }[] }>;
};

export type Sede =
  | { tipo: "aqui" | "fuera"; lugar: string; desde: string; fuente: string; entrada: string; hoja: string }
  | { tipo: "persona" } // a natural person: never located
  | { tipo: "sinDato"; hoja?: string }; // hoja: the company is in the register, its office that day is not known

// A BORME entry: the day's provincial document on boe.es (HTML, no anchor per entry: the number
// finds it) and the same document as the official PDF, the authentic version.
export function bormeLinks(fecha: string, fuente: string, entrada: string) {
  const id = fuente.split("id=")[1] ?? "";
  const [y, m, d] = fecha.split("-");
  return { html: fuente, pdf: id ? `https://www.boe.es/borme/dias/${y}/${m}/${d}/pdfs/${id}.pdf` : null, label: `BORME del ${d}/${m}/${y}, inscripción ${entrada}` };
}

// What the register published about one company since the index starts: offices, moves to
// another province, unreadable offices and changes of name, oldest first.
export function registerOf(hoja: string): { hoja: string; entradas: { fecha: string; texto: string; fuente: string; entrada: string }[] } | null {
  const s = domicilios?.sociedades[hoja];
  if (!s) return null;
  const entradas = [
    ...s.domicilios.map((e) => ({
      fecha: e.fecha,
      texto: e.ilegible ? "Domicilio social (el BORME lo publicó cortado: no se puede leer el municipio)" : e.municipio ? `Domicilio social en ${title(e.municipio)}` : `Traslado del domicilio social a la provincia de ${title(e.provincia ?? "")}`,
      fuente: e.fuente,
      entrada: e.entrada
    })),
    ...(s.cambiosNombre ?? []).map((e) => ({ fecha: e.fecha, texto: `Cambio de denominación a «${e.nombre}»`, fuente: e.fuente, entrada: e.entrada }))
  ].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.entrada.localeCompare(b.entrada));
  return { hoja: hoja.startsWith("?") ? "" : hoja, entradas };
}

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

// Legal forms at the end of a name, as BORME headings and award notices write them. The same rule
// as key() in tools/borme/domicilios.py.
const LEGAL_FORM =
  /(?:^|[\s,.]+)(?:sociedad\s+de\s+responsabilidad\s+limitada|sociedad\s+limitada(?:\s+(?:laboral|profesional|unipersonal|nueva\s+empresa))?|sociedad\s+an[oó]nima(?:\s+(?:laboral|unipersonal|deportiva))?|s\.?\s?l\.?\s?[lupn]?\.?|s\.?\s?a\.?\s?[ul]?\.?|s\.?\s?r\.?\s?l\.?|s\.?\s?c\.?\s?p\.?|s\.?\s?l\.?\s?n\.?\s?e\.?|en\s+liquidaci[oó]n)[\s.,]*$/i;

// "RENTA DE MAQUINARIA, S.L." and "Renta de Maquinaria SL" → "rentademaquinaria"; nothing looser.
export function registryKey(name: string): string {
  let s = name.trim();
  for (let i = 0; i < 3; i++) {
    const next = s.replace(LEGAL_FORM, "");
    if (next === s) break;
    s = next;
  }
  return fold(s);
}

export const domicilios = (raw as unknown as DomiciliosData | null) ?? null;

const lugar = (e: Entrada) => (e.municipio ? title(e.municipio) : `provincia de ${title(e.provincia ?? "")}`);
// "RINCONADA (LA)" → "La Rinconada", "ALCALA DE GUADAIRA" → "Alcala de Guadaira" (BORME writes
// no accents).
const title = (s: string) =>
  s.replace(/^(.*?)\s*\((LA|EL|LOS|LAS)\)$/i, "$2 $1").toLowerCase().replace(/(^|[\s(/-])(\p{L})/gu, (_m, a: string, b: string) => a + b.toUpperCase()).replace(/\b(De|Del|La|Las|Los|El|Y)\b/g, (w) => w.toLowerCase()).replace(/^\p{Ll}/u, (c) => c.toUpperCase());

// The office of every contract's company, by contract id, from the given register data.
export function locator(data: DomiciliosData | null): (contracts: MinorContract[]) => Map<string, Sede> {
  const here = data ? fold(data.municipio) : "";
  // Name → register sheet. A name two sheets share (a company dissolved and its name reused, or
  // two headings that fold the same) says nothing on its own, so it is left out.
  const bySheet = new Map<string, Entrada[]>();
  const byKey = new Map<string, string | null>();
  for (const [hoja, s] of Object.entries(data?.sociedades ?? {})) {
    bySheet.set(hoja, [...s.domicilios].sort((a, b) => a.fecha.localeCompare(b.fecha)));
    for (const k of new Set(s.nombres.map(registryKey))) {
      if (k) byKey.set(k, byKey.has(k) && byKey.get(k) !== hoja ? null : hoja);
    }
  }
  const sheetOf = (name: string | null) => (name ? (byKey.get(registryKey(name)) ?? null) : null);

  // The office in force on a day: the last one published on or before it. With only the year,
  // the office must have been the same all year (published before it, and no move during it).
  const officeOn = (hoja: string, c: Pick<MinorContract, "fecha" | "año">): Sede => {
    const list = bySheet.get(hoja) ?? [];
    const year = c.fecha ? null : (c.año ?? null);
    if (!c.fecha && !year) return { tipo: "sinDato", hoja };
    if (year && list.some((e) => e.fecha.startsWith(year))) return { tipo: "sinDato", hoja };
    const day = c.fecha ?? `${year}-01-01`;
    const before = list.filter((e) => (year ? e.fecha < day : e.fecha <= day));
    const e = before[before.length - 1];
    if (!e || e.ilegible || (!e.municipio && !e.provincia)) return { tipo: "sinDato", hoja };
    return { tipo: e.municipio && fold(e.municipio) === here ? "aqui" : "fuera", lugar: lugar(e), desde: e.fecha, fuente: e.fuente, entrada: e.entrada, hoja };
  };

  // Spellings with the same CIF are one company: if one of them is in the register, so are the
  // others (unless two of them point to different companies).
  return (contracts) => {
    const sheetOfCif = new Map<string, string | null>();
    for (const c of contracts) {
      if (!c.cif || c.personaFisica) continue;
      const h = sheetOf(c.adjudicatario);
      if (h) sheetOfCif.set(c.cif, sheetOfCif.has(c.cif) && sheetOfCif.get(c.cif) !== h ? null : h);
    }
    const out = new Map<string, Sede>();
    for (const c of contracts) {
      if (c.personaFisica) {
        out.set(c.id, { tipo: "persona" });
        continue;
      }
      const h = sheetOf(c.adjudicatario) ?? (c.cif ? (sheetOfCif.get(c.cif) ?? null) : null);
      out.set(c.id, h ? officeOn(h, c) : { tipo: "sinDato" });
    }
    return out;
  };
}

export const sedes = locator(domicilios);
