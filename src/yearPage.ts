// /<year>: everything the site knows about one year in the council, one block per source
// (money, staff and debt, Pleno, contracts, publications), each linking to its detail.
// Blocks without data for the year are left out. The topic pages keep the trends.

import I from "@instancia/instancia";
import type { BudgetData } from "./budget";
import { annexBlocks } from "./annexes";
import { companyKey, companySlug, majorContracts, majorPaid } from "./companies";
import type { MinorContract } from "./fiestas";
import { governmentHtml, governmentSource, hasGovernment } from "./government";
import { esc, fmt, layout, tile, sourceChip, type Doc } from "./pages";
import { day, sessionHref } from "./plenoPages";
import type { SesionPublicada } from "./plenoSync";
import { madridToday } from "./deadlines";

export type YearContext = {
  budget: BudgetData;
  sessions: SesionPublicada[];
  contracts: MinorContract[];
  docs: Doc[];
};

const euros = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const eur = (n: number) => euros.format(n);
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

function moneyBlock(year: string, data: BudgetData): string {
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
    if (l.fiestas) parts.push(`<p>Fiestas: <strong>${eur(l.fiestas.total)}</strong> (${eur(l.fiestas.total / pop)} por habitante; media de municipios similares, ${eur(l.fiestas.comparacionPorHabitante)}). <a href="/fiestas">Ver las fiestas</a></p>`);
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

function plenoBlock(year: string, all: SesionPublicada[]): string {
  const list = all.filter((s) => s.fecha?.startsWith(year)).sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? ""));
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
            ? `<div class="table-scroll" tabindex="0" role="region" aria-label="Mociones y preguntas por grupo en ${year}"><table class="budget-table data-table pleno-table">
          <thead><tr><th scope="col">Grupo</th><th scope="col">Mociones</th><th scope="col">Aprobadas</th><th scope="col">Ruegos y preguntas</th></tr></thead>
          <tbody>${[...new Set([...byGroup.map((x) => x.g), ...qGroups.map((x) => x.g)])]
            .map((g) => {
              const m = byGroup.find((x) => x.g === g);
              return `<tr><th scope="row">${esc(g)}</th><td>${m?.n ?? 0}</td><td>${m?.ok ?? 0}</td><td>${qGroups.find((x) => x.g === g)?.n ?? 0}</td></tr>`;
            })
            .join("")}</tbody></table></div>`
            : ""
        }
        <h3>Sesiones</h3>
        <ul class="plain-list">${sessions}</ul>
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

function contractsBlock(year: string, all: MinorContract[]): string {
  const list = all.filter((c) => contractYear(c) === year);
  if (!list.length) return "";
  const withAmount = list.filter((c) => c.importe !== null);
  const suppliers = new Map<string, number>();
  // Grouped like /empresas, so different spellings of one company count together.
  const names = new Map<string, string>();
  for (const c of list) {
    if (!c.adjudicatario || !isCompany(c.adjudicatario)) continue;
    const key = companyKey(c.adjudicatario);
    if (!names.has(key)) names.set(key, c.adjudicatario.trim());
    suppliers.set(names.get(key)!, (suppliers.get(names.get(key)!) ?? 0) + 1);
  }
  const top = [...suppliers.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const biggest = [...withAmount].sort((a, b) => b.importe! - a.importe!).slice(0, 5);
  return `<section class="panel" aria-labelledby="y-contracts">
        <h2 id="y-contracts">Contratos menores</h2>
        <div class="tiles">
          ${tile(fmt(list.length), list.length === 1 ? `contrato menor publicado de ${year}` : `contratos menores publicados de ${year}`)}
          ${withAmount.length ? tile(eur(sum(withAmount.map((c) => c.importe!))), "en los que dicen su importe", undefined, `${fmt(withAmount.length)} de ${fmt(list.length)} lo publican`) : ""}
        </div>
        ${!withAmount.length ? `<p class="note">Ninguno de los anuncios de ${year} dice cuánto costó el contrato.</p>` : ""}
        ${top.length ? `<h3>Empresas con más contratos</h3><ul class="plain-list">${top.map(([n, k]) => `<li><a href="/empresas/${companySlug(n)}">${esc(n)}</a> <span class="muted">· ${fmt(k)} ${k === 1 ? "contrato" : "contratos"}</span></li>`).join("")}</ul>` : ""}
        ${
          biggest.length
            ? `<h3>Los de mayor importe</h3><ul class="plain-list">${biggest
                .map((c) => `<li><a href="${esc(c.url)}" rel="noopener noreferrer">${esc(c.titulo.length > 140 ? `${c.titulo.slice(0, 139)}…` : c.titulo)}</a> <span class="muted">· ${eur(c.importe!)}${c.adjudicatario && isCompany(c.adjudicatario) ? ` · ${esc(c.adjudicatario)}` : ""}</span></li>`)
                .join("")}</ul>`
            : ""
        }
        <p><a class="button secondary" href="/empresas">Todas las empresas, año a año</a></p>
        <p class="note">De los anuncios de adjudicación publicados en la sede electrónica; no están todos los años completos. Aquí solo se nombran empresas: muchos contratos menores son con autónomos, que aparecen con su nombre en el anuncio oficial.</p>
      </section>`;
}

// Larger contracts signed that year (src/companies.ts): what the council pays, the largest.
function majorBlock(year: string): string {
  const list = majorContracts.filter((m) => m.fecha.startsWith(year));
  if (!list.length) return "";
  const spending = list.filter((m) => m.tipo === "gasto");
  const fees = list.filter((m) => m.tipo === "ingreso");
  const total = sum(spending.map((m) => majorPaid(m) ?? 0));
  const largest = [...spending].sort((a, b) => (majorPaid(b) ?? 0) - (majorPaid(a) ?? 0)).slice(0, 5);
  return `<section class="panel" aria-labelledby="y-major">
        <h2 id="y-major">Contratos mayores</h2>
        <div class="tiles">
          ${spending.length ? tile(fmt(spending.length), spending.length === 1 ? `contrato firmado en ${year}` : `contratos firmados en ${year}`, undefined, `${eur(total)} a pagar por el Ayuntamiento`) : ""}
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

function publicationsBlock(year: string, docs: Doc[]): string {
  const list = docs.filter((d) => docYear(d) === year).sort((a, b) => b.time - a.time);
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
        <h3>Las más recientes</h3>
        <ul class="plain-list">${recent}</ul>
        <p><a class="button secondary" href="/publicaciones">Buscar en todas las publicaciones</a></p>
      </section>`;
}

export function renderYearPage(origin: string, year: string, ctx: YearContext): string | null {
  const years = siteYears(ctx.budget);
  if (!years.includes(year)) return null;
  const n = Number(year);
  const blocks = [
    ["y-money", "Dinero", moneyBlock(year, ctx.budget)],
    ["personal", "Personal y deuda", staffBlock(year, ctx.budget)],
    ["y-pleno", "Pleno", plenoBlock(year, ctx.sessions)],
    ["y-contracts", "Contratos menores", contractsBlock(year, ctx.contracts)],
    ["y-major", "Contratos mayores", majorBlock(year)],
    ["y-pub", "Publicaciones", publicationsBlock(year, ctx.docs)]
  ].filter(([, , html]) => html);
  const government = hasGovernment ? governmentHtml(n) : "";
  const isCurrent = year === currentYear();
  const nav = `<nav class="year-nav" aria-label="Año">${years
    .map((y) => `<a href="/${y}"${y === year ? ' aria-current="page"' : ""}>${y}</a>`)
    .join("")}</nav>`;
  const body = `
      <section class="intro">
        <p class="eyebrow">${esc(I.ayuntamiento)} · año a año</p>
        <h1>${year} en ${esc(I.municipio)}</h1>
        ${nav}
        ${government ? `<p class="government"><strong>Alcaldía:</strong> ${government}.${isElectionYear(n) ? " Elecciones municipales en mayo; la nueva corporación empezó en junio." : ""} <span class="muted">${governmentSource()}</span></p>` : ""}
        ${isCurrent ? `<p class="lede">El año en curso: las cifras crecen cada día con lo que publica el Ayuntamiento. <a href="/">Lo último, en Hoy</a>.</p>` : ""}
        ${blocks.length > 1 ? `<p class="jump">En esta página: ${blocks.map(([id, label]) => `<a href="#${id}">${label}</a>`).join(" · ")}</p>` : ""}
      </section>
      ${blocks.map(([, , html]) => html).join("\n")}
      ${blocks.length ? "" : `<section class="panel"><p>No hay datos de ${year}.</p></section>`}
      <p class="note">Cada bloque sale de una fuente distinta y no todas cubren los mismos años. <a href="/metodo">De dónde sale cada dato</a>.</p>`;
  const yb = ctx.budget.años[year];
  const spent = yb?.liquidacion ? sum(Object.values(yb.liquidacion.gastos).map((c) => c.obligaciones)) : null;
  return layout({
    title: `${year} en ${I.municipio}`,
    description: `Lo que pasó en el Ayuntamiento de ${I.municipio} en ${year}${spent ? `: ${eur(spent)} gastados` : ""}, el Pleno, los contratos y las publicaciones.`,
    canonical: `${origin}/${year}`,
    origin,
    active: "anios",
    ogImage: `anio/${year}`,
    body
  });
}
