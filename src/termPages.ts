// /mandatos: the council term by term (four years, from one corporation taking office to the
// next) and /alcaldes/<slug>: each mayor's time in office. Both are the year page's blocks
// (src/yearPage.ts) over a longer span; /mandatos compares the terms side by side.

import I from "@instancia/instancia";
import type { BudgetData } from "./budget";
import { electionDay, governmentSource, hasGovernment, tenures, terms, type Tenure, type Term } from "./government";
import { madridToday } from "./deadlines";
import { esc, fmt, layout } from "./pages";
import { partyLabel } from "./parties";
import { ownedYears, periodBody, periodContracts, periodSessions, siteYears, spentIn, termNav, type Period, type YearContext } from "./yearPage";

const euros = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const eur = (n: number) => euros.format(n);
const longDay = (iso: string) => new Intl.DateTimeFormat("es-ES", { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

const firstDay = (budget: BudgetData) => `${siteYears(budget)[0]}-01-01`;
const ongoing = (to: string) => to > madridToday();

// Terms and mayors that overlap the years the site has data for.
export const shownTerms = (budget: BudgetData) => (hasGovernment ? terms.filter((t) => t.to > firstDay(budget) && t.from <= madridToday()) : []);
export const shownTenures = (budget: BudgetData) => (hasGovernment ? tenures.filter((t) => t.to > firstDay(budget) && t.from <= madridToday()) : []);

export const termPeriod = (t: Term, budget: BudgetData): Period => ({
  from: t.from,
  to: t.to,
  years: ownedYears(t.from, t.to, budget),
  label: `${t.desde}–${t.hasta}`,
  en: `en el mandato ${t.desde}–${t.hasta}`
});

export const tenurePeriod = (t: Tenure, budget: BudgetData): Period => ({
  from: t.from,
  to: t.to,
  years: ownedYears(t.from, t.to, budget),
  label: t.nombre,
  en: `con ${t.nombre} de alcalde`
});

const parties = (list: string[]) => list.map((p) => partyLabel(p)).join(" / ");
const mayorLink = (t: Tenure) => `<a href="/alcaldes/${t.slug}">${esc(t.nombre)}</a>${t.partidos.length ? ` (${parties(t.partidos)})` : ""}`;

// Mayors of a term, in order, linked.
const termMayors = (t: Term) => {
  const list = tenures.filter((m) => m.terms.includes(t));
  return list.length > 1 ? `${list.slice(0, -1).map(mayorLink).join(", ")} y ${mayorLink(list[list.length - 1])}` : list.map(mayorLink).join("");
};

// What the data covers of a span, when it starts before the first year with data.
function coverage(p: Period, budget: BudgetData): string {
  const first = firstDay(budget);
  return p.from < first ? `<p class="note">Los datos de esta web empiezan en ${first.slice(0, 4)}: aquí solo está lo que cae desde entonces.</p>` : "";
}

const datesLine = (from: string, to: string, approx: boolean) =>
  `${approx ? "Aproximadamente del" : "Del"} ${longDay(from)} ${ongoing(to) ? "hasta hoy (en curso)" : `al ${longDay(to)}`}`;

export function renderTermPage(origin: string, slug: string, ctx: YearContext): string | null {
  const t = shownTerms(ctx.budget).find((x) => x.slug === slug);
  if (!t) return null;
  const p = termPeriod(t, ctx.budget);
  const list = shownTerms(ctx.budget);
  const i = list.indexOf(t);
  const head = `<p class="eyebrow">${esc(I.ayuntamiento)} · mandato a mandato</p>
        <h1>El mandato ${t.desde}–${t.hasta} en ${esc(I.municipio)}</h1>
        ${termNav(ctx.budget, t.slug)}
        <p class="government"><strong>Alcaldía:</strong> ${termMayors(t)}. <span class="muted">${governmentSource()}</span></p>
        <p class="lede">${datesLine(t.from, t.to, false)}: desde que la corporación salida de las elecciones del ${longDay(electionDay(t.desde))} tomó posesión ${ongoing(t.to) ? "hasta hoy. El mandato sigue en curso y las cifras crecen cada día." : "hasta que tomó posesión la siguiente."}</p>
        ${p.years.length ? `<p class="government">Años: ${p.years.map((y) => `<a href="/${y}">${y}</a>`).join(" · ")}${i > 0 ? ` · <a href="/mandatos/${list[i - 1].slug}">← mandato anterior</a>` : ""}${i < list.length - 1 ? ` · <a href="/mandatos/${list[i + 1].slug}">mandato siguiente →</a>` : ""}</p>` : ""}
        ${coverage(p, ctx.budget)}`;
  const spent = p.years.map((y) => spentIn(ctx.budget, y)).filter((x): x is number => x !== null);
  return layout({
    title: `Mandato ${t.desde}–${t.hasta} en ${I.municipio}`,
    description: `Lo que hizo el Ayuntamiento de ${I.municipio} en el mandato ${t.desde}–${t.hasta}${spent.length ? `: ${eur(spent.reduce((a, b) => a + b, 0))} gastados en ${spent.length} años con cuentas cerradas` : ""}, el Pleno, los contratos y las publicaciones.`,
    canonical: `${origin}/mandatos/${t.slug}`,
    origin,
    active: "anios",
    ogImage: `mandato/${t.slug}`,
    body: periodBody(p, ctx, head)
  });
}

export function renderMayorPage(origin: string, slug: string, ctx: YearContext): string | null {
  const t = shownTenures(ctx.budget).find((x) => x.slug === slug);
  if (!t) return null;
  const p = tenurePeriod(t, ctx.budget);
  const others = shownTenures(ctx.budget);
  const head = `<p class="eyebrow">${esc(I.ayuntamiento)} · alcalde a alcalde</p>
        <h1>${esc(t.nombre)}</h1>
        <nav class="year-nav" aria-label="Alcalde"><span class="muted">Alcaldes:</span>${others.map((o) => `<a href="/alcaldes/${o.slug}"${o === t ? ' aria-current="page"' : ""}>${esc(o.nombre)}</a>`).join("")}</nav>
        <p class="government"><strong>${t.partidos.length ? parties(t.partidos) : "Alcalde"}</strong> · ${datesLine(t.from, t.to, t.approx)}. Mandatos: ${t.terms.map((x) => (shownTerms(ctx.budget).includes(x) ? `<a href="/mandatos/${x.slug}">${x.desde}–${x.hasta}</a>` : `${x.desde}–${x.hasta}`)).join(" · ")}. <span class="muted">${governmentSource()}</span></p>
        ${t.approx ? `<p class="note">Wikipedia solo da el año de los cambios de alcalde a mitad de mandato; se toma el 1 de enero de ese año.</p>` : ""}
        ${coverage(p, ctx.budget)}`;
  return layout({
    title: `${t.nombre}, alcalde de ${I.municipio}`,
    description: `Lo que hizo el Ayuntamiento de ${I.municipio} con ${t.nombre} de alcalde (${t.desde}–${ongoing(t.to) ? "hoy" : t.hasta}): dinero, Pleno, contratos y publicaciones.`,
    canonical: `${origin}/alcaldes/${t.slug}`,
    origin,
    active: "anios",
    ogImage: `alcalde/${t.slug}`,
    body: periodBody(p, ctx, head)
  });
}

// Every term side by side, then every mayor.
export function renderTermsIndex(origin: string, ctx: YearContext): string | null {
  const list = shownTerms(ctx.budget);
  if (!list.length) return null;
  const rows = list
    .map((t) => {
      const p = termPeriod(t, ctx.budget);
      const spent = p.years.map((y) => spentIn(ctx.budget, y)).filter((x): x is number => x !== null);
      const inv = p.years.map((y) => ctx.budget.años[y]?.liquidacion?.gastos["6"]?.obligaciones).filter((x): x is number => x !== undefined);
      const sessions = periodSessions(p, ctx.sessions);
      const approved = sessions.reduce((n, s) => n + s.puntos.filter((x) => x.resultado === "aprobado").length, 0);
      const contracts = periodContracts(p, ctx.contracts).length;
      return `<tr><th scope="row"><a href="/mandatos/${t.slug}">${t.desde}–${t.hasta}</a>${ongoing(t.to) ? " <span class=\"muted\">(en curso)</span>" : ""}</th><td>${termMayors(t)}</td><td>${spent.length ? `${eur(spent.reduce((a, b) => a + b, 0) / spent.length)} <span class="muted">(${spent.length} ${spent.length === 1 ? "año" : "años"})</span>` : "—"}</td><td>${inv.length ? eur(inv.reduce((a, b) => a + b, 0)) : "—"}</td><td>${sessions.length ? `${fmt(sessions.length)} <span class="muted">· ${fmt(approved)} acuerdos</span>` : "—"}</td><td>${contracts ? fmt(contracts) : "—"}</td></tr>`;
    })
    .join("");
  const mayors = shownTenures(ctx.budget)
    .map((m) => `<li>${mayorLink(m)} <span class="muted">· ${m.approx ? "aprox. " : ""}${m.desde}–${ongoing(m.to) ? "hoy" : m.hasta}</span></li>`)
    .join("");
  const body = `
      <section class="intro">
        <p class="eyebrow">${esc(I.ayuntamiento)} · mandato a mandato</p>
        <h1>Mandatos y alcaldes de ${esc(I.municipio)}</h1>
        <p class="lede">Cada mandato son cuatro años, desde que toma posesión la corporación elegida en las elecciones municipales de mayo hasta que lo hace la siguiente. Abre uno para ver cómo le fue al pueblo en esos años, o mira lo que pasó con cada alcalde.</p>
      </section>
      <section class="panel" aria-labelledby="t-compare">
        <h2 id="t-compare">Los mandatos, comparados</h2>
        <div class="table-scroll" tabindex="0" role="region" aria-label="Mandatos comparados"><table class="budget-table data-table">
          <thead><tr><th scope="col">Mandato</th><th scope="col">Alcaldía</th><th scope="col">Gasto medio al año</th><th scope="col">Invertido</th><th scope="col">Plenos</th><th scope="col">Contratos menores</th></tr></thead>
          <tbody>${rows}</tbody></table></div>
        <p class="note">El gasto y la inversión cuentan solo los años con las cuentas cerradas; cada año va al mandato que gobernó la mayor parte de él. Plenos y contratos dependen de lo que se ha podido leer de la sede electrónica, que no cubre todos los años: compara con cuidado. <span class="muted">${governmentSource()}</span></p>
      </section>
      <section class="panel" aria-labelledby="t-mayors">
        <h2 id="t-mayors">Alcaldes</h2>
        <ul class="plain-list">${mayors}</ul>
      </section>`;
  return layout({
    title: `Mandatos y alcaldes de ${I.municipio}`,
    description: `El Ayuntamiento de ${I.municipio} mandato a mandato y alcalde a alcalde: dinero, Pleno, contratos y publicaciones de cada cuatro años.`,
    canonical: `${origin}/mandatos`,
    origin,
    active: "anios",
    ogImage: "mandatos",
    body
  });
}

// Preview image text for /og/mandato/<slug>, /og/alcalde/<slug> and /og/mandatos.
export function termOgCard(path: string, budget: BudgetData): { eyebrow: string; title: string; detail?: string } | null {
  if (path === "mandatos" && shownTerms(budget).length) return { eyebrow: `${I.ayuntamiento} · mandato a mandato`, title: `Mandatos y alcaldes de ${I.municipio}`, detail: "Cómo le fue al pueblo cada cuatro años" };
  const term = path.match(/^mandato\/(\d{4}-\d{4})$/);
  if (term) {
    const t = shownTerms(budget).find((x) => x.slug === term[1]);
    if (!t) return null;
    const names = tenures.filter((m) => m.terms.includes(t)).map((m) => `${m.nombre}${m.partidos.length ? ` (${m.partidos.join(" / ")})` : ""}`);
    return { eyebrow: `${I.ayuntamiento} · mandato a mandato`, title: `El mandato ${t.desde}–${t.hasta} en ${I.municipio}`, detail: [names.length ? `Alcaldía: ${names.join(" y ")}` : "", "dinero, Pleno, contratos y publicaciones"].filter(Boolean).join(" · ") };
  }
  const mayor = path.match(/^alcalde\/([a-z0-9-]+)$/);
  if (mayor) {
    const t = shownTenures(budget).find((x) => x.slug === mayor[1]);
    if (!t) return null;
    return { eyebrow: `${I.ayuntamiento} · alcalde a alcalde`, title: t.nombre, detail: `${t.partidos.join(" / ")}${t.partidos.length ? " · " : ""}${t.desde}–${ongoing(t.to) ? "hoy" : t.hasta} · dinero, Pleno, contratos y publicaciones` };
  }
  return null;
}

