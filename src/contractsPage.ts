// /contratos: how the council makes its minor contracts, from what each award notice says:
// tramitación (ordinary, urgent, emergency), type of contract, plazo de ejecución and órgano de
// contratación, with the concejal who held that delegación on the award date (decrees in the
// provincial bulletin, instancias/<slug>/instancia.ts). Counts only: since 2024 the notices
// don't publish amounts, so a contract of one day and one of a year weigh the same here.

import { INCOMPLETE_NOTE } from "./contractChecks";
import I from "@instancia/instancia";
import budget from "@instancia/presupuesto.json";
import type { BudgetData } from "./budget";
import { hbars } from "./charts";
import { buildCompanies } from "./companies";
import {
  cpvDivision,
  CPV_DIVISIONES,
  LAW,
  OTROS_PLAZOS,
  organoOf,
  recurrences,
  overYear,
  plazoOf,
  responsableOf,
  TRAMITACIONES,
  tramitacionOf,
  TRAMOS,
  tramoOf,
  typeCpvMismatch,
  type Responsable
} from "./contractFacets";
import type { MinorContract } from "./fiestas";
import { esc, fmt, layout, tile, truncate } from "./pages";
import { caseFileSlug, refKey } from "./search";

// What the worker adds from other sources: the case files cited by more than one document
// (src/casePage.ts) and, per company slug, the Junta de Gobierno agreements that name it.
export type ContractsExtras = { linkable?: Set<string>; junta?: Map<string, number> };

type Company = { slug: string; name: string; contracts: MinorContract[] };

const yearOf = (c: MinorContract) => (c.fecha ?? c.año ?? "").slice(0, 4);
const day = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");
const pct = (n: number, total: number) => (total ? `${(Math.round((n / total) * 1000) / 10).toLocaleString("es-ES")} %` : "—");
const count = (n: number, one: string, many: string) => `${fmt(n)} ${n === 1 ? one : many}`;
const bopLink = (cve: string, text: string) => `<a href="/bop/${esc(cve)}">${esc(text)}</a>`;

function tally<T>(list: T[], key: (x: T) => string | null): Map<string, number> {
  const out = new Map<string, number>();
  for (const x of list) {
    const k = key(x);
    if (k !== null) out.set(k, (out.get(k) ?? 0) + 1);
  }
  return out;
}

const dataTable = (label: string, head: string[], rows: string[][]) =>
  `<details class="chart-table"><summary>Ver datos</summary><div class="table-scroll" tabindex="0" role="region" aria-label="${esc(label)}: datos"><table><caption class="sr-only">${esc(label)}</caption><thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((v) => `<td>${v}</td>`).join("")}</tr>`).join("")}</tbody></table></div></details>`;

function responsableHtml(r: Responsable | null): string {
  if (!r) return '<span class="muted">—</span>';
  if (r.tipo === "alcalde") return `<a href="/alcaldes/${esc(r.slug)}">${esc(r.nombre)}</a> <span class="muted">· alcalde</span>`;
  if (r.tipo === "delegacion") return `${esc(r.d.concejal)} <span class="muted">· delegación ${esc(r.d.tipo)} (${bopLink(r.d.bop, "decreto")})</span>`;
  return `<span class="muted">Sin concejal con esa delegación en la fecha${r.d.fin ? ` (${bopLink(r.d.fin.bop, "decreto")})` : ""}</span>`;
}
const responsableKey = (r: Responsable | null) => (!r ? "—" : r.tipo === "alcalde" ? `a:${r.slug}` : r.tipo === "delegacion" ? `d:${r.d.concejal}:${r.d.desde}` : `s:${r.d.nombre}`);

const euros = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

// Spending of chapters 2 (goods and services) and 6 (investment) per budget policy, the part
// that contracts pay for, for the last two years with results; and which delegación's name
// matches each policy in each year (instancias/<slug>/instancia.ts, "politicas").
function areaSpending(all: MinorContract[]) {
  const data = budget as unknown as BudgetData;
  const years = Object.keys(data.años)
    .filter((y) => data.años[y].liquidacion?.politicasCapitulos)
    .sort()
    .slice(-2);
  if (!years.length || !I.delegaciones?.some((d) => d.politicas?.length)) return null;
  const spend = (y: string, pol: string) => {
    const c = data.años[y].liquidacion!.politicasCapitulos![pol] ?? {};
    return (c["2"] ?? 0) + (c["6"] ?? 0);
  };
  const activeIn = (y: string) => I.delegaciones!.filter((d) => d.politicas?.length && d.desde <= `${y}-12-31` && (!d.hasta || d.hasta > `${y}-01-01`));
  // One row per delegación name (the same area under another holder is another row).
  const rows = new Map<string, { nombre: string; concejales: Set<string>; tipo: string; politicas: string[]; gasto: Record<string, number>; contratos: Record<string, number> }>();
  for (const y of years)
    for (const d of activeIn(y)) {
      const r = rows.get(d.nombre) ?? { nombre: d.nombre, concejales: new Set(), tipo: d.tipo, politicas: d.politicas!, gasto: {}, contratos: {} };
      r.concejales.add(d.concejal);
      r.gasto[y] = d.politicas!.reduce((s, p) => s + spend(y, p), 0);
      r.contratos[y] = all.filter((c) => (c.fecha ?? "").startsWith(y) && organoOf(c) === d.nombre).length;
      rows.set(d.nombre, r);
    }
  const assigned = new Set(I.delegaciones.flatMap((d) => d.politicas ?? []));
  const policies = new Set(years.flatMap((y) => Object.keys(data.años[y].liquidacion!.politicasCapitulos!)));
  const rest = [...policies].filter((p) => !assigned.has(p)).sort();
  const restRow = {
    gasto: Object.fromEntries(years.map((y) => [y, rest.reduce((s, p) => s + spend(y, p), 0)])),
    contratos: Object.fromEntries(years.map((y) => [y, all.filter((c) => (c.fecha ?? "").startsWith(y) && organoOf(c) === "Alcalde").length]))
  };
  const total = Object.fromEntries(years.map((y) => [y, [...policies].reduce((s, p) => s + spend(y, p), 0)]));
  return { years, estado: Object.fromEntries(years.map((y) => [y, data.años[y].liquidacion!.estado])), rows: [...rows.values()].sort((a, b) => (b.gasto[years[years.length - 1]] ?? 0) - (a.gasto[years[years.length - 1]] ?? 0)), rest, restRow, total, programas: data.programas };
}

export function renderContractsPage(origin: string, all: MinorContract[], extras: ContractsExtras = {}): string {
  const { companies } = buildCompanies(all);
  const companyOf = new Map<string, Company>();
  for (const co of companies) for (const c of co.contracts) companyOf.set(c.id, co);
  const companyLink = (c: MinorContract) => {
    const co = companyOf.get(c.id);
    return co ? `<a href="/empresas/${esc(co.slug)}">${esc(co.name)}</a>` : esc(c.adjudicatario ?? "—");
  };
  // The case file, linked to /expedientes when another document (Junta, Pleno, tablón, BOP)
  // cites it too.
  const expedienteHtml = (c: MinorContract) => {
    if (!c.expediente) return '<span class="muted">—</span>';
    const key = refKey(c.expediente);
    return extras.linkable?.has(key) ? `<a href="/expedientes/${esc(caseFileSlug(key))}">${esc(c.expediente)}</a>` : esc(c.expediente);
  };
  const contractLink = (c: MinorContract) => `<a href="${esc(c.url)}" rel="noopener noreferrer">${esc(truncate(c.titulo, 120))}</a>`;

  // The notices that carry these fields (the template in use since 2024).
  const withData = all.filter((c) => tramitacionOf(c) !== null);
  const years = [...new Set(withData.map(yearOf).filter(Boolean))].sort();
  const span = years.length ? (years.length > 1 ? `${years[0]}–${years[years.length - 1]}` : years[0]) : "";
  const byYear = (list: MinorContract[], y: string) => list.filter((c) => yearOf(c) === y);

  // Tramitación
  const tram = (c: MinorContract) => tramitacionOf(c);
  const kinds = [...TRAMITACIONES, ...[...tally(withData, tram).keys()].filter((k) => !(TRAMITACIONES as string[]).includes(k))];
  const emergencias = withData.filter((c) => tram(c) === "Emergencia");
  const urgentes = withData.filter((c) => tram(c) === "Urgente");
  const tramRows = years.map((y) => {
    const list = byYear(withData, y);
    const t = tally(list, tram);
    const special = list.length - (t.get("Ordinaria") ?? 0);
    return `<tr><th scope="row">${esc(y)}</th>${kinds.map((k) => `<td>${fmt(t.get(k) ?? 0)}</td>`).join("")}<td>${fmt(list.length)}</td><td>${pct(special, list.length)}</td></tr>`;
  });
  const fastTable = (list: MinorContract[], label: string) =>
    `<div class="table-scroll" tabindex="0" role="region" aria-label="${esc(label)}"><table class="budget-table data-table">
          <thead><tr><th scope="col">Fecha</th><th scope="col">Contrato</th><th scope="col">Expediente</th><th scope="col">Empresa</th><th scope="col">Órgano</th><th scope="col">Plazo</th></tr></thead>
          <tbody>${list
            .map((c) => {
              const p = plazoOf(c.duracion);
              return `<tr><td>${esc(day(c.fecha) || yearOf(c))}</td><td>${contractLink(c)}${c.tipoContrato ? ` <span class="muted">· ${esc(c.tipoContrato)}</span>` : ""}</td><td>${expedienteHtml(c)}</td><td>${companyLink(c)}</td><td>${esc(organoOf(c) ?? "—")}</td><td>${p ? esc(p.etiqueta) : "—"}</td></tr>`;
            })
            .join("")}</tbody>
        </table></div>`;

  // Tipo de contrato
  const tipoCounts = [...tally(withData, (c) => c.tipoContrato?.trim() || null)].sort((a, b) => b[1] - a[1]);
  const tipos = tipoCounts.map(([t]) => t);
  const tipoChart = hbars(
    `Contratos por tipo, ${span}`,
    tipoCounts.map(([t, n]) => ({ label: t, value: n, tip: `${t}: ${count(n, "contrato", "contratos")} (${pct(n, withData.length)})` })),
    { format: fmt, table: dataTable("Contratos por tipo y año", ["Año", ...tipos, "Total"], years.map((y) => { const t = tally(byYear(withData, y), (c) => c.tipoContrato?.trim() || null); return [esc(y), ...tipos.map((k) => fmt(t.get(k) ?? 0)), fmt(byYear(withData, y).length)]; })) }
  );

  // Plazo de ejecución: every notice that states one (the older template too).
  const withPlazo = all.map((c) => ({ c, p: plazoOf(c.duracion) })).filter((x): x is { c: MinorContract; p: NonNullable<ReturnType<typeof plazoOf>> } => x.p !== null);
  const plazoYears = [...new Set(withPlazo.map((x) => yearOf(x.c)).filter(Boolean))].sort();
  const converted = withPlazo.filter((x) => x.p.dias !== null);
  const tramoCounts = TRAMOS.map((t) => ({ t, n: converted.filter((x) => tramoOf(x.p)!.key === t.key).length }));
  const others = withPlazo.filter((x) => x.p.dias === null);
  const overYearList = converted.filter((x) => overYear(x.p));
  const plazoChart = hbars(
    `Contratos por plazo de ejecución, ${plazoYears[0] ?? ""}–${plazoYears[plazoYears.length - 1] ?? ""}`,
    tramoCounts.map(({ t, n }) => ({ label: t.label, value: n, tip: `${t.label}: ${count(n, "contrato", "contratos")}` })),
    {
      format: fmt,
      table: dataTable("Contratos por plazo y año", ["Año", ...TRAMOS.map((t) => t.label), ...Object.values(OTROS_PLAZOS)], plazoYears.map((y) => {
        const list = withPlazo.filter((x) => yearOf(x.c) === y);
        return [esc(y), ...TRAMOS.map((t) => fmt(list.filter((x) => x.p.dias !== null && tramoOf(x.p)!.key === t.key).length)), ...Object.keys(OTROS_PLAZOS).map((k) => fmt(list.filter((x) => x.p.tipo === k).length))];
      }))
    }
  );

  // Órgano de contratación
  const withOrgano = withData.filter((c) => organoOf(c));
  const organos = [...tally(withOrgano, organoOf)].sort((a, b) => b[1] - a[1]);
  const organoChart = hbars(
    `Contratos por órgano de contratación, ${span}`,
    organos.map(([o, n]) => ({ label: o, value: n, tip: `${o}: ${count(n, "contrato", "contratos")} (${pct(n, withOrgano.length)})` })),
    { format: fmt, table: dataTable("Contratos por órgano y año", ["Órgano", ...years, "Total"], organos.map(([o, n]) => [esc(o), ...years.map((y) => fmt(byYear(withOrgano, y).filter((c) => organoOf(c) === o).length)), fmt(n)])) }
  );
  const organoRows = organos
    .map(([o, n]) => {
      const list = withOrgano.filter((c) => organoOf(c) === o);
      // Who held it, in date order, with how many of its contracts each.
      const groups = new Map<string, { r: Responsable | null; n: number; from: string }>();
      for (const c of list) {
        const r = responsableOf(o, c.fecha);
        const k = responsableKey(r);
        const g = groups.get(k) ?? { r, n: 0, from: c.fecha ?? "9999" };
        g.n += 1;
        if ((c.fecha ?? "9999") < g.from) g.from = c.fecha!;
        groups.set(k, g);
      }
      const who = [...groups.values()].sort((a, b) => a.from.localeCompare(b.from));
      const whoHtml = who.map((g) => `${responsableHtml(g.r)}${who.length > 1 ? ` <span class="muted">(${fmt(g.n)})</span>` : ""}`).join("<br />");
      const top = [...tally(list, (c) => companyOf.get(c.id)?.slug ?? null)].sort((a, b) => b[1] - a[1]).slice(0, 3);
      const topHtml = top.map(([slug, k]) => { const co = companies.find((x) => x.slug === slug)!; return `<a href="/empresas/${esc(slug)}">${esc(truncate(co.name, 40))}</a> <span class="muted">(${fmt(k)})</span>`; }).join("<br />");
      const em = list.filter((c) => tram(c) === "Emergencia").length;
      const ur = list.filter((c) => tram(c) === "Urgente").length;
      return `<tr><th scope="row">${esc(o)}</th><td>${whoHtml}</td><td data-sort="${n}">${fmt(n)}</td><td>${fmt(ur)}</td><td>${fmt(em)}</td><td>${topHtml || "—"}</td></tr>`;
    })
    .join("");
  const hasDelegations = Boolean(I.delegaciones?.length);

  const dated = withData.filter((c) => c.fecha);
  const firstDay = dated.map((c) => c.fecha!).sort()[0] ?? "";
  const lastDay = dated.map((c) => c.fecha!).sort().pop() ?? "";

  // Euros by area: the budget results next to the contract counts.
  const area = areaSpending(withData);
  const areaHtml = area
    ? (() => {
        const yHead = (y: string) => `${esc(y)}${area.estado[y] === "avance" ? " (avance)" : ""}`;
        const polNames = (ps: string[]) => ps.map((p) => `${esc(p)} ${esc(area.programas[p] ?? "")}`).join(", ");
        const rows = area.rows
          .map((r) => `<tr><th scope="row">${esc(r.nombre)} <span class="muted">· ${esc(r.tipo)}</span></th><td>${[...r.concejales].map(esc).join("<br />")}</td><td>${polNames(r.politicas)}</td>${area.years.map((y) => `<td>${r.gasto[y] !== undefined ? euros.format(r.gasto[y]) : "—"}</td>`).join("")}${area.years.map((y) => `<td>${r.contratos[y] !== undefined ? fmt(r.contratos[y]) : "—"}</td>`).join("")}</tr>`)
          .join("");
        const restRow = `<tr><th scope="row">Políticas sin delegación con ese nombre</th><td><span class="muted">Alcaldía</span></td><td>${polNames(area.rest)}</td>${area.years.map((y) => `<td>${euros.format(area.restRow.gasto[y])}</td>`).join("")}${area.years.map((y) => `<td>${fmt(area.restRow.contratos[y])} <span class="muted">(alcalde)</span></td>`).join("")}</tr>`;
        const totalRow = `<tr><th scope="row">Total</th><td></td><td></td>${area.years.map((y) => `<td>${euros.format(area.total[y])}</td>`).join("")}${area.years.map(() => "<td></td>").join("")}</tr>`;
        return `<section class="panel" aria-labelledby="c-gasto">
        <h2 id="c-gasto">Cuánto gasta cada área</h2>
        <p>Los anuncios ya no dicen cuánto cuesta cada contrato, pero la liquidación del presupuesto sí dice cuánto gastó el Ayuntamiento en cada política. Aquí, el gasto en bienes y servicios (capítulo 2) e inversiones (capítulo 6), que es lo que se paga con contratos, junto a la delegación cuyo nombre corresponde a esa política y los contratos menores que adjudicó.</p>
        <div class="table-scroll" tabindex="0" role="region" aria-label="Gasto por área"><table class="budget-table data-table">
          <thead><tr><th scope="col">Delegación</th><th scope="col">Concejal</th><th scope="col">Políticas de gasto</th>${area.years.map((y) => `<th scope="col">Gasto ${yHead(y)}</th>`).join("")}${area.years.map((y) => `<th scope="col">Contratos menores ${esc(y)}</th>`).join("")}</tr></thead>
          <tbody>${rows}${restRow}${totalRow}</tbody>
        </table></div>
        <p class="note">Una aproximación: las políticas de gasto (<a href="https://www.boe.es/buscar/act.php?id=BOE-A-2008-19916" rel="noopener">Orden EHA/3565/2008</a>) se asignan a la delegación por su nombre, y una política puede tocar a más de un área. Las delegaciones específicas no adjudican por sí mismas: sus contratos pueden figurar a nombre del alcalde. Un avance aún puede cambiar. Los anuncios con órgano de contratación empiezan el ${esc(day(firstDay))}, así que los contratos de ese año no están completos. Fuente: Ministerio de Hacienda, CONPREL (<a href="/presupuesto">Presupuesto</a>).</p>
      </section>`;
      })()
    : "";

  // What is bought: the CPV division.
  const withCpv = withData.filter((c) => cpvDivision(c));
  const cpvCounts = [...tally(withCpv, cpvDivision)].sort((a, b) => b[1] - a[1]);
  const cpvChart = hbars(
    `Contratos por lo que se compra (división CPV), ${span}`,
    cpvCounts.slice(0, 15).map(([d, n]) => ({ label: `${d} ${CPV_DIVISIONES[d]}`, value: n, tip: `${CPV_DIVISIONES[d]}: ${count(n, "contrato", "contratos")}` })),
    { format: fmt, table: dataTable("Contratos por división CPV", ["División", "Contratos"], cpvCounts.map(([d, n]) => [`${esc(d)} ${esc(CPV_DIVISIONES[d])}`, fmt(n)])) }
  );
  const mismatches = withData.filter(typeCpvMismatch);

  // Contracts that come back: same company, almost the same object, three years or more.
  const recurring = companies
    .flatMap((co) => recurrences(co.contracts).map((r) => ({ co, ...r })))
    .sort((a, b) => b.years.length - a.years.length || b.contracts.length - a.contracts.length);
  const recurringRows = recurring
    .map((r) => {
      const last = r.contracts[r.contracts.length - 1];
      return `<tr><td><a href="/empresas/${esc(r.co.slug)}">${esc(truncate(r.co.name, 50))}</a></td><td>${contractLink(last)}</td><td>${esc(r.years.join(", "))}</td><td>${fmt(r.contracts.length)}</td></tr>`;
    })
    .join("");

  // When: per month, and days on which one company got several contracts.
  // Only whole years: the notices with these fields start in mid-2024, and the current year is
  // not over, so adding up every year would make some months look emptier than they are.
  const fullYears = years.filter((y) => firstDay <= `${y}-01-31` && lastDay >= `${Number(y) + 1}-01-01`);
  const inFull = dated.filter((c) => fullYears.includes(yearOf(c)));
  const monthCounts = MONTHS.map((m, i) => ({ m, n: inFull.filter((c) => Number(c.fecha!.slice(5, 7)) === i + 1).length }));
  const monthChart = !fullYears.length ? "" : hbars(
    `Contratos por mes de adjudicación, ${fullYears.length > 1 ? `${fullYears[0]}–${fullYears[fullYears.length - 1]}` : fullYears[0]}`,
    monthCounts.map(({ m, n }) => ({ label: m, value: n, tip: `${m}: ${count(n, "contrato", "contratos")}` })),
    { format: fmt, table: dataTable("Contratos por mes y año", ["Mes", ...years], MONTHS.map((m, i) => [esc(m), ...years.map((y) => fmt(dated.filter((c) => c.fecha!.startsWith(`${y}-${String(i + 1).padStart(2, "0")}`)).length))])) }
  );
  const clusters = [...companies
    .flatMap((co) => [...tally(co.contracts.filter((c) => c.fecha && tramitacionOf(c) !== null), (c) => c.fecha!.slice(0, 10))].filter(([, n]) => n >= 3).map(([d, n]) => ({ co, d, n, list: co.contracts.filter((c) => (c.fecha ?? "").startsWith(d)) })))]
    .sort((a, b) => b.n - a.n || b.d.localeCompare(a.d));
  const clusterRows = clusters
    .map((x) => `<tr><td>${esc(day(x.d))}</td><td><a href="/empresas/${esc(x.co.slug)}">${esc(truncate(x.co.name, 50))}</a></td><td>${fmt(x.n)}</td><td>${x.list.slice(0, 4).map(contractLink).join("<br />")}${x.list.length > 4 ? `<br /><span class="muted">y ${fmt(x.list.length - 4)} más</span>` : ""}</td></tr>`)
    .join("");

  // Companies of these contracts that a Junta de Gobierno agreement names.
  const juntaRows = extras.junta
    ? companies
        .filter((co) => co.contracts.some((c) => tramitacionOf(c) !== null) && (extras.junta!.get(co.slug) ?? 0) > 0)
        .map((co) => ({ co, n: co.contracts.filter((c) => tramitacionOf(c) !== null).length, j: extras.junta!.get(co.slug)! }))
        .sort((a, b) => b.j - a.j || b.n - a.n)
    : [];

  const body = `
      <section class="intro">
        <p class="eyebrow">Contratos menores</p>
        <h1>Cómo contrata el Ayuntamiento</h1>
        <p class="lede">Cada anuncio de contrato menor dice cómo se tramitó, qué tipo de contrato es, cuánto dura y quién lo adjudicó. Aquí están contados año a año, con enlace a cada anuncio.</p>
        <p class="note incomplete-years"><strong>Datos incompletos para 2021–2023.</strong> ${esc(INCOMPLETE_NOTE.replace(/^Datos incompletos para 2021–2023: /, ""))}</p>
        <div class="tiles">
          ${tile(fmt(withData.length), "contratos con estos datos", undefined, span)}
          ${tile(fmt(emergencias.length), "por emergencia", "#c-emergencia", pct(emergencias.length, withData.length))}
          ${tile(fmt(urgentes.length), "por urgencia", "#c-tramitacion", pct(urgentes.length, withData.length))}
          ${tile(fmt(organos.length), "órganos que adjudican", "#c-organo")}
        </div>
      </section>
      <section class="panel note-panel">
        <p><strong>Son contratos contados, no euros.</strong> Desde 2024 los anuncios no publican el importe (<a href="/empresas">más sobre esto</a>), así que un contrato de un día y uno de un año pesan lo mismo en estas cifras. Los anuncios anteriores a 2024 usan otra plantilla: solo dicen la duración, que se cuenta abajo.</p>
      </section>

      <section class="panel" aria-labelledby="c-tramitacion">
        <h2 id="c-tramitacion">Tramitación</h2>
        <p>La <a href="${LAW}" rel="noopener">Ley 9/2017 de Contratos del Sector Público</a> prevé tres formas de tramitar un contrato:</p>
        <ul>
          <li><strong>Ordinaria</strong>: la normal.</li>
          <li><strong><span aria-hidden="true">» </span>Urgente</strong> (art. 119): para una necesidad inaplazable o cuando hay que acelerar la adjudicación por razones de interés público. Acorta los plazos, y el órgano de contratación debe declararla y motivarla en el expediente.</li>
          <li><strong><span aria-hidden="true">⚠︎ </span>Emergencia</strong> (art. 120): cuando la Administración tiene que actuar de inmediato por acontecimientos catastróficos, situaciones de grave peligro o necesidades que afecten a la defensa nacional. Permite encargar el trabajo sin expediente previo.</li>
        </ul>
        <div class="table-scroll" tabindex="0" role="region" aria-label="Tramitación por año"><table class="budget-table">
          <thead><tr><th scope="col">Año</th>${kinds.map((k) => `<th scope="col">${esc(k)}</th>`).join("")}<th scope="col">Total</th><th scope="col">No ordinaria</th></tr></thead>
          <tbody>${tramRows.join("")}</tbody>
        </table></div>
      </section>

      <section class="panel" aria-labelledby="c-emergencia">
        <h2 id="c-emergencia"><span aria-hidden="true">⚠︎ </span>Contratos por emergencia</h2>
        <p>Los ${fmt(emergencias.length)} contratos que el anuncio marca como de emergencia. El objeto de cada uno, tal como lo publica el Ayuntamiento, permite ver qué se contrató así; el anuncio no incluye el motivo de la emergencia.</p>
        ${emergencias.length ? fastTable(emergencias, "Contratos por emergencia") : "<p>Ninguno.</p>"}
        ${urgentes.length ? `<details class="signals-chain"><summary>Ver los ${fmt(urgentes.length)} contratos por urgencia</summary>${fastTable(urgentes, "Contratos por urgencia")}</details>` : ""}
      </section>

      <section class="panel" aria-labelledby="c-tipo">
        <h2 id="c-tipo">Tipo de contrato</h2>
        <p>Obras, suministros (comprar o alquilar cosas) o servicios. El límite de un contrato menor depende del tipo: 40.000 € sin IVA en obras y 15.000 € en lo demás (<a href="${LAW}" rel="noopener">art. 118</a>).</p>
        ${tipoChart}
      </section>

      <section class="panel" aria-labelledby="c-cpv">
        <h2 id="c-cpv">Qué se compra</h2>
        <p>Cada anuncio lleva un código CPV, el vocabulario común de contratos de la Unión Europea (<a href="https://eur-lex.europa.eu/legal-content/ES/TXT/?uri=CELEX:32008R0213" rel="noopener">Reglamento 213/2008</a>). Sus dos primeras cifras dicen de qué se trata. ${fmt(withCpv.length)} de los ${fmt(withData.length)} anuncios traen un código válido.</p>
        ${cpvChart}
        ${mismatches.length ? `<details class="signals-chain"><summary>${count(mismatches.length, "contrato tiene", "contratos tienen")} un tipo que no casa con su código (obras sin código de construcción, o al revés)</summary><p>Importa porque el límite de un contrato menor de obras es 40.000 € y el del resto 15.000 €. Puede ser solo un código mal elegido.</p>${fastTable(mismatches, "Tipo y código que no casan")}</details>` : ""}
      </section>

      <section class="panel" aria-labelledby="c-plazo">
        <h2 id="c-plazo">Plazo de ejecución</h2>
        <p>Cuánto dura cada contrato según su anuncio. Un contrato menor no puede durar más de un año ni prorrogarse (<a href="${LAW}" rel="noopener">art. 29.8</a>). Un mes cuenta como 30 días y un año como 365.</p>
        ${plazoChart}
        <p>${overYearList.length ? `<strong>${count(overYearList.length, "contrato dice", "contratos dicen")} durar más de un año:</strong>` : "Ningún anuncio con un plazo en días, semanas, meses o años pasa de un año."}</p>
        ${overYearList.length ? fastTable(overYearList.map((x) => x.c), "Contratos de más de un año") : ""}
        ${others.length ? `<details class="signals-chain"><summary>${count(others.length, "anuncio da", "anuncios dan")} el plazo de otra forma (fechas, un número sin unidad…), sin convertir</summary>
          <div class="table-scroll" tabindex="0" role="region" aria-label="Plazos sin convertir"><table class="budget-table data-table">
            <thead><tr><th scope="col">Fecha</th><th scope="col">Contrato</th><th scope="col">Plazo, tal como lo dice el anuncio</th></tr></thead>
            <tbody>${others.sort((a, b) => (b.c.fecha ?? "").localeCompare(a.c.fecha ?? "")).map((x) => `<tr><td>${esc(day(x.c.fecha) || yearOf(x.c))}</td><td>${contractLink(x.c)}</td><td>${esc(x.p.texto)} <span class="muted">· ${esc(OTROS_PLAZOS[x.p.tipo as keyof typeof OTROS_PLAZOS])}</span></td></tr>`).join("")}</tbody>
          </table></div>
        </details>` : ""}
      </section>

      <section class="panel" aria-labelledby="c-organo">
        <h2 id="c-organo">Quién adjudica</h2>
        <p>El órgano de contratación de cada anuncio: el alcalde o una de las delegaciones de los concejales.${hasDelegations ? " Junto a cada delegación, quién la tenía en la fecha de cada contrato, según los decretos de delegación publicados en el " + esc(I.boletin.nombre) + "." : ""}</p>
        ${organoChart}
        <div class="table-scroll" tabindex="0" role="region" aria-label="Contratos por órgano de contratación"><table class="budget-table data-table">
          <thead><tr><th scope="col">Órgano</th><th scope="col">Quién lo tenía</th><th scope="col">Contratos</th><th scope="col">Urgentes</th><th scope="col">Emergencia</th><th scope="col">Empresas con más contratos</th></tr></thead>
          <tbody>${organoRows}</tbody>
        </table></div>
        ${hasDelegations ? `<p class="note">Según el decreto de 2023, una delegación <strong>genérica</strong> incluye, entre otras atribuciones, «iniciación, tramitación, resolución y seguimiento de todos los contratos menores dentro del ámbito competencial de su Delegación»; una <strong>específica</strong> «se circunscribe a la gestión del servicio correspondiente consistente en el estudio, propuesta y ejecución material de la materia». Los decretos posteriores pueden cambiarlo: cada uno está enlazado.</p>` : ""}
      </section>
      ${areaHtml}

      <section class="panel" aria-labelledby="c-repetidos">
        <h2 id="c-repetidos">Contratos que se repiten cada año</h2>
        <p>La misma empresa con un objeto casi igual (al menos la mitad de las palabras en común) en tres años o más. Lo habitual en fiestas y servicios de temporada; una prestación que se necesita todos los años es la que la ley quiere que se licite como contrato mayor, en lugar de adjudicarla cada año como menor.</p>
        ${recurring.length ? `<div class="table-scroll" tabindex="0" role="region" aria-label="Contratos que se repiten"><table class="budget-table data-table">
          <thead><tr><th scope="col">Empresa</th><th scope="col">Último contrato</th><th scope="col">Años</th><th scope="col">Contratos</th></tr></thead>
          <tbody>${recurringRows}</tbody>
        </table></div>` : "<p>Ninguno.</p>"}
        <p class="note">Comparado por palabras del título; dos títulos parecidos pueden ser prestaciones distintas. Incluye los anuncios anteriores a 2024.</p>
      </section>

      <section class="panel" aria-labelledby="c-cuando">
        <h2 id="c-cuando">Cuándo</h2>
        <p>Mes a mes, en los años completos${fullYears.length ? ` (${esc(fullYears.join(", "))})` : ""}; la tabla de datos tiene todos los años. Un pico en diciembre puede indicar prisa por gastar lo presupuestado antes de que acabe el año.</p>
        ${monthChart}
        <h3>Varios contratos a la misma empresa el mismo día</h3>
        <p>Días en que una empresa recibió tres contratos menores o más. Varias compras distintas pueden coincidir; también es lo primero que se mira si un contrato se ha dividido para no pasar del límite.</p>
        ${clusters.length ? `<div class="table-scroll" tabindex="0" role="region" aria-label="Contratos el mismo día"><table class="budget-table data-table">
          <thead><tr><th scope="col">Fecha</th><th scope="col">Empresa</th><th scope="col">Contratos</th><th scope="col">Cuáles</th></tr></thead>
          <tbody>${clusterRows}</tbody>
        </table></div>` : "<p>Ninguno.</p>"}
      </section>
${juntaRows.length ? `
      <section class="panel" aria-labelledby="c-junta">
        <h2 id="c-junta">Empresas que también están en la Junta de Gobierno</h2>
        <p>Adjudicatarias de estos contratos menores que aparecen además en acuerdos de la Junta de Gobierno Local (contratos mayores, facturas, certificaciones, prórrogas). Los acuerdos de cada una están en su página.</p>
        <div class="table-scroll" tabindex="0" role="region" aria-label="Empresas en la Junta de Gobierno"><table class="budget-table data-table">
          <thead><tr><th scope="col">Empresa</th><th scope="col">Contratos menores (${esc(span)})</th><th scope="col">Acuerdos de la Junta</th></tr></thead>
          <tbody>${juntaRows.map((x) => `<tr><td><a href="/empresas/${esc(x.co.slug)}#co-junta">${esc(truncate(x.co.name, 60))}</a></td><td>${fmt(x.n)}</td><td>${fmt(x.j)}</td></tr>`).join("")}</tbody>
        </table></div>
        <p class="note">Por el nombre de la empresa, sin la forma jurídica: dos empresas con el mismo nombre saldrían juntas.</p>
      </section>` : ""}
      <p class="note">Calculado con los anuncios de adjudicación de contratos menores de la sede electrónica, tal como se publican (también en <a href="/api/contratos">/api/contratos</a>, con los campos <code>tramitacion</code>, <code>tipoContrato</code>, <code>duracion</code>, <code>organo</code> y <code>cpv</code>). Las personas físicas adjudicatarias no se nombran. Más sobre las empresas en <a href="/empresas">Empresas</a> y patrones para revisar en <a href="/empresas/senales">Señales</a>.</p>`;
  return layout({
    title: "Cómo contrata el Ayuntamiento",
    description: `Contratos menores del ${I.ayuntamiento} por tramitación (ordinaria, urgente, emergencia), tipo, plazo de ejecución y órgano de contratación, con el concejal responsable y enlace a cada anuncio.`,
    canonical: `${origin}/contratos`,
    origin,
    active: "contratos",
    body
  });
}
