// /empresas: the companies the council awards minor contracts to, with how many each year
// and how much, where the notice says. /empresas/<slug>: one company, every contract.
// Only legal entities are listed (isEntity: by name or CIF): many minor contracts go to self-employed
// people, who stay in the official notices and the API but aren't singled out here.
// One company is written many ways ("X, S.L", "X SOCIEDAD LIMITADA"): companyKey joins them.

import { INCOMPLETE_NOTE } from "./contractChecks";
import { contractChips } from "./contractFacets";
import I from "@instancia/instancia";
import mayores from "@instancia/contratos-mayores.json";
import type { MinorContract } from "./fiestas";
import { esc, fmt, layout, tile, truncate } from "./pages";
import { isEntity } from "./yearPage";
import { isCodeName } from "./people";
import { limitFlag } from "./limits";
import { bormeLinks, registerOf, sedes } from "./domicilios";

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

// Contracts read one by one from the contracts category (instancias/<slug>/contratos-mayores.json,
// checked against the documents by tools/sede/verificar_contratos.py). "ingreso" = a concession
// whose holder pays the council a fee (canon); natural persons have no name.
export type MajorContract = {
  id: string;
  documento: string;
  enlace: string;
  objeto: string;
  fecha: string;
  fechaNota?: string;
  fechaPrecision?: "año"; // only the file's year is known
  lote?: number;
  tipo: "gasto" | "ingreso";
  adjudicatario: string | null;
  nif: string | null;
  personaFisica: boolean;
  importe: number | null;
  importeConIva: number | null;
  periodo?: "año";
  nota?: string;
  lectura: "texto" | "ocr"; // text layer, or a scan read with OCR
  comprobadoEnImagen?: string[];
  sumaErronea?: boolean; // the document's own net + VAT does not match its total
  ivaParcial?: boolean;
};
export const majorContracts: MajorContract[] = ((mayores as { contratos?: MajorContract[] })?.contratos ?? []).slice().sort((a, b) => b.fecha.localeCompare(a.fecha));
// Documents of the contracts category already dealt with: read into majorContracts, or set aside
// in "descartados" (copies, notices, a certificate of an agreement already counted), with why.
export const majorDone = new Set([...majorContracts, ...((mayores as { descartados?: { id: string }[] })?.descartados ?? [])].map((m) => m.id));
// One company may be written differently in two contracts: the NIF joins them (the newest
// contract's spelling names the group).
const nifKey = new Map<string, string>();
for (const m of majorContracts) if (m.nif && m.adjudicatario && !nifKey.has(m.nif)) nifKey.set(m.nif, companyKey(m.adjudicatario));
const majorKey = (m: MajorContract) => (m.nif && nifKey.get(m.nif)) || companyKey(m.adjudicatario ?? "");

// What the council pays: with VAT when the contract states it (else the amount, VAT-exempt).
export const majorPaid = (c: MajorContract) => c.importeConIva ?? c.importe;

type Company = {
  slug: string;
  name: string; // the most common spelling
  spellings: string[];
  contracts: MinorContract[];
  major: MajorContract[];
  majorPaid: number; // sum of majorPaid over "gasto" contracts
  byYear: Record<string, { n: number; known: number; amount: number }>;
  amount: number; // sum of the amounts published
  withAmount: number;
};

const yearOf = (c: MinorContract) => c.año ?? c.fecha?.slice(0, 4) ?? "?";
const euros = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const eur = (n: number) => euros.format(n);
const dayFmt = new Intl.DateTimeFormat("es-ES", { dateStyle: "medium", timeZone: "UTC" });

// Spellings companyKey keeps apart that are one company: "AD SONIDO AUDIOVISUALES" / "AD SONIDOS
// Y AUDIOVISUALES", "INSTALACIONES Y DISEÑO ENERGIA SOLAR" / "… DE ENERGIA SOLAR", "PAGLOAL, S,.L"
// (a stray "S L"). Small words, plurals and a trailing legal form are ignored. Only for names
// that are companies; natural persons (shown by code) are never joined by name.
export const looseKey = (key: string) =>
  key
    .replace(/\b(?:DE|DEL|LA|LAS|LOS|EL|Y|E)\b/g, " ")
    .replace(/\s(?:S L|S A|S C|S L U|S L L)$/, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (w.length > 4 ? w.replace(/(?:ES|S)$/, "") : w))
    .join(" ");

// The groups of spellings that are one company, by company key: joined by the CIF the notices
// print (src/contracts.ts, companyCif) and by looseKey, unless two different CIFs say otherwise.
// Each group is named by its most used key, whose slug is the company's URL; the slugs of the
// other keys (their URLs before they were joined) redirect to it (companyRedirect).
function joinKeys(all: MinorContract[]): Map<string, string> {
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    const p = parent.get(k) ?? k;
    if (p === k) return k;
    const root = find(p);
    parent.set(k, root);
    return root;
  };
  const count = new Map<string, number>();
  const cifOf = new Map<string, string>();
  // Sociedad anónima or limitada, as written: a name joined by spelling must not mix them.
  const form = new Map<string, Set<string>>();
  for (const c of all) {
    if (!c.adjudicatario || c.personaFisica || !isEntity(c)) continue;
    const k = companyKey(c.adjudicatario);
    count.set(k, (count.get(k) ?? 0) + 1);
    if (c.cif && !cifOf.has(k)) cifOf.set(k, c.cif);
    const f = legalForm(c.adjudicatario);
    if (f) form.set(k, new Set([...(form.get(k) ?? []), f]));
  }
  for (const m of majorContracts) if (m.adjudicatario && m.nif && !m.personaFisica && /^[A-HJNP-SUVW]/.test(m.nif) && !cifOf.has(majorKey(m))) cifOf.set(majorKey(m), m.nif);
  const cifs = new Map<string, string>(); // root → its CIF
  const union = (a: string, b: string) => {
    const [ra, rb] = [find(a), find(b)];
    if (ra === rb) return;
    const [ca, cb] = [cifs.get(ra), cifs.get(rb)];
    if (ca && cb && ca !== cb) return; // two companies with similar names
    const [keep, drop] = (count.get(ra) ?? 0) >= (count.get(rb) ?? 0) ? [ra, rb] : [rb, ra];
    parent.set(drop, keep);
    count.set(keep, (count.get(keep) ?? 0) + (count.get(drop) ?? 0));
    const cif = ca ?? cb;
    if (cif) cifs.set(keep, cif);
  };
  for (const [k, cif] of cifOf) cifs.set(find(k), cif);
  const byCif = new Map<string, string>();
  for (const [k, cif] of cifOf) {
    if (byCif.has(cif)) union(byCif.get(cif)!, k);
    else byCif.set(cif, k);
  }
  const byLoose = new Map<string, string>();
  for (const k of [...count.keys()].sort((a, b) => (count.get(b) ?? 0) - (count.get(a) ?? 0) || a.localeCompare(b))) {
    const l = looseKey(k);
    const other = byLoose.get(l);
    const forms = new Set([...(form.get(k) ?? []), ...(other ? (form.get(other) ?? []) : [])]);
    if (other && forms.size <= 1) union(other, k);
    else if (!other) byLoose.set(l, k);
  }
  const out = new Map<string, string>();
  for (const k of count.keys()) if (find(k) !== k) out.set(k, find(k));
  return out;
}

const legalForm = (name: string) => {
  const n = name.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  if (/\bS\.?\s?A\.?(?:\s?U\.?)?\s*$|SOCIEDAD\s+ANONIMA/.test(n)) return "SA";
  if (/\bS\s?[.,]*\s?L\.?(?:\s?[LUP]\.?)?\s*$|SOCIEDAD\s+(?:DE\s+RESPONSABILIDAD\s+)?LIMITADA/.test(n)) return "SL";
  return null;
};

// The URL a company had under another spelling, now joined to another page.
export function companyRedirect(all: MinorContract[], slug: string): string | null {
  for (const [from, to] of joinKeys(all)) if (slugOf(from) === slug) return slugOf(to);
  return null;
}

export function buildCompanies(all: MinorContract[]): { companies: Company[]; others: number; years: string[] } {
  const groups = new Map<string, MinorContract[]>();
  const majorGroups = new Map<string, MajorContract[]>();
  const joined = joinKeys(all);
  const groupKey = (k: string) => joined.get(k) ?? k;
  for (const m of majorContracts) {
    if (!m.adjudicatario) continue;
    const key = groupKey(majorKey(m));
    majorGroups.set(key, [...(majorGroups.get(key) ?? []), m]);
    if (!groups.has(key)) groups.set(key, []);
  }
  let others = 0;
  // A name is a company if any of its spellings is ("SP ASCENSORES" and "SP ASCENSORES S.L.").
  // Natural persons come with a code instead of their name (src/people.ts) and group by it.
  const companyKeys = new Set(all.filter((c) => c.adjudicatario && (isEntity(c) || c.personaFisica)).map((c) => companyKey(c.adjudicatario!)));
  for (const c of all) {
    if (!c.adjudicatario || !companyKeys.has(companyKey(c.adjudicatario))) {
      others += 1;
      continue;
    }
    const key = c.personaFisica ? companyKey(c.adjudicatario) : groupKey(companyKey(c.adjudicatario));
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  const companies = [...groups.entries()].map(([key, contracts]) => {
    const counts = new Map<string, number>();
    for (const c of contracts) counts.set(c.adjudicatario!, (counts.get(c.adjudicatario!) ?? 0) + 1);
    const major = majorGroups.get(key) ?? [];
    if (!counts.size) for (const m of major) counts.set(m.adjudicatario!, (counts.get(m.adjudicatario!) ?? 0) + 1);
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
      major,
      majorPaid: major.filter((m) => m.tipo === "gasto").reduce((n, m) => n + (majorPaid(m) ?? 0), 0),
      byYear,
      amount: priced.reduce((n, c) => n + c.importe!, 0),
      withAmount: priced.length
    };
  });
  companies.sort((a, b) => b.contracts.length + b.major.length - (a.contracts.length + a.major.length) || b.amount + b.majorPaid - (a.amount + a.majorPaid) || a.name.localeCompare(b.name));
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

const MAJOR_NOTE =
  "Son los contratos firmados que la sede publica en su sección de contratos, de 2019 a 2025: no necesariamente todos los que el Ayuntamiento ha firmado. Los publicados como imagen escaneada se han leído con reconocimiento de texto (OCR) y cada importe se ha comprobado con su suma de IVA; tres contratos suman mal en el propio documento y se indica. Cuando la capa de texto del PDF perdió las cifras, se leyeron en la imagen de la página.";
const shortDay = (iso: string) => dayFmt.format(new Date(`${iso}T00:00:00Z`));
const majorDay = (m: MajorContract) => (m.fechaPrecision === "año" ? m.fecha.slice(0, 4) : shortDay(m.fecha));
const majorCompany = (m: MajorContract) =>
  m.adjudicatario ? `<a href="/empresas/${slugOf(majorKey(m))}">${esc(m.adjudicatario)}</a>` : '<span class="muted">persona física</span>';
const majorAmount = (m: MajorContract) => {
  const value = m.tipo === "gasto" ? majorPaid(m) : m.importe;
  // No figure: the note on the contract says why (a fee as a percentage, a document without it).
  if (value === null) return '<span class="muted">sin cifra</span>';
  const vat = m.tipo === "gasto" && m.importeConIva !== null ? " <span class=\"muted\">con IVA</span>" : "";
  return `${eur(value)}${m.periodo === "año" ? "/año" : ""}${vat}`;
};
function majorTable(list: MajorContract[], label: string, withCompany = true): string {
  return `<div class="table-scroll" tabindex="0" role="region" aria-label="${esc(label)}"><table class="budget-table data-table pleno-table">
          <thead><tr><th scope="col">Fecha</th><th scope="col">Contrato</th>${withCompany ? '<th scope="col">Adjudicatario</th>' : ""}<th scope="col" data-bars>Importe</th></tr></thead>
          <tbody>${list
            .map(
              (m) =>
                `<tr><td>${esc(majorDay(m))}</td><td><a href="${esc(m.enlace)}" rel="noopener noreferrer">${esc(m.objeto)}</a>${m.nota ? `<br><span class="muted">${esc(m.nota)}</span>` : ""}</td>${withCompany ? `<td>${majorCompany(m)}</td>` : ""}<td>${majorAmount(m)}</td></tr>`
            )
            .join("")}</tbody></table></div>`;
}

export type PendingMajor = { id: string; titulo: string; enlace: string; detectado: string; copia?: string };
// The new major contracts still to read: what the weekly check found, minus what has been dealt
// with since (the KV list is only pruned at the next check).
export const unreadMajor = (state: unknown): PendingMajor[] => ((state as { pendientes?: PendingMajor[] } | null)?.pendientes ?? []).filter((p) => !majorDone.has(p.id));

export function renderCompaniesPage(origin: string, all: MinorContract[], pending: PendingMajor[] = []): string {
  const { companies, others, years } = buildCompanies(all);
  const { priced, unpriced } = pricedYears(all, years);
  const inCompanies = companies.reduce((n, c) => n + c.contracts.length, 0);
  const known = companies.reduce((n, c) => n + c.amount, 0);
  const TOP = 60;
  const row = (c: Company) =>
    `<tr><th scope="row"><a href="/empresas/${c.slug}">${esc(c.name)}</a></th>${years
      .map((y) => `<td>${c.byYear[y]?.n ? fmt(c.byYear[y].n) : ""}</td>`)
      .join("")}<td><strong>${fmt(c.contracts.length)}</strong></td><td>${c.withAmount ? eur(c.amount) : "—"}${c.withAmount && c.withAmount < c.contracts.length ? `<span class="muted"> (${fmt(c.withAmount)} de ${fmt(c.contracts.length)})</span>` : ""}</td><td>${c.major.length ? `${fmt(c.major.length)}${c.majorPaid ? ` · ${eur(c.majorPaid)}` : ""}` : ""}</td></tr>`;
  const head = `<thead><tr><th scope="col">Empresa</th>${years.map((y) => `<th scope="col">${y}</th>`).join("")}<th scope="col">Total</th><th scope="col" data-bars="empresas-importe">Importe publicado</th><th scope="col">Contratos mayores</th></tr></thead>`;
  const spending = majorContracts.filter((m) => m.tipo === "gasto");
  const fees = majorContracts.filter((m) => m.tipo === "ingreso");
  const spent = spending.reduce((n, m) => n + (majorPaid(m) ?? 0), 0);
  const majorYears = [...new Set(majorContracts.map((m) => m.fecha.slice(0, 4)))].sort();
  const byAmount = companies.filter((c) => c.amount > 0).sort((a, b) => b.amount - a.amount).slice(0, 10);

  const body = `
      <section class="intro">
        <p class="eyebrow">${esc(I.ayuntamiento)} · contratos</p>
        <h1>Empresas que contratan con el Ayuntamiento</h1>
        <p class="lede">Qué empresas reciben contratos del Ayuntamiento, cuántos cada año y cuánto han cobrado, según los anuncios y contratos que publica en su sede electrónica.</p>
        <p class="note incomplete-years"><strong>Datos incompletos para 2021–2023.</strong> ${esc(INCOMPLETE_NOTE.replace(/^Datos incompletos para 2021–2023: /, ""))}</p>
        <p class="actions"><a class="button secondary" href="/empresas/licitaciones">Licitaciones: abiertas, ofertas recibidas y adjudicaciones</a> <a class="button secondary" href="/empresas/senales">Señales para revisar en los contratos menores</a></p>
        <div class="tiles">
          ${tile(fmt(companies.length), "empresas")}
          ${tile(fmt(inCompanies), "contratos con empresas", undefined, `${fmt(others)} más con autónomos u otros, sin nombrar aquí`)}
          ${tile(eur(known), "importe publicado de contratos menores", undefined, `solo de ${yearList(priced)}`)}
          ${spending.length ? tile(eur(spent), "en contratos mayores", undefined, `${fmt(spending.length)} contratos firmados, ${yearList(majorYears)}`) : ""}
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
        <h2 id="c-amount">Las que más han cobrado en contratos menores (${yearList(priced)})</h2>
        <p>Suma de los importes publicados en los anuncios de esos años.</p>
        <ul class="amount-list">${byAmount
          .map((c) => `<li><a href="/empresas/${c.slug}">${esc(c.name)}</a> <strong>${eur(c.amount)}</strong> <span class="muted">· ${fmt(c.withAmount)} ${c.withAmount === 1 ? "contrato" : "contratos"}</span></li>`)
          .join("")}</ul>
      </section>`
          : ""
      }

      ${
        majorContracts.length
          ? `<section class="panel" aria-labelledby="c-major">
        <h2 id="c-major">Contratos mayores</h2>
        <p>Los contratos licitados y firmados que el Ayuntamiento publica en su sede electrónica, leídos uno a uno: ${fmt(spending.length)} con ${eur(spent)} a pagar por el Ayuntamiento (con IVA cuando el contrato lo indica). Cada contrato enlaza al documento firmado.</p>
        ${majorTable(spending, "Contratos mayores: lo que paga el Ayuntamiento")}
        ${fees.length ? `<h3>Concesiones: lo que pagan al Ayuntamiento</h3><p>Bares, quioscos y el uso del pabellón: aquí es el adjudicatario quien paga un canon al Ayuntamiento.</p>${majorTable(fees, "Concesiones y canon")}` : ""}
        <p class="note">${MAJOR_NOTE}</p>
      </section>`
          : ""
      }

      <section class="panel" aria-labelledby="c-all">
        <h2 id="c-all">Contratos menores por empresa y año</h2>
        <p>Ordenadas por número de contratos. Cada empresa enlaza a la lista de sus contratos, con el anuncio oficial de cada uno.</p>
        <p class="note">Cuántos contratos se publican cada año y cuántos dicen su importe: <a href="/transparencia">transparencia año a año</a>. Cómo se tramitan (urgencias, emergencias), cuánto duran, qué se compra y quién los adjudica: <a href="/contratos">cómo contrata el Ayuntamiento</a>.</p>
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

      ${pending.length ? `<section class="panel" aria-labelledby="c-pending">
        <h2 id="c-pending">Contratos mayores nuevos, pendientes de leer</h2>
        <p>Publicados en la sede desde la última revisión. Ya están archivados; su importe y adjudicatario se añadirán cuando se lean y comprueben.</p>
        <ul class="norm-list">${pending.map((p) => `<li><a href="${esc(p.enlace)}" rel="noopener noreferrer">${esc(truncate(p.titulo, 160))}</a>${p.copia ? ` · <a href="/archivo/contratos/${esc(p.id)}.pdf">copia</a>` : ""}<p class="search-meta">Detectado el ${esc(dayFmt.format(new Date(p.detectado)))}</p></li>`).join("")}</ul>
      </section>` : ""}

      <section class="panel" aria-labelledby="c-method">
        <h2 id="c-method">Cómo se cuenta</h2>
        <ul class="method">
          <li>Fuente: los anuncios de adjudicación de contratos menores de la sede electrónica (${esc(I.contratosMenores?.[I.contratosMenores.length - 1]?.replace(/\.$/, "") ?? "")}), leídos cada lunes. También están en <a href="/api/contratos">/api/contratos</a>.</li>
          <li>Una misma empresa aparece escrita de varias formas («X, S.L.», «X SOCIEDAD LIMITADA»): se agrupan por su nombre sin la forma jurídica. Si dos empresas distintas tuvieran el mismo nombre, saldrían juntas.</li>
          <li>Solo se nombran personas jurídicas (sociedades, cooperativas, asociaciones…). Los autónomos no se nombran: cada uno aparece con un código fijo («Adjudicatario 7K2QX») que agrupa todos sus contratos.</li>
          <li>No están todos los años completos: de ${yearList(years.filter((y) => all.filter((c) => yearOf(c) === y).length < 20))} la sede apenas tiene anuncios.</li>
          <li>Contratos mayores: los de la sección de contratos de la sede, leídos uno a uno. Cada importe y cada NIF figuran literalmente en el documento firmado (en los escaneados, en su texto reconocido por OCR), la base más el IVA da el total, y una herramienta lo comprueba (<code>tools/sede/verificar_contratos.py</code>). Los contratos con personas físicas se cuentan sin nombrarlas.</li>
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

// A Junta de Gobierno agreement that names the company (src/juntaPages.ts links back here).
export type JuntaMention = { fecha: string | null; titulo: string; importe: number | null; url: string; senales: string[] };

export function renderCompanyPage(origin: string, all: MinorContract[], slug: string, junta: JuntaMention[] = []): string | null {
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
        `<tr><td>${k.fecha ? esc(dayFmt.format(new Date(`${k.fecha}T00:00:00Z`))) : esc(yearOf(k))}</td><td><a href="${esc(k.url)}" rel="noopener noreferrer">${esc(truncate(k.titulo, 180))}</a>${k.expediente ? ` <span class="muted">· exp. ${esc(k.expediente)}</span>` : ""}${contractChips(k)}</td><td>${k.importe !== null ? `${eur(k.importe)}${limitFlag(k)}` : '<span class="muted">no publicado</span>'}</td><td><a href="/archivo/contratos/${esc(k.id)}.pdf">copia</a></td></tr>`
    )
    .join("");
  const body = `
      <section class="intro">
        <nav class="crumbs" aria-label="Ruta"><a href="/empresas">Empresas</a> <span aria-hidden="true">›</span> ${esc(truncate(c.name, 60))}</nav>
        <h1>${esc(c.name)}</h1>
        <div class="tiles">
          ${c.contracts.length ? tile(fmt(c.contracts.length), c.contracts.length === 1 ? "contrato menor" : "contratos menores", undefined, `puesto ${fmt(rank)} de ${fmt(companies.length)} empresas`) : ""}
          ${c.contracts.length ? tile(c.withAmount ? eur(c.amount) : "—", "importe publicado de contratos menores", undefined, c.withAmount ? `de ${fmt(c.withAmount)} ${c.withAmount === 1 ? "contrato" : "contratos"}; el resto no lo dice` : "ningún anuncio dice el importe") : ""}
          ${c.major.length ? tile(fmt(c.major.length), c.major.length === 1 ? "contrato mayor" : "contratos mayores", undefined, c.majorPaid ? `${eur(c.majorPaid)} a pagar por el Ayuntamiento` : "concesión: paga un canon al Ayuntamiento") : ""}
        </div>
        ${isCodeName(c.name)
          ? `<p class="note">Una persona física (o un adjudicatario sin forma de empresa reconocible). El sitio no publica su nombre: todos sus contratos aparecen bajo este código, que siempre es el mismo, para poder ver cuántos ha recibido. El anuncio oficial de cada contrato, enlazado abajo, sí lo incluye.</p>`
          : c.spellings.length > 1 ? `<p class="note">Aparece escrita como: ${c.spellings.map((s) => `«${esc(s.trim())}»`).join(", ")}.</p>` : ""}
        ${officeNote(c.contracts, all)}
      </section>
      ${
        c.major.length
          ? `<section class="panel" aria-labelledby="co-major">
        <h2 id="co-major">Contratos mayores</h2>
        ${majorTable(c.major, `Contratos mayores de ${c.name}`, false)}
        ${c.major[0].nif ? `<p class="note">NIF en los contratos: ${esc([...new Set(c.major.map((m) => m.nif).filter(Boolean))].join(", "))}.</p>` : ""}
      </section>`
          : ""
      }
      ${c.contracts.length ? `<section class="panel" aria-labelledby="co-years">
        <h2 id="co-years">Por año</h2>
        <div class="table-scroll" tabindex="0" role="region" aria-label="Contratos por año"><table class="budget-table">
          <thead><tr><th scope="col">Año</th><th scope="col">Contratos</th><th scope="col" data-bars="empresas-importe">Importe publicado</th></tr></thead>
          <tbody>${yearsRows}</tbody>
        </table></div>
      </section>
      <section class="panel" aria-labelledby="co-list">
        <h2 id="co-list">Contratos menores</h2>
        <div class="table-scroll" tabindex="0" role="region" aria-label="Lista de contratos"><table class="budget-table data-table pleno-table">
          <thead><tr><th scope="col">Fecha</th><th scope="col">Objeto</th><th scope="col">Importe</th><th scope="col">Archivo</th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>
        <p class="note">Cada objeto enlaza al anuncio oficial en la sede electrónica; «copia» es la copia archivada.</p>
      </section>` : ""}
      ${junta.length ? `<section class="panel" aria-labelledby="co-junta">
        <h2 id="co-junta">En la Junta de Gobierno</h2>
        <p>Acuerdos de la Junta de Gobierno Local que nombran a esta empresa: adjudicaciones, planes de seguridad, certificaciones de obra, prórrogas, modificaciones, licencias.</p>
        <div class="table-scroll" tabindex="0" role="region" aria-label="Acuerdos de la Junta de Gobierno"><table class="budget-table data-table pleno-table">
          <thead><tr><th scope="col">Sesión</th><th scope="col">Acuerdo</th><th scope="col">Cifra mayor</th></tr></thead>
          <tbody>${junta.map((j) => `<tr><td>${j.fecha ? esc(dayFmt.format(new Date(`${j.fecha}T00:00:00Z`))) : "—"}</td><td><a href="${esc(j.url)}">${esc(truncate(j.titulo, 180))}</a>${j.senales.length ? ` <span class="tag tag-pending">${esc(j.senales.join(", "))}</span>` : ""}</td><td>${j.importe ? eur(j.importe) : "—"}</td></tr>`).join("")}</tbody>
        </table></div>
      </section>` : ""}`;
  return layout({
    title: `${c.name}: contratos con el Ayuntamiento`,
    // A natural person's page is kept out of search engines, even under a code.
    noindex: isCodeName(c.name),
    description: `${c.name}: ${fmt(c.contracts.length)} contratos menores con el ${I.ayuntamiento}${c.withAmount ? `, ${eur(c.amount)} publicados` : ""}.`,
    canonical: `${origin}/empresas/${c.slug}`,
    origin,
    active: "empresas",
    ogImage: "empresas",
    body
  });
}

// The registered office on the day of the company's latest contract with one known (BORME,
// src/domicilios.ts), and every entry the register published about the company, linked to boe.es.
function officeNote(contracts: MinorContract[], all: MinorContract[]): string {
  if (!contracts.length || contracts[0].personaFisica) return "";
  const offices = sedes(all);
  let note = "";
  let hoja: string | undefined;
  for (const k of contracts) {
    const s = offices.get(k.id);
    if (!hoja && s && "hoja" in s) hoja = s.hoja;
    if (!note && (s?.tipo === "aqui" || s?.tipo === "fuera")) {
      const b = bormeLinks(s.desde, s.fuente, s.entrada);
      note = `<p class="note">Domicilio social en ${esc(s.lugar)} el día de su contrato del ${esc(k.fecha ? dayFmt.format(new Date(`${k.fecha}T00:00:00Z`)) : yearOf(k))}, según el <a href="${esc(b.html)}" target="_blank" rel="noopener noreferrer">${esc(b.label)}</a>${b.pdf ? ` (<a href="${esc(b.pdf)}" target="_blank" rel="noopener noreferrer">PDF oficial</a>)` : ""}.</p>`;
    }
  }
  const reg = hoja ? registerOf(hoja) : null;
  if (!reg || !reg.entradas.length) return note;
  const items = reg.entradas
    .map((e) => {
      const b = bormeLinks(e.fecha, e.fuente, e.entrada);
      return `<li>${esc(dayFmt.format(new Date(`${e.fecha}T00:00:00Z`)))}: ${esc(e.texto)}. <a href="${esc(b.html)}" target="_blank" rel="noopener noreferrer">BORME, inscripción ${esc(e.entrada)}</a>${b.pdf ? ` · <a href="${esc(b.pdf)}" target="_blank" rel="noopener noreferrer">PDF</a>` : ""}</li>`;
    })
    .join("");
  return `${note}<details class="chart-table"><summary>En el Registro Mercantil${reg.hoja ? ` (hoja ${esc(reg.hoja)})` : ""}</summary><ul class="method">${items}</ul><p class="note">Inscripciones sobre el domicilio y el nombre publicadas en el <a href="https://www.boe.es/diario_borme/" target="_blank" rel="noopener noreferrer">Boletín Oficial del Registro Mercantil</a> desde 2009. La página del BOE tiene todas las inscripciones de ese día en la provincia: el número localiza esta.</p></details>`;
}
