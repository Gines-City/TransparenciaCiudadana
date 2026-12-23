// /<year>: everything the site knows about one year in the council, one block per source
// (money, staff and debt, Pleno, contracts, publications), each linking to its detail.
// Blocks without data for the year are left out. The topic pages keep the trends.
// The same blocks work on any span of time (a Period): src/termPages.ts uses them for each
// council term and each mayor.

import { INCOMPLETE_NOTE, INCOMPLETE_YEARS } from "./contractChecks";
import I from "@instancia/instancia";
import { comparisonLink, type BudgetData } from "./budget";
import { annexBlocks, plannedDebt, renderDocuments } from "./annexes";
import { companyKey, companySlug, majorContracts, majorPaid } from "./companies";
import type { MinorContract } from "./fiestas";
import { governmentHtml, governmentSource, hasGovernment, termOf, terms } from "./government";
import { esc, fmt, layout, tile, sourceChip, type Doc } from "./pages";
import { day, sessionHref } from "./plenoPages";
import type { SesionPublicada } from "./plenoSync";
import { madridToday } from "./deadlines";
import { limitFlag } from "./limits";

export type YearContext = {
  budget: BudgetData;
  sessions: SesionPublicada[];
  contracts: MinorContract[];
  docs: Doc[];
};

const euros = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const eur = (n: number) => euros.format(n);
// Multi-year totals in tiles: "39,1 M €" fits a phone screen; the tables keep the exact figure.
const compact = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", notation: "compact", maximumFractionDigits: 1 });
const eurShort = (n: number) => compact.format(n).replace(/\s/g, "\u00a0");
const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)} %` : "—");
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

// Municipal elections: May of 2011, 2015, 2019, 2023…
const isElectionYear = (y: number) => y >= 2011 && (y - 2011) % 4 === 0;

export function currentYear(): string {
  return madridToday().slice(0, 4);
}

// From the first year with budget data to the current one.
export function siteYears(budget: BudgetData): string[] {
  const first = Math.min(...Object.keys(budget.años).map(Number));
  const last = Number(currentYear());
  return Array.from({ length: last - first + 1 }, (_, i) => String(first + i));
}

const docYear = (d: Doc) => d.fecha.slice(-4);
const contractYear = (c: MinorContract) => c.año ?? c.fecha?.slice(0, 4) ?? null;

// A span of time: dated records count when from <= date < to (ISO dates); yearly figures
// (the budget) count for each of `years`. `en` finishes a phrase: "gastado en 2024",
// "gastado en el mandato 2019–2023".
export type Period = { from: string; to: string; years: string[]; label: string; en: string };

export const yearPeriod = (year: string): Period => ({ from: `${year}-01-01`, to: `${Number(year) + 1}-01-01`, years: [year], label: year, en: `en ${year}` });

// The calendar years a span "owns": those it covers on 1 July, i.e. for most of the year. An
// election year goes to the corporation that takes office in June.
export const ownedYears = (from: string, to: string, budget: BudgetData) =>
  siteYears(budget).filter((y) => from <= `${y}-07-01` && `${y}-07-01` < to);

const within = (p: Period, iso: string | null | undefined) => Boolean(iso) && p.from <= iso! && iso! < p.to;
const docDate = (d: Doc) => (d.time ? new Date(d.time).toISOString().slice(0, 10) : null);
const contractIn = (p: Period, c: MinorContract) => (c.fecha ? within(p, c.fecha) : c.año ? p.years.includes(c.año) : false);
const single = (p: Period) => p.years.length === 1 && p.from === `${p.years[0]}-01-01`;

// Everything a period page needs, filtered to the span.
export const periodSessions = (p: Period, all: SesionPublicada[]) => all.filter((s) => within(p, s.fecha));
export const periodContracts = (p: Period, all: MinorContract[]) => all.filter((c) => contractIn(p, c));
export const periodMajors = (p: Period) => majorContracts.filter((m) => within(p, m.fecha));
export const periodDocs = (p: Period, all: Doc[]) => all.filter((d) => within(p, docDate(d)));

// Short facts for other pages (the home page's "this year" strip).
export function yearFacts(year: string, ctx: Omit<YearContext, "budget">) {
  const sessions = ctx.sessions.filter((s) => s.fecha?.startsWith(year));
  return {
    publicaciones: ctx.docs.filter((d) => docYear(d) === year).length,
    plenos: sessions.length,
    acuerdos: sessions.reduce((n, s) => n + s.puntos.filter((p) => p.resultado === "aprobado").length, 0),
    contratos: ctx.contracts.filter((c) => contractYear(c) === year).length
  };
}

export const spentIn = (data: BudgetData, year: string) => {
  const l = data.años[year]?.liquidacion;
  return l ? sum(Object.values(l.gastos).map((c) => c.obligaciones)) : null;
};
const savingsAt = (data: BudgetData, year: string | number) => data.años[String(year)]?.liquidacion?.remanente.find((r) => r.cuenta === "0")?.importe ?? null;

function moneyBlock(p: Period, data: BudgetData): string {
  return single(p) ? yearMoneyBlock(p.years[0], data) : periodMoneyBlock(p, data);
}

// Several years: totals of the closed accounts, savings at the start and the end, and a row per year.
function periodMoneyBlock(p: Period, data: BudgetData): string {
  const years = p.years.filter((y) => data.años[y]);
  if (!years.length) return "";
  const closed = years.filter((y) => data.años[y].liquidacion);
  const parts: string[] = [];
  if (closed.length) {
    const spent = sum(closed.map((y) => spentIn(data, y)!));
    const income = sum(closed.map((y) => sum(Object.values(data.años[y].liquidacion!.ingresos).map((c) => c.derechos))));
    const invSpent = sum(closed.map((y) => data.años[y].liquidacion!.gastos["6"]?.obligaciones ?? 0));
    const invPlanned = sum(closed.map((y) => data.años[y].liquidacion!.gastos["6"]?.definitivo ?? 0));
    const span = closed.length === 1 ? closed[0] : `${closed[0]}–${closed[closed.length - 1]}`;
    const before = savingsAt(data, Number(years[0]) - 1);
    const after = savingsAt(data, closed[closed.length - 1]);
    parts.push(`<div class="tiles">
          ${tile(eurShort(spent), `gastado (${span})`, undefined, `${eur(spent / closed.length)} al año de media`)}
          ${tile(eurShort(income), "ingresado", undefined, `${closed.length} ${closed.length === 1 ? "año" : "años"} con las cuentas cerradas`)}
          ${invSpent ? tile(eurShort(invSpent), "invertido", undefined, `${pct(invSpent, invPlanned)} de lo previsto`) : ""}
          ${after !== null ? tile(eurShort(after), `de ahorro al cerrar ${closed[closed.length - 1]}`, undefined, before !== null ? `${eur(before)} al cerrar ${Number(years[0]) - 1}, antes de empezar` : "remanente para gastos generales") : ""}
        </div>`);
  }
  const first = data.años[years[0]].poblacion;
  const last = data.años[years[years.length - 1]].poblacion;
  if (years.length > 1 && first && last) parts.push(`<p>Habitantes: de <strong>${fmt(first)}</strong> en ${years[0]} a <strong>${fmt(last)}</strong> en ${years[years.length - 1]}.</p>`);
  const debt = years.some((y) => plannedDebt(y) !== null);
  const rows = years
    .map((y) => {
      const yy = data.años[y];
      const l = yy.liquidacion;
      const planned = yy.presupuesto ? sum(Object.values(yy.presupuesto.gastos)) : null;
      const cells = l
        ? `<td>${eur(spentIn(data, y)!)}</td><td>${eur(sum(Object.values(l.ingresos).map((c) => c.derechos)))}</td><td>${l.gastos["6"] ? eur(l.gastos["6"].obligaciones) : "—"}</td><td>${savingsAt(data, y) !== null ? eur(savingsAt(data, y)!) : "—"}</td>`
        : `<td colspan="4" class="muted">${planned !== null ? `Sin cuentas cerradas; presupuesto inicial de ${eur(planned)}` : "Sin datos"}</td>`;
      return `<tr><th scope="row"><a href="/${y}">${y}</a>${l?.estado === "avance" ? "*" : ""}</th>${cells}${debt ? `<td>${plannedDebt(y) !== null ? eur(plannedDebt(y)!) : "—"}</td>` : ""}</tr>`;
    })
    .join("");
  parts.push(`<div class="table-scroll" tabindex="0" role="region" aria-label="Dinero año a año ${esc(p.en)}"><table class="budget-table data-table">
          <thead><tr><th scope="col">Año</th><th scope="col">Gastado</th><th scope="col">Ingresado</th><th scope="col">Invertido</th><th scope="col">Ahorro al cerrar</th>${debt ? '<th scope="col">Deuda prevista a 31 de diciembre</th>' : ""}</tr></thead>
          <tbody>${rows}</tbody></table></div>`);
  const fiestas = years.filter((y) => data.años[y].liquidacion?.fiestas);
  if (fiestas.length) parts.push(`<p>Fiestas: <strong>${eur(sum(fiestas.map((y) => data.años[y].liquidacion!.fiestas!.total)))}</strong> en ${fiestas.length} ${fiestas.length === 1 ? "año" : "años"}. <a href="/fiestas">Ver las fiestas</a></p>`);
  parts.push(`<p class="note">Cada año cuenta entero para quien gobernó la mayor parte: el año de elecciones, para la corporación que entra en junio. ${years.some((y) => data.años[y].liquidacion?.estado === "avance") ? "* Datos provisionales (avance del Ministerio). " : ""}${debt ? "La deuda sale del anexo del presupuesto de cada año, cuando se ha podido leer. " : ""}<a href="/presupuesto">El dinero, año a año</a></p>`);
  return `<section class="panel" aria-labelledby="y-money">
        <h2 id="y-money">Dinero</h2>
        ${parts.join("\n")}
      </section>`;
}

function yearMoneyBlock(year: string, data: BudgetData): string {
  const y = data.años[year];
  const missing = (data.faltan?.liquidaciones ?? []).includes(Number(year));
  if (!y?.liquidacion && !y?.presupuesto) return "";
  const pop = y.poblacion;
  const parts: string[] = [];
  if (y.liquidacion) {
    const l = y.liquidacion;
    const spent = sum(Object.values(l.gastos).map((c) => c.obligaciones));
    const income = sum(Object.values(l.ingresos).map((c) => c.derechos));
    const inv = l.gastos["6"];
    const rem = l.remanente.find((r) => r.cuenta === "0");
    parts.push(`<div class="tiles">
          ${tile(eur(spent), `gastado en ${year}`, undefined, `${eur(spent / pop)} por habitante`)}
          ${tile(eur(income), "ingresado", undefined, `${eur(income / pop)} por habitante`)}
          ${inv ? tile(eur(inv.obligaciones), "invertido", undefined, `${pct(inv.obligaciones, inv.definitivo)} de lo previsto`) : ""}
          ${rem ? tile(eur(rem.importe), "de ahorro al cerrar el año", undefined, "remanente para gastos generales") : ""}
        </div>`);
    if (l.estado === "avance") parts.push(`<p class="note">Datos provisionales: el Ministerio publicó la liquidación de ${year} como avance.</p>`);
    if (l.origen) parts.push(`<p class="note">El Ministerio de Hacienda no publica la liquidación de ${year}: son las cuentas que entregó el Ayuntamiento. <a href="/presupuesto/${year}">De dónde salen</a></p>`);
    if (l.fiestas) parts.push(`<p>Fiestas: <strong>${eur(l.fiestas.total)}</strong> (${eur(l.fiestas.total / pop)} por habitante; media de ${comparisonLink("municipios similares")}, ${eur(l.fiestas.comparacionPorHabitante)}). <a href="/fiestas">Ver las fiestas</a></p>`);
    parts.push(`<p><a class="button secondary" href="/presupuesto/${year}">En qué se gastó en ${year}</a></p>`);
  } else if (y.presupuesto) {
    const total = sum(Object.values(y.presupuesto.gastos));
    parts.push(`<div class="tiles">${tile(eur(total), `presupuesto inicial de ${year}`, undefined, `${eur(total / pop)} por habitante`)}</div>`);
    parts.push(
      `<p class="note">${missing ? `El Ayuntamiento no figura en la liquidación de ${year} publicada por el Ministerio de Hacienda, así que no se sabe cuánto se gastó.` : `Lo que se gastó de verdad se sabrá cuando el Ministerio publique la liquidación de ${year}, en otoño del año siguiente.`}</p>`
    );
  }
  return `<section class="panel" aria-labelledby="y-money">
        <h2 id="y-money">Dinero</h2>
        ${parts.join("\n")}
      </section>`;
}

function staffBlock(year: string, data: BudgetData): string {
  const blocks = annexBlocks(year, data.programas);
  if (!blocks) return "";
  return `<section class="panel" aria-labelledby="personal">
        <h2 id="personal">Personal, inversiones y deuda</h2>
        <p>Del expediente del presupuesto de ${year}: la plantilla de personal (plazas aprobadas, ocupadas o no), las inversiones previstas en el presupuesto inicial y el estado de la deuda (lo que se debía a 1 de enero y lo previsto a 31 de diciembre). «Otros pasivos» son deudas que no son préstamos bancarios; el documento no las detalla.</p>
        ${blocks}
      </section>`;
}

function plenoBlock(p: Period, all: SesionPublicada[]): string {
  const list = periodSessions(p, all).sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? ""));
  if (!list.length) return "";
  const items = list.flatMap((s) => s.puntos);
  const decided = items.filter((p) => p.resultado === "aprobado" || p.resultado === "rechazado");
  const unanimous = decided.filter((p) => p.unanimidad).length;
  const motions = items.filter((p) => p.tipo === "mocion");
  const byGroup = [...new Set(motions.map((p) => p.proponente ?? "Sin identificar"))]
    .map((g) => {
      const own = motions.filter((p) => (p.proponente ?? "Sin identificar") === g);
      return { g, n: own.length, ok: own.filter((p) => p.resultado === "aprobado").length };
    })
    .sort((a, b) => b.n - a.n);
  const qs = list.flatMap((s) => s.intervenciones);
  const qGroups = [...new Set(qs.map((q) => q.grupo ?? "?"))]
    .map((g) => ({ g, n: qs.filter((q) => (q.grupo ?? "?") === g).length }))
    .sort((a, b) => b.n - a.n);
  const sessions = list
    .map((s) => {
      const ok = s.puntos.filter((p) => p.resultado === "aprobado").length;
      return `<li><a href="${sessionHref(s, all)}">${esc(day(s.fecha))}</a> <span class="muted">· ${esc(s.tipo ?? "sesión")} · ${fmt(s.puntos.length)} ${s.puntos.length === 1 ? "punto" : "puntos"}, ${fmt(ok)} ${ok === 1 ? "aprobado" : "aprobados"}</span></li>`;
    })
    .join("");
  return `<section class="panel" aria-labelledby="y-pleno">
        <h2 id="y-pleno">Pleno</h2>
        <div class="tiles">
          ${tile(fmt(list.length), list.length === 1 ? "sesión" : "sesiones")}
          ${tile(fmt(decided.length), "asuntos votados", undefined, `${pct(unanimous, decided.length)} por unanimidad`)}
          ${tile(fmt(motions.length), "mociones", undefined, `${fmt(motions.filter((p) => p.resultado === "aprobado").length)} aprobadas`)}
          ${tile(fmt(qs.length), "ruegos y preguntas de la oposición")}
        </div>
        ${
          byGroup.length || qGroups.length
            ? `<div class="table-scroll" tabindex="0" role="region" aria-label="Mociones y preguntas por grupo ${esc(p.en)}"><table class="budget-table data-table pleno-table">
          <thead><tr><th scope="col">Grupo</th><th scope="col">Mociones</th><th scope="col">Aprobadas</th><th scope="col">Ruegos y preguntas</th></tr></thead>
          <tbody>${[...new Set([...byGroup.map((x) => x.g), ...qGroups.map((x) => x.g)])]
            .map((g) => {
              const m = byGroup.find((x) => x.g === g);
              return `<tr><th scope="row">${esc(g)}</th><td>${m?.n ?? 0}</td><td>${m?.ok ?? 0}</td><td>${qGroups.find((x) => x.g === g)?.n ?? 0}</td></tr>`;
            })
            .join("")}</tbody></table></div>`
            : ""
        }
        ${single(p) ? `<h3>Sesiones</h3>
        <ul class="plain-list">${sessions}</ul>` : `<h3>Sesiones por año</h3>
        <ul class="plain-list">${[...new Set(list.map((s) => s.fecha!.slice(0, 4)))]
          .sort()
          .map((y) => {
            const own = list.filter((s) => s.fecha!.startsWith(y));
            return `<li><a href="/${y}#y-pleno">${y}</a> <span class="muted">· ${fmt(own.length)} ${own.length === 1 ? "sesión" : "sesiones"}</span></li>`;
          })
          .join("")}</ul>`}
        <p class="note">Leído automáticamente de las actas; cada sesión enlaza a su acta. <a href="/pleno">El Pleno año a año</a></p>
      </section>`;
}

// Companies and other legal entities, not self-employed people, who are named by the
// council's own notice but not singled out here.
const LEGAL_FORM = /(\bS\.?\s?L\.?(\s?L\.?|\s?U\.?|\s?P\.?)?$|\bS\.?\s?A\.?(\s?U\.?)?$|\bS\.?\s?C\.?(\s?A\.?)?$|\bC\.?\s?B\.?$|\bS\.?\s?COOP|SOCIEDAD|\bLIMITADA\b|\bAN[OÓ]NIMA\b|\bASOCIACI[OÓ]N\b|\bFUNDACI[OÓ]N\b|\bCOOPERATIVA\b|\bFEDERACI[OÓ]N\b|\bCLUB\b|\bHERMANDAD\b|\bAYUNTAMIENTO\b|\bDIPUTACI[OÓ]N\b)/i;
// A business by its trade: many companies are written with their trade name and no legal form
// ("SP ASCENSORES", "INSTALACIONES Y DISEÑO DE ENERGÍA SOLAR").
const BUSINESS = /\b(?:ASCENSORES|INSTALACION(?:ES)?|SERVICIOS?|SUMINISTROS?|DISTRIBUCION(?:ES)?|AUTOMOCI[OÓ]N|IMPRENTA|GR[AÁ]FICAS?|PUBLICIDAD|CONSTRUCCION(?:ES)?|CONSTRUCTORA|REFORMAS|OBRAS|MANTENIMIENTOS?|TALLER(?:ES)?|ELECTRICIDAD|EL[EÉ]CTRIC[AO]S?|FONTANER[IÍ]A|CLIMATIZACI[OÓ]N|JARDINER[IÍ]A|LIMPIEZAS?|EVENTOS|PRODUCCION(?:ES)?|ESPECT[AÁ]CULOS|SONIDO|AUDIOVISUALES|COMUNICACI[OÓ]N|MULTISERVICIOS|INGENIER[IÍ]A|CONSULTOR[IÍ]A|ASESOR[IÍ]A|GESTI[OÓ]N|SISTEMAS|TECNOLOG[IÍ]AS?|INFORM[AÁ]TICA|SOLUCIONES|ALQUILER(?:ES)?|TRANSPORTES?|AMBULANCIAS|SEGURIDAD|FERRETER[IÍ]A|PAPELER[IÍ]A|LIBRER[IÍ]A|FLORISTER[IÍ]A|VIVEROS?|CATERING|RESTAURANTE|HOSTELER[IÍ]A|AUTOCARES|EXCAVACIONES|ASFALTOS|PINTURAS|CARPINTER[IÍ]A|CERRAJER[IÍ]A|METAL[UÚ]RGICA|MAQUINARIA|MATERIALES|COMERCIAL|INDUSTRIAL(?:ES)?|DEPORTES|PISCINAS|ACADEMIA|ESCUELA|CENTRO|GRUPO|EDITORIAL|EDICIONES|DISEÑO|ESTUDIO|ARQUITECTOS?|ABOGADOS|BUFETE|TEATRO|COMPAÑ[IÍ]A|ORQUESTA|AMPA|ONG)\b/i;
// A person's name: "D./Dña./Don …", or two to five words with no business word.
const PERSON_TITLE = /^(?:D\.?\s*ª?|DÑA\.?|DOÑA|DON|SR\.?|SRA\.?)\s/i;

// A personal tax id (DNI/NIE) given as the awardee: a natural person, never shown as a name.
const PERSONAL_ID = /^(?:\d{8}[A-Z]|[XYZ]\d{7}[A-Z])$/i;

export const isCompany = (name: string) => {
  const compact = name.replace(/[\s.-]/g, "");
  if (PERSONAL_ID.test(compact)) return false;
  // A company's tax id (a letter, then 7 digits and a control character).
  if (/^[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]$/i.test(compact)) return true;
  // Mostly digits (a phone number, a stray code): not a name at all.
  if ((compact.match(/\d/g)?.length ?? 0) > compact.length / 2) return false;
  // "S,.L", "S.L." and "SL" are the same legal form.
  const n = name.trim().replace(/\s*,\s*\./g, ".").replace(/([A-Z])\s*,\s*(?=[A-Z]\b)/g, "$1.").replace(/[.,\s]+$/, (m) => (m.includes(".") ? "." : ""));
  if (LEGAL_FORM.test(n)) return true;
  if (PERSON_TITLE.test(n)) return false;
  if (BUSINESS.test(n)) return true;
  // A single word of letters is a trade name, never a person's full name.
  const words = n.replace(/[^\p{L}\s]/gu, " ").trim().split(/\s+/).filter(Boolean);
  return words.length === 1 && words[0].length >= 4;
};

// A contract's awardee is a company or another legal entity if its name says so, or if the
// notice itself gives a legal entity's CIF ("MAPFRE VIDA", "COLEGIO OFICIAL DE VETERINARIOS DE
// SEVILLA", "VIVENSUR S.L con CIF/DNI B91552471"): a CIF is kept only for legal entities
// (companyCif in src/contracts.ts), never for a natural person's NIF or NIE.
export const isEntity = (c: { adjudicatario?: string | null; cif?: string | null }) =>
  Boolean(c.adjudicatario) && (isCompany(c.adjudicatario!) || /^[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]$/.test(c.cif ?? ""));

function contractsBlock(p: Period, all: MinorContract[]): string {
  const list = periodContracts(p, all);
  if (!list.length) return "";
  const withAmount = list.filter((c) => c.importe !== null);
  const suppliers = new Map<string, number>();
  // Grouped like /empresas, so different spellings of one company count together.
  const names = new Map<string, string>();
  for (const c of list) {
    if (!c.adjudicatario || !isEntity(c)) continue;
    const key = companyKey(c.adjudicatario);
    if (!names.has(key)) names.set(key, c.adjudicatario.trim());
    suppliers.set(names.get(key)!, (suppliers.get(names.get(key)!) ?? 0) + 1);
  }
  const top = [...suppliers.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const biggest = [...withAmount].sort((a, b) => b.importe! - a.importe!).slice(0, 5);
  return `<section class="panel" aria-labelledby="y-contracts">
        <h2 id="y-contracts">Contratos menores</h2>
        ${p.years.some((y) => INCOMPLETE_YEARS.includes(y)) ? `<p class="note incomplete-years"><strong>Datos incompletos.</strong> ${esc(INCOMPLETE_NOTE.replace(/^Datos incompletos para 2021–2023: /, ""))}</p>` : ""}
        <div class="tiles">
          ${tile(fmt(list.length), list.length === 1 ? `contrato menor publicado ${p.en}` : `contratos menores publicados ${p.en}`)}
          ${withAmount.length ? tile(eur(sum(withAmount.map((c) => c.importe!))), "en los que dicen su importe", undefined, `${fmt(withAmount.length)} de ${fmt(list.length)} lo publican`) : ""}
        </div>
        ${!withAmount.length ? `<p class="note">Ninguno de estos anuncios dice cuánto costó el contrato.</p>` : ""}
        ${top.length ? `<h3>Empresas con más contratos</h3><ul class="plain-list">${top.map(([n, k]) => `<li><a href="/empresas/${companySlug(n)}">${esc(n)}</a> <span class="muted">· ${fmt(k)} ${k === 1 ? "contrato" : "contratos"}</span></li>`).join("")}</ul>` : ""}
        ${
          biggest.length
            ? `<h3>Los de mayor importe</h3><ul class="plain-list">${biggest
                .map((c) => `<li><a href="${esc(c.url)}" rel="noopener noreferrer">${esc(c.titulo.length > 140 ? `${c.titulo.slice(0, 139)}…` : c.titulo)}</a> <span class="muted">· ${eur(c.importe!)}</span>${limitFlag(c)}<span class="muted">${isEntity(c) ? ` · ${esc(c.adjudicatario!)}` : ""}</span></li>`)
                .join("")}</ul>`
            : ""
        }
        <p><a class="button secondary" href="/empresas">Todas las empresas, año a año</a></p>
        <p class="note">De los anuncios de adjudicación publicados en la sede electrónica, por fecha de adjudicación; no están todos los años completos. Aquí solo se nombran empresas: muchos contratos menores son con autónomos, que aparecen con su nombre en el anuncio oficial.</p>
      </section>`;
}

// Larger contracts signed that year (src/companies.ts): what the council pays, the largest.
function majorBlock(p: Period): string {
  const list = periodMajors(p);
  if (!list.length) return "";
  const spending = list.filter((m) => m.tipo === "gasto");
  const fees = list.filter((m) => m.tipo === "ingreso");
  const total = sum(spending.map((m) => majorPaid(m) ?? 0));
  const largest = [...spending].sort((a, b) => (majorPaid(b) ?? 0) - (majorPaid(a) ?? 0)).slice(0, 5);
  return `<section class="panel" aria-labelledby="y-major">
        <h2 id="y-major">Contratos mayores</h2>
        <div class="tiles">
          ${spending.length ? tile(fmt(spending.length), spending.length === 1 ? `contrato firmado ${p.en}` : `contratos firmados ${p.en}`, undefined, `${eur(total)} a pagar por el Ayuntamiento`) : ""}
          ${fees.length ? tile(fmt(fees.length), fees.length === 1 ? "concesión" : "concesiones", undefined, "pagan un canon al Ayuntamiento") : ""}
        </div>
        ${
          largest.length
            ? `<h3>Los de mayor importe</h3><ul class="plain-list">${largest
                .map((m) => `<li><a href="${esc(m.enlace)}" rel="noopener noreferrer">${esc(m.objeto)}</a> <span class="muted">· ${majorPaid(m) !== null ? eur(majorPaid(m)!) : "importe ilegible"}${m.adjudicatario ? ` · ${esc(m.adjudicatario)}` : ""}</span></li>`)
                .join("")}</ul>`
            : ""
        }
        <p><a class="button secondary" href="/empresas#c-major">Todos los contratos mayores</a></p>
      </section>`;
}

function publicationsBlock(p: Period, docs: Doc[]): string {
  const list = periodDocs(p, docs).sort((a, b) => b.time - a.time);
  if (!list.length) return "";
  const board = list.filter((d) => d.kind === "tablon").length;
  const bop = list.length - board;
  const recent = list.slice(0, 6).map((d) => `<li>${sourceChip(d.kind)} <a href="${d.page}">${esc(d.title)}</a> <span class="muted">· ${esc(d.fecha)}</span></li>`).join("");
  return `<section class="panel" aria-labelledby="y-pub">
        <h2 id="y-pub">Publicaciones</h2>
        <div class="tiles">
          ${tile(fmt(board), "anuncios del tablón")}
          ${tile(fmt(bop), `anuncios en el ${I.boletin.nombre}`)}
        </div>
        <h3>${p.to > madridToday() ? "Las más recientes" : "Las últimas"}</h3>
        <ul class="plain-list">${recent}</ul>
        <p><a class="button secondary" href="/publicaciones">Buscar en todas las publicaciones</a></p>
      </section>`;
}

// The blocks for a span of time, each with its id and label for the "En esta página" line.
export function periodBlocks(p: Period, ctx: YearContext): [string, string, string][] {
  return (
    [
      ["y-money", "Dinero", moneyBlock(p, ctx.budget)],
      ["personal", "Personal y deuda", single(p) ? staffBlock(p.years[0], ctx.budget) : ""],
      ["documentos", "Documentos", single(p) ? renderDocuments(p.years[0]) : ""],
      ["y-pleno", "Pleno", plenoBlock(p, ctx.sessions)],
      ["y-contracts", "Contratos menores", contractsBlock(p, ctx.contracts)],
      ["y-major", "Contratos mayores", majorBlock(p)],
      ["y-pub", "Publicaciones", publicationsBlock(p, ctx.docs)]
    ] as [string, string, string][]
  ).filter(([, , html]) => html);
}

export function periodBody(p: Period, ctx: YearContext, head: string): string {
  const blocks = periodBlocks(p, ctx);
  return `
      <section class="intro">
        ${head}
        ${blocks.length > 1 ? `<p class="jump">En esta página: ${blocks.map(([id, label]) => `<a href="#${id}">${label}</a>`).join(" · ")}</p>` : ""}
      </section>
      ${blocks.map(([, , html]) => html).join("\n")}
      ${blocks.length ? "" : `<section class="panel"><p>No hay datos ${esc(p.en)}.</p></section>`}
      <p class="note">Cada bloque sale de una fuente distinta y no todas cubren los mismos años. <a href="/metodo">De dónde sale cada dato</a>.</p>`;
}

// Links to every council term with data, for the year and term pages.
export function termNav(budget: BudgetData, current?: string): string {
  const first = `${siteYears(budget)[0]}-01-01`;
  const list = terms.filter((t) => t.to > first && t.from <= madridToday());
  if (!list.length) return "";
  return `<nav class="year-nav term-nav" aria-label="Mandato"><span class="muted">Mandatos:</span>${list
    .map((t) => `<a href="/mandatos/${t.slug}"${t.slug === current ? ' aria-current="page"' : ""}>${t.desde}–${t.hasta}</a>`)
    .join("")}</nav>`;
}

export function renderYearPage(origin: string, year: string, ctx: YearContext): string | null {
  const years = siteYears(ctx.budget);
  if (!years.includes(year)) return null;
  const n = Number(year);
  const p = yearPeriod(year);
  const government = hasGovernment ? governmentHtml(n, true) : "";
  const term = hasGovernment ? termOf(`${year}-07-01`) : null;
  const isCurrent = year === currentYear();
  const nav = `<nav class="year-nav" aria-label="Año">${years
    .map((y) => `<a href="/${y}"${y === year ? ' aria-current="page"' : ""}>${y}</a>`)
    .join("")}</nav>`;
  const head = `<p class="eyebrow">${esc(I.ayuntamiento)} · año a año</p>
        <h1>${year} en ${esc(I.municipio)}</h1>
        ${nav}
        ${hasGovernment ? termNav(ctx.budget) : ""}
        ${government ? `<p class="government"><strong>Alcaldía:</strong> ${government}.${isElectionYear(n) ? " Elecciones municipales en mayo; la nueva corporación empezó en junio." : ""}${term ? ` <a href="/mandatos/${term.slug}">Ver el mandato ${term.desde}–${term.hasta} entero</a>.` : ""} <span class="muted">${governmentSource()}</span></p>` : ""}
        ${isCurrent ? `<p class="lede">El año en curso: las cifras crecen cada día con lo que publica el Ayuntamiento. <a href="/">Lo último, en Hoy</a>.</p>` : ""}`;
  const spent = spentIn(ctx.budget, year);
  return layout({
    title: `${year} en ${I.municipio}`,
    description: `Lo que pasó en el Ayuntamiento de ${I.municipio} en ${year}${spent ? `: ${eur(spent)} gastados` : ""}, el Pleno, los contratos y las publicaciones.`,
    canonical: `${origin}/${year}`,
    origin,
    active: "anios",
    ogImage: `anio/${year}`,
    body: periodBody(p, ctx, head)
  });
}
