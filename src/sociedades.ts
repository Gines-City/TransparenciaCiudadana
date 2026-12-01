// /sociedades-municipales: the companies the council owns, from the Ministry of Finance's
// inventory of local public entities and their annual accounts on rendiciondecuentas.es
// (instancias/<slug>/sociedades.json, built monthly by tools/sociedades/build.py), with every
// Junta de Gobierno and Pleno item that names them.

import I from "@instancia/instancia";
import { vcolumns } from "./charts";
import { governmentBands, governmentSource, hasGovernment } from "./government";
import { esc, fmt, layout, niceMax, tile } from "./pages";
import { BDNS_WEB, short, title } from "./subvenciones";

type Cifra =
  | "activoTotal" | "pasivoTotal" | "efectivo" | "patrimonioNeto" | "capital" | "resultadosAnteriores" | "aportacionesSocios" | "subvencionesCapital"
  | "pasivoNoCorriente" | "pasivoCorriente" | "deudasLargoPlazo" | "deudasCortoPlazo" | "deudasGrupoCorto" | "acreedoresComerciales" | "deudasBancos"
  | "cifraNegocios" | "otrosIngresos" | "aprovisionamientos" | "gastosPersonal" | "otrosGastos" | "resultadoExplotacion" | "resultado";

export type Sociedad = {
  nombre: string;
  nif: string | null;
  codigo: string | null;
  tipo: string;
  constitucion: string | null;
  disolucion: string | null;
  socios: { nombre: string; porcentaje: number; desde: string | null; hasta: string | null }[];
  inventario: string;
  busqueda: string[];
  años: { año: number; estado: string; cifras: Partial<Record<Cifra, number>>; fuenteCifras: string | null; vacia?: boolean; descuadre?: number }[];
  // Base de Datos Nacional de Subvenciones, by tax id (kept after BDNS stops listing them).
  subvenciones?: { codigo: string; fecha: string; importe: number; concedente: string | null; administracion: string | null; convocatoria: string; numeroConvocatoria: string | null; bases: string | null; retiradaEn?: string }[];
};

// What the Registro Mercantil published about each company (instancias/<slug>/borme.json, built
// by tools/borme/build.py), keyed by tax id.
export type BormeData = {
  generado: string;
  desde: string;
  hasta: string;
  sociedades: Record<string, { nombre: string; hojas: string[]; actos: { fecha: string; seccion: string; id: string; numero: string; empresa: string; texto: string; url: string }[] }>;
};

export type SociedadesData = {
  generado: string;
  fuente: string;
  enlaces: { cuentas: string; inventario: string };
  sociedades: Sociedad[];
};

// Invoices of each company approved by the Junta de Gobierno, read from the minutes
// (instancias/<slug>/facturas-sociedades.json, built by tools/sociedades/facturas.py), by tax id.
export type FacturasData = {
  generado: string;
  revisadas: string[];
  facturas: Record<string, { sesion: string; fecha: string | null; punto: string | null; fuente: string; numeros: string[]; concepto: string | null; importes: number[]; texto: string }[]>;
};

// What the council paid each year to its companies as transfers (economic article 44, "a entes
// públicos y sociedades mercantiles de la Entidad Local"), from its final accounts.
export type Transferencia = { año: number; importe: number };

// An item of the minutes that may name a company.
export type Mencion = { fecha: string | null; fuente: "Junta de Gobierno" | "Pleno" | "Tablón" | "BOP"; titulo: string; texto: string; importe: number | null; url: string };

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const eur = (v: number) => `${fmt(Math.round(v))} €`;
const eurShort = (v: number) => {
  const a = Math.abs(v);
  const s = a >= 1e6 ? `${(a / 1e6).toLocaleString("es-ES", { maximumFractionDigits: 1 })} M€` : a >= 1e3 ? `${fmt(Math.round(a / 1e3))} mil €` : `${fmt(Math.round(a))} €`;
  return v < 0 ? `−${s}` : s;
};
const dmy = (iso: string) => iso.split("-").reverse().join("/");
const slug = (s: Sociedad) => fold(s.nombre.replace(/centro especial de empleo/i, "").replace(/,?\s*s\.?\s?l\.?u?\.?$/i, "")) || "sociedad";

export function mentionsOf(s: Sociedad, items: Mencion[]): Mencion[] {
  const terms = s.busqueda.map(fold).filter((t) => t.length >= 6);
  return items.filter((m) => terms.some((t) => fold(`${m.titulo} ${m.texto}`).includes(t))).sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? ""));
}

const filed = (a: Sociedad["años"][number]) => a.estado === "rendida";
const statusCell = (a: Sociedad["años"][number]) =>
  a.vacia
    ? '<span class="limit-text">en blanco</span>'
    : filed(a)
      ? "sí"
      : a.estado.startsWith("no rendida (")
        ? '<span class="limit-text">no</span><br /><span class="muted">ni la del Ayuntamiento</span>'
        : `<span class="limit-text">${esc(a.estado === "no rendida" ? "no" : a.estado)}</span>`;

function moneyChart(s: Sociedad): string {
  const rows = s.años.filter((a) => a.cifras.gastosPersonal !== undefined || a.cifras.cifraNegocios !== undefined);
  if (!rows.length) return "";
  const title = `${s.nombre}: ingresos y gastos de personal`;
  const labels = rows.map((a) => (a.fuenteCifras?.includes("anterior") ? `${a.año} (de la cuenta siguiente)` : String(a.año)));
  const income = (a: (typeof rows)[number]) => (a.cifras.cifraNegocios ?? 0) + (a.cifras.otrosIngresos ?? 0);
  const cell = (v: number | undefined) => (v === undefined ? "—" : eur(v));
  const table = `<details class="chart-table"><summary>Ver datos</summary><div class="table-scroll" tabindex="0" role="region" aria-label="${esc(title)}: datos"><table><caption class="sr-only">${esc(title)}</caption><thead><tr><th scope="col">Año</th><th scope="col">Ventas y servicios</th><th scope="col">Otros ingresos (incl. subvenciones)</th><th scope="col">Gastos de personal</th><th scope="col">Resultado</th><th scope="col">Patrimonio neto</th><th scope="col">Capital</th><th scope="col">Deudas con bancos</th><th scope="col">Acreedores comerciales</th><th scope="col">Dinero en caja</th><th scope="col">Total activo</th><th scope="col">De dónde</th></tr></thead><tbody>${s.años
    .filter((a) => Object.keys(a.cifras).length)
    .map(
      (a) =>
        `<tr><td>${a.año}</td><td>${cell(a.cifras.cifraNegocios)}</td><td>${cell(a.cifras.otrosIngresos)}</td><td>${cell(a.cifras.gastosPersonal === undefined ? undefined : -a.cifras.gastosPersonal)}</td><td>${cell(a.cifras.resultado)}</td><td>${cell(a.cifras.patrimonioNeto)}</td><td>${cell(a.cifras.capital)}</td><td>${cell(a.cifras.deudasBancos)}</td><td>${cell(a.cifras.acreedoresComerciales)}</td><td>${cell(a.cifras.efectivo)}</td><td>${cell(a.cifras.activoTotal)}</td><td>${esc(a.fuenteCifras ?? "")}${a.descuadre ? ` · <span class="limit-text">el balance no cuadra (${eur(a.descuadre)})</span>` : ""}</td></tr>`
    )
    .join("")}</tbody></table></div>${hasGovernment ? `<p class="note">${governmentSource()}</p>` : ""}</details>`;
  return vcolumns(title, rows.map((a, i) => ({ label: labels[i], values: [Math.max(0, income(a)), Math.max(0, -(a.cifras.gastosPersonal ?? 0))] })), {
    names: ["Ingresos", "Gastos de personal"],
    format: eur,
    valueFormat: eurShort,
    axisFormat: eurShort,
    niceMax,
    labelIndexes: rows.map((_, i) => i),
    table,
    bands: governmentBands(labels.map((l) => l.slice(0, 4)))
  });
}

function filingsTable(s: Sociedad): string {
  return `<div class="table-scroll" tabindex="0" role="region" aria-label="${esc(s.nombre)}: cuentas de cada año"><table class="budget-table">
          <thead><tr><th scope="col">Cuentas de</th><th scope="col">Rendidas</th><th scope="col">Resultado</th><th scope="col">Patrimonio neto</th><th scope="col">Deudas con bancos</th></tr></thead>
          <tbody>${[...s.años]
            .reverse()
            .map((a) => {
              const c = a.cifras;
              const v = (x: number | undefined) => (x === undefined ? '<span class="muted">—</span>' : `${eur(x)}`);
              const from = a.fuenteCifras?.includes("anterior") ? ` <span class="muted" title="${esc(a.fuenteCifras)}">*</span>` : "";
              return `<tr><th scope="row">${a.año}</th><td>${statusCell(a)}${a.descuadre ? ' <span class="limit-text" title="El activo no es igual al patrimonio neto más el pasivo en la cuenta presentada">· no cuadra</span>' : ""}</td><td>${v(c.resultado)}${c.resultado !== undefined ? from : ""}</td><td>${v(c.patrimonioNeto)}${c.patrimonioNeto !== undefined ? from : ""}</td><td>${v(c.deudasBancos)}${c.deudasBancos !== undefined ? from : ""}</td></tr>`;
            })
            .join("")}</tbody>
        </table></div>`;
}

function grantsBlock(s: Sociedad): string {
  const list = s.subvenciones ?? [];
  if (!list.length) return `<h3>Subvenciones recibidas</h3><p class="muted">La Base de Datos Nacional de Subvenciones no recoge ninguna a su NIF.</p>`;
  const total = list.reduce((n, g) => n + g.importe, 0);
  const years = [...new Set(list.map((g) => g.fecha.slice(0, 4)))].sort();
  // A grant awarded in a year shows up in that year's accounts as "other operating income".
  const matches = s.años.filter((a) => {
    const v = a.cifras.otrosIngresos;
    const g = list.filter((x) => x.fecha.startsWith(String(a.año))).reduce((n, x) => n + x.importe, 0);
    return v !== undefined && g > 0 && Math.abs(v - g) < 1;
  });
  const staff = s.años.filter((a) => a.cifras.gastosPersonal && list.some((g) => g.fecha.startsWith(String(a.año))));
  const lastStaff = staff[staff.length - 1];
  const lastGrant = lastStaff ? list.filter((g) => g.fecha.startsWith(String(lastStaff.año))).reduce((n, g) => n + g.importe, 0) : 0;
  const rows = list
    .map(
      (g) => `<tr><td data-sort="${esc(g.fecha)}">${dmy(g.fecha)}</td><td class="text">${esc(title(g.concedente ?? ""))}${g.administracion ? `<br /><span class="muted">${esc(title(g.administracion))}</span>` : ""}</td><td class="text">${g.numeroConvocatoria ? `<a href="${BDNS_WEB}/convocatorias/${esc(g.numeroConvocatoria)}" rel="noopener" title="${esc(g.convocatoria)}">${esc(short(g.convocatoria, 140))}</a>` : esc(short(g.convocatoria, 140))}${g.retiradaEn ? ' <span class="muted" title="La BDNS solo muestra cada concesión durante cuatro años; este sitio conserva la copia">· ya no está en la BDNS</span>' : ""}</td><td data-sort="${g.importe}">${eur(g.importe)}</td></tr>`
    )
    .join("");
  return `<h3>Subvenciones recibidas</h3>
        <p>${list.length} ${list.length === 1 ? "subvención" : "subvenciones"} entre ${years[0]} y ${years[years.length - 1]}, por un total de <strong>${eur(total)}</strong>.${
          matches.length ? ` En ${matches.map((a) => a.año).join(", ")}, lo concedido ese año coincide al céntimo con los «otros ingresos de explotación» de sus cuentas.` : ""
        }${lastStaff ? ` En ${lastStaff.año} lo concedido equivale al ${Math.round((100 * lastGrant) / -lastStaff.cifras.gastosPersonal!)} % de lo que gastó en personal.` : ""}</p>
        <div class="table-scroll" tabindex="0" role="region" aria-label="${esc(s.nombre)}: subvenciones"><table class="budget-table"><thead><tr><th scope="col">Fecha</th><th scope="col" class="text">Quién la da</th><th scope="col" class="text">Convocatoria</th><th scope="col">Importe</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

// "Nombramientos. Adm. Unico: X. Datos registrales. T 1, F 2…" -> the acts, without the register data.
const acts = (text: string) => text.replace(/\s*Datos registrales\..*$/, "").trim();

function registryBlock(s: Sociedad, borme?: BormeData): string {
  if (!borme) return "";
  const rec = borme.sociedades[s.nif ?? s.nombre];
  const list = [...(rec?.actos ?? [])].reverse();
  const span = `entre el ${dmy(borme.desde)} y el ${dmy(borme.hasta)}`;
  if (!list.length) return `<h3>En el Registro Mercantil</h3><p class="muted">El Boletín Oficial del Registro Mercantil no ha publicado ningún acto de la sociedad ${span}.</p>`;
  const rows = list
    .map((a) => `<tr><td data-sort="${esc(a.fecha)}">${dmy(a.fecha)}</td><td class="text">${a.seccion === "C" ? `Anuncio: ${esc(a.empresa)}` : esc(acts(a.texto))}</td><td><a href="${esc(a.url)}" rel="noopener">${esc(a.id)}</a></td></tr>`)
    .join("");
  return `<h3>En el Registro Mercantil</h3>
        <p>Lo que el Boletín Oficial del Registro Mercantil ha publicado de la sociedad ${span}: nombramientos y ceses de administradores, cambios de capital, de domicilio o de objeto, cuentas depositadas, disolución…${rec?.hojas.length ? ` Hoja registral: ${rec.hojas.map(esc).join(", ")}.` : ""}</p>
        <div class="table-scroll" tabindex="0" role="region" aria-label="${esc(s.nombre)}: Registro Mercantil"><table class="budget-table"><thead><tr><th scope="col">Fecha</th><th scope="col" class="text">Qué se inscribió</th><th scope="col">BORME</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

const SOURCES = [
  ["Junta de Gobierno", "de la Junta de Gobierno"],
  ["Pleno", "del Pleno"],
  ["Tablón", "del tablón de anuncios"],
  ["BOP", "del Boletín Oficial de la Provincia"]
] as const;

// Insolvency and liquidation, as the Registro Mercantil recorded them.
function insolvency(s: Sociedad, borme?: BormeData): string {
  const list = borme?.sociedades[s.nif ?? s.nombre]?.actos ?? [];
  const first = (re: RegExp) => list.find((a) => re.test(a.texto) || re.test(a.empresa));
  const concurso = first(/Auto de declaraci[óo]n de concurso/i);
  const liquidacion = first(/apertura de la fase de liquidaci[óo]n|EN LIQUIDACION/i);
  const extinction = first(/Extinci[óo]n/i);
  if (!concurso && !liquidacion) return "";
  const proc = concurso?.texto.match(/Procedimiento concursal ([\d/]+)/)?.[1];
  const court = concurso?.texto.match(/Juzgado: (?:num\. \d+ )?([^.]+?)\. Juez/)?.[1];
  return `<p><strong>Según el Registro Mercantil, ${concurso ? `está en concurso de acreedores desde ${concurso.fecha.slice(0, 4)}` : "está en liquidación"}${liquidacion && concurso ? ` y en liquidación desde ${liquidacion.fecha.slice(0, 4)}` : ""}${extinction ? `; su extinción se inscribió en ${extinction.fecha.slice(0, 4)}` : ""}.</strong> ${proc ? `Procedimiento concursal ${esc(proc)}${court ? `, ${esc(title(court).replace(/ Nº /, " n.º "))}` : ""}. ` : ""}${s.disolucion ? "" : "El inventario de Hacienda no lo refleja y la sigue dando como activa."}</p>`;
}

// The council's money to the company, year by year: budget transfers (article 44, all its
// companies), invoices approved by the Junta de Gobierno, and what the accounts record.
function councilMoney(s: Sociedad, transfers: Transferencia[], facturas?: FacturasData): string {
  const inv = facturas?.facturas[s.nif ?? ""] ?? [];
  const invByYear = new Map<number, number>();
  for (const f of inv) if (f.fecha) invByYear.set(Number(f.fecha.slice(0, 4)), (invByYear.get(Number(f.fecha.slice(0, 4))) ?? 0) + f.importes.reduce((n, x) => n + x, 0));
  const grantsByYear = new Map<number, number>();
  for (const g of s.subvenciones ?? []) grantsByYear.set(Number(g.fecha.slice(0, 4)), (grantsByYear.get(Number(g.fecha.slice(0, 4))) ?? 0) + g.importe);
  const first = transfers.find((t) => t.importe > 0)?.año ?? Infinity;
  const last = Math.max(...transfers.map((t) => t.año), ...invByYear.keys());
  const years = Array.from({ length: Math.max(0, last - Math.min(first, ...invByYear.keys()) + 1) }, (_, i) => Math.min(first, ...invByYear.keys()) + i);
  if (!years.length) return "";
  const acc = (y: number) => s.años.find((a) => a.año === y)?.cifras;
  const cell = (v: number | undefined) => (v === undefined || v === 0 ? '<span class="muted">—</span>' : eur(v));
  const title = "Lo que el Ayuntamiento paga a sus sociedades cada año";
  const council = years.map((y) => ({ y, known: transfers.some((t) => t.año === y), t: transfers.find((t) => t.año === y)?.importe ?? 0, f: invByYear.get(y) ?? 0 }));
  const total = council.reduce((n, c) => n + c.t + c.f, 0);
  const table = `<details class="chart-table" open><summary>Ver datos</summary><div class="table-scroll" tabindex="0" role="region" aria-label="${esc(title)}: datos"><table><caption class="sr-only">${esc(title)}</caption><thead><tr><th scope="col">Año</th><th scope="col">Transferencias del presupuesto (art. 44)</th><th scope="col">Facturas aprobadas en Junta de Gobierno</th><th scope="col">Subvenciones de otras administraciones</th><th scope="col">Ventas y servicios (sus cuentas)</th><th scope="col">Gastos de personal (sus cuentas)</th></tr></thead><tbody>${council
    .map((c) => {
      const a = acc(c.y);
      return `<tr><td>${c.y}</td><td>${c.known ? cell(c.t) : '<span class="muted" title="No hay liquidación del presupuesto de ese año en los datos del Ministerio">sin datos</span>'}</td><td>${cell(c.f)}</td><td>${cell(grantsByYear.get(c.y))}</td><td>${cell(a?.cifraNegocios)}</td><td>${cell(a?.gastosPersonal === undefined ? undefined : -a.gastosPersonal)}</td></tr>`;
    })
    .join("")}</tbody></table></div>${hasGovernment ? `<p class="note">${governmentSource()}</p>` : ""}</details>`;
  const chart = vcolumns(title, council.map((c) => ({ label: c.known ? String(c.y) : `${c.y} (sin liquidación)`, values: [c.t, c.f] })), {
    names: ["Transferencias (art. 44)", "Facturas aprobadas en Junta"],
    format: eur,
    valueFormat: eurShort,
    axisFormat: eurShort,
    niceMax,
    labelIndexes: council.map((_, i) => i),
    table,
    bands: governmentBands(council.map((c) => String(c.y)))
  });
  const payroll = inv.filter((f) => f.concepto && /n[óo]minas/i.test(f.concepto));
  const invRows = [...inv]
    .reverse()
    .map(
      (f) =>
        `<tr><td data-sort="${esc(f.fecha ?? "")}">${f.fecha ? dmy(f.fecha) : "—"}</td><td>${f.numeros.length ? f.numeros.map(esc).join(", ") : "—"}</td><td class="text">${f.concepto ? esc(f.concepto.charAt(0).toUpperCase() + f.concepto.slice(1).toLowerCase()) : '<span class="muted">no consta</span>'}</td><td data-sort="${f.importes.reduce((n, x) => n + x, 0)}">${f.importes.map(eur).join(" + ")}</td><td><a href="/junta-de-gobierno/${esc(f.sesion)}${f.punto ? `#p-${esc(f.punto)}` : ""}">acta</a>${f.fuente === "extracto" ? ' <span class="muted" title="Acta escaneada: importe tomado del texto reconocido">*</span>' : ""}</td></tr>`
    )
    .join("");
  return `<h3>El dinero del Ayuntamiento</h3>
        <p>El Ayuntamiento le paga de dos maneras: con <strong>transferencias del presupuesto</strong> (el artículo 44 de sus cuentas, «a sociedades mercantiles de la entidad local») y con <strong>facturas</strong> que aprueba la Junta de Gobierno${payroll.length ? `; en las actas, varias de esas facturas son por «las nóminas» de un mes` : ""}. Desde ${years[0]} suman <strong>${eur(total)}</strong>. Las cuentas del Ayuntamiento no separan las transferencias del artículo 44 por sociedad. Hasta 2013 pueden incluir dinero para Sodegines; desde entonces Sodegines está en liquidación y no tiene personal, así que es muy probable que sean para esta sociedad.</p>
        ${chart}
        ${
          inv.length
            ? `<p>${inv.length} ${inv.length === 1 ? "aprobación de facturas" : "aprobaciones de facturas"} en la Junta de Gobierno, leídas de las actas. La numeración de las facturas tiene huecos: no todas pasan por la Junta, o no todas las actas la nombran.</p>
        <div class="table-scroll" tabindex="0" role="region" aria-label="${esc(s.nombre)}: facturas aprobadas"><table class="budget-table"><thead><tr><th scope="col">Junta de</th><th scope="col">Factura n.º</th><th scope="col" class="text">Concepto</th><th scope="col">Importe</th><th scope="col">Acta</th></tr></thead><tbody>${invRows}</tbody></table></div>`
            : ""
        }`;
}

function companySection(s: Sociedad, mentions: Mencion[], borme?: BormeData, transfers: Transferencia[] = [], facturas?: FacturasData): string {
  const id = `s-${slug(s)}`;
  const owner = s.socios.filter((o) => !o.hasta).map((o) => `${esc(o.nombre === I.municipio ? I.ayuntamiento : `Ayuntamiento de ${o.nombre}`)} (${o.porcentaje.toLocaleString("es-ES")} %)`).join(", ");
  const years = s.años;
  const done = years.filter((a) => filed(a) && !a.vacia);
  const blank = years.filter((a) => a.vacia);
  const missing = years.filter((a) => !filed(a));
  const lastFiled = done[done.length - 1];
  const withFigures = years.filter((a) => a.cifras.patrimonioNeto !== undefined);
  const last = withFigures[withFigures.length - 1];
  // Ley de Sociedades de Capital, art. 363.1.e: losses that leave equity below half the share capital.
  const capital = last?.cifras.capital ?? withFigures.map((a) => a.cifras.capital).filter((x) => x !== undefined).pop();
  const belowHalf = last && capital !== undefined && capital > 0 && last.cifras.patrimonioNeto! < capital / 2;
  const negative = withFigures.filter((a) => a.cifras.patrimonioNeto! < 0);
  const mentionRows = mentions
    .slice(0, 40)
    .map(
      (m) => `<tr><td data-sort="${esc(m.fecha ?? "")}">${m.fecha ? dmy(m.fecha) : "—"}</td><td>${m.fuente}</td><td class="text"><a href="${esc(m.url)}">${esc(m.titulo)}</a></td><td data-sort="${m.importe ?? 0}">${m.importe ? eur(m.importe) : "—"}</td></tr>`
    )
    .join("");

  return `<section class="panel" aria-labelledby="${id}">
        <h2 id="${id}">${esc(s.nombre)}</h2>
        <p>${esc(s.tipo)}${s.nif ? `, NIF ${esc(s.nif)}` : ""}${s.constitucion ? `, constituida el ${dmy(s.constitucion)}` : ""}. Propiedad: ${owner || "sin datos"}. ${s.disolucion ? `<strong>Disuelta el ${dmy(s.disolucion)}.</strong>` : "Según el inventario de Hacienda sigue activa: no consta disolución."}</p>
        ${insolvency(s, borme)}
        <p>${
          lastFiled
            ? `De los ${years.length} años desde ${years[0].año}, sus cuentas con cifras se rindieron en <strong>${done.length}</strong> (${done.map((a) => a.año).join(", ")}).`
            : `En los ${years.length} años desde ${years[0]?.año ?? ""} <strong>no se ha rendido ninguna cuenta con cifras</strong>.`
        }${blank.length ? ` ${blank.length === 1 ? "La de" : "Las de"} ${blank.map((a) => a.año).join(", ")} se ${blank.length === 1 ? "envió" : "enviaron"} con todas las cifras a cero.` : ""}${
          missing.length ? ` No se ${missing.length === 1 ? "rindió la de" : "rindieron las de"} ${missing.map((a) => a.año).join(", ")}.` : ""
        }</p>
        ${
          last
            ? `<div class="tiles">
          ${tile(eurShort(last.cifras.patrimonioNeto!), `patrimonio neto a final de ${last.año}`, undefined, capital !== undefined ? `capital social: ${eur(capital)}` : undefined)}
          ${last.cifras.resultado !== undefined ? tile(eurShort(last.cifras.resultado), `${last.cifras.resultado < 0 ? "pérdidas" : "resultado"} de ${last.año}`) : ""}
          ${last.cifras.gastosPersonal !== undefined ? tile(eurShort(-last.cifras.gastosPersonal), `en personal en ${last.año}`) : ""}
          ${last.cifras.deudasBancos !== undefined ? tile(eurShort(last.cifras.deudasBancos), `debe a bancos a final de ${last.año}`) : ""}
        </div>`
            : ""
        }
        ${
          belowHalf || negative.length
            ? `<p><strong>${negative.length ? `Patrimonio neto negativo en ${negative.map((a) => a.año).join(", ")}` : `Patrimonio neto por debajo de la mitad del capital en ${last!.año}`}.</strong> La Ley de Sociedades de Capital (art. 363.1.e) obliga a disolver una sociedad cuando sus pérdidas dejan el patrimonio neto por debajo de la mitad del capital social, salvo que este se aumente o se reduzca. ${s.disolucion ? "" : "El inventario de Hacienda no recoge su disolución."}</p>`
            : ""
        }
        ${moneyChart(s)}
        <h3>Cuentas de cada año</h3>
        ${filingsTable(s)}
        <p class="note">* Cifras tomadas de la cuenta del año siguiente, que trae el año anterior como comparación. «No cuadra»: en la cuenta presentada, el activo no es igual al patrimonio neto más el pasivo; se muestran las cifras tal como se presentaron.</p>
        ${insolvency(s, borme) ? "" : councilMoney(s, transfers, facturas)}
        ${grantsBlock(s)}
        ${registryBlock(s, borme)}
        <h3>En las actas y anuncios del Ayuntamiento</h3>
        ${
          mentions.length
            ? `<p>${mentions.length} ${mentions.length === 1 ? "documento la nombra" : "documentos la nombran"} (por su nombre o su NIF): ${SOURCES.map(([f, label]) => [mentions.filter((m) => m.fuente === f).length, label] as const)
                .filter(([n]) => n)
                .map(([n, label]) => `${n} ${label}`)
                .join(", ")}${mentions.length > 40 ? "; estos son los 40 más recientes" : ""}. En los acuerdos de la Junta, el importe es el mayor que cita el acuerdo.</p>
        <div class="table-scroll" tabindex="0" role="region" aria-label="${esc(s.nombre)}: en las actas y anuncios"><table class="budget-table"><thead><tr><th scope="col">Fecha</th><th scope="col">Dónde</th><th scope="col" class="text">Qué</th><th scope="col">Importe</th></tr></thead><tbody>${mentionRows}</tbody></table></div>`
            : `<p class="muted">Ninguna acta ni anuncio publicado la nombra.</p>`
        }
        <p class="note"><a href="${esc(s.inventario)}" rel="noopener">Ficha en el inventario de Hacienda</a>${s.codigo ? ` (código ${esc(s.codigo)})` : ""}.</p>
      </section>`;
}

export function renderSociedadesPage(origin: string, data: SociedadesData, items: Mencion[], borme?: BormeData, transfers: Transferencia[] = [], facturas?: FacturasData): string {
  const list = data.sociedades;
  const companyYears = list.flatMap((s) => s.años);
  const withFigures = companyYears.filter((a) => filed(a) && !a.vacia).length;
  const body = `
      <section class="intro">
        <p class="eyebrow">${esc(I.ayuntamiento)} · Hacienda, Tribunal de Cuentas, BDNS y BORME</p>
        <h1>Sociedades municipales</h1>
        <p class="lede">Las empresas que son propiedad del Ayuntamiento. Funcionan como sociedades mercantiles, con sus propias cuentas, pero su dinero es público: sus cuentas forman parte de la Cuenta General del Ayuntamiento y deben rendirse cada año al Tribunal de Cuentas.</p>
        <div class="tiles">
          ${tile(String(list.length), list.length === 1 ? "sociedad del Ayuntamiento" : "sociedades del Ayuntamiento", undefined, list.map((s) => s.nombre.replace(/,?\s*S\.?L\.?$/i, "")).join(" · "))}
          ${companyYears.length ? tile(`${withFigures} de ${companyYears.length}`, "cuentas anuales rendidas con cifras", undefined, `contando cada sociedad y año desde ${Math.min(...companyYears.map((a) => a.año))}`) : ""}
        </div>
        ${list.length > 1 ? `<nav class="note" aria-label="Sociedades">${list.map((s) => `<a href="#s-${slug(s)}">${esc(s.nombre)}</a>`).join(" · ")}</nav>` : ""}
      </section>
      ${list.map((s) => companySection(s, mentionsOf(s, items), borme, transfers, facturas)).join("\n")}
      <section class="panel" aria-labelledby="h-method">
        <h2 id="h-method">De dónde salen los datos</h2>
        <ul class="method">
          <li>Qué sociedades hay, desde cuándo y de quién son: <a href="${esc(data.enlaces.inventario)}" rel="noopener">Ministerio de Hacienda, Inventario de Entes del Sector Público Local</a>.</li>
          <li>Si cada año se rindieron sus cuentas, y sus cifras (balance y cuenta de pérdidas y ganancias): <a href="${esc(data.enlaces.cuentas)}" rel="noopener">Plataforma de Rendición de Cuentas de las Entidades Locales</a> (Tribunal de Cuentas y órganos de control externo), en la Cuenta General del Ayuntamiento de cada año. Las cuentas de las sociedades íntegramente municipales forman parte de ella (art. 209 del Texto refundido de la Ley Reguladora de las Haciendas Locales).</li>
          <li>Subvenciones: <a href="${BDNS_WEB}/concesiones" rel="noopener">Base de Datos Nacional de Subvenciones</a> (Intervención General de la Administración del Estado), por el NIF de cada sociedad. La BDNS deja de mostrar cada concesión a los cuatro años; este sitio conserva las que ya recogió.</li>
          ${borme ? `<li>Registro Mercantil: <a href="https://www.boe.es/diario_borme/" rel="noopener">Boletín Oficial del Registro Mercantil</a> (Agencia Estatal BOE), leído día a día desde ${esc(dmy(borme.desde))}: los actos inscritos en la provincia cuya sociedad coincide por nombre o por hoja registral, y los anuncios a su nombre.</li>` : ""}
          <li>Lo que paga el Ayuntamiento: las transferencias del artículo 44 salen de sus liquidaciones del presupuesto (las mismas de <a href="/presupuesto">Dinero</a>); las facturas, de las actas de la <a href="/junta-de-gobierno">Junta de Gobierno</a>, leídas una a una (número, concepto e importes).</li>
          <li>Las menciones son los puntos de la <a href="/junta-de-gobierno">Junta de Gobierno</a> y del <a href="/pleno">Pleno</a>, y los anuncios del <a href="/">tablón</a> y del <a href="/publicaciones">BOP</a>, que citan el nombre o el NIF de la sociedad.</li>
          <li>Se actualiza cada mes; última comprobación: ${esc(dmy(data.generado))}.</li>
        </ul>
      </section>`;

  return layout({
    title: "Sociedades municipales",
    description: `Las empresas del ${I.ayuntamiento}: de quién son, si rinden sus cuentas, sus ingresos, gastos, pérdidas, deudas y subvenciones, lo que publica de ellas el Registro Mercantil y dónde aparecen en las actas.`,
    canonical: `${origin}/sociedades-municipales`,
    origin,
    active: "sociedades",
    body
  });
}
