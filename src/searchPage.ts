// The search page, /buscar?q=…&tipo=… (src/search.ts does the matching). Not indexed by
// search engines: results pages are endless and would only add noise.

import I from "@instancia/instancia";
import { esc, layout, truncate } from "./pages";
import { highlightRanges, type Hit, type Kind, type Results } from "./search";

const KINDS: { kind: Kind; label: string; one: string }[] = [
  { kind: "norma", label: "Normativa", one: "norma" },
  { kind: "empresa", label: "Empresas", one: "empresa" },
  { kind: "anuncio", label: "Anuncios", one: "anuncio" },
  { kind: "pleno", label: "Pleno", one: "asunto del Pleno" },
  { kind: "junta", label: "Junta de Gobierno", one: "acuerdo de la Junta de Gobierno" },
  { kind: "contrato", label: "Contratos", one: "contrato" }
];
const PER_SECTION = 8;

// An email alert for the query, when it can be one (src/emailAlertas.ts: 3 to 60 letters).
function followLink(q: string): string {
  const term = q.replace(/\s+/g, " ").trim();
  if (term.length < 3 || term.length > 60 || /^\d+\/\d{4}$/.test(term)) return "";
  return `<p class="search-follow"><a href="/avisos?termino=${encodeURIComponent(term)}">Avisarme por correo cuando se publique algo nuevo sobre «${esc(term)}»</a></p>`;
}

// The text with the query words wrapped in <mark>, escaped.
export function marked(text: string, query: string): string {
  const chars = [...text];
  const ranges = highlightRanges(text, query);
  let out = "";
  let at = 0;
  for (const [start, end] of ranges) {
    out += esc(chars.slice(at, start).join("")) + `<mark>${esc(chars.slice(start, end).join(""))}</mark>`;
    at = end;
  }
  return out + esc(chars.slice(at).join(""));
}

// A window of the text around the first match, so long summaries show the relevant part.
function excerpt(text: string, query: string, max = 220): string {
  const chars = [...text];
  if (chars.length <= max) return marked(text, query);
  const first = highlightRanges(text, query)[0]?.[0] ?? 0;
  const start = Math.max(0, Math.min(first - 60, chars.length - max));
  const piece = chars.slice(start, start + max).join("");
  return `${start > 0 ? "…" : ""}${marked(piece, query)}…`;
}

const day = (iso: string | null) => (iso && iso.length === 10 ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");

function hitHtml(h: Hit, query: string): string {
  const meta = [h.meta, h.kind === "anuncio" ? day(h.date) : ""].filter(Boolean).join(" · ");
  const external = /^https?:\/\//.test(h.url) && !h.url.startsWith(I.sitio);
  return `<li class="search-hit">
          <a href="${esc(h.url)}"${external ? ' rel="noopener noreferrer"' : ""}>${marked(truncate(h.title, 200), query)}</a>
          ${meta ? `<p class="search-meta">${esc(meta)}</p>` : ""}
          ${h.text ? `<p>${excerpt(h.text, query)}</p>` : ""}
        </li>`;
}

const EXAMPLES = ["piscina", "ayudas", "Calle Real", "cabalgata", "empleo", "938/2026"];

export function renderSearchPage(origin: string, results: Results | null, kind: Kind | null): string {
  const q = results?.query ?? "";
  const link = (k: Kind | null) => `/buscar?q=${encodeURIComponent(q)}${k ? `&tipo=${k}` : ""}`;
  const form = `
      <form class="filters search-form" action="/buscar" method="get" role="search" aria-label="Buscar en el sitio">
        <label class="field field-grow">
          <span>¿Qué buscas?</span>
          <input type="search" name="q" value="${esc(q)}" placeholder="Tema, calle, empresa o número de expediente" autocomplete="off"${q ? "" : " autofocus"} />
        </label>
        ${kind ? `<input type="hidden" name="tipo" value="${kind}" />` : ""}
        <button class="button" type="submit">Buscar</button>
      </form>`;

  let body: string;
  if (!results) {
    body = `
      <section class="panel">
        <h2>Prueba con</h2>
        <p class="search-examples">${EXAMPLES.map((e) => `<a class="button secondary small" href="/buscar?q=${encodeURIComponent(e)}">${esc(e)}</a>`).join(" ")}</p>
      </section>`;
  } else if (!results.total) {
    body = `
      <section class="panel" aria-live="polite">
        <h2>No hay resultados para «${esc(q)}»</h2>
        ${followLink(q)}
        <p>Prueba con menos palabras o con otra forma de decirlo («ayudas» en vez de «subvención para el alquiler»). También puedes mirar los <a href="/plazos">plazos abiertos</a>, las <a href="/publicaciones">publicaciones</a> o las <a href="/empresas">empresas</a>.</p>
      </section>`;
  } else {
    const tabs = [`<a href="${esc(link(null))}"${kind ? "" : ' aria-current="page"'}>Todo <span>${results.total}</span></a>`]
      .concat(KINDS.filter((k) => results.counts[k.kind]).map((k) => `<a href="${esc(link(k.kind))}"${kind === k.kind ? ' aria-current="page"' : ""}>${k.label} <span>${results.counts[k.kind]}</span></a>`))
      .join("");
    const sections = (kind ? KINDS.filter((k) => k.kind === kind) : KINDS)
      .map((k) => {
        const hits = results.hits.filter((h) => h.kind === k.kind);
        if (!hits.length) return "";
        const shown = kind ? hits : hits.slice(0, PER_SECTION);
        const more = !kind && results.counts[k.kind] > shown.length ? `<p><a href="${esc(link(k.kind))}">Ver ${results.counts[k.kind]} resultados en ${k.label.toLowerCase()} →</a></p>` : "";
        const capped = kind && results.counts[k.kind] > hits.length ? `<p class="note">Se muestran los ${hits.length} más relevantes. Añade palabras para afinar.</p>` : "";
        return `
      <section class="panel search-section" aria-labelledby="s-${k.kind}">
        <h2 id="s-${k.kind}">${k.label}</h2>
        <ol class="search-hits">${shown.map((h) => hitHtml(h, q)).join("")}</ol>
        ${more}${capped}
      </section>`;
      })
      .join("");
    body = `
      <nav class="search-tabs" aria-label="Tipo de resultado">${tabs}</nav>
      ${followLink(q)}
      <p class="sr-only" aria-live="polite">${results.total} resultados para «${esc(q)}»</p>
      ${sections}`;
  }

  return layout({
    title: q ? `Buscar: ${q}` : "Buscar",
    description: `Busca en lo que publica el ${I.ayuntamiento}: anuncios, Pleno, contratos y empresas.`,
    canonical: `${origin}/buscar`,
    origin,
    active: "buscar",
    noindex: true,
    body: `
      <section class="intro">
        <p class="eyebrow">Buscar</p>
        <h1>Busca en lo publicado</h1>
        <p class="lede">Normativa municipal artículo por artículo, anuncios del tablón y del ${esc(I.boletin.nombre)}, asuntos y preguntas del Pleno, contratos y empresas.</p>
      </section>
      ${form}
      ${body}
      <p class="note">Se busca en los títulos, los resúmenes, los datos clave y los órdenes del día, no en el texto completo de los documentos: muchos nombran a particulares, y este sitio no sirve para buscar personas. Un número de expediente (1234/2026) o de decreto (2026-1234) lleva a sus documentos.</p>`
  });
}
