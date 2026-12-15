// /en-cifras (v2 design only; v1 redirects to /cifras): the town and its council in figures,
// year by year, leading to the year pages and the other data pages. (/datos is the open data.)

import I from "@instancia/instancia";
import type { BudgetData } from "./budget";
import { madridToday } from "./deadlines";
import type { MinorContract } from "./fiestas";
import { esc, fmt, layout, type Doc } from "./pages";
import type { SesionPublicada } from "./plenoSync";
import { kpiCard, kpiRow, sectionCards, sparkBars } from "./v2Widgets";
import { spentIn, yearFacts } from "./yearPage";

const millions = (v: number) => `${(v / 1e6).toLocaleString("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} M€`;

export type DatosInput = { budget: BudgetData; sessions: SesionPublicada[]; contracts: MinorContract[]; docs: Doc[] };

export function renderDatosPage(origin: string, d: DatosInput): string {
  const year = madridToday().slice(0, 4);
  const budgetYears = Object.keys(d.budget.años).sort();
  const people = budgetYears.map((y) => d.budget.años[y].poblacion).filter((n) => n > 0);
  const peopleYears = budgetYears.filter((y) => d.budget.años[y].poblacion > 0);
  const lastPeople = people.at(-1) ?? 0;
  const firstPeople = people[0] ?? 0;

  // Every year something was archived or published, newest first.
  const years = [...new Set([
    ...d.docs.map((x) => x.fecha.match(/\d{4}/)?.[0]).filter((y): y is string => Boolean(y)),
    ...d.sessions.map((s) => s.fecha?.slice(0, 4)).filter((y): y is string => Boolean(y))
  ])].filter((y) => y <= year).sort().reverse();
  const facts = years.map((y) => ({ y, f: yearFacts(y, { sessions: d.sessions, contracts: d.contracts, docs: d.docs }), spent: d.budget.años[y]?.liquidacion ? spentIn(d.budget, y) : null }));
  const chrono = [...facts].reverse().slice(-8);
  // The archive of notices starts when this site started reading the board: earlier years have none.
  const firstDocYear = d.docs.map((x) => x.fecha.match(/\d{4}/)?.[0]).filter((y): y is string => Boolean(y)).sort()[0] ?? year;

  const totalDocs = d.docs.length;
  const totalPlenos = d.sessions.length;
  const totalContracts = d.contracts.length;

  const cards = kpiRow([
    lastPeople
      ? kpiCard({ tone: "cobalt", icon: "junta", href: "/vecinos", label: `Habitantes en ${peopleYears.at(-1)}`, value: fmt(lastPeople), detail: firstPeople ? `${lastPeople >= firstPeople ? "+" : "−"}${fmt(Math.abs(lastPeople - firstPeople))} desde ${peopleYears[0]}` : "Padrón municipal", extra: sparkBars(people.slice(-10), peopleYears.slice(-10).map((y, i, a) => `${y}: ${fmt(people.slice(-10)[i])} habitantes`), "Habitantes por año") })
      : "",
    kpiCard({ tone: "albero", icon: "publicaciones", href: "/publicaciones", label: "Documentos explicados", value: fmt(totalDocs), detail: "Del tablón y del boletín, con copia", extra: sparkBars(chrono.map((x) => x.f.publicaciones), chrono.map((x) => `${x.y}: ${fmt(x.f.publicaciones)} publicaciones`), "Publicaciones por año") }),
    I.actasPleno ? kpiCard({ tone: "terracota", icon: "pleno", href: "/pleno", label: "Plenos con acta leída", value: fmt(totalPlenos), detail: "Con cada acuerdo y cada voto" }) : "",
    I.contratosMenores ? kpiCard({ tone: "teal", icon: "contratos", href: "/contratos", label: "Contratos menores", value: fmt(totalContracts), detail: "Leídos de los anuncios de la sede", extra: sparkBars(chrono.map((x) => x.f.contratos), chrono.map((x) => `${x.y}: ${fmt(x.f.contratos)} contratos`), "Contratos menores por año") }) : ""
  ], "Los datos en cifras");

  const rows = facts
    .slice(0, 10)
    .map(({ y, f, spent }) => `<tr><th scope="row"><a href="/${y}">${y}</a></th><td>${y < firstDocYear ? "—" : fmt(f.publicaciones)}</td>${I.actasPleno ? `<td>${fmt(f.plenos)}</td><td>${fmt(f.acuerdos)}</td>` : ""}<td>${fmt(f.contratos)}</td><td>${spent ? millions(spent) : "—"}</td></tr>`)
    .join("");
  const yearsPanel = `<section class="panel" aria-labelledby="anios-title">
      <div class="section-head"><h2 id="anios-title">Año a año</h2><a href="/${year}">Todo ${year}</a></div>
      <p class="muted">Cada año tiene su página: dinero, personal, Pleno, contratos y publicaciones. El gasto es el de las cuentas enviadas al Ministerio de Hacienda; las publicaciones se archivan desde ${esc(firstDocYear)}.</p>
      <div class="table-scroll v2-years" tabindex="0" role="region" aria-label="Año a año">
        <table class="data-table"><thead><tr><th scope="col">Año</th><th scope="col">Publicaciones</th>${I.actasPleno ? `<th scope="col">Plenos</th><th scope="col">Acuerdos</th>` : ""}<th scope="col">Contratos</th><th scope="col">Gastado</th></tr></thead><tbody>${rows}</tbody></table>
      </div>
    </section>`;

  const sections = sectionCards([
    { icon: "anios", href: `/${year}`, title: "Año a año", text: "Una página por año con todo lo que pasó.", tone: "cobalt" },
    { icon: "anios", href: "/mandatos", title: "Mandatos y alcaldes", text: "Lo que hizo cada corporación, de elecciones a elecciones.", tone: "albero" },
    { icon: "cifras", href: "/cifras", title: "Cifras de las publicaciones", text: "Qué se publica, de qué tipo y cuándo.", tone: "teal" },
    ...(I.vecinos ? [{ icon: "vecinos", href: "/vecinos", title: "Comparar con vecinos", text: `${I.municipio} al lado de los municipios de alrededor.`, tone: "cobalt" as const }] : []),
    { icon: "fiestas", href: "/fiestas", title: "Fiestas", text: "Lo que cuestan las fiestas y quién las organiza.", tone: "terracota" },
    { icon: "curiosidades", href: "/curiosidades", title: "Curiosidades", text: "Datos sorprendentes sacados de los documentos.", tone: "albero" },
    { icon: "cambios", href: "/cambios", title: "Documentos cambiados", text: "Documentos que el Ayuntamiento cambió después de publicarlos.", tone: "terracota" },
    { icon: "datos", href: "/datos", title: "Datos abiertos", text: "Todo lo de esta web para descargar, en formatos abiertos.", tone: "teal" }
  ]);

  const body = `
      <section class="intro">
        <p class="eyebrow">${esc(I.municipio)} · Datos</p>
        <h1>Datos</h1>
        <p class="lede">Lo que se puede contar del pueblo y de su Ayuntamiento, año a año: habitantes, documentos, plenos, contratos y gasto.</p>
      </section>
      ${cards}
      ${yearsPanel}
      <section class="v2-section" aria-labelledby="secciones-title">
        <h2 id="secciones-title">En esta sección</h2>
        ${sections}
      </section>`;

  return layout({
    title: "Datos",
    description: `${I.municipio} y su Ayuntamiento en cifras, año a año.`,
    canonical: `${origin}/en-cifras`,
    origin,
    active: "endatos",
    ogImage: "cifras",
    body
  });
}
