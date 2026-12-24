// /empresas/licitaciones: the council's tenders from the Plataforma de Contratación del Sector
// Público (instancias/<slug>/licitaciones.json, updated daily by .github/workflows/licitaciones.yml
// with tools/placsp/extract.py): what is open now, and for each award, how many bids it got,
// the budget and the award, and who won. Minor contracts are not tendered, so they are not here.

import I from "@instancia/instancia";
import data from "@instancia/licitaciones.json";
import { buildCompanies, companySlug } from "./companies";
import type { MinorContract } from "./fiestas";
import { esc, layout, tile, truncate } from "./pages";

export type Resultado = {
  lote: string | null;
  loteNombre: string | null;
  // The lot's own budget without VAT (tools/placsp/extract.py, December 2026): absent until the
  // history is read again.
  presupuestoLote?: number | null;
  resultado: string | null;
  fecha: string | null;
  ofertas: number | null;
  ofertaMenor: number | null;
  ofertaMayor: number | null;
  adjudicatario: string | null;
  nif: string | null;
  personaFisica: boolean | null;
  pyme: boolean | null;
  importe: number | null;
  importeConIva: number | null;
  // Set on load (unitPrices): the Plataforma gives a price per hour or per unit as the award of
  // some lots (6485/2024: 31,80 € for a year of workshops). Such an amount is shown labelled and
  // left out of totals, discounts and per-month figures.
  tipoImporte?: "total" | "precio unitario";
};

export type Licitacion = {
  id: string;
  expediente: string | null;
  titulo: string;
  estado: string | null;
  codigoEstado: string | null;
  tipo: string | null;
  procedimiento: string | null;
  // Added in December 2026 (tools/placsp/extract.py): absent until the history is read again.
  tramitacion?: string | null; // Ordinaria, Urgente, Emergencia
  duracion?: { valor: number; unidad: "días" | "meses" | "años" } | { inicio: string; fin: string } | null;
  presupuesto: number | null;
  presupuestoConIva: number | null;
  valorEstimado: number | null;
  plazo: string | null;
  enlace: string | null;
  resultados: Resultado[];
  actualizado: string | null;
};

type Data = { fuente?: string; enlaceFuente?: string; leidoHasta?: string | null; licitaciones?: Licitacion[] };
const file = data as Data;
// An award below 1 % of its budget and under 1.000 € is a unit price, not a total: no tender of
// this council has been awarded at a 99 % discount. The figure stays as published. A lot's
// award is compared with the lot's own budget when the feed gives it: a small lot of a large
// tender (5.500 € of 606.761 €) can be awarded below 1 % of the whole and still be a total.
export const UNIT_PRICE_SHARE = 0.01;
export function unitPrices(list: Licitacion[]): Licitacion[] {
  return list.map((l) => ({
    ...l,
    resultados: l.resultados.map((r) => {
      const budget = r.presupuestoLote ?? l.presupuesto;
      return {
        ...r,
        tipoImporte: r.importe !== null && budget && r.importe < UNIT_PRICE_SHARE * budget && r.importe < 1000 ? ("precio unitario" as const) : ("total" as const)
      };
    })
  }));
}
// The date of the feed last read: it stands still while PLACSP publishes nothing new.
export const leidoHasta: string | null = file.leidoHasta ?? null;
export const licitaciones: Licitacion[] = unitPrices(file.licitaciones ?? []);

const euros = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const eur = (n: number | null) => (n === null ? "—" : euros.format(n));
const day = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "—");
const pct = (x: number) => `${(Math.round(x * 1000) / 10).toLocaleString("es-ES")} %`;
// Awarded, with an amount: listed. With a total (not a unit price): counted in sums and ratios.
const isAward = (r: Resultado) => /adjudicado|formalizado/i.test(r.resultado ?? "") && r.importe !== null;
const awarded = (r: Resultado) => isAward(r) && r.tipoImporte !== "precio unitario";

// Discount against the budget, when the tender has a single result (lots have their own budgets).
export function discount(l: Licitacion): number | null {
  if (l.resultados.length !== 1 || !l.presupuesto) return null;
  const r = l.resultados[0];
  return awarded(r) && r.importe! <= l.presupuesto ? 1 - r.importe! / l.presupuesto : null;
}

// The planned duration in months (a month is 30 days, as on /contratos), and how it reads.
export function durationMonths(l: Licitacion): number | null {
  const d = l.duracion;
  if (!d) return null;
  if ("valor" in d) return d.unidad === "años" ? d.valor * 12 : d.unidad === "meses" ? d.valor : d.valor / 30;
  const days = (Date.parse(`${d.fin}T00:00:00Z`) - Date.parse(`${d.inicio}T00:00:00Z`)) / 86_400_000 + 1;
  return Number.isFinite(days) && days > 0 ? days / 30 : null;
}
export function durationLabel(l: Licitacion): string | null {
  const d = l.duracion;
  if (!d) return null;
  if ("valor" in d) return `${d.valor.toLocaleString("es-ES")} ${d.valor === 1 ? d.unidad.replace(/es$|s$/, "") : d.unidad}`;
  return `del ${day(d.inicio)} al ${day(d.fin)}`;
}
// Award per month of duration: comparable between a contract of one year and one of four.
// Not shown for less than a month, where it would inflate the figure.
function perMonth(l: Licitacion, r: Resultado): number | null {
  const m = durationMonths(l);
  return m !== null && m >= 1 && r.importe !== null && r.tipoImporte !== "precio unitario" ? r.importe / m : null;
}
const tramChip = (l: Licitacion) =>
  l.tramitacion === "Emergencia" ? ' <span class="chips"><span class="chip chip-emergencia">⚠︎ Emergencia</span></span>' : l.tramitacion === "Urgente" ? ' <span class="chips"><span class="chip chip-urgente">» Urgente</span></span>' : "";
const meta = (l: Licitacion) => [l.tipo, l.procedimiento, durationLabel(l) ? `duración: ${durationLabel(l)}` : null].filter(Boolean).join(" · ");

export function tenderStats(list = licitaciones) {
  const results = list.flatMap((l) => l.resultados.filter(awarded).map((r) => ({ l, r })));
  const withBids = results.filter(({ r }) => r.ofertas !== null);
  const single = withBids.filter(({ r }) => r.ofertas === 1);
  const discounts = list.map(discount).filter((d): d is number => d !== null);
  return {
    total: list.length,
    awards: results.length,
    amount: results.reduce((s, { r }) => s + (r.importeConIva ?? r.importe ?? 0), 0),
    single,
    singleShare: withBids.length ? single.length / withBids.length : 0,
    avgDiscount: discounts.length ? discounts.reduce((a, b) => a + b, 0) / discounts.length : null
  };
}

export function openTenders(now = new Date().toISOString()): Licitacion[] {
  return licitaciones.filter((l) => l.codigoEstado === "PUB" && l.plazo && l.plazo > now.slice(0, 19)).sort((a, b) => a.plazo!.localeCompare(b.plazo!));
}

export function renderTendersPage(origin: string, contracts: MinorContract[]): string {
  const known = new Set(buildCompanies(contracts).companies.map((c) => c.slug));
  const company = (r: Resultado) => {
    if (r.personaFisica) return "persona física";
    if (!r.adjudicatario) return "—";
    const slug = companySlug(r.adjudicatario);
    return known.has(slug) ? `<a href="/empresas/${esc(slug)}">${esc(r.adjudicatario)}</a>` : esc(r.adjudicatario);
  };
  const link = (l: Licitacion) => (l.enlace ? `<a href="${esc(l.enlace)}" rel="noopener noreferrer">${esc(truncate(l.titulo, 140))}</a>` : esc(truncate(l.titulo, 140)));
  const s = tenderStats();
  const open = openTenders();
  const done = licitaciones
    .filter((l) => l.resultados.some(isAward))
    .sort((a, b) => (b.resultados[0]?.fecha ?? "").localeCompare(a.resultados[0]?.fecha ?? ""));
  const special = licitaciones.filter((l) => l.tramitacion === "Urgente" || l.tramitacion === "Emergencia");
  const other = licitaciones.filter((l) => !l.resultados.some(isAward) && !open.includes(l));

  const rows = done
    .flatMap((l) =>
      l.resultados.filter(isAward).map((r, i) => {
        const d = l.resultados.length === 1 ? discount(l) : null;
        const bids = r.ofertas === null ? "—" : r.ofertas === 1 ? '1 <span class="tag tag-pending">una sola oferta</span>' : String(r.ofertas);
        return `<tr><td>${day(r.fecha)}</td><td>${i === 0 ? `${link(l)}${tramChip(l)}` : ""}${r.loteNombre ? `<br /><span class="muted">Lote ${esc(r.lote ?? "")}: ${esc(truncate(r.loteNombre, 90))}</span>` : ""}<br /><span class="search-meta">${esc(meta(l))}</span></td><td>${bids}</td><td>${i === 0 ? eur(l.presupuesto) : ""}</td><td>${r.tipoImporte === "precio unitario" ? `${esc(r.importe!.toLocaleString("es-ES", { style: "currency", currency: "EUR" }))}<br /><span class="muted" title="La Plataforma publica un precio por hora o por unidad, no el total: no se suma ni se usa para la baja">precio unitario</span>` : eur(r.importe)}</td><td>${eur(perMonth(l, r))}</td><td>${d === null ? "—" : pct(d)}</td><td>${company(r)}</td></tr>`;
      })
    )
    .join("");

  const body = `
      <nav class="crumbs" aria-label="Ruta"><a href="/empresas">Empresas</a> <span aria-hidden="true">›</span> Licitaciones</nav>
      <section class="intro">
        <p class="eyebrow">Contratación</p>
        <h1>Licitaciones del ${esc(I.ayuntamiento)}</h1>
        <p class="lede">Los contratos que el Ayuntamiento saca a concurso en la Plataforma de Contratación del Sector Público: los que están abiertos ahora y, de los adjudicados, cuántas ofertas recibieron, por cuánto se adjudicaron y a quién.</p>
        ${s.total ? `<div class="tiles">
          ${tile(String(s.total), "licitaciones")}
          ${tile(eur(s.amount), "adjudicado (con IVA)")}
          ${tile(pct(s.singleShare), "con una sola oferta", undefined, `${s.single.length} de ${s.awards}`)}
          ${s.avgDiscount !== null ? tile(pct(s.avgDiscount), "baja media", undefined, "sobre el presupuesto") : ""}
        </div>` : ""}
      </section>

      <section class="panel" aria-labelledby="lc-abiertas">
        <h2 id="lc-abiertas">Abiertas ahora</h2>
        ${open.length ? `<ul class="norm-list">${open.map((l) => `<li>${link(l)}${tramChip(l)}<p class="search-meta">Plazo hasta el ${esc(day(l.plazo))}${l.plazo?.slice(11, 16) ? ` a las ${esc(l.plazo.slice(11, 16))}` : ""} · ${esc(meta(l))} · presupuesto ${eur(l.presupuestoConIva ?? l.presupuesto)}${l.presupuestoConIva ? " con IVA" : ""}</p></li>`).join("")}</ul>` : "<p>Ahora mismo no hay ninguna licitación con el plazo abierto.</p>"}
      </section>

      <section class="panel" aria-labelledby="lc-adjudicadas">
        <h2 id="lc-adjudicadas">Adjudicadas</h2>
        <p>Importes sin IVA. «Al mes» divide lo adjudicado entre la duración prevista (un mes son 30 días), para comparar un contrato de un año con uno de cuatro; no se calcula si dura menos de un mes o la Plataforma no da la duración. La baja es cuánto menos se adjudicó que el presupuesto de licitación. Una sola oferta no es una irregularidad, pero quiere decir que no hubo competencia.${special.length ? ` ${special.length === 1 ? "Una licitación se tramitó" : `${special.length} licitaciones se tramitaron`} por urgencia o emergencia (<a href="/contratos#c-tramitacion">qué significa</a>).` : ""}</p>
        ${rows ? `<div class="table-scroll" tabindex="0" role="region" aria-label="Licitaciones adjudicadas"><table class="budget-table data-table">
          <thead><tr><th scope="col">Adjudicación</th><th scope="col">Contrato</th><th scope="col">Ofertas</th><th scope="col">Presupuesto</th><th scope="col" data-bars>Adjudicado</th><th scope="col">Al mes</th><th scope="col">Baja</th><th scope="col">Empresa</th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>` : "<p>Todavía no hay adjudicaciones leídas.</p>"}
      </section>

      ${other.length ? `<section class="panel" aria-labelledby="lc-otras">
        <h2 id="lc-otras">En otros estados</h2>
        <ul class="norm-list">${other.map((l) => `<li>${link(l)}${tramChip(l)}<p class="search-meta">${esc(l.estado ?? "")}${l.resultados[0]?.resultado ? ` · ${esc(l.resultados[0].resultado)}` : ""} · ${esc(meta(l))}</p></li>`).join("")}</ul>
      </section>` : ""}

      <p class="note">Fuente: <a href="${esc(file.enlaceFuente ?? "https://www.hacienda.gob.es/")}" rel="noopener">${esc(file.fuente ?? "Plataforma de Contratación del Sector Público")}</a>, leída cada día${file.leidoHasta ? ` (última actualización: ${esc(day(file.leidoHasta.slice(0, 10)))})` : ""}. Los contratos menores no se licitan y están en <a href="/empresas">empresas</a> y en las <a href="/empresas/senales">señales</a>. Las personas físicas no se nombran.</p>`;
  return layout({
    title: "Licitaciones",
    description: `Licitaciones del ${I.ayuntamiento} en la Plataforma de Contratación: abiertas ahora, ofertas recibidas, bajas, importes y empresas adjudicatarias.`,
    canonical: `${origin}/empresas/licitaciones`,
    origin,
    active: "empresas",
    body
  });
}
