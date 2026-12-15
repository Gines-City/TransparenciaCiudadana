import I from "@instancia/instancia";
import { madridToday } from "./deadlines";

// The v2 design's page shell (the default since 2026-12-15, see src/uiVariant.ts): a side menu with every section,
// a top bar with the search, and on phones a bar of shortcuts at the bottom. The page content
// is the same as in v1; public/v2.css restyles it.

const ICON_PATHS: Record<string, string> = {
  avisos: "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0",
  hoy: "M3 11.5 12 4l9 7.5M5.5 9.5V20h4.5v-5.5h4V20h4.5V9.5",
  anios: "M4 6.5h16V20H4zM4 10.5h16M8.5 3.5v4M15.5 3.5v4M8 14h2M14 14h2M8 17h2",
  pleno: "M3 9.5 12 4.5l9 5M5.5 10v8M10 10v8M14 10v8M18.5 10v8M3 20.5h18",
  dinero: "M12 21a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM15 9.2a3.5 3.5 0 1 0 0 5.6M7.5 11h6M7.5 13.5h6",
  presupuesto: "M4 7.5h14.5a2.5 2.5 0 0 1 2.5 2.5v7.5a2.5 2.5 0 0 1-2.5 2.5h-13A1.5 1.5 0 0 1 4 18.5zM4 7.5 15 4.5v3M16.5 14h1.5",
  junta: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20v-.5A5.5 5.5 0 0 1 8.5 14h1a5.5 5.5 0 0 1 5.5 5.5v.5M16 4.3a3.5 3.5 0 0 1 0 6.4M21 20v-.5a5.5 5.5 0 0 0-3.5-5.1",
  publicaciones: "M6.5 3.5h8l4.5 4.5v12.5h-12.5zM14.5 3.5V8H19M9.5 12.5h6M9.5 16h4.5",
  normativa: "M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3M9 7h6",
  plazos: "M12 21a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM12 8v4.5l3 2",
  procedimientos: "M6 3.5v11M6 20.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM18 8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM18 8.5c0 5-6 4-11 8.5",
  empresas: "M4 20.5V5l8-2.5v18M12 8.5h8v12M7.5 8h1.5M7.5 12h1.5M7.5 16h1.5M15.5 12h1.5M15.5 16h1.5M2.5 20.5h19",
  contratos: "M9 3.5h6v3H9zM15 5h3.5v15.5h-13V5H9M8.5 11.5h7M8.5 15.5h4.5",
  subvenciones: "M3.5 8.5h17v4h-17zM5 12.5v8h14v-8M12 8.5v12M12 8.5S9.5 3.5 7.5 5s4.5 3.5 4.5 3.5zm0 0s2.5-5 4.5-3.5-4.5 3.5-4.5 3.5z",
  deuda: "M3 6h18v12.5H3zM3 10h18M7 15h4",
  vecinos: "M3 20.5h18M5.5 20.5V11M10 20.5V4.5M14.5 20.5v-7M19 20.5V8",
  sociedades: "M3.5 8h17v12h-17zM9 8V5h6v3M3.5 13h17M11 13v2h2v-2",
  fiestas: "M12 3.5l2.3 5 5.2.6-3.9 3.6 1.1 5.3-4.7-2.7-4.7 2.7 1.1-5.3-3.9-3.6 5.2-.6z",
  prensa: "M4 5h12.5v14a2 2 0 0 0 2 2H6a2 2 0 0 1-2-2zM16.5 9H20v10a2 2 0 0 1-2 2M7.5 9h5.5M7.5 12.5h5.5M7.5 16h3.5",
  cifras: "M12 3.5V12h8.5A8.5 8.5 0 1 1 12 3.5zM15 3.8a8.5 8.5 0 0 1 5.2 5.2H15z",
  curiosidades: "M9.5 18h5M10.5 21h3M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.2h5c0-.9.4-1.7 1.1-2.2A6 6 0 0 0 12 3z",
  transparencia: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  feeds: "M5.5 19.5h.01M4.5 11a8.5 8.5 0 0 1 8.5 8.5M4.5 4.5a15 15 0 0 1 15 15",
  datos: "M12 8.5c4.1 0 7.5-1.3 7.5-3S16.1 2.5 12 2.5 4.5 3.8 4.5 5.5s3.4 3 7.5 3zM4.5 5.5v13c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-13M4.5 12c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3",
  metodo: "M9.5 3.5h5M10.5 3.5v6l-5 8.5a2 2 0 0 0 1.7 3h9.6a2 2 0 0 0 1.7-3l-5-8.5v-6M7.5 15h9",
  cambios: "M3.5 12a8.5 8.5 0 1 0 2.8-6.3L3.5 8.5M3.5 3.5v5h5M12 8v4.5l3 2",
  quienes: "M12 21a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM12 11v5.5M12 7.8v.01",
  buscar: "M10.5 17.5a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM15.6 15.6 21 21",
  menu: "M4 6.5h16M4 12h16M4 17.5h16",
  cerrar: "M6 6l12 12M18 6 6 18",
  enviar: "M21 3.5 3 10.5l7 3 3 7zM21 3.5 10 13.5",
  imprimir: "M7 9V3.5h10V9M7 17H4.5A1.5 1.5 0 0 1 3 15.5v-5A1.5 1.5 0 0 1 4.5 9h15a1.5 1.5 0 0 1 1.5 1.5v5a1.5 1.5 0 0 1-1.5 1.5H17M7 14h10v7H7z",
  volver: "M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11"
};

const ALIASES: Record<string, string> = { ayuntamiento: "pleno", endatos: "cifras" };

export function icon(name: string, size = 20): string {
  const d = ICON_PATHS[ALIASES[name] ?? name] ?? ICON_PATHS.publicaciones;
  return `<svg class="v2-icon" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

export type LayoutV2Input = {
  headMeta: string;
  footerInner: string;
  tailScripts: string;
  mainInner: string;
  active?: string;
  printable?: boolean;
  siteName: string;
  town: string;
  themeToggle: string;
  assetVersion: string;
  aviso?: string | null;
  telegram?: string | null;
  whatsapp?: string | null;
};

const escText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// The menu, by what people want to know rather than by where the data comes from.
function menu(): { top: string[][]; groups: [string, string[][]][] } {
  const on = <T>(flag: unknown, items: T[]): T[] => (flag ? items : []);
  return {
    top: [["hoy", "/", "Hoy"]],
    groups: [
      ["Participa", [["plazos", "/plazos", "Plazos abiertos"], ["avisos", "/avisos", "Avisos por correo"], ["procedimientos", "/procedimientos", "Procedimientos"]]],
      ["Ayuntamiento", [
        ["ayuntamiento", "/ayuntamiento", "Resumen"],
        ...on(I.actasPleno, [["pleno", "/pleno", "Pleno"]]),
        ...on(I.actasJunta, [["junta", "/junta-de-gobierno", "Junta de Gobierno"]]),
        ["publicaciones", "/publicaciones", "Publicaciones"],
        ...on(I.normativa?.length, [["normativa", "/normativa", "Normativa"]]),
        ...on(I.prensa, [["prensa", "/prensa", "Periódico municipal"]]),
        ["transparencia", "/transparencia", "Transparencia"]
      ]],
      ["Dinero", [
        ["dinero", "/dinero", "Resumen"],
        ["presupuesto", "/presupuesto", "Presupuesto y gasto"],
        ...on(I.contratosMenores, [["contratos", "/contratos", "Contratos"]]),
        ["empresas", "/empresas", "Empresas"],
        ...on(I.bdns, [["subvenciones", "/subvenciones", "Subvenciones"]]),
        ["deuda", "/deuda-y-pagos", "Deuda y pagos"],
        ["sociedades", "/sociedades-municipales", "Sociedades municipales"]
      ]],
      ["Datos", [
        ["endatos", "/en-cifras", "Resumen"],
        ["anios", `/${madridToday().slice(0, 4)}`, "Año a año"],
        ["cifras", "/cifras", "Cifras"],
        ...on(I.vecinos, [["vecinos", "/vecinos", "Comparar con vecinos"]]),
        ["fiestas", "/fiestas", "Fiestas"],
        ["curiosidades", "/curiosidades", "Curiosidades"],
        ["cambios", "/cambios", "Documentos cambiados"]
      ]],
      ["Sobre esta web", [["datos", "/datos", "Datos abiertos"], ["feeds", "/feeds", "Canales RSS"], ["metodo", "/metodo", "Método"], ["quienes", "/quienes-somos", "Quiénes somos"]]]
    ]
  };
}

export function layoutV2(o: LayoutV2Input): string {
  const { top, groups: menuGroups } = menu();
  const item = ([key, href, label]: string[]) =>
    `<li><a class="v2-nav-link" href="${href}"${key === o.active ? ' aria-current="page"' : ""}>${icon(key)}<span>${label}</span></a></li>`;
  const groups = menuGroups
    .filter(([, items]) => items.length)
    .map(([heading, items], i) => `<div class="v2-nav-group"><p class="v2-nav-title" id="v2-g${i}">${heading}</p><ul aria-labelledby="v2-g${i}">${items.map(item).join("")}</ul></div>`)
    .join("");
  // Phones and tablets: the other pages of this page's section, as tabs under the top bar.
  const section = menuGroups.find(([, items]) => items.some(([key]) => key === o.active));
  const subnav = section && section[1].length > 1
    ? `<nav class="v2-subnav" aria-label="${section[0]}"><div class="v2-subnav-in">${section[1].map(([key, href, label]) => `<a href="${href}"${key === o.active ? ' aria-current="page"' : ""}>${label === "Resumen" ? section[0] : label}</a>`).join("")}</div></nav>`
    : "";
  const channels = [
    o.telegram ? `<a class="v2-pill" href="https://t.me/${escText(o.telegram)}" rel="noopener">Telegram</a>` : "",
    o.whatsapp ? `<a class="v2-pill" href="${escText(o.whatsapp)}" rel="noopener">WhatsApp</a>` : "",
    `<a class="v2-pill" href="/avisos">Correo</a>`
  ].filter(Boolean).join("");
  const tab = ([key, href, label]: string[]) =>
    `<a class="v2-tab" href="${href}"${key === o.active ? ' aria-current="page"' : ""}>${icon(key, 22)}<span>${label}</span></a>`;
  const tabs = [["hoy", "/", "Hoy"], ["ayuntamiento", "/ayuntamiento", "Ayuntamiento"], ["dinero", "/dinero", "Dinero"]];

  return `<!doctype html>
<html lang="es" class="v2">
  <head>
    ${o.headMeta.trim()}
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@500..800&family=Instrument+Sans:ital,wght@0,400..700;1,400&display=swap" rel="stylesheet" />
    <link rel="stylesheet" href="/styles.css?v=${o.assetVersion}" />
    <link rel="stylesheet" href="/v2.css?v=${o.assetVersion}" />
    <script src="/theme.js?v=${o.assetVersion}"></script>
  </head>
  <body id="arriba" class="v2-body">
    <a class="skip-link" href="#contenido">Saltar al contenido</a>
    <div class="v2-app">
      <aside class="v2-side" id="v2-side" aria-label="Menú principal">
        <div class="v2-side-head">
          <a class="v2-brand" href="/" aria-label="${o.siteName} ${o.town}: inicio">
            <img src="/logo.png" width="36" height="36" alt="" />
            <span><strong>Transparencia</strong><small>Ciudadana · ${o.town}</small></span>
          </a>
          <button class="v2-icon-btn v2-close" type="button" data-v2-close aria-label="Cerrar el menú">${icon("cerrar")}</button>
        </div>
        <nav class="v2-nav" aria-label="Secciones">
          <ul class="v2-nav-main">${top.map(item).join("")}</ul>
          ${groups}
          ${channels ? `<div class="v2-side-card"><p class="v2-side-card-title">${icon("enviar", 18)} Cada mañana, en tu móvil</p><p>Lo nuevo y los plazos que terminan, en un mensaje al día.</p><div class="v2-pills">${channels}</div></div>` : ""}
        </nav>
      </aside>
      <div class="v2-scrim" data-v2-close hidden></div>
      <div class="v2-column">
        <header class="site-header v2-top">
          ${o.aviso ? `<div class="test-banner" role="note">${escText(o.aviso)}</div>` : ""}
          <div class="v2-top-inner">
            <button class="v2-icon-btn v2-menu" type="button" aria-controls="v2-side" aria-expanded="false" aria-label="Abrir el menú">${icon("menu", 22)}</button>
            <a class="v2-top-brand" href="/" aria-label="${o.siteName}: inicio"><img src="/logo.png" width="30" height="30" alt="" /></a>
            <form class="v2-search" action="/buscar" method="get" role="search" aria-label="Buscar en el sitio">
              ${icon("buscar", 18)}
              <input type="search" name="q" placeholder="Busca anuncios, contratos, empresas, plenos…" aria-label="Buscar" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="v2-suggest" />
              <kbd aria-hidden="true">/</kbd>
              <div class="v2-suggest" id="v2-suggest" role="listbox" aria-label="Sugerencias" hidden></div>
            </form>
            <div class="v2-top-actions">
              ${o.printable ? `<button class="v2-icon-btn v2-print" type="button" data-print title="Imprimir o guardar en PDF" aria-label="Imprimir o guardar en PDF">${icon("imprimir", 20)}</button>` : ""}
              ${o.themeToggle}
            </div>
          </div>
          ${subnav}
        </header>
        <main id="contenido" class="v2-main">
${o.mainInner}
        </main>
        <footer class="site-footer v2-footer">
          <div class="site-status" id="site-status" role="status" hidden></div>
          <div class="footer-grid">
${o.footerInner}          </div>
          <p class="v2-old-design"><a href="?ui=v1">Ver la web con el diseño anterior</a></p>
        </footer>
      </div>
    </div>
    <nav class="v2-tabbar" aria-label="Accesos rápidos">
      ${tabs.map(tab).join("")}
      <a class="v2-tab" href="/buscar"${o.active === "buscar" ? ' aria-current="page"' : ""}>${icon("buscar", 22)}<span>Buscar</span></a>
      <button class="v2-tab v2-menu" type="button" aria-controls="v2-side" aria-expanded="false">${icon("menu", 22)}<span>Menú</span></button>
    </nav>
    <a class="to-top" href="#arriba" aria-label="Volver arriba"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 14l6-6 6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></a>
    <script src="/v2.js?v=${o.assetVersion}" type="module"></script>
    ${o.tailScripts}
  </body>
</html>`;
}
