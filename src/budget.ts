// /presupuesto: what the council planned to spend, what it actually spent and where the
// money came from, from the Ministry of Finance's CONPREL data (instancias/<slug>/presupuesto.json,
// built by tools/conprel). Compared per resident with similar municipalities.

import { esc, fmt, layout, niceMax, tile } from "./pages";
import { hbars, vcolumns } from "./charts";
import { renderAnnexSection, renderDocuments } from "./annexes";
import { governmentBands, governmentHtml, governmentOf, governmentSource, hasGovernment } from "./government";
import { COMMIT, REPO_URL } from "./version";
import I from "@instancia/instancia";

type Amounts = Record<string, number>;

export type Fiestas = { total: number; capitulos: Amounts; comparacionPorHabitante: number };

type Section = {
  estado: "definitivo" | "avance";
  fiestas?: Fiestas;
  total: number;
  areas: Amounts;
  politicas: Amounts;
  grupos: Amounts;
  comparacion: {
    municipios: number;
    nombres?: string[]; // the towns of that year's group (tools/conprel/build.py)
    poblacion: number;
    politicasPorHabitante: Amounts;
    gastosPorHabitante?: Amounts;
    ingresosPorHabitante?: Amounts;
  };
};

// Accounts missing from the Ministry's data and read from the council's own statements
// (tools/conprel/liquidacion_pdf.py): the case file they were handed over in, and the documents.
export type Origen = { entrega: string; documentos: { id: string; titulo: string }[] };

type Liquidacion = Section & {
  origen?: Origen;
  politicasCapitulos?: Record<string, Amounts>;
  ingresosConceptos?: Amounts;
  gastosArticulos?: Amounts;
  seguridadSocial?: number | null;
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
  cuentasEconomicas?: Record<string, string>;
  comparacion: { definicion: string; municipios: string[] };
  faltan?: { liquidaciones: number[]; presupuestos: number[] };
};

const SOURCE_URL = "https://serviciostelematicosext.hacienda.gob.es/SGFAL/CONPREL/";
// Ley 7/1985 de Bases del Régimen Local, art. 26: the services a council must provide, by population.
const SERVICES_LAW_URL = "https://www.boe.es/buscar/act.php?id=BOE-A-1985-5392#a26";

// Where the comparison towns are explained: every page that compares with them links here.
export const COMPARISON_HREF = "/presupuesto#comparacion";
export const comparisonLink = (text: string) => `<a href="${COMPARISON_HREF}">${text}</a>`;

// Who the comparison towns are, why those, and how their average is made, for one year.
function comparisonSection(data: BudgetData, year: string, liq: Section): string {
  const c = liq.comparacion;
  const names = c.nombres ?? data.comparacion.municipios;
  const definition = data.comparacion.definicion.replace(/ con datos ese año$/, "");
  const code = `${REPO_URL}/blob/${COMMIT ?? "main"}/tools/conprel/extract.py`;
  return `
      <section class="panel" aria-labelledby="comparacion">
        <h2 id="comparacion">Con quién se compara</h2>
        <p>Las cifras «por habitante» de esta web se comparan con la media de los <strong>${esc(definition.charAt(0).toLowerCase() + definition.slice(1))}</strong>. En ${year} eran ${fmt(c.municipios)}, con ${fmt(c.poblacion)} habitantes en total:</p>
        <p>${esc(names.join(", "))}.</p>
        <ul class="method">
          <li><strong>Por qué estos.</strong> La ley fija los servicios que un ayuntamiento tiene que prestar según su población (<a href="${SERVICES_LAW_URL}" rel="noopener">Ley 7/1985, art. 26</a>): de 5.000 a 20.000 habitantes, los mismos para todos. Y en la misma provincia comparten Diputación y mancomunidades. Así se compara con pueblos que tienen que hacer lo mismo con un tamaño parecido.</li>
          <li><strong>Cómo se calcula la media.</strong> Se suma lo que gastan (o ingresan) todos esos municipios y se divide entre la suma de sus habitantes. Así un pueblo grande pesa lo que le corresponde y uno pequeño no descuadra la media.</li>
          <li><strong>De dónde salen sus cifras.</strong> De la misma fuente que las de ${esc(data.entidad.nombre)}: las cuentas que cada ayuntamiento envía al Ministerio de Hacienda (<a href="${SOURCE_URL}" rel="noopener noreferrer">CONPREL</a>), con sus organismos autónomos. Cualquiera puede descargarlas y repetir la cuenta; el código que elige los municipios <a href="${code}" rel="noopener">está publicado</a>.</li>
          <li><strong>El grupo cambia cada año</strong>: entran o salen los municipios que pasan de un tramo de población a otro, y faltan los que ese año no enviaron sus cuentas.</li>
        </ul>
        ${I.vecinos ? `<p class="note">Para comparar con los pueblos de al lado, uno a uno: <a href="/vecinos">${esc(data.entidad.nombre)} y sus vecinos</a>.</p>` : ""}
      </section>`;
}
// The official classification of local spending by programme (Anexo I).
const CLASSIFICATION_URL = "https://www.boe.es/buscar/act.php?id=BOE-A-2008-19916";

// Plain-language description of each income chapter (economic classification).
const INCOME_INFO: Record<string, string> = {
  "1": "Impuestos que pagan directamente los vecinos y empresas del municipio: el IBI (la «contribución» de pisos, casas y locales), el impuesto de vehículos, la plusvalía al vender o heredar un inmueble y el impuesto de actividades económicas.",
  "2": "Impuestos sobre actividades concretas, sobre todo el ICIO (el que se paga al hacer obras) y la parte de IVA e impuestos especiales que cede el Estado.",
  "3": "Lo que se paga por usar servicios o espacios públicos: instalaciones deportivas, escuela infantil, licencias urbanísticas, terrazas, ocupación de la vía pública, tasas de las empresas de suministros, y también multas.",
  "4": "Dinero que llega de otras administraciones para el funcionamiento ordinario: la participación en los tributos del Estado, la de la Junta de Andalucía (PATRICA) y programas de la Diputación y la Junta.",
  "5": "Rentas del patrimonio municipal: alquileres, concesiones de quioscos y bares, e intereses.",
  "6": "Venta de terrenos, parcelas sobrantes y otros bienes del Ayuntamiento.",
  "7": "Subvenciones de otras administraciones para inversiones y obras (planes de la Diputación, la Junta o fondos europeos).",
  "8": "Devolución de préstamos y anticipos concedidos (por ejemplo, al personal).",
  "9": "Préstamos que pide el Ayuntamiento a los bancos."
};

// Plain-language description of each spending chapter (economic classification).
const SPEND_INFO: Record<string, string> = {
  "1": "Sueldos y cotizaciones sociales de todo el personal y de los cargos electos.",
  "2": "El día a día: luz, agua, combustible, material, mantenimiento, limpieza, seguridad, actividades y contratos de servicios con empresas.",
  "3": "Intereses de los préstamos.",
  "4": "Dinero que el Ayuntamiento da a otros para gasto corriente: subvenciones a asociaciones, ayudas sociales, aportaciones a mancomunidades y consorcios.",
  "5": "Reserva para imprevistos.",
  "6": "Obras y compras duraderas: calles, edificios, parques, equipamiento y vehículos.",
  "7": "Subvenciones a otros para que hagan inversiones.",
  "8": "Préstamos y anticipos que concede el Ayuntamiento.",
  "9": "Devolución del capital de los préstamos."
};

// Plain-language description of each spending policy (two-digit programme code).
const POLICY_INFO: Record<string, string> = {
  "01": "Intereses y devolución de los préstamos del Ayuntamiento.",
  "11": "Alcaldía y concejales: retribuciones, asignaciones a los grupos políticos y gastos de los órganos de gobierno.",
  "13": "Policía Local, ordenación del tráfico y del aparcamiento, protección civil y extinción de incendios.",
  "15": "Urbanismo (planeamiento, licencias, obras), calles y vías públicas, y vivienda.",
  "16": "Agua y alcantarillado, recogida y tratamiento de basura, limpieza de calles, alumbrado público y cementerio.",
  "17": "Parques y jardines y protección del medio ambiente.",
  "21": "Pensiones y prestaciones a cargo del Ayuntamiento. Algunos ayuntamientos registran aquí también la cotización a la Seguridad Social de toda su plantilla.",
  "22": "Otras prestaciones a favor de los empleados municipales (acción social, seguros…).",
  "23": "Servicios sociales: atención primaria, ayuda a domicilio, dependencia, mayores, igualdad y ayudas a familias.",
  "24": "Planes de empleo y formación para el empleo.",
  "31": "Sanidad: salud pública y centros de salud de competencia municipal.",
  "32": "Educación: mantenimiento de los colegios públicos, escuelas infantiles y actividades educativas.",
  "33": "Cultura: casa de la cultura, bibliotecas, teatro, patrimonio, y fiestas populares y festejos.",
  "34": "Deporte: instalaciones deportivas, escuelas y actividades deportivas.",
  "41": "Agricultura, ganadería y pesca.",
  "42": "Industria y energía.",
  "43": "Comercio, turismo y pequeñas y medianas empresas: mercados, ferias comerciales, promoción turística.",
  "44": "Transporte público.",
  "45": "Infraestructuras: caminos, carreteras y otras infraestructuras.",
  "46": "Investigación, desarrollo e innovación.",
  "49": "Otras actuaciones económicas: sociedad de la información, defensa del consumidor.",
  "91": "Alcaldía y concejales: retribuciones, asignaciones a los grupos políticos y gastos de los órganos de gobierno.",
  "92": "Funcionamiento general del Ayuntamiento: administración, informática, atención al ciudadano, participación ciudadana y gastos comunes.",
  "93": "Intervención, tesorería, recaudación de impuestos y gestión del patrimonio.",
  "94": "Transferencias a otras administraciones (mancomunidades, consorcios…)."
};

export function budgetYears(data: BudgetData): string[] {
  return Object.keys(data.años)
    .filter((year) => data.años[year].liquidacion)
    .sort();
}

// extra: blocks built from other data (the transparency summary, src/transparency.ts).
export function renderBudgetPage(origin: string, data: BudgetData, requested?: string, extra = ""): string | null {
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
        ? `<a href="/presupuesto/${y2}"${y2 === year ? ' aria-current="page"' : ""}${hasGovernment ? ` title="Alcaldía: ${esc(governmentOf(Number(y2)))}"` : ""}>${y2}</a>`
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
        <p class="lede">Lo que el Ayuntamiento presupuestó, lo que de verdad gastó y de dónde salió el dinero, según las cuentas que envía cada año al Ministerio de Hacienda. Para dar contexto, cada cifra por habitante se compara con la media de ${comparisonLink(`${esc(String(liq.comparacion.municipios))} municipios parecidos de la provincia`)}.</p>
        ${yearNav}
        ${hasGovernment && governmentOf(Number(year)) ? `<p class="government"><strong>Alcaldía en ${year}:</strong> ${governmentHtml(Number(year))}. <span class="muted">${governmentSource()}</span></p>` : ""}
        <p class="jump"><a href="/${year}">Todo ${year} en una página</a>: el Pleno, los contratos, el personal y las publicaciones de ese año.</p>
        ${provisional}
        ${liq.origen ? originNote(liq.origen, year, town) : ""}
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
        <p>Gasto realizado en ${year} por política, en euros por habitante. La marca negra es la media de los municipios de comparación. Abajo se explica qué incluye cada política.</p>
        ${(liq.politicas["21"] ?? 0) / pop > 50 && (liq.politicasCapitulos?.["21"]?.["1"] ?? 0) / (liq.politicas["21"] || 1) > 0.9 ? `<p class="note"><strong>Ojo con «Pensiones»:</strong> en ${esc(data.entidad.nombre)} recoge la cotización a la Seguridad Social de toda la plantilla municipal, no pensiones. Ver la explicación abajo.</p>` : ""}
        ${compareBars(`Gasto por habitante en ${year}, por política`, policyRows, data.entidad.nombre, "Media de municipios similares")}
        ${policyGuide(data, liq, policies.map(([code]) => code))}
      </section>

      ${
        liq.fiestas
          ? `<section class="panel" aria-labelledby="b-fiestas"><h2 id="b-fiestas">Fiestas</h2><p>En ${year} se gastaron <strong>${eur(liq.fiestas.total)}</strong> en fiestas populares y festejos (${eur(liq.fiestas.total / pop)} por habitante; media de ${comparisonLink("municipios similares")}: ${eur(liq.fiestas.comparacionPorHabitante)}).</p><p><a class="button secondary" href="/fiestas">Ver el detalle de las fiestas</a></p></section>`
          : ""
      }

      <section class="panel" aria-labelledby="b-plan">
        <h2 id="b-plan">Lo previsto y lo hecho</h2>
        <p>Por tipo de gasto: presupuesto inicial aprobado, presupuesto final tras las modificaciones del año, lo que se llegó a gastar (obligaciones reconocidas) y lo que se pagó dentro del año.</p>
        <div class="table-scroll" tabindex="0" role="region" aria-label="Lo previsto y lo hecho, por tipo de gasto"><table class="budget-table">
          <thead><tr><th scope="col">Tipo de gasto</th><th scope="col">Inicial</th><th scope="col">Final</th><th scope="col">Gastado</th><th scope="col">Pagado</th><th scope="col">Ejecutado</th></tr></thead>
          <tbody>${chapterRows}</tbody>
          <tfoot><tr><th scope="row">Total</th><td>${initialTotal !== null ? eur(initialTotal) : "—"}</td><td>${eur(finalBudget)}</td><td>${eur(spent)}</td><td>${eur(paid)}</td><td class="rate">${meter(finalBudget ? spent / finalBudget : 0)}<span>${pct(finalBudget ? spent / finalBudget : 0)}</span></td></tr></tfoot>
        </table></div>
        ${economicGuide(data, "G", liq.gastos, liq.gastosArticulos ?? {}, SPEND_INFO, data.capitulosGasto, "¿Qué es cada tipo de gasto?", (c) => c.obligaciones, "Debajo de cada uno, sus partidas más grandes ese año.")}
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
        ${compareBars(`Ingresos por habitante en ${year}`, incomeRows, data.entidad.nombre, "Media de municipios similares")}
        ${economicGuide(data, "I", liq.ingresos, liq.ingresosConceptos ?? {}, INCOME_INFO, data.capitulosIngreso, "¿Qué es cada tipo de ingreso?", (c) => c.derechos, "Debajo de cada uno, los conceptos que más ingresaron ese año.")}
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

      ${renderAnnexSection(year)}

      ${renderDocuments(year)}

      ${extra}
${comparisonSection(data, year, liq)}

      <section class="panel" aria-labelledby="b-method">
        <h2 id="b-method">De dónde salen estos datos</h2>
        <ul class="method">
          <li>Fuente: <a href="${SOURCE_URL}" rel="noopener noreferrer">${esc(data.fuente)}</a>. Son las cuentas que el propio Ayuntamiento remite al Ministerio, consolidadas con sus organismos autónomos.${years.filter((y2) => data.años[y2].liquidacion?.origen).map((y2) => ` Las de ${y2} no están ahí: son <a href="/presupuesto/${y2}">las que entregó el Ayuntamiento</a>.`).join("")}</li>
          <li><strong>Gastado</strong> son las obligaciones reconocidas: gasto comprometido y aprobado en el año, se haya pagado o no. <strong>Pagado</strong> es lo que salió de caja dentro del año.</li>
          <li><strong>Presupuesto final</strong> es el inicial más las modificaciones aprobadas durante el año (créditos definitivos).</li>
          <li>Municipios de comparación: ${comparisonLink("quiénes son, por qué esos y cómo se calcula la media")}.</li>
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

// Accounts that are not in the Ministry's data: where they come from.
function originNote(o: Origen, year: string, town: string): string {
  const links = o.documentos.map((d) => `<a href="/archivo/presupuestos/${esc(d.id)}.pdf">${esc(d.titulo.toLowerCase())}</a>`).join(" y ");
  return `<p class="note"><strong>Cuentas entregadas por el Ayuntamiento:</strong> el Ministerio de Hacienda no publica la liquidación de ${year} de ${esc(town)}. Estas cifras salen de los documentos que el Ayuntamiento entregó en diciembre de 2026 (${links}), con el remanente de la Cuenta General. La media de los municipios parecidos sí es la del Ministerio.</p>`;
}

// What each policy covers: our plain description, then the official sub-programmes in
// which the council actually spent money that year (names from the national classification).
function policyGuide(data: BudgetData, liq: Liquidacion, codes: string[]): string {
  const items = codes
    .map((code) => {
      const groups = Object.entries(liq.grupos)
        .filter(([g, amount]) => g.startsWith(code) && amount > 0)
        .sort((a, b) => b[1] - a[1]);
      const sub = groups.length
        ? `<span class="policy-groups">${groups
            .slice(0, 6)
            .map(([g, amount]) => `${esc(cleanName(data.programas[g] ?? g))} <span class="ref">${g} · ${eur(amount)}</span>`)
            .join("; ")}${groups.length > 6 ? `; y ${groups.length - 6} más` : ""}</span>`
        : "";
      const note = code === "21" ? pensionsNote(liq, data.entidad.nombre) : "";
      return `<div><dt>${esc(data.programas[code] ?? code)} <span class="ref">${code}</span></dt><dd>${esc(POLICY_INFO[code] ?? "")}${note}${sub ? `<br />${sub}` : ""}</dd></div>`;
    })
    .join("");
  return `<details class="policy-guide" open>
    <summary>¿Qué incluye cada política?</summary>
    <p class="note">Las políticas y sus programas son los de la <a href="${CLASSIFICATION_URL}" rel="noopener noreferrer">clasificación por programas oficial</a> (Orden EHA/3565/2008, anexo I), igual para todos los ayuntamientos. Debajo de cada una, los programas en los que gastó el Ayuntamiento ese año.</p>
    <dl class="policy-list">${items}</dl>
  </details>`;
}

// What each economic chapter covers: our description, then its largest official
// sub-headings that year (income concepts, 3 digits; spending articles, 2 digits).
function economicGuide<T>(
  data: BudgetData,
  kind: "I" | "G",
  chapters: Record<string, T>,
  detail: Amounts,
  info: Record<string, string>,
  names: Record<string, string>,
  title: string,
  amountOf: (c: T) => number,
  detailNote: string
): string {
  const items = Object.entries(chapters)
    .filter(([, c]) => amountOf(c) > 0)
    .sort((a, b) => amountOf(b[1]) - amountOf(a[1]))
    .map(([code]) => {
      const parts = Object.entries(detail)
        .filter(([sub, amount]) => sub.startsWith(code) && amount > 0)
        .sort((a, b) => b[1] - a[1]);
      const sub = parts.length
        ? `<span class="policy-groups">${parts
            .slice(0, 5)
            .map(([sub, amount]) => `${esc(cleanName(data.cuentasEconomicas?.[kind + sub] ?? sub))} <span class="ref">${sub} · ${eur(amount)}</span>`)
            .join("; ")}${parts.length > 5 ? `; y ${parts.length - 5} más` : ""}</span>`
        : "";
      return `<div><dt>${esc(names[code] ?? code)} <span class="ref">capítulo ${code}</span></dt><dd>${esc(info[code] ?? "")}${sub ? `<br />${sub}` : ""}</dd></div>`;
    })
    .join("");
  return `<details class="policy-guide" open>
    <summary>${esc(title)}</summary>
    <p class="note">Los capítulos y sus conceptos son los de la <a href="${CLASSIFICATION_URL}" rel="noopener noreferrer">clasificación económica oficial</a> (Orden EHA/3565/2008, anexos III y IV). ${esc(detailNote)}</p>
    <dl class="policy-list">${items}</dl>
  </details>`;
}

// Some councils (Gines) record the employer Social Security contributions for all staff under 211.
function pensionsNote(liq: Liquidacion, name: string): string {
  const total = liq.politicas["21"] ?? 0;
  const staff = liq.politicasCapitulos?.["21"]?.["1"] ?? 0;
  const ss = liq.seguridadSocial ?? 0;
  if (!total || staff / total < 0.9 || !ss) return "";
  return ` <strong>En ${esc(name)} no son pensiones:</strong> el ${pct(Math.min(1, ss / total))} de esta partida es la cotización a la Seguridad Social que paga el Ayuntamiento por toda su plantilla (${eur(ss)}). Otros municipios reparten ese coste entre cada servicio, así que esta barra sale mucho mayor que la media y el resto de políticas, algo más baratas.`;
}

function cleanName(name: string): string {
  return name.replace(/[.\s]+$/, "").replace(/([:,;])(?=\S)/g, "$1 ");
}

// ---------------------------------------------------------------------------
// Charts

type CompareRow = { label: string; value: number; peer: number; detail?: string };

// Horizontal bars (this town, accent) with a dark tick for the comparison value.
export function compareBars(title: string, rows: CompareRow[], seriesName: string, peerName: string, peerShort = "Media"): string {
  if (!rows.length) return "";
  const table = `<details class="chart-table"><summary>Ver datos</summary><div class="table-scroll" tabindex="0" role="region" aria-label="${esc(title)}: datos"><table><caption class="sr-only">${esc(title)}</caption><thead><tr><th scope="col">Concepto</th><th scope="col">${esc(seriesName)} (€/hab.)</th><th scope="col">${esc(peerName)} (€/hab.)</th></tr></thead><tbody>${rows
    .map((r) => `<tr><td>${esc(r.label)}</td><td>${eur(r.value)}</td><td>${r.peer ? eur(r.peer) : "—"}</td></tr>`)
    .join("")}</tbody></table></div></details>`;
  return hbars(
    title,
    rows.map((r) => ({
      label: r.label,
      value: r.value,
      peer: r.peer,
      tip: `${r.label}: ${eur(r.value)} por habitante${r.detail ? ` (${r.detail})` : ""}. ${peerName}: ${eur(r.peer)}`
    })),
    { format: eur, seriesName, peerName, peerShort, table }
  );
}

function columnSeries(title: string, data: { label: string; value: number }[]): string {
  return columns(title, data.map((d) => ({ label: d.label, values: [d.value] })), ["Gasto realizado"]);
}

function pairedColumns(title: string, data: { label: string; planned: number; actual: number }[]): string {
  return pairedColumnsNamed(title, data, ["Presupuestado (final)", "Ejecutado"]);
}

export function pairedColumnsNamed(title: string, data: { label: string; planned: number; actual: number }[], names: [string, string]): string {
  return columns(title, data.map((d) => ({ label: d.label, values: [d.planned, d.actual] })), names);
}

// Vertical columns; with two series the first is drawn as an outline (planned) and the
// second filled (actual), so the pair is told apart by shape as well as by label.
// Year charts: one column per year, with who governed as bands under the axis.
export function columns(title: string, data: { label: string; values: number[] }[], names: string[]): string {
  if (!data.length) return "";
  const year = (label: string) => Number(label.match(/^(\d{4})/)?.[1]);
  const table = `<details class="chart-table"><summary>Ver datos</summary><div class="table-scroll" tabindex="0" role="region" aria-label="${esc(title)}: datos"><table><caption class="sr-only">${esc(title)}</caption><thead><tr><th scope="col">Año</th>${names
    .map((name) => `<th scope="col">${esc(name)}</th>`)
    .join("")}${hasGovernment ? `<th scope="col">Alcaldía</th>` : ""}</tr></thead><tbody>${data
    .map((d) => `<tr><td>${esc(d.label)}</td>${d.values.map((v) => `<td>${eur(v)}</td>`).join("")}${hasGovernment ? `<td>${governmentHtml(year(d.label))}</td>` : ""}</tr>`)
    .join("")}</tbody></table></div>${hasGovernment ? `<p class="note">${governmentSource()}</p>` : ""}</details>`;
  return vcolumns(title, data, { names, format: eur, valueFormat: eurShort, axisFormat: eurShort, niceMax, table, bands: governmentBands(data.map((d) => d.label)) });
}

function meter(rate: number): string {
  const w = Math.max(0, Math.min(1, rate)) * 60;
  return `<svg class="meter" viewBox="0 0 60 8" aria-hidden="true"><rect class="meter-track" x="0" y="0" width="60" height="8" rx="4" /><rect class="meter-fill" x="0" y="0" width="${w}" height="8" rx="4" /></svg>`;
}

// ---------------------------------------------------------------------------
// Number formats

const eurFormat = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const eurMillions = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1, minimumFractionDigits: 1 });

export function eur(value: number): string {
  if (Math.abs(value) >= 1_000_000) return `${eurMillions.format(value / 1_000_000)} M€`;
  return eurFormat.format(value);
}

export function eurShort(value: number): string {
  if (Math.abs(value) >= 1_000_000) return `${eurMillions.format(value / 1_000_000)} M€`;
  if (Math.abs(value) >= 1_000) return `${fmt(value / 1_000)} mil €`;
  return `${fmt(value)} €`;
}

export function pct(rate: number): string {
  return `${fmt(rate * 100)} %`;
}

export function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}
