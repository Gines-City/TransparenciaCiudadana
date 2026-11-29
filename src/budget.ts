// /presupuesto: what the council planned to spend, what it actually spent and where the
// money came from, from the Ministry of Finance's CONPREL data (data/presupuesto.json,
// built by tools/conprel). Compared per resident with similar municipalities.

import { esc, fmt, layout, niceMax, roundedRight, roundedTop, tile, truncate } from "./pages";

type Amounts = Record<string, number>;

type Fiestas = { total: number; capitulos: Amounts; comparacionPorHabitante: number };

type Section = {
  estado: "definitivo" | "avance";
  fiestas?: Fiestas;
  total: number;
  areas: Amounts;
  politicas: Amounts;
  grupos: Amounts;
  comparacion: {
    municipios: number;
    poblacion: number;
    politicasPorHabitante: Amounts;
    gastosPorHabitante?: Amounts;
    ingresosPorHabitante?: Amounts;
  };
};

type Liquidacion = Section & {
  gastos: Record<string, { definitivo: number; obligaciones: number; pagos: number }>;
  ingresos: Record<string, { definitivo: number; derechos: number; recaudado: number }>;
  inversionPorPolitica: Amounts;
  remanente: { cuenta: string; nombre: string; importe: number }[];
};

type Presupuesto = Section & { gastos: Amounts; ingresos: Amounts };

type Year = { poblacion: number; liquidacion?: Liquidacion; presupuesto?: Presupuesto };

export type BudgetData = {
  fuente: string;
  generado: string;
  entidad: { nombre: string; codigo: string };
  años: Record<string, Year>;
  programas: Record<string, string>;
  capitulosGasto: Record<string, string>;
  capitulosIngreso: Record<string, string>;
  comparacion: { definicion: string; municipios: string[] };
  faltan?: { liquidaciones: number[]; presupuestos: number[] };
};

const SOURCE_URL = "https://serviciostelematicosext.hacienda.gob.es/SGFAL/CONPREL/";

export function budgetYears(data: BudgetData): string[] {
  return Object.keys(data.años)
    .filter((year) => data.años[year].liquidacion)
    .sort();
}

export function renderBudgetPage(origin: string, data: BudgetData, requested?: string): string | null {
  const years = budgetYears(data);
  const year = requested ?? years[years.length - 1];
  const y = data.años[year];
  if (!y?.liquidacion) return null;
  const liq = y.liquidacion;
  const pres = y.presupuesto;
  const pop = y.poblacion;
  const town = data.entidad.nombre;

  const spentChapters = Object.values(liq.gastos);
  const finalBudget = sum(spentChapters.map((c) => c.definitivo));
  const spent = sum(spentChapters.map((c) => c.obligaciones));
  const paid = sum(spentChapters.map((c) => c.pagos));
  const income = sum(Object.values(liq.ingresos).map((c) => c.derechos));
  const inv = liq.gastos["6"];
  const initialTotal = pres ? sum(Object.values(pres.gastos)) : null;

  const missing = data.faltan ?? { liquidaciones: [], presupuestos: [] };
  const navYears = [...new Set([...years, ...missing.liquidaciones.map(String)])].sort();
  const yearNav = `<nav class="year-nav" aria-label="Año">${navYears
    .map((y2) =>
      years.includes(y2)
        ? `<a href="/presupuesto/${y2}"${y2 === year ? ' aria-current="page"' : ""}>${y2}</a>`
        : `<span class="year-missing" title="Sin datos en el Ministerio">${y2}</span>`
    )
    .join("")}</nav>`;
  const missingNote =
    missing.liquidaciones.length || missing.presupuestos.length
      ? `<p class="note"><strong>Años sin datos:</strong> el Ayuntamiento de ${esc(town)} no figura ${[
          missing.liquidaciones.length ? `en la liquidación de ${missing.liquidaciones.join(", ")}` : "",
          missing.presupuestos.length ? `en el presupuesto de ${missing.presupuestos.join(", ")}` : ""
        ]
          .filter(Boolean)
          .join(" ni ")} publicados por el Ministerio de Hacienda. Los municipios deben remitir esta información cada año; cuando no aparecen, es que no la enviaron o no se incluyó en la publicación.</p>`
      : "";
  const provisional =
    liq.estado === "avance"
      ? `<p class="note"><strong>Datos provisionales:</strong> el Ministerio publicó la liquidación de ${year} como avance; puede cambiar en la publicación definitiva.</p>`
      : "";

  // Where the money goes: spending policies (2-digit programme codes), per resident.
  const peerPol = liq.comparacion.politicasPorHabitante;
  const policies = Object.entries(liq.politicas)
    .filter(([, amount]) => amount > 0)
    .sort((a, b) => b[1] - a[1]);
  const top = policies.slice(0, 14);
  const rest = policies.slice(14);
  const policyRows = top.map(([code, amount]) => ({
    label: data.programas[code] ?? code,
    value: amount / pop,
    peer: peerPol[code] ?? 0,
    detail: `${eur(amount)} en total`
  }));
  if (rest.length) {
    const restAmount = sum(rest.map(([, a]) => a));
    policyRows.push({
      label: "Otras",
      value: restAmount / pop,
      peer: sum(rest.map(([code]) => peerPol[code] ?? 0)),
      detail: `${eur(restAmount)} en ${rest.length} políticas más`
    });
  }

  // Where it comes from: income chapters, per resident.
  const peerIncome = liq.comparacion.ingresosPorHabitante ?? {};
  const incomeRows = Object.entries(liq.ingresos)
    .filter(([, c]) => c.derechos > 0)
    .sort((a, b) => b[1].derechos - a[1].derechos)
    .map(([code, c]) => ({
      label: data.capitulosIngreso[code] ?? code,
      value: c.derechos / pop,
      peer: peerIncome[code] ?? 0,
      detail: `${eur(c.derechos)} en total`
    }));

  // Planned versus done, by spending chapter.
  const chapterRows = Object.entries(liq.gastos)
    .filter(([, c]) => c.definitivo > 0 || c.obligaciones > 0)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([code, c]) => {
      const initial = pres?.gastos[code];
      const rate = c.definitivo ? c.obligaciones / c.definitivo : 0;
      return `<tr>
        <th scope="row">${esc(data.capitulosGasto[code] ?? code)}</th>
        <td>${initial !== undefined ? eur(initial) : "—"}</td>
        <td>${eur(c.definitivo)}</td>
        <td>${eur(c.obligaciones)}</td>
        <td>${eur(c.pagos)}</td>
        <td class="rate">${meter(rate)}<span>${pct(rate)}</span></td>
      </tr>`;
    })
    .join("");

  // Over the years: total spent, and investment planned (final budget) vs executed.
  // Missing years stay in the series as empty slots, so a gap isn't hidden.
  const series = navYears.map((y2) => {
    const l = data.años[y2]?.liquidacion;
    if (!l) return { label: `${y2} (sin datos)`, total: 0, plannedInv: 0, doneInv: 0, estado: "falta" };
    const g = l.gastos["6"] ?? { definitivo: 0, obligaciones: 0, pagos: 0 };
    return { label: y2, total: l.total, plannedInv: g.definitivo, doneInv: g.obligaciones, estado: l.estado };
  });

  // Investment by policy this year, to say where the executed investment went.
  const invByPolicy = Object.entries(liq.inversionPorPolitica ?? {})
    .filter(([, a]) => a > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([code, amount]) => `<li><span>${esc(data.programas[code] ?? code)}</span> <strong>${eur(amount)}</strong></li>`)
    .join("");

  // Current-year budget, if published after the latest accounts.
  const nextYear = String(Number(years[years.length - 1]) + 1);
  const upcoming = year === years[years.length - 1] ? data.años[nextYear]?.presupuesto : undefined;
  const upcomingRows = upcoming
    ? Object.entries(upcoming.politicas)
        .filter(([, a]) => a > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([code, amount]) => {
          const before = liq.politicas[code] ?? 0;
          return { label: data.programas[code] ?? code, value: amount / (data.años[nextYear].poblacion || pop), peer: before / pop, detail: `${eur(amount)} presupuestados` };
        })
    : [];

  // Code 0: remanente de tesorería para gastos generales; 011: fondos líquidos.
  const remanente = liq.remanente.find((r) => r.cuenta === "0");
  const liquid = liq.remanente.find((r) => r.cuenta === "011");

  const body = `
      <section class="intro">
        <p class="eyebrow">Ayuntamiento de ${esc(town)} · cuentas de ${year}</p>
        <h1>Presupuesto y gasto</h1>
        <p class="lede">Lo que el Ayuntamiento presupuestó, lo que de verdad gastó y de dónde salió el dinero, según las cuentas que envía cada año al Ministerio de Hacienda. Para dar contexto, cada cifra por habitante se compara con la media de ${esc(String(liq.comparacion.municipios))} municipios parecidos de la provincia.</p>
        ${yearNav}
        ${provisional}
        ${missingNote}
        <div class="tiles">
          ${tile(eur(spent), `gastado en ${year}`, undefined, `${eur(spent / pop)} por habitante (${fmt(pop)} habitantes)`)}
          ${tile(eur(income), "ingresado (derechos reconocidos)", undefined, `${eur(income / pop)} por habitante`)}
          ${tile(pct(finalBudget ? spent / finalBudget : 0), "del presupuesto final se gastó", undefined, `${eur(finalBudget)} presupuestados tras las modificaciones${initialTotal !== null ? `; el presupuesto inicial era de ${eur(initialTotal)}` : ""}`)}
          ${inv ? tile(pct(inv.definitivo ? inv.obligaciones / inv.definitivo : 0), "de las inversiones previstas se ejecutó", undefined, `${eur(inv.obligaciones)} de ${eur(inv.definitivo)} presupuestados`) : ""}
        </div>
      </section>

      <section class="panel" aria-labelledby="b-where">
        <h2 id="b-where">En qué se gasta</h2>
        <p>Gasto realizado en ${year} por política, en euros por habitante. La marca negra es la media de los municipios de comparación.</p>
        ${compareBars(`Gasto por habitante en ${year}, por política`, policyRows, "Gines", "Media de municipios similares")}
      </section>

      ${fiestasPanel(data, year, navYears)}

      <section class="panel" aria-labelledby="b-plan">
        <h2 id="b-plan">Lo previsto y lo hecho</h2>
        <p>Por tipo de gasto: presupuesto inicial aprobado, presupuesto final tras las modificaciones del año, lo que se llegó a gastar (obligaciones reconocidas) y lo que se pagó dentro del año.</p>
        <div class="table-scroll"><table class="budget-table">
          <thead><tr><th scope="col">Tipo de gasto</th><th scope="col">Inicial</th><th scope="col">Final</th><th scope="col">Gastado</th><th scope="col">Pagado</th><th scope="col">Ejecutado</th></tr></thead>
          <tbody>${chapterRows}</tbody>
          <tfoot><tr><th scope="row">Total</th><td>${initialTotal !== null ? eur(initialTotal) : "—"}</td><td>${eur(finalBudget)}</td><td>${eur(spent)}</td><td>${eur(paid)}</td><td class="rate">${meter(finalBudget ? spent / finalBudget : 0)}<span>${pct(finalBudget ? spent / finalBudget : 0)}</span></td></tr></tfoot>
        </table></div>
        ${invByPolicy ? `<h3>Dónde fueron las inversiones de ${year}</h3><ul class="amount-list">${invByPolicy}</ul>` : ""}
      </section>

      <section class="panel" aria-labelledby="b-trend">
        <h2 id="b-trend">Año a año</h2>
        ${columnSeries("Gasto realizado cada año", series.map((s) => ({ label: s.label + (s.estado === "avance" ? "*" : ""), value: s.total })))}
        ${pairedColumns(
          "Inversiones: presupuestado frente a ejecutado",
          series.map((s) => ({ label: s.label + (s.estado === "avance" ? "*" : ""), planned: s.plannedInv, actual: s.doneInv }))
        )}
        ${series.some((s) => s.estado === "avance") ? `<p class="note">* Datos provisionales (avance del Ministerio).</p>` : ""}
      </section>

      <section class="panel" aria-labelledby="b-income">
        <h2 id="b-income">De dónde sale el dinero</h2>
        <p>Ingresos reconocidos en ${year} por tipo, en euros por habitante, con la media de los municipios de comparación.</p>
        ${compareBars(`Ingresos por habitante en ${year}`, incomeRows, "Gines", "Media de municipios similares")}
        ${remanente ? `<p>Al cerrar ${year}, el <strong>remanente de tesorería para gastos generales</strong> (el ahorro acumulado que el Ayuntamiento puede usar en gastos sin destino fijo) era de <strong>${eur(remanente.importe)}</strong>${liquid ? `, con ${eur(liquid.importe)} en fondos líquidos` : ""}.</p>` : ""}
      </section>

      ${
        upcoming
          ? `<section class="panel" aria-labelledby="b-next">
        <h2 id="b-next">Presupuesto de ${nextYear}</h2>
        <p>Lo que el Ayuntamiento prevé gastar en ${nextYear} (presupuesto inicial${upcoming.estado === "avance" ? ", datos provisionales" : ""}), por habitante. La marca negra es lo que se gastó de verdad en ${year}.</p>
        ${compareBars(`Presupuesto ${nextYear} por habitante`, upcomingRows, `Presupuesto ${nextYear}`, `Gastado en ${year}`, `Gastado ${year}`)}
      </section>`
          : ""
      }

      <section class="panel" aria-labelledby="b-method">
        <h2 id="b-method">De dónde salen estos datos</h2>
        <ul class="method">
          <li>Fuente: <a href="${SOURCE_URL}" rel="noopener noreferrer">${esc(data.fuente)}</a>. Son las cuentas que el propio Ayuntamiento remite al Ministerio, consolidadas con sus organismos autónomos.</li>
          <li><strong>Gastado</strong> son las obligaciones reconocidas: gasto comprometido y aprobado en el año, se haya pagado o no. <strong>Pagado</strong> es lo que salió de caja dentro del año.</li>
          <li><strong>Presupuesto final</strong> es el inicial más las modificaciones aprobadas durante el año (créditos definitivos).</li>
          <li>Municipios de comparación: ${esc(data.comparacion.definicion.toLowerCase())}: ${esc(data.comparacion.municipios.join(", "))}.</li>
          <li>Datos actualizados el ${esc(data.generado)}. La liquidación de cada año se publica en otoño del año siguiente.</li>
        </ul>
      </section>`;

  return layout({
    title: `Presupuesto y gasto ${year}`,
    description: `En qué gastó el Ayuntamiento de ${town} en ${year}: ${eur(spent)} (${eur(spent / pop)} por habitante), comparado con municipios similares.`,
    canonical: `${origin}/presupuesto/${year}`,
    origin,
    active: "presupuesto",
    body
  });
}

// Festivities (programme 338 "Fiestas populares y festejos"): Carnaval, Feria, La Pará,
// Navidad… The national data has no per-event split.
function fiestasPanel(data: BudgetData, year: string, navYears: string[]): string {
  const y = data.años[year];
  const f = y.liquidacion?.fiestas;
  if (!f) return "";
  const pop = y.poblacion;
  const initial = y.presupuesto?.fiestas?.total;
  const culture = y.liquidacion?.politicas["33"] ?? 0;
  const over = initial ? f.total / initial - 1 : null;
  const goods = f.capitulos["2"] ?? 0;
  const grants = f.capitulos["4"] ?? 0;
  const nextYear = String(Number(navYears[navYears.length - 1]) + 1);
  const years = [...navYears, ...(data.años[nextYear]?.presupuesto ? [nextYear] : [])];
  const series = years.map((y2) => {
    const yy = data.años[y2];
    const spent = yy?.liquidacion?.fiestas?.total ?? 0;
    const planned = yy?.presupuesto?.fiestas?.total ?? 0;
    const future = Number(y2) > Number(navYears[navYears.length - 1]);
    const label = yy?.liquidacion
      ? y2 + (yy.liquidacion.estado === "avance" ? "*" : "")
      : future
        ? `${y2} (previsto)`
        : `${y2} (sin cuentas)`;
    return { label, planned, actual: spent };
  });

  return `<section class="panel" aria-labelledby="b-fiestas">
        <h2 id="b-fiestas">Fiestas</h2>
        <p>Carnaval, Feria, La Pará, Navidad y el resto de festejos se contabilizan en el programa <em>338 Fiestas populares y festejos</em>, igual en todos los municipios.</p>
        <div class="tiles">
          ${tile(eur(f.total), `gastado en fiestas en ${year}`, undefined, `${eur(f.total / pop)} por habitante; media de municipios similares: ${eur(f.comparacionPorHabitante)}`)}
          ${over !== null ? tile(`${over >= 0 ? "+" : ""}${pct(over)}`, over >= 0 ? "por encima del presupuesto inicial" : "por debajo del presupuesto inicial", undefined, `Presupuestado: ${eur(initial!)}`) : ""}
          ${culture ? tile(pct(f.total / culture), "de todo el gasto en cultura", undefined, `Cultura: ${eur(culture)}`) : ""}
          ${tile(pct(f.total ? goods / f.total : 0), "en contrataciones y servicios", undefined, `${eur(goods)} en bienes y servicios; ${eur(grants)} en subvenciones a entidades`)}
        </div>
        ${pairedColumnsNamed("Fiestas: presupuesto inicial frente a gasto real", series, ["Presupuesto inicial", "Gastado"])}
        <p class="note">No incluye el personal municipal, la Policía Local ni la limpieza durante los festejos, que se contabilizan en sus propios programas, así que el coste real es mayor. El Ministerio no desglosa por fiesta: el detalle por evento solo puede venir de los contratos de cada una.</p>
      </section>`;
}

// ---------------------------------------------------------------------------
// Charts

type CompareRow = { label: string; value: number; peer: number; detail?: string };

// Horizontal bars (this town, accent) with a dark tick for the comparison value.
function compareBars(title: string, rows: CompareRow[], seriesName: string, peerName: string, peerShort = "Media"): string {
  if (!rows.length) return "";
  const width = 760;
  const row = 32;
  const labelW = 300;
  const valueW = 170;
  const plotW = width - labelW - valueW - 10;
  const height = rows.length * row + 4;
  const max = Math.max(...rows.map((r) => Math.max(r.value, r.peer))) || 1;
  const scale = (v: number) => (v / max) * plotW;
  const body = rows
    .map((r, i) => {
      const y = i * row + 4;
      const w = Math.max(2, scale(r.value));
      const px = labelW + scale(r.peer);
      return `<g class="mark"><title>${esc(r.label)}: ${eur(r.value)} por habitante${r.detail ? ` (${esc(r.detail)})` : ""}. ${esc(peerName)}: ${eur(r.peer)}</title>
        <rect class="hit" x="0" y="${y}" width="${width}" height="${row}" />
        <text class="label" x="${labelW - 10}" y="${y + row / 2 + 4}" text-anchor="end">${esc(truncate(r.label, 42))}</text>
        <path class="bar" d="${roundedRight(labelW, y + 7, w, row - 14)}" />
        ${r.peer > 0 ? `<line class="peer" x1="${px}" x2="${px}" y1="${y + 3}" y2="${y + row - 3}" />` : ""}
        <text class="value" x="${width - 84}" y="${y + row / 2 + 4}" text-anchor="end">${eur(r.value)}</text>
        <text class="axis" x="${width - 4}" y="${y + row / 2 + 4}" text-anchor="end">${r.peer > 0 ? eur(r.peer) : "—"}</text></g>`;
    })
    .join("");
  const table = `<details class="chart-table"><summary>Ver datos</summary><table><caption class="sr-only">${esc(title)}</caption><thead><tr><th scope="col">Concepto</th><th scope="col">${esc(seriesName)} (€/hab.)</th><th scope="col">${esc(peerName)} (€/hab.)</th></tr></thead><tbody>${rows
    .map((r) => `<tr><td>${esc(r.label)}</td><td>${eur(r.value)}</td><td>${r.peer ? eur(r.peer) : "—"}</td></tr>`)
    .join("")}</tbody></table></details>`;
  return `<figure class="chart">
    <figcaption>${esc(title)}</figcaption>
    <ul class="legend" aria-hidden="true"><li><span class="key key-bar"></span>${esc(seriesName)}</li><li><span class="key key-peer"></span>${esc(peerName)}</li></ul>
    <svg viewBox="0 0 ${width} ${height + 18}" role="img" aria-label="${esc(title)}"><text class="axis" x="${width - 84}" y="12" text-anchor="end">${esc(truncate(seriesName, 18))}</text><text class="axis" x="${width - 4}" y="12" text-anchor="end">${esc(peerShort)}</text><g transform="translate(0 18)"><line class="baseline" x1="${labelW}" x2="${labelW}" y1="0" y2="${height}" />${body}</g></svg>
    ${table}
  </figure>`;
}

function columnSeries(title: string, data: { label: string; value: number }[]): string {
  return columns(title, data.map((d) => ({ label: d.label, values: [d.value] })), ["Gasto realizado"]);
}

function pairedColumns(title: string, data: { label: string; planned: number; actual: number }[]): string {
  return pairedColumnsNamed(title, data, ["Presupuestado (final)", "Ejecutado"]);
}

function pairedColumnsNamed(title: string, data: { label: string; planned: number; actual: number }[], names: [string, string]): string {
  return columns(title, data.map((d) => ({ label: d.label, values: [d.planned, d.actual] })), names);
}

// Vertical columns; with two series the first is drawn as an outline (planned) and the
// second filled (actual), so the pair is told apart by shape as well as by label.
function columns(title: string, data: { label: string; values: number[] }[], names: string[]): string {
  if (!data.length) return "";
  const width = 720;
  const height = 240;
  const pad = { top: 24, right: 8, bottom: 28, left: 64 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const max = niceMax(Math.max(...data.flatMap((d) => d.values)));
  const slot = plotW / data.length;
  const n = names.length;
  const barW = Math.min(30, (slot * 0.7) / n);
  const grid = [0, max / 2, max]
    .map((t) => {
      const y = pad.top + plotH - (t / max) * plotH;
      return `<line class="grid" x1="${pad.left}" x2="${width - pad.right}" y1="${y}" y2="${y}" /><text class="axis" x="${pad.left - 8}" y="${y + 4}" text-anchor="end">${eurShort(t)}</text>`;
    })
    .join("");
  const marks = data
    .map((d, i) => {
      const groupW = barW * n + 2 * (n - 1);
      const x0 = pad.left + i * slot + (slot - groupW) / 2;
      const bars = d.values
        .map((v, j) => {
          const h = (v / max) * plotH;
          const x = x0 + j * (barW + 2);
          const y = pad.top + plotH - h;
          const cls = n > 1 && j === 0 ? "bar-outline" : "bar";
          return h > 0 ? `<path class="${cls}" d="${roundedTop(x, y, barW, h)}" />` : "";
        })
        .join("");
      const tip = d.values.map((v, j) => `${names[j]}: ${eur(v)}`).join(" · ");
      const last = i === data.length - 1;
      const shown = [...d.values].reverse().find((v) => v > 0) ?? 0;
      const labelValue = last && shown > 0 ? `<text class="value" x="${x0 + groupW / 2}" y="${pad.top + plotH - (Math.max(...d.values) / max) * plotH - 6}" text-anchor="middle">${eurShort(shown)}</text>` : "";
      return `<g class="mark"><title>${esc(d.label)}: ${esc(tip)}</title><rect class="hit" x="${pad.left + i * slot}" y="${pad.top}" width="${slot}" height="${plotH}" />${bars}${labelValue}<text class="axis" x="${x0 + groupW / 2}" y="${height - 8}" text-anchor="middle">${esc(d.label)}</text></g>`;
    })
    .join("");
  const legend =
    n > 1
      ? `<ul class="legend" aria-hidden="true"><li><span class="key key-outline"></span>${esc(names[0])}</li><li><span class="key key-bar"></span>${esc(names[1])}</li></ul>`
      : "";
  const table = `<details class="chart-table"><summary>Ver datos</summary><table><caption class="sr-only">${esc(title)}</caption><thead><tr><th scope="col">Año</th>${names
    .map((name) => `<th scope="col">${esc(name)}</th>`)
    .join("")}</tr></thead><tbody>${data
    .map((d) => `<tr><td>${esc(d.label)}</td>${d.values.map((v) => `<td>${eur(v)}</td>`).join("")}</tr>`)
    .join("")}</tbody></table></details>`;
  return `<figure class="chart"><figcaption>${esc(title)}</figcaption>${legend}<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}">${grid}<line class="baseline" x1="${pad.left}" x2="${width - pad.right}" y1="${pad.top + plotH}" y2="${pad.top + plotH}" />${marks}</svg>${table}</figure>`;
}

function meter(rate: number): string {
  const w = Math.max(0, Math.min(1, rate)) * 60;
  return `<svg class="meter" viewBox="0 0 60 8" aria-hidden="true"><rect class="meter-track" x="0" y="0" width="60" height="8" rx="4" /><rect class="meter-fill" x="0" y="0" width="${w}" height="8" rx="4" /></svg>`;
}

// ---------------------------------------------------------------------------
// Number formats

const eurFormat = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const eurMillions = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1, minimumFractionDigits: 1 });

function eur(value: number): string {
  if (Math.abs(value) >= 1_000_000) return `${eurMillions.format(value / 1_000_000)} M€`;
  return eurFormat.format(value);
}

function eurShort(value: number): string {
  if (Math.abs(value) >= 1_000_000) return `${eurMillions.format(value / 1_000_000)} M€`;
  if (Math.abs(value) >= 1_000) return `${fmt(value / 1_000)} mil €`;
  return `${fmt(value)} €`;
}

function pct(rate: number): string {
  return `${fmt(rate * 100)} %`;
}

function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}
