// "What they did": every record the site holds of the council's own decisions and spending, in
// one shape (Hecho), for matching with what the newspaper says (src/afirmacionesCruce.ts).
// Only what the site already publishes, and nothing that is about a private person: social aid
// and licences are left out.

import type { Hecho } from "./afirmacionesCruce";
import type { MajorContract } from "./companies";
import type { FeedItem } from "./feeds";
import type { MinorContract } from "./fiestas";
import { isAgreement } from "./junta";
import { anchor as juntaAnchor, sessionPath } from "./juntaPages";
import type { SesionJuntaPublicada } from "./juntaSync";
import { puntoAnchor } from "./pleno";
import { sessionHref } from "./plenoPages";
import type { SesionPublicada } from "./plenoSync";
import type { Licitacion } from "./tenders";

const PRIVATE_JUNTA = new Set(["ayudas", "licencias", "tramite", "personal"]);
const isoOf = (s: string | null | undefined) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) && s.slice(0, 4) <= "2100" ? s.slice(0, 10) : null);
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function buildHechos(input: {
  items: FeedItem[]; // board and BOP notices (src/feeds.ts itemsFrom)
  contracts: MinorContract[];
  major: MajorContract[];
  tenders: Licitacion[];
  junta: SesionJuntaPublicada[];
  plenos: SesionPublicada[];
}): Hecho[] {
  const out: Hecho[] = [];
  for (const i of input.items) {
    if (i.source === "contrato") continue; // from the contracts themselves, below
    out.push({
      id: `${i.source}:${i.id}`,
      fuente: i.source === "bop" ? "BOP" : "tablón",
      titulo: i.title,
      texto: short([i.summary, ...(i.datos ?? []).map((d) => `${d.etiqueta}: ${d.valor}`)].filter(Boolean).join(" "), 600),
      fecha: isoOf(i.date),
      importe: null,
      url: i.url
    });
  }
  for (const c of input.contracts) {
    out.push({
      id: `menor:${c.id}`,
      fuente: "contrato menor",
      titulo: c.titulo,
      texto: [c.adjudicatario && !c.personaFisica ? `Adjudicado a ${c.adjudicatario}` : "", c.unidad ?? ""].filter(Boolean).join(". "),
      fecha: isoOf(c.fecha) ?? (c.año ? `${c.año}-07-01` : null),
      importe: c.importe,
      url: c.url
    });
  }
  for (const m of input.major) {
    if (m.tipo !== "gasto") continue;
    out.push({
      id: `mayor:${m.id}${m.lote ? `-${m.lote}` : ""}`,
      fuente: "contrato",
      titulo: m.objeto || m.documento,
      texto: m.adjudicatario && !m.personaFisica ? `Adjudicado a ${m.adjudicatario}` : "",
      fecha: isoOf(m.fecha),
      importe: m.importe,
      url: m.enlace
    });
  }
  for (const t of input.tenders) {
    const won = t.resultados.filter((r) => r.importe !== null && r.tipoImporte !== "precio unitario");
    const awarded = won.length ? won.reduce((s, r) => s + (r.importe ?? 0), 0) : null;
    const date = won.map((r) => r.fecha).filter(Boolean).sort().at(-1) ?? t.plazo ?? t.actualizado;
    out.push({
      id: `licitacion:${t.id}`,
      fuente: "licitación",
      titulo: t.titulo,
      texto: [t.estado ?? "", t.presupuesto !== null ? `Presupuesto de licitación: ${t.presupuesto.toLocaleString("es-ES")} € sin IVA` : "", ...won.filter((r) => r.adjudicatario && !r.personaFisica).map((r) => `Adjudicado a ${r.adjudicatario}`)].filter(Boolean).join(". "),
      fecha: isoOf(date),
      // The award when there is one; otherwise the budget it was put out to tender for.
      importe: awarded ?? t.presupuesto,
      url: t.enlace ?? `/empresas/licitaciones`
    });
  }
  for (const s of input.junta) {
    for (const p of s.puntos) {
      if (!isAgreement(p) || PRIVATE_JUNTA.has(p.categoria)) continue;
      out.push({
        id: `junta:${s.id}:${juntaAnchor(s, p)}`,
        fuente: "Junta de Gobierno",
        titulo: short(p.titulo, 300),
        texto: short(p.acuerdo ?? "", 500),
        fecha: isoOf(s.fecha),
        importe: p.importe,
        url: `${sessionPath(s)}#${juntaAnchor(s, p)}`
      });
    }
  }
  for (const s of input.plenos) {
    for (const p of s.puntos) {
      if (p.tipo === "acta" || p.tipo === "ruegos" || p.tipo === "dacion") continue;
      out.push({
        id: `pleno:${s.id}:${puntoAnchor(p)}`,
        fuente: "Pleno",
        titulo: short(p.titulo, 300),
        texto: p.resultado ? `Resultado: ${p.resultado}` : "",
        fecha: isoOf(s.fecha),
        importe: null,
        url: `${sessionHref(s, input.plenos)}#${puntoAnchor(p)}`
      });
    }
  }
  return out;
}
