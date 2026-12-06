// /deuda-y-pagos: the council's outstanding debt and how fast it pays its suppliers, from the
// Ministry of Finance (instancias/<slug>/hacienda.json, built monthly by tools/hacienda/build.py).
// Debt is set against the council's current revenue (presupuesto.json) and its population;
// payment times against the 30-day legal limit and the median of the comparison towns.

import I from "@instancia/instancia";
import { comparisonLink, type BudgetData } from "./budget";
import { vcolumns } from "./charts";
import { governmentBands, governmentSource, hasGovernment } from "./government";
import { esc, fmt, layout, niceMax, tile } from "./pages";

export type HaciendaData = {
  generado: string;
  fuente: string;
  enlaces: { deuda: string; pmp: string };
  deuda: { año: number; euros: number }[];
  pmp: { trimestre: string; dias: number | null; comunicado: boolean; mediana: number | null; municipios: number; metodo: string }[];
  comparacion: string;
};

// The annual accounts as filed on rendiciondecuentas.es (instancias/<slug>/cuentas.json, built
// by tools/cuentas/build.py): filing status and dates per year, and the key figures.
export type CuentasData = {
  generado: string;
  enlace: string;
  años: {
    año: number;
    estado: string; // "rendida" | "no rendida" | "rendida no disponible"
    fechas: Partial<Record<"presupuesto" | "liquidacion" | "formacion" | "comision" | "exposicion" | "presentacionPleno" | "aprobacion" | "envio", string>>;
    dependientes: string[];
    cifras: Partial<Record<"fondosLiquidos" | "pendienteCobro" | "pendientePago" | "remanenteTotal" | "dudosoCobro" | "excesoFinanciacion" | "remanenteGastosGenerales" | "deudasLargoPlazo" | "deudasCortoPlazo" | "deudasBancos" | "acreedoresCortoPlazo" | "activoTotal" | "resultadoPresupuestario" | "resultadoAjustado", number>>;
    fuenteCifras: string | null;
  }[];
};

// Legal deadlines (Texto refundido de la Ley Reguladora de las Haciendas Locales, RDL 2/2004),
// for the accounts of year y.
const DEADLINES: { key: keyof CuentasData["años"][number]["fechas"]; label: string; due: (y: number) => string; law: string }[] = [
  { key: "presupuesto", label: "Presupuesto aprobado", due: (y) => `${y - 1}-12-31`, law: "antes del 31 de diciembre del año anterior (art. 169.2)" },
  { key: "liquidacion", label: "Liquidación aprobada", due: (y) => `${y + 1}-03-01`, law: "antes del 1 de marzo del año siguiente (art. 191.3)" },
  { key: "aprobacion", label: "Cuenta General aprobada por el Pleno", due: (y) => `${y + 1}-10-01`, law: "antes del 1 de octubre del año siguiente (art. 212.4)" },
  { key: "envio", label: "Cuenta General enviada", due: (y) => `${y + 1}-10-15`, law: "antes del 15 de octubre del año siguiente (art. 223.2)" }
];

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const dmyDate = (iso: string) => iso.split("-").reverse().join("/");
// "3 meses tarde", "1 año y 2 meses tarde", "a tiempo".
function lateness(due: string, actual: string): { late: boolean; text: string } {
  const d = daysBetween(due, actual);
  if (d <= 0) return { late: false, text: "a tiempo" };
  const months = Math.round(d / 30.44);
  if (months < 1) return { late: true, text: `${d} ${d === 1 ? "día" : "días"} tarde` };
  const y = Math.floor(months / 12);
  const m = months % 12;
  return { late: true, text: `${y ? `${y} ${y === 1 ? "año" : "años"}${m ? " y " : ""}` : ""}${m ? `${m} ${m === 1 ? "mes" : "meses"}` : ""} tarde` };
}

function cashChart(c: CuentasData): string {
  const rows = c.años.filter((a) => a.cifras.remanenteGastosGenerales !== undefined);
  if (!rows.length) return "";
  const title = "Remanente de tesorería para gastos generales a 31 de diciembre";
  const labels = rows.map((a) => (a.estado === "rendida" ? String(a.año) : `${a.año} (no rendida)`));
  const cell = (v: number | undefined) => (v === undefined ? "—" : eur(v));
  const table = `<details class="chart-table"><summary>Ver datos</summary><div class="table-scroll" tabindex="0" role="region" aria-label="${esc(title)}: datos"><table><caption class="sr-only">${esc(title)}</caption><thead><tr><th scope="col">Año</th><th scope="col">Dinero en caja</th><th scope="col">Remanente para gastos generales</th><th scope="col">Facturas y pagos pendientes</th><th scope="col">Acreedores a corto plazo</th><th scope="col">Deudas a largo plazo</th><th scope="col">Deudas a corto plazo</th><th scope="col">De ellas, con bancos</th><th scope="col">Resultado presupuestario ajustado</th><th scope="col">De dónde</th></tr></thead><tbody>${c.años
    .filter((a) => Object.keys(a.cifras).length)
    .map(
      (a) =>
        `<tr><td>${a.año}</td><td>${cell(a.cifras.fondosLiquidos)}</td><td>${cell(a.cifras.remanenteGastosGenerales)}</td><td>${cell(a.cifras.pendientePago)}</td><td>${cell(a.cifras.acreedoresCortoPlazo)}</td><td>${cell(a.cifras.deudasLargoPlazo)}</td><td>${cell(a.cifras.deudasCortoPlazo)}</td><td>${cell(a.cifras.deudasBancos)}</td><td>${cell(a.cifras.resultadoAjustado)}</td><td>${esc(a.fuenteCifras ?? "")}</td></tr>`
    )
    .join("")}</tbody></table></div>${hasGovernment ? `<p class="note">${governmentSource()}</p>` : ""}</details>`;
  return vcolumns(title, rows.map((a, i) => ({ label: labels[i], values: [a.cifras.remanenteGastosGenerales!] })), {
    names: ["Remanente para gastos generales"],
    format: eur,
    valueFormat: eurShort,
    axisFormat: eurShort,
    niceMax,
    labelIndexes: rows.map((_, i) => i),
    table,
    bands: governmentBands(labels.map((l) => l.slice(0, 4)))
  });
}

function deadlinesTable(c: CuentasData): string {
  const rows = [...c.años].reverse();
  return `<div class="table-scroll" tabindex="0" role="region" aria-label="Plazos de cada año"><table class="budget-table deadlines-table">
          <thead><tr><th scope="col">Cuentas de</th><th scope="col">Rendidas</th>${DEADLINES.map((d) => `<th scope="col" title="${esc(d.law)}">${esc(d.label)}</th>`).join("")}</tr></thead>
          <tbody>${rows
            .map(
              (a) =>
                `<tr><th scope="row">${a.año}</th><td>${a.estado === "rendida" ? "sí" : `<span class="limit-text">${esc(a.estado === "no rendida" ? "no" : a.estado)}</span>`}</td>${DEADLINES.map((d) => {
                  const actual = a.fechas[d.key];
                  if (!actual) return `<td>${a.estado === "rendida" ? "—" : '<span class="muted">sin datos</span>'}</td>`;
                  const l = lateness(d.due(a.año), actual);
                  return `<td data-sort="${actual}" title="Plazo: ${dmyDate(d.due(a.año))}">${dmyDate(actual)}<br /><span class="${l.late ? "limit-text" : "muted"}">${l.text}</span></td>`;
                }).join("")}</tr>`
            )
            .join("")}</tbody>
        </table></div>`;
}

const LIMIT_DAYS = 30;
const eur = (v: number) => `${fmt(Math.round(v))} €`;
const eurShort = (v: number) => (v >= 1e6 ? `${(v / 1e6).toLocaleString("es-ES", { maximumFractionDigits: 1 })} M€` : v >= 1e3 ? `${fmt(Math.round(v / 1e3))} mil €` : `${fmt(Math.round(v))} €`);
const days = (v: number) => `${v.toLocaleString("es-ES", { maximumFractionDigits: 1 })} días`;
const pct = (v: number) => `${v.toLocaleString("es-ES", { maximumFractionDigits: 1 })} %`;

type Year = { año: number; deuda: number | null; ingresosCorrientes: number | null; poblacion: number | null };

// Current revenue: rights recognised in chapters 1–5 of the final accounts, the base the law
// uses for the debt limit (110 %).
function years(data: HaciendaData, budget: BudgetData): Year[] {
  const b = budget as unknown as { años: Record<string, { poblacion?: number; liquidacion?: { ingresos?: Record<string, { derechos?: number }> } }> };
  return data.deuda.map((d) => {
    const y = b.años[String(d.año)];
    const ing = y?.liquidacion?.ingresos;
    const corrientes = ing ? ["1", "2", "3", "4", "5"].reduce((n, c) => n + (ing[c]?.derechos ?? 0), 0) : 0;
    return { año: d.año, deuda: d.euros, ingresosCorrientes: corrientes || null, poblacion: y?.poblacion ?? null };
  });
}

type PmpYear = { año: string; media: number | null; comunicados: number; trimestres: number; mediana: number | null };

function pmpByYear(data: HaciendaData): PmpYear[] {
  const by = new Map<string, HaciendaData["pmp"]>();
  for (const q of data.pmp) by.set(q.trimestre.slice(0, 4), [...(by.get(q.trimestre.slice(0, 4)) ?? []), q]);
  return [...by.entries()].map(([año, qs]) => {
    const own = qs.filter((q) => q.dias !== null).map((q) => q.dias!);
    const peers = qs.filter((q) => q.mediana !== null).map((q) => q.mediana!);
    const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
    return { año, media: avg(own), comunicados: own.length, trimestres: qs.length, mediana: avg(peers) };
  });
}

function debtChart(rows: Year[]): string {
  const title = "Deuda viva a 31 de diciembre";
  const labels = rows.map((r) => String(r.año));
  const table = `<details class="chart-table"><summary>Ver datos</summary><div class="table-scroll" tabindex="0" role="region" aria-label="${esc(title)}: datos"><table><caption class="sr-only">${esc(title)}</caption><thead><tr><th scope="col">Año</th><th scope="col">Deuda viva</th><th scope="col">Por habitante</th><th scope="col">Sobre los ingresos corrientes</th></tr></thead><tbody>${rows
    .map((r) => `<tr><td>${r.año}</td><td>${eur(r.deuda ?? 0)}</td><td>${r.poblacion ? eur((r.deuda ?? 0) / r.poblacion) : "—"}</td><td>${r.ingresosCorrientes ? pct((100 * (r.deuda ?? 0)) / r.ingresosCorrientes) : "—"}</td></tr>`)
    .join("")}</tbody></table></div>${hasGovernment ? `<p class="note">${governmentSource()}</p>` : ""}</details>`;
  return vcolumns(title, rows.map((r) => ({ label: String(r.año), values: [r.deuda ?? 0] })), {
    names: ["Deuda viva"],
    format: eur,
    valueFormat: eurShort,
    axisFormat: eurShort,
    niceMax,
    table,
    bands: governmentBands(labels)
  });
}

function pmpChart(data: HaciendaData, rows: PmpYear[]): string {
  const title = "Días que tarda en pagar a sus proveedores (media de cada año)";
  const shown = rows.filter((r) => r.media !== null);
  const label = (r: PmpYear) => (r.comunicados < r.trimestres ? `${r.año} (${r.comunicados} de ${r.trimestres} trim.)` : r.año);
  const table = `<details class="chart-table"><summary>Ver datos por trimestre</summary><div class="table-scroll is-tall" tabindex="0" role="region" aria-label="${esc(title)}: datos"><table><caption class="sr-only">${esc(title)}</caption><thead><tr><th scope="col">Trimestre</th><th scope="col">${esc(I.municipio)}</th><th scope="col">Mediana de municipios parecidos</th><th scope="col">Cómo se mide</th></tr></thead><tbody>${[...data.pmp]
    .reverse()
    .map(
      (q) =>
        `<tr><td>${esc(q.trimestre.replace("-T", " · T"))}</td><td>${q.dias === null ? '<span class="limit-text">no lo comunicó</span>' : `${days(q.dias)}${q.dias > LIMIT_DAYS ? ' <span class="limit-text">más de 30</span>' : ""}`}</td><td>${q.mediana === null ? "—" : days(q.mediana)}</td><td>${esc(q.metodo)}</td></tr>`
    )
    .join("")}</tbody></table></div><p class="note">Hasta marzo de 2018 el Ministerio contaba desde 30 días después de la factura (RD 635/2014); aquí se suman esos 30 días para que toda la serie se lea igual, desde la factura (RD 1040/2017).</p>${hasGovernment ? `<p class="note">${governmentSource()}</p>` : ""}</details>`;
  const labels = shown.map(label);
  return vcolumns(title, shown.map((r, i) => ({ label: labels[i], values: [Math.round(r.media! * 10) / 10] })), {
    names: ["Días"],
    format: days,
    valueFormat: (v) => fmt(Math.round(v)),
    axisFormat: (v) => fmt(v),
    // 60 (or 120) puts a labelled gridline on the 30-day legal limit.
    niceMax: (v) => (v <= 60 ? 60 : 120),
    labelIndexes: shown.map((_, i) => i),
    table,
    bands: governmentBands(labels)
  });
}

export function renderHaciendaPage(origin: string, data: HaciendaData, budget: BudgetData, cuentas?: CuentasData): string {
  const rows = years(data, budget);
  const filed = cuentas?.años ?? [];
  const notFiled = filed.filter((a) => a.estado === "no rendida");
  const withCash = filed.filter((a) => a.cifras.remanenteGastosGenerales !== undefined);
  const lastCash = withCash[withCash.length - 1];
  const bestCash = withCash.reduce<(typeof withCash)[number] | null>((m, a) => (!m || a.cifras.remanenteGastosGenerales! > m.cifras.remanenteGastosGenerales! ? a : m), null);
  const sentLate = filed.filter((a) => a.fechas.envio && lateness(`${a.año + 1}-10-15`, a.fechas.envio).late).length;
  const sent = filed.filter((a) => a.fechas.envio).length;
  const last = rows[rows.length - 1];
  const peak = rows.reduce((m, r) => ((r.deuda ?? 0) > (m.deuda ?? 0) ? r : m), rows[0]);
  const pmpYears = pmpByYear(data);
  const reported = data.pmp.filter((q) => q.dias !== null);
  const lastQ = reported[reported.length - 1];
  const missing = data.pmp.filter((q) => !q.comunicado);
  const over = reported.filter((q) => q.dias! > LIMIT_DAYS);
  const ratio = last?.ingresosCorrientes ? (100 * (last.deuda ?? 0)) / last.ingresosCorrientes : null;
  const quarterText = (q: string) => `${q.slice(5).replace("T", "")}.º trimestre de ${q.slice(0, 4)}`;

  const body = `
      <section class="intro">
        <p class="eyebrow">${esc(I.ayuntamiento)} · datos del Ministerio de Hacienda</p>
        <h1>Deuda y pago a proveedores</h1>
        <p class="lede">Cuánto debe el Ayuntamiento a los bancos y cuánto tarda en pagar las facturas de quienes le venden o le prestan servicios. Son cifras que el Ayuntamiento comunica al Ministerio de Hacienda y que el Ministerio publica para todos los municipios.</p>
        <div class="tiles">
          ${last ? tile(eurShort(last.deuda ?? 0), `de deuda a final de ${last.año}`, undefined, last.poblacion ? `${eur((last.deuda ?? 0) / last.poblacion)} por habitante` : undefined) : ""}
          ${ratio !== null ? tile(pct(ratio), "de los ingresos corrientes de un año", undefined, "el límite legal es el 110 %") : ""}
          ${lastQ ? tile(days(lastQ.dias!), `en pagar una factura (${quarterText(lastQ.trimestre)})`, undefined, `el límite legal es de ${LIMIT_DAYS} días`) : ""}
          ${tile(String(missing.length), missing.length === 1 ? "trimestre sin comunicar" : "trimestres sin comunicar", undefined, `de ${data.pmp.length} desde ${data.pmp[0]?.trimestre.slice(0, 4) ?? ""}`)}
          ${filed.length ? tile(String(notFiled.length), notFiled.length === 1 ? "año sin rendir cuentas" : "años sin rendir cuentas", undefined, `de ${filed.length} desde ${filed[0].año}${notFiled.length ? `: ${notFiled.map((a) => a.año).join(", ")}` : ""}`) : ""}
        </div>
      </section>

      <section class="panel" aria-labelledby="h-deuda">
        <h2 id="h-deuda">La deuda, año a año</h2>
        <p>La deuda viva es lo que el Ayuntamiento debe a 31 de diciembre por préstamos (a bancos o a otras administraciones). ${peak && last && peak !== last ? `Llegó a su máximo en ${peak.año}, con ${eur(peak.deuda ?? 0)}; a final de ${last.año} era de ${eur(last.deuda ?? 0)}.` : ""} Por ley no puede pasar del 110 % de los ingresos corrientes de un año (impuestos, tasas y transferencias).</p>
        ${debtChart(rows)}
      </section>

      <section class="panel" aria-labelledby="h-pmp">
        <h2 id="h-pmp">Cuánto tarda en pagar</h2>
        <p>El periodo medio de pago dice cuántos días pasan, de media, desde que llega una factura hasta que se paga. La ley fija un máximo de ${LIMIT_DAYS} días. ${over.length ? `${I.municipio} lo superó en ${over.length} de los ${reported.length} trimestres que comunicó.` : `${I.municipio} no lo ha superado en ningún trimestre comunicado.`}</p>
        ${pmpChart(data, pmpYears)}
        ${missing.length ? `<p>En <strong>${missing.length} trimestres</strong> el Ayuntamiento no comunicó el dato al Ministerio, aunque es obligatorio: ${missing.map((q) => esc(q.trimestre.replace("-T", " T"))).join(", ")}. En el gráfico, esos años son la media de los trimestres que sí comunicó.</p>` : ""}
        <p class="note">Para comparar: la mediana de ${comparisonLink(esc(data.comparacion.charAt(0).toLowerCase() + data.comparacion.slice(1).replace(/ con datos ese año$/, "")))}, trimestre a trimestre, en «Ver datos por trimestre».</p>
      </section>

      ${
        cuentas && filed.length
          ? `<section class="panel" aria-labelledby="h-caja">
        <h2 id="h-caja">Caja, facturas pendientes y otras deudas</h2>
        <p>De la Cuenta General de cada año: el dinero en caja a 31 de diciembre, lo que queda pendiente de pagar y el <strong>remanente de tesorería para gastos generales</strong>, el colchón que queda libre una vez apartado lo que se debe, lo que probablemente no se cobrará y lo que ya tiene un destino fijado. ${
            lastCash && bestCash && bestCash !== lastCash
              ? `Llegó a ${eur(bestCash.cifras.remanenteGastosGenerales!)} en ${bestCash.año}; a final de ${lastCash.año} era de ${eur(lastCash.cifras.remanenteGastosGenerales!)}${lastCash.cifras.pendientePago !== undefined ? `, con ${eur(lastCash.cifras.pendientePago)} pendientes de pago` : ""}.`
              : ""
          }</p>
        ${cashChart(cuentas)}
        <p class="note">Las deudas del balance incluyen, además de los préstamos de bancos, lo que se debe a otras administraciones (por ejemplo, anticipos que hay que devolver); por eso pueden no coincidir con la deuda viva del Ministerio. Los años sin cuenta rendida toman las cifras de la cuenta del año siguiente, que trae el año anterior como comparación. Hasta 2014 se usaba otro plan contable y solo se recogen la deuda con bancos y el resultado presupuestario.</p>
      </section>

      <section class="panel" aria-labelledby="h-plazos">
        <h2 id="h-plazos">¿Se aprueban y se rinden las cuentas a tiempo?</h2>
        <p>La ley fija plazos para cada paso: el presupuesto debe estar aprobado antes de que empiece el año, y la Cuenta General aprobada por el Pleno antes del 1 de octubre del año siguiente y enviada al Tribunal de Cuentas (y a la Cámara de Cuentas de Andalucía) antes del 15 de octubre. ${notFiled.length ? `<strong>Las cuentas de ${notFiled.map((a) => a.año).join(", ")} no se han rendido.</strong> ` : ""}${sent ? `De las ${sent} que se enviaron, ${sentLate} llegaron tarde.` : ""} Pasa el ratón por una fecha para ver su plazo.</p>
        ${deadlinesTable(cuentas)}
      </section>
`
          : ""
      }
      <section class="panel" aria-labelledby="h-method">
        <h2 id="h-method">De dónde salen los datos</h2>
        <ul class="method">
          <li>Deuda viva: <a href="${esc(data.enlaces.deuda)}" rel="noopener">Ministerio de Hacienda, deuda viva de las entidades locales</a>, un fichero por año con todos los ayuntamientos (en miles de euros).</li>
          <li>Periodo medio de pago: <a href="${esc(data.enlaces.pmp)}" rel="noopener">Ministerio de Hacienda, periodo medio de pago de las administraciones públicas</a>, series trimestrales por ayuntamiento.</li>
          <li>Ingresos corrientes y población: las cuentas que el Ayuntamiento envía al Ministerio (las mismas de <a href="/presupuesto">Dinero</a>).</li>
          ${cuentas ? `<li>Cuentas anuales: <a href="${esc(cuentas.enlace)}" rel="noopener">Plataforma de Rendición de Cuentas de las Entidades Locales</a> (Tribunal de Cuentas y órganos de control externo), con el estado de cada año, las fechas de cada paso y los estados de la cuenta (remanente de tesorería, balance y resultado presupuestario).</li>` : ""}
          <li>Se actualiza cada mes; última comprobación: ${esc(data.generado.split("-").reverse().join("/"))}.</li>
        </ul>
      </section>`;

  return layout({
    title: "Deuda y pago a proveedores",
    description: `Deuda viva del ${I.ayuntamiento} desde ${rows[0]?.año ?? ""}, días que tarda en pagar a sus proveedores frente al límite legal de 30, caja y facturas pendientes, y si rinde sus cuentas a tiempo.`,
    canonical: `${origin}/deuda-y-pagos`,
    origin,
    active: "deuda",
    body
  });
}
