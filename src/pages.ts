// Server-rendered pages. Every page shares one layout (header, navigation, footer) so
// the site reads as one product: Publicaciones (/), Procedimientos, Cifras, and the
// detail pages for a board entry (/p/<id>) and a BOP notice (/bop/<CVE>).

import type { Vigilado } from "./cambios";
import I from "@instancia/instancia";
import { COMMIT, LICENSE_NAME, REPO_URL } from "./version";
import type { AiProvenance } from "./extract";
import { type Bloqueo, GRACE_DAYS, lockDate, type Privacidad } from "./privacy";
import { hbars, vcolumns } from "./charts";
import type { ArchiveRecord, BoardEntry, BopNotice } from "./worker";
import { daysBetween, madridToday, nextPleno, openDeadlines, type Deadline, type PlenoInfo } from "./deadlines";
import { normasCitadas } from "./normaLinks";
import type { Norma } from "./normativa";
import { qrSvg } from "./qr";
import { isV2 } from "./uiVariant";
import { layoutV2 } from "./layoutV2";

export const SITE_NAME = "Transparencia Ciudadana";
const TOWN = I.municipio;
// Stylesheet and script URLs change with every deploy, so a page never loads an older copy.
export const ASSET_VERSION = (COMMIT ?? "dev").slice(0, 12);

// The light/dark switch (public/theme.js), in the site header and on the admin page.
export const THEME_TOGGLE = `<button class="theme-toggle" type="button" aria-label="Cambiar entre modo claro y oscuro"><svg class="icon-moon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round"/></svg><svg class="icon-sun" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="2.1"/><path d="M12 2.5v2.2M12 19.3v2.2M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/></svg></button>`;
// "El Ayuntamiento de <town> convoca…" → "convoca…", for titles built from summaries.
const LEAD_PREFIX = new RegExp(`^(?:El|La)\\s+(?:Ayuntamiento|Alcald[ií]a)(?:\\s+de\\s+${TOWN.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&")})?\\s+`, "i");
const NO_SUMMARY_PREFIX = "Resumen no disponible";

// ---------------------------------------------------------------------------
// Layout

type LayoutOptions = {
  title: string;
  description: string;
  canonical: string;
  origin: string;
  active?: "dinero" | "ayuntamiento" | "endatos" | "normativa" | "buscar" | "hoy" | "anios" | "empresas" | "contratos" | "publicaciones" | "procedimientos" | "plazos" | "pleno" | "junta" | "presupuesto" | "fiestas" | "transparencia" | "prensa" | "subvenciones" | "deuda" | "vecinos" | "sociedades" | "cifras" | "feeds" | "datos" | "metodo" | "quienes" | "cambios" | "curiosidades" | "avisos";
  body: string;
  // Path of this page's preview image under /og/ (e.g. "p/<id>"); defaults to the section's.
  ogImage?: string;
  ogType?: "website" | "article";
  publishedIso?: string | null;
  scripts?: string[];
  // Kept out of search engines (e.g. search results).
  noindex?: boolean;
  // Structured data for search engines (schema.org), as JSON-LD.
  jsonLd?: unknown;
  // An "Imprimir" button under the title, and a printed header with a QR code back to the page.
  // By default every section page that search engines see, except the site's own pages.
  printable?: boolean;
};

const NOT_PRINTED = new Set(["buscar", "feeds", "datos", "metodo", "quienes"]);
const PRINTER_ICON = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M7 9V3h10v6M7 17H4.5A1.5 1.5 0 0 1 3 15.5v-5A1.5 1.5 0 0 1 4.5 9h15a1.5 1.5 0 0 1 1.5 1.5v5a1.5 1.5 0 0 1-1.5 1.5H17M7 14h10v7H7z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>`;
const LONG_DATE = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

// For a page printed to hand out or bring to a meeting: who made it, when, and where the
// up-to-date version and the original documents are (the address and a QR code). Hidden on screen.
function printHead(canonical: string): string {
  const shown = canonical.replace(/^https?:\/\//, "").replace(/\/$/, "");
  return `<div class="print-head" aria-hidden="true">
      <div class="print-head-text">
        <p class="print-site"><img src="/logo.png" width="28" height="28" alt="" /> <strong>${SITE_NAME}</strong> · ${esc(TOWN)}</p>
        <p>Impreso el <span data-print-date>${LONG_DATE.format(new Date(`${madridToday()}T00:00:00Z`))}</span>. Lo publicado cambia: la versión al día, con los documentos originales, está en</p>
        <p class="print-url">${esc(shown)}</p>
      </div>
      ${qrSvg(canonical, "Código QR de esta página")}
    </div>`;
}

// After the page's title: "Imprimir", shown by public/ui.js (it needs the browser's print dialog).
function withPrintButton(body: string): string {
  const button = `<p class="print-action" hidden><button class="print-button" type="button" data-print>${PRINTER_ICON}Imprimir o guardar en PDF</button></p>`;
  const end = body.indexOf("</h1>");
  return end < 0 ? body : body.slice(0, end + 5) + button + body.slice(end + 5);
}

// Links that leave the site, and the site's own document pages and archived copies, open in a
// new tab, so whoever is reading a list keeps their place in it. Applied to every page.
const NEW_TAB_PATH = /^\/(?:p|bop|archivo)\//;
export function opensInNewTab(href: string, origin: string): boolean {
  const local = href.startsWith(origin) ? href.slice(origin.length) || "/" : href;
  if (local.startsWith("/")) return NEW_TAB_PATH.test(local);
  return /^https?:\/\//i.test(local);
}

export function newTabLinks(html: string, origin: string): string {
  return html.replace(/<a\b([^>]*)>/gi, (tag, attrs: string) => {
    const href = attrs.match(/\bhref\s*=\s*"([^"]*)"/i)?.[1];
    if (!href || /\btarget\s*=/i.test(attrs) || !opensInNewTab(href, origin)) return tag;
    const rel = attrs.match(/\brel\s*=\s*"([^"]*)"/i);
    const withRel = rel ? attrs.replace(rel[0], `rel="${[...new Set([...rel[1].split(/\s+/).filter(Boolean), "noopener"])].join(" ")}"`) : `${attrs} rel="noopener"`;
    return `<a${withRel} target="_blank">`;
  });
}

// Search results show about 60 characters of a title: what the page is first, then the town (most
// searches say "Gines"), and the site's name only when it fits.
const TITLE_MAX = 65;
function shorten(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max / 2)).replace(/[\s,.;:·(–—-]+$/, "")}…`;
}
export function pageTitle(title: string): string {
  if (title === SITE_NAME) return `${SITE_NAME} · ${TOWN}`;
  const named = new RegExp(`(?<!\\p{L})${TOWN}(?!\\p{L})`, "u").test(title);
  const withTown = named ? title : `${title} · ${TOWN}`;
  if (withTown.length + SITE_NAME.length + 3 <= TITLE_MAX) return `${withTown} · ${SITE_NAME}`;
  if (withTown.length <= TITLE_MAX + 5) return withTown;
  const short = shorten(title, TITLE_MAX - TOWN.length - 3);
  return new RegExp(`(?<!\\p{L})${TOWN}(?!\\p{L})`, "u").test(short) ? short : `${short} · ${TOWN}`;
}

const unesc = (s: string) => s.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

// The page's place in the site for search results (schema.org BreadcrumbList): from the visible
// trail (<nav class="crumbs">) when the page has one, else Inicio › section › page.
function breadcrumbs(body: string, title: string, canonical: string, origin: string, section: { href: string; label: string } | null) {
  const items: { name: string; item: string }[] = [{ name: "Inicio", item: `${origin}/` }];
  const trail = body.match(/<nav class="crumbs"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
  if (trail) {
    for (const m of trail.matchAll(/<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) if (m[1] !== "/") items.push({ name: unesc(m[2]), item: m[1].startsWith("http") ? m[1] : origin + m[1] });
    // The last step is this page, named by its heading (the visible trail may end in its source,
    // "Tablón de anuncios", or its type, "Ordenanza").
    const h1 = unesc(body.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1] ?? "");
    const last = h1 || unesc(trail.split(/<\/span>/).at(-1) ?? "");
    if (last) items.push({ name: truncate(last, 110), item: canonical });
  } else if (section && canonical !== `${origin}/`) {
    if (origin + section.href !== canonical) items.push({ name: section.label, item: origin + section.href });
    items.push({ name: title, item: canonical });
  }
  if (items.length < 2) return null;
  return { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: items.map((x, i) => ({ "@type": "ListItem", position: i + 1, name: x.name, item: x.item })) };
}

export function layout(options: LayoutOptions): string {
  const { title, description, canonical, origin, active } = options;
  const printable = options.printable ?? Boolean(active && !NOT_PRINTED.has(active) && !options.noindex);
  // In v2 the print button is in the top bar (src/layoutV2.ts).
  const body = printable && !isV2() ? withPrintButton(options.body) : options.body;
  const fullTitle = pageTitle(title);
  const image = `${origin}/og/${options.ogImage ?? (active && active !== "hoy" ? active : "home")}.png`;
  // Today first, then the year, then the topics; the rest under "Más".
  const link = ([key, href, label]: string[]) => `<a href="${href}"${key === active ? ' aria-current="page"' : ""}>${label}</a>`;
  const main = [
    ["hoy", "/", "Hoy"],
    ["anios", `/${madridToday().slice(0, 4)}`, "Años"],
    ...(I.actasPleno ? [["pleno", "/pleno", "Pleno"]] : []),
    ["presupuesto", "/presupuesto", "Dinero"]
  ];
  // Grouped so the long list reads as four short ones (and fits a phone screen in two columns).
  const moreGroups: [string, string[][]][] = [
    ["Decisiones", [
      ...(I.actasJunta ? [["junta", "/junta-de-gobierno", "Junta de Gobierno"]] : []),
      ["publicaciones", "/publicaciones", "Publicaciones"],
      ...(I.normativa?.length ? [["normativa", "/normativa", "Normativa"]] : []),
      ["plazos", "/plazos", "Plazos abiertos"],
      ["procedimientos", "/procedimientos", "Procedimientos"]
    ]],
    ["Dinero y empresas", [
      ["empresas", "/empresas", "Empresas"],
      ...(I.contratosMenores ? [["contratos", "/contratos", "Contratos"]] : []),
      ...(I.bdns ? [["subvenciones", "/subvenciones", "Subvenciones"]] : []),
      ["deuda", "/deuda-y-pagos", "Deuda y pagos"],
      ...(I.vecinos ? [["vecinos", "/vecinos", "Comparar con vecinos"]] : []),
      ["sociedades", "/sociedades-municipales", "Sociedades municipales"]
    ]],
    ["El pueblo", [
      ["fiestas", "/fiestas", "Fiestas"],
      ...(I.prensa ? [["prensa", "/prensa", "Periódico municipal"]] : []),
      ["cifras", "/cifras", "Cifras"],
      ["curiosidades", "/curiosidades", "Curiosidades"],
      ["transparencia", "/transparencia", "Transparencia"]
    ]],
    ["Esta web", [
      ["feeds", "/feeds", "Canales RSS"],
      ["datos", "/datos", "Datos abiertos"],
      ["metodo", "/metodo", "Método"],
      ["cambios", "/cambios", "Documentos cambiados"],
      ["quienes", "/quienes-somos", "Quiénes somos"]
    ]]
  ];
  const more = moreGroups.flatMap(([, items]) => items);
  const inMore = more.some(([key]) => key === active);
  const sectionItem = [...main, ...more].find(([key]) => key === active);
  const organization = { "@type": "Organization", "@id": `${origin}/#organizacion`, name: SITE_NAME, url: `${origin}/`, logo: `${origin}/logo.png`, ...(I.telegram ? { sameAs: [`https://t.me/${I.telegram}`, "https://github.com/Gines-City/TransparenciaCiudadana"] } : {}) };
  const structured = [
    ...(Array.isArray(options.jsonLd) ? options.jsonLd : options.jsonLd ? [options.jsonLd] : []),
    // Home: the site's name and logo for search results.
    ...(canonical === `${origin}/` && !options.noindex
      ? [{ "@context": "https://schema.org", "@graph": [{ "@type": "WebSite", "@id": `${origin}/#web`, name: SITE_NAME, alternateName: `${SITE_NAME} ${TOWN}`, url: `${origin}/`, inLanguage: "es", publisher: { "@id": `${origin}/#organizacion` } }, organization] }]
      : []),
    // A dated page (a notice, a session) with no structured data of its own: an article.
    ...(!options.jsonLd && options.ogType === "article" && options.publishedIso
      ? [{
          "@context": "https://schema.org",
          "@type": "Article",
          headline: truncate(title, 110),
          description: truncate(description, 300),
          datePublished: options.publishedIso,
          inLanguage: "es",
          url: canonical,
          mainEntityOfPage: canonical,
          image: image,
          author: organization,
          publisher: organization,
          about: { "@type": "GovernmentOrganization", name: I.ayuntamiento }
        }]
      : []),
    ...(options.noindex ? [] : [breadcrumbs(body, title, canonical, origin, sectionItem && sectionItem[1] !== "/" ? { href: sectionItem[1], label: sectionItem[2] } : null)].filter(Boolean))
  ];
  const groupsHtml = moreGroups
    .filter(([, items]) => items.length)
    .map(([heading, items]) => `<div class="nav-group"><p class="nav-group-title">${heading}</p><ul>${items.map((item) => `<li>${link(item)}</li>`).join("")}</ul></div>`)
    .join("");
  const nav = `${main.map(link).join("")}<details class="nav-more"><summary${inMore ? ' class="is-active"' : ""}>Más</summary><div class="nav-panel">${groupsHtml}<div class="theme-item"><button class="theme-toggle theme-toggle-menu" type="button">Modo oscuro</button></div></div></details>`;

  const headMeta = `    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${esc(fullTitle)}</title>
    <meta name="description" content="${esc(truncate(description, 200))}" />
    ${options.noindex ? '<meta name="robots" content="noindex, follow" />' : ""}
    ${structured.map((x) => `<script type="application/ld+json">${JSON.stringify(x).replace(/</g, "\\u003c")}</script>`).join("\n    ")}
    <link rel="canonical" href="${esc(canonical)}" />
    <meta property="og:title" content="${esc(fullTitle)}" />
    <meta property="og:description" content="${esc(truncate(description, 200))}" />
    <meta property="og:type" content="${options.ogType ?? "website"}" />
    <meta property="og:url" content="${esc(canonical)}" />
    <meta property="og:image" content="${image}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="${esc(fullTitle)}" />
    <meta property="og:locale" content="es_ES" />
    <meta property="og:site_name" content="${SITE_NAME}" />
    ${options.publishedIso ? `<meta property="article:published_time" content="${options.publishedIso}" />` : ""}
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(fullTitle)}" />
    <meta name="twitter:description" content="${esc(truncate(description, 200))}" />
    <meta name="twitter:image" content="${image}" />
    <link rel="alternate" type="application/rss+xml" title="${SITE_NAME} (RSS)" href="${origin}/feed.xml" />
    <link rel="alternate" type="application/atom+xml" title="${SITE_NAME} (Atom)" href="${origin}/atom.xml" />
    <link rel="alternate" type="application/feed+json" title="${SITE_NAME} (JSON Feed)" href="${origin}/feeds/todo.json" />
    <link rel="icon" href="/favicon-32.png" type="image/png" sizes="32x32" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
`;
  const footerInner = `        <div>
          <p><strong>${SITE_NAME}</strong> explica lo que publica el ${I.ayuntamiento} en su tablón de anuncios y en el ${I.boletin.nombreLargo}, y guarda una copia de cada documento.</p>
          <p class="muted">Sitio independiente: no es una web oficial del ${I.ayuntamiento}. Los resúmenes se generan con ayuda de IA y pueden contener errores; el documento original es siempre la referencia.</p>
          <p class="muted">El código es abierto y cualquiera puede ejecutar su propia copia. Los datos derivados se publican bajo <a href="https://creativecommons.org/licenses/by/4.0/deed.es" rel="noopener">CC BY 4.0</a>.</p>
        </div>
        <ul class="footer-links">
          ${I.telegram ? `<li><a href="https://t.me/${I.telegram}" rel="noopener">Canal de Telegram @${I.telegram}</a></li>` : ""}
          ${I.whatsapp ? `<li><a href="${esc(I.whatsapp)}" rel="noopener">Canal de WhatsApp</a></li>` : ""}
          <li><a href="/quienes-somos">Quiénes somos</a> · <a href="/contacto">Contacto</a></li>
          <li><a href="/feeds">Canales RSS por tema</a></li>
          <li><a href="${REPO_URL}" rel="noopener">Código fuente (${LICENSE_NAME})</a> · ${
            COMMIT ? `versión <a href="${REPO_URL}/tree/${COMMIT}" rel="noopener"><code>${COMMIT.slice(0, 7)}</code></a>` : "versión de desarrollo"
          }</li>
          <li><a href="/metodo">Método: cómo se hace y cómo comprobarlo</a></li>
          <li><a href="/datos">Datos abiertos</a></li>
          <li><a href="/retirada">Datos personales y retiradas</a></li>
          <li><a href="${I.sede}/board/" rel="noopener noreferrer">Tablón oficial</a></li>
          <li><a href="${I.boletin.url}/" rel="noopener noreferrer">${I.boletin.nombre}</a></li>
        </ul>
`;
  const tailScripts = `<script src="/ui.js?v=${ASSET_VERSION}" type="module"></script>
    ${I.analitica ? `<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token": "${esc(I.analitica)}"}'></script>` : ""}
    ${(options.scripts ?? []).map((src) => `<script src="${src}?v=${ASSET_VERSION}" type="module"></script>`).join("")}`;
  const mainInner = `${printable ? printHead(canonical) : ""}
${body}
${printable ? `<p class="print-foot" aria-hidden="true">${SITE_NAME} es un sitio independiente: no es una web oficial del ${I.ayuntamiento}. Los resúmenes se generan con ayuda de IA y pueden contener errores; el documento original es siempre la referencia.</p>` : ""}`;
  if (isV2()) {
    return newTabLinks(layoutV2({ headMeta, footerInner, tailScripts, mainInner, active, printable, siteName: SITE_NAME, town: TOWN, themeToggle: THEME_TOGGLE, assetVersion: ASSET_VERSION, aviso: I.aviso, telegram: I.telegram, whatsapp: I.whatsapp }), origin);
  }
  return newTabLinks(`<!doctype html>
<html lang="es">
  <head>
    ${headMeta.trim()}
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Lato:ital,wght@0,400;0,700;1,400&family=PT+Sans:wght@400;700&display=swap" rel="stylesheet" />
    <link rel="stylesheet" href="/styles.css?v=${ASSET_VERSION}" />
    <script src="/theme.js?v=${ASSET_VERSION}"></script>
  </head>
  <body id="arriba">
    <a class="skip-link" href="#contenido">Saltar al contenido</a>
    <header class="site-header">
      ${I.aviso ? `<div class="test-banner" role="note"><div class="wrap">${esc(I.aviso)}</div></div>` : ""}
      <div class="wrap header-inner">
        <a class="brand" href="/" aria-label="${SITE_NAME} ${TOWN}: inicio">
          <img class="brand-mark" src="/logo.png" width="36" height="36" alt="" />
          <span class="brand-text"><strong>${SITE_NAME}</strong><small>${TOWN}</small></span>
        </a>
        <nav class="site-nav" aria-label="Secciones">${nav}</nav>
        <div class="header-tools">
          ${THEME_TOGGLE}
          <a class="search-icon" href="/buscar" aria-label="Buscar"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M15.5 15.5 21 21" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></a>
          <form class="site-search" action="/buscar" method="get" role="search" aria-label="Buscar en el sitio">
            <input type="search" name="q" placeholder="Buscar…" aria-label="Buscar" autocomplete="off" />
          </form>
        </div>
      </div>
    </header>
    <main id="contenido" class="wrap">
${mainInner}
    </main>
    <footer class="site-footer">
      <div class="wrap"><div class="site-status" id="site-status" role="status" hidden></div></div>
      <div class="wrap footer-grid">
${footerInner}      </div>
      <div class="wrap"><p class="muted"><a href="?ui=v2">Volver al diseño nuevo de la web</a></p></div>
    </footer>
    <a class="to-top" href="#arriba" aria-label="Volver arriba"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 14l6-6 6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></a>
    ${tailScripts}
  </body>
</html>`, origin);
}

// "Compartir": WhatsApp and Telegram share links for a page, no scripts or trackers.
export function shareLinks(url: string, title: string): string {
  const text = encodeURIComponent(`${title} ${url}`);
  return `<p class="share">Compartir: <a href="https://wa.me/?text=${text}" rel="noopener">WhatsApp</a> · <a href="https://t.me/share/url?url=${encodeURIComponent(url)}&amp;text=${encodeURIComponent(title)}" rel="noopener">Telegram</a></p>`;
}

// ---------------------------------------------------------------------------
// Shared data model: documents from both sources, and procedures linking them

export type Doc = {
  kind: "tablon" | "bop";
  key: string;
  fecha: string;
  time: number;
  title: string;
  page: string;
  official: string;
  copy: string | null;
  refs: string[];
  // An agenda cites many unrelated files: it joins each procedure it mentions but
  // must not merge them into one.
  hub: boolean;
};

export type Procedure = {
  docs: Doc[];
  refs: string[];
  days: number;
};

const refKeys = (item: { expedientes?: string[]; resoluciones?: string[] }): string[] => [
  ...(item.expedientes ?? []).map((e) => `exp:${e}`),
  ...(item.resoluciones ?? []).map((r) => `res:${r}`)
];

// A number cited by many documents (the 2021 general rules for internal promotion are
// quoted in every hiring notice) says nothing about how two of them relate.
const MAX_REF_SPREAD = 4;

export function entryTitle(entry: BoardEntry): string {
  return entry.titulo || entry.procedimiento || "Publicación";
}

// A title that says what the notice is about, for feeds and previews: when the document
// gave no title, the procedure name ("Fiestas") plus the start of the summary.
export function descriptiveTitle(entry: BoardEntry, max = 110): string {
  if (entry.titulo || !hasSummary(entry)) return entryTitle(entry);
  const lead = entry.resumen.replace(LEAD_PREFIX, "");
  const text = `${entryTitle(entry)}: ${lead.charAt(0).toLowerCase()}${lead.slice(1)}`;
  if (text.length <= max) return text.replace(/\.$/, "");
  const cut = text.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(" ")).replace(/[\s,.;:]+$/, "")}…`;
}

export function hasSummary(entry: BoardEntry): boolean {
  return Boolean(entry.resumen) && !entry.resumen.startsWith(NO_SUMMARY_PREFIX);
}

function copyPath(archivo: ArchiveRecord | undefined): string | null {
  if (archivo?.estado !== "guardado") return null;
  return `/archivo/${archivo.clave.replace(/^documentos\//, "")}`;
}

export function toDocs(entries: BoardEntry[], bop: BopNotice[]): Doc[] {
  return [
    ...entries.map<Doc>((entry) => ({
      kind: "tablon",
      key: entry.id,
      fecha: entry.fechaPublicacion,
      time: dateValue(entry.fechaPublicacion),
      title: entryTitle(entry),
      page: `/p/${encodeURIComponent(entry.id)}`,
      official: entry.link,
      copy: entry.bloqueo ? null : copyPath(entry.archivo),
      refs: refKeys(entry),
      hub: (entry.detalles?.puntos?.length ?? 0) >= 3
    })),
    ...bop.map<Doc>((notice) => ({
      kind: "bop",
      key: notice.cve,
      fecha: notice.fecha,
      time: dateValue(notice.fecha),
      title: notice.titulo,
      page: `/bop/${notice.cve}`,
      official: notice.url,
      copy: notice.bloqueo ? null : copyPath(notice.archivo),
      refs: refKeys(notice),
      hub: false
    }))
  ];
}

// Documents that cite the same (specific) expediente or resolution number are grouped
// into one procedure (connected components of the non-agenda documents); agendas are
// then attached to every procedure they mention. Newest activity first.
export function buildProcedures(docs: Doc[]): Procedure[] {
  const byRef = new Map<string, Doc[]>();
  for (const doc of docs) for (const ref of new Set(doc.refs)) byRef.set(ref, [...(byRef.get(ref) ?? []), doc]);
  const linking = new Set(
    [...byRef].filter(([, group]) => group.length >= 2 && group.length <= MAX_REF_SPREAD).map(([ref]) => ref)
  );

  const docKey = (doc: Doc) => `${doc.kind}:${doc.key}`;
  const parent = new Map<string, string>();
  const find = (key: string): string => {
    let root = key;
    while (parent.get(root) !== root) root = parent.get(root)!;
    parent.set(key, root);
    return root;
  };
  const members = docs.filter((doc) => !doc.hub && doc.refs.some((ref) => linking.has(ref)));
  for (const doc of members) parent.set(docKey(doc), docKey(doc));
  for (const ref of linking) {
    const group = (byRef.get(ref) ?? []).filter((doc) => !doc.hub);
    for (const doc of group.slice(1)) parent.set(find(docKey(doc)), find(docKey(group[0])));
  }

  const groups = new Map<string, Doc[]>();
  for (const doc of members) {
    const root = find(docKey(doc));
    groups.set(root, [...(groups.get(root) ?? []), doc]);
  }

  const hubs = docs.filter((doc) => doc.hub);
  return [...groups.values()]
    .map((group) => {
      const refs = new Set(group.flatMap((doc) => doc.refs.filter((ref) => linking.has(ref))));
      const attached = hubs.filter((hub) => hub.refs.some((ref) => refs.has(ref)));
      const sorted = [...group, ...attached].sort((a, b) => a.time - b.time || (a.kind === "tablon" ? -1 : 1));
      return {
        docs: sorted,
        refs: [...refs],
        days: Math.round((sorted[sorted.length - 1].time - sorted[0].time) / 86400000)
      };
    })
    .filter((procedure) => procedure.docs.length > 1)
    .sort((a, b) => b.docs[b.docs.length - 1].time - a.docs[a.docs.length - 1].time);
}

export function proceduresOf(procedures: Procedure[], kind: Doc["kind"], key: string): Procedure[] {
  return procedures.filter((p) => p.docs.some((doc) => doc.kind === kind && doc.key === key));
}

// ---------------------------------------------------------------------------
// Home: summary tiles, then the feed (rendered client-side by app.js from the APIs)

// /publicaciones: every notice, searchable (public/app.js).
export function renderPublicationsPage(origin: string, entries: BoardEntry[], bop: BopNotice[], procedures: Procedure[]): string {
  const copies =
    entries.filter((e) => e.archivo?.estado === "guardado").length +
    bop.filter((n) => n.archivo?.estado === "guardado").length;
  const body = `
      <section class="intro">
        <p class="eyebrow">${I.ayuntamiento} · Tablón de anuncios y ${I.boletin.nombre}</p>
        <h1>Publicaciones</h1>
        <p class="lede">Cada anuncio oficial, resumido en lenguaje claro, con sus datos clave, el orden del día cuando lo hay y una copia permanente del documento, aunque se retire del tablón.</p>
      </section>

      <section class="tiles-row" aria-label="El sitio en cifras">
        <div class="tiles">
          ${tile(fmt(entries.length), "publicaciones del tablón")}
          ${tile(fmt(bop.length), `anuncios de ${TOWN} en el BOP`)}
          ${tile(fmt(copies), "documentos con copia archivada")}
          ${tile(fmt(procedures.length), "procedimientos enlazados", "/procedimientos")}
        </div>
      </section>

      <section aria-labelledby="feed-title">
        <div class="section-head">
          <h2 id="feed-title">Todas las publicaciones</h2>
        </div>
        <form class="filters" id="filters" role="search" aria-label="Filtrar publicaciones">
          <label class="field field-grow">
            <span>Buscar</span>
            <input type="search" id="q" placeholder="Pleno, subvención, expediente…" autocomplete="off" />
          </label>
          <button type="button" class="button secondary filters-toggle" id="filtersToggle" aria-expanded="false" aria-controls="filtersMore">Filtros <span class="filters-count" id="filtersCount" hidden></span></button>
          <div class="filters-more" id="filtersMore">
            <fieldset class="field segmented">
              <legend>Fuente</legend>
              <div class="pill-row">
                <label class="pill"><input type="radio" name="source" value="" checked /><span>Todas</span></label>
                <label class="pill"><input type="radio" name="source" value="tablon" /><span>Tablón</span></label>
                <label class="pill"><input type="radio" name="source" value="bop" /><span>BOP</span></label>
              </div>
            </fieldset>
            <label class="field">
              <span>Categoría</span>
              <select id="category"><option value="">Todas</option></select>
            </label>
            <div class="field">
              <span id="period-label">Periodo</span>
              <div class="pill-row" role="group" aria-labelledby="period-label">
                <button type="button" class="quick-date" data-days="7" aria-pressed="false">7 días</button>
                <button type="button" class="quick-date" data-days="30" aria-pressed="false">30 días</button>
                <button type="button" class="quick-date" data-days="year" aria-pressed="false">Este año</button>
              </div>
            </div>
            <label class="field">
              <span>Desde</span>
              <input type="date" id="from" />
            </label>
            <label class="field">
              <span>Hasta</span>
              <input type="date" id="to" />
            </label>
            <button type="reset" class="button secondary">Limpiar</button>
          </div>
        </form>
        <div id="activeFilters" class="active-filters" role="group" aria-label="Filtros activos" hidden></div>
        <p id="status" class="status" role="status">Cargando publicaciones…</p>
        <div id="cards" class="cards"></div>
        <nav id="pagination" class="pagination" aria-label="Páginas" hidden>
          <button id="prevPage" class="button secondary" type="button">Anterior</button>
          <span id="pageInfo" class="muted"></span>
          <button id="nextPage" class="button secondary" type="button">Siguiente</button>
        </nav>
      </section>`;
  return layout({
    title: "Publicaciones",
    description:
      `Resúmenes claros de los anuncios del ${I.ayuntamiento} y del ${I.boletin.nombre}, con sus datos clave y una copia de cada documento.`,
    canonical: `${origin}/publicaciones`,
    origin,
    active: "publicaciones",
    ogImage: "home",
    body,
    scripts: ["/app.js"]
  });
}

// ---------------------------------------------------------------------------
// Open deadlines and the next Pleno (home page block, and /plazos)

const WEEKDAY = new Intl.DateTimeFormat("es-ES", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const SHORT = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long", timeZone: "UTC" });

function longDate(isoDate: string): string {
  return WEEKDAY.format(new Date(`${isoDate}T12:00:00Z`));
}

function shortDate(isoDate: string): string {
  return SHORT.format(new Date(`${isoDate}T12:00:00Z`));
}

export function firstSentence(text: string, max = 150): string {
  const sentence = text.split(/(?<=[.!?])\s/)[0] ?? text;
  return truncate(sentence, max);
}

function deadlineStatus(d: Deadline, today: string): { text: string; urgent: boolean } {
  if (d.start && d.start > today) return { text: `Abre el ${shortDate(d.start)}`, urgent: false };
  const left = daysBetween(today, d.end!);
  if (left === 0) return { text: "Último día: hoy", urgent: true };
  if (left === 1) return { text: "Termina mañana", urgent: true };
  return { text: `Quedan ${left} días`, urgent: left <= 3 };
}

function deadlineItem(d: Deadline, today: string): string {
  const status = d.end ? deadlineStatus(d, today) : null;
  const summary = hasSummary(d.entry) ? firstSentence(d.entry.resumen) : "";
  return `<li class="deadline${status?.urgent ? " is-urgent" : ""}">
      <div class="deadline-when">${
        d.end
          ? `<strong>${esc(status!.text)}</strong><span>${d.start && d.start <= today ? "hasta el " : "cierra el "}${esc(shortDate(d.end))}</span>`
          : `<strong>${esc(d.relative ?? "")}</strong><span>desde su publicación oficial</span>`
      }</div>
      <div class="deadline-what">
        <a href="/p/${encodeURIComponent(d.entry.id)}">${esc(entryTitle(d.entry))}</a>
        <span class="muted">${esc(d.label)}: ${esc(d.text)}</span>
        ${summary ? `<span class="deadline-summary">${esc(summary)}</span>` : ""}
      </div>
    </li>`;
}

export function plenoCard(p: PlenoInfo | null): string {
  if (!p) return "";
  const items = p.puntos.slice(0, 5).map((x) => `<li value="${x.numero}">${esc(truncate(x.texto, 110))}</li>`).join("");
  return `<section class="panel pleno-card" aria-labelledby="pleno-title">
      <p class="eyebrow">${p.upcoming ? "Próximo Pleno" : "Último Pleno convocado"}</p>
      <h2 id="pleno-title">${esc(longDate(p.date).replace(/^./, (c) => c.toUpperCase()))}${p.time ? `, ${esc(p.time)}&nbsp;h` : ""}</h2>
      ${p.place ? `<p class="pleno-place">${esc(p.place)}</p>` : ""}
      ${p.second ? `<p class="muted">Si no hay quórum, segunda convocatoria: ${esc(p.second)}.</p>` : ""}
      ${items ? `<ol class="agenda compact">${items}</ol>` : ""}
      <p><a class="button secondary" href="/p/${encodeURIComponent(p.entry.id)}">${p.puntos.length ? `Ver los ${fmt(p.puntos.length)} asuntos` : "Ver la convocatoria"}</a></p>
      <p class="note">${p.upcoming ? "Las sesiones del Pleno son públicas: cualquier vecino puede asistir." : "Todavía no se ha publicado la convocatoria del siguiente Pleno."}</p>
    </section>`;
}

export function civicBlock(entries: BoardEntry[]): string {
  const today = madridToday();
  const { dated, relative } = openDeadlines(entries, today);
  const pleno = nextPleno(entries, today);
  const list = dated.slice(0, 5).map((d) => deadlineItem(d, today)).join("");
  const more = dated.length + relative.length - Math.min(5, dated.length);
  return `<div class="civic">
      <section class="panel" aria-labelledby="deadlines-title">
        <div class="section-head"><h2 id="deadlines-title">Plazos abiertos</h2><a href="/plazos">Ver todos</a></div>
        <p class="muted">Solicitudes, inscripciones y convocatorias en las que todavía puedes participar.</p>
        ${list ? `<ul class="deadlines">${list}</ul>` : `<p class="empty">Ahora mismo no hay plazos abiertos con fecha en los anuncios leídos.</p>`}
        ${more > 0 ? `<p><a href="/plazos">${fmt(more)} más, incluidos los plazos que cuentan desde su publicación</a></p>` : ""}
      </section>
      ${plenoCard(pleno)}
    </div>`;
}

export function renderDeadlinesPage(origin: string, entries: BoardEntry[]): string {
  const today = madridToday();
  const { dated, relative } = openDeadlines(entries, today);
  const body = `
      <nav class="crumbs" aria-label="Ruta"><a href="/">Hoy</a> <span aria-hidden="true">›</span> Plazos abiertos</nav>
      <section class="intro">
        <h1>Plazos abiertos</h1>
        <p class="lede">Todo lo que todavía puedes solicitar, presentar o en lo que puedes inscribirte, según los anuncios del Ayuntamiento. Ordenado por la fecha de cierre.</p>
      </section>
      <section class="panel" aria-labelledby="pl-dated">
        <h2 id="pl-dated">Con fecha de cierre</h2>
        ${dated.length ? `<ul class="deadlines">${dated.map((d) => deadlineItem(d, today)).join("")}</ul>` : `<p class="empty">No hay plazos abiertos con fecha.</p>`}
      </section>
      ${
        relative.length
          ? `<section class="panel" aria-labelledby="pl-rel">
        <h2 id="pl-rel">Plazos que cuentan desde su publicación</h2>
        <p class="note">El anuncio da un plazo («10 días hábiles») que suele empezar a contar al día siguiente de su publicación oficial, a menudo en el BOP. Comprueba la fecha exacta en el documento.</p>
        <ul class="deadlines">${relative.map((d) => deadlineItem(d, today)).join("")}</ul>
      </section>`
          : ""
      }
      <p class="note">Los plazos se leen automáticamente de cada anuncio y pueden contener errores: confirma siempre en el documento oficial antes de presentar nada. Solo aparecen los anuncios ya resumidos.</p>`;
  return layout({
    title: "Plazos abiertos",
    description: `Solicitudes, inscripciones y convocatorias del ${I.ayuntamiento} que siguen abiertas.`,
    canonical: `${origin}/plazos`,
    origin,
    active: "plazos",
    ogImage: "plazos",
    body
  });
}

// ---------------------------------------------------------------------------
// Board entry page

// The regulations a document is about, linked to their text on this site.
export function normasPanel(normas: Norma[]): string {
  if (!normas.length) return "";
  const items = normas
    .map((n) => `<li><a href="/normativa/${esc(n.slug)}">${esc(n.titulo)}</a> <span class="search-meta">${esc(n.tipo)}${n.numero !== undefined ? ` n.º ${n.numero}` : ""}${n.preguntas?.length ? ` · con ${n.preguntas.length} preguntas frecuentes` : ""}</span></li>`)
    .join("");
  return `<section class="panel" aria-labelledby="norm-related"><h2 id="norm-related">${normas.length === 1 ? "La norma de la que trata" : "Las normas de las que trata"}</h2><ul class="norm-pubs">${items}</ul><p class="note">El texto completo, artículo por artículo. Si este documento la modifica, el cambio aparece en ella cuando se publica la aprobación definitiva.</p></section>`;
}

// ---------------------------------------------------------------------------
// v2 design: a document page (board notice or BOP notice). The plain-language summary first, an
// open deadline as a callout, the key facts and case numbers in a column beside it (sticky on
// desktops), then the agenda, the procedure's timeline and where it all comes from.

type DocV2 = {
  crumbs: string;
  meta: string;
  title: string;
  summary: string | null; // the AI summary, null when there is none
  intro?: string; // a line under the title when there is no summary
  official: { href: string; label: string };
  copy: string | null;
  shareUrl: string;
  notes: string;
  callout?: string;
  facts: { etiqueta: string; valor: string }[];
  refs: string[];
  panels: string;
  provenance: string;
};

function docPageV2(o: DocV2): string {
  const share = `<div class="v2-share"><a class="v2-share-btn" href="https://wa.me/?text=${encodeURIComponent(`${o.title} ${o.shareUrl}`)}" rel="noopener">WhatsApp</a><a class="v2-share-btn" href="https://t.me/share/url?url=${encodeURIComponent(o.shareUrl)}&amp;text=${encodeURIComponent(o.title)}" rel="noopener">Telegram</a><button class="v2-share-btn" type="button" data-copy="${esc(o.shareUrl)}" hidden>Copiar enlace</button></div>`;
  const facts = o.facts.length
    ? `<section class="panel v2-facts" aria-labelledby="facts-title"><h2 id="facts-title">Datos clave</h2><dl>${o.facts.map((d) => `<div><dt>${esc(d.etiqueta)}</dt><dd>${esc(d.valor)}</dd></div>`).join("")}</dl></section>`
    : "";
  const refs = o.refs.length
    ? `<section class="panel v2-facts" aria-labelledby="refs-title"><h2 id="refs-title">Expedientes y resoluciones</h2><p class="note">Los documentos que citan el mismo número están enlazados.</p><ul class="v2-refs">${o.refs.map((r) => `<li>${esc(r)}</li>`).join("")}</ul></section>`
    : "";
  return `
      ${o.crumbs}
      <article class="doc v2-doc">
        <header class="v2-doc-head">
          <div class="doc-meta">${o.meta}</div>
          <h1${[...o.title].length > 90 ? ' class="is-long"' : ""}>${esc(o.title)}</h1>
          ${o.intro ? `<p class="lede">${o.intro}</p>` : ""}
          <div class="v2-doc-actions">
            <a class="button" href="${esc(o.official.href)}" target="_blank" rel="noopener noreferrer">${esc(o.official.label)}</a>
            ${o.copy ? `<a class="button secondary" href="${esc(o.copy)}" target="_blank" rel="noopener">Copia archivada</a>` : ""}
            ${share}
          </div>
          ${o.notes}
        </header>
        <div class="v2-doc-grid">
          <div class="v2-doc-main">
            ${o.callout ?? ""}
            ${o.summary !== null ? `<section class="v2-summary" aria-labelledby="sum-title"><p class="v2-summary-label" id="sum-title">En pocas palabras</p><p class="v2-summary-text">${esc(o.summary)}</p><p class="v2-summary-note">Resumen hecho con IA a partir del documento; puede contener errores. El documento oficial es la referencia.</p></section>` : ""}
            ${o.panels}
            ${o.provenance}
          </div>
          ${facts || refs ? `<aside class="v2-doc-side" aria-label="Datos del documento">${facts}${refs}</aside>` : ""}
        </div>
      </article>`;
}

function refLabels(item: { expedientes?: string[]; resoluciones?: string[] }): string[] {
  return [...(item.expedientes ?? []).map((e) => `Expediente ${e}`), ...(item.resoluciones ?? []).map((r) => `Resolución ${r}`)];
}

// A notice's own open deadline, as a callout (v2).
function deadlineCallout(entry: BoardEntry, entries: BoardEntry[]): string {
  const today = madridToday();
  const { dated, relative } = openDeadlines(entries, today);
  const d = dated.find((x) => x.entry.id === entry.id) ?? relative.find((x) => x.entry.id === entry.id);
  if (!d) return "";
  const status = d.end ? deadlineStatus(d, today) : null;
  const when = d.end ? `${esc(status!.text)} <span>· ${d.start && d.start <= today ? "hasta el" : "cierra el"} ${esc(shortDate(d.end))}</span>` : `${esc(d.relative ?? "")} <span>· desde su publicación oficial</span>`;
  return `<section class="v2-callout${status?.urgent ? " is-urgent" : ""}" aria-label="Plazo abierto"><p class="v2-callout-title">Plazo abierto: ${when}</p><p>${esc(d.label)}: ${esc(d.text)}. <a href="/plazos">Todos los plazos abiertos</a></p></section>`;
}

export function renderEntryPage(
  origin: string,
  entry: BoardEntry | null,
  entries: BoardEntry[],
  bop: BopNotice[],
  procedures: Procedure[],
  normas: Norma[] = []
): string {
  if (!entry) return notFoundPage(origin, `${origin}/`);
  const title = entryTitle(entry);
  const copy = entry.bloqueo ? null : copyPath(entry.archivo);
  const { datos = [], puntos = [] } = entry.detalles ?? {};
  const related = proceduresOf(procedures, "tablon", entry.id);
  const docs = related.flatMap((p) => p.docs);
  const docByFile = (file: string) =>
    docs.filter((doc) => doc.key !== entry.id && doc.refs.includes(`exp:${file}`)).slice(0, 3);

  let agenda = "";
  if (puntos.length) {
    const heading = /convocatoria|sesi[oó]n|pleno|junta/i.test(entry.procedimiento) ? "Orden del día" : "Asuntos";
    let html = "";
    let section: string | undefined;
    let open = false;
    for (const punto of puntos) {
      if (!open || punto.apartado !== section) {
        if (open) html += "</ol>";
        section = punto.apartado;
        if (section) html += `<h3 class="agenda-section">${esc(section)}</h3>`;
        html += `<ol class="agenda">`;
        open = true;
      }
      const linked = punto.expediente ? docByFile(punto.expediente) : [];
      html += `<li value="${punto.numero}"><span class="agenda-text">${esc(punto.texto)}</span>${
        punto.expediente ? ` <span class="ref">Expte. ${esc(punto.expediente)}</span>` : ""
      }${
        linked.length
          ? `<span class="agenda-related">Ver también: ${linked.map((doc) => docLink(doc)).join(" · ")}</span>`
          : ""
      }</li>`;
    }
    if (open) html += "</ol>";
    agenda = `<section class="panel" aria-labelledby="agenda-title"><h2 id="agenda-title">${heading}</h2>${html}</section>`;
  }

  const normasHtml = normasPanel(normasCitadas([entry.titulo, entry.procedimiento, entry.resumen, ...puntos.map((p) => p.texto)].filter(Boolean).join(". "), normas));
  const provenance = provenancePanel({ sourceName: "Tablón de anuncios de la sede electrónica", official: entry.link, archivo: entry.archivo, ia: entry.ia, aiUsed: hasSummary(entry), replicateId: entry.bloqueo ? undefined : entry.id, bloqueo: entry.bloqueo, privacidad: entry.privacidad, page: `${origin}/p/${encodeURIComponent(entry.id)}`, vigilado: entry });
  const body = isV2()
    ? docPageV2({
        crumbs: `<nav class="crumbs" aria-label="Ruta"><a href="/publicaciones">Publicaciones</a> <span aria-hidden="true">›</span> Tablón de anuncios</nav>`,
        meta: `${sourceChip("tablon")}<span>${esc(entry.fechaPublicacion)}</span>${entry.categoria ? `<span>${esc(entry.categoria)}</span>` : ""}${entry.titulo && entry.procedimiento ? `<span>${esc(entry.procedimiento)}</span>` : ""}`,
        title,
        summary: hasSummary(entry) ? entry.resumen : null,
        intro: hasSummary(entry) ? undefined : `<span class="muted">${esc(entry.resumen || "Sin resumen todavía.")}</span>`,
        official: { href: entry.link, label: "Documento oficial" },
        copy,
        shareUrl: `${origin}/p/${encodeURIComponent(entry.id)}`,
        notes: copy ? "" : entry.archivo?.estado === "no disponible" ? `<p class="note">El Ayuntamiento retiró este documento de su sede antes de que pudiéramos guardar una copia.</p>` : "",
        callout: deadlineCallout(entry, entries),
        facts: datos,
        refs: refLabels(entry),
        panels: `${agenda}${normasHtml}${procedurePanels(related, "tablon", entry.id)}`,
        provenance
      })
    : `
      <nav class="crumbs" aria-label="Ruta"><a href="/publicaciones">Publicaciones</a> <span aria-hidden="true">›</span> Tablón de anuncios</nav>
      <article class="doc">
        <header class="doc-head">
          <div class="doc-meta">${sourceChip("tablon")}<span>${esc(entry.fechaPublicacion)}</span>${
            entry.categoria ? `<span>${esc(entry.categoria)}</span>` : ""
          }${entry.titulo && entry.procedimiento ? `<span>${esc(entry.procedimiento)}</span>` : ""}</div>
          <h1>${esc(title)}</h1>
          ${
            hasSummary(entry)
              ? `<p class="lede">${esc(entry.resumen)}</p>`
              : `<p class="lede muted">${esc(entry.resumen || "Sin resumen todavía.")}</p>`
          }
          <div class="actions">
            <a class="button" href="${esc(entry.link)}" target="_blank" rel="noopener noreferrer">Documento oficial</a>
            ${copy ? `<a class="button secondary" href="${esc(copy)}" target="_blank" rel="noopener">Copia archivada</a>` : ""}
          </div>
          ${shareLinks(`${origin}/p/${encodeURIComponent(entry.id)}`, title)}
          ${copy ? "" : entry.archivo?.estado === "no disponible" ? `<p class="note">El Ayuntamiento retiró este documento de su sede antes de que pudiéramos guardar una copia.</p>` : ""}
        </header>
        ${
          datos.length
            ? `<dl class="facts">${datos
                .map((d) => `<div><dt>${esc(d.etiqueta)}</dt><dd>${esc(d.valor)}</dd></div>`)
                .join("")}</dl>`
            : ""
        }
        ${agenda}
        ${normasPanel(normasCitadas([entry.titulo, entry.procedimiento, entry.resumen, ...puntos.map((p) => p.texto)].filter(Boolean).join(". "), normas))}
        ${procedurePanels(related, "tablon", entry.id)}
        ${provenancePanel({ sourceName: "Tablón de anuncios de la sede electrónica", official: entry.link, archivo: entry.archivo, ia: entry.ia, aiUsed: hasSummary(entry), replicateId: entry.bloqueo ? undefined : entry.id, bloqueo: entry.bloqueo, privacidad: entry.privacidad, page: `${origin}/p/${encodeURIComponent(entry.id)}`, vigilado: entry })}
        <p class="note">Resumen y datos generados con ayuda de IA a partir del documento; pueden contener errores. El documento oficial es la referencia.</p>
      </article>`;

  // Many notices share a title ("Convocatoria de la Junta de Gobierno Local"): the date tells them apart.
  const items = entry.detalles?.puntos?.length ?? 0;
  return layout({
    title: `${title}, ${entry.fechaPublicacion}`,
    description: hasSummary(entry)
      ? entry.resumen
      : `${title}, publicado en el tablón de anuncios del ${I.ayuntamiento} el ${entry.fechaPublicacion}${items ? `: ${items} ${items === 1 ? "asunto" : "asuntos"}, con su resumen` : ""}. ${entry.categoria}.`,
    canonical: `${origin}/p/${encodeURIComponent(entry.id)}`,
    ogImage: `p/${encodeURIComponent(entry.id)}`,
    origin,
    active: "publicaciones",
    ogType: "article",
    publishedIso: isoDate(entry.fechaPublicacion),
    body
  });
}

// ---------------------------------------------------------------------------
// Provenance: where a document came from, the copy we keep and who wrote the summary.

const savedFormat = new Intl.DateTimeFormat("es-ES", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Madrid" });

function codeLink(path: string): string {
  return `${REPO_URL}/blob/${COMMIT ?? "main"}/${path}`;
}

function provenancePanel(o: {
  sourceName: string;
  official: string;
  archivo?: ArchiveRecord;
  ia?: AiProvenance;
  aiUsed: boolean;
  replicateId?: string;
  bloqueo?: Bloqueo;
  privacidad?: Privacidad;
  page: string;
  vigilado?: Vigilado;
}): string {
  const rows: string[] = [];
  rows.push(`<div><dt>Fuente</dt><dd>${esc(o.sourceName)}: <a href="${esc(o.official)}" rel="noopener noreferrer">documento oficial</a></dd></div>`);
  const a = o.archivo;
  if (a?.estado === "guardado") {
    const copy = copyPath(a)!;
    const record = copy.replace(/\.[a-z0-9]+$/i, ".json");
    const saved = Number.isNaN(Date.parse(a.guardadoEn)) ? a.guardadoEn : savedFormat.format(new Date(a.guardadoEn));
    const when = (iso: string) => savedFormat.format(new Date(iso)).replace(/,? a las .*$/, "");
    const access = o.bloqueo
      ? `<strong>Ya no se publica</strong> desde el ${esc(when(o.bloqueo.fecha))}: ${
          o.bloqueo.motivo === "datos personales" ? `contiene datos personales y el Ayuntamiento lo retiró de su sede hace más de ${GRACE_DAYS} días` : "se retiró a petición de una persona afectada"
        }. Se conserva sin publicar (<a href="/retiradas">registro de retiradas</a>).`
      : `<a href="${esc(copy)}">copia</a>`;
    rows.push(`<div><dt>Copia guardada</dt><dd>${esc(saved)} · ${fmt(a.bytes / 1024)} KB · ${access} · <a href="${esc(record)}">registro (JSON)</a></dd></div>`);
    if (!o.bloqueo && o.privacidad?.datosPersonales) {
      const until = lockDate(o.privacidad);
      rows.push(
        `<div><dt>Datos personales</dt><dd>Este documento nombra a personas. Su copia se publica mientras el Ayuntamiento lo tenga en su sede${
          until ? `; lo retiró, así que dejará de publicarse el ${esc(when(until))}` : ` y hasta ${GRACE_DAYS} días después`
        }. <a href="/retirada?pagina=${encodeURIComponent(o.page)}">Pedir su retirada antes</a></dd></div>`
      );
    }
    const changes = changesRow(o.vigilado, copy, Boolean(o.bloqueo));
    if (changes) rows.push(changes);
    if (a.sha256) rows.push(`<div><dt>Huella SHA-256</dt><dd><code class="hash">${esc(a.sha256)}</code><span class="note">Si descargas la copia, su huella debe ser esta (<code>sha256sum</code>). Es el mismo archivo que publicó el organismo.</span></dd></div>`);
  } else if (a?.estado === "no disponible") {
    rows.push(`<div><dt>Copia guardada</dt><dd>No: el documento ya no estaba disponible cuando intentamos guardarlo.</dd></div>`);
  }
  if (o.aiUsed) {
    const ia = o.ia;
    rows.push(
      `<div><dt>Resumen y datos clave</dt><dd>${
        ia
          ? `Escritos por el modelo <code>${esc(ia.modelo.replace(/^@cf\//, ""))}</code> el ${esc(savedFormat.format(new Date(ia.generadoEn)))}, con las <a href="${codeLink("src/extract.ts")}" rel="noopener">instrucciones</a> versión <code>${esc(ia.prompt)}</code>.${
              ia.ocr
                ? ` El documento es un escaneado sin texto: el modelo <code>${esc(ia.ocr.modelo.replace(/^@cf\//, ""))}</code> leyó ${ia.ocr.paginas === 1 ? "su primera página" : `sus ${ia.ocr.paginas} primeras páginas`} (<a href="${codeLink("src/ocr.ts")}" rel="noopener">cómo</a>), así que el resumen puede tener errores de lectura.`
                : ""
            }`
          : `Escritos con IA antes de que el sitio registrara el modelo y la versión de las instrucciones (noviembre de 2026).`
      } El orden del día y los números de expediente no los escribe la IA: se copian del texto del PDF.</dd></div>`
    );
  }
  rows.push(
    `<div><dt>Compruébalo</dt><dd>${o.replicateId ? `<code>npm run replicar -- ${esc(o.replicateId)}</code> descarga la copia, comprueba la huella y repite la extracción con el mismo código. ` : ""}<a href="/metodo">Cómo se hace</a> · <a href="${REPO_URL}${COMMIT ? `/tree/${COMMIT}` : ""}" rel="noopener">código de esta versión</a> · <a href="/retirada?pagina=${encodeURIComponent(o.page)}">pedir su retirada</a></dd></div>`
  );
  // Where it comes from, the copy and, when the council changed the document after publishing it,
  // that warning stay in view; the technical details (hash, model, personal data, how to check
  // it) fold away.
  const basic = rows.filter((r) => /^<div><dt>(?:Fuente|Copia guardada)<\/dt>|^<div><dt>Cambios en el original<\/dt><dd><strong>/.test(r));
  const more = rows.filter((r) => !basic.includes(r));
  return `<section class="panel provenance" aria-labelledby="prov-title"><h2 id="prov-title">Procedencia</h2><dl>${basic.join("")}</dl>${
    more.length ? `<details class="provenance-more"><summary>Detalles técnicos y cómo comprobarlo</summary><dl>${more.join("")}</dl></details>` : ""
  }</section>`;
}

// Whether the council changed the file after it was copied (src/cambios.ts), with each later
// version and, when the text changed, the passages added and removed.
function changesRow(v: Vigilado | undefined, copy: string, locked: boolean): string | null {
  const day = (iso: string) => savedFormat.format(new Date(iso)).replace(/,? a las .*$/, "");
  if (!v?.cambios?.length) {
    return v?.revisadoEn ? `<div><dt>Cambios en el original</dt><dd>Ninguno: el ${esc(day(v.revisadoEn))} el documento de la sede seguía siendo el mismo que se copió.</dd></div>` : null;
  }
  const items = v.cambios.map((c) => {
    const what = c.texto === "distinto" ? "cambió el texto" : c.texto === "igual" ? "cambió el archivo pero no su texto (por ejemplo, se volvió a firmar)" : "cambió el archivo; su texto no se ha podido comparar";
    const link = locked ? `versión ${c.version}` : `<a href="${esc(copy.replace(/(\.[a-z0-9]+)$/i, `.v${c.version}$1`))}">versión ${c.version}</a>`;
    const list = (title: string, items?: string[]) => (items?.length ? `<p class="note">${title}:</p><ul class="cambio-pasajes">${items.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : "");
    const detail = c.texto === "distinto" && (c.añadido?.length || c.quitado?.length) ? `<details><summary>Qué cambió</summary>${list("Texto nuevo", c.añadido)}${list("Texto que ya no está", c.quitado)}</details>` : "";
    return `<li>${esc(day(c.detectadoEn))}: ${what} · ${link} · huella <code class="hash">${esc(c.sha256.slice(0, 16))}…</code>${detail}</li>`;
  });
  return `<div><dt>Cambios en el original</dt><dd><strong>El Ayuntamiento cambió este documento después de publicarlo.</strong> Se conservan todas las versiones; la copia y la huella de arriba son las de la primera.<ul>${items.join("")}</ul><a href="/cambios">Todos los documentos cambiados</a></dd></div>`;
}

// ---------------------------------------------------------------------------
// BOP notice page

export function renderBopPage(origin: string, notice: BopNotice | null, procedures: Procedure[], normas: Norma[] = []): string {
  if (!notice) return notFoundPage(origin, `${origin}/`);
  const copy = notice.bloqueo ? null : copyPath(notice.archivo);
  const related = proceduresOf(procedures, "bop", notice.cve);
  const body = isV2()
    ? docPageV2({
        crumbs: `<nav class="crumbs" aria-label="Ruta"><a href="/publicaciones">Publicaciones</a> <span aria-hidden="true">›</span> Boletín Oficial de la Provincia</nav>`,
        meta: `${sourceChip("bop")}<span>${esc(notice.fecha)}</span>${notice.metadato ? `<span>${esc(notice.metadato)}</span>` : ""}`,
        title: notice.titulo,
        summary: null,
        intro: `Anuncio del ${esc(I.ayuntamiento)} publicado en el ${esc(I.boletin.nombreLargo)}.`,
        official: { href: notice.url, label: "Ver en el BOP" },
        copy,
        shareUrl: `${origin}/bop/${notice.cve}`,
        notes: "",
        facts: [
          { etiqueta: "Boletín", valor: `${I.boletin.nombre} núm. ${notice.boletin}` },
          { etiqueta: "Fecha", valor: notice.fecha },
          { etiqueta: "Código (CVE)", valor: notice.cve },
          ...(notice.metadato ? [{ etiqueta: "Sección", valor: notice.metadato }] : [])
        ],
        refs: refLabels(notice),
        panels: `${normasPanel(normasCitadas(notice.titulo, normas))}${procedurePanels(related, "bop", notice.cve)}`,
        provenance: provenancePanel({ sourceName: I.boletin.nombreLargo, official: notice.url, archivo: notice.archivo, aiUsed: false, replicateId: notice.bloqueo ? undefined : notice.cve, bloqueo: notice.bloqueo, page: `${origin}/bop/${notice.cve}` })
      })
    : `
      <nav class="crumbs" aria-label="Ruta"><a href="/publicaciones">Publicaciones</a> <span aria-hidden="true">›</span> Boletín Oficial de la Provincia</nav>
      <article class="doc">
        <header class="doc-head">
          <div class="doc-meta">${sourceChip("bop")}<span>${esc(notice.fecha)}</span><span>BOP núm. ${esc(notice.boletin)}</span><span>${esc(notice.cve)}</span></div>
          <h1>${esc(notice.titulo)}</h1>
          <p class="lede muted">Anuncio del ${I.ayuntamiento} publicado en el ${I.boletin.nombreLargo}.</p>
          <div class="actions">
            <a class="button" href="${esc(notice.url)}" target="_blank" rel="noopener noreferrer">Ver en el BOP</a>
            ${copy ? `<a class="button secondary" href="${esc(copy)}" target="_blank" rel="noopener">Copia archivada</a>` : ""}
          </div>
          ${shareLinks(`${origin}/bop/${notice.cve}`, notice.titulo)}
        </header>
        ${normasPanel(normasCitadas(notice.titulo, normas))}
        ${procedurePanels(related, "bop", notice.cve)}
        ${provenancePanel({ sourceName: I.boletin.nombreLargo, official: notice.url, archivo: notice.archivo, aiUsed: false, replicateId: notice.bloqueo ? undefined : notice.cve, bloqueo: notice.bloqueo, page: `${origin}/bop/${notice.cve}` })}
      </article>`;
  return layout({
    title: notice.titulo,
    description: `Anuncio del ${I.ayuntamiento} en el ${I.boletin.nombre} núm. ${notice.boletin}, de ${notice.fecha}: ${notice.titulo}`,
    canonical: `${origin}/bop/${notice.cve}`,
    ogImage: `bop/${notice.cve}`,
    origin,
    active: "publicaciones",
    ogType: "article",
    publishedIso: isoDate(notice.fecha),
    body
  });
}

// ---------------------------------------------------------------------------
// Procedures

export function renderProceduresPage(origin: string, procedures: Procedure[], docs: Doc[]): string {
  const spans = procedures.map((p) => p.days).sort((a, b) => a - b);
  const withRefs = docs.filter((doc) => doc.refs.length > 0).length;
  const list = procedures.length
    ? procedures.map((procedure) => `<article class="panel procedure">${procedureBody(procedure)}</article>`).join("")
    : `<p class="empty">Todavía no hay documentos enlazados entre sí. Se enlazan en cuanto dos publicaciones citan el mismo expediente o la misma resolución; el archivo se revisa cada hora.</p>`;

  const body = `
      <section class="intro">
        <p class="eyebrow">Seguimiento</p>
        <h1>Procedimientos</h1>
        <p class="lede">Un mismo asunto pasa por varios documentos: convocatoria, listas provisionales y definitivas, aprobación inicial y definitiva, publicación en el BOP. Aquí se agrupan los documentos que citan el mismo número de expediente o de resolución, con el tiempo transcurrido entre el primero y el último.</p>
        <div class="tiles">
          ${tile(fmt(procedures.length), "procedimientos con más de un documento")}
          ${tile(spans.length ? `${fmt(median(spans))} días` : "—", "duración mediana (primer a último documento)")}
          ${tile(spans.length ? `${fmt(spans[spans.length - 1])} días` : "—", "el más largo")}
          ${tile(fmt(withRefs), "documentos con números de expediente o resolución")}
        </div>
      </section>
      <p class="note">Cómo se calcula: los números se leen del texto de cada documento. Un número citado por más de ${MAX_REF_SPREAD} documentos (por ejemplo, unas bases generales) no se usa para enlazar. Los PDF del BOP anteriores al otoño de 2026 son imágenes y no se pueden leer, así que esos anuncios aún no se enlazan. La duración mide fechas de publicación, no de firma.</p>
      <section class="stack" aria-labelledby="p-all"><h2 id="p-all">Todos los procedimientos</h2>${list}</section>`;
  return layout({
    title: "Procedimientos",
    description: `Documentos del ${I.ayuntamiento} agrupados por expediente, con el tiempo que tarda cada procedimiento.`,
    canonical: `${origin}/procedimientos`,
    origin,
    active: "procedimientos",
    body
  });
}

function procedurePanels(list: Procedure[], kind: Doc["kind"], key: string): string {
  if (!list.length) return "";
  const title = list.length === 1 ? "Este procedimiento" : "Procedimientos relacionados";
  return `<section class="panel" aria-labelledby="proc-title"><h2 id="proc-title">${title}</h2>${list
    .map((procedure) => `<div class="procedure">${procedureBody(procedure, kind, key)}</div>`)
    .join("")}</section>`;
}

function procedureBody(procedure: Procedure, kind?: Doc["kind"], key?: string): string {
  const first = procedure.docs[0];
  // Name it after its first BOP notice (descriptive titles), else its first document.
  const named = procedure.docs.find((doc) => doc.kind === "bop" && !doc.hub) ?? procedure.docs.find((doc) => !doc.hub) ?? first;
  const head = `<h3 class="procedure-title">${esc(truncate(named.title, 140))}</h3><p class="procedure-head"><strong>${fmt(procedure.docs.length)} documentos</strong> · ${
    procedure.days === 0 ? "publicados el mismo día" : `${fmt(procedure.days)} días entre el primero y el último`
  } · <span class="ref">${esc(describeRefs(procedure.refs))}</span></p>`;
  const items = procedure.docs
    .map((doc) => {
      const current = doc.kind === kind && doc.key === key;
      const since = Math.round((doc.time - first.time) / 86400000);
      return `<li${current ? ' class="is-current" aria-current="true"' : ""}>
          <div class="timeline-date"><time datetime="${isoDate(doc.fecha)?.slice(0, 10) ?? ""}">${esc(doc.fecha)}</time>${since > 0 ? `<small>+${fmt(since)} días</small>` : ""}</div>
          <div class="timeline-body">${sourceChip(doc.kind)} ${current ? `<span>${esc(doc.title)}</span>` : `<a href="${doc.page}">${esc(doc.title)}</a>`}${
            doc.copy ? ` <a class="small-link" href="${esc(doc.copy)}" target="_blank" rel="noopener">copia</a>` : ""
          }</div>
        </li>`;
    })
    .join("");
  return `${head}<ol class="timeline">${items}</ol>`;
}

// ---------------------------------------------------------------------------
// Figures

export function renderFiguresPage(origin: string, entries: BoardEntry[], bop: BopNotice[], procedures: Procedure[]): string {
  const months = monthSeries(entries.map((e) => e.fechaPublicacion)).slice(-12);
  const bopMonths = monthSeries(bop.map((n) => n.fecha)).slice(-12);
  const categories = countBy(entries.map((e) => e.categoria || "Sin categoría"));

  const archived = entries.filter((e) => e.archivo?.estado === "guardado").length;
  const withdrawn = entries.filter((e) => e.archivo?.estado === "no disponible").length;
  const summarized = entries.filter(hasSummary).length;

  // Mayoral resolutions are numbered in sequence each year: the highest number cited
  // so far is a lower bound on how many have been signed.
  const year = new Date().getFullYear();
  let topResolution: { number: number; fecha: string } | null = null;
  for (const item of [...entries.map((e) => ({ refs: e.resoluciones, fecha: e.fechaPublicacion })), ...bop.map((n) => ({ refs: n.resoluciones, fecha: n.fecha }))]) {
    for (const ref of item.refs ?? []) {
      const [refYear, number] = ref.split("-").map(Number);
      if (refYear === year && (!topResolution || number > topResolution.number)) topResolution = { number, fecha: item.fecha };
    }
  }

  const plenos = entries.filter((e) => /pleno/i.test(e.procedimiento));
  const juntas = entries.filter((e) => /junta de gobierno/i.test(e.procedimiento));
  const agendaItems = plenos.flatMap((e) => e.detalles?.puntos ?? []);
  const motions = countBy(
    agendaItems
      .map((p) => (p.texto.match(/^grupo\s+(?:municipal\s+)?([a-záéíóúñ]+(?:\s+[a-záéíóúñ]+)?)\s*[.\-–:]/i) ?? [])[1])
      .filter((group): group is string => Boolean(group))
      .map((group) => group.toUpperCase())
  );
  // One or two agendas are too few to say anything about who brings what to the Pleno.
  const agendasRead = plenos.filter((e) => (e.detalles?.puntos?.length ?? 0) > 0).length;
  const spans = procedures.map((p) => p.days).sort((a, b) => a - b);

  const body = `
      <section class="intro">
        <p class="eyebrow">Tablón de anuncios y ${I.boletin.nombre} · últimos 12 meses</p>
        <h1>Cifras</h1>
        <p class="lede">Qué publica el Ayuntamiento, cuánto, y qué pasa con esos documentos. Todo se calcula a partir de las publicaciones recogidas por este sitio; cada cifra explica de dónde sale.</p>
      </section>

      <section class="panel" aria-labelledby="fig-publish">
        <h2 id="fig-publish">Publicaciones</h2>
        <div class="tiles">
          ${tile(fmt(entries.length), "anuncios en el tablón")}
          ${tile(fmt(bop.length), `anuncios de ${TOWN} en el BOP`)}
          ${tile(pct(summarized, entries.length), "con resumen legible", undefined, `${fmt(summarized)} de ${fmt(entries.length)}; el resto son escaneos o documentos retirados`)}
        </div>
        ${columnChart("Anuncios en el tablón por mes", months, "anuncios")}
        <p class="note">Hasta noviembre de 2026 el sitio solo conservaba las 200 publicaciones más recientes, así que los meses anteriores están incompletos.</p>
        ${bopMonths.length ? columnChart(`Anuncios de ${TOWN} en el BOP por mes`, bopMonths, "anuncios") : ""}
        ${barList("Anuncios del tablón por categoría", categories, "anuncios")}
      </section>

      <section class="panel" aria-labelledby="fig-archive">
        <h2 id="fig-archive">Documentos retirados</h2>
        <p>El Ayuntamiento retira los anuncios de su sede electrónica pasado un tiempo. Este sitio guarda una copia de cada uno en cuanto aparece.</p>
        <div class="tiles">
          ${tile(fmt(archived), "anuncios del tablón con copia guardada")}
          ${tile(fmt(withdrawn), "ya retirados cuando intentamos guardarlos", undefined, "Publicados antes de que empezara el archivo (noviembre de 2026)")}
        </div>
      </section>

      <section class="panel" aria-labelledby="fig-gov">
        <h2 id="fig-gov">Gobierno municipal</h2>
        <div class="tiles">
          ${tile(topResolution ? fmt(topResolution.number) : "—", `resoluciones de Alcaldía en ${year}, como mínimo`, undefined, topResolution ? `La resolución con el número más alto citada en un documento es la ${fmt(topResolution.number)}/${year} (publicado el ${topResolution.fecha}). Se numeran en orden cada año.` : "Aún no se ha leído ninguna.")}
          ${tile(fmt(plenos.length), "convocatorias del Pleno publicadas")}
          ${tile(fmt(juntas.length), "convocatorias de la Junta de Gobierno")}
          ${tile(fmt(agendaItems.length), "asuntos en los órdenes del día del Pleno leídos")}
        </div>
        ${motions.length && agendasRead >= 3 ? barList("Propuestas de los grupos municipales en el Pleno", motions, "propuestas") : ""}
      </section>

      <section class="panel" aria-labelledby="fig-time">
        <h2 id="fig-time">Tiempos</h2>
        <div class="tiles">
          ${tile(fmt(procedures.length), "procedimientos enlazados", "/procedimientos")}
          ${tile(spans.length ? `${fmt(median(spans))} días` : "—", "duración mediana")}
        </div>
        <p class="note">La duración va de la publicación del primer documento de un procedimiento a la del último. Crecerá a medida que se enlacen más documentos.</p>
      </section>

      <section class="panel" aria-labelledby="fig-next">
        <h2 id="fig-next">Próximamente</h2>
        <p>Periodo medio de pago a proveedores, contratos y subvenciones concedidas. El presupuesto y el gasto real por áreas ya están en <a href="/presupuesto">Presupuesto</a>.</p>
      </section>`;
  return layout({
    title: "Cifras",
    description: `Cifras sobre lo que publica el ${I.ayuntamiento}: anuncios por mes y categoría, documentos retirados, resoluciones y plenos.`,
    canonical: `${origin}/cifras`,
    origin,
    active: "cifras",
    body
  });
}

// ---------------------------------------------------------------------------
// Charts: single-series SVG (accent colour, so no legend), a native <title>
// tooltip per mark, and a data table for each chart.

type Datum = { label: string; value: number };

function columnChart(title: string, data: Datum[], unit: string): string {
  if (!data.length) return "";
  const maxIndex = data.reduce((best, d, i) => (d.value > data[best].value ? i : best), 0);
  return vcolumns(title, data.map((d) => ({ label: d.label, values: [d.value] })), {
    names: [unit],
    format: (v) => `${fmt(v)} ${unit}`,
    valueFormat: fmt,
    axisFormat: fmt,
    niceMax,
    labelIndexes: [maxIndex, data.length - 1],
    table: dataTable(title, data, unit)
  });
}

function barList(title: string, data: Datum[], unit: string): string {
  return hbars(title, data.map((d) => ({ label: d.label, value: d.value, tip: `${d.label}: ${fmt(d.value)} ${unit}` })), {
    format: fmt,
    table: dataTable(title, data, unit)
  });
}

function dataTable(title: string, data: Datum[], unit: string): string {
  return `<details class="chart-table"><summary>Ver datos</summary><div class="table-scroll" tabindex="0" role="region" aria-label="${esc(title)}: datos"><table><caption class="sr-only">${esc(title)}</caption><thead><tr><th scope="col">${
    unit === "anuncios" ? "Periodo / categoría" : "Grupo"
  }</th><th scope="col">${esc(unit[0].toUpperCase() + unit.slice(1))}</th></tr></thead><tbody>${data
    .map((d) => `<tr><td>${esc(d.label)}</td><td>${fmt(d.value)}</td></tr>`)
    .join("")}</tbody></table></div></details>`;
}

// 4px rounded data end, square at the baseline.
export function niceMax(value: number): number {
  if (value <= 0) return 1;
  const step = 10 ** Math.floor(Math.log10(value));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * step >= value) return m * step;
  return 10 * step;
}

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

function monthSeries(dates: string[]): Datum[] {
  const counts = new Map<string, number>();
  for (const date of dates) {
    const [, month, year] = date.split("/");
    if (!month || !year) continue;
    const key = `${year}-${month}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const keys = [...counts.keys()].sort();
  if (!keys.length) return [];
  // Fill gaps so empty months show as zero.
  const out: Datum[] = [];
  let [y, m] = keys[0].split("-").map(Number);
  const [endY, endM] = keys[keys.length - 1].split("-").map(Number);
  while (y < endY || (y === endY && m <= endM)) {
    const key = `${y}-${String(m).padStart(2, "0")}`;
    out.push({ label: `${MONTHS[m - 1]} ${String(y).slice(2)}`, value: counts.get(key) ?? 0 });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

function countBy(values: string[]): Datum[] {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
}

// ---------------------------------------------------------------------------
// Small pieces

export function tile(value: string, label: string, href?: string, detail?: string): string {
  const inner = `<span class="tile-value">${esc(value)}</span><span class="tile-label">${esc(label)}</span>${
    detail ? `<span class="tile-detail">${esc(detail)}</span>` : ""
  }`;
  return href ? `<a class="tile" href="${href}">${inner}</a>` : `<div class="tile">${inner}</div>`;
}

export function sourceChip(kind: Doc["kind"]): string {
  return kind === "bop" ? `<span class="chip chip-bop">BOP</span>` : `<span class="chip chip-tablon">Tablón</span>`;
}

function docLink(doc: Doc): string {
  return `<a href="${doc.page}">${doc.kind === "bop" ? "BOP" : "Tablón"} ${esc(doc.fecha)}</a>`;
}

function describeRefs(refs: string[]): string {
  return refs
    .slice(0, 4)
    .map((ref) => (ref.startsWith("exp:") ? `Expte. ${ref.slice(4)}` : `Resolución ${ref.slice(4)}`))
    .join(" · ");
}

// The 404 page: the closed gate of the Hacienda del Santo Ángel, recoloured in the site's colours
// (public/img/hacienda-404.*, a CC BY-SA 4.0 photo, credited under it as the licence asks).
export function notFoundPage(origin: string, canonical: string): string {
  const back = canonical.replace(origin, "") || "/";
  return layout({
    title: "Página no encontrada",
    description: "La página que buscas no existe o ha cambiado de dirección.",
    canonical,
    origin,
    noindex: true,
    body: `<section class="notfound">
        <figure class="notfound-figure">
          <picture><source srcset="/img/hacienda-404.webp" type="image/webp" /><img src="/img/hacienda-404.jpg" width="1200" height="800" alt="La torre y la puerta cerrada de la Hacienda del Santo Ángel, en Gines, en verde y amarillo" /></picture>
          <figcaption>Hacienda del Santo Ángel, Gines. Foto: <a href="https://commons.wikimedia.org/wiki/File:Hacienda_del_Santo_%C3%81ngel.jpg" rel="noopener">CarlosVdeHabsburgo</a> (<a href="https://creativecommons.org/licenses/by-sa/4.0/deed.es" rel="noopener license">CC BY-SA 4.0</a>), recortada y recoloreada; esta versión, con la misma licencia.</figcaption>
        </figure>
        <p class="eyebrow">Error 404</p>
        <h1>Esta puerta está cerrada</h1>
        <p class="lede">La página que buscas no existe, ha cambiado de dirección o el documento ya no está publicado. El resto del sitio sigue abierto.</p>
        <form class="notfound-search" action="/buscar" method="get" role="search" aria-label="Buscar en el sitio">
          <input type="search" name="q" placeholder="Anuncio, ordenanza, empresa…" aria-label="Buscar" autocomplete="off" />
          <button class="button" type="submit">Buscar</button>
        </form>
        <p class="notfound-links">${back !== "/" ? `<a class="button secondary" href="${esc(back)}">Volver a ${esc(back.slice(1).split("/")[0].replace(/-/g, " "))}</a> ` : ""}<a class="button secondary" href="/">Lo último del Ayuntamiento</a> ${back.startsWith("/normativa") ? "" : '<a class="button secondary" href="/normativa">Ordenanzas</a>'}</p>
      </section>`
  });
}

function median(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

function pct(part: number, total: number): string {
  return total ? `${Math.round((part / total) * 100)} %` : "—";
}

const numberFormat = new Intl.NumberFormat("es-ES");
export function fmt(value: number): string {
  return numberFormat.format(Math.round(value));
}

export function dateValue(value: string): number {
  const [d, m, y] = value.split("/").map(Number);
  return d && m && y ? Date.UTC(y, m - 1, d) : 0;
}

export function isoDate(value: string): string | null {
  const time = dateValue(value);
  return time ? new Date(time).toISOString() : null;
}

export function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}

export function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
