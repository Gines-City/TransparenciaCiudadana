// /fiestas: how much the town spends on festivities. Totals come from the budget data
// (programme 338 "Fiestas populares y festejos", data/presupuesto.json); the breakdown
// by event comes from the minor contracts the council publishes on its e-office
// (data/contratos-menores.json, built by tools/contratos).

import { type BudgetData, budgetYears, compareBars, eur, pairedColumnsNamed, pct, sum } from "./budget";
import { esc, fmt, layout, tile } from "./pages";

export type MinorContract = {
  id: string;
  expediente: string | null;
  titulo: string;
  unidad: string | null;
  adjudicatario: string | null;
  importe: number | null;
  fecha: string | null; // ISO date of award
  url: string;
};

// Event rules, checked in order against the contract title. The first match wins.
export const EVENTS: { name: string; pattern: RegExp }[] = [
  { name: "Carnaval", pattern: /carnaval|chirigota|comparsa|murga|coag\b/i },
  // "para" is also the everyday preposition: require the accent or the event's full name.
  { name: "La Pará", pattern: /\bpar[áÁ]\b|\b(?:la|una) para (?:de|en) gines|roc[ií]o|romer[ií]a/i },
  { name: "Feria", pattern: /\bferia\b|caseta municipal|alumbrado de feria/i },
  { name: "Navidad y Reyes", pattern: /navidad|navide|reyes magos|cabalgata|bel[eé]n|nochevieja|campanadas|mercado medieval|zambomba/i },
  { name: "Semana Santa", pattern: /semana santa|cofrad|saeta/i },
  { name: "Cruces de Mayo", pattern: /cruz(?:es)? de mayo/i },
  { name: "Santa Rosalía", pattern: /fiestas? (?:de |en honor a )?santa rosal[ií]a|patronal/i },
  { name: "Verano", pattern: /verano|noches? de|cine de|festival|piscina.*(?:fiesta|concierto)/i },
  { name: "Halloween", pattern: /halloween/i },
  { name: "Otras fiestas", pattern: /fiesta|festej|verbena|concierto|actuaci[oó]n|espect[aá]culo|orquesta|charanga|banda de m[uú]sica|sonido e iluminaci|escenario|carpa|fuegos artificiales|pirotecn/i }
];

export function eventOf(contract: MinorContract): string | null {
  for (const rule of EVENTS) if (rule.pattern.test(contract.titulo)) return rule.name;
  if (contract.unidad && /festej|fiesta/i.test(contract.unidad)) return "Otras fiestas";
  return null;
}

export function renderFiestasPage(origin: string, data: BudgetData, contracts: MinorContract[]): string {
  const years = budgetYears(data);
  const latest = years[years.length - 1];
  const y = data.años[latest];
  const f = y.liquidacion!.fiestas!;
  const pop = y.poblacion;
  const initial = y.presupuesto?.fiestas?.total;
  const culture = y.liquidacion!.politicas["33"] ?? 0;
  const over = initial ? f.total / initial - 1 : null;
  const goods = f.capitulos["2"] ?? 0;
  const grants = f.capitulos["4"] ?? 0;

  // All years from the first to next year's budget; missing accounts stay as gaps.
  const allYears = Object.keys(data.años).sort();
  const series = allYears.map((y2) => {
    const yy = data.años[y2];
    const label = yy.liquidacion
      ? y2 + (yy.liquidacion.estado === "avance" ? "*" : "")
      : Number(y2) > Number(latest)
        ? `${y2} (previsto)`
        : `${y2} (sin cuentas)`;
    return { label, planned: yy.presupuesto?.fiestas?.total ?? 0, actual: yy.liquidacion?.fiestas?.total ?? 0 };
  });
  const perResident = years
    .filter((y2) => data.años[y2].liquidacion?.fiestas)
    .map((y2) => {
      const yy = data.años[y2];
      const ff = yy.liquidacion!.fiestas!;
      return { label: y2, value: ff.total / yy.poblacion, peer: ff.comparacionPorHabitante, detail: `${eur(ff.total)} en total` };
    });

  const body = `
      <section class="intro">
        <p class="eyebrow">Ayuntamiento de ${esc(data.entidad.nombre)} · fiestas populares y festejos</p>
        <h1>Fiestas</h1>
        <p class="lede">Cuánto cuestan el Carnaval, la Feria, La Pará, la Navidad y el resto de festejos municipales: el total según las cuentas que el Ayuntamiento envía al Ministerio de Hacienda y, fiesta a fiesta, según los contratos que publica.</p>
        <div class="tiles">
          ${tile(eur(f.total), `gastado en fiestas en ${latest}`, undefined, `${eur(f.total / pop)} por habitante; media de municipios similares: ${eur(f.comparacionPorHabitante)}`)}
          ${over !== null ? tile(`${over >= 0 ? "+" : ""}${pct(over)}`, over >= 0 ? "por encima del presupuesto inicial" : "por debajo del presupuesto inicial", undefined, `Presupuestado: ${eur(initial!)}`) : ""}
          ${culture ? tile(pct(f.total / culture), "de todo el gasto en cultura", undefined, `Cultura: ${eur(culture)}`) : ""}
          ${tile(pct(f.total ? goods / f.total : 0), "en contrataciones y servicios", undefined, `${eur(goods)} en bienes y servicios; ${eur(grants)} en subvenciones a entidades`)}
        </div>
        ${y.liquidacion!.estado === "avance" ? `<p class="note">Las cuentas de ${latest} son provisionales (avance del Ministerio).</p>` : ""}
      </section>

      <section class="panel" aria-labelledby="f-trend">
        <h2 id="f-trend">Lo presupuestado y lo gastado</h2>
        ${pairedColumnsNamed("Fiestas: presupuesto inicial frente a gasto real", series, ["Presupuesto inicial", "Gastado"])}
        ${series.some((s) => s.label.endsWith("*")) ? `<p class="note">* Datos provisionales.</p>` : ""}
      </section>

      <section class="panel" aria-labelledby="f-peers">
        <h2 id="f-peers">Comparado con municipios similares</h2>
        <p>Gasto en fiestas por habitante cada año. La marca negra es la media de los municipios de la provincia de Sevilla de 10.000 a 20.000 habitantes.</p>
        ${compareBars("Gasto en fiestas por habitante", perResident, data.entidad.nombre, "Media de municipios similares")}
      </section>

      ${renderEvents(contracts)}

      <section class="panel" aria-labelledby="f-method">
        <h2 id="f-method">Qué incluyen estas cifras</h2>
        <ul class="method">
          <li>El total es el programa <em>338 Fiestas populares y festejos</em> de las cuentas que el Ayuntamiento remite al Ministerio de Hacienda (gasto comprometido, obligaciones reconocidas). Ver <a href="/presupuesto">Presupuesto</a>.</li>
          <li>No incluye el personal municipal, la Policía Local ni la limpieza durante los festejos, que se contabilizan en sus propios programas, así que el coste real es mayor.</li>
          <li>El Ministerio no desglosa por fiesta. El detalle por evento sale de los contratos menores que el Ayuntamiento publica en su sede electrónica, clasificados por el título de cada contrato; los contratos grandes (licitaciones) y las subvenciones no aparecen ahí, así que la suma por evento es menor que el total.</li>
        </ul>
      </section>`;

  return layout({
    title: "Fiestas",
    description: `Cuánto gasta el Ayuntamiento de ${data.entidad.nombre} en fiestas: ${eur(f.total)} en ${latest} (${eur(f.total / pop)} por habitante), y el detalle por evento.`,
    canonical: `${origin}/fiestas`,
    origin,
    active: "fiestas",
    body
  });
}

function renderEvents(contracts: MinorContract[]): string {
  const festive = contracts
    .map((c) => ({ ...c, evento: eventOf(c) }))
    .filter((c): c is MinorContract & { evento: string } => Boolean(c.evento) && c.importe !== null && Boolean(c.fecha));
  if (!festive.length) {
    return `<section class="panel" aria-labelledby="f-events"><h2 id="f-events">Fiesta a fiesta</h2><p class="empty">Estamos incorporando los contratos menores que publica el Ayuntamiento para desglosar el gasto por fiesta.</p></section>`;
  }

  const years = [...new Set(festive.map((c) => c.fecha!.slice(0, 4)))].sort();
  const names = EVENTS.map((e) => e.name).filter((name) => festive.some((c) => c.evento === name));
  const total = (name: string | null, year: string | null) =>
    sum(festive.filter((c) => (!name || c.evento === name) && (!year || c.fecha!.startsWith(year))).map((c) => c.importe!));

  const head = `<tr><th scope="col">Fiesta</th>${years.map((yy) => `<th scope="col">${yy}</th>`).join("")}</tr>`;
  const rows = names
    .map((name) => `<tr><th scope="row">${esc(name)}</th>${years.map((yy) => `<td>${cell(total(name, yy))}</td>`).join("")}</tr>`)
    .join("");
  const foot = `<tr><th scope="row">Total en contratos menores</th>${years.map((yy) => `<td>${cell(total(null, yy))}</td>`).join("")}</tr>`;

  const lastYear = years[years.length - 1];
  const details = names
    .map((name, i) => {
      const list = festive
        .filter((c) => c.evento === name)
        .sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? ""));
      const suppliers = topSuppliers(list);
      return `<details class="event"${i === 0 ? " open" : ""}>
        <summary><strong>${esc(name)}</strong> <span class="muted">${fmt(list.length)} contratos · ${eur(sum(list.map((c) => c.importe!)))} desde ${esc(years[0])}</span></summary>
        ${suppliers ? `<p class="note">Principales adjudicatarios: ${suppliers}</p>` : ""}
        <div class="table-scroll"><table class="budget-table contracts">
          <thead><tr><th scope="col">Fecha</th><th scope="col">Contrato</th><th scope="col">Adjudicatario</th><th scope="col">Importe</th></tr></thead>
          <tbody>${list
            .slice(0, 60)
            .map(
              (c) => `<tr><td>${esc(formatDate(c.fecha!))}</td><th scope="row"><a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">${esc(c.titulo)}</a></th><td>${esc(c.adjudicatario ?? "—")}</td><td>${eur(c.importe!)}</td></tr>`
            )
            .join("")}</tbody>
        </table></div>
        ${list.length > 60 ? `<p class="note">Se muestran los 60 más recientes de ${fmt(list.length)}.</p>` : ""}
      </details>`;
    })
    .join("");

  return `<section class="panel" aria-labelledby="f-events">
        <h2 id="f-events">Fiesta a fiesta</h2>
        <p>Contratos menores de cada fiesta por año de adjudicación, según los anuncios de adjudicación que el Ayuntamiento publica en su sede electrónica. Cada contrato enlaza a su anuncio oficial.</p>
        <div class="table-scroll"><table class="budget-table">
          <thead>${head}</thead><tbody>${rows}</tbody><tfoot>${foot}</tfoot>
        </table></div>
        <p class="note">Clasificación automática por el título del contrato. Los importes son los publicados en cada anuncio. ${esc(lastYear)} puede estar incompleto.</p>
        ${details}
      </section>`;
}

function topSuppliers(list: MinorContract[]): string {
  const totals = new Map<string, number>();
  for (const c of list) if (c.adjudicatario) totals.set(c.adjudicatario, (totals.get(c.adjudicatario) ?? 0) + (c.importe ?? 0));
  return [...totals]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name, amount]) => `${esc(name)} (${eur(amount)})`)
    .join(", ");
}

function cell(value: number): string {
  return value > 0 ? eur(value) : "—";
}

function formatDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}
