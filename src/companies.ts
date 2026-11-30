// /empresas: the companies the council awards minor contracts to, with how many each year
// and how much, where the notice says. /empresas/<slug>: one company, every contract.
// Only legal entities are listed (isCompany): many minor contracts go to self-employed
// people, who stay in the official notices and the API but aren't singled out here.
// One company is written many ways ("X, S.L", "X SOCIEDAD LIMITADA"): companyKey joins them.

import I from "@instancia/instancia";
import type { MinorContract } from "./fiestas";
import { esc, fmt, layout, tile, truncate } from "./pages";
import { isCompany } from "./yearPage";

const LEGAL_FORMS: [RegExp, string][] = [
  [/SOCIEDAD\s*(DE\s*RESPONSABILIDAD\s*)?LIMITADA\s*LABORAL/g, " SLL "],
  [/SOCIEDAD\s*(DE\s*RESPONSABILIDAD\s*)?LIMITADA\s*UNIPERSONAL/g, " SLU "],
  [/SOCIEDAD\s*(DE\s*RESPONSABILIDAD\s*)?LIMITADA\s*PROFESIONAL/g, " SLP "],
  [/SOCIEDAD\s*(DE\s*RESPONSABILIDAD\s*)?LIMITADA/g, " SL "],
  [/SOCIEDAD\s*ANONIMA\s*UNIPERSONAL/g, " SAU "],
  [/SOCIEDAD\s*ANONIMA/g, " SA "],
  [/SOCIEDAD\s*COOPERATIVA(\s*ANDALUZA)?/g, " SCOOP "],
  [/SOCIEDAD\s*CIVIL/g, " SC "],
  [/COMUNIDAD\s*DE\s*BIENES/g, " CB "]
];

// "Imprenta Acosta, S.L." and "IMPRENTA ACOSTA SOCIEDAD LIMITADA" → "IMPRENTA ACOSTA".
export function companyKey(name: string): string {
  let s = name.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  for (const [re, to] of LEGAL_FORMS) s = s.replace(re, to);
  s = s.replace(/\b(S)\.?\s?(L|A|C)\.?\s?(L|U|P)?\.?(?=\s|$|,)/g, (_m, a: string, b: string, c?: string) => ` ${a}${b}${c ?? ""} `);
  s = s.replace(/\bS\.?\s?COOP\.?(\s?(AND|M|V))?\.?/g, " SCOOP ").replace(/\bC\.?\s?B\.?(?=\s|$)/g, " CB ");
  s = s.replace(/[^A-Z0-9Ñ ]+/g, " ").replace(/\s+/g, " ").trim();
  return s.replace(/\s(SLL|SLU|SLP|SL|SAU|SA|SCOOP|SC|CB)$/, "").trim();
}

export const companySlug = (name: string) => slugOf(companyKey(name));
const slugOf = (key: string) => key.toLowerCase().replace(/ñ/g, "n").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

type Company = {
  slug: string;
  name: string; // the most common spelling
  spellings: string[];
  contracts: MinorContract[];
  byYear: Record<string, { n: number; known: number; amount: number }>;
  amount: number; // sum of the amounts published
  withAmount: number;
};

const yearOf = (c: MinorContract) => c.año ?? c.fecha?.slice(0, 4) ?? "?";
const euros = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const eur = (n: number) => euros.format(n);
const dayFmt = new Intl.DateTimeFormat("es-ES", { dateStyle: "medium", timeZone: "UTC" });

export function buildCompanies(all: MinorContract[]): { companies: Company[]; others: number; years: string[] } {
  const groups = new Map<string, MinorContract[]>();
  let others = 0;
  for (const c of all) {
    if (!c.adjudicatario || !isCompany(c.adjudicatario)) {
      others += 1;
      continue;
    }
    const key = companyKey(c.adjudicatario);
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  const companies = [...groups.entries()].map(([key, contracts]) => {
    const counts = new Map<string, number>();
    for (const c of contracts) counts.set(c.adjudicatario!, (counts.get(c.adjudicatario!) ?? 0) + 1);
    const byYear: Company["byYear"] = {};
    for (const c of contracts) {
      const y = (byYear[yearOf(c)] ??= { n: 0, known: 0, amount: 0 });
      y.n += 1;
      if (c.importe !== null) {
        y.known += 1;
        y.amount += c.importe;
      }
    }
    const priced = contracts.filter((c) => c.importe !== null);
    return {
      slug: slugOf(key),
      name: [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0].trim().replace(/\s*,\s*/g, ", "),
      spellings: [...counts.keys()],
      contracts: [...contracts].sort((a, b) => (b.fecha ?? yearOf(b)).localeCompare(a.fecha ?? yearOf(a))),
      byYear,
      amount: priced.reduce((n, c) => n + c.importe!, 0),
      withAmount: priced.length
    };
  });
  companies.sort((a, b) => b.contracts.length - a.contracts.length || b.amount - a.amount || a.name.localeCompare(b.name));
  const years = [...new Set(all.map(yearOf))].filter((y) => /^\d{4}$/.test(y)).sort();
  return { companies, others, years };
}

// Years whose notices publish the amount, for the explanation.
function pricedYears(all: MinorContract[], years: string[]) {
  const share = (y: string) => {
    const list = all.filter((c) => yearOf(c) === y);
    return list.length ? list.filter((c) => c.importe !== null).length / list.length : 0;
  };
  return { priced: years.filter((y) => share(y) > 0.5), unpriced: years.filter((y) => share(y) === 0) };
}

const yearList = (ys: string[]) => (ys.length > 2 && Number(ys[ys.length - 1]) - Number(ys[0]) === ys.length - 1 ? `${ys[0]} a ${ys[ys.length - 1]}` : ys.join(", "));

export function renderCompaniesPage(origin: string, all: MinorContract[]): string {
  const { companies, others, years } = buildCompanies(all);
  const { priced, unpriced } = pricedYears(all, years);
  const inCompanies = companies.reduce((n, c) => n + c.contracts.length, 0);
  const known = companies.reduce((n, c) => n + c.amount, 0);
  const TOP = 60;
  const row = (c: Company) =>
    `<tr><th scope="row"><a href="/empresas/${c.slug}">${esc(c.name)}</a></th>${years
      .map((y) => `<td>${c.byYear[y]?.n ? fmt(c.byYear[y].n) : ""}</td>`)
      .join("")}<td><strong>${fmt(c.contracts.length)}</strong></td><td>${c.withAmount ? eur(c.amount) : "—"}${c.withAmount && c.withAmount < c.contracts.length ? `<span class="muted"> (${fmt(c.withAmount)} de ${fmt(c.contracts.length)})</span>` : ""}</td></tr>`;
  const head = `<thead><tr><th scope="col">Empresa</th>${years.map((y) => `<th scope="col">${y}</th>`).join("")}<th scope="col">Total</th><th scope="col">Importe publicado</th></tr></thead>`;
  const byAmount = companies.filter((c) => c.amount > 0).sort((a, b) => b.amount - a.amount).slice(0, 10);

  const body = `
      <section class="intro">
        <p class="eyebrow">${esc(I.ayuntamiento)} · contratos menores</p>
        <h1>Empresas que contratan con el Ayuntamiento</h1>
        <p class="lede">Cuántos contratos menores ha recibido cada empresa cada año y cuánto ha cobrado por ellos, según los anuncios de adjudicación de la sede electrónica.</p>
        <div class="tiles">
          ${tile(fmt(companies.length), "empresas")}
          ${tile(fmt(inCompanies), "contratos con empresas", undefined, `${fmt(others)} más con autónomos u otros, sin nombrar aquí`)}
          ${tile(eur(known), "importe publicado", undefined, `solo de ${yearList(priced)}`)}
        </div>
        ${
          unpriced.length
            ? `<div class="finding"><strong>Desde ${unpriced[0]}, los anuncios no dicen cuánto cuesta cada contrato.</strong> Recogen el objeto, la fecha y el adjudicatario, pero no el importe, que el artículo 63.4 de la Ley de Contratos del Sector Público obliga a publicar junto a los demás datos, al menos cada trimestre. Por eso, de ${yearList(unpriced)} solo se puede contar cuántos contratos recibió cada empresa, no cuánto cobró. El Ayuntamiento tampoco publica estos contratos en la Plataforma de Contratación del Sector Público ni en su portal de transparencia.</div>`
            : ""
        }
      </section>

      ${
        byAmount.length
          ? `<section class="panel" aria-labelledby="c-amount">
        <h2 id="c-amount">Las que más han cobrado (${yearList(priced)})</h2>
        <p>Suma de los importes publicados en los anuncios de esos años.</p>
        <ul class="amount-list">${byAmount
          .map((c) => `<li><a href="/empresas/${c.slug}">${esc(c.name)}</a> <strong>${eur(c.amount)}</strong> <span class="muted">· ${fmt(c.withAmount)} ${c.withAmount === 1 ? "contrato" : "contratos"}</span></li>`)
          .join("")}</ul>
      </section>`
          : ""
      }

      <section class="panel" aria-labelledby="c-all">
        <h2 id="c-all">Contratos por empresa y año</h2>
        <p>Ordenadas por número de contratos. Cada empresa enlaza a la lista de sus contratos, con el anuncio oficial de cada uno.</p>
        <div class="table-scroll" tabindex="0" role="region" aria-label="Tabla: contratos de cada empresa por año"><table class="budget-table company-table">
          ${head}
          <tbody>${companies.slice(0, TOP).map(row).join("")}</tbody>
        </table></div>
        ${
          companies.length > TOP
            ? `<details class="more-rows"><summary>Ver las otras ${fmt(companies.length - TOP)} empresas</summary><div class="table-scroll" tabindex="0" role="region" aria-label="Resto de empresas"><table class="budget-table company-table">${head}<tbody>${companies.slice(TOP).map(row).join("")}</tbody></table></div></details>`
            : ""
        }
      </section>

      <section class="panel" aria-labelledby="c-method">
        <h2 id="c-method">Cómo se cuenta</h2>
        <ul class="method">
          <li>Fuente: los anuncios de adjudicación de contratos menores de la sede electrónica (${esc(I.contratosMenores?.[I.contratosMenores.length - 1]?.replace(/\.$/, "") ?? "")}), leídos cada lunes. También están en <a href="/api/contratos">/api/contratos</a>.</li>
          <li>Una misma empresa aparece escrita de varias formas («X, S.L.», «X SOCIEDAD LIMITADA»): se agrupan por su nombre sin la forma jurídica. Si dos empresas distintas tuvieran el mismo nombre, saldrían juntas.</li>
          <li>Solo se nombran personas jurídicas (sociedades, cooperativas, asociaciones…). Los contratos con autónomos se cuentan, pero no se nombra a nadie.</li>
          <li>No están todos los años completos: de ${yearList(years.filter((y) => all.filter((c) => yearOf(c) === y).length < 20))} la sede apenas tiene anuncios. Los contratos mayores, licitados, no están en esta página.</li>
        </ul>
      </section>`;
  return layout({
    title: "Empresas",
    description: `Qué empresas reciben contratos menores del ${I.ayuntamiento}, cuántos cada año y cuánto han cobrado.`,
    canonical: `${origin}/empresas`,
    origin,
    active: "empresas",
    body
  });
}

export function renderCompanyPage(origin: string, all: MinorContract[], slug: string): string | null {
  const { companies, years } = buildCompanies(all);
  const c = companies.find((x) => x.slug === slug);
  if (!c) return null;
  const rank = companies.indexOf(c) + 1;
  const yearsRows = years
    .filter((y) => c.byYear[y])
    .map((y) => {
      const b = c.byYear[y];
      return `<tr><th scope="row"><a href="/${y}#y-contracts">${y}</a></th><td>${fmt(b.n)}</td><td>${b.known ? eur(b.amount) : "no publicado"}${b.known && b.known < b.n ? `<span class="muted"> (${fmt(b.known)} de ${fmt(b.n)})</span>` : ""}</td></tr>`;
    })
    .join("");
  const rows = c.contracts
    .map(
      (k) =>
        `<tr><td>${k.fecha ? esc(dayFmt.format(new Date(`${k.fecha}T00:00:00Z`))) : esc(yearOf(k))}</td><td><a href="${esc(k.url)}" rel="noopener noreferrer">${esc(truncate(k.titulo, 180))}</a>${k.expediente ? ` <span class="muted">· exp. ${esc(k.expediente)}</span>` : ""}</td><td>${k.importe !== null ? eur(k.importe) : '<span class="muted">no publicado</span>'}</td><td><a href="/archivo/contratos/${esc(k.id)}.pdf">copia</a></td></tr>`
    )
    .join("");
  const body = `
      <section class="intro">
        <nav class="crumbs" aria-label="Ruta"><a href="/empresas">Empresas</a> <span aria-hidden="true">›</span> ${esc(truncate(c.name, 60))}</nav>
        <h1>${esc(c.name)}</h1>
        <div class="tiles">
          ${tile(fmt(c.contracts.length), c.contracts.length === 1 ? "contrato menor" : "contratos menores", undefined, `puesto ${fmt(rank)} de ${fmt(companies.length)} empresas`)}
          ${tile(c.withAmount ? eur(c.amount) : "—", "importe publicado", undefined, c.withAmount ? `de ${fmt(c.withAmount)} ${c.withAmount === 1 ? "contrato" : "contratos"}; el resto no lo dice` : "ningún anuncio dice el importe")}
        </div>
        ${c.spellings.length > 1 ? `<p class="note">Aparece escrita como: ${c.spellings.map((s) => `«${esc(s.trim())}»`).join(", ")}.</p>` : ""}
      </section>
      <section class="panel" aria-labelledby="co-years">
        <h2 id="co-years">Por año</h2>
        <div class="table-scroll" tabindex="0" role="region" aria-label="Contratos por año"><table class="budget-table">
          <thead><tr><th scope="col">Año</th><th scope="col">Contratos</th><th scope="col">Importe publicado</th></tr></thead>
          <tbody>${yearsRows}</tbody>
        </table></div>
      </section>
      <section class="panel" aria-labelledby="co-list">
        <h2 id="co-list">Contratos</h2>
        <div class="table-scroll" tabindex="0" role="region" aria-label="Lista de contratos"><table class="budget-table data-table pleno-table">
          <thead><tr><th scope="col">Fecha</th><th scope="col">Objeto</th><th scope="col">Importe</th><th scope="col">Archivo</th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>
        <p class="note">Cada objeto enlaza al anuncio oficial en la sede electrónica; «copia» es la copia archivada.</p>
      </section>`;
  return layout({
    title: c.name,
    description: `${c.name}: ${fmt(c.contracts.length)} contratos menores con el ${I.ayuntamiento}${c.withAmount ? `, ${eur(c.amount)} publicados` : ""}.`,
    canonical: `${origin}/empresas/${c.slug}`,
    origin,
    active: "empresas",
    ogImage: "empresas",
    body
  });
}
