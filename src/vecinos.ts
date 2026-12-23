// /vecinos: the council next to the towns it chose to compare itself with
// (instancias/<slug>/vecinos/municipios.json), always per resident. Only national sources, the
// same for every town, so the comparison is like for like and costs no AI:
//   - budget and final accounts: CONPREL (vecinos/presupuestos.json, tools/vecinos/presupuestos.py);
//   - debt and supplier payment times: Ministry of Finance (vecinos/hacienda.json, tools/hacienda);
//   - tenders and minor contracts: Plataforma de Contratación (vecinos/contratos.json,
//     tools/vecinos/contratos.py). The council's own minor contracts are not published there, so
//     its row comes from its sede (the same contracts as /contratos), and says so.

import budgetData from "@instancia/presupuesto.json";
import I from "@instancia/instancia";
import type { BudgetData } from "./budget";
import { hbars } from "./charts";
import { vatOf } from "./contractChecks";
import type { MinorContract } from "./fiestas";
import { isWorks } from "./limits";
import { esc, fmt, layout, tile } from "./pages";

type Amounts = Record<string, number>;
type Town = { poblacion: number; gastos: Amounts; ingresos: Amounts; politicas: Amounts; fiestas: number };

export type VecinosPresupuestos = {
  fuente: string;
  enlace: string;
  generado: string;
  propio: string;
  municipios: Record<string, string>;
  años: Record<string, { liquidacion?: Record<string, Town>; presupuesto?: Record<string, Town> }>;
};

export type VecinosHacienda = {
  generado: string;
  enlaces: { deuda: string; pmp: string };
  municipios: Record<string, { nombre: string; deuda: { año: number; euros: number }[]; pmp: { trimestre: string; dias: number | null }[] }>;
};

export type VecinoContrato = {
  id: string;
  municipio: string;
  titulo: string;
  tipo: string | null;
  procedimiento: string | null;
  tramitacion: string | null;
  fecha: string | null;
  importe: number | null;
  ofertas: number | null;
  enlace: string | null;
};

export type VecinosContratos = {
  generado: string;
  enlaceFuente: string;
  desde: number;
  propio: string;
  municipios: Record<string, { nombre: string; nif: string }>;
  pendientes?: Record<string, string[]>;
  licitaciones: VecinoContrato[];
  menores: VecinoContrato[];
};

// The council's minor contracts of one year, from its sede (src/contracts.ts).
export type OwnMinorYear = { contratos: number; conImporte: number; cerca: number; encima: number; emergencia: number };

const LAW = "https://www.boe.es/buscar/act.php?id=BOE-A-2017-12902";
const LIMIT = { works: 40000, other: 15000 };
const NEAR = 0.9; // the last 10 % before the limit, as in /empresas/senales
const VAT = 1.21;
const PMP_LIMIT = 30;

const euros = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const eur = (n: number) => euros.format(n);
const pct = (n: number) => `${Math.round(n)} %`;
const perHab = (amount: number, pop: number) => (pop > 0 ? amount / pop : 0);
const sum = (a: Amounts | undefined, keys?: string[]) => Object.entries(a ?? {}).reduce((s, [k, v]) => s + (!keys || keys.includes(k) ? v : 0), 0);
const ordinal = (n: number) => `${n}.º`;
const dmy = (iso: string) => iso.split("-").reverse().join("/");
const isEmergency = (t: string | null | undefined) => /emergencia/i.test(t ?? "");

// A minor contract's place against its legal limit (Ley 9/2017, art. 118), on the amount without VAT.
export function limitClass(c: Pick<VecinoContrato, "tipo" | "importe">): "encima" | "cerca" | null {
  if (c.importe === null || c.importe === undefined) return null;
  const limit = /obra/i.test(c.tipo ?? "") ? LIMIT.works : LIMIT.other;
  if (c.importe >= limit) return "encima";
  return c.importe >= limit * NEAR ? "cerca" : null;
}

// The council's own minor contracts per year, with the site's rule for their amounts: the price
// without VAT where the decree gives it; otherwise the published figure against the limit plus
// VAT, the reading most favourable to the council (src/limits.ts).
export function ownMinorStats(contracts: (MinorContract & { duplicadoDe?: string })[]): Record<string, OwnMinorYear> {
  const out: Record<string, OwnMinorYear> = {};
  for (const c of contracts) {
    if (c.duplicadoDe) continue;
    const year = c.fecha?.slice(0, 4) ?? c.año ?? null;
    if (!year) continue;
    const y = (out[year] ??= { contratos: 0, conImporte: 0, cerca: 0, encima: 0, emergencia: 0 });
    y.contratos += 1;
    if (isEmergency(c.tramitacion)) y.emergencia += 1;
    if (c.importe === null || c.importe === undefined) continue;
    y.conImporte += 1;
    const limit = isWorks(c) ? LIMIT.works : LIMIT.other;
    const net = vatOf(c).importeSinIva;
    const [amount, line] = net !== null ? [net, limit] : [c.importe, limit * VAT];
    if (amount >= line) y.encima += 1;
    else if (amount >= line * NEAR) y.cerca += 1;
  }
  return out;
}

type Input = {
  presupuestos: VecinosPresupuestos;
  hacienda: VecinosHacienda;
  contratos: VecinosContratos;
  programas: Record<string, string>;
  propiosMenores: Record<string, OwnMinorYear>;
  hoy: string;
};

export function hasVecinos(p: VecinosPresupuestos | null | undefined): boolean {
  return Boolean(p && Object.keys(p.municipios ?? {}).length);
}

// The towns in order: the council first, then the neighbours by name.
function towns(p: VecinosPresupuestos): { code: string; nombre: string; own: boolean }[] {
  const others = Object.entries(p.municipios)
    .filter(([code]) => code !== p.propio)
    .sort((a, b) => a[1].localeCompare(b[1], "es"))
    .map(([code, nombre]) => ({ code, nombre, own: false }));
  return [{ code: p.propio, nombre: I.municipio, own: true }, ...others];
}

// The latest year with final accounts for the council and at least half its neighbours.
function latestYear(p: VecinosPresupuestos, kind: "liquidacion" | "presupuesto"): string | null {
  const n = Object.keys(p.municipios).length;
  return (
    Object.keys(p.años)
      .sort()
      .reverse()
      .find((y) => {
        const s = p.años[y][kind];
        return s && s[p.propio] && Object.keys(s).length - 1 >= Math.ceil(n / 2);
      }) ?? null
  );
}

// "3.º de 6, de más a menos": the council's place in a list of (code, value).
function rank(values: [string, number][], own: string): { place: number; of: number } | null {
  const sorted = values.filter(([, v]) => Number.isFinite(v)).sort((a, b) => b[1] - a[1]);
  const i = sorted.findIndex(([c]) => c === own);
  return i < 0 ? null : { place: i + 1, of: sorted.length };
}

const ownRow = (own: boolean) => (own ? ' class="own"' : "");
const rowHead = (t: { nombre: string; own: boolean }) => `<th scope="row">${esc(t.nombre)}${t.own ? ' <span class="sr-only">(este municipio)</span>' : ""}</th>`;
const scrollTable = (label: string, html: string) => `<div class="table-scroll" tabindex="0" role="region" aria-label="${esc(label)}"><table class="budget-table vecinos-table"><caption class="sr-only">${esc(label)}</caption>${html}</table></div>`;
const missing = `<td><span class="muted">sin datos</span></td>`;
const SEDE_MARK = '<sup><a href="#v-nota-sede" aria-label="Nota sobre la fuente">*</a></sup>';
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
// "2026-12" → "diciembre de 2026"; "2025" → "2025".
const periodName = (p: string) => (p.length === 7 ? `${MONTHS[Number(p.slice(5)) - 1]} de ${p.slice(0, 4)}` : p);

function moneySection(p: VecinosPresupuestos, h: VecinosHacienda, year: string, list: ReturnType<typeof towns>): string {
  const s = p.años[year].liquidacion!;
  const lastDebtYear = (code: string) => h.municipios[code]?.deuda.at(-1);
  const metrics: { key: string; label: string; title: string; value: (t: Town, code: string) => number | null }[] = [
    { key: "gasto", label: "Gasto total", title: "Todo lo que se gastó en el año (obligaciones reconocidas), por habitante", value: (t) => perHab(sum(t.gastos), t.poblacion) },
    { key: "personal", label: "Personal", title: "Sueldos y cotizaciones de la plantilla y los cargos electos (capítulo 1)", value: (t) => perHab(t.gastos["1"] ?? 0, t.poblacion) },
    { key: "inversion", label: "Inversión", title: "Obras y compras duraderas (capítulo 6)", value: (t) => perHab(t.gastos["6"] ?? 0, t.poblacion) },
    { key: "impuestos", label: "Impuestos directos", title: "IBI, vehículos, plusvalía y actividades económicas (capítulo 1 de ingresos): lo que pagan directamente vecinos y empresas", value: (t) => perHab(t.ingresos["1"] ?? 0, t.poblacion) },
    { key: "fiestas", label: "Fiestas", title: "Fiestas populares y festejos (programa 338)", value: (t) => perHab(t.fiestas, t.poblacion) },
    {
      key: "deuda",
      label: "Deuda",
      title: "Deuda viva con bancos a 31 de diciembre del último año publicado, por habitante",
      value: (t, code) => {
        const d = lastDebtYear(code);
        return d ? perHab(d.euros, t.poblacion) : null;
      }
    }
  ];
  const head = `<thead><tr><th scope="col">Municipio</th><th scope="col">Habitantes</th>${metrics.map((m) => `<th scope="col" title="${esc(m.title)}">${esc(m.label)}<span class="sr-only"> por habitante</span></th>`).join("")}</tr></thead>`;
  const body = list
    .map((t) => {
      const town = s[t.code];
      if (!town) return `<tr${ownRow(t.own)}>${rowHead(t)}<td colspan="${metrics.length + 1}"><span class="muted">No envió sus cuentas de ${year} al Ministerio</span></td></tr>`;
      return `<tr${ownRow(t.own)}>${rowHead(t)}<td>${fmt(town.poblacion)}</td>${metrics
        .map((m) => {
          const v = m.value(town, t.code);
          return v === null ? missing : `<td>${eur(v)}</td>`;
        })
        .join("")}</tr>`;
    })
    .join("");

  const spend = list.filter((t) => s[t.code]).map((t) => ({ t, v: perHab(sum(s[t.code].gastos), s[t.code].poblacion) }));
  const order = [...spend].sort((a, b) => b.v - a.v);
  const r = rank(
    spend.map(({ t, v }) => [t.code, v]),
    p.propio
  );
  const chart = hbars(
    `Gasto por habitante en ${year}`,
    order.map(({ t, v }) => ({ label: t.nombre, value: v, own: t.own, tip: `${t.nombre}: ${eur(v)} por habitante en ${year}` })),
    { format: eur, table: "" }
  );
  const debtYear = lastDebtYear(p.propio)?.año;
  return `
      <section class="panel" aria-labelledby="v-dinero">
        <h2 id="v-dinero">El dinero, por habitante</h2>
        <p>Cuentas de ${year}, el último año que han enviado al Ministerio ${I.municipio} y sus vecinos. Un pueblo más grande gasta más, así que todo se divide entre sus habitantes. ${r ? `<strong>${I.municipio} es el ${ordinal(r.place)} de ${r.of} en gasto por habitante.</strong>` : ""}</p>
        ${chart}
        ${scrollTable(`El dinero por habitante en ${year}`, head + `<tbody>${body}</tbody>`)}
        <p class="note">Euros por habitante. Gasto: lo que se comprometió a pagar en el año (obligaciones reconocidas), con sus organismos autónomos. La deuda es la de final de ${debtYear ?? "el último año publicado"} y se divide entre los habitantes de ${year}. Pasa el ratón por el título de una columna para ver qué incluye.</p>
      </section>`;
}

function areasSection(p: VecinosPresupuestos, year: string, list: ReturnType<typeof towns>, programas: Record<string, string>): string {
  const s = p.años[year].liquidacion!;
  const present = list.filter((t) => s[t.code]);
  const value = (code: string, pol: string) => perHab(s[code].politicas[pol] ?? 0, s[code].poblacion);
  // Policies that matter: on average at least 10 € per resident across the towns.
  const policies = [...new Set(present.flatMap((t) => Object.keys(s[t.code].politicas)))]
    .filter((pol) => present.reduce((a, t) => a + value(t.code, pol), 0) / present.length >= 10)
    .sort((a, b) => value(p.propio, b) - value(p.propio, a));
  if (!policies.length) return "";
  const own = present.some((t) => t.own);
  const most: string[] = [];
  const least: string[] = [];
  const rows = policies
    .map((pol) => {
      const values = present.map((t) => value(t.code, pol));
      const max = Math.max(...values);
      const r = own ? rank(present.map((t) => [t.code, value(t.code, pol)]), p.propio) : null;
      if (r && r.of > 2 && r.place === 1) most.push(pol);
      if (r && r.of > 2 && r.place === r.of) least.push(pol);
      const name = programas[pol] ?? `Política ${pol}`;
      return `<tr><th scope="row">${esc(name)}</th>${present.map((t) => {
        const v = value(t.code, pol);
        return `<td${v === max && v > 0 ? ' class="vecinos-max"' : ""}>${eur(v)}${v === max && v > 0 ? '<span class="sr-only"> (el que más)</span>' : ""}</td>`;
      }).join("")}${own ? `<td>${r ? `${ordinal(r.place)} de ${r.of}` : "—"}</td>` : ""}</tr>`;
    })
    .join("");
  const head = `<thead><tr><th scope="col">En qué</th>${present.map((t) => `<th scope="col"${t.own ? ' class="own"' : ""}>${esc(t.nombre)}</th>`).join("")}${own ? `<th scope="col">Puesto de ${esc(I.municipio)}</th>` : ""}</tr></thead>`;
  const names = (l: string[]) => l.map((pol) => `<strong>${esc((programas[pol] ?? pol).toLowerCase())}</strong>`).join(", ");
  // Where each town puts most of its money, beyond the general running of the council.
  const tops = present
    .map((t) => {
      const top = Object.entries(s[t.code].politicas)
        .filter(([pol]) => !["92", "93", "01", "94"].includes(pol))
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([pol]) => esc((programas[pol] ?? pol).toLowerCase()));
      return `<li><strong>${esc(t.nombre)}:</strong> ${top.join(", ")}.</li>`;
    })
    .join("");
  return `
      <section class="panel" aria-labelledby="v-areas">
        <h2 id="v-areas">En qué gasta más cada uno</h2>
        <p>El gasto de ${year} por áreas (las «políticas de gasto» que todos los ayuntamientos usan para clasificar su dinero), en euros por habitante. En verde, el que más gasta en cada área.${most.length ? ` ${I.municipio} es el que más gasta por habitante en ${names(most)}.` : ""}${least.length ? ` Y el que menos en ${names(least)}.` : ""}</p>
        <p>Las tres áreas con más dinero de cada uno, sin contar el funcionamiento general del Ayuntamiento ni la deuda:</p>
        <ul class="vecinos-tops">${tops}</ul>
        ${scrollTable(`Gasto por áreas y por habitante en ${year}`, head + `<tbody>${rows}</tbody>`)}
        <p class="note">Cada ayuntamiento decide en qué área anota algunos gastos: por ejemplo, unos cargan la Seguridad Social de toda la plantilla en «pensiones» y otros en cada servicio; o hacen un servicio con una empresa pública o una mancomunidad y entonces aparece como una transferencia. Una diferencia grande merece una pregunta, no una conclusión.</p>
      </section>`;
}

// Own years that are not in the Ministry's data either (src/budget.ts, Origen).
function givenYears(): string {
  const own = (budgetData as unknown as BudgetData).años;
  return Object.keys(own)
    .filter((y) => own[y].liquidacion?.origen)
    .map((y) => ` Las cuentas de ${I.municipio} de ${y} tampoco están en el Ministerio: <a href="/presupuesto/${y}">las entregó el Ayuntamiento</a> al pedírselas.`)
    .join("");
}

function trendSection(p: VecinosPresupuestos, list: ReturnType<typeof towns>, lastLiq: string): string {
  const years = Object.keys(p.años)
    .filter((y) => p.años[y].liquidacion?.[p.propio])
    .sort();
  const budgetYear = latestYear(p, "presupuesto");
  const rows = years.map((y) => ({ label: y, s: p.años[y].liquidacion! }));
  if (budgetYear && budgetYear > lastLiq) rows.push({ label: `${budgetYear} (presupuesto)`, s: p.años[budgetYear].presupuesto! });
  if (rows.length < 2) return "";
  const head = `<thead><tr><th scope="col">Año</th>${list.map((t) => `<th scope="col"${t.own ? ' class="own"' : ""}>${esc(t.nombre)}</th>`).join("")}</tr></thead>`;
  const body = rows
    .map(({ label, s }) => `<tr><th scope="row">${esc(label)}</th>${list.map((t) => (s[t.code] ? `<td>${eur(perHab(sum(s[t.code].gastos), s[t.code].poblacion))}</td>` : missing)).join("")}</tr>`)
    .join("");
  return `
      <section class="panel" aria-labelledby="v-evolucion">
        <h2 id="v-evolucion">Año a año</h2>
        <p>Gasto por habitante de cada año.${budgetYear && budgetYear > lastLiq ? ` La última fila es el presupuesto inicial de ${budgetYear}: lo que piensan gastar, no lo gastado.` : ""} Un hueco es un año en que ese ayuntamiento no envió sus cuentas al Ministerio, aunque es obligatorio.${givenYears()}</p>
        ${scrollTable("Gasto por habitante, año a año", head + `<tbody>${body}</tbody>`)}
      </section>`;
}

function debtSection(p: VecinosPresupuestos, h: VecinosHacienda, list: ReturnType<typeof towns>, popOf: (code: string) => number): string {
  const rows = list.map((t) => {
    const town = h.municipios[t.code];
    if (!town) return `<tr${ownRow(t.own)}>${rowHead(t)}<td colspan="5"><span class="muted">sin datos</span></td></tr>`;
    const debt = town.deuda.at(-1);
    const quarters = town.pmp.slice(-8);
    const reported = quarters.filter((q) => q.dias !== null);
    const last = [...town.pmp].reverse().find((q) => q.dias !== null);
    const over = reported.filter((q) => q.dias! > PMP_LIMIT).length;
    const silent = quarters.length - reported.length;
    return `<tr${ownRow(t.own)}>${rowHead(t)}${debt ? `<td>${eur(debt.euros)} <span class="muted">(${debt.año})</span></td><td>${eur(perHab(debt.euros, popOf(t.code)))}</td>` : missing + missing}${
      last ? `<td${last.dias! > PMP_LIMIT ? ' class="vecinos-bad"' : ""}>${fmt(last.dias!)} días <span class="muted">(${esc(last.trimestre.replace("-T", " T"))})</span></td>` : missing
    }<td${over ? ' class="vecinos-bad"' : ""}>${over} de ${reported.length}</td><td${silent ? ' class="vecinos-bad"' : ""}>${silent}</td></tr>`;
  });
  const debts = list.filter((t) => h.municipios[t.code]?.deuda.length).map((t) => ({ t, v: perHab(h.municipios[t.code].deuda.at(-1)!.euros, popOf(t.code)) }));
  const noDebt = debts.filter((d) => d.v === 0).map((d) => d.t.nombre);
  return `
      <section class="panel" aria-labelledby="v-deuda">
        <h2 id="v-deuda">Deuda y pago a proveedores</h2>
        <p>Lo que cada ayuntamiento debe a los bancos y cuánto tarda en pagar sus facturas, según el Ministerio de Hacienda. La ley pide pagar en ${PMP_LIMIT} días como máximo y comunicar el dato cada trimestre.${noDebt.length ? ` Sin deuda con bancos: ${esc(noDebt.join(", "))}.` : ""}</p>
        ${scrollTable("Deuda y periodo medio de pago", `<thead><tr><th scope="col">Municipio</th><th scope="col">Deuda</th><th scope="col">Deuda por habitante</th><th scope="col">Días en pagar (último dato)</th><th scope="col">Trimestres por encima de ${PMP_LIMIT} días (últimos dos años)</th><th scope="col">Trimestres sin comunicar (últimos dos años)</th></tr></thead><tbody>${rows.join("")}</tbody>`)}
        <p class="note">Más detalle de ${esc(I.municipio)} en <a href="/deuda-y-pagos">Deuda y pagos</a>.</p>
      </section>`;
}

type YearContracts = {
  licitaciones: number;
  unaOferta: number;
  conOfertas: number;
  negociado: number;
  emergencia: number;
  emergenciaSede: number; // of those, the council's minor contracts marked so in its sede notices
  menores: number | null;
  menoresImporte: number;
  cerca: number;
  encima: number;
  conImporte: number;
  fuenteMenores: "plataforma" | "sede";
};

function contractsSection(c: VecinosContratos, list: ReturnType<typeof towns>, popOf: (code: string) => number, own: Record<string, OwnMinorYear>, hoy: string): string {
  const currentYear = Number(hoy.slice(0, 4));
  const years: number[] = [];
  for (let y = currentYear; y >= c.desde; y--) years.push(y);
  const inYear = (x: VecinoContrato, y: number) => x.fecha?.startsWith(String(y));

  const stats = (code: string, y: number): YearContracts => {
    const tenders = c.licitaciones.filter((x) => x.municipio === code && inYear(x, y));
    const minors = c.menores.filter((x) => x.municipio === code && inYear(x, y));
    const withOffers = tenders.filter((x) => x.ofertas !== null);
    const base = {
      licitaciones: tenders.length,
      unaOferta: withOffers.filter((x) => x.ofertas === 1).length,
      conOfertas: withOffers.length,
      negociado: tenders.filter((x) => /negociado sin publicidad/i.test(x.procedimiento ?? "")).length,
      emergencia: tenders.filter((x) => isEmergency(x.tramitacion)).length + minors.filter((x) => isEmergency(x.tramitacion)).length
    };
    const ownYear = own[String(y)];
    // The council publishes its minor contracts on its sede, not on the Plataforma.
    if (code === c.propio && !minors.length && ownYear) {
      return { ...base, emergencia: base.emergencia + ownYear.emergencia, emergenciaSede: ownYear.emergencia, menores: ownYear.contratos, menoresImporte: 0, cerca: ownYear.cerca, encima: ownYear.encima, conImporte: ownYear.conImporte, fuenteMenores: "sede" };
    }
    const priced = minors.filter((x) => x.importe !== null);
    return {
      ...base,
      emergenciaSede: 0,
      menores: minors.length || null,
      menoresImporte: priced.reduce((a, x) => a + x.importe!, 0),
      cerca: minors.filter((x) => limitClass(x) === "cerca").length,
      encima: minors.filter((x) => limitClass(x) === "encima").length,
      conImporte: priced.length,
      fuenteMenores: "plataforma"
    };
  };

  // Years with a PLACSP file still to read: their figures are not complete yet.
  const pendingYears = (ds: string) => new Set((c.pendientes?.[ds] ?? []).map((p) => Number(p.slice(0, 4))));
  const pendingTenders = pendingYears("643");
  const pendingMinors = pendingYears("1143");
  const table = (y: number) => {
    const partial = y === currentYear ? ` (hasta el ${dmy(c.generado)})` : "";
    if (pendingTenders.has(y) && pendingMinors.has(y) && !c.licitaciones.some((x) => inYear(x, y)) && !c.menores.some((x) => inYear(x, y)))
      return `<p class="muted">Los ficheros de ${y} de la Plataforma aún no se han leído: se leen poco a poco, cada semana.</p>`;
    const rows = list
      .map((t) => {
        const s = stats(t.code, y);
        const pop = popOf(t.code);
        const minors =
          s.menores === null
            ? `<td colspan="3"><span class="muted">${pendingMinors.has(y) ? "Aún no se han leído los de este año" : "No publica sus contratos menores en la Plataforma"}</span></td>`
            : // The council's count (every notice on its sede, small ones too) is not set against its residents:
              // the neighbours upload mostly their larger contracts to the Plataforma.
              `<td>${fmt(s.menores)}${s.fuenteMenores === "sede" ? `${SEDE_MARK}<br><span class="muted">todos, también los pequeños</span>` : `<br><span class="muted">${(pop ? (1000 * s.menores) / pop : 0).toLocaleString("es-ES", { maximumFractionDigits: 1 })} por 1.000 hab.</span>`}</td>${
                s.fuenteMenores === "sede" ? `<td><span class="muted">${s.conImporte ? `solo ${fmt(s.conImporte)} con importe` : "no publica el importe"}</span></td>` : `<td>${eur(perHab(s.menoresImporte, pop))}</td>`
              }<td${s.cerca + s.encima ? ' class="vecinos-bad"' : ""}>${s.conImporte ? `${fmt(s.cerca + s.encima)}${s.encima ? ` <span class="muted">(${fmt(s.encima)} por encima)</span>` : ""}` : '<span class="muted">sin importes</span>'}</td>`;
        return `<tr${ownRow(t.own)}>${rowHead(t)}<td>${fmt(s.licitaciones)}</td><td>${s.conOfertas ? `${fmt(s.unaOferta)} <span class="muted">(${pct((100 * s.unaOferta) / s.conOfertas)})</span>` : "—"}</td><td>${fmt(s.negociado)}</td><td${s.emergencia ? ' class="vecinos-bad"' : ""}>${fmt(s.emergencia)}${s.emergenciaSede ? SEDE_MARK : ""}</td>${minors}</tr>`;
      })
      .join("");
    const head = `<thead><tr><th scope="col">Municipio</th><th scope="col">Licitaciones adjudicadas</th><th scope="col">Con una sola oferta</th><th scope="col">Negociado sin publicidad</th><th scope="col">Por emergencia</th><th scope="col">Contratos menores</th><th scope="col">Importe de los menores por habitante</th><th scope="col">Menores junto al límite legal o por encima</th></tr></thead>`;
    return scrollTable(`Contratos de ${y}${partial}`, head + `<tbody>${rows}</tbody>`);
  };

  // The neighbours' minor contracts at or near the limit, each with its link.
  const flagged = c.menores
    .filter((x) => x.municipio !== c.propio && limitClass(x) && x.fecha && Number(x.fecha.slice(0, 4)) >= c.desde)
    .sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? ""));
  const byTown = list
    .filter((t) => !t.own)
    .map((t) => ({ t, items: flagged.filter((x) => x.municipio === t.code) }))
    .filter((g) => g.items.length);
  const lists = byTown
    .map(
      ({ t, items }) =>
        `<details><summary>${esc(t.nombre)}: ${fmt(items.length)} ${items.length === 1 ? "contrato" : "contratos"}</summary><ul class="vecinos-lista">${items
          .map(
            (x) =>
              `<li>${x.enlace ? `<a href="${esc(x.enlace)}" rel="noopener">${esc(x.titulo)}</a>` : esc(x.titulo)} <span class="muted">· ${dmy(x.fecha!)} · ${esc(x.tipo ?? "")} · ${eur(x.importe!)} sin IVA${limitClass(x) === "encima" ? " · <strong>por encima del límite</strong>" : ""}</span></li>`
          )
          .join("")}</ul></details>`
    )
    .join("");
  const pending = [...new Set(Object.values(c.pendientes ?? {}).flat())].sort().map(periodName);
  const neighbourEmergencies = c.menores.some((x) => x.municipio !== c.propio && isEmergency(x.tramitacion));
  return `
      <section class="panel" aria-labelledby="v-contratos">
        <h2 id="v-contratos">Contratos</h2>
        <p>Cómo contrata cada ayuntamiento, según lo que publica en la Plataforma de Contratación del Sector Público. Una <strong>licitación</strong> es un concurso abierto a varias empresas; un <strong>contrato menor</strong> se da directamente, sin concurso, y por eso la ley lo limita a menos de 15.000 € (40.000 € en obras), sin IVA (<a href="${LAW}" rel="noopener">Ley 9/2017, art. 118</a>). Se cuentan como «junto al límite» los que llegan al 90 % o lo pasan: no son ilegales por sí mismos, pero un contrato que roza el límite merece una mirada. La tramitación <strong>por emergencia</strong> permite contratar sin expediente previo ante una catástrofe o un peligro grave (art. 120).</p>
        ${years.map((y, i) => (i === 0 ? `<h3>${y}${y === currentYear ? ", hasta ahora" : ""}</h3>${table(y)}` : `<details${i === 1 ? " open" : ""}><summary>${y}</summary>${table(y)}</details>`)).join("")}
        <p class="note" id="v-nota-sede"><sup>*</sup> ${esc(I.municipio)} no publica sus contratos menores en la Plataforma de Contratación: su fila sale de los anuncios de su sede electrónica, los mismos de <a href="/contratos">Contratos</a>. Desde 2024 esos anuncios no dicen el importe, aunque la ley obliga a publicarlo (art. 63.4), así que no se puede saber cuántos rozan el límite. Ahí están todos, también los pequeños, mientras que los vecinos suben a la Plataforma sobre todo los más grandes: el número de contratos no se puede comparar. Sus emergencias incluyen los contratos menores que sus anuncios marcan así${neighbourEmergencies ? "" : "; en la Plataforma, ningún contrato menor de los vecinos está marcado como de emergencia, y no se puede saber si es que no los hubo o que no lo indican"}.</p>
        <p class="note">Un ayuntamiento con pocos contratos menores puede contratar menos o publicar menos: la Plataforma solo tiene lo que cada uno sube. Las licitaciones se cuentan en el año de su adjudicación; una licitación por lotes cuenta una vez.${pending.length ? ` Aún quedan por leer algunos ficheros de la Plataforma (${esc(pending.join(", "))}): se leen poco a poco, cada semana.` : ""}</p>
        ${lists ? `<h3>Los contratos menores de los vecinos junto al límite</h3>${lists}` : ""}
      </section>`;
}

export function renderVecinosPage(origin: string, input: Input): string {
  const { presupuestos: p, hacienda: h, contratos: c, programas, propiosMenores, hoy } = input;
  const list = towns(p);
  const year = latestYear(p, "liquidacion");
  // Residents: those of the latest final accounts (or budget) of each town.
  const popOf = (code: string) => {
    for (const y of Object.keys(p.años).sort().reverse()) {
      const t = p.años[y].liquidacion?.[code] ?? p.años[y].presupuesto?.[code];
      if (t?.poblacion) return t.poblacion;
    }
    return 0;
  };
  const names = list.filter((t) => !t.own).map((t) => t.nombre);
  const nameList = names.length > 1 ? `${names.slice(0, -1).join(", ")} y ${names.at(-1)}` : names.join("");

  // Headline tiles: the council's place among its neighbours.
  const tiles: string[] = [];
  if (year) {
    const s = p.años[year].liquidacion!;
    const spend = (code: string) => perHab(sum(s[code].gastos), s[code].poblacion);
    const present = Object.keys(s);
    const r = rank(present.map((code) => [code, spend(code)]), p.propio);
    const avg = present.filter((code) => code !== p.propio).reduce((a, code) => a + spend(code), 0) / Math.max(1, present.length - 1);
    if (r) tiles.push(tile(`${ordinal(r.place)} de ${r.of}`, `en gasto por habitante (${year})`, "#v-dinero", `${eur(spend(p.propio))} frente a ${eur(avg)} de media de los vecinos`));
    const inv = (code: string) => perHab(s[code].gastos["6"] ?? 0, s[code].poblacion);
    const ri = rank(present.map((code) => [code, inv(code)]), p.propio);
    if (ri) tiles.push(tile(`${ordinal(ri.place)} de ${ri.of}`, `en inversión por habitante (${year})`, "#v-dinero", `${eur(inv(p.propio))} por habitante`));
  }
  const ownPmp = [...(h.municipios[p.propio]?.pmp ?? [])].reverse().find((q) => q.dias !== null);
  if (ownPmp) {
    const others = list.filter((t) => !t.own).map((t) => [...(h.municipios[t.code]?.pmp ?? [])].reverse().find((q) => q.dias !== null)?.dias).filter((d): d is number => d !== null && d !== undefined);
    const faster = others.filter((d) => d > ownPmp.dias!).length;
    tiles.push(tile(`${fmt(ownPmp.dias!)} días`, `en pagar una factura (${ownPmp.trimestre.replace("-T", " T")})`, "#v-deuda", `${faster} de ${others.length} vecinos tardan más`));
  }

  const body = `
      <section class="intro">
        <p class="eyebrow">${esc(I.ayuntamiento)} · comparado con sus vecinos</p>
        <h1>${esc(I.municipio)} y sus vecinos</h1>
        <p class="lede">Cómo gasta, cuánto debe, cuánto tarda en pagar y cómo contrata ${esc(I.municipio)} al lado de ${esc(nameList)}. Siempre por habitante, para comparar pueblos de distinto tamaño, y con los mismos datos oficiales para todos.</p>
        ${tiles.length ? `<div class="tiles">${tiles.join("")}</div>` : ""}
      </section>
      ${year ? moneySection(p, h, year, list) + areasSection(p, year, list, programas) + trendSection(p, list, year) : `<section class="panel"><p>Aún no hay cuentas de los vecinos: se leen cada mes del Ministerio de Hacienda.</p></section>`}
      ${debtSection(p, h, list, popOf)}
      ${contractsSection(c, list, popOf, propiosMenores, hoy)}
      <section class="panel" aria-labelledby="v-metodo">
        <h2 id="v-metodo">De dónde salen los datos</h2>
        <ul class="method">
          <li>Presupuestos y cuentas: <a href="${esc(p.enlace)}" rel="noopener">CONPREL, Ministerio de Hacienda</a>, lo que cada ayuntamiento comunica cada año (con sus organismos autónomos). Habitantes: los que usa el Ministerio ese año.</li>
          <li>Deuda viva y periodo medio de pago: <a href="${esc(h.enlaces.deuda)}" rel="noopener">deuda viva</a> y <a href="${esc(h.enlaces.pmp)}" rel="noopener">periodo medio de pago</a> del Ministerio de Hacienda.</li>
          <li>Licitaciones y contratos menores: <a href="${esc(c.enlaceFuente)}" rel="noopener">datos abiertos de la Plataforma de Contratación del Sector Público</a>, buscando cada ayuntamiento por su NIF.</li>
          <li>De los vecinos solo se leen estas cifras, con reglas fijas y sin IA: no se descargan sus actas ni sus anuncios. Los vecinos los elige cada web en <a href="https://github.com/Gines-City/TransparenciaCiudadana/blob/main/instancias/${esc(I.slug)}/vecinos/municipios.json" rel="noopener">un fichero</a>. Todas las cifras, en datos abiertos: <a href="/api/vecinos">/api/vecinos</a>.</li>
          <li>Se actualiza cada mes (cuentas, deuda y pagos) y cada semana (contratos). Última lectura de contratos: ${esc(dmy(c.generado))}.</li>
        </ul>
      </section>`;

  return layout({
    title: `${I.municipio} y sus vecinos`,
    description: `${I.municipio} comparado con ${nameList}: gasto, inversión, impuestos y fiestas por habitante, en qué gasta más cada uno, deuda, días en pagar y contratos (emergencias y contratos menores junto al límite legal).`,
    canonical: `${origin}/vecinos`,
    origin,
    active: "vecinos",
    body
  });
}

// The page's figures as data (/api/vecinos): the three source files together.
export function vecinosJson(p: VecinosPresupuestos, h: VecinosHacienda, c: VecinosContratos): unknown {
  return { presupuestos: p, hacienda: h, contratos: { ...c, leidos: undefined } };
}
