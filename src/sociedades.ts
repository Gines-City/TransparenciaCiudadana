// /sociedades-municipales: the companies the council owns, from the Ministry of Finance's
// inventory of local public entities and their annual accounts on rendiciondecuentas.es
// (instancias/<slug>/sociedades.json, built monthly by tools/sociedades/build.py), with every
// Junta de Gobierno and Pleno item that names them.

import I from "@instancia/instancia";
import { vcolumns } from "./charts";
import { governmentBands, governmentSource, hasGovernment } from "./government";
import { esc, fmt, layout, niceMax, tile } from "./pages";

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
};

export type SociedadesData = {
  generado: string;
  fuente: string;
  enlaces: { cuentas: string; inventario: string };
  sociedades: Sociedad[];
};

// An item of the minutes that may name a company.
export type Mencion = { fecha: string | null; fuente: "Junta de Gobierno" | "Pleno"; titulo: string; texto: string; importe: number | null; url: string };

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

function companySection(s: Sociedad, mentions: Mencion[]): string {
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
        <h3>En las actas</h3>
        ${
          mentions.length
            ? `<p>${mentions.length} ${mentions.length === 1 ? "punto" : "puntos"} de la Junta de Gobierno o del Pleno ${mentions.length === 1 ? "nombra" : "nombran"} a la sociedad (por su nombre o su NIF)${mentions.length > 40 ? "; estos son los 40 más recientes" : ""}. El importe es el mayor que cita el acuerdo.</p>
        <div class="table-scroll" tabindex="0" role="region" aria-label="${esc(s.nombre)}: en las actas"><table class="budget-table"><thead><tr><th scope="col">Fecha</th><th scope="col">Órgano</th><th scope="col">Punto</th><th scope="col">Importe</th></tr></thead><tbody>${mentionRows}</tbody></table></div>`
            : `<p class="muted">Ningún punto de las actas publicadas la nombra.</p>`
        }
        <p class="note"><a href="${esc(s.inventario)}" rel="noopener">Ficha en el inventario de Hacienda</a>${s.codigo ? ` (código ${esc(s.codigo)})` : ""}.</p>
      </section>`;
}

export function renderSociedadesPage(origin: string, data: SociedadesData, items: Mencion[]): string {
  const list = data.sociedades;
  const companyYears = list.flatMap((s) => s.años);
  const withFigures = companyYears.filter((a) => filed(a) && !a.vacia).length;
  const body = `
      <section class="intro">
        <p class="eyebrow">${esc(I.ayuntamiento)} · Hacienda y Tribunal de Cuentas</p>
        <h1>Sociedades municipales</h1>
        <p class="lede">Las empresas que son propiedad del Ayuntamiento. Funcionan como sociedades mercantiles, con sus propias cuentas, pero su dinero es público: sus cuentas forman parte de la Cuenta General del Ayuntamiento y deben rendirse cada año al Tribunal de Cuentas.</p>
        <div class="tiles">
          ${tile(String(list.length), list.length === 1 ? "sociedad del Ayuntamiento" : "sociedades del Ayuntamiento", undefined, list.map((s) => s.nombre.replace(/,?\s*S\.?L\.?$/i, "")).join(" · "))}
          ${companyYears.length ? tile(`${withFigures} de ${companyYears.length}`, "cuentas anuales rendidas con cifras", undefined, `contando cada sociedad y año desde ${Math.min(...companyYears.map((a) => a.año))}`) : ""}
        </div>
        ${list.length > 1 ? `<nav class="note" aria-label="Sociedades">${list.map((s) => `<a href="#s-${slug(s)}">${esc(s.nombre)}</a>`).join(" · ")}</nav>` : ""}
      </section>
      ${list.map((s) => companySection(s, mentionsOf(s, items))).join("\n")}
      <section class="panel" aria-labelledby="h-method">
        <h2 id="h-method">De dónde salen los datos</h2>
        <ul class="method">
          <li>Qué sociedades hay, desde cuándo y de quién son: <a href="${esc(data.enlaces.inventario)}" rel="noopener">Ministerio de Hacienda, Inventario de Entes del Sector Público Local</a>.</li>
          <li>Si cada año se rindieron sus cuentas, y sus cifras (balance y cuenta de pérdidas y ganancias): <a href="${esc(data.enlaces.cuentas)}" rel="noopener">Plataforma de Rendición de Cuentas de las Entidades Locales</a> (Tribunal de Cuentas y órganos de control externo), en la Cuenta General del Ayuntamiento de cada año. Las cuentas de las sociedades íntegramente municipales forman parte de ella (art. 209 del Texto refundido de la Ley Reguladora de las Haciendas Locales).</li>
          <li>Las menciones en las actas son los puntos de la <a href="/junta-de-gobierno">Junta de Gobierno</a> y del <a href="/pleno">Pleno</a> que citan el nombre o el NIF de la sociedad.</li>
          <li>Se actualiza cada mes; última comprobación: ${esc(dmy(data.generado))}.</li>
        </ul>
      </section>`;

  return layout({
    title: "Sociedades municipales",
    description: `Las empresas del ${I.ayuntamiento}: de quién son, si rinden sus cuentas, sus ingresos, gastos, pérdidas y deudas, y dónde aparecen en las actas.`,
    canonical: `${origin}/sociedades-municipales`,
    origin,
    active: "sociedades",
    body
  });
}
