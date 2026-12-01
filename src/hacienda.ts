// /deuda-y-pagos: the council's outstanding debt and how fast it pays its suppliers, from the
// Ministry of Finance (instancias/<slug>/hacienda.json, built monthly by tools/hacienda/build.py).
// Debt is set against the council's current revenue (presupuesto.json) and its population;
// payment times against the 30-day legal limit and the median of the comparison towns.

import I from "@instancia/instancia";
import { type BudgetData } from "./budget";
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

export function renderHaciendaPage(origin: string, data: HaciendaData, budget: BudgetData): string {
  const rows = years(data, budget);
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
        <p class="note">Para comparar: la mediana de ${esc(data.comparacion.charAt(0).toLowerCase() + data.comparacion.slice(1))}, trimestre a trimestre, en «Ver datos por trimestre».</p>
      </section>

      <section class="panel" aria-labelledby="h-method">
        <h2 id="h-method">De dónde salen los datos</h2>
        <ul class="method">
          <li>Deuda viva: <a href="${esc(data.enlaces.deuda)}" rel="noopener">Ministerio de Hacienda, deuda viva de las entidades locales</a>, un fichero por año con todos los ayuntamientos (en miles de euros).</li>
          <li>Periodo medio de pago: <a href="${esc(data.enlaces.pmp)}" rel="noopener">Ministerio de Hacienda, periodo medio de pago de las administraciones públicas</a>, series trimestrales por ayuntamiento.</li>
          <li>Ingresos corrientes y población: las cuentas que el Ayuntamiento envía al Ministerio (las mismas de <a href="/presupuesto">Dinero</a>).</li>
          <li>Se actualiza cada mes; última comprobación: ${esc(data.generado.split("-").reverse().join("/"))}.</li>
        </ul>
      </section>`;

  return layout({
    title: "Deuda y pago a proveedores",
    description: `Deuda viva del ${I.ayuntamiento} desde ${rows[0]?.año ?? ""} y días que tarda en pagar a sus proveedores, frente al límite legal de 30 días.`,
    canonical: `${origin}/deuda-y-pagos`,
    origin,
    active: "deuda",
    body
  });
}
