// /prensa: the council's own newspaper and magazines (El Periódico de Gines, the Feria
// magazine), copied whole so what they said stays on record and can later be set against what
// was done (contracts, budget, Pleno). Nothing is read or extracted from them yet: each issue
// is listed with a link to the original and to this site's copy.
//
// Issues come from the council's list of publications (I.prensa.listado) and, since the list
// stopped linking the newspaper, from trying its file names month by month (I.prensa.sondeos):
// a HEAD request per name, a few dozen per run until the back catalogue is covered, then only
// the last months. Copies are large (10–40 MB), so a few are made per run and streamed to R2.

import { esTransitorio, mensajeDe } from "./fallos";
import I from "@instancia/instancia";
import { type Cambio, porRevisar, type Vigilado } from "./cambios";
import { madridToday } from "./deadlines";
import { esc, layout, tile } from "./pages";

export type Publicacion = {
  id: string; // "el-periodico-de-gines-2023-04", "revista-de-feria-2026"
  titulo: string;
  tipo: string;
  año: number | null;
  mes: number | null; // 1-12
  origen: string;
  // listado: linked from the council's list; sondeo: found by its file name, not linked.
  fuente: "listado" | "sondeo";
  encontradaEn: string;
  // Last-Modified of the original: roughly when it was uploaded.
  subidaEn?: string | null;
  copia?: { clave: string; bytes: number; sha256: string; guardadoEn: string };
  fallos?: number;
  problema?: string;
  // Change checks (src/cambios.ts): what the server last said about the original (HEAD), and
  // since when it is no longer at its address.
  http?: { modificado: string | null; etag: string | null; bytes: number | null };
  retiradaEn?: string;
} & Vigilado;

export type PrensaState = {
  publicaciones: Publicacion[];
  // Months (yyyy-mm) already tried for each probed publication.
  sondeado?: Record<string, string>;
  // Last time the list was read and the names tried (once a day; copies run daily too).
  ultimaBusqueda?: string;
  ultimaEjecucion?: string;
  lastError?: string | null;
};

export type StoreDeps = {
  // Streams the response body to R2 under prensa/<id>.pdf with its record; returns the record.
  store: (pub: Publicacion, response: Response) => Promise<{ clave: string; bytes: number; sha256: string; guardadoEn: string }>;
  // Streams a changed original to R2 as the next version; null when its bytes are the same after all.
  version?: (pub: Publicacion, response: Response) => Promise<Cambio | null>;
  userAgent: string;
};

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const MESES_TITULO = MESES.map((m) => m[0].toUpperCase() + m.slice(1));
const COPIES_PER_RUN = 18; // daily (3 an hour until 2026-12-17)
export const PRENSA_MAX_FAILURES = 5;
const PROBE_MONTHS_PER_RUN = 72;
// Recent months are tried again on every run: an issue is often uploaded weeks late.
const RECENT_MONTHS = 3;
// Change checks: a HEAD request per issue, each issue about once a week.
const CHECKS_PER_RUN = 72;
const CHECK_GAP_HOURS = 7 * 24;

function slug(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function idFor(tipo: string, año: number | null, mes: number | null, fallback: string): string {
  if (año === null) return `${slug(tipo)}-${slug(fallback)}`;
  return `${slug(tipo)}-${año}${mes ? `-${String(mes).padStart(2, "0")}` : ""}`;
}

function titleFor(tipo: string, año: number | null, mes: number | null): string {
  return `${tipo}${mes ? ` · ${MESES_TITULO[mes - 1]}` : ""}${año ? ` ${año}` : ""}`;
}

// Year and month from the label ("El Periódico de Gines – Abril 2015") or, failing that, the
// file name ("revista-feria-18", "periodico-gines-abril-23").
function dateOf(label: string, file: string): { año: number | null; mes: number | null } {
  const text = `${label} ${file}`.toLowerCase();
  const mesIndex = MESES.findIndex((m) => text.includes(m));
  const full = label.match(/\b(19|20)\d{2}\b/)?.[0] ?? file.match(/(?:19|20)\d{2}/)?.[0];
  const short = file.match(/[-_](\d{2})(?:[-_.]|$)/)?.[1];
  const año = full ? Number(full) : short ? 2000 + Number(short) : null;
  return { año, mes: mesIndex >= 0 ? mesIndex + 1 : null };
}

const decode = (value: string) =>
  value
    .replace(/<[^>]+>/g, " ")
    .replace(/&#8211;|&ndash;/g, "–")
    .replace(/&amp;/g, "&")
    .replace(/&#0?39;|&#8217;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// The publications linked from the list page, keeping only the kinds in I.prensa.tipos.
export function parseListing(html: string, now: string): Publicacion[] {
  const config = I.prensa!;
  const out = new Map<string, Publicacion>();
  for (const m of html.matchAll(/<a\b[^>]*href="([^"]+\.pdf)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const label = decode(m[2]).replace(/^[–-]\s*/, "");
    if (!label) continue; // image links repeat a labelled one
    const href = m[1].replace(/^http:/, "https:");
    const file = decodeURIComponent(href.slice(href.lastIndexOf("/") + 1)).replace(/\.pdf$/i, "");
    const tipo = config.tipos.find((t) => t.patron.test(label) || t.patron.test(file))?.nombre;
    if (!tipo) continue;
    const { año, mes } = dateOf(label, file);
    const id = idFor(tipo, año, mes, file);
    if (!out.has(id)) out.set(id, { id, titulo: titleFor(tipo, año, mes), tipo, año, mes, origen: href, fuente: "listado", encontradaEn: now });
  }
  return [...out.values()];
}

function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

function fill(template: string, month: string): string {
  const [y, m] = month.split("-");
  return template.replace("{mes}", MESES[Number(m) - 1]).replace("{aaaa}", y).replace("{aa}", y.slice(2));
}

async function probe(url: string, userAgent: string): Promise<{ found: boolean; modified: string | null }> {
  const response = await fetch(url, { method: "HEAD", headers: { "User-Agent": userAgent }, redirect: "follow" });
  const found = response.ok && /pdf/i.test(response.headers.get("content-type") ?? "");
  const modified = response.headers.get("last-modified");
  return { found, modified: modified ? new Date(modified).toISOString() : null };
}

export async function loadPrensa(kv: KVNamespace): Promise<PrensaState> {
  return (JSON.parse((await kv.get("prensa")) ?? "null") as PrensaState | null) ?? { publicaciones: [] };
}

export async function syncPrensa(kv: KVNamespace, deps: StoreDeps) {
  const now = new Date().toISOString();
  const state = await loadPrensa(kv);
  const byId = new Map(state.publicaciones.map((p) => [p.id, p]));
  const result = { listed: 0, probed: 0, found: [] as string[], copied: [] as string[], failed: [] as string[], checked: 0, changed: [] as { pub: Publicacion; cambio: Cambio }[], removed: [] as string[], lastError: null as string | null };
  const config = I.prensa;
  if (!config) return result;
  const add = (p: Publicacion) => {
    const known = byId.get(p.id);
    if (!known) {
      byId.set(p.id, p);
      result.found.push(p.id);
    } else if (p.fuente === "listado" && known.fuente === "sondeo") {
      // Found by its name first, linked later: the list's address and label win.
      byId.set(p.id, { ...known, origen: p.origen, fuente: "listado" });
    }
  };

  const thisMonth = madridToday().slice(0, 7);
  const backlogLeft = (config.sondeos ?? []).some((s) => (state.sondeado?.[s.tipo] ?? "") < monthsBetween(s.desde, thisMonth).slice(-RECENT_MONTHS - 1)[0]);
  const discover = backlogLeft || !state.ultimaBusqueda || Date.parse(now) - Date.parse(state.ultimaBusqueda) > 20 * 3600 * 1000;
  if (discover) try {
    const response = await fetch(config.listado, { headers: { "User-Agent": deps.userAgent } });
    if (!response.ok) throw new Error(`listado HTTP ${response.status}`);
    const listed = parseListing(await response.text(), now);
    result.listed = listed.length;
    listed.forEach(add);
  } catch (error) {
    result.lastError = error instanceof Error ? error.message : String(error);
  }

  // Month-by-month names: the back catalogue a few dozen months per run, then the last months.
  const sondeado = { ...(state.sondeado ?? {}) };
  for (const s of discover ? config.sondeos ?? [] : []) {
    const all = monthsBetween(s.desde, thisMonth);
    const done = sondeado[s.tipo] ?? "";
    const recent = all.slice(-RECENT_MONTHS);
    const backlog = all.filter((m) => m > done && !recent.includes(m)).slice(0, PROBE_MONTHS_PER_RUN);
    for (const month of [...backlog, ...recent]) {
      const [y, m] = month.split("-").map(Number);
      const id = idFor(s.tipo, y, m, month);
      if (byId.has(id)) continue;
      for (const template of s.plantillas) {
        const url = fill(template, month);
        try {
          result.probed += 1;
          const hit = await probe(url, deps.userAgent);
          if (hit.found) {
            add({ id, titulo: titleFor(s.tipo, y, m), tipo: s.tipo, año: y, mes: m, origen: url, fuente: "sondeo", encontradaEn: now, subidaEn: hit.modified });
            break;
          }
        } catch (error) {
          result.lastError = `${url}: ${error instanceof Error ? error.message : String(error)}`;
        }
      }
    }
    const lastBacklog = backlog.at(-1);
    if (lastBacklog && lastBacklog > done) sondeado[s.tipo] = lastBacklog;
  }

  // Copies, oldest missing first so the back catalogue is covered in order.
  const toCopy = [...byId.values()]
    .filter((p) => !p.copia && (p.fallos ?? 0) < PRENSA_MAX_FAILURES)
    .sort((a, b) => (a.fallos ?? 0) - (b.fallos ?? 0) || (a.año ?? 0) - (b.año ?? 0) || (a.mes ?? 0) - (b.mes ?? 0))
    .slice(0, COPIES_PER_RUN);
  for (const p of toCopy) {
    try {
      const response = await fetch(p.origen, { headers: { "User-Agent": deps.userAgent } });
      if (!response.ok || !/pdf/i.test(response.headers.get("content-type") ?? "")) throw new Error(`HTTP ${response.status} ${response.headers.get("content-type") ?? ""}`);
      const modified = response.headers.get("last-modified");
      if (modified && !p.subidaEn) p.subidaEn = new Date(modified).toISOString();
      p.copia = await deps.store(p, response);
      delete p.fallos;
      delete p.problema;
      result.copied.push(p.id);
    } catch (error) {
      p.problema = mensajeDe(error).slice(0, 200);
      // The council's website being down costs the issue no try.
      if (esTransitorio(p.problema)) result.lastError = `${p.origen}: ${p.problema}`;
      else p.fallos = (p.fallos ?? 0) + 1;
      result.failed.push(p.id);
    }
  }

  // Copies already made: is the original still there, and still the same file?
  if (deps.version) {
    const copied = [...byId.values()].filter((p) => p.copia && !result.copied.includes(p.id));
    for (const p of porRevisar(copied, CHECKS_PER_RUN, Date.parse(now), CHECK_GAP_HOURS)) {
      try {
        const found = await revisar(p, deps, now);
        result.checked += 1;
        if (found === "retirada") result.removed.push(p.id);
        else if (found) result.changed.push({ pub: p, cambio: found });
      } catch (error) {
        result.lastError = `${p.origen}: ${error instanceof Error ? error.message : String(error)}`;
      }
    }
  }

  const publicaciones = [...byId.values()].sort((a, b) => a.tipo.localeCompare(b.tipo) || (b.año ?? 0) - (a.año ?? 0) || (b.mes ?? 0) - (a.mes ?? 0));
  const ultimaBusqueda = discover ? now : state.ultimaBusqueda;
  await kv.put("prensa", JSON.stringify({ publicaciones, sondeado, ultimaBusqueda, ultimaEjecucion: now, lastError: result.lastError } satisfies PrensaState));
  console.log("syncPrensa", JSON.stringify(result));
  return result;
}

const headers = (r: Response) => {
  const modified = r.headers.get("last-modified");
  const length = Number(r.headers.get("content-length") ?? "NaN");
  return { modificado: modified ? new Date(modified).toISOString() : null, etag: r.headers.get("etag"), bytes: Number.isFinite(length) ? length : null };
};

/**
 * Whether what the server now says about the original differs from what was copied. Without an
 * earlier HEAD to compare with, the size and upload date recorded with the copy are used.
 */
export function parecidoDistinto(p: Publicacion, now: { modificado: string | null; etag: string | null; bytes: number | null }): boolean {
  const bytes = p.cambios?.at(-1)?.bytes ?? p.copia?.bytes ?? null;
  if (now.bytes !== null && bytes !== null && now.bytes !== bytes) return true;
  if (p.http) return (now.etag !== null && p.http.etag !== null && now.etag !== p.http.etag) || (now.modificado !== null && p.http.modificado !== null && now.modificado !== p.http.modificado);
  return now.modificado !== null && Boolean(p.subidaEn) && now.modificado !== p.subidaEn;
}

// One issue: a HEAD request, and a download only if the server says the file is different.
async function revisar(p: Publicacion, deps: StoreDeps, now: string): Promise<Cambio | "retirada" | null> {
  const head = await fetch(p.origen, { method: "HEAD", headers: { "User-Agent": deps.userAgent }, redirect: "follow" });
  if (head.status === 404 || head.status === 410) {
    p.revisadoEn = now;
    if (p.retiradaEn) return null;
    p.retiradaEn = now;
    return "retirada";
  }
  if (!head.ok) throw new Error(`HEAD ${head.status}`);
  delete p.retiradaEn;
  const seen = headers(head);
  let cambio: Cambio | null = null;
  if (parecidoDistinto(p, seen)) {
    const response = await fetch(p.origen, { headers: { "User-Agent": deps.userAgent } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    cambio = await deps.version!(p, response);
    if (cambio) p.cambios = [...(p.cambios ?? []), cambio];
  }
  p.http = seen;
  p.revisadoEn = now;
  return cambio;
}

// ---------------------------------------------------------------------------
// Page

const dmy = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "—");
const mb = (bytes: number) => `${(bytes / 1024 / 1024).toLocaleString("es-ES", { maximumFractionDigits: 1 })} MB`;

export function renderPrensaPage(origin: string, state: PrensaState): string {
  const pubs = state.publicaciones;
  const tipos = (I.prensa?.tipos ?? []).map((t) => t.nombre).filter((t) => pubs.some((p) => p.tipo === t));
  const copied = pubs.filter((p) => p.copia).length;
  const unlinked = pubs.filter((p) => p.fuente === "sondeo").length;
  const years = pubs.map((p) => p.año).filter((y): y is number => y !== null);

  const section = (tipo: string) => {
    const list = pubs.filter((p) => p.tipo === tipo);
    const rows = list
      .map(
        (p) => `<tr>
            <th scope="row">${esc(p.mes ? `${MESES_TITULO[p.mes - 1]} ${p.año ?? ""}` : String(p.año ?? p.titulo))}${p.fuente === "sondeo" ? ' <span class="muted" title="El Ayuntamiento subió este número a su web pero no lo enlaza en su lista de publicaciones">· no enlazado</span>' : ""}</th>
            <td>${dmy(p.subidaEn)}</td>
            <td>${p.retiradaEn ? `<span class="muted" title="Desde el ${dmy(p.retiradaEn)}">Ya no está en su web</span>` : `<a href="${esc(p.origen)}" rel="noopener">Original</a>`} · ${p.copia ? `<a href="/archivo/prensa/${esc(p.id)}.pdf">Copia</a> <span class="muted">(${mb(p.copia.bytes)})</span>` : '<span class="muted">copia pendiente</span>'}${(p.cambios ?? []).map((c) => ` · <a href="/archivo/prensa/${esc(p.id)}.v${c.version}.pdf">versión ${c.version}</a> <span class="muted">(cambiado, visto el ${dmy(c.detectadoEn)})</span>`).join("")}</td>
          </tr>`
      )
      .join("");
    return `<section class="panel" aria-labelledby="pr-${esc(list[0]?.id.replace(/-\d.*$/, "") ?? "x")}">
        <h2 id="pr-${esc(list[0]?.id.replace(/-\d.*$/, "") ?? "x")}">${esc(tipo)} <span class="muted">· ${list.length} ${list.length === 1 ? "número" : "números"}</span></h2>
        <div class="table-scroll" tabindex="0" role="region" aria-label="${esc(tipo)}"><table class="budget-table">
          <thead><tr><th scope="col">Número</th><th scope="col">En la web desde</th><th scope="col">PDF</th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>
      </section>`;
  };

  const body = `
      <section class="intro">
        <p class="eyebrow">${esc(I.ayuntamiento)} · lo que dijo</p>
        <h1>Periódico y revistas municipales</h1>
        <p class="lede">Lo que el Ayuntamiento contó en sus propias publicaciones: el periódico municipal y la revista de la Feria. Se guarda una copia de cada número para poder comparar, más adelante, lo que se anunció con lo que se hizo: los contratos, el presupuesto y los acuerdos del Pleno.</p>
        <p><a href="/dijeron-hicieron"><strong>Lo que dijeron y lo que hicieron</strong></a>: las obras, compras y proyectos que cuentan estos números, junto a los contratos y acuerdos que los respaldan o no.${unlinked ? ` ${unlinked} números no aparecen en la <a href="${esc(I.prensa?.listado ?? "")}" rel="noopener">lista de publicaciones</a> del Ayuntamiento, aunque están subidos a su web; se han encontrado por su nombre de archivo.` : ""}</p>
        <div class="tiles">
          ${tile(String(pubs.length), "números", undefined, years.length ? `de ${Math.min(...years)} a ${Math.max(...years)}` : undefined)}
          ${tile(String(copied), "con copia guardada")}
        </div>
      </section>
      ${tipos.map(section).join("")}
      <section class="panel" aria-labelledby="pr-method">
        <h2 id="pr-method">Cómo se reúnen</h2>
        <ul class="method">
          <li>Cada día se revisa la <a href="${esc(I.prensa?.listado ?? "")}" rel="noopener">página de publicaciones</a> del Ayuntamiento y se guardan los números nuevos del periódico y de la revista de Feria; otros documentos de esa página (como el plano turístico) no se incluyen.</li>
          <li>El periódico dejó de enlazarse en esa página en 2015, pero se siguen subiendo números con el mismo nombre de archivo. Por eso también se prueba, mes a mes, si existe un número con ese nombre.</li>
          <li>La copia es el PDF tal cual, sin cambios; su huella SHA-256 está en <code>/archivo/prensa/&lt;número&gt;.json</code>. «En la web desde» es la fecha en que el servidor del Ayuntamiento dice que se subió el archivo.</li>
          <li>Cada número se vuelve a comprobar más o menos una vez por semana. Si el Ayuntamiento lo sustituye, se guarda también la versión nueva, sin tocar la primera; si lo quita de su web, se indica. Todo queda en <a href="/cambios">documentos cambiados</a>.</li>
        </ul>
      </section>`;

  return layout({
    title: "Periódico y revistas municipales",
    description: `Copias del periódico municipal y de la revista de Feria del ${I.ayuntamiento}: ${pubs.length} números${years.length ? ` de ${Math.min(...years)} a ${Math.max(...years)}` : ""}, para comparar lo que se dijo con lo que se hizo.`,
    canonical: `${origin}/prensa`,
    origin,
    active: "prensa",
    body
  });
}
