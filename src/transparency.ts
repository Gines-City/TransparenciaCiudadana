// /transparencia: how much the council publishes each year, as a score out of 100 and a grid
// of what each score is made of. Every indicator is measured on data this site already
// reads (minor and major contracts, Pleno and Junta minutes, the budget and the accounts sent
// to the Ministry), so each cell can be checked on its own page. The score is the average of
// the indicators that apply to the year; the method is spelled out on the page.

import I from "@instancia/instancia";
import { type BudgetData } from "./budget";
import { vcolumns } from "./charts";
import { majorContracts } from "./companies";
import { madridToday } from "./deadlines";
import { type MinorContract } from "./fiestas";
import { governmentBands, governmentSource, hasGovernment } from "./government";
import { esc, fmt, layout, tile } from "./pages";

type Session = { fecha: string | null; escaneada?: boolean };

export type TransparencyInput = {
  budget: BudgetData;
  contracts: MinorContract[];
  plenos: Session[];
  junta: Session[];
};

// One cell: what was published (text), and how complete it is (0…1), or null when the
// indicator does not apply to the year (not due yet, not reviewed yet).
type Cell = { text: string; score: number | null; title: string };
type Indicator = { name: string; href: string; explain: string; cells: Record<string, Cell>; weight?: number };

// How much each indicator counts in the year's score (1 unless listed). What a contract costs is
// the one fact no other source gives, so it counts most; publishing the minor contracts at all
// comes next, since without them there is nothing to check. The reasons are on the page.
const WEIGHTS: Record<string, number> = {
  "Contratos menores publicados": 2,
  "… con su importe": 3
};
const weightOf = (i: Indicator) => i.weight ?? 1;

export type YearScore = { year: string; score: number | null; current: boolean };

const pctText = (rate: number) => `${Math.round(rate * 100)} %`;

function median(values: number[]): number {
  const v = values.filter((x) => x > 0).sort((a, b) => a - b);
  if (!v.length) return 0;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

const contractYear = (c: MinorContract) => (c.fecha ?? "").slice(0, 4) || c.año || null;

// Share of the current year already gone, so a year in progress is not marked down for
// documents it has not had time to publish.
function elapsed(year: string, today: string): number {
  if (!today.startsWith(year)) return 1;
  const start = Date.parse(`${year}-01-01T00:00:00Z`);
  const end = Date.parse(`${Number(year) + 1}-01-01T00:00:00Z`);
  return Math.max(0.05, Math.min(1, (Date.parse(`${today}T12:00:00Z`) - start) / (end - start)));
}

export function transparencyByYear(input: TransparencyInput) {
  const today = madridToday();
  const thisYear = today.slice(0, 4);
  const firstMinutes = [...input.plenos, ...input.junta].map((s) => (s.fecha ?? "").slice(0, 4)).filter(Boolean).sort()[0];
  const first = Number(firstMinutes ?? input.contracts.map(contractYear).filter(Boolean).sort()[0] ?? thisYear);
  const years: string[] = [];
  for (let y = first; y <= Number(thisYear); y++) years.push(String(y));
  const past = years.filter((y) => y !== thisYear);

  // A count is scored against the usual year (the median of the past years with any), and
  // the year in progress against the share of it already gone.
  const countIndicator = (name: string, href: string, explain: string, counts: Record<string, number>, unit: [string, string], applies: (y: string) => boolean = () => true): Indicator => {
    const usual = median(past.filter(applies).map((y) => counts[y] ?? 0));
    const cells: Record<string, Cell> = {};
    for (const y of years) {
      const n = counts[y] ?? 0;
      if (!applies(y)) {
        cells[y] = { text: "—", score: null, title: `${y}: sin revisar todavía` };
        continue;
      }
      const expected = usual * elapsed(y, today);
      const score = expected ? Math.min(1, n / expected) : n ? 1 : 0;
      cells[y] = { text: fmt(n), score, title: `${y}: ${fmt(n)} ${n === 1 ? unit[0] : unit[1]} (lo habitual: unos ${fmt(usual)} al año)` };
    }
    return { name, href, explain, cells };
  };
  // A share counts in proportion to how many documents were published at all that year (the
  // score of the matching count): 100 % of five contracts, in a usual year of 70, is little.
  const shareIndicator = (name: string, href: string, explain: string, totals: Record<string, number>, hits: Record<string, number>, what: string, weight?: Indicator): Indicator => {
    const cells: Record<string, Cell> = {};
    for (const y of years) {
      const n = totals[y] ?? 0;
      if (!n) {
        cells[y] = { text: "—", score: null, title: `${y}: no hay contratos publicados que medir` };
        continue;
      }
      const rate = (hits[y] ?? 0) / n;
      const w = weight?.cells[y]?.score ?? 1;
      cells[y] = { text: pctText(rate), score: rate * w, title: `${y}: ${fmt(hits[y] ?? 0)} de ${fmt(n)} ${what}${w < 1 ? `, pero se publicaron pocos contratos (cuenta un ${pctText(w)})` : ""}` };
    }
    return { name, href, explain, cells };
  };

  const indicators: Indicator[] = [];

  if (I.contratosMenores) {
    const n: Record<string, number> = {};
    const priced: Record<string, number> = {};
    const complete: Record<string, number> = {};
    for (const c of input.contracts) {
      const y = contractYear(c);
      if (!y) continue;
      n[y] = (n[y] ?? 0) + 1;
      if (c.importe !== null && c.importe !== undefined) priced[y] = (priced[y] ?? 0) + 1;
      // A natural person counts as named: the public copy shows a code instead (src/people.ts).
      if (c.fecha && (c.adjudicatario || c.personaFisica)) complete[y] = (complete[y] ?? 0) + 1;
    }
    const published = countIndicator("Contratos menores publicados", "/empresas", "Cuántos contratos menores publica la sede electrónica con fecha de ese año, frente a un año habitual.", n, ["contrato publicado", "contratos publicados"]);
    indicators.push(
      published,
      shareIndicator("… con su importe", "/empresas", "Qué parte de esos contratos dice cuánto cuesta (pesa menos si ese año se publicaron pocos).", n, priced, "contratos dicen su importe", published),
      shareIndicator("… con fecha y adjudicatario", "/empresas", "Qué parte dice cuándo se adjudicó y a quién (pesa menos si ese año se publicaron pocos).", n, complete, "contratos dicen fecha y adjudicatario", published)
    );
  }

  if (majorContracts.length) {
    const n: Record<string, number> = {};
    for (const m of majorContracts) n[m.fecha.slice(0, 4)] = (n[m.fecha.slice(0, 4)] ?? 0) + 1;
    const readUntil = majorContracts.map((m) => m.fecha.slice(0, 4)).sort().pop()!;
    indicators.push(
      countIndicator("Contratos mayores publicados", "/empresas#c-major", "Contratos licitados y firmados que la sede publica, leídos uno a uno (los años aún no revisados no cuentan).", n, ["contrato", "contratos"], (y) => y <= readUntil)
    );
  }

  if (I.actasPleno) {
    const n: Record<string, number> = {};
    for (const s of input.plenos) if (s.fecha) n[s.fecha.slice(0, 4)] = (n[s.fecha.slice(0, 4)] ?? 0) + 1;
    indicators.push(countIndicator("Actas del Pleno", "/pleno", "Actas de sesiones del Pleno publicadas en el portal de transparencia.", n, ["acta", "actas"]));
  }

  if (I.actasJunta) {
    const n: Record<string, number> = {};
    const text: Record<string, number> = {};
    for (const s of input.junta) {
      if (!s.fecha) continue;
      const y = s.fecha.slice(0, 4);
      n[y] = (n[y] ?? 0) + 1;
      if (!s.escaneada) text[y] = (text[y] ?? 0) + 1;
    }
    const counted = countIndicator("Actas de la Junta de Gobierno", "/junta-de-gobierno", "Actas de la Junta de Gobierno Local publicadas; las escaneadas (una imagen, sin texto) valen menos.", n, ["acta", "actas"]);
    for (const y of years) {
      const cell = counted.cells[y];
      const total = n[y] ?? 0;
      if (cell.score !== null && total) {
        const readable = (text[y] ?? 0) / total;
        cell.score *= readable;
        if (readable < 1) cell.title += `; ${fmt(total - (text[y] ?? 0))} escaneadas, sin texto`;
      }
    }
    indicators.push(counted);
  }

  // Budget and accounts, as the Ministry of Finance has them (CONPREL). The accounts of a
  // year are due the following autumn, so the last two years only count once they are in.
  const budgetCells: Record<string, Cell> = {};
  const accountCells: Record<string, Cell> = {};
  for (const y of years) {
    const yy = input.budget.años[y];
    budgetCells[y] = yy?.presupuesto
      ? { text: "Sí", score: 1, title: `${y}: el presupuesto aprobado está en el Ministerio de Hacienda` }
      : { text: "No", score: 0, title: `${y}: el Ministerio de Hacienda no tiene el presupuesto de este año` };
    const l = yy?.liquidacion;
    // Accounts the council handed over but the Ministry does not have: still not sent.
    if (l?.origen) accountCells[y] = { text: "No", score: 0, title: `${y}: el Ministerio de Hacienda no tiene las cuentas de este año; el Ayuntamiento las entregó al pedírselas` };
    else if (l) accountCells[y] = { text: l.estado === "avance" ? "Avance" : "Sí", score: 1, title: `${y}: cuentas (liquidación) enviadas al Ministerio${l.estado === "avance" ? ", todavía provisionales" : ""}` };
    else if (Number(y) >= Number(thisYear) - 1) accountCells[y] = { text: "—", score: null, title: `${y}: todavía en plazo` };
    else accountCells[y] = { text: "No", score: 0, title: `${y}: el Ministerio de Hacienda no tiene las cuentas de este año` };
  }
  indicators.push(
    { name: "Presupuesto aprobado", href: "/presupuesto", explain: "Si el presupuesto del año llegó al Ministerio de Hacienda.", cells: budgetCells },
    { name: "Cuentas del año (liquidación)", href: "/presupuesto", explain: "Si las cuentas de lo gastado de verdad llegaron al Ministerio; las de los dos últimos años solo cuentan cuando llegan.", cells: accountCells }
  );

  for (const i of indicators) i.weight = WEIGHTS[i.name] ?? 1;
  // Weighted average of the indicators that can be measured that year.
  const scores: YearScore[] = years.map((year) => {
    const measured = indicators.filter((i) => i.cells[year].score !== null);
    const weights = measured.reduce((n, i) => n + weightOf(i), 0);
    const total = measured.reduce((n, i) => n + weightOf(i) * i.cells[year].score!, 0);
    return { year, score: weights ? Math.round((100 * total) / weights) : null, current: year === thisYear };
  });
  return { years, indicators, scores, thisYear };
}

const band = (score: number | null) => (score === null ? "tg-na" : score >= 0.9 ? "tg-4" : score >= 0.7 ? "tg-3" : score >= 0.4 ? "tg-2" : score > 0 ? "tg-1" : "tg-0");

// The year chart, for this page and for the summary on /presupuesto.
export function transparencyChart(scores: YearScore[], title = "Grado de transparencia por año (sobre 100)"): string {
  const shown = scores.filter((s) => s.score !== null);
  if (!shown.length) return "";
  const labels = shown.map((s) => (s.current ? `${s.year} (en curso)` : s.year));
  const table = `<details class="chart-table"><summary>Ver datos</summary><div class="table-scroll" tabindex="0" role="region" aria-label="${esc(title)}: datos"><table><caption class="sr-only">${esc(title)}</caption><thead><tr><th scope="col">Año</th><th scope="col">Nota (sobre 100)</th></tr></thead><tbody>${shown
    .map((s, i) => `<tr><td>${esc(labels[i])}</td><td>${s.score}</td></tr>`)
    .join("")}</tbody></table></div>${hasGovernment ? `<p class="note">${governmentSource()}</p>` : ""}</details>`;
  return vcolumns(title, shown.map((s, i) => ({ label: labels[i], values: [s.score!] })), {
    names: ["Nota"],
    format: (v) => `${fmt(v)} sobre 100`,
    valueFormat: (v) => fmt(v),
    axisFormat: (v) => fmt(v),
    niceMax: () => 100,
    labelIndexes: shown.map((_, i) => i),
    table,
    bands: governmentBands(labels)
  });
}

export function renderTransparencyPage(origin: string, input: TransparencyInput): string {
  const { years, indicators, scores, thisYear } = transparencyByYear(input);
  const rated = scores.filter((s) => s.score !== null && !s.current);
  const last = rated[rated.length - 1];
  const best = rated.reduce<YearScore | null>((b, s) => (!b || s.score! > b.score! ? s : b), null);
  const worst = rated.reduce<YearScore | null>((w, s) => (!w || s.score! < w.score! ? s : w), null);
  const now = scores.find((s) => s.current);

  const grid = `<div class="table-scroll" tabindex="0" role="region" aria-label="Qué se publicó cada año"><table class="budget-table transp-grid">
          <thead><tr><th scope="col">Qué se publica</th>${years.map((y) => `<th scope="col">${y === thisYear ? `${y}<span class="muted">*</span>` : y}</th>`).join("")}</tr></thead>
          <tbody>${indicators
            .map(
              (ind) =>
                `<tr><th scope="row"><a href="${ind.href}">${esc(ind.name)}</a>${weightOf(ind) > 1 ? ` <span class="weight" title="Cuenta ${weightOf(ind)} veces en la nota">×${weightOf(ind)}</span>` : ""}</th>${years
                  .map((y) => {
                    const c = ind.cells[y];
                    return `<td class="${band(c.score)}" title="${esc(c.title)}">${esc(c.text)}</td>`;
                  })
                  .join("")}</tr>`
            )
            .join("")}</tbody>
          <tfoot><tr><th scope="row">Nota del año</th>${scores.map((s) => `<td class="${band(s.score === null ? null : s.score / 100)}">${s.score ?? "—"}</td>`).join("")}</tr></tfoot>
        </table></div>`;

  const body = `
      <section class="intro">
        <p class="eyebrow">${esc(I.ayuntamiento)} · lo que publica cada año</p>
        <h1>Transparencia año a año</h1>
        <p class="lede">Una nota de 0 a 100 para cada año según cuánto publica el Ayuntamiento y lo completo que está: contratos con su importe, actas, presupuesto y cuentas. Sirve para ver si la transparencia mejora o empeora con el tiempo.</p>
        <div class="tiles">
          ${last ? tile(`${last.score}`, `sobre 100 en ${last.year}`, undefined, "el último año completo") : ""}
          ${now && now.score !== null ? tile(`${now.score}`, `sobre 100 en ${now.year}`, undefined, "año en curso, hasta hoy") : ""}
          ${best ? tile(`${best.score}`, `el mejor año: ${best.year}`) : ""}
          ${worst && worst !== best ? tile(`${worst.score}`, `el peor año: ${worst.year}`) : ""}
        </div>
      </section>

      <section class="panel" aria-labelledby="t-trend">
        <h2 id="t-trend">La nota de cada año</h2>
        ${transparencyChart(scores)}
        <p class="note">La nota es la media ponderada de los indicadores de la tabla de abajo que se pueden medir ese año: el importe de los contratos cuenta tres veces y el número de contratos publicados, dos (<a href="#t-weights">por qué</a>). * El año en curso se mide frente a la parte del año ya pasada.</p>
      </section>

      <section class="panel" aria-labelledby="t-grid">
        <h2 id="t-grid">Qué se publicó cada año</h2>
        <p>Cada casilla dice lo que se publicó; el color, lo completo que está (verde: completo; rojo: nada). Pasa el ratón por una casilla para ver el detalle, o abre la sección enlazada para comprobarlo documento a documento.</p>
        <ul class="legend transp-legend" aria-hidden="true"><li><span class="key tg-4"></span>Completo</li><li><span class="key tg-3"></span>Casi</li><li><span class="key tg-2"></span>A medias</li><li><span class="key tg-1"></span>Poco</li><li><span class="key tg-0"></span>Nada</li><li><span class="key tg-na"></span>No aplica</li></ul>
        ${grid}
      </section>

      <section class="panel" aria-labelledby="t-weights">
        <h2 id="t-weights">Por qué no todo pesa lo mismo</h2>
        <p>Si todos los indicadores contaran igual, un año en que ningún contrato dice cuánto cuesta podría sacar casi la misma nota que uno en que todos lo dicen, porque las actas, el presupuesto y las cuentas siguen llegando. Pero saber en qué se gasta el dinero y a quién se paga es lo que más se busca, y es lo único que no se puede sacar de ninguna otra fuente: las cuentas dan el total de cada partida, no cada contrato. Por eso:</p>
        <ul class="method">
          ${[...indicators]
            .sort((a, b) => weightOf(b) - weightOf(a))
            .map((i) => `<li><strong>${esc(i.name.replace(/^… /, "Contratos menores "))}</strong>: cuenta ${weightOf(i) === 1 ? "una vez" : `${weightOf(i)} veces`}.${
              i.name === "… con su importe" ? " Es el dato que permite seguir el dinero contrato a contrato." : i.name === "Contratos menores publicados" ? " Sin contratos publicados no hay nada que comprobar." : ""
            }</li>`)
            .join("")}
        </ul>
        <p>En total, los contratos menores son ${pctText(indicators.filter((i) => i.href === "/empresas").reduce((n, i) => n + weightOf(i), 0) / indicators.reduce((n, i) => n + weightOf(i), 0))} de la nota. Es una elección, no una regla oficial: la tabla de arriba da cada indicador por separado para quien quiera pesarlos de otra forma.</p>
      </section>

      <section class="panel" aria-labelledby="t-method">
        <h2 id="t-method">Cómo se calcula</h2>
        <ul class="method">
          ${indicators.map((i) => `<li><strong>${esc(i.name)}</strong>: ${esc(i.explain)}</li>`).join("")}
          <li>Los recuentos (contratos, actas) se comparan con un año habitual, la mediana de los años anteriores: llegar a lo habitual es un 100 % y la mitad, un 50 %. No mide si hubo más o menos actividad, sino cuánto de ella se ve.</li>
          <li>Solo cuenta lo que este sitio lee de las fuentes oficiales; lo que el Ayuntamiento publique en otro lugar no está. Si ves un error, los datos de cada indicador están en su sección y en <a href="/datos">datos abiertos</a>.</li>
        </ul>
      </section>`;

  return layout({
    title: "Transparencia año a año",
    description: `Cuánto publica el ${I.ayuntamiento} cada año: una nota de 0 a 100 según los contratos con su importe, las actas, el presupuesto y las cuentas${last ? `; ${last.score} en ${last.year}` : ""}.`,
    canonical: `${origin}/transparencia`,
    origin,
    active: "transparencia",
    body
  });
}

// A short block for other pages (/presupuesto, /empresas): the chart and a link.
export function transparencySummary(input: TransparencyInput): string {
  const { scores } = transparencyByYear(input);
  const chart = transparencyChart(scores);
  if (!chart) return "";
  return `<section class="panel" aria-labelledby="t-summary">
        <h2 id="t-summary">¿Cuánto publica el Ayuntamiento cada año?</h2>
        <p>Una nota de 0 a 100 según los contratos con su importe, las actas, el presupuesto y las cuentas que se publican cada año; el importe de los contratos es lo que más cuenta. <a href="/transparencia">Ver de qué se compone cada nota</a>.</p>
        ${chart}
      </section>`;
}
