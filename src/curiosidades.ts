// /curiosidades: details in what the council publishes that a neighbour would find striking
// (sweets bought by emergency procedure, a mechanical bull, an antique Georgian desk added to a
// furniture contract), quoted from the document and linked to the original.
//
// 1. Candidates, computed when needed from what the site already holds: the words of
//    src/curiosidadesTemas.json (shared with tools/curiosidades/buscar.py) in the minor
//    contracts' titles, the Junta de Gobierno's agreements, the board's summaries and the major
//    contracts; and two signals from the figures (a minor contract processed as an emergency, a
//    modification just under the 20 % limit). No AI. Candidates found offline in full texts
//    (tools/curiosidades, OCR of the annexes) are added with POST /admin/curiosidades/anadir.
// 2. Review: nothing is public until the operator publishes it (/admin/curiosidades). Publishing
//    keeps a copy of the candidate, so the public page doesn't depend on recomputing it.
// 3. Notice: the daily run tells the operator's Telegram chat what is new to review.
//
// Striking is not irregular: the page says so, and shows the document's words, not opinions.

import I from "@instancia/instancia";
import TEMAS_JSON from "./curiosidadesTemas.json";
import type { MajorContract } from "./companies";
import type { MinorContract } from "./fiestas";
import type { SesionJunta } from "./junta";
import { anchor } from "./juntaPages";
import { esc, layout, tile } from "./pages";
import { actionBar, type Estado, type Filter, PAGE_SIZE, type Query, reviewPage, searchMatch } from "./reviewShell";

export const TEMAS = TEMAS_JSON as Record<string, string[]>;
// Candidates with no words, only a signal from the figures.
export const TEMA_SENALES = "Trámites y cifras";
// Junta items that name an activity and an applicant (a licence for "venta de bebidas"), not
// something the council buys or does.
const JUNTA_FUERA = new Set(["licencias", "urbanismo", "tramite"]);

const COMPILED = Object.entries(TEMAS).map(([tema, ps]) => [tema, ps.map((p) => new RegExp(p.startsWith("\\b") ? p : `(?<![a-zñ])${p}`, "g"))] as const);

export type Curiosidad = {
  id: string; // "contrato:<id>", "junta:<session>:<n>", "tablon:<id>", "mayor:<id>", "externa:<id>"
  fuente: string; // "Contrato menor", "Junta de Gobierno", "Tablón", "Contrato", "Texto completo"
  fecha: string | null;
  titulo: string;
  enlace: string;
  importe: number | null;
  empresa: string | null;
  temas: string[];
  palabras: string[];
  cita: string | null; // the document's words around the first match, when the title isn't all
  senales: string[]; // "Tramitado por emergencia (plazo: 1 año)"
  // Priced rows of a table that hold a match (offline OCR of the annexes): "mesa antigua de roble,
  // estilo georgiano… 690,00". The reviewer ticks which ones the page shows.
  partidas?: Partida[];
};
export type Partida = { texto: string; importe: number };

export type Revision = { estado: "publicada" | "descartada"; nota?: string; fecha: string; item?: Curiosidad };

/** The copy kept when publishing: only the priced rows the reviewer ticked (by index). */
export function publicada(item: Curiosidad, elegidas: unknown): Curiosidad {
  if (!item.partidas?.length) return item;
  const keep = new Set(Array.isArray(elegidas) ? elegidas.filter((n): n is number => Number.isInteger(n)) : []);
  return { ...item, partidas: item.partidas.filter((_, i) => keep.has(i)) };
}
export type Revisiones = Record<string, Revision>;

export const KV_REVISION = "curiosidades-revision";
export const KV_EXTERNAS = "curiosidades-externas";
export const KV_AVISOS = "curiosidades-avisos";

// ---------------------------------------------------------------------------------------------
// Words

/** Accents removed and lower case, with the index in the original of each folded character. */
function fold(text: string): { n: string; at: number[] } {
  let n = "";
  const at: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const f = text[i].normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    for (const ch of f) {
      n += ch;
      at.push(i);
    }
  }
  return { n, at };
}

const flat = (s: string) => s.replace(/\s+/g, " ").trim();

/** The themes and words found, and where the first match starts in the original text. */
export function palabras(text: string, ignorar: string[] = []): { temas: string[]; palabras: string[]; primera: number | null } {
  const { n, at } = fold(text);
  // A match that is a word of the supplier's name ("El Patio Antigüedades") is not a detail.
  const skip = ignorar.flatMap((name) => fold(name).n.match(/[a-zñ]{5,}/g) ?? []);
  const temas: string[] = [];
  const words = new Set<string>();
  let primera: number | null = null;
  for (const [tema, res] of COMPILED) {
    let hit = false;
    for (const re of res) {
      re.lastIndex = 0;
      for (const m of n.matchAll(re)) {
        const w = m[0].trim();
        if (skip.some((s) => s.startsWith(w) || w.startsWith(s))) continue;
        hit = true;
        words.add(w);
        const start = at[m.index!];
        if (primera === null || start < primera) primera = start;
      }
    }
    if (hit) temas.push(tema);
  }
  return { temas, palabras: [...words].sort(), primera };
}

const DNI = /\b\d{1,2}\.?\d{3}\.?\d{3}\s?-?\s?[A-Za-z]\b|\b[XYZ]-?\d{7}-?[A-Z]\b/g;

/** The original text around a position, ID numbers masked. */
export function cita(text: string, at: number, width = 140): string {
  const lo = Math.max(0, at - width);
  const hi = Math.min(text.length, at + width);
  return `${lo ? "…" : ""}${flat(text.slice(lo, hi)).replace(DNI, "[DNI]")}${hi < text.length ? "…" : ""}`;
}

// ---------------------------------------------------------------------------------------------
// Candidates

type Contrato = MinorContract & { duplicadoDe?: string | null; importeConIva?: number | null };
type Anuncio = { id: string; fechaPublicacion: string; titulo?: string; resumen: string; link: string; procedimiento?: string };
export type Fuentes = { contratos: Contrato[]; junta: SesionJunta[]; anuncios: Anuncio[]; mayores: MajorContract[]; externas: Curiosidad[] };

const isoDmy = (d: string) => (/^\d\d\/\d\d\/\d{4}$/.test(d) ? `${d.slice(6)}-${d.slice(3, 5)}-${d.slice(0, 2)}` : d || null);

/** Every candidate, newest first. A document with words and a signal is one candidate. */
export function candidatas(f: Fuentes): Curiosidad[] {
  const out: Curiosidad[] = [];
  const add = (base: Omit<Curiosidad, "temas" | "palabras" | "cita" | "senales">, texto: string, opts: { senales?: string[]; ignorar?: string[]; citar?: boolean } = {}) => {
    const p = palabras(texto, opts.ignorar);
    const senales = opts.senales ?? [];
    if (!p.temas.length && !senales.length) return;
    out.push({
      ...base,
      temas: p.temas.length ? p.temas : [TEMA_SENALES],
      palabras: p.palabras,
      cita: opts.citar && p.primera !== null ? cita(texto, p.primera) : null,
      senales
    });
  };

  for (const c of f.contratos) {
    if (c.duplicadoDe) continue;
    const empresa = c.personaFisica ? "persona física" : c.adjudicatario;
    const emergencia = /emergencia/i.test(c.tramitacion ?? "");
    // The company's name counts here: in a notice that says only a title, "Golosinas Ramírez" is news.
    add(
      { id: `contrato:${c.id}`, fuente: "Contrato menor", fecha: c.fecha ?? c.año ?? null, titulo: flat(c.titulo), enlace: c.url, importe: c.importeConIva ?? c.importe, empresa },
      `${c.titulo} · ${c.personaFisica ? "" : (c.adjudicatario ?? "")}`,
      { senales: emergencia ? [`Tramitado por emergencia${c.duracion ? ` (plazo: ${flat(c.duracion)})` : ""}`] : [] }
    );
  }

  for (const s of f.junta) {
    for (const p of s.puntos) {
      if (p.vacio || p.encabezado || JUNTA_FUERA.has(p.categoria)) continue;
      const texto = `${p.titulo}\n${p.acuerdo ?? ""}`;
      add(
        { id: `junta:${s.id}:${anchor(s, p)}`, fuente: "Junta de Gobierno", fecha: s.fecha, titulo: flat(p.titulo), enlace: `/junta-de-gobierno/${s.id}#${anchor(s, p)}`, importe: p.importe, empresa: p.empresas.join(", ") || null },
        texto,
        { citar: texto.length > 300 }
      );
    }
  }

  for (const e of f.anuncios) {
    if (!e.resumen) continue; // withdrawn for personal data
    add(
      { id: `tablon:${e.id}`, fuente: "Tablón", fecha: isoDmy(e.fechaPublicacion), titulo: flat(e.titulo || e.procedimiento || "Anuncio"), enlace: `/p/${e.id}`, importe: null, empresa: null },
      `${e.titulo ?? ""}\n${e.resumen}`,
      { citar: true }
    );
  }

  for (const c of f.mayores) {
    const m = /el (\d+(?:,\d+)?) ?% del precio/.exec(c.nota ?? "");
    const pct = m ? Number(m[1].replace(",", ".")) : null;
    const empresa = c.personaFisica ? "persona física" : c.adjudicatario;
    add(
      { id: `mayor:${c.id}`, fuente: "Contrato", fecha: c.fecha, titulo: flat(c.objeto || c.documento), enlace: c.enlace, importe: c.importeConIva ?? c.importe, empresa },
      `${c.objeto}\n${c.documento}\n${c.nota ?? ""}`,
      { senales: pct !== null && pct >= 15 && pct < 20 ? [`Modificación del ${m![1]} % del precio de adjudicación: el límite de una modificación no prevista es el 20 % (art. 205 de la Ley de Contratos)`] : [], ignorar: c.adjudicatario ? [c.adjudicatario] : [] }
    );
  }

  // A full text read offline joins the curated contract's own candidate (the desk and the 19,998 %
  // are one contract): its words and quote are added, the id stays the contract's.
  for (const e of f.externas) {
    const own = out.find((c) => c.id === `mayor:${e.id.replace(/^externa:/, "")}`);
    if (!own) {
      out.push(e);
      continue;
    }
    own.temas = [...new Set([...e.temas, ...own.temas.filter((t) => t !== TEMA_SENALES)])];
    own.palabras = [...new Set([...own.palabras, ...e.palabras])].sort();
    own.cita = e.cita;
    own.senales = [...new Set([...own.senales, ...e.senales])];
    own.partidas = e.partidas;
  }
  return out.sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? ""));
}

// ---------------------------------------------------------------------------------------------
// Review and notices

export async function loadRevisiones(kv: KVNamespace): Promise<Revisiones> {
  return (await kv.get<Revisiones>(KV_REVISION, "json")) ?? {};
}
export async function loadExternas(kv: KVNamespace): Promise<Curiosidad[]> {
  return (await kv.get<Curiosidad[]>(KV_EXTERNAS, "json")) ?? [];
}

/** A candidate sent by the offline tool, checked: what the page will show must be well formed. */
export function externa(body: unknown): Curiosidad | null {
  const b = body as Record<string, unknown> | null;
  const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const id = str(b?.id, 80);
  const titulo = str(b?.titulo, 400);
  const enlace = str(b?.enlace, 400);
  const citaTexto = str(b?.cita, 1200);
  if (!id || !/^[\w:.-]+$/.test(id) || !titulo || !enlace || !/^https:\/\//.test(enlace) || !citaTexto) return null;
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 120)).slice(0, 20) : []);
  const temas = list(b?.temas).filter((t) => t in TEMAS || t === TEMA_SENALES);
  const fecha = str(b?.fecha, 10);
  return {
    id: `externa:${id}`,
    fuente: str(b?.fuente, 40) ?? "Texto completo",
    fecha: fecha && /^\d{4}(-\d\d-\d\d)?$/.test(fecha) ? fecha : null,
    titulo,
    enlace,
    importe: typeof b?.importe === "number" && Number.isFinite(b.importe) ? b.importe : null,
    empresa: str(b?.empresa, 200),
    temas: temas.length ? temas : [TEMA_SENALES],
    palabras: list(b?.palabras),
    cita: citaTexto.replace(DNI, "[DNI]"),
    senales: list(b?.senales),
    partidas: Array.isArray(b?.partidas)
      ? (b.partidas as unknown[])
          .flatMap((x) => {
            const p = x as { texto?: unknown; importe?: unknown };
            return typeof p?.texto === "string" && p.texto.trim() && typeof p.importe === "number" && Number.isFinite(p.importe) && p.importe > 0 ? [{ texto: p.texto.trim().slice(0, 400).replace(DNI, "[DNI]"), importe: p.importe }] : [];
          })
          .slice(0, 30)
      : []
  };
}

/** Pending candidates the operator has not been told about yet. */
export function novedades(todas: Curiosidad[], revisiones: Revisiones, avisados: Set<string>): Curiosidad[] {
  return todas.filter((c) => !revisiones[c.id] && !avisados.has(c.id));
}

/** The Telegram message for the operator (plain text). */
export function mensajeAviso(origin: string, nuevas: Curiosidad[], pendientes: number): string {
  const lines = nuevas.slice(0, 8).map((c) => `• ${c.titulo.length > 110 ? `${c.titulo.slice(0, 109)}…` : c.titulo} (${c.fuente}${c.senales.length ? ", emergencia o cifra" : `: ${c.palabras.slice(0, 3).join(", ")}`})`);
  return [
    `Curiosidades: ${nuevas.length === 1 ? "1 nueva" : `${nuevas.length} nuevas`} para revisar${pendientes > nuevas.length ? ` (${pendientes} pendientes en total)` : ""}.`,
    "",
    ...lines,
    ...(nuevas.length > 8 ? [`… y ${nuevas.length - 8} más.`] : []),
    "",
    `${origin}/admin/curiosidades`
  ].join("\n");
}

// ---------------------------------------------------------------------------------------------
// Pages

const eur = (n: number) => `${n.toLocaleString("es-ES", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })} €`;
const dmy = (iso: string | null) => (iso ? (iso.length === 10 ? iso.split("-").reverse().join("/") : iso.slice(0, 4)) : "");

function tarjeta(c: Curiosidad, revision: Revision | undefined, admin: boolean): string {
  const external = /^https?:/.test(c.enlace);
  // A minor contract since 2024 says no amount: the card says so rather than leave a gap.
  const amount = c.importe !== null ? eur(c.importe) : c.fuente === "Contrato menor" ? "importe no publicado" : "";
  const meta = [esc(c.fuente), c.fecha ? dmy(c.fecha) : "", amount, c.empresa ? esc(c.empresa) : ""].filter(Boolean).join(" · ");
  const rows = c.partidas ?? [];
  // Nothing ticked until the reviewer picks (the desk and the chair, not the whole table); an
  // item already published shows what was picked.
  const picked = new Set((revision?.item?.partidas ?? []).map((p) => p.texto));
  const chosen = new Set(rows.flatMap((p, i) => (picked.has(p.texto) ? [i] : [])));
  const partidas = rows.length
    ? admin
      ? `<fieldset class="dh-candidatos"><legend>Partidas con precio (marca las que se publican)</legend>${rows.map((p, i) => `<label><input type="checkbox" name="p" value="${i}"${chosen.has(i) ? " checked" : ""} /> <strong>${eur(p.importe)}</strong> ${esc(p.texto)}</label>`).join("")}</fieldset>`
      : `<ul class="dh-hechos">${rows.map((p) => `<li><strong>${eur(p.importe)}</strong> · ${esc(p.texto)}</li>`).join("")}</ul>${rows.length > 1 ? `<p><strong>Suman ${eur(rows.reduce((n, p) => n + p.importe, 0))}</strong> <span class="muted">(IVA incluido, según el documento)</span></p>` : ""}`
    : "";
  const actions = admin
    ? `<p class="muted">Palabras: ${c.palabras.map((w) => `<em>${esc(w)}</em>`).join(", ") || "—"}</p>
      ${actionBar({ estado: revision?.estado ?? null, fecha: revision?.fecha ?? null, nota: revision?.nota ?? "" })}`
    : "";
  return `<article class="panel dh-card${admin ? " rv-card" : ""}"${admin ? ` data-id="${esc(c.id)}" data-open="${esc(c.enlace)}" tabindex="-1"` : ` id="${esc(c.id.replace(/[^a-z0-9-]/gi, "-"))}"`}>
      <p class="dh-meta"><span class="chip chip-tablon">${esc(c.temas[0])}</span> <span class="muted">${meta}</span></p>
      <h3><a href="${esc(c.enlace)}"${external ? ' rel="noopener"' : ""}>${esc(c.titulo)}</a></h3>
      ${c.cita && !(rows.length && !admin) ? `<blockquote class="dh-cita">«${esc(c.cita)}»</blockquote>` : ""}
      ${partidas}
      ${c.senales.map((s) => `<p class="note">${esc(s)}</p>`).join("")}
      ${revision?.nota ? `<p class="note"><strong>Nota:</strong> ${esc(revision.nota)}</p>` : ""}
      ${actions}
    </article>`;
}

export function renderCuriosidadesPage(origin: string, revisiones: Revisiones, contadores = ""): string {
  const list = Object.values(revisiones)
    .filter((r): r is Revision & { item: Curiosidad } => r.estado === "publicada" && Boolean(r.item))
    .sort((a, b) => (b.item.fecha ?? "").localeCompare(a.item.fecha ?? ""));
  const temas = [...Object.keys(TEMAS), TEMA_SENALES].filter((t) => list.some((r) => r.item.temas[0] === t));
  const body = `
      <section class="intro">
        <p class="eyebrow">${esc(I.ayuntamiento)} · en sus propios documentos</p>
        <h1>Curiosidades</h1>
        <p class="lede">Detalles de los contratos, acuerdos y anuncios del Ayuntamiento que llaman la atención: qué se compra, para qué y cómo se tramita. Cada uno lleva las palabras del documento y el enlace al original.</p>
        <p>Que algo llame la atención no quiere decir que sea irregular: muchas de estas compras son normales en un ayuntamiento. Se publican para que cualquiera pueda verlas y preguntar.</p>
        <p class="muted">Desde 2024, los anuncios de contratos menores no dicen cuánto cuesta cada uno, aunque el artículo 63.4 de la Ley de Contratos del Sector Público obliga a publicar el importe. Por eso muchos aparecen con «importe no publicado».</p>
        <div class="tiles">
          ${tile(String(list.length), list.length === 1 ? "curiosidad" : "curiosidades")}
          ${temas.slice(0, 3).map((t) => tile(String(list.filter((r) => r.item.temas[0] === t).length), t.toLowerCase())).join("")}
        </div>
      </section>
      ${contadores}
      ${
        list.length
          ? temas
              .map((t, i) => `<section aria-labelledby="t-${i}"><h2 id="t-${i}">${esc(t)}</h2>${list.filter((r) => r.item.temas[0] === t).map((r) => tarjeta(r.item, r, false)).join("")}</section>`)
              .join("")
          : `<section class="panel"><p>Todavía no hay ninguna publicada. Se revisan a mano antes de aparecer aquí.</p></section>`
      }
      <section class="panel" aria-labelledby="cu-metodo">
        <h2 id="cu-metodo">Cómo se hace</h2>
        <ul class="method">
          <li><strong>Búsqueda.</strong> Se buscan palabras por temas (dulces, mobiliario, regalos, viajes, fiestas, animales…) en los títulos de los contratos, los acuerdos de la Junta de Gobierno, los anuncios del tablón y el texto completo de los contratos mayores. También se marcan los contratos menores tramitados por emergencia y las modificaciones de contrato justo por debajo del 20 % que permite la ley. No se usa IA.</li>
          <li><strong>Revisión.</strong> Una persona lee cada candidata y el documento original antes de publicarla. La mayoría se descarta.</li>
          <li><strong>Personas.</strong> Si un contrato se adjudica a una persona física, no se da su nombre.</li>
        </ul>
      </section>`;
  return layout({
    title: "Curiosidades",
    description: `Detalles llamativos de los contratos, acuerdos y anuncios del ${I.ayuntamiento}, con las palabras del documento y el enlace al original.`,
    canonical: `${origin}/curiosidades`,
    origin,
    active: "curiosidades",
    body
  });
}

export const CURIOSIDADES_FILTROS = ["tema", "fuente", "palabra"];

/** Candidates not yet reviewed (also kept in KV for /admin, which doesn't compute them). */
export const curiosidadesPendientes = (todas: Curiosidad[], revisiones: Revisiones) => todas.filter((c) => !revisiones[c.id]).length;

export function renderCuriosidadesAdmin(todas: Curiosidad[], revisiones: Revisiones, q: Query, otherQueues: { href: string; label: string; pending: number | null }[]): string {
  // A published item whose candidate no longer comes up (a word removed from the list) still shows.
  const byId = new Map(todas.map((c) => [c.id, c]));
  for (const [id, r] of Object.entries(revisiones)) if (r.item && !byId.has(id)) byId.set(id, r.item);
  const all = [...byId.values()].sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? ""));
  const estadoDe = (c: Curiosidad): Estado => (!revisiones[c.id] ? "pendientes" : revisiones[c.id].estado === "publicada" ? "publicadas" : "descartadas");
  const counts = { pendientes: 0, publicadas: 0, descartadas: 0 } as Record<Estado, number>;
  for (const c of all) counts[estadoDe(c)]++;
  const inState = all.filter((c) => estadoDe(c) === q.ver);
  const keysOf: Record<string, (c: Curiosidad) => string[]> = { tema: (c) => c.temas.slice(0, 1), fuente: (c) => [c.fuente], palabra: (c) => [...new Set(c.palabras.map((w) => w.toLowerCase()))] };
  const labels: Record<string, string> = { tema: "Tema", fuente: "Fuente", palabra: "Palabra" };
  const filters: Filter[] = CURIOSIDADES_FILTROS.map((name) => {
    const seen = new Map<string, number>();
    for (const c of inState) for (const k of keysOf[name](c)) seen.set(k, (seen.get(k) ?? 0) + 1);
    const options = [...seen].map(([k, n]) => [k, k, n] as [string, string, number]);
    // Words: the most frequent first, which is where the noise is; the rest by name.
    options.sort((a, b) => (name === "palabra" ? b[2] - a[2] : 0) || a[1].localeCompare(b[1], "es"));
    return { name, label: labels[name], options: options.slice(0, 80) };
  });
  let shown = inState.filter(
    (c) =>
      CURIOSIDADES_FILTROS.every((f) => !q.filtros[f] || keysOf[f](c).includes(q.filtros[f])) &&
      (!q.q || searchMatch(q.q, [c.titulo, c.cita ?? "", c.empresa ?? "", c.fuente, ...c.palabras, ...(c.partidas ?? []).map((p) => p.texto)].join(" ")))
  );
  if (q.orden === "antiguas") shown = [...shown].reverse();
  else if (q.orden === "importe") shown = [...shown].sort((a, b) => (b.importe ?? -1) - (a.importe ?? -1));
  const page = shown.slice((q.pagina - 1) * PAGE_SIZE, q.pagina * PAGE_SIZE);
  return reviewPage({
    base: "/admin/curiosidades",
    title: "Curiosidades",
    publicUrl: "/curiosidades",
    help: "Abre el original (o) antes de publicar. Descarta lo que sea ruido: una palabra en otro sentido, un nombre propio. Si una palabra solo trae ruido, fíltrala, selecciona todo (x) y descártalo de una vez.",
    counts,
    query: q,
    filters,
    orders: [["", "Más recientes"], ["antiguas", "Más antiguas"], ["importe", "Mayor importe"]],
    total: shown.length,
    cards: page.map((c) => tarjeta(c, revisiones[c.id], true)),
    otherQueues
  });
}
