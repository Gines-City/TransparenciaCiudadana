// Which regulations a document is about: "Aprobación definitiva de la modificación de la
// ordenanza de limpieza viaria" → the Ordenanza de limpieza viaria. Used to link announcements,
// bulletin notices and Pleno items to the text of the regulation, and back.
//
// A document names a regulation by its tax number ("Ordenanza Fiscal n.º 17") or by one of the
// phrases curated for it (claves in instancias/<slug>/normativa.json), and only when it is about
// a regulation at all (it says ordenanza, reglamento, tasa…): a concert at the auditorium is not
// about the fee for using it.

import type { Norma } from "./normativa";
import { puntoAnchor } from "./pleno";
import { sessionHref } from "./plenoPages";
import type { SesionPublicada } from "./plenoSync";
import type { BopNotice } from "./worker";

export type Mencion = { fecha: string; fuente: "Pleno" | "BOP"; titulo: string; href: string };

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ");
const LEGAL = /\b(?:ordenanzas?|reglamentos?|tasas?|impuestos?|precios? publicos?|bases reguladoras)\b/;
// Hiring notices name a service ("personal de limpieza viaria", "profesorado de la escuela de
// música"), not its regulation.
const HIRING = /\b(?:bolsas? de (?:trabajo|empleo)|contratacion(?: laboral)? de personal|proceso selectivo|personal laboral|plazas? de)\b/;
const NUMBER = /\bordenanzas?(?: fiscal(?:es)?)?(?: reguladoras?)?\s*(?:n\s*\.?\s*[º°o]\s*\.?|num\.?|numero)\s*(\d{1,2})(?!\d)/g;

export function normasCitadas(text: string, normas: Norma[], max = 3): Norma[] {
  const t = fold(text);
  if (!LEGAL.test(t) || HIRING.test(t)) return [];
  const found = new Set<Norma>();
  for (const m of t.matchAll(NUMBER)) {
    const n = normas.find((x) => x.numero === Number(m[1]));
    if (n) found.add(n);
  }
  for (const n of normas) if (n.claves?.some((k) => t.includes(fold(k)))) found.add(n);
  return [...found].slice(0, max);
}

// Where a regulation was approved and changed: the Pleno items and the bulletin notices that name
// it, newest first (the notices already listed as its publications are left out).
export function normaHistory(n: Norma, normas: Norma[], sessions: SesionPublicada[], bop: BopNotice[]): Mencion[] {
  const about = (text: string) => normasCitadas(text, normas, 9).includes(n);
  const listed = new Set((n.publicaciones ?? []).map((p) => p.enlace));
  const out: Mencion[] = [];
  for (const s of sessions) {
    if (!s.fecha) continue;
    for (const p of s.puntos) if (about(p.titulo)) out.push({ fecha: s.fecha, fuente: "Pleno", titulo: p.titulo, href: `${sessionHref(s, sessions)}#${puntoAnchor(p)}` });
  }
  for (const b of bop) {
    const href = `/bop/${b.cve}`;
    const iso = b.fecha.split("/").reverse().join("-");
    if (!listed.has(href) && about(b.titulo)) out.push({ fecha: iso, fuente: "BOP", titulo: b.titulo, href });
  }
  return out.sort((a, b) => b.fecha.localeCompare(a.fecha));
}
