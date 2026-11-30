// /normativa (every regulation, by type) and /normativa/<slug> (one regulation: index, every
// article with its own anchor, full text, cited laws linked to the BOE, official document).

import I from "@instancia/instancia";
import { citations, type Block } from "./lawText";
import type { Norma, NormaTexto, Tipo } from "./normativa";
import { esc, layout, truncate } from "./pages";

const TIPOS: { tipo: Tipo; plural: string }[] = [
  { tipo: "Ordenanza fiscal", plural: "Ordenanzas fiscales" },
  { tipo: "Ordenanza", plural: "Ordenanzas" },
  { tipo: "Reglamento", plural: "Reglamentos" },
  { tipo: "Estatutos", plural: "Estatutos" },
  { tipo: "Bases", plural: "Bases" },
  { tipo: "Otras disposiciones", plural: "Otras disposiciones" }
];

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function meta(n: Norma): string {
  const parts = [
    n.estado === "En tramitación" ? '<span class="tag tag-pending">En tramitación</span>' : "",
    n.articulos ? plural(n.articulos, "artículo", "artículos") : "",
    n.boletin ? esc(n.boletin) : "",
    n.lectura.pendientes ? `escaneado: ${plural(n.lectura.pendientes, "página", "páginas")} por leer` : n.lectura.ocr ? "leído de un escaneado" : ""
  ].filter(Boolean);
  return parts.join(" · ");
}

export function renderNormativaIndex(origin: string, normas: Norma[]): string {
  const groups = TIPOS.map(({ tipo, plural: name }) => {
    const list = normas.filter((n) => n.tipo === tipo);
    if (!list.length) return "";
    return `
      <section class="panel" aria-labelledby="t-${tipo.replace(/\s/g, "-").toLowerCase()}">
        <h2 id="t-${tipo.replace(/\s/g, "-").toLowerCase()}">${esc(name)} <span class="muted">(${list.length})</span></h2>
        <ul class="norm-list">${list
          .map((n) => `<li><a href="/normativa/${esc(n.slug)}">${esc(n.titulo)}</a><p class="search-meta">${meta(n)}</p></li>`)
          .join("")}</ul>
      </section>`;
  }).join("");
  const articles = normas.reduce((s, n) => s + n.articulos, 0);
  return layout({
    title: "Normativa municipal",
    description: `Ordenanzas, reglamentos, estatutos y bases del ${I.ayuntamiento}, con el texto completo artículo por artículo y enlace al documento oficial.`,
    canonical: `${origin}/normativa`,
    origin,
    active: "normativa",
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name: `Normativa municipal de ${I.municipio}`,
      url: `${origin}/normativa`,
      hasPart: normas.map((n) => ({ "@type": "Legislation", name: n.titulo, url: `${origin}/normativa/${n.slug}` }))
    },
    body: `
      <section class="intro">
        <p class="eyebrow">Normativa</p>
        <h1>Las normas del ${esc(I.ayuntamiento)}</h1>
        <p class="lede">Ordenanzas, reglamentos, estatutos y bases que el Ayuntamiento publica en su portal de transparencia, con el texto completo artículo por artículo: cada artículo tiene su propio enlace para citarlo.</p>
      </section>
      <form class="filters search-form" action="/buscar" method="get" role="search" aria-label="Buscar en la normativa">
        <label class="field field-grow"><span>Buscar en la normativa</span><input type="search" name="q" placeholder="Terrazas, perros, ruido, tasa de basura…" autocomplete="off" /></label>
        <input type="hidden" name="tipo" value="norma" />
        <button class="button" type="submit">Buscar</button>
      </form>
      <p class="muted">${plural(normas.length, "norma", "normas")} · ${plural(articles, "artículo", "artículos")}</p>
      ${groups || '<section class="panel"><p>Todavía no hay normas leídas.</p></section>'}
      <p class="note">El texto se lee del documento oficial y se divide en artículos automáticamente; si algo no cuadra, el documento oficial es la referencia. Las ordenanzas fiscales vigentes solo están en el Boletín Oficial de la Provincia, no en el portal de transparencia.</p>`
  });
}

// A paragraph with the laws it cites linked to their consolidated text in the BOE.
function paragraph(text: string): string {
  let out = "";
  let at = 0;
  for (const c of citations(text)) {
    out += esc(text.slice(at, c.start)) + `<a href="${esc(c.url)}" rel="noopener" title="Texto consolidado en el BOE">${esc(text.slice(c.start, c.end))}</a>`;
    at = c.end;
  }
  return `<p>${out}${esc(text.slice(at))}</p>`;
}

const LEVEL: Record<Block["tipo"], number> = { preambulo: 2, titulo: 2, anexo: 2, capitulo: 3, seccion: 4, disposicion: 3, articulo: 4 };

function blockHtml(b: Block): string {
  const h = LEVEL[b.tipo];
  const label = b.titulo ? `${esc(b.etiqueta)}.` : esc(b.etiqueta);
  return `<section class="norm-block norm-${b.tipo}" id="${esc(b.ancla)}">
        <h${h}><a class="norm-anchor" href="#${esc(b.ancla)}" aria-label="Enlace a ${esc(b.etiqueta)}">${label}</a>${b.titulo ? ` ${esc(b.titulo)}` : ""}</h${h}>
        ${b.parrafos.map(paragraph).join("\n        ")}
      </section>`;
}

function toc(blocks: Block[]): string {
  const items = blocks
    .filter((b) => b.tipo !== "preambulo" || blocks.length > 1)
    .map((b) => `<li class="toc-${b.tipo}"><a href="#${esc(b.ancla)}">${esc(b.etiqueta)}${b.titulo ? `. ${esc(truncate(b.titulo, 90))}` : ""}</a></li>`)
    .join("");
  const n = blocks.filter((b) => b.tipo === "articulo").length;
  return `<nav class="panel norm-toc" aria-label="Índice"><details${n <= 40 ? " open" : ""}><summary>Índice${n ? ` (${plural(n, "artículo", "artículos")})` : ""}</summary><ol>${items}</ol></details></nav>`;
}

function description(n: Norma, t: NormaTexto): string {
  const first = t.bloques.find((b) => b.tipo === "articulo" && b.parrafos.length)?.parrafos[0] ?? t.bloques.find((b) => b.parrafos.length)?.parrafos[0];
  return truncate(`${n.titulo}. ${first ?? `${n.tipo} del ${I.ayuntamiento}.`}`, 200);
}

export function renderNormaPage(origin: string, n: Norma, t: NormaTexto): string {
  const canonical = `${origin}/normativa/${n.slug}`;
  const copy = n.copia ? `/archivo/${n.copia.replace(/^documentos\//, "")}` : null;
  const notes = [
    n.estado === "En tramitación" ? "Este texto está <strong>en tramitación</strong>: se publicó para información pública y puede cambiar antes de su aprobación definitiva." : "",
    n.lectura.pendientes ? `El documento es un escaneado y se está leyendo página a página: faltan ${plural(n.lectura.pendientes, "página", "páginas")}.` : "",
    n.lectura.ocr && !n.lectura.pendientes ? "El documento es un escaneado: su texto lo ha leído un modelo de visión y puede tener errores de lectura." : "",
    n.lectura.aviso ? esc(n.lectura.aviso) : ""
  ].filter(Boolean);
  const articles = t.bloques.filter((b) => b.tipo === "articulo");
  const body = `
      <nav class="crumbs" aria-label="Ruta"><a href="/normativa">Normativa</a> <span aria-hidden="true">›</span> ${esc(n.tipo)}</nav>
      <section class="intro">
        <p class="eyebrow">${esc(n.tipo)}${n.estado === "En tramitación" ? " · en tramitación" : ""}</p>
        <h1>${esc(n.titulo)}</h1>
        <p class="lede">${[n.boletin ? `Publicada en el ${esc(n.boletin)}` : "", articles.length ? plural(articles.length, "artículo", "artículos") : ""].filter(Boolean).join(" · ")}</p>
        <p class="actions"><a class="button" href="${esc(n.enlace)}" rel="noopener noreferrer">Documento oficial</a>${copy ? ` <a class="button secondary" href="${esc(copy)}">Copia archivada</a>` : ""}</p>
      </section>
      ${notes.length ? `<section class="panel note-panel">${notes.map((x) => `<p>${x}</p>`).join("")}</section>` : ""}
      ${t.bloques.length > 2 ? toc(t.bloques) : ""}
      <article class="panel norm-text" lang="es">
        ${t.bloques.map(blockHtml).join("\n      ")}
      </article>
      ${t.anuncio.length ? `<section class="panel"><details><summary>Texto del anuncio de publicación</summary>${t.anuncio.map(paragraph).join("")}</details></section>` : ""}
      ${(n.publicaciones?.length ?? 0) > 1 ? `<section class="panel"><h2>Publicaciones</h2><p>El texto de arriba es el de la publicación más completa (<a href="${esc(n.enlace)}" rel="noopener noreferrer">documento oficial</a>).</p><ul class="norm-pubs">${n.publicaciones!
        .map((p) => `<li><a href="${esc(p.enlace)}" rel="noopener noreferrer">${esc(p.titulo)}</a> <span class="search-meta">${[esc(p.boletin ?? p.fuente), p.estado === "En tramitación" ? "en tramitación" : ""].filter(Boolean).join(" · ")}</span></li>`)
        .join("")}</ul></section>` : ""}
      ${t.citas.length ? `<section class="panel"><h2>Leyes que cita</h2><ul class="norm-laws">${t.citas.map((c) => `<li><a href="${esc(c.url)}" rel="noopener">${esc(c.norma)}</a></li>`).join("")}</ul><p class="note">Enlaces al texto consolidado en el BOE.</p></section>` : ""}
      <p class="note">Texto leído automáticamente del documento oficial (${esc(n.seccion)} del portal de transparencia). Si algo no cuadra, el documento oficial es la referencia.</p>`;
  return layout({
    title: n.titulo,
    description: description(n, t),
    canonical,
    origin,
    active: "normativa",
    ogType: "article",
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "Legislation",
      name: n.titulo,
      legislationType: n.tipo,
      legislationJurisdiction: `${I.municipio} (${I.provincia}, España)`,
      legislationPassedBy: { "@type": "GovernmentOrganization", name: I.ayuntamiento },
      inLanguage: "es",
      url: canonical,
      sameAs: n.enlace,
      ...(n.estado === "En tramitación" ? { legislationLegalForce: "https://schema.org/NotInForce" } : {}),
      hasPart: articles.slice(0, 300).map((a) => ({ "@type": "Legislation", name: `${a.etiqueta}${a.titulo ? `. ${a.titulo}` : ""}`, url: `${canonical}#${a.ancla}` }))
    },
    body
  });
}
