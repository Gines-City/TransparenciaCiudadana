// Checks on the minor contracts, applied when they are served (pages, /api/contratos, MCP), so
// a better rule applies to every contract without reading the notices again. They never change
// a published figure: they say what a figure is (VAT), mark what the documents contradict, and
// keep a notice published twice from being counted twice.
//
// Reviewed against the documents in December 2026 (external audit): the duplicated notices, the
// file numbers used for two contracts and the file numbers later than their award date are all
// in the council's own documents, so they are shown as such ("avisos"), never corrected.

import { companyKey } from "./companies";
import { withoutMarginNoise, withoutTaxId } from "./contracts";
import type { MinorContract } from "./fiestas";

export type Aviso =
  | "duplicado" // the same notice published again (another document id): not counted twice
  | "expediente-repetido" // the file number is printed on another, different contract
  | "expediente-posterior" // the file number's year is later than the award date
  | "cifras-no-cuadran" // the decree's price + VAT does not add up to its total
  | "titulo-incompleto" // the notice gives no object beyond "contrato menor"
  | "sin-fecha"; // no award date could be read

export const AVISOS: Record<Aviso, string> = {
  duplicado: "El Ayuntamiento publicó este contrato dos veces (dos documentos con los mismos datos): se cuenta una sola vez.",
  "expediente-repetido": "El mismo número de expediente aparece en otro contrato distinto: lo dicen así los propios anuncios.",
  "expediente-posterior": "El año del expediente es posterior a la fecha de adjudicación: lo dice así el propio anuncio.",
  "cifras-no-cuadran": "En el decreto, el precio más el IVA no suma el total: se publica el total del decreto.",
  "titulo-incompleto": "El anuncio no dice el objeto del contrato.",
  "sin-fecha": "No se ha podido leer la fecha de adjudicación."
};

// Where the amount comes from and whether it includes VAT: only what the document says.
export type Vat = {
  ivaIncluido: boolean | null;
  importeSinIva: number | null;
  importeConIva: number | null;
  importeOrigen: string;
};
export function vatOf(c: MinorContract): Vat {
  if (c.importe === null || c.importe === undefined) return { ivaIncluido: null, importeSinIva: null, importeConIva: null, importeOrigen: "no publicado" };
  if (c.plantilla === "decreto" || c.plantilla === "resolucion") {
    // "Autorizar y disponer el gasto por importe de X €, IVA incluido": the decree's total.
    return { ivaIncluido: true, importeSinIva: c.importeSinIva ?? null, importeConIva: c.importeConIva ?? c.importe, importeOrigen: "decreto: precio, IVA y total" };
  }
  if (c.ivaIncluido === true) return { ivaIncluido: true, importeSinIva: null, importeConIva: c.importe, importeOrigen: "anuncio: importe con IVA incluido" };
  if (c.ivaIncluido === false) return { ivaIncluido: false, importeSinIva: c.importe, importeConIva: null, importeOrigen: "anuncio: importe sin IVA" };
  return { ivaIncluido: null, importeSinIva: null, importeConIva: null, importeOrigen: "anuncio: «IMPORTE», sin decir si incluye el IVA" };
}

// Works, services or supplies from the title, for the notices that don't say (2018–2020 and
// decrees). Inferred, and labelled as such: the legal limit depends on it (40.000 € or 15.000 €).
export function tipoInferido(c: MinorContract): "Obras" | "Servicios" | "Suministros" | null {
  if (c.tipoContrato) return null;
  const t = c.titulo.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const works = /\b(?:obras?|reforma|pavimentacion|construccion|rehabilitacion|urbanizacion|demolicion|derribo|asfaltado|acerado|reparacion de (?:vallados?|cubiertas?|fachadas?))\b/.test(t);
  const supply = /\b(?:suministros?|adquisicion|compra|material(?:es)?|mobiliario|equipamiento|repuestos)\b/.test(t);
  const service = /\b(?:servicios?|mantenimiento|asistencia|actuacion|alquiler|arrendamiento|transporte|limpieza de|baldeo|formacion|taller|organizacion|ambulancias?|seguro|honorarios|redaccion|direccion)\b/.test(t);
  const kinds = [works && "Obras", supply && "Suministros", service && "Servicios"].filter(Boolean) as ("Obras" | "Servicios" | "Suministros")[];
  return kinds.length === 1 ? kinds[0] : null;
}

const fileNumber = (e: string | null) => {
  const m = e?.match(/(\d{1,6})\s*\/\s*(\d{4}|\d{2})\b/);
  return m ? { n: Number(m[1]), year: Number(m[2].length === 2 ? `20${m[2]}` : m[2]) } : null;
};
const normalTitle = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/^"?\s*(?:el\s+)?contrato\s+menor\s+(?:de\s+|para\s+)?/, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const isBareTitle = (s: string) => !normalTitle(withoutMarginNoise(s)) || /^(?:contrato menor|contratacion)$/i.test(normalTitle(withoutMarginNoise(s)));

export type Checked = MinorContract & {
  avisos?: Aviso[];
  duplicadoDe?: string;
};

// The checks for the whole list (some compare contracts with each other). A notice published
// twice: same file number, awardee and amount (one may lack the amount, as an award notice and
// the decree that corrects it); the one kept is the one with an amount, then a date, then the
// smaller id, so the choice doesn't change between runs.
export function checkContracts(list: MinorContract[]): Checked[] {
  const key = (c: MinorContract) => {
    const f = fileNumber(c.expediente);
    return f ? `${f.n}/${f.year}` : null;
  };
  const groups = new Map<string, MinorContract[]>();
  for (const c of list) {
    const k = key(c);
    if (k) groups.set(k, [...(groups.get(k) ?? []), c]);
  }
  const dupOf = new Map<string, string>();
  const reused = new Set<string>();
  const rank = (c: MinorContract) => [c.importe === null || c.importe === undefined ? 1 : 0, c.fecha ? 0 : 1, c.id] as const;
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    // Same contract: same awardee (by company key), the same amount or one without it, and
    // either the same object or two kinds of document (an award notice and its decree). Two
    // monthly services of one file, with different objects, stay two contracts.
    const noAmount = (c: MinorContract) => c.importe === null || c.importe === undefined;
    const sameContract = (a: MinorContract, b: MinorContract) =>
      Boolean(a.adjudicatario && b.adjudicatario) &&
      companyKey(a.adjudicatario!) === companyKey(b.adjudicatario!) &&
      (noAmount(a) || noAmount(b) || Math.abs(a.importe! - b.importe!) < 0.01) &&
      (normalTitle(a.titulo) === normalTitle(b.titulo) || a.plantilla !== b.plantilla);
    const sorted = [...group].sort((a, b) => {
      const [x, y] = [rank(a), rank(b)];
      return x[0] - y[0] || x[1] - y[1] || x[2].localeCompare(y[2]);
    });
    const kept: MinorContract[] = [];
    for (const c of sorted) {
      const main = kept.find((k) => sameContract(k, c));
      if (main) dupOf.set(c.id, main.id);
      else kept.push(c);
    }
    if (kept.length > 1) for (const c of group) reused.add(c.id);
  }
  return list.map((c) => {
    const avisos: Aviso[] = [];
    if (dupOf.has(c.id)) avisos.push("duplicado");
    if (reused.has(c.id)) avisos.push("expediente-repetido");
    const f = fileNumber(c.expediente);
    if (f && c.fecha && f.year > Number(c.fecha.slice(0, 4))) avisos.push("expediente-posterior");
    if (c.cifrasNoCuadran) avisos.push("cifras-no-cuadran");
    if (isBareTitle(c.titulo)) avisos.push("titulo-incompleto");
    if (!c.fecha) avisos.push("sin-fecha");
    const out: Checked = {
      ...c,
      // Stored before the margin noise was stripped at read time (the OCR'd 2018–2020 notices).
      titulo: withoutMarginNoise(c.titulo),
      ...(c.unidad ? { unidad: withoutMarginNoise(c.unidad) } : {}),
      // "LA ESPUBLICO SERVICIOS PARA ADMINISTRACIÓN S.A., CIF con A…": the name; the CIF is kept apart.
      ...(c.adjudicatario ? { adjudicatario: withoutTaxId(withoutMarginNoise(c.adjudicatario)) ?? c.adjudicatario } : {})
    };
    if (avisos.length) out.avisos = avisos;
    if (dupOf.has(c.id)) out.duplicadoDe = dupOf.get(c.id);
    return out;
  });
}

// Years for which the council's section of minor contracts holds almost nothing: between
// mid-2020 and 2024 it published only a few award decrees (mostly ambulance services), not one
// notice per contract. Shown next to every total and ranking so the gap isn't read as "no
// contracts" (src/contractsPage.ts, src/companies.ts, MCP).
export const INCOMPLETE_YEARS = ["2021", "2022", "2023"];
export const INCOMPLETE_NOTE =
  "Datos incompletos para 2021–2023: en esos años la sección de contratos menores de la sede solo tiene unos pocos decretos de adjudicación (sobre todo de ambulancias), no un anuncio por contrato. Que falten no quiere decir que no hubiera contratos.";
