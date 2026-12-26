// The shell of the review pages (/admin/dijeron, /admin/curiosidades): the admin's top bar and
// styles (admin.css on the site's tokens, so light and dark follow, theme.js for the saved
// choice), tabs between the review queues, and a toolbar to filter, search and page through.
// The page is filtered on the server (query string), so a queue of thousands stays quick; the
// script (public/review.js) does the decisions, undo, bulk discard and keyboard shortcuts.

import I from "@instancia/instancia";
import { ASSET_VERSION, THEME_TOGGLE } from "./pages";

export const PAGE_SIZE = 30;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export type Estado = "pendientes" | "publicadas" | "descartadas";
export const ESTADOS: [Estado, string][] = [["pendientes", "Pendientes"], ["publicadas", "Publicadas"], ["descartadas", "Descartadas"]];

export type Query = { ver: Estado; q: string; filtros: Record<string, string>; orden: string; pagina: number };

export function readQuery(params: URLSearchParams, filtros: string[]): Query {
  const ver = (ESTADOS.find(([k]) => k === params.get("ver"))?.[0] ?? "pendientes") as Estado;
  return {
    ver,
    q: (params.get("q") ?? "").trim().slice(0, 100),
    filtros: Object.fromEntries(filtros.map((f) => [f, params.get(f) ?? ""])),
    orden: params.get("orden") ?? "",
    pagina: Math.max(1, Number(params.get("pagina")) || 1)
  };
}

/** Every word of the search appears in the item's text (accents and case ignored). */
export function searchMatch(q: string, text: string): boolean {
  const words = norm(q).split(/\s+/).filter(Boolean);
  const hay = norm(text);
  return words.every((w) => hay.includes(w));
}

export type Filter = { name: string; label: string; options: [string, string, number][] }; // value, label, count

function link(base: string, q: Query, change: Partial<Query> & { filtros?: Record<string, string> }): string {
  const next = { ...q, ...change, filtros: { ...q.filtros, ...(change.filtros ?? {}) } };
  const p = new URLSearchParams();
  if (next.ver !== "pendientes") p.set("ver", next.ver);
  if (next.q) p.set("q", next.q);
  for (const [k, v] of Object.entries(next.filtros)) if (v) p.set(k, v);
  if (next.orden) p.set("orden", next.orden);
  if (next.pagina > 1) p.set("pagina", String(next.pagina));
  const s = p.toString();
  return `${base}${s ? `?${s}` : ""}`;
}

export function reviewPage(opts: {
  base: string; // "/admin/dijeron"
  title: string;
  publicUrl: string;
  help: string;
  counts: Record<Estado, number>;
  query: Query;
  filters: Filter[];
  orders: [string, string][]; // value, label; the first is the default
  total: number; // after filters
  cards: string[]; // this page's cards
  otherQueues: { href: string; label: string; pending: number | null }[];
}): string {
  const { base, query: q } = opts;
  const pages = Math.max(1, Math.ceil(opts.total / PAGE_SIZE));
  const from = opts.total ? (q.pagina - 1) * PAGE_SIZE + 1 : 0;
  const to = Math.min(opts.total, q.pagina * PAGE_SIZE);
  const filtered = Boolean(q.q || Object.values(q.filtros).some(Boolean));
  const queues = [
    `<a class="adm-tab" href="/admin">Panel</a>`,
    `<a class="adm-tab is-active" href="${base}" aria-current="page">${esc(opts.title)}${opts.counts.pendientes ? ` <span class="badge">${opts.counts.pendientes}</span>` : ""}</a>`,
    ...opts.otherQueues.map((o) => `<a class="adm-tab" href="${o.href}">${esc(o.label)}${o.pending ? ` <span class="badge">${o.pending}</span>` : ""}</a>`)
  ];
  const states = ESTADOS.map(
    ([k, label]) => `<a class="rv-seg${q.ver === k ? " is-on" : ""}" href="${link(base, q, { ver: k, pagina: 1 })}"${q.ver === k ? ' aria-current="true"' : ""}>${label} <span data-count="${k}">${opts.counts[k]}</span></a>`
  ).join("");
  const selects = opts.filters
    .filter((f) => f.options.length > 1 || q.filtros[f.name])
    .map(
      (f) =>
        `<label class="rv-field"><span>${esc(f.label)}</span><select name="${f.name}"><option value="">Todos</option>${f.options
          .map(([v, l, n]) => `<option value="${esc(v)}"${q.filtros[f.name] === v ? " selected" : ""}>${esc(l)} (${n})</option>`)
          .join("")}</select></label>`
    )
    .join("");
  const order = opts.orders.length > 1
    ? `<label class="rv-field"><span>Orden</span><select name="orden">${opts.orders.map(([v, l], i) => `<option value="${i ? v : ""}"${(q.orden || "") === (i ? v : "") ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`
    : "";
  const pager = pages > 1
    ? `<nav class="rv-pager" aria-label="Páginas">${q.pagina > 1 ? `<a class="button small secondary" href="${link(base, q, { pagina: q.pagina - 1 })}" rel="prev">← Anteriores</a>` : "<span></span>"}<span class="muted">Página ${q.pagina} de ${pages}</span>${q.pagina < pages ? `<a class="button small secondary" href="${link(base, q, { pagina: q.pagina + 1 })}" rel="next">Siguientes →</a>` : "<span></span>"}</nav>`
    : "";
  const empty = filtered
    ? `<div class="panel rv-empty"><p>Nada con estos filtros.</p><p><a href="${link(base, q, { q: "", filtros: Object.fromEntries(Object.keys(q.filtros).map((k) => [k, ""])), pagina: 1 })}">Quitar los filtros</a></p></div>`
    : q.ver === "pendientes"
      ? `<div class="panel rv-empty"><p class="rv-done">✓ No queda nada por revisar.</p></div>`
      : `<div class="panel rv-empty"><p>Nada aquí todavía.</p></div>`;
  const main = `
  <div class="rv-intro"><p class="muted">${opts.help}</p><button type="button" class="adm-link adm-plain rv-keys-btn" aria-expanded="false" aria-controls="rv-keys">Atajos de teclado</button></div>
  <div id="rv-keys" class="panel rv-keys" hidden><dl><dt>j / k</dt><dd>siguiente / anterior</dd><dt>p</dt><dd>publicar</dd><dt>d</dt><dd>descartar</dd><dt>o</dt><dd>abrir el documento</dd><dt>n</dt><dd>escribir una nota</dd><dt>x</dt><dd>seleccionar</dd><dt>z</dt><dd>deshacer la última</dd><dt>/</dt><dd>buscar</dd></dl></div>
  <form class="rv-bar" method="get" action="${base}">
    <div class="rv-segs" role="group" aria-label="Estado">${states}</div>
    ${q.ver !== "pendientes" ? `<input type="hidden" name="ver" value="${q.ver}" />` : ""}
    <label class="rv-field rv-search"><span>Buscar</span><input type="search" name="q" value="${esc(q.q)}" placeholder="Palabras del título, la cita, la empresa…" /></label>
    ${selects}${order}
    <noscript><button class="button small" type="submit">Filtrar</button></noscript>
  </form>
  <div class="rv-status"><p class="muted" aria-live="polite">${opts.total ? `${from}–${to} de ${opts.total}` : "0"}${filtered ? ` (filtrado de ${opts.counts[q.ver]})` : ""}</p>
    <div class="rv-bulk" hidden><span class="rv-bulk-n"></span> <button type="button" class="button small secondary" data-bulk="descartada">Descartar seleccionadas</button> <button type="button" class="adm-link adm-plain" data-bulk="ninguna">Quitar selección</button></div></div>
  <div class="rv-list">${opts.cards.join("") || empty}</div>
  ${pager}`;
  return `<!doctype html><html lang="es" class="v2"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><meta name="robots" content="noindex, nofollow" /><title>Revisar: ${esc(opts.title)} · ${esc(I.municipio)}</title>${adminStyles(ASSET_VERSION)}</head>
<body class="admin-body rv-body" data-base="${base}">
${adminFrame({ subtitle: "Revisar", nav: `<nav class="adm-tabs" aria-label="Colas de revisión">${queues.join("")}</nav>`, title: `Revisar: ${esc(opts.title)}`, actions: `<a href="${opts.publicUrl}" class="adm-link">Página pública</a>${THEME_TOGGLE}`, main, mainClass: "rv-main" })}
<div class="rv-toast" role="status" hidden><span></span><button type="button" class="adm-link adm-plain" data-undo>Deshacer</button></div>
<script src="/review.js?v=${ASSET_VERSION}" defer></script></body></html>`;
}

// The admin pages' shell, in the site's design (v2.css): a navy side menu with the logo and the
// sections, a top bar with the title and the actions, then the content. On phones the menu
// becomes a band at the top with the sections side by side.
export const ADMIN_FONTS = `<link rel="preconnect" href="https://fonts.googleapis.com" /><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin /><link href="https://fonts.googleapis.com/css2?family=Inter:wght@500..800&family=Instrument+Sans:ital,wght@0,400..700;1,400&display=swap" rel="stylesheet" />`;

export function adminStyles(version: string): string {
  return `${ADMIN_FONTS}<link rel="stylesheet" href="/styles.css?v=${version}" /><link rel="stylesheet" href="/v2.css?v=${version}" /><link rel="stylesheet" href="/admin.css?v=${version}" /><script src="/theme.js?v=${version}"></script>`;
}

export function adminFrame(o: { subtitle: string; nav: string; title: string; titleExtra?: string; actions: string; main: string; mainClass?: string }): string {
  return `<div class="adm-app"><aside class="adm-side"><a class="adm-brand" href="/admin"><img src="/logo.png?v=2" width="36" height="36" alt="" /><span><strong>Transparencia</strong><small>${o.subtitle}</small></span></a>${o.nav}<a class="adm-side-link" href="/">Ver la web →</a></aside><div class="adm-column"><header class="adm-top"><div class="adm-top-in"><div class="adm-title"><h1>${o.title}</h1>${o.titleExtra ?? ""}</div><div class="adm-top-actions">${o.actions}</div></div></header><main class="adm-main${o.mainClass ? ` ${o.mainClass}` : ""}">${o.main}</main></div></div>`;
}

/** The decision bar at the bottom of each card. */
export function actionBar(opts: { estado: "publicada" | "descartada" | null; fecha: string | null; nota: string; extra?: string }): string {
  const state = opts.estado
    ? `<span class="rv-state is-${opts.estado}">${opts.estado === "publicada" ? "Publicada" : "Descartada"}${opts.fecha ? ` el ${opts.fecha.slice(0, 10).split("-").reverse().join("/")}` : ""}</span>`
    : "";
  return `<div class="rv-actions">
      <label class="rv-pick" title="Seleccionar (x)"><input type="checkbox" class="rv-select" aria-label="Seleccionar" /></label>
      ${state}${opts.extra ?? ""}
      <details class="rv-note"${opts.nota ? " open" : ""}><summary>Nota pública</summary><input type="text" name="nota" maxlength="500" placeholder="Opcional: se muestra en la página pública" value="${esc(opts.nota)}" /></details>
      <span class="rv-buttons">${opts.estado !== "descartada" ? `<button type="button" class="button small secondary" data-estado="descartada" title="Descartar (d)">Descartar</button>` : ""}${opts.estado ? `<button type="button" class="button small secondary" data-estado="pendiente">A pendiente</button>` : ""}<button type="button" class="button small" data-estado="publicada" title="Publicar (p)">${opts.estado === "publicada" ? "Guardar" : "Publicar"}</button></span>
    </div>`;
}
