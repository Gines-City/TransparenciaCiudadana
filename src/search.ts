// Search (/buscar, /api/buscar and the bot's /buscar): word search over what the site already
// publishes: board and BOP notices (title, summary, key facts, agenda), minor contracts
// (title, company, department), Pleno items and questions, and companies. The full text of the
// PDFs is deliberately not searched: many notices name private individuals, and the site
// should not become a way to look people up.
//
// Matching ignores accents, case and plural endings, expands a few synonyms, and needs every
// word of the query (or a synonym) to appear. A case-file number (1234/2026) or a BOP CVE
// finds its documents directly.

import { buildCompanies } from "./companies";
import type { FeedItem } from "./feeds";
import type { MinorContract } from "./fiestas";
import { sessionHref } from "./plenoPages";
import { puntoAnchor } from "./pleno";
import type { SesionPublicada } from "./plenoSync";
import type { Norma, NormaTexto } from "./normativa";
import { CATEGORIAS, isAgreement } from "./junta";
import type { SesionJuntaPublicada } from "./juntaSync";

export type Kind = "norma" | "anuncio" | "pleno" | "junta" | "contrato" | "empresa";
export type Hit = { kind: Kind; title: string; url: string; date: string | null; text: string; meta: string; score: number };

export type SearchDoc = Doc;
type Doc = {
  kind: Kind;
  title: string;
  url: string;
  date: string | null;
  text: string; // shown as the snippet
  meta: string;
  refs: string[]; // case files, CVEs: matched exactly
  fields: { tokens: Set<string>; weight: number }[];
};

// ---------------------------------------------------------------------------------------
// Text normalisation

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const STOP = new Set(
  "a al ante con contra de del desde el en entre hacia hasta la las lo los para por que se sin sobre su sus un una unos unas y o u e ni es son fue ha han mas muy ya este esta estos estas ese esa eso como cuando donde quien cual".split(" ")
);

// Light Spanish stemming, plurals only: drop a final "s", then an "e" after a consonant, so
// "deportes" = "deporte" and "jardines" = "jardín" meet at the same stem; "luces" = "luz".
function stem(w: string): string {
  if (/^\d/.test(w) || w.length <= 3) return w;
  if (w.length > 4 && w.endsWith("ces")) return `${w.slice(0, -3)}z`;
  let s = w.endsWith("s") ? w.slice(0, -1) : w;
  if (s.length > 3 && s.endsWith("e") && !/[aeiou]e$/.test(s)) s = s.slice(0, -1);
  return s;
}

export function tokens(s: string): string[] {
  return fold(s)
    .split(/[^a-z0-9ñ]+/)
    .filter((w) => w && (w.length > 1 || /\d/.test(w)) && !STOP.has(w))
    .map(stem);
}

// Words that mean the same for a neighbour, in either direction (already folded and stemmed).
const SYNONYMS: string[][] = [
  ["ayuda", "subvencion", "beca", "bonificacion"],
  ["basura", "residuo", "limpieza", "contenedor"],
  ["empleo", "trabajo", "oposicion", "selectivo", "interino"],
  ["obra", "reforma", "urbanizacion", "rehabilitacion", "pavimentacion"],
  ["fiesta", "festejo", "feria"],
  ["multa", "sancion"],
  ["impuesto", "tributo", "tasa", "ibi", "ordenanza fiscal"],
  ["colegio", "escuela", "ceip", "educacion"],
  ["policia", "seguridad"],
  ["parque", "jardin", "zona verde"],
  ["luz", "alumbrado", "electricidad"],
  ["agua", "abastecimiento", "saneamiento"],
  ["deporte", "polideportivo", "deportivo"],
  ["mayor", "tercera edad"],
  ["licencia", "permiso", "autorizacion"]
].map((group) => group.map((w) => tokens(w).join(" ")));

function alternatives(token: string): string[] {
  const group = SYNONYMS.find((g) => g.includes(token));
  // The word itself first, then its synonyms.
  return group ? [token, ...group.filter((w) => w !== token && !w.includes(" "))] : [token];
}

// Case files (938/2026), decrees (2026-3595) and BOP CVEs, compared without leading zeros.
const REF = /\b(\d{1,6}\/(?:19|20)\d{2}|(?:19|20)\d{2}-\d{1,6}|BOP-[A-Z]{2}-\d{4}-\d{6})\b/gi;
export function refKey(ref: string): string {
  const r = ref.trim().toUpperCase();
  if (r.startsWith("BOP-")) return r;
  const file = r.match(/^(\d{1,6})\/(\d{4})$/);
  if (file) return `E${file[2]}-${Number(file[1])}`;
  const decree = r.match(/^(\d{4})-(\d{1,6})$/);
  return decree ? `R${decree[1]}-${Number(decree[2])}` : r;
}

// ---------------------------------------------------------------------------------------
// Index

const field = (text: string | null | undefined, weight: number) => ({ tokens: new Set(tokens(text ?? "")), weight });
const eur = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const plural = (n: number, one: string, many: string) => `${n.toLocaleString("es-ES")} ${n === 1 ? one : many}`;
const dmy = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");

export function buildIndex(items: FeedItem[], sessions: SesionPublicada[], contracts: MinorContract[], normas: { norma: Norma; texto: NormaTexto }[] = [], junta: SesionJuntaPublicada[] = []): Doc[] {
  const docs: Doc[] = [];
  // Regulations: the regulation itself and each of its articles (full text: they name no one).
  for (const { norma, texto } of normas) {
    const url = `/normativa/${norma.slug}`;
    docs.push({ kind: "norma", title: norma.titulo, url, date: null, text: norma.resumen ?? `${norma.tipo}${norma.articulos ? ` · ${norma.articulos} artículos` : ""}`, meta: norma.tipo, refs: [], fields: [field(norma.titulo, 4), field((norma.temas ?? []).join(" "), 4), field(norma.resumen, 2), field(norma.tituloSede, 1)] });
    for (const b of texto.bloques) {
      if (b.tipo !== "articulo" && b.tipo !== "disposicion" && b.tipo !== "anexo") continue;
      const body = b.parrafos.join(" ");
      docs.push({
        kind: "norma",
        title: `${b.etiqueta}${b.titulo ? `. ${b.titulo}` : ""}`,
        url: `${url}#${b.ancla}`,
        date: null,
        text: body.slice(0, 400),
        meta: norma.titulo,
        refs: [],
        fields: [field(b.titulo, 3), field(body, 1), field(norma.titulo, 1)]
      });
    }
  }
  for (const i of items) {
    if (i.source === "contrato") continue; // indexed from the contracts, with their company page
    docs.push({
      kind: "anuncio",
      title: i.title,
      url: i.url,
      date: i.date.slice(0, 10),
      text: i.summary,
      meta: i.source === "bop" ? "BOP" : i.categoria ?? "Tablón",
      refs: [...(i.expedientes ?? []), ...(i.resoluciones ?? []), ...(i.source === "bop" ? [i.url.split("/").pop()!] : [])].map(refKey),
      fields: [
        field(i.title, 3),
        field(`${i.categoria ?? ""} ${i.procedimiento ?? ""}`, 1.5),
        field(i.summary, 1),
        field((i.datos ?? []).map((d) => d.valor).join(" "), 1),
        field((i.puntos ?? []).map((p) => p.texto).join(" "), 1)
      ]
    });
  }

  const { companies } = buildCompanies(contracts);
  const pageOf = new Map<string, string>();
  for (const c of companies) {
    for (const k of c.contracts) pageOf.set(k.id, `/empresas/${c.slug}`);
    docs.push({
      kind: "empresa",
      title: c.name,
      url: `/empresas/${c.slug}`,
      date: null,
      text: `${plural(c.contracts.length, "contrato menor", "contratos menores")}${c.major.length ? ` y ${plural(c.major.length, "contrato mayor", "contratos mayores")}` : ""}${c.withAmount ? `; importes publicados: ${eur.format(c.amount)}` : ""}.`,
      meta: "Empresa",
      refs: [],
      fields: [field([c.name, ...c.spellings].join(" "), 3)]
    });
  }
  for (const c of contracts) {
    const amount = c.importe !== null ? eur.format(c.importe) : "importe no publicado";
    docs.push({
      kind: "contrato",
      title: c.titulo,
      url: pageOf.get(c.id) ?? c.url,
      date: c.fecha ?? (c.año ? `${c.año}-01-01` : null),
      text: [c.adjudicatario, amount, c.unidad].filter(Boolean).join(" · "),
      meta: c.fecha ? dmy(c.fecha) : c.año ?? "",
      refs: c.expediente ? [refKey(c.expediente)] : [],
      fields: [field(c.titulo, 3), field(c.adjudicatario, 3), field(c.unidad, 1)]
    });
  }

  for (const s of sessions) {
    const href = sessionHref(s, sessions);
    const when = `Pleno ${s.tipo ?? ""} del ${dmy(s.fecha)}`.replace(/\s+/g, " ");
    for (const p of s.puntos) {
      const result = p.resultado ? `${p.resultado}${p.unanimidad ? " por unanimidad" : ""}` : "";
      docs.push({
        kind: "pleno",
        title: p.titulo,
        url: `${href}#${puntoAnchor(p)}`,
        date: s.fecha,
        text: [p.proponente && `Propuesta de ${p.proponente}`, result].filter(Boolean).join(" · "),
        meta: when,
        refs: p.expedientes.map(refKey),
        fields: [field(p.titulo, 3), field(p.proponente, 1)]
      });
    }
    for (const q of s.intervenciones) {
      docs.push({
        kind: "pleno",
        title: q.texto,
        url: href,
        date: s.fecha,
        text: `${q.tipo === "pregunta" ? "Pregunta" : "Ruego"} de ${q.concejal}${q.grupo ? ` (${q.grupo})` : ""}`,
        meta: when,
        refs: [],
        fields: [field(q.texto, 2), field(`${q.concejal} ${q.grupo ?? ""}`, 1.5)]
      });
    }
  }
  // Junta de Gobierno: each agreement (procedural items left out), with its redacted extract.
  for (const s of junta) {
    const when = `Junta de Gobierno del ${dmy(s.fecha)}`;
    for (const p of s.puntos) {
      if (!isAgreement(p)) continue;
      docs.push({
        kind: "junta",
        title: p.titulo,
        url: `/junta-de-gobierno/${s.id}#p-${p.numero}`,
        date: s.fecha,
        text: [CATEGORIAS[p.categoria].nombre, p.importe ? eur.format(p.importe) : "", p.acuerdo ?? ""].filter(Boolean).join(" · ").slice(0, 400),
        meta: when,
        refs: p.expedientes.map(refKey),
        fields: [field(p.titulo, 3), field(p.empresas.join(" "), 3), field(p.acuerdo, 1), field((p.detalles ?? []).map((d) => d.texto).join(" "), 1)]
      });
    }
  }
  return docs;
}

// ---------------------------------------------------------------------------------------
// Query

// Case files (not decrees or CVEs) and the documents that cite each one (src/casePage.ts).
export function caseFiles(docs: Doc[]): Map<string, Doc[]> {
  const map = new Map<string, Doc[]>();
  for (const d of docs) for (const r of new Set(d.refs)) if (r.startsWith("E")) map.set(r, [...(map.get(r) ?? []), d]);
  return map;
}
// "E2021-7162" <-> "7162-2021", the page's address.
export const caseFileSlug = (key: string) => key.replace(/^E(\d{4})-(\d+)$/, "$2-$1");
export const caseFileKey = (slug: string) => {
  const m = slug.match(/^(\d{1,6})-((?:19|20)\d{2})$/);
  return m ? `E${m[2]}-${Number(m[1])}` : null;
};

export type Results = { query: string; total: number; hits: Hit[]; counts: Record<Kind, number> };

export function search(docs: Doc[], query: string, options: { kind?: Kind; limit?: number } = {}): Results {
  const counts: Record<Kind, number> = { norma: 0, anuncio: 0, pleno: 0, junta: 0, contrato: 0, empresa: 0 };
  const q = query.trim().slice(0, 200);
  const refs = [...q.matchAll(REF)].map((m) => refKey(m[1]));
  const words = tokens(q.replace(REF, " "));
  if (!refs.length && !words.length) return { query: q, total: 0, hits: [], counts };

  // Inverse document frequency, so rare words weigh more than common ones.
  const df = (w: string) => docs.reduce((n, d) => n + (d.fields.some((f) => f.tokens.has(w)) ? 1 : 0), 0);
  const idf = new Map<string, number>();
  const wanted = words.map((w, i) => {
    // The last word may still be being typed: prefixes of 3+ letters count too.
    const alts = alternatives(w);
    for (const a of alts) idf.set(a, Math.log(1 + docs.length / (1 + df(a))));
    return { alts, prefix: i === words.length - 1 && w.length >= 3 ? w : null };
  });

  const year = Number(new Date().getUTCFullYear());
  const scored: Hit[] = [];
  for (const d of docs) {
    let score = 0;
    if (refs.length) {
      if (!refs.every((r) => d.refs.includes(r))) continue;
      score += 10;
    }
    let all = true;
    for (const { alts, prefix } of wanted) {
      let best = 0;
      for (const f of d.fields) {
        // A synonym counts, but less than the word itself.
        for (const a of alts) if (f.tokens.has(a)) best = Math.max(best, f.weight * (idf.get(a) ?? 1) * (a === alts[0] ? 1 : 0.5));
        if (!best && prefix) for (const t of f.tokens) if (t.startsWith(prefix)) { best = Math.max(best, f.weight * 0.6); break; }
      }
      if (!best) { all = false; break; }
      score += best;
    }
    if (!all) continue;
    // Newer first among similar matches; an exact phrase in the title goes up.
    const age = d.date ? Math.max(0, year - Number(d.date.slice(0, 4))) : 0;
    score *= 1 / (1 + age * 0.08);
    if (words.length > 1 && fold(d.title).includes(fold(q))) score *= 1.5;
    // A company whose name starts with the query: its page before its contracts.
    if (d.kind === "empresa" && tokens(d.title)[0]?.startsWith(words[0] ?? "\u0000")) score *= 1.5;
    counts[d.kind] += 1;
    if (!options.kind || d.kind === options.kind) scored.push({ kind: d.kind, title: d.title, url: d.url, date: d.date, text: d.text, meta: d.meta, score });
  }
  scored.sort((a, b) => b.score - a.score || (b.date ?? "").localeCompare(a.date ?? ""));
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return { query: q, total, hits: scored.slice(0, options.limit ?? 200), counts };
}

// Character positions of the query words in a text (accent-insensitive), for <mark>.
export function highlightRanges(text: string, query: string): [number, number][] {
  const folded = [...text].map((c) => fold(c).slice(0, 1) || c).join("");
  const words = tokens(query.replace(REF, " ")).flatMap(alternatives);
  const ranges: [number, number][] = [];
  const re = /[a-z0-9ñ]+/g;
  for (const m of folded.matchAll(re)) {
    const w = stem(m[0]);
    if (words.some((q) => w === q || (q.length >= 3 && w.startsWith(q)))) ranges.push([m.index!, m.index! + m[0].length]);
  }
  return ranges;
}

// ---------------------------------------------------------------------------------------
// Suggestions for the search box (/api/sugerencias): up to 3 hits of each kind and 9 in all,
// the kinds in the order of their best hit. "marcas" are [start, end) code-point ranges of the
// query words in the title, for the box to highlight.

const SUGGEST_LABELS: Record<Kind, string> = {
  norma: "Normativa",
  empresa: "Empresas",
  anuncio: "Anuncios",
  pleno: "Pleno",
  junta: "Junta de Gobierno",
  contrato: "Contratos"
};

export type Suggestions = {
  q: string;
  total: number;
  grupos: { tipo: Kind; etiqueta: string; total: number; resultados: { titulo: string; url: string; detalle: string; marcas: [number, number][] }[] }[];
};

export function suggestions(q: string, results: Results | null, origin = "", perKind = 3, max = 9): Suggestions {
  if (!results?.hits.length) return { q, total: 0, grupos: [] };
  const groups = new Map<Kind, Suggestions["grupos"][number]>();
  let shown = 0;
  for (const hit of results.hits) {
    if (shown >= max) break;
    let group = groups.get(hit.kind);
    if (!group) groups.set(hit.kind, (group = { tipo: hit.kind, etiqueta: SUGGEST_LABELS[hit.kind], total: results.counts[hit.kind], resultados: [] }));
    if (group.resultados.length >= perKind) continue;
    const titulo = [...hit.title].length > 120 ? `${[...hit.title].slice(0, 119).join("")}…` : hit.title;
    group.resultados.push({ titulo, url: origin && hit.url.startsWith(`${origin}/`) ? hit.url.slice(origin.length) : hit.url, detalle: hit.date && !/\d{2}\/\d{2}\/\d{4}/.test(hit.meta) ? [hit.meta, hit.date.slice(0, 10).split("-").reverse().join("/")].filter(Boolean).join(" · ") : hit.meta, marcas: highlightRanges(titulo, q) });
    shown++;
  }
  return { q, total: results.total, grupos: [...groups.values()] };
}
