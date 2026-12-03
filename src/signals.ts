// /empresas/senales: patterns in the minor contracts worth a closer look, computed from the
// published notices only (no AI, nothing estimated). They are facts about the data, not findings
// of wrongdoing: a contract close to the limit, or several to the same company in a few weeks,
// can be perfectly legal. Natural persons appear by code (src/people.ts), never by name.
//
// Limits of a minor contract (Ley 9/2017 de Contratos del Sector Público, art. 118): 15.000 € for
// services and supplies and 40.000 € for works, without VAT; the notices publish the amount with
// VAT, so the lines are 18.150 € and 48.400 €.

import { INCOMPLETE_NOTE } from "./contractChecks";
import I from "@instancia/instancia";
import { buildCompanies } from "./companies";
import type { MinorContract } from "./fiestas";
import { esc, layout, truncate } from "./pages";
import { tenderStats } from "./tenders";
import { isWorks, LIMIT_SERVICES, LIMIT_WORKS, limitFlag, NEAR } from "./limits";

const WINDOW_DAYS = 30;
const LAW = "https://www.boe.es/eli/es/l/2017/11/08/9";

const euros = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const eur = (n: number) => euros.format(n);
const day = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");
const yearOf = (c: MinorContract) => (c.fecha ?? c.año ?? "").slice(0, 4);
const limitOf = (c: MinorContract) => (isWorks(c) ? LIMIT_WORKS : LIMIT_SERVICES);


type Company = { slug: string; name: string; contracts: MinorContract[] };

export type Signals = {
  priced: number;
  pricedYears: string[];
  histogram: { from: number; n: number }[]; // 1.000 € bands up to 20.000 €
  near: { c: MinorContract; company: Company | null; limit: number }[];
  chains: { company: Company; contracts: MinorContract[] }[];
  overYear: { company: Company; year: string; total: number; n: number }[];
  topByYear: { year: string; rows: { company: Company; n: number; share: number }[]; total: number }[];
  topAmount: { company: Company; amount: number; n: number; share: number }[];
  totalAmount: number;
};

export function computeSignals(all: MinorContract[]): Signals {
  const { companies } = buildCompanies(all);
  const companyOf = new Map<string, Company>();
  for (const co of companies) for (const c of co.contracts) companyOf.set(c.id, co);
  const priced = all.filter((c) => c.importe !== null);

  const histogram = Array.from({ length: 20 }, (_, i) => ({ from: i * 1000, n: priced.filter((c) => c.importe! >= i * 1000 && c.importe! < (i + 1) * 1000).length }));

  const near = priced
    .filter((c) => c.importe! >= limitOf(c) * NEAR && c.importe! <= limitOf(c))
    .map((c) => ({ c, company: companyOf.get(c.id) ?? null, limit: limitOf(c) }))
    .sort((a, b) => b.c.importe! / b.limit - a.c.importe! / a.limit);

  // Three or more contracts to the same company within WINDOW_DAYS (dated contracts only).
  const chains: Signals["chains"] = [];
  for (const co of companies) {
    const dated = co.contracts.filter((c) => c.fecha).sort((a, b) => a.fecha!.localeCompare(b.fecha!));
    let i = 0;
    while (i < dated.length) {
      let j = i;
      while (j + 1 < dated.length && (Date.parse(dated[j + 1].fecha!) - Date.parse(dated[i].fecha!)) / 86400000 <= WINDOW_DAYS) j += 1;
      if (j - i + 1 >= 3) {
        chains.push({ company: co, contracts: dated.slice(i, j + 1) });
        i = j + 1;
      } else i += 1;
    }
  }
  chains.sort((a, b) => b.contracts.length - a.contracts.length || b.contracts[0].fecha!.localeCompare(a.contracts[0].fecha!));

  // A company's minor contracts in one year adding up to more than the limit (published amounts).
  const overYear: Signals["overYear"] = [];
  for (const co of companies) {
    const byYear = new Map<string, MinorContract[]>();
    for (const c of co.contracts.filter((x) => x.importe !== null)) byYear.set(yearOf(c), [...(byYear.get(yearOf(c)) ?? []), c]);
    for (const [year, list] of byYear) {
      const total = list.reduce((s, c) => s + c.importe!, 0);
      if (list.length >= 2 && total > LIMIT_SERVICES) overYear.push({ company: co, year, total, n: list.length });
    }
  }
  overYear.sort((a, b) => b.total - a.total);

  const years = [...new Set(all.map(yearOf).filter(Boolean))].sort().reverse();
  const topByYear = years.map((year) => {
    const inYear = all.filter((c) => yearOf(c) === year);
    const counts = new Map<Company, number>();
    for (const c of inYear) {
      const co = companyOf.get(c.id);
      if (co) counts.set(co, (counts.get(co) ?? 0) + 1);
    }
    const rows = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([company, n]) => ({ company, n, share: n / inYear.length }));
    return { year, rows, total: inYear.length };
  }).filter((y) => y.total >= 10);

  const totalAmount = priced.reduce((s, c) => s + c.importe!, 0);
  const topAmount = companies
    .map((company) => {
      const list = company.contracts.filter((c) => c.importe !== null);
      const amount = list.reduce((s, c) => s + c.importe!, 0);
      return { company, amount, n: list.length, share: totalAmount ? amount / totalAmount : 0 };
    })
    .filter((r) => r.amount > 0)
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 10);

  return {
    priced: priced.length,
    pricedYears: [...new Set(priced.map(yearOf))].sort(),
    histogram,
    near,
    chains,
    overYear,
    topByYear,
    topAmount,
    totalAmount
  };
}

// ---------------------------------------------------------------------------------------

const companyLink = (co: Company | null, fallback: string | null) =>
  co ? `<a href="/empresas/${esc(co.slug)}">${esc(co.name)}</a>` : esc(fallback ?? "persona física");
const contractLink = (c: MinorContract) => `<a href="${esc(c.url)}" rel="noopener noreferrer">${esc(truncate(c.titulo, 110))}</a>`;
const pct = (x: number) => `${Math.round(x * 100)} %`;
// Close to the limit, the decimal matters: 99,6 % is not the limit itself.
const pctLimit = (x: number) => `${(Math.floor(x * 1000) / 10).toLocaleString("es-ES", { maximumFractionDigits: 1 })} %`;

// Bars of contracts per 1.000 € band, with the 18.150 € line (SVG, no inline styles).
function histogramSvg(h: Signals["histogram"]): string {
  const max = Math.max(...h.map((b) => b.n), 1);
  const w = 30;
  const height = 160;
  const bars = h
    .map((b, i) => {
      const bh = Math.round((b.n / max) * (height - 44));
      const near = b.from >= 16000 && b.from < 19000;
      return `<g><rect x="${i * w + 4}" y="${height - 20 - bh}" width="${w - 8}" height="${bh}" class="${near ? "bar-near" : "bar"}"><title>${b.from / 1000}–${b.from / 1000 + 1} mil €: ${b.n} contratos</title></rect>${b.n ? `<text x="${i * w + w / 2}" y="${height - 24 - bh}" text-anchor="middle" class="bar-n">${b.n}</text>` : ""}${i % 5 === 0 ? `<text x="${i * w + 2}" y="${height - 4}" class="bar-axis">${b.from / 1000}k</text>` : ""}</g>`;
    })
    .join("");
  const lx = (LIMIT_SERVICES / 1000) * w;
  return `<svg class="signals-chart" viewBox="0 0 ${h.length * w} ${height}" role="img" aria-label="Contratos por tramo de importe de 1.000 €, de 0 a 20.000 €; la línea marca el límite de 18.150 € con IVA">${bars}<line x1="${lx}" x2="${lx}" y1="6" y2="${height - 20}" class="limit-line" /><text x="${lx - 4}" y="14" text-anchor="end" class="limit-label">18.150 €</text></svg>`;
}

export function renderSignalsPage(origin: string, s: Signals): string {
  const yearsText = s.pricedYears.length ? `${s.pricedYears[0]}–${s.pricedYears[s.pricedYears.length - 1]}` : "";
  const body = `
      <nav class="crumbs" aria-label="Ruta"><a href="/empresas">Empresas</a> <span aria-hidden="true">›</span> Señales</nav>
      <section class="intro">
        <p class="eyebrow">Contratos menores</p>
        <h1>Señales para revisar</h1>
        <p class="lede">Patrones en los contratos menores que merece la pena mirar con calma. Son hechos de los datos publicados, no irregularidades: un contrato cerca del límite o varios seguidos a la misma empresa pueden ser perfectamente legales.</p>
      </section>
      <section class="panel">
        <h2>Los límites</h2>
        <p>Un contrato menor se adjudica directamente, sin concurso, si su valor es inferior a <strong>15.000 €</strong> en servicios y suministros o a <strong>40.000 €</strong> en obras, sin IVA (<a href="${LAW}" rel="noopener">Ley 9/2017, art. 118</a>). Los anuncios de 2018–2020 no dicen si su importe incluye el IVA, así que aquí se comparan con el límite más el 21 % de IVA, <strong>${eur(LIMIT_SERVICES)}</strong> y <strong>${eur(LIMIT_WORKS)}</strong>: la lectura más favorable al Ayuntamiento. Lo que llega a esa línea o la pasa no es inferior al límite en ningún caso; lo que queda entre el límite y esa línea depende del IVA, que el anuncio no aclara. Obras o servicio: lo dice el anuncio desde 2024; antes se deduce del título. La ley no permite dividir un contrato para quedar por debajo del límite.</p>
        <p class="note incomplete-years"><strong>Datos incompletos para 2021–2023.</strong> ${esc(INCOMPLETE_NOTE.replace(/^Datos incompletos para 2021–2023: /, ""))}</p>
        <p class="note">Los anuncios solo publican el importe de ${yearsText ? `${yearsText}` : "algunos años"} (${s.priced} contratos); desde 2024 no lo incluyen, así que las secciones con importes se limitan a esos años. Las personas físicas no se nombran: aparecen con un código («Adjudicatario 7K2QX») que agrupa todos sus contratos.</p>
      </section>

      <section class="panel" aria-labelledby="sg-limite">
        <h2 id="sg-limite">Importes junto al límite</h2>
        <p>Cuántos contratos hay en cada tramo de 1.000 €. Si los importes se acumulan justo por debajo de la línea, el límite está influyendo en cómo se contrata.</p>
        ${histogramSvg(s.histogram)}
        <p><strong>${s.near.length}</strong> ${s.near.length === 1 ? "contrato está" : "contratos están"} en el último 10 % antes del límite que le corresponde:</p>
        <div class="table-scroll" tabindex="0" role="region" aria-label="Contratos junto al límite"><table class="budget-table data-table">
          <thead><tr><th scope="col">Fecha</th><th scope="col">Contrato</th><th scope="col">Empresa</th><th scope="col">Importe</th><th scope="col">Del límite</th></tr></thead>
          <tbody>${s.near.map(({ c, company, limit }) => `<tr><td>${esc(day(c.fecha) || yearOf(c))}</td><td>${contractLink(c)}</td><td>${companyLink(company, null)}</td><td>${eur(c.importe!)}${limitFlag(c)}</td><td>${pctLimit(c.importe! / limit)}${limit === LIMIT_WORKS ? " (obras)" : ""}</td></tr>`).join("")}</tbody>
        </table></div>
      </section>

      <section class="panel" aria-labelledby="sg-seguidos">
        <h2 id="sg-seguidos">Varios contratos seguidos a la misma empresa</h2>
        <p>Tres o más contratos a la misma empresa en ${WINDOW_DAYS} días, con su importe cuando el anuncio lo publica (desde 2024 no lo hace). Puede ser normal (un mismo evento, varios servicios distintos) o un contrato dividido; el objeto de cada uno lo aclara, y una suma por encima de ${eur(LIMIT_SERVICES)} merece más atención.</p>
        ${s.chains.length ? s.chains.slice(0, 40).map((ch) => {
          const priced = ch.contracts.filter((c) => c.importe !== null);
          const sum = priced.reduce((x, c) => x + c.importe!, 0);
          const value = !priced.length
            ? '<span class="muted">importes no publicados</span>'
            : `<strong>${eur(sum)}</strong>${priced.length < ch.contracts.length ? ` <span class="muted">(${priced.length} de ${ch.contracts.length} con importe)</span>` : ""}${sum > LIMIT_SERVICES ? ' <span class="tag tag-pending">más que el límite</span>' : ""}`;
          return `
        <details class="signals-chain"><summary>${companyLink(ch.company, null)} · <strong>${ch.contracts.length} contratos</strong> del ${esc(day(ch.contracts[0].fecha))} al ${esc(day(ch.contracts[ch.contracts.length - 1].fecha))} · ${value}</summary>
          <table class="data-table signals-chain-table"><thead><tr><th scope="col">Fecha</th><th scope="col">Contrato</th><th scope="col">Importe</th></tr></thead><tbody>${ch.contracts
            .map((c) => `<tr><td>${esc(day(c.fecha))}</td><td>${contractLink(c)}</td><td>${c.importe !== null ? `${eur(c.importe)}${limitFlag(c)}` : '<span class="muted">no publicado</span>'}</td></tr>`)
            .join("")}${priced.length > 1 ? `<tr><th scope="row" colspan="2">Total${priced.length < ch.contracts.length ? " publicado" : ""}</th><td><strong>${eur(sum)}</strong></td></tr>` : ""}</tbody></table>
        </details>`;
        }).join("") : "<p>Ninguno.</p>"}
        ${s.chains.length > 40 ? `<p class="note">Se muestran los 40 grupos más grandes de ${s.chains.length}.</p>` : ""}
      </section>

      <section class="panel" aria-labelledby="sg-anual">
        <h2 id="sg-anual">Suma anual por empresa por encima del límite</h2>
        <p>Empresas cuyos contratos menores de un mismo año suman más de ${eur(LIMIT_SERVICES)} (años con importes publicados). No es ilegal por sí mismo si son prestaciones distintas, pero es donde suele mirarse si un contrato se ha fraccionado.</p>
        <div class="table-scroll" tabindex="0" role="region" aria-label="Suma anual por empresa"><table class="budget-table data-table">
          <thead><tr><th scope="col">Año</th><th scope="col">Empresa</th><th scope="col">Contratos</th><th scope="col" data-bars>Suma</th></tr></thead>
          <tbody>${s.overYear.map((r) => `<tr><td>${esc(r.year)}</td><td>${companyLink(r.company, null)}</td><td>${r.n}</td><td>${eur(r.total)}</td></tr>`).join("") || '<tr><td colspan="4">Ninguna.</td></tr>'}</tbody>
        </table></div>
      </section>

      ${(() => {
        const t = tenderStats();
        if (!t.awards) return "";
        return `<section class="panel" aria-labelledby="sg-una-oferta">
        <h2 id="sg-una-oferta">Licitaciones con una sola oferta</h2>
        <p>En los contratos que sí se sacan a concurso, ${t.single.length} de ${t.awards} adjudicaciones (${(Math.round(t.singleShare * 1000) / 10).toLocaleString("es-ES")} %) recibieron una sola oferta: no hubo competencia. Ver todas en <a href="/empresas/licitaciones">licitaciones</a>.</p>
        ${t.single.length ? `<ul>${t.single.map(({ l, r }) => `<li>${esc(day(r.fecha))} · ${l.enlace ? `<a href="${esc(l.enlace)}" rel="noopener noreferrer">${esc(truncate(l.titulo, 110))}</a>` : esc(truncate(l.titulo, 110))} · ${r.importe !== null ? eur(r.importe) : "—"} sin IVA · ${r.personaFisica ? "persona física" : esc(r.adjudicatario ?? "—")}</li>`).join("")}</ul>` : ""}
      </section>`;
      })()}

      <section class="panel" aria-labelledby="sg-concentracion">
        <h2 id="sg-concentracion">Concentración</h2>
        <p>Las empresas con más contratos menores cada año, y su parte del total.</p>
        <div class="signals-years">${s.topByYear.map((y) => `
          <div><h3>${esc(y.year)} <span class="muted">(${y.total} contratos)</span></h3><ol>${y.rows.map((r) => `<li>${companyLink(r.company, null)} · ${r.n} (${pct(r.share)})</li>`).join("")}</ol></div>`).join("")}
        </div>
        ${s.topAmount.length ? `<h3>Más importe adjudicado (${esc(yearsText)})</h3><ol>${s.topAmount.map((r) => `<li>${companyLink(r.company, null)} · ${eur(r.amount)} en ${r.n} contratos (${pct(r.share)} del total)</li>`).join("")}</ol>` : ""}
      </section>
      <p class="note">Calculado con los anuncios de adjudicación publicados en la sede electrónica. Las obras se reconocen por el título del contrato (obra, reforma, pavimentación…), así que alguna puede contarse como servicio. Si ves un error, el anuncio original de cada contrato es la referencia. Contratos por urgencia o emergencia, plazos, quién adjudica, <a href="/contratos#c-repetidos">contratos que se repiten cada año</a> y <a href="/contratos#c-cuando">varios contratos a una empresa el mismo día</a>: <a href="/contratos">cómo contrata el Ayuntamiento</a>.</p>`;
  return layout({
    title: "Señales en los contratos menores",
    description: `Contratos menores del ${I.ayuntamiento} junto al límite legal, contratos seguidos a la misma empresa, sumas anuales y concentración, con enlace a cada anuncio.`,
    canonical: `${origin}/empresas/senales`,
    origin,
    active: "empresas",
    body
  });
}
