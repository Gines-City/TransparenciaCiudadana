// The counters at the top of /curiosidades, like a factory's "N días sin accidentes" sign: days
// since the last emergency contract, days late of the budget or the ordinary Pleno, quarters in
// a row paying suppliers on time. Each one is computed when the page is asked for, from what the
// site already holds (minor contracts, Pleno minutes and calls on the board, the accounts and
// payment times from the Ministry); no AI, no review. A counter that the data cannot support
// says so instead of showing a number.

import { buildCompanies } from "./companies";
import { daysBetween, plenoCalls } from "./deadlines";
import type { MinorContract } from "./fiestas";
import type { CuentasData, HaciendaData } from "./hacienda";
import { isWorks, LIMIT_SERVICES, LIMIT_WORKS, NEAR } from "./limits";
import { esc } from "./pages";
import type { Sesion } from "./pleno";
import type { BoardEntry } from "./worker";

export type Contador = {
  id: string;
  antes: string; // "Llevamos", "Han pasado"…
  numero: number | null; // null: the data cannot support a number
  despues: string; // "días sin un contrato de emergencia"
  estado: "ok" | "tarde" | "sin-datos";
  detalle: string; // HTML
  enlace: { href: string; texto: string } | null;
  fuente: string; // HTML: where the dates come from and how fresh they are
};

export type ContadoresInput = {
  contratos: MinorContract[];
  sesiones: Pick<Sesion, "fecha" | "tipo" | "puntos">[];
  anuncios: BoardEntry[];
  cuentas: CuentasData;
  hacienda: HaciendaData;
  poblacion: number | null;
  hoy: string; // ISO date, Madrid
};

const dmy = (iso: string) => iso.split("-").reverse().join("/");
const dias = (n: number) => `${n.toLocaleString("es-ES")} ${n === 1 ? "día" : "días"}`;
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const mesAño = (iso: string) => `${MESES[Number(iso.slice(5, 7)) - 1]} de ${iso.slice(0, 4)}`;
// A delay in days while short, in months and years when long: "6 días", "1 año y 1 mes".
function retraso(d: number): string {
  if (d <= 60) return dias(d);
  const months = Math.round(d / 30.44);
  const y = Math.floor(months / 12);
  const m = months % 12;
  return `${y ? `${y} ${y === 1 ? "año" : "años"}${m ? " y " : ""}` : ""}${m ? `${m} ${m === 1 ? "mes" : "meses"}` : ""}`;
}
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const isoDmy = (d: string) => (/^\d\d\/\d\d\/\d{4}$/.test(d) ? `${d.slice(6)}-${d.slice(3, 5)}-${d.slice(0, 2)}` : null);
const short = (s: string, n = 110) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const LAW_CONTRACTS = "https://www.boe.es/eli/es/l/2017/11/08/9";
const LAW_LOCAL = "https://www.boe.es/buscar/act.php?id=BOE-A-1985-5392";
const LAW_HACIENDAS = "https://www.boe.es/buscar/act.php?id=BOE-A-2004-4214";

/** The last day of the month `months` after the month of `iso`. */
function endOfMonthAfter(iso: string, months: number): string {
  const [y, m] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + months + 1, 0)).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------------------------
// 1. Emergency contracts

export function emergencias(contratos: MinorContract[], hoy: string): Contador {
  const list = contratos.filter((c) => c.fecha && /emergencia/i.test(c.tramitacion ?? "")).sort((a, b) => a.fecha!.localeCompare(b.fecha!));
  const last = list[list.length - 1];
  if (!last) return { id: "emergencia", antes: "Llevamos", numero: null, despues: "días sin un contrato por emergencia", estado: "sin-datos", detalle: "<p>No hay ningún contrato menor publicado como de emergencia.</p>", enlace: null, fuente: "" };
  // The longest wait between two of them, and the one running now.
  let record = 0;
  for (let i = 1; i < list.length; i++) record = Math.max(record, daysBetween(list[i - 1].fecha!, list[i].fecha!));
  const now = daysBetween(last.fecha!, hoy);
  const year = hoy.slice(0, 4);
  // Only the notices that say how a contract was processed can say it was an emergency.
  const since = contratos.map((c) => (c.tramitacion ? c.fecha : null)).filter((d): d is string => Boolean(d)).sort()[0] ?? list[0].fecha!;
  const thisYear = list.filter((c) => c.fecha!.startsWith(year)).length;
  return {
    id: "emergencia",
    antes: "Llevamos",
    numero: now,
    despues: "días sin un contrato por emergencia",
    estado: "ok",
    detalle: `<p>El último, del ${dmy(last.fecha!)}: «${esc(short(last.titulo))}».</p>
      <p>${thisYear} en ${year} y ${list.length} desde ${mesAño(since)}, cuando los anuncios empezaron a decir cómo se tramita cada contrato. Récord sin ninguno: ${dias(Math.max(record, now))}${now >= record ? " (el de ahora)" : ""}.</p>
      <p class="muted">La tramitación de emergencia permite contratar sin expediente previo cuando hay un peligro o una catástrofe (<a href="${LAW_CONTRACTS}" rel="noopener">Ley 9/2017, art. 120</a>). El anuncio no dice cuál fue el motivo.</p>`,
    enlace: { href: last.url, texto: "Ver el último" },
    fuente: "Contratos menores del perfil del contratante."
  };
}

// ---------------------------------------------------------------------------------------------
// 3. A minor contract close to (or above) the limit

export function cercaDelLimite(contratos: MinorContract[], hoy: string): Contador {
  const priced = contratos.filter((c) => c.fecha && c.importe !== null && c.importe !== undefined).sort((a, b) => a.fecha!.localeCompare(b.fecha!));
  const limit = (c: MinorContract) => (isWorks(c) ? LIMIT_WORKS : LIMIT_SERVICES);
  const near = priced.filter((c) => c.importe! >= limit(c) * NEAR);
  const last = near[near.length - 1];
  // Some notices give only the year: they still say when amounts stopped being published.
  const lastPriced = contratos
    .filter((c) => c.importe !== null && c.importe !== undefined)
    .map((c) => c.fecha ?? c.año ?? "")
    .filter(Boolean)
    .sort()
    .pop();
  const lastPricedDay = lastPriced && lastPriced.length === 4 ? `${lastPriced}-12-31` : lastPriced;
  const base = { id: "limite", antes: "Llevamos", despues: "días sin un contrato menor junto al límite legal", enlace: { href: "/empresas/senales", texto: "Ver los importes" }, fuente: "Contratos menores con importe publicado." };
  // No amount published for a year: counting would measure the silence, not the contracts.
  if (!lastPricedDay || daysBetween(lastPricedDay, hoy) > 365) {
    return {
      ...base,
      numero: null,
      estado: "sin-datos",
      detalle: `<p><strong>No se puede contar.</strong> ${lastPriced ? `El último contrato menor con importe publicado es de ${lastPriced.length === 4 ? lastPriced : mesAño(lastPriced)}; desde entonces` : "Hasta ahora"}, los anuncios no dicen el importe, aunque la ley obliga a publicarlo (<a href="${LAW_CONTRACTS}" rel="noopener">Ley 9/2017, art. 63.4</a>).</p>
        ${last ? `<p>El último con importe a menos de un 10 % del límite, o por encima: ${dmy(last.fecha!)}, «${esc(short(last.titulo))}».</p>` : ""}`
    };
  }
  if (!last) return { ...base, numero: priced.length ? daysBetween(priced[0].fecha!, hoy) : null, estado: "ok", detalle: "<p>Ningún contrato con importe publicado ha quedado a menos de un 10 % del límite.</p>" };
  return {
    ...base,
    numero: daysBetween(last.fecha!, hoy),
    estado: "ok",
    detalle: `<p>El último, del ${dmy(last.fecha!)}: «${esc(short(last.titulo))}». Un contrato menor debe valer menos de 15.000 € en servicios y suministros y de 40.000 € en obras, sin IVA; se cuentan los que llegan al 90 % o lo pasan.</p>`
  };
}

// ---------------------------------------------------------------------------------------------
// 4. Three or more minor contracts to the same company within 30 days

const WINDOW = 30;
const IN_A_ROW = 3;

export function cadenas(contratos: MinorContract[], hoy: string): Contador {
  const { companies } = buildCompanies(contratos);
  // The day a company reached its third contract in 30 days: the day the sign resets.
  let last: { slug: string; name: string; dates: string[] } | null = null;
  let count = 0;
  for (const co of companies) {
    const dates = co.contracts.map((c) => c.fecha).filter((d): d is string => Boolean(d)).sort();
    let from = 0;
    let inChain = false;
    for (let i = 0; i < dates.length; i++) {
      while (daysBetween(dates[from], dates[i]) > WINDOW) from += 1;
      if (i - from + 1 >= IN_A_ROW) {
        if (!inChain) count += 1;
        inChain = true;
        if (!last || dates[i] > last.dates[last.dates.length - 1]) last = { slug: co.slug, name: co.name, dates: dates.slice(from, i + 1) };
      } else inChain = false;
    }
  }
  const base = { id: "cadena", antes: "Llevamos", despues: `días sin que una empresa reciba ${IN_A_ROW} contratos menores en ${WINDOW} días`, fuente: "Contratos menores del perfil del contratante; una misma empresa se reconoce por su nombre y su CIF." };
  if (!last) return { ...base, numero: null, estado: "sin-datos", detalle: "<p>No ha pasado nunca en los contratos publicados.</p>", enlace: null };
  const end = last.dates[last.dates.length - 1];
  return {
    ...base,
    numero: daysBetween(end, hoy),
    estado: "ok",
    detalle: `<p>La última vez: ${esc(last.name)}, ${last.dates.length} contratos entre el ${dmy(last.dates[0])} y el ${dmy(end)}. Ha pasado ${count} ${count === 1 ? "vez" : "veces"} en los contratos publicados.</p>
      <p class="muted">Puede ser legal: la ley prohíbe dividir un contrato para no pasar del límite (<a href="${LAW_CONTRACTS}" rel="noopener">art. 99.2</a>), no contratar varias veces a la misma empresa.</p>`,
    enlace: { href: `/empresas/${last.slug}`, texto: "Ver la empresa" }
  };
}

// ---------------------------------------------------------------------------------------------
// 7. The general budget

type Aprobacion = { año: number; fecha: string; tipo: "definitiva" | "inicial"; fuente: string };

/** Approvals of the general budget per year: the Ministry's date, else the Pleno's or the board's. */
export function aprobacionesPresupuesto(input: Pick<ContadoresInput, "cuentas" | "sesiones" | "anuncios">): Map<number, Aprobacion> {
  const out = new Map<number, Aprobacion>();
  const keep = (a: Aprobacion) => {
    const had = out.get(a.año);
    // Definitive beats initial; within a kind, the earliest date.
    if (!had || (had.tipo === "inicial" && a.tipo === "definitiva") || (had.tipo === a.tipo && a.fecha < had.fecha)) out.set(a.año, a);
  };
  // "Aprobación inicial del Presupuesto General ejercicio 2026": the first year after the words.
  const BUDGET = /aprobacion (inicial |definitiva )?del presupuesto (general|municipal)\b[^.]*?\b(20\d\d)\b/;
  for (const s of input.sesiones) {
    if (!s.fecha) continue;
    for (const p of s.puntos) {
      const m = BUDGET.exec(fold(p.titulo));
      if (m && p.resultado === "aprobado") keep({ año: Number(m[3]), fecha: s.fecha, tipo: m[1]?.startsWith("definitiva") ? "definitiva" : "inicial", fuente: "el Pleno" });
    }
  }
  for (const e of input.anuncios) {
    const m = /aprobacion definitiva del presupuesto (?:general|municipal)\b[^.]*?\b(20\d\d)\b/.exec(fold(`${e.titulo ?? ""} ${e.procedimiento} ${e.resumen}`));
    const fecha = isoDmy(e.fechaPublicacion);
    if (m && fecha) keep({ año: Number(m[1]), fecha, tipo: "definitiva", fuente: "el tablón" });
  }
  for (const a of input.cuentas.años) if (a.fechas.presupuesto) keep({ año: a.año, fecha: a.fechas.presupuesto, tipo: "definitiva", fuente: "Hacienda" });
  return out;
}

export function presupuesto(input: ContadoresInput): Contador {
  const year = Number(input.hoy.slice(0, 4));
  const aprob = aprobacionesPresupuesto(input);
  const due = (y: number) => `${y - 1}-12-31`;
  const late = (a: Aprobacion) => daysBetween(due(a.año), a.fecha);
  const describe = (a: Aprobacion) =>
    `El de ${a.año} se aprobó${a.tipo === "inicial" ? " inicialmente" : ""} el ${dmy(a.fecha)} (según ${a.fuente}), ${late(a) > 0 ? `<strong>${retraso(late(a))} después del plazo</strong>` : "a tiempo"}.`;
  const law = `<p class="muted">El presupuesto de cada año debe estar aprobado antes del 31 de diciembre del anterior (<a href="${LAW_HACIENDAS}" rel="noopener">Ley de Haciendas Locales, art. 169.2</a>). Mientras no lo está, sigue en vigor el del año anterior, prorrogado.</p>`;
  const base = { id: "presupuesto", enlace: { href: "/presupuesto", texto: "Ver el presupuesto" }, fuente: "Fechas de Hacienda (rendición de cuentas), de las actas del Pleno y del tablón." };
  const current = aprob.get(year);
  if (!current) {
    const prev = aprob.get(year - 1);
    return {
      ...base,
      antes: "El Presupuesto General de este año lleva",
      numero: daysBetween(due(year), input.hoy),
      despues: "días de retraso",
      estado: "tarde",
      detalle: `<p>El de ${year} debía aprobarse antes del ${dmy(due(year))} y no consta aprobado.${prev ? ` ${describe(prev)}` : ""}</p>${law}`
    };
  }
  const next = aprob.get(year + 1);
  const latest = next ?? current;
  const left = daysBetween(input.hoy, due(year + 1));
  return {
    ...base,
    antes: "Han pasado",
    numero: daysBetween(latest.fecha, input.hoy),
    despues: "días desde que se aprobó el último presupuesto",
    estado: late(latest) > 0 ? "tarde" : "ok",
    detalle: `<p>${describe(current)}${next ? ` ${describe(next)}` : ` El de ${year + 1} debe aprobarse antes del ${dmy(due(year + 1))}: ${left > 0 ? `quedan ${dias(left)}` : "es hoy"}.`}</p>
      ${current.tipo === "inicial" ? `<p class="muted">La aprobación inicial se expone al público 15 días; si nadie reclama, queda aprobado sin otro Pleno.</p>` : ""}${law}`
  };
}

// ---------------------------------------------------------------------------------------------
// 8. The ordinary Pleno

export function plenoOrdinario(input: ContadoresInput): Contador {
  // Art. 46.2.a of the Ley de Bases de Régimen Local, by population.
  const pop = input.poblacion ?? 0;
  const months = pop > 20000 ? 1 : pop > 5000 ? 2 : 3;
  const every = months === 1 ? "uno al mes" : months === 2 ? "uno cada dos meses" : "uno cada tres meses";
  const band = months === 1 ? "de más de 20.000 habitantes" : months === 2 ? "de 5.001 a 20.000 habitantes" : "de hasta 5.000 habitantes";
  const ordinary = (s: string) => /ordinari/.test(s) && !/extraordinari/.test(s);
  const calls = plenoCalls(input.anuncios, input.hoy).filter((c) => ordinary(fold(`${c.entry.titulo ?? ""} ${c.entry.procedimiento} ${c.entry.resumen}`)));
  const held = [
    ...input.sesiones.filter((s) => s.tipo === "ordinaria" && s.fecha && s.fecha <= input.hoy).map((s) => ({ fecha: s.fecha! })),
    ...calls.filter((c) => c.date <= input.hoy).map((c) => ({ fecha: c.date }))
  ].sort((a, b) => b.fecha.localeCompare(a.fecha));
  const upcoming = calls.filter((c) => c.date > input.hoy).sort((a, b) => a.date.localeCompare(b.date))[0];
  const last = held[0];
  const law = `<p class="muted">La ley pide ${every} en los municipios ${band} (<a href="${LAW_LOCAL}" rel="noopener">Ley de Bases de Régimen Local, art. 46.2.a</a>). Se cuentan las actas y las convocatorias publicadas en el tablón: si un Pleno se celebró y aún no se ha publicado, aquí no aparece.</p>`;
  const base = { id: "pleno", enlace: { href: "/pleno", texto: "Ver los plenos" }, fuente: "Actas del Pleno y convocatorias del tablón." };
  if (!last) return { ...base, antes: "Llevamos", numero: null, despues: "días sin Pleno ordinario", estado: "sin-datos", detalle: `<p>No hay ningún Pleno ordinario publicado.</p>${law}` };
  const due = endOfMonthAfter(last.fecha, months);
  const overdue = input.hoy > due && !upcoming;
  if (overdue) {
    return {
      ...base,
      antes: "El Pleno ordinario lleva",
      numero: daysBetween(due, input.hoy),
      despues: "días de retraso",
      estado: "tarde",
      detalle: `<p>El último fue el ${dmy(last.fecha)}; el siguiente tocaba como tarde el ${dmy(due)} y no hay ninguno convocado.</p>${law}`
    };
  }
  return {
    ...base,
    antes: "Han pasado",
    numero: daysBetween(last.fecha, input.hoy),
    despues: "días desde el último Pleno ordinario",
    estado: "ok",
    detalle: `<p>El último fue el ${dmy(last.fecha)}. ${upcoming ? `El siguiente está convocado para el ${dmy(upcoming.date)}${upcoming.time ? ` a las ${esc(upcoming.time)}` : ""}.` : `El siguiente debe celebrarse antes del ${dmy(due)}.`}</p>${law}`
  };
}

// ---------------------------------------------------------------------------------------------
// 10. The annual accounts (Cuenta General) sent to the Tribunal de Cuentas

export function cuentaGeneral(input: ContadoresInput): Contador {
  const due = (y: number) => `${y + 1}-10-15`;
  const year = Number(input.hoy.slice(0, 4));
  // The latest year whose deadline has passed.
  const y = input.hoy >= due(year - 1) ? year - 1 : year - 2;
  const byYear = new Map(input.cuentas.años.map((a) => [a.año, a]));
  const chip = (a: number) => {
    const sent = byYear.get(a)?.fechas.envio;
    if (!sent) return `<li class="ct-mal">${a}: no enviada</li>`;
    const d = daysBetween(due(a), sent);
    return `<li class="${d > 0 ? "ct-mal" : "ct-bien"}">${a}: ${d > 0 ? `${retraso(d)} tarde` : "a tiempo"}</li>`;
  };
  const history = `<ul class="ct-historial" aria-label="Años anteriores">${[y - 3, y - 2, y - 1, y].filter((a) => byYear.has(a)).map(chip).join("")}</ul>`;
  const law = `<p class="muted">La Cuenta General de cada año se envía al Tribunal de Cuentas antes del 15 de octubre del siguiente (<a href="${LAW_HACIENDAS}" rel="noopener">Ley de Haciendas Locales, art. 223.2</a>).</p>`;
  const generated = input.cuentas.generado ? ` Datos del ${dmy(input.cuentas.generado.slice(0, 10))}.` : "";
  const base = { id: "cuentas", enlace: { href: "/deuda-y-pagos", texto: "Ver las cuentas" }, fuente: `Rendición de cuentas (rendiciondecuentas.es), actualizado cada mes.${generated}` };
  const sent = byYear.get(y)?.fechas.envio;
  if (!sent) {
    return {
      ...base,
      antes: `La Cuenta General de ${y} lleva`,
      numero: daysBetween(due(y), input.hoy),
      despues: "días de retraso",
      estado: "tarde",
      detalle: `<p>Debía enviarse antes del ${dmy(due(y))} y no consta enviada.</p>${history}${law}`
    };
  }
  const late = daysBetween(due(y), sent);
  return {
    ...base,
    antes: "Han pasado",
    numero: daysBetween(sent, input.hoy),
    despues: "días desde que se envió la última Cuenta General",
    estado: late > 0 ? "tarde" : "ok",
    detalle: `<p>La de ${y} se envió el ${dmy(sent)}, ${late > 0 ? `<strong>${retraso(late)} tarde</strong>` : "a tiempo"}. La de ${y + 1} vence el ${dmy(due(y + 1))}.</p>${history}${law}`
  };
}

// ---------------------------------------------------------------------------------------------
// 11. Paying suppliers on time

const PMP_LIMIT = 30;

export function pagoProveedores(h: HaciendaData): Contador {
  const list = h.pmp.filter((q) => q.trimestre).sort((a, b) => a.trimestre.localeCompare(b.trimestre));
  let streak = 0;
  for (let i = list.length - 1; i >= 0 && list[i].dias !== null && list[i].dias! <= PMP_LIMIT; i--) streak += 1;
  let record = 0;
  let run = 0;
  for (const q of list) {
    run = q.dias !== null && q.dias <= PMP_LIMIT ? run + 1 : 0;
    record = Math.max(record, run);
  }
  const last = list[list.length - 1];
  const num = (n: number) => n.toLocaleString("es-ES", { maximumFractionDigits: 1 });
  const quarter = (t: string) => `${t.slice(6)}.º trimestre de ${t.slice(0, 4)}`;
  const base = { id: "pmp", antes: "Llevamos", despues: "trimestres seguidos pagando a los proveedores en el plazo legal", enlace: { href: "/deuda-y-pagos", texto: "Ver los pagos" }, fuente: "Periodo medio de pago a proveedores, del Ministerio de Hacienda." };
  if (!last) return { ...base, numero: null, estado: "sin-datos", detalle: "<p>Hacienda no tiene datos de este Ayuntamiento.</p>" };
  const lastText = last.dias === null ? `En el ${quarter(last.trimestre)} el Ayuntamiento no comunicó el dato.` : `En el ${quarter(last.trimestre)} tardó de media ${num(last.dias)} días en pagar${last.mediana !== null ? `; la mediana de ${last.municipios} municipios parecidos, ${num(last.mediana)}` : ""}.`;
  return {
    ...base,
    numero: streak,
    estado: streak > 0 ? "ok" : "tarde",
    detalle: `<p>${lastText} El plazo legal son ${PMP_LIMIT} días.${record > streak ? ` Récord: ${record} trimestres seguidos.` : ""}</p>
      <p class="muted">Se cuentan desde ${quarter(list[0].trimestre)}, el primero con datos.</p>`
  };
}

// ---------------------------------------------------------------------------------------------

export function contadores(input: ContadoresInput): Contador[] {
  return [
    emergencias(input.contratos, input.hoy),
    presupuesto(input),
    plenoOrdinario(input),
    cuentaGeneral(input),
    pagoProveedores(input.hacienda),
    cadenas(input.contratos, input.hoy),
    cercaDelLimite(input.contratos, input.hoy)
  ];
}

export function renderContadores(list: Contador[], hoy: string): string {
  const board = (c: Contador) => `<article class="contador ct-${c.estado}" id="contador-${c.id}">
      <p class="ct-frase"><span class="ct-antes">${esc(c.antes)}</span> <span class="ct-numero">${c.numero === null ? "—" : c.numero.toLocaleString("es-ES")}</span> <span class="ct-despues">${esc(c.despues)}</span></p>
      <div class="ct-detalle">${c.detalle}</div>
      <p class="ct-pie">${c.enlace ? `<a href="${esc(c.enlace.href)}"${/^https?:/.test(c.enlace.href) ? ' rel="noopener"' : ""}>${esc(c.enlace.texto)} →</a> · ` : ""}<span>${c.fuente}</span></p>
    </article>`;
  return `<section class="contadores-seccion" aria-labelledby="cu-contadores">
      <h2 id="cu-contadores">Contadores</h2>
      <p>Como los carteles de «N días sin accidentes» de las fábricas, contados a ${dmy(hoy)} con lo que el Ayuntamiento ha publicado. Si algo se publica tarde, el contador lo refleja cuando aparece.</p>
      <div class="contadores">${list.map(board).join("")}</div>
    </section>`;
}
