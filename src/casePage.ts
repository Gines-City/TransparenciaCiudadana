// /expedientes/<n>-<year>: every document on the site that cites one case file (Junta de
// Gobierno and Pleno items, board and BOP notices, minor contracts), oldest first, from the
// search index (src/search.ts). The council does not publish its case files; this is what
// its public documents say about one.
//
// linkCaseFiles turns the case-file numbers shown on other pages ("exp. 7162/2021") into links
// to this page, only for case files cited by two or more documents.

import I from "@instancia/instancia";
import { esc, layout } from "./pages";
import { caseFileKey, caseFileSlug, refKey, type Kind, type SearchDoc } from "./search";

const KIND: Record<Kind, string> = { anuncio: "Anuncio", pleno: "Pleno", junta: "Junta de Gobierno", contrato: "Contrato menor", norma: "Normativa", empresa: "Empresa" };
const dayFmt = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const day = (iso: string | null) => (iso ? dayFmt.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`)) : "sin fecha");

export function renderCaseFilePage(origin: string, slug: string, index: Map<string, SearchDoc[]>): string | null {
  const key = caseFileKey(slug);
  if (!key) return null;
  const docs = [...(index.get(key) ?? [])].sort((a, b) => (a.date ?? "9").localeCompare(b.date ?? "9"));
  if (!docs.length) return null;
  const [n, year] = slug.split("-");
  const label = `${n}/${year}`;
  const dated = docs.filter((d) => d.date);
  const span = dated.length > 1 && dated[0].date!.slice(0, 10) !== dated[dated.length - 1].date!.slice(0, 10) ? `, del ${day(dated[0].date)} al ${day(dated[dated.length - 1].date)}` : "";
  const items = docs
    .map((d) => `<li><span class="muted">${esc(day(d.date))}</span> · <span class="chip">${KIND[d.kind]}</span> <a href="${esc(d.url)}">${esc(d.title.length > 200 ? `${d.title.slice(0, 199)}…` : d.title)}</a>${d.meta ? ` <span class="muted">· ${esc(d.meta)}</span>` : ""}</li>`)
    .join("");
  const body = `
      <section class="intro">
        <p class="eyebrow">${esc(I.ayuntamiento)} · expedientes</p>
        <h1>Expediente ${esc(label)}</h1>
        <p class="lede">${docs.length === 1 ? "Un documento de este sitio cita" : `${docs.length} documentos de este sitio citan`} este expediente${span}.</p>
      </section>
      <section class="panel">
        <ul class="plain-list">${items}</ul>
        <p class="note">El Ayuntamiento no publica sus expedientes: aquí están los documentos públicos que citan este número (Junta de Gobierno, Pleno, tablón, BOP y contratos menores). Un mismo asunto puede llevar otro número en otra fase. <a href="/buscar?q=${encodeURIComponent(label)}">Buscar ${esc(label)}</a></p>
      </section>`;
  return layout({
    title: `Expediente ${label}`,
    description: `Los documentos del ${I.ayuntamiento} que citan el expediente ${label}.`,
    canonical: `${origin}/expedientes/${slug}`,
    origin,
    active: "procedimientos",
    body
  });
}

// Case files cited by two or more documents: the ones worth a link.
export function linkableCaseFiles(index: Map<string, SearchDoc[]>): Set<string> {
  return new Set([...index].filter(([, docs]) => docs.length > 1).map(([key]) => key));
}

const FILE = String.raw`\d{1,6}\/(?:19|20)\d{2}`;
// "exp. 1/2020", "Expte. 1/2020, 3/2021 y 4/2021", "expediente n.º 1/2020".
const LIST = new RegExp(String.raw`(\b(?:exp(?:te)?\.?|expedientes?)\s*(?:n\.?\s*[ºo°]\.?\s*)?)(${FILE}(?:(?:\s*,\s*|\s+y\s+)${FILE})*)`, "gi");
// Left alone: tags, existing links, and what is not page text.
const SKIP = /(<a\b[\s\S]*?<\/a>|<(script|style|title|textarea)\b[\s\S]*?<\/\2>|<[^>]+>)/gi;

export function linkCaseFiles(html: string, linkable: Set<string>): string {
  if (!linkable.size) return html;
  return html
    .split(SKIP)
    .map((part, i) => {
      // split() with groups returns: text, whole match, group 2, text, …
      if (i % 3 !== 0) return i % 3 === 1 ? part : "";
      return part.replace(LIST, (_, lead: string, list: string) =>
        lead + list.replace(new RegExp(FILE, "g"), (num) => {
          const key = refKey(num);
          return linkable.has(key) ? `<a href="/expedientes/${caseFileSlug(key)}">${num}</a>` : num;
        })
      );
    })
    .join("");
}
