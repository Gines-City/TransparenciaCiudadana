// /subvenciones: grants, from the national grants database (BDNS, Sistema Nacional de
// Publicidad de Subvenciones y Ayudas Públicas, infosubvenciones.es), in both directions:
// - what the council hands out: the calls it publishes (by its BDNS body, I.bdns.organo) and how
//   many awards it has reported for each. The law (Ley 38/2003, art. 20) requires both; only
//   counts and totals are kept, never who received them (often private individuals).
// - what the council receives (beneficiary: its tax id, I.bdns.nif) from the Diputación, the
//   regional government and the State: amount, date, who gives it and for what.
// The BDNS shows each award for four years and then withdraws it; this site keeps what it has
// read (KV "subvenciones"), so the history grows instead of rolling over.
// Reuse terms: https://www.infosubvenciones.es/bdnstrans/GE/es/avisolegal (cite the IGAE as the
// source and the date of the data; no suggestion that it endorses this site).

import I from "@instancia/instancia";
import { hbars, vcolumns } from "./charts";
import { governmentBands, governmentSource, hasGovernment } from "./government";
import { esc, fmt, layout, niceMax, tile } from "./pages";

const API = "https://www.infosubvenciones.es/bdnstrans/api";
export const BDNS_WEB = "https://www.infosubvenciones.es/bdnstrans/GE/es";

export type Convocatoria = {
  numero: string; // BDNS code
  fecha: string; // received by the BDNS, yyyy-mm-dd
  titulo: string;
  presupuesto: number | null;
  tipo: string | null;
  // Awards the council has reported for this call (count and total), at the last check.
  concesiones: number;
  importeConcedido: number;
  // When the BDNS first showed fewer awards than were read before (it withdraws each one four
  // years after it was granted): the figures above are the ones read before.
  concesionesRetiradasEn?: string;
};

// Awards of a call: what the BDNS shows now, unless it shows fewer than were read before. The
// BDNS withdraws each award four years after it was granted, and a call whose awards are gone
// must not read as one the council never reported (Ley 38/2003, art. 20). Like the grants the
// council receives, what was read is kept.
export function awardsOf(prev: Convocatoria | undefined, count: number, total: number, now: string): Pick<Convocatoria, "concesiones" | "importeConcedido" | "concesionesRetiradasEn"> {
  const importeConcedido = Math.round(total * 100) / 100;
  if (prev && count < prev.concesiones) {
    return { concesiones: prev.concesiones, importeConcedido: prev.importeConcedido, concesionesRetiradasEn: prev.concesionesRetiradasEn ?? now };
  }
  return { concesiones: count, importeConcedido };
}

export type Recibida = {
  id: number;
  codigo: string;
  fecha: string;
  importe: number;
  instrumento: string;
  convocatoria: string;
  numeroConvocatoria: string | null;
  nivel1: string; // ESTADO / AUTONOMICA / LOCAL / OTROS
  nivel2: string;
  nivel3: string;
  bases: string | null;
  vistaEn: string;
  // When the BDNS stopped showing it (four years after the award): kept here regardless.
  retiradaEn?: string;
};

export type SubvencionesState = { convocatorias: Convocatoria[]; recibidas: Recibida[]; actualizado?: string; lastError?: string | null };

type Page<T> = { content: T[]; totalElements: number; last: boolean };

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// The API answers bursts with HTTP 429 (and fails with a 5xx now and then): one request at a time, a pause between them, and a
// longer wait before each of two retries.
async function api<T>(path: string, userAgent: string): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    await pause(attempt ? 15000 * attempt : 1200);
    const response = await fetch(`${API}${path}`, { headers: { "User-Agent": userAgent, Accept: "application/json" } });
    if ((response.status === 429 || response.status >= 500) && attempt < 2) continue;
    if (!response.ok) throw new Error(`BDNS ${path.split("?")[0]} HTTP ${response.status}`);
    return (await response.json()) as T;
  }
}

async function all<T>(path: string, userAgent: string): Promise<T[]> {
  const out: T[] = [];
  for (let page = 0; page < 20; page += 1) {
    const r = await api<Page<T>>(`${path}&page=${page}&pageSize=500`, userAgent);
    out.push(...r.content);
    if (r.last || !r.content.length) break;
  }
  return out;
}

export async function loadSubvenciones(kv: KVNamespace): Promise<SubvencionesState> {
  return (JSON.parse((await kv.get("subvenciones")) ?? "null") as SubvencionesState | null) ?? { convocatorias: [], recibidas: [] };
}

export async function syncSubvenciones(kv: KVNamespace, userAgent: string) {
  const config = I.bdns;
  const state = await loadSubvenciones(kv);
  const now = new Date().toISOString();
  const result = { convocatorias: 0, recibidas: 0, nuevas: 0, retiradas: 0, lastError: null as string | null };
  if (!config) return result;
  try {
    // Calls published by the council, with their budget (detail, read once) and the awards reported.
    type Conv = { numeroConvocatoria: string; fechaRecepcion: string; descripcion: string };
    const calls = await all<Conv>(`/convocatorias/busqueda?vpd=GE&organos=${config.organo}`, userAgent);
    const known = new Map(state.convocatorias.map((c) => [c.numero, c]));
    const convocatorias: Convocatoria[] = [];
    for (const c of calls) {
      const prev = known.get(c.numeroConvocatoria);
      let presupuesto = prev?.presupuesto ?? null;
      let tipo = prev?.tipo ?? null;
      if (!prev) {
        const detail = await api<{ presupuestoTotal?: number | null; tipoConvocatoria?: string | null }>(`/convocatorias?vpd=GE&numConv=${c.numeroConvocatoria}`, userAgent);
        presupuesto = detail.presupuestoTotal ?? null;
        tipo = detail.tipoConvocatoria ?? null;
      }
      const awards = await all<{ importe: number | null }>(`/concesiones/busqueda?vpd=GE&numeroConvocatoria=${c.numeroConvocatoria}`, userAgent);
      convocatorias.push({
        numero: c.numeroConvocatoria,
        fecha: c.fechaRecepcion,
        titulo: c.descripcion.replace(/\s+/g, " ").trim(),
        presupuesto,
        tipo,
        ...awardsOf(prev, awards.length, awards.reduce((n, a) => n + (a.importe ?? 0), 0), now)
      });
    }
    // A call that left the BDNS is kept as it was last seen.
    for (const c of state.convocatorias) if (!convocatorias.some((x) => x.numero === c.numero)) convocatorias.push(c);
    convocatorias.sort((a, b) => b.fecha.localeCompare(a.fecha));
    result.convocatorias = convocatorias.length;

    // Grants the council received.
    type Conc = { id: number; codConcesion: string; fechaConcesion: string; importe: number | null; instrumento: string; convocatoria: string; numeroConvocatoria: string | null; nivel1: string; nivel2: string; nivel3: string; urlBR: string | null };
    const received = await all<Conc>(`/concesiones/busqueda?vpd=GE&nifCif=${encodeURIComponent(config.nif)}`, userAgent);
    const byId = new Map(state.recibidas.map((r) => [r.id, r]));
    const seen = new Set<number>();
    for (const r of received) {
      seen.add(r.id);
      if (!byId.has(r.id)) result.nuevas += 1;
      byId.set(r.id, {
        id: r.id,
        codigo: r.codConcesion,
        fecha: r.fechaConcesion,
        importe: r.importe ?? 0,
        instrumento: (r.instrumento ?? "").trim(),
        convocatoria: (r.convocatoria ?? "").replace(/\s+/g, " ").trim(),
        numeroConvocatoria: r.numeroConvocatoria,
        nivel1: r.nivel1,
        nivel2: r.nivel2,
        nivel3: r.nivel3,
        bases: r.urlBR,
        vistaEn: now
      });
    }
    for (const r of byId.values()) {
      if (!seen.has(r.id) && !r.retiradaEn) {
        r.retiradaEn = now;
        result.retiradas += 1;
      }
    }
    const recibidas = [...byId.values()].sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id - a.id);
    result.recibidas = recibidas.length;
    await kv.put("subvenciones", JSON.stringify({ convocatorias, recibidas, actualizado: now, lastError: null } satisfies SubvencionesState));
  } catch (error) {
    result.lastError = error instanceof Error ? error.message : String(error);
    await kv.put("subvenciones", JSON.stringify({ ...state, lastError: result.lastError }));
  }
  console.log("syncSubvenciones", JSON.stringify(result));
  return result;
}

// ---------------------------------------------------------------------------
// Page

const eur = (v: number) => `${fmt(Math.round(v))} €`;
const eurShort = (v: number) => (v >= 1e6 ? `${(v / 1e6).toLocaleString("es-ES", { maximumFractionDigits: 1 })} M€` : v >= 1e3 ? `${fmt(Math.round(v / 1e3))} mil €` : `${fmt(Math.round(v))} €`);
const dmy = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
// "DIRECCIÓN GENERAL DEL LIBRO, DEL CÓMIC Y DE LA LECTURA" -> "Dirección General del Libro, del Cómic y de la Lectura".
const SMALL = new Set(["de", "del", "la", "las", "lo", "los", "el", "y", "e", "en", "para", "por", "a", "al", "con"]);
export const title = (s: string) =>
  s
    .toLowerCase()
    .split(/(\s+)/)
    .map((w, i) => (i > 0 && SMALL.has(w) ? w : w.replace(/^([(¿"«]?)([a-záéíóúñü])/, (_, a, b) => a + b.toUpperCase())))
    .join("");
export const short = (s: string, max = 160) => (s.length > max ? `${s.slice(0, max).replace(/\s+\S*$/, "")}…` : s);

// Who gives it, in plain words: the Diputación, the regional government or a State ministry.
export function grantor(r: Pick<Recibida, "nivel1" | "nivel2">): string {
  if (r.nivel1 === "AUTONOMICA") return r.nivel2 === "ANDALUCÍA" ? "Junta de Andalucía" : title(r.nivel2);
  if (r.nivel1 === "LOCAL") return title(r.nivel2).replace(/^Diputación Prov\. de /i, "Diputación de ");
  if (r.nivel1 === "ESTADO") return `Estado · ${title(r.nivel2).replace(/^Ministerio De /i, "Ministerio de ")}`;
  return title(r.nivel2 || r.nivel1);
}

export function renderSubvencionesPage(origin: string, state: SubvencionesState): string {
  const { convocatorias, recibidas } = state;
  const thisYear = new Date().getUTCFullYear();
  const years = [...new Set(recibidas.map((r) => Number(r.fecha.slice(0, 4))))].sort();
  const perYear = years.map((y) => ({ y, total: recibidas.filter((r) => r.fecha.startsWith(String(y))).reduce((n, r) => n + r.importe, 0), n: recibidas.filter((r) => r.fecha.startsWith(String(y))).length }));
  const total = recibidas.reduce((n, r) => n + r.importe, 0);
  const groups = new Map<string, { total: number; n: number }>();
  for (const r of recibidas) {
    const g = grantor(r);
    const v = groups.get(g) ?? { total: 0, n: 0 };
    groups.set(g, { total: v.total + r.importe, n: v.n + 1 });
  }
  const byGrantor = [...groups.entries()].sort((a, b) => b[1].total - a[1].total);
  const reported = convocatorias.filter((c) => c.concesiones > 0).length;
  const budgeted = convocatorias.reduce((n, c) => n + (c.presupuesto ?? 0), 0);
  const updated = state.actualizado ? dmy(state.actualizado) : null;

  const yearLabels = perYear.map((p) => (p.y === thisYear ? `${p.y} (en curso)` : String(p.y)));
  const yearTable = `<details class="chart-table"><summary>Ver datos</summary><div class="table-scroll" tabindex="0" role="region" aria-label="Subvenciones recibidas por año: datos"><table><caption class="sr-only">Subvenciones recibidas por año</caption><thead><tr><th scope="col">Año</th><th scope="col">Subvenciones</th><th scope="col">Importe</th></tr></thead><tbody>${perYear
    .map((p, i) => `<tr><td>${esc(yearLabels[i])}</td><td>${p.n}</td><td>${eur(p.total)}</td></tr>`)
    .join("")}</tbody></table></div>${hasGovernment ? `<p class="note">${governmentSource()}</p>` : ""}</details>`;
  const yearChart = vcolumns("Subvenciones recibidas por año", perYear.map((p, i) => ({ label: yearLabels[i], values: [p.total] })), {
    names: ["Recibido"],
    format: eur,
    valueFormat: eurShort,
    axisFormat: eurShort,
    niceMax,
    labelIndexes: perYear.map((_, i) => i),
    table: yearTable,
    bands: governmentBands(yearLabels)
  });
  const grantorTable = `<details class="chart-table"><summary>Ver datos</summary><div class="table-scroll" tabindex="0" role="region" aria-label="Quién da las subvenciones: datos"><table><caption class="sr-only">Quién da las subvenciones</caption><thead><tr><th scope="col">Quién</th><th scope="col">Subvenciones</th><th scope="col">Importe</th></tr></thead><tbody>${byGrantor
    .map(([g, v]) => `<tr><td>${esc(g)}</td><td>${v.n}</td><td>${eur(v.total)}</td></tr>`)
    .join("")}</tbody></table></div></details>`;
  const grantorChart = hbars(
    "Quién las da",
    byGrantor.map(([g, v]) => ({ label: g, value: v.total, tip: `${g}: ${eur(v.total)} en ${v.n} ${v.n === 1 ? "subvención" : "subvenciones"}` })),
    { format: eurShort, table: grantorTable }
  );

  const receivedRows = recibidas
    .map(
      (r) => `<tr>
          <td data-sort="${esc(r.fecha)}">${dmy(r.fecha)}</td>
          <td class="text">${esc(grantor(r))}<br /><span class="muted">${esc(title(r.nivel3))}</span></td>
          <td class="text">${r.numeroConvocatoria ? `<a href="${BDNS_WEB}/convocatorias/${esc(r.numeroConvocatoria)}" rel="noopener" title="${esc(r.convocatoria)}">${esc(short(r.convocatoria))}</a>` : esc(short(r.convocatoria))}${r.retiradaEn ? ' <span class="muted" title="La BDNS solo muestra cada concesión durante cuatro años; este sitio conserva la copia">· ya no está en la BDNS</span>' : ""}</td>
          <td data-sort="${r.importe}">${eur(r.importe)}</td>
        </tr>`
    )
    .join("");

  const callRows = convocatorias
    .map(
      (c) => `<tr>
          <td data-sort="${esc(c.fecha)}">${dmy(c.fecha)}</td>
          <td class="text"><a href="${BDNS_WEB}/convocatorias/${esc(c.numero)}" rel="noopener" title="${esc(c.titulo)}">${esc(short(c.titulo))}</a></td>
          <td data-sort="${c.presupuesto ?? 0}">${c.presupuesto ? eur(c.presupuesto) : "—"}</td>
          <td data-sort="${c.concesiones}">${c.concesiones ? `${fmt(c.concesiones)} · ${eur(c.importeConcedido)}${c.concesionesRetiradasEn ? ' <span class="muted" title="La BDNS solo muestra cada concesión durante cuatro años; este sitio conserva lo que leyó">· ya no están en la BDNS</span>' : ""}` : '<span class="limit-text">ninguna</span>'}</td>
        </tr>`
    )
    .join("");

  const empty = !state.actualizado
    ? `<section class="panel"><p>Los datos todavía no se han leído de la Base de Datos Nacional de Subvenciones: se consultan cada día a primera hora.</p></section>`
    : "";
  const body = `
      <section class="intro">
        <p class="eyebrow">${esc(I.ayuntamiento)} · Base de Datos Nacional de Subvenciones</p>
        <h1>Subvenciones</h1>
        <p class="lede">El dinero que el Ayuntamiento recibe de otras administraciones (la Diputación, la Junta y el Estado) y las ayudas que él mismo convoca para vecinos, clubes y asociaciones, según la base de datos oficial donde toda administración debe registrarlas.</p>
        <div class="tiles">
          ${tile(eurShort(total), "recibidos en subvenciones", undefined, years.length ? `${recibidas.length} desde ${years[0]}` : undefined)}
          ${byGrantor[0] ? tile(eurShort(byGrantor[0][1].total), `de ${byGrantor[0][0]}`, undefined, `${Math.round((100 * byGrantor[0][1].total) / (total || 1))} % del total`) : ""}
          ${tile(String(convocatorias.length), "convocatorias propias", undefined, budgeted ? `${eurShort(budgeted)} anunciados` : undefined)}
          ${tile(String(reported), reported === 1 ? "con sus concesiones publicadas" : "con sus concesiones publicadas", undefined, reported < convocatorias.length ? "a quién se dio y cuánto" : undefined)}
        </div>
      </section>
      ${empty}
      <section class="panel" aria-labelledby="s-recibe">
        <h2 id="s-recibe">Lo que recibe el Ayuntamiento</h2>
        <p>Subvenciones concedidas al Ayuntamiento por otras administraciones: para obras, empleo, servicios sociales, cultura… La base de datos solo las muestra durante cuatro años; este sitio guarda cada una desde que la lee, así que con el tiempo la serie irá más atrás.</p>
        ${yearChart}
        ${grantorChart}
        <h3>Una a una</h3>
        <div class="table-scroll is-tall" tabindex="0" role="region" aria-label="Subvenciones recibidas"><table class="budget-table">
          <thead><tr><th scope="col">Fecha</th><th scope="col" class="text">Quién la da</th><th scope="col" class="text">Para qué (convocatoria)</th><th scope="col" data-bars>Importe</th></tr></thead>
          <tbody>${receivedRows}</tbody>
        </table></div>
      </section>

      <section class="panel" aria-labelledby="s-reparte">
        <h2 id="s-reparte">Lo que reparte el Ayuntamiento</h2>
        <p>Las convocatorias de ayudas que el Ayuntamiento ha registrado en la base de datos. La Ley General de Subvenciones (art. 20) obliga a registrar también cada concesión: a quién se dio la ayuda y cuánto. ${reported === 0 && convocatorias.length ? `<strong>El Ayuntamiento no ha registrado ninguna concesión de sus ${convocatorias.length} convocatorias</strong>, así que no se puede saber por esta vía quién recibió ese dinero.` : `${reported} de ${convocatorias.length} convocatorias tienen sus concesiones registradas.`}</p>
        <div class="table-scroll" tabindex="0" role="region" aria-label="Convocatorias del Ayuntamiento"><table class="budget-table">
          <thead><tr><th scope="col">Registrada</th><th scope="col" class="text">Convocatoria</th><th scope="col">Presupuesto</th><th scope="col">Concesiones registradas</th></tr></thead>
          <tbody>${callRows}</tbody>
        </table></div>
        <p class="note">De las concesiones solo se muestra cuántas son y su importe total, no quién las recibió: muchas son ayudas a personas.</p>
      </section>

      <section class="panel" aria-labelledby="s-method">
        <h2 id="s-method">De dónde salen los datos</h2>
        <ul class="method">
          <li>Origen de los datos: Intervención General de la Administración del Estado, <a href="${BDNS_WEB}" rel="noopener">Base de Datos Nacional de Subvenciones</a> (Sistema Nacional de Publicidad de Subvenciones y Ayudas Públicas)${updated ? `, consultada por última vez el ${updated}` : ""}. La Intervención General no participa en este sitio ni lo respalda.</li>
          <li>Se consulta cada día: las convocatorias del Ayuntamiento como órgano convocante, cuántas concesiones tiene registradas cada una, y las concesiones cuyo beneficiario es el propio Ayuntamiento.</li>
          <li>Solo aparece lo que cada administración ha registrado. Una subvención que no se registró, o que se dio por otra vía (un convenio, una transferencia directa), no está aquí.</li>
        </ul>
      </section>`;

  return layout({
    title: "Subvenciones",
    description: `Subvenciones que recibe el ${I.ayuntamiento} (${eurShort(total)} desde ${years[0] ?? ""}) y las que convoca, según la Base de Datos Nacional de Subvenciones.`,
    canonical: `${origin}/subvenciones`,
    origin,
    active: "subvenciones",
    body
  });
}
