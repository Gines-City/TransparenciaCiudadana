// /dinero (v2 design; in v1 it redirects to /presupuesto): the money section at a glance. The
// budget, what was spent and on what, the debt and how fast suppliers are paid, the minor
// contracts and the grants received, each leading to its own page.

import I from "@instancia/instancia";
import type { BudgetData } from "./budget";
import { spentIn } from "./yearPage";
import { buildCompanies } from "./companies";
import type { MinorContract } from "./fiestas";
import type { HaciendaData } from "./hacienda";
import { hbars } from "./charts";
import { esc, fmt, layout } from "./pages";
import { madridToday } from "./deadlines";
import type { SubvencionesState } from "./subvenciones";
import { kpiCard, kpiRow, sectionCards, sparkBars } from "./v2Widgets";

const millions = (v: number) => `${(v / 1e6).toLocaleString("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} M€`;
const short = (v: number) => (Math.abs(v) >= 1e6 ? millions(v) : Math.abs(v) >= 1e3 ? `${fmt(Math.round(v / 1e3))} mil €` : `${fmt(Math.round(v))} €`);
const euros = (v: number) => `${fmt(Math.round(v))} €`;

export type DineroInput = {
  budget: BudgetData;
  hacienda: HaciendaData;
  contracts: MinorContract[];
  subvenciones: SubvencionesState | null;
};

export function renderDineroPage(origin: string, d: DineroInput): string {
  const today = madridToday();
  const year = today.slice(0, 4);
  const years = Object.keys(d.budget.años).sort();
  const closed = years.filter((y) => d.budget.años[y].liquidacion);
  const lastClosed = closed.at(-1);
  const liq = lastClosed ? d.budget.años[lastClosed].liquidacion! : null;
  const people = lastClosed ? d.budget.años[lastClosed].poblacion : 0;
  const plannedYear = [...years].reverse().find((y) => d.budget.años[y].presupuesto);
  const planned = plannedYear ? d.budget.años[plannedYear].presupuesto!.total : null;
  const plannedPeople = plannedYear ? d.budget.años[plannedYear].poblacion : 0;

  // Spending, year by year (the last ten closed years).
  const spendYears = closed.slice(-10);
  const spending = spendYears.map((y) => spentIn(d.budget, y) ?? 0);
  const spent = lastClosed ? spentIn(d.budget, lastClosed) ?? 0 : 0;
  const finalBudget = liq ? Object.values(liq.gastos).reduce((n, c) => n + c.definitivo, 0) : 0;

  const debt = d.hacienda.deuda.slice(-10);
  const lastDebt = debt.at(-1);
  const pmp = [...d.hacienda.pmp].reverse().find((p) => p.dias !== null);

  const thisYear = d.contracts.filter((c) => (c.año ?? c.fecha?.slice(0, 4)) === year);
  const { companies } = buildCompanies(d.contracts);
  const top = companies
    .map((c) => ({ c, n: c.byYear[year]?.n ?? 0 }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, 6);
  const companiesThisYear = companies.filter((c) => (c.byYear[year]?.n ?? 0) > 0).length;

  const received = d.subvenciones?.recibidas ?? [];
  const grantYears = [...new Set(received.map((r) => r.fecha.slice(0, 4)))].sort().slice(-8);
  const grantSums = grantYears.map((y) => received.filter((r) => r.fecha.startsWith(y)).reduce((n, r) => n + r.importe, 0));
  const lastGrantYear = grantYears.filter((y) => y < year).at(-1);
  const lastGrants = lastGrantYear ? grantSums[grantYears.indexOf(lastGrantYear)] : 0;

  const cards = kpiRow([
    planned !== null
      ? kpiCard({ tone: "cobalt", icon: "presupuesto", href: `/presupuesto/${plannedYear}`, label: `Presupuesto ${plannedYear}`, value: millions(planned), detail: plannedPeople ? `${euros(planned / plannedPeople)} por habitante` : "Lo previsto para el año" })
      : "",
    lastClosed
      ? kpiCard({ tone: "teal", icon: "cifras", href: `/presupuesto/${lastClosed}`, label: `Gastado en ${lastClosed}`, value: millions(spent), detail: finalBudget ? `El ${Math.round((spent / finalBudget) * 100)} % de lo presupuestado${people ? ` · ${euros(spent / people)}/hab.` : ""}` : "", extra: sparkBars(spending, spendYears.map((y, i) => `${y}: ${millions(spending[i])}`), "Gasto realizado por año") })
      : "",
    lastDebt
      ? kpiCard({ tone: "terracota", icon: "deuda", href: "/deuda-y-pagos", label: `Deuda viva en ${lastDebt.año}`, value: short(lastDebt.euros), detail: pmp?.dias != null ? `Paga a proveedores en ${fmt(Math.round(pmp.dias))} días de media` : "Préstamos pendientes", extra: sparkBars(debt.map((x) => x.euros), debt.map((x) => `${x.año}: ${short(x.euros)}`), "Deuda viva por año") })
      : "",
    I.contratosMenores
      ? kpiCard({ tone: "albero", icon: "contratos", href: "/contratos", label: `Contratos menores en ${year}`, value: fmt(thisYear.length), detail: `${fmt(companiesThisYear)} empresas y profesionales distintos` })
      : "",
    I.bdns && lastGrantYear
      ? kpiCard({ tone: "teal", icon: "subvenciones", href: "/subvenciones", label: `Subvenciones recibidas en ${lastGrantYear}`, value: short(lastGrants), detail: "De otras administraciones, según la BDNS", extra: sparkBars(grantSums, grantYears.map((y, i) => `${y}: ${short(grantSums[i])}`), "Subvenciones recibidas por año") })
      : ""
  ], "El dinero en cifras");

  // What the money went to: the policies of the last closed year.
  const policies = liq
    ? Object.entries(liq.politicas)
        .filter(([, v]) => v > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 9)
        .map(([code, v]) => ({ label: d.budget.programas[code] ?? code, value: v, tip: `${d.budget.programas[code] ?? code}: ${short(v)}${people ? `, ${euros(v / people)} por habitante` : ""}` }))
    : [];
  const policyTable = `<details class="chart-table"><summary>Ver datos</summary><div class="table-scroll" tabindex="0" role="region" aria-label="Gasto por política: datos"><table><thead><tr><th scope="col">Política</th><th scope="col">Gastado</th></tr></thead><tbody>${policies.map((p) => `<tr><td>${esc(p.label)}</td><td>${euros(p.value)}</td></tr>`).join("")}</tbody></table></div></details>`;
  const spendPanel = liq
    ? `<section class="panel" aria-labelledby="gasto-title">
        <div class="section-head"><h2 id="gasto-title">¿En qué se gastó en ${esc(lastClosed!)}?</h2><a href="/presupuesto/${lastClosed}">El presupuesto completo</a></div>
        <p class="muted">Las políticas con más gasto según las cuentas enviadas al Ministerio de Hacienda${liq.estado === "avance" ? " (datos de avance, pueden cambiar)" : ""}.</p>
        ${hbars(`Gasto por política en ${lastClosed}`, policies, { format: short, table: policyTable })}
      </section>`
    : "";

  const companiesPanel = top.length
    ? `<section class="panel" aria-labelledby="empresas-title">
        <div class="section-head"><h2 id="empresas-title">Quién recibe más contratos en ${year}</h2><a href="/empresas">Todas las empresas</a></div>
        <p class="muted">Contratos menores por adjudicatario. Desde 2024 los anuncios no publican el importe, así que se cuentan contratos, no euros.</p>
        <ol class="v2-rank">${top.map((x, i) => `<li><span class="v2-rank-n">${i + 1}</span><a href="/empresas/${x.c.slug}">${esc(x.c.name)}</a><span class="v2-rank-v">${fmt(x.n)} ${x.n === 1 ? "contrato" : "contratos"}</span></li>`).join("")}</ol>
      </section>`
    : "";

  const sections = sectionCards([
    { icon: "presupuesto", href: "/presupuesto", title: "Presupuesto y gasto", text: "Lo previsto, lo gastado y de dónde sale, año a año desde 2010.", tone: "cobalt" },
    ...(I.contratosMenores ? [
      { icon: "contratos", href: "/contratos", title: "Contratos", text: "Cómo contrata el Ayuntamiento: urgencias, emergencias y duración.", tone: "albero" as const },
      { icon: "empresas", href: "/empresas", title: "Empresas", text: "Cada empresa y profesional con sus contratos con el Ayuntamiento.", tone: "albero" as const }
    ] : []),
    ...(I.bdns ? [{ icon: "subvenciones", href: "/subvenciones", title: "Subvenciones", text: "Las que convoca el Ayuntamiento y las que recibe.", tone: "teal" as const }] : []),
    { icon: "deuda", href: "/deuda-y-pagos", title: "Deuda y pagos", text: "Lo que debe y cuánto tarda en pagar a sus proveedores.", tone: "terracota" },
    { icon: "sociedades", href: "/sociedades-municipales", title: "Sociedades municipales", text: "Las empresas del Ayuntamiento y lo que reciben.", tone: "terracota" },
    ...(I.vecinos ? [{ icon: "vecinos", href: "/vecinos", title: "Comparar con vecinos", text: "Gines al lado de los municipios de alrededor.", tone: "cobalt" as const }] : [])
  ]);

  const body = `
      <section class="intro">
        <p class="eyebrow">${esc(I.ayuntamiento)} · Dinero</p>
        <h1>El dinero del Ayuntamiento</h1>
        <p class="lede">Cuánto tiene, en qué lo gasta, a quién contrata y cuánto debe. Con los datos que el Ayuntamiento envía al Ministerio de Hacienda y los anuncios de su sede electrónica.</p>
      </section>
      ${cards}
      <div class="v2-dash">
        <div class="v2-dash-main">${spendPanel}</div>
        <div class="v2-dash-side">${companiesPanel}</div>
      </div>
      <section class="v2-section" aria-labelledby="secciones-title">
        <h2 id="secciones-title">En esta sección</h2>
        ${sections}
      </section>`;

  return layout({
    title: "El dinero del Ayuntamiento",
    description: `Presupuesto, gasto, deuda, contratos y subvenciones del ${I.ayuntamiento}, en un vistazo.`,
    canonical: `${origin}/dinero`,
    origin,
    active: "dinero",
    ogImage: "presupuesto",
    body
  });
}
