// /normativa (every regulation, by type) and /normativa/<slug> (one regulation: index, every
// article with its own anchor, full text, cited laws linked to the BOE, official document).

import I from "@instancia/instancia";
import { citations, type Block } from "./lawText";
import type { Norma, NormaTexto, Pregunta, Tipo } from "./normativa";
import { DESTACADOS } from "./normativaCurada";
import type { Mencion } from "./normaLinks";
import { esc, layout, truncate } from "./pages";

// Order on the index: the rules of daily life first, then taxes and fees (by their number).
const TIPOS: { tipo: Tipo; plural: string; lede?: string }[] = [
  { tipo: "Ordenanza", plural: "Ordenanzas", lede: "Las normas de convivencia y de los servicios municipales." },
  { tipo: "Ordenanza fiscal", plural: "Impuestos, tasas y precios públicos", lede: "Las ordenanzas fiscales, por su número: qué se paga al Ayuntamiento, quién lo paga y cuánto." },
  { tipo: "Reglamento", plural: "Reglamentos" },
  { tipo: "Estatutos", plural: "Estatutos" },
  { tipo: "Bases", plural: "Bases" },
  { tipo: "Otras disposiciones", plural: "Otras disposiciones" }
];

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const numberLabel = (n: Norma) => (n.numero !== undefined ? `n.º ${n.numero}` : "");
// Numbered ones by number, then the rest by title.
const byNumber = (a: Norma, b: Norma) => (a.numero ?? 1e9) - (b.numero ?? 1e9) || a.titulo.localeCompare(b.titulo, "es");

function meta(n: Norma): string {
  const parts = [
    n.estado === "En tramitación" ? '<span class="tag tag-pending">En tramitación</span>' : "",
    n.articulos ? plural(n.articulos, "artículo", "artículos") : "",
    n.boletin ? esc(n.boletin) : "",
    n.lectura.pendientes ? `escaneado: ${plural(n.lectura.pendientes, "página", "páginas")} por leer` : n.lectura.ocr ? "leído de un escaneado" : ""
  ].filter(Boolean);
  return parts.join(" · ");
}

// Topics people search by ("basura", "vado", "piscina"), each pointing at its regulation, or at a
// search when several regulations share it.
function topics(normas: Norma[]): string {
  const map = new Map<string, { label: string; normas: Norma[] }>();
  for (const n of normas) {
    for (const t of n.temas ?? []) {
      const key = t.toLocaleLowerCase("es");
      const e = map.get(key) ?? { label: t, normas: [] };
      if (!e.normas.includes(n)) e.normas.push(n);
      map.set(key, e);
    }
  }
  if (!map.size) return "";
  const chip = (e: { label: string; normas: Norma[] }) =>
      e.normas.length === 1
        ? `<li><a href="/normativa/${esc(e.normas[0].slug)}" title="${esc(e.normas[0].titulo)}">${esc(e.label)}</a></li>`
        : `<li><a href="/buscar?tipo=norma&amp;q=${encodeURIComponent(e.label)}" title="${esc(e.normas.map((n) => n.titulo).join(" · "))}">${esc(e.label)}</a></li>`;
  const all = [...map.values()].sort((a, b) => a.label.localeCompare(b.label, "es", { sensitivity: "base" }));
  const featured = DESTACADOS.map((t) => map.get(t.toLocaleLowerCase("es"))).filter((e): e is { label: string; normas: Norma[] } => Boolean(e));
  return `<section class="panel" aria-labelledby="t-temas">
        <h2 id="t-temas">Busca por tema</h2>
        ${featured.length ? `<ul class="norm-topics">${featured.map(chip).join("")}</ul>` : ""}
        <details class="norm-more"><summary>Todos los temas (${all.length})</summary><ul class="norm-topics">${all.map(chip).join("")}</ul></details>
      </section>`;
}

export function renderNormativaIndex(origin: string, normas: Norma[]): string {
  const groups = TIPOS.map(({ tipo, plural: name, lede }) => {
    const list = normas.filter((n) => n.tipo === tipo).sort(byNumber);
    if (!list.length) return "";
    const id = `t-${tipo.replace(/\s/g, "-").toLowerCase()}`;
    return `
      <section class="panel" aria-labelledby="${id}">
        <h2 id="${id}">${esc(name)} <span class="muted">(${list.length})</span></h2>
        ${lede ? `<p class="muted">${esc(lede)}</p>` : ""}
        <ul class="norm-list">${list
          .map(
            (n) =>
              `<li>${n.numero !== undefined ? `<span class="norm-num">${esc(numberLabel(n))}</span> ` : ""}<a href="/normativa/${esc(n.slug)}">${esc(n.titulo)}</a>${n.resumen ? `<p>${esc(n.resumen)}</p>` : ""}<p class="search-meta">${meta(n)}</p></li>`
          )
          .join("")}</ul>
      </section>`;
  }).join("");
  const articles = normas.reduce((s, n) => s + n.articulos, 0);
  return layout({
    title: `Ordenanzas y normas municipales de ${I.municipio}`,
    description: `Todas las ordenanzas del ${I.ayuntamiento} con su texto completo, artículo por artículo y explicadas en una frase: ruidos, limpieza de calles, impuestos y tasas (IBI, vados, basura, cementerio…), reglamentos y bases.`,
    canonical: `${origin}/normativa`,
    origin,
    active: "normativa",
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name: `Ordenanzas y normas municipales de ${I.municipio}`,
      url: `${origin}/normativa`,
      hasPart: normas.map((n) => ({ "@type": "Legislation", name: n.titulo, url: `${origin}/normativa/${n.slug}` }))
    },
    body: `
      <section class="intro">
        <p class="eyebrow">Normativa</p>
        <h1>Ordenanzas y normas de ${esc(I.municipio)}</h1>
        <p class="lede">Lo que dicen las ordenanzas, reglamentos y bases del ${esc(I.ayuntamiento)}, con el texto completo artículo por artículo, tal como se publicó, y enlace al documento oficial. Cada artículo tiene su propio enlace para citarlo.</p>
      </section>
      <form class="filters search-form" action="/buscar" method="get" role="search" aria-label="Buscar en la normativa">
        <label class="field field-grow"><span>Buscar en la normativa</span><input type="search" name="q" placeholder="Terrazas, perros, ruido, vado, piscina…" autocomplete="off" /></label>
        <input type="hidden" name="tipo" value="norma" />
        <button class="button" type="submit">Buscar</button>
      </form>
      <p class="muted">${plural(normas.length, "norma", "normas")} · ${plural(articles, "artículo", "artículos")}</p>
      ${topics(normas)}
      ${groups || '<section class="panel"><p>Todavía no hay normas leídas.</p></section>'}
      <p class="note">El texto se lee del documento oficial y se divide en artículos automáticamente; si algo no cuadra, el documento oficial es la referencia. Los títulos cortos y los resúmenes de una frase son nuestros; el título oficial está en cada página.</p>`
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

// "¿Cuánto cuesta el vado…?" → "pregunta-cuanto-cuesta-el-vado".
const faqAnchor = (q: Pregunta) => `pregunta-${q.pregunta.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").slice(0, 6).join("-")}`;

// Common questions answered from the text, each with links to the articles it comes from. A
// question whose article is not on the page (the text was read differently) is left out.
function faq(n: Norma, blocks: Block[]): string {
  const byAnchor = new Map(blocks.map((b) => [b.ancla, b]));
  const questions = (n.preguntas ?? []).filter((q) => q.articulos.every((a) => byAnchor.has(a)));
  if (!questions.length) return "";
  const link = (a: string) => `<a href="#${esc(a)}">${esc(byAnchor.get(a)!.etiqueta.replace(/^Art[íi]culo\s*/, ""))}</a>`;
  const source = (arts: string[]) => {
    const links = arts.map(link);
    return links.length === 1 ? `Lo dice el artículo ${links[0]}` : `Lo dicen los artículos ${links.slice(0, -1).join(", ")} y ${links.at(-1)}`;
  };
  const items = questions
    .map((q) => `<div class="faq-item" id="${faqAnchor(q)}"><h3>${esc(q.pregunta)}</h3><p>${esc(q.respuesta)}</p><p class="search-meta">${source(q.articulos)}.</p></div>`)
    .join("");
  return `<section class="panel norm-faq" aria-labelledby="norm-faq"><h2 id="norm-faq">Preguntas frecuentes</h2>${items}<p class="note">Respuestas en palabras sencillas sacadas del texto de esta página; lo que vale es el artículo.</p></section>`;
}

function description(n: Norma, t: NormaTexto): string {
  if (n.resumen) return truncate(n.resumen, 200);
  const first = t.bloques.find((b) => b.tipo === "articulo" && b.parrafos.length)?.parrafos[0] ?? t.bloques.find((b) => b.parrafos.length)?.parrafos[0];
  return truncate(`${n.titulo}. ${first ?? `${n.tipo} del ${I.ayuntamiento}.`}`, 200);
}

// The browser tab and search result title: what it is first, then the town.
function pageTitle(n: Norma): string {
  if (n.numero !== undefined) return `${n.titulo} (ordenanza fiscal n.º ${n.numero}) · ${I.municipio}`;
  return /^(?:ordenanza|reglamento|estatutos)\b/i.test(n.titulo) && !n.titulo.includes(I.municipio) ? `${n.titulo} de ${I.municipio}` : `${n.titulo} · ${I.municipio}`;
}

export function renderNormaPage(origin: string, n: Norma, t: NormaTexto, history: Mencion[] = []): string {
  const canonical = `${origin}/normativa/${n.slug}`;
  const copy = n.copia ? `/archivo/${n.copia.replace(/^documentos\//, "")}` : null;
  const notes = [
    n.situacion ? esc(n.situacion) : "",
    n.estado === "En tramitación" && !n.situacion ? "Este texto está <strong>en tramitación</strong>: se publicó para información pública y puede cambiar antes de su aprobación definitiva." : "",
    n.lectura.pendientes ? `El documento es un escaneado y se está leyendo página a página: faltan ${plural(n.lectura.pendientes, "página", "páginas")}.` : "",
    n.lectura.ocr && !n.lectura.pendientes ? "El documento es un escaneado: su texto lo ha leído un modelo de visión y puede tener errores de lectura." : "",
    n.lectura.aviso ? esc(n.lectura.aviso) : ""
  ].filter(Boolean);
  const articles = t.bloques.filter((b) => b.tipo === "articulo");
  const anchors = new Set(t.bloques.map((b) => b.ancla));
  const questions = (n.preguntas ?? []).filter((q) => q.articulos.every((a) => anchors.has(a)));
  // The title as printed, when ours is a shorter one ("Número 27.- Precio público …" → as is).
  const official = t.titulo && t.titulo.toLocaleLowerCase("es") !== n.titulo.toLocaleLowerCase("es") ? t.titulo.replace(/^N[úu]m(?:ero|\.)\s*\d+\s*[.\-–—]+\s*/i, "").replace(/^\p{Ll}/u, (c) => c.toUpperCase()) : null;
  const body = `
      <nav class="crumbs" aria-label="Ruta"><a href="/normativa">Normativa</a> <span aria-hidden="true">›</span> ${esc(n.tipo)}</nav>
      <section class="intro">
        <p class="eyebrow">${esc(n.tipo)}${n.numero !== undefined ? ` n.º ${n.numero}` : ""} · ${esc(I.municipio)}${n.estado === "En tramitación" ? " · en tramitación" : ""}</p>
        <h1>${esc(n.titulo)}</h1>
        ${n.resumen ? `<p class="lede">${esc(n.resumen)}</p>` : ""}
        <p class="search-meta">${[official ? `Título oficial: «${esc(official)}»` : "", n.boletin ? `publicada en el ${esc(n.boletin)}` : "", articles.length ? plural(articles.length, "artículo", "artículos") : ""].filter(Boolean).join(" · ")}</p>
        ${n.temas?.length ? `<p class="norm-tags"><span class="muted">Temas:</span> ${n.temas.map((x) => `<span>${esc(x)}</span>`).join("")}</p>` : ""}
        <p class="actions"><a class="button" href="${esc(n.enlace)}" rel="noopener noreferrer">Documento oficial</a>${copy ? ` <a class="button secondary" href="${esc(copy)}">Copia archivada</a>` : ""}</p>
        ${questions.length ? `<p class="norm-faq-jump"><a href="#norm-faq">${questions.length} preguntas frecuentes, respondidas</a> al final del texto</p>` : ""}
      </section>
      ${notes.length ? `<section class="panel note-panel">${notes.map((x) => `<p>${x}</p>`).join("")}</section>` : ""}
      ${t.bloques.length > 2 ? toc(t.bloques) : ""}
      <article class="panel norm-text" lang="es">
        ${t.bloques.map(blockHtml).join("\n      ")}
      </article>
      ${faq(n, t.bloques)}
      ${history.length ? `<section class="panel" aria-labelledby="norm-history"><h2 id="norm-history">En el Pleno y en el BOP</h2><ul class="norm-pubs">${history
        .map((m) => `<li><a href="${esc(m.href)}">${esc(m.titulo.replace(/^(?:Expediente|Expte\.?)\s*\d+\/\d{4}\.\s*/i, ""))}</a> <span class="search-meta">${m.fuente} · ${m.fecha.split("-").reverse().join("/")}</span></li>`)
        .join("")}</ul></section>` : ""}
      ${t.anuncio.length ? `<section class="panel"><details><summary>Texto del anuncio de publicación</summary>${t.anuncio.map(paragraph).join("")}</details></section>` : ""}
      ${(n.publicaciones?.length ?? 0) > 1 ? `<section class="panel"><h2>Publicaciones</h2><p>El texto de arriba es el de la publicación más completa (<a href="${esc(n.enlace)}" rel="noopener noreferrer">documento oficial</a>).</p><ul class="norm-pubs">${n.publicaciones!
        .map((p) => `<li><a href="${esc(p.enlace)}" rel="noopener noreferrer">${esc(p.titulo)}</a> <span class="search-meta">${[esc(p.boletin ?? p.fuente), p.estado === "En tramitación" ? "en tramitación" : ""].filter(Boolean).join(" · ")}</span></li>`)
        .join("")}</ul></section>` : ""}
      ${t.citas.length ? `<section class="panel"><h2>Leyes que cita</h2><ul class="norm-laws">${t.citas.map((c) => `<li><a href="${esc(c.url)}" rel="noopener">${esc(c.norma)}</a></li>`).join("")}</ul><p class="note">Enlaces al texto consolidado en el BOE.</p></section>` : ""}
      <p class="note">Texto leído automáticamente del documento oficial (${esc(n.seccion)} del portal de transparencia). Si algo no cuadra, el documento oficial es la referencia.</p>`;
  return layout({
    title: pageTitle(n),
    description: description(n, t),
    canonical,
    origin,
    active: "normativa",
    ogType: "article",
    jsonLd: [{
      "@context": "https://schema.org",
      "@type": "Legislation",
      name: n.titulo,
      ...(official ? { alternateName: official } : {}),
      ...(n.numero !== undefined ? { legislationIdentifier: `Ordenanza fiscal n.º ${n.numero}` } : {}),
      ...(n.resumen ? { abstract: n.resumen } : {}),
      ...(n.temas?.length ? { keywords: n.temas.join(", ") } : {}),
      legislationType: n.tipo,
      legislationJurisdiction: `${I.municipio} (${I.provincia}, España)`,
      legislationPassedBy: { "@type": "GovernmentOrganization", name: I.ayuntamiento },
      inLanguage: "es",
      url: canonical,
      sameAs: n.enlace,
      ...(n.estado === "En tramitación" ? { legislationLegalForce: "https://schema.org/NotInForce" } : {}),
      hasPart: articles.slice(0, 300).map((a) => ({ "@type": "Legislation", name: `${a.etiqueta}${a.titulo ? `. ${a.titulo}` : ""}`, url: `${canonical}#${a.ancla}` }))
    },
    ...(questions.length
      ? [{
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: questions.map((q) => ({ "@type": "Question", name: q.pregunta, acceptedAnswer: { "@type": "Answer", text: q.respuesta, url: `${canonical}#${faqAnchor(q)}` } }))
        }]
      : [])],
    body
  });
}
