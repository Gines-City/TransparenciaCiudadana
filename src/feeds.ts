// Feeds by topic, for people (RSS readers) and for programs (JSON Feed with structured
// fields). Every feed has the same items model: a board notice, a BOP notice or a minor
// contract, with its key facts, case numbers, dates and links to the official document
// and to the archived copy.
//
//   /feeds                  index of topics (HTML)
//   /feeds/<topic>.xml      RSS 2.0
//   /feeds/<topic>.json     JSON Feed 1.1 (https://jsonfeed.org/version/1.1)
//   /feed.xml, /atom.xml    everything (kept for existing subscribers)

import I from "@instancia/instancia";
import type { BoardEntry, BopNotice } from "./worker";
import type { MinorContract } from "./fiestas";
import { descriptiveTitle, esc, layout } from "./pages";
import { REPO_URL } from "./version";
import { extractDeadlines, madridToday } from "./deadlines";

export type FeedItem = {
  id: string;
  url: string;
  title: string;
  summary: string;
  date: string; // ISO date-time of publication
  source: "tablon" | "bop" | "contrato";
  categoria?: string;
  procedimiento?: string;
  original: string;
  copia?: string;
  datos?: { etiqueta: string; valor: string }[];
  puntos?: { numero: number; apartado?: string; texto: string; expediente?: string }[];
  expedientes?: string[];
  resoluciones?: string[];
  plazos?: { etiqueta: string; texto: string; inicio: string | null; fin: string | null; relativo: string | null }[];
  contrato?: { adjudicatario: string | null; importe: number | null; unidad: string | null; expediente: string | null };
};

export type Topic = {
  slug: string;
  name: string;
  description: string;
  match: (item: FeedItem) => boolean;
};

const text = (item: FeedItem) => `${item.categoria ?? ""} ${item.procedimiento ?? ""} ${item.title}`;
// Themed topics cover notices (board and BOP); contracts have their own topic.
const about = (pattern: RegExp) => (item: FeedItem) => item.source !== "contrato" && pattern.test(text(item));

export const TOPICS: Topic[] = [
  { slug: "todo", name: "Todo", description: `Todo lo que se publica: tablón de anuncios, ${I.boletin.nombre}${I.contratosMenores ? " y contratos menores" : ""}.`, match: () => true },
  { slug: "tablon", name: "Tablón de anuncios", description: "Cada anuncio del tablón de la sede electrónica.", match: (i) => i.source === "tablon" },
  { slug: "bop", name: I.boletin.nombre, description: `Anuncios del ${I.ayuntamiento} en el ${I.boletin.nombreLargo}.`, match: (i) => i.source === "bop" },
  { slug: "plazos", name: "Plazos para participar", description: "Anuncios con un plazo para presentar solicitudes, inscribirse o alegar.", match: (i) => (i.plazos?.length ?? 0) > 0 },
  {
    slug: "pleno",
    name: "Pleno y gobierno municipal",
    description: "Convocatorias y órdenes del día del Pleno, la Junta de Gobierno y las comisiones; acuerdos publicados.",
    match: about(/Órganos de gobierno|pleno|junta de gobierno|comisi[oó]n informativa|grupos pol[ií]ticos/i)
  },
  {
    slug: "empleo",
    name: "Empleo público",
    description: "Ofertas de empleo, bases, listas de admitidos, exámenes y nombramientos.",
    match: about(/empleo p[uú]blico|selecci[oó]n|provisi[oó]n|plaza|oposici|bolsa de|nombramiento|personal/i)
  },
  {
    slug: "subvenciones",
    name: "Ayudas y subvenciones",
    description: "Convocatorias de ayudas, concesiones y subvenciones que pide el Ayuntamiento.",
    match: about(/subvenci|ayudas?\b/i)
  },
  {
    slug: "urbanismo",
    name: "Urbanismo y licencias",
    description: "Planeamiento, convenios urbanísticos, licencias y ocupación del espacio público.",
    match: about(/urban|planeamiento|licencia|estudio de detalle|ocupaci[oó]n|obras?\b|venta ambulante/i)
  },
  {
    slug: "normas",
    name: "Ordenanzas, tasas y presupuesto",
    description: "Ordenanzas y reglamentos, tasas e impuestos, presupuesto y cuentas.",
    match: about(/ordenanza|reglamento|tasa|impuesto|tribut|fiscal|presupuest|liquidaci[oó]n|cuenta general|tesorer|econ[oó]mico/i)
  },
  {
    slug: "actividades",
    name: "Actividades y fiestas",
    description: "Cursos, concursos, actividades culturales y deportivas y fiestas.",
    match: about(/actividades o cursos|fiesta|cultura|deport|concurso|carnaval|feria|navidad|cabalgata/i)
  },
  // Only for instances whose e-office publishes minor contracts.
  ...(I.contratosMenores
    ? [{ slug: "contratos", name: "Contratos menores", description: "Contratos menores adjudicados, según los anuncios de la sede electrónica (se revisa cada lunes).", match: (i: FeedItem) => i.source === "contrato" }]
    : [])
];

export function topicBySlug(slug: string): Topic | undefined {
  return TOPICS.find((t) => t.slug === slug);
}

export function isoFromDmy(value: string): string | null {
  const m = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}T00:00:00Z` : null;
}

function copyUrl(origin: string, clave: string | undefined): string | undefined {
  if (!clave) return undefined;
  return `${origin}/archivo/${clave.replace(/^documentos\//, "")}`;
}

export function itemsFrom(origin: string, entries: BoardEntry[], bop: BopNotice[], contracts: MinorContract[]): FeedItem[] {
  const today = madridToday();
  const deadlines = new Map<string, FeedItem["plazos"]>();
  for (const d of extractDeadlines(entries)) {
    if (d.end && d.end < today) continue; // only deadlines still open
    const list = deadlines.get(d.entry.id) ?? [];
    list.push({ etiqueta: d.label, texto: d.text, inicio: d.start, fin: d.end, relativo: d.relative });
    deadlines.set(d.entry.id, list);
  }
  const board = entries.filter((e) => e.bloqueo?.alcance !== "todo").map<FeedItem>((e) => ({
    id: `${origin}/p/${encodeURIComponent(e.id)}`,
    url: `${origin}/p/${encodeURIComponent(e.id)}`,
    title: descriptiveTitle(e),
    summary: e.resumen ?? "",
    date: isoFromDmy(e.fechaPublicacion) ?? e.creadoEn,
    source: "tablon",
    categoria: e.categoria,
    procedimiento: e.procedimiento,
    original: e.link,
    copia: e.archivo?.estado === "guardado" && !e.bloqueo ? copyUrl(origin, e.archivo.clave) : undefined,
    datos: e.detalles?.datos,
    puntos: e.detalles?.puntos,
    expedientes: e.expedientes,
    resoluciones: e.resoluciones,
    plazos: deadlines.get(e.id)
  }));
  const bulletin = bop.map<FeedItem>((n) => ({
    id: `${origin}/bop/${n.cve}`,
    url: `${origin}/bop/${n.cve}`,
    title: n.titulo,
    summary: `Anuncio del ${I.ayuntamiento} en el ${I.boletin.nombre} (${n.boletin}).`,
    date: isoFromDmy(n.fecha) ?? n.creadoEn,
    source: "bop",
    original: n.url,
    copia: n.archivo?.estado === "guardado" && !n.bloqueo ? `${origin}/archivo/${n.archivo.clave}` : undefined,
    expedientes: n.expedientes,
    resoluciones: n.resoluciones
  }));
  const minor = contracts
    .filter((c) => c.fecha)
    .map<FeedItem>((c) => ({
      id: `${origin}/contratos/${c.id}`,
      url: c.url,
      title: c.titulo,
      summary: [c.adjudicatario && (c.personaFisica ? `Adjudicatario: una persona física (${c.adjudicatario.split(" ").pop()})` : `Adjudicatario: ${c.adjudicatario}`), c.importe !== null ? `Importe: ${c.importe.toLocaleString("es-ES")} €` : "Importe: no publicado", c.unidad && `Unidad: ${c.unidad}`]
        .filter(Boolean)
        .join(". "),
      date: `${c.fecha}T00:00:00Z`,
      source: "contrato",
      original: c.url,
      expedientes: c.expediente ? [c.expediente] : undefined,
      contrato: { adjudicatario: c.adjudicatario, importe: c.importe, unidad: c.unidad, expediente: c.expediente }
    }));
  return [...board, ...bulletin, ...minor].sort((a, b) => b.date.localeCompare(a.date));
}

export const FEED_LIMIT = 100;

export function topicItems(topic: Topic, items: FeedItem[]): FeedItem[] {
  return items.filter(topic.match).slice(0, FEED_LIMIT);
}

// Tags for an item: its source, category and procedure, and every topic it belongs to.
function tagsOf(item: FeedItem): string[] {
  const topics = TOPICS.filter((t) => t.slug !== "todo" && t.match(item)).map((t) => t.slug);
  return [...new Set([item.source, ...topics, item.categoria, item.procedimiento].filter((t): t is string => Boolean(t)))];
}

function xml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);
}

// Readable HTML body for feed readers: summary, key facts, agenda and links.
function bodyHtml(item: FeedItem): string {
  const parts = [item.summary ? `<p>${esc(item.summary)}</p>` : ""];
  if (item.datos?.length) parts.push(`<ul>${item.datos.map((d) => `<li><strong>${esc(d.etiqueta)}:</strong> ${esc(d.valor)}</li>`).join("")}</ul>`);
  if (item.puntos?.length) parts.push(`<ol>${item.puntos.map((p) => `<li>${esc(p.texto)}</li>`).join("")}</ol>`);
  const links = [`<a href="${esc(item.original)}">Documento oficial</a>`];
  if (item.copia) links.push(`<a href="${esc(item.copia)}">Copia archivada</a>`);
  parts.push(`<p>${links.join(" · ")}</p>`);
  return parts.filter(Boolean).join("");
}

function rfc2822(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toUTCString();
}

export function renderRss(origin: string, topic: Topic, items: FeedItem[]): string {
  const self = topic.slug === "todo" ? `${origin}/feed.xml` : `${origin}/feeds/${topic.slug}.xml`;
  const body = items
    .map(
      (i) => `    <item>
      <title>${xml(i.title)}</title>
      <link>${xml(i.url)}</link>
      <guid isPermaLink="${i.id === i.url}">${xml(i.id)}</guid>
      <pubDate>${rfc2822(i.date)}</pubDate>
${tagsOf(i).map((t) => `      <category>${xml(t)}</category>`).join("\n")}
      <description>${xml(bodyHtml(i))}</description>
    </item>`
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${xml(`${topic.name} · Transparencia Ciudadana ${I.municipio}`)}</title>
    <link>${origin}/feeds</link>
    <atom:link href="${xml(self)}" rel="self" type="application/rss+xml" />
    <description>${xml(topic.description)}</description>
    <language>es-ES</language>
    ${items[0] ? `<lastBuildDate>${rfc2822(items[0].date)}</lastBuildDate>` : ""}
${body}
  </channel>
</rss>`;
}

export function renderAtom(origin: string, topic: Topic, items: FeedItem[]): string {
  const updated = items[0]?.date ?? new Date().toISOString();
  const body = items
    .map(
      (i) => `  <entry>
    <title>${xml(i.title)}</title>
    <link href="${xml(i.url)}" />
    <id>${xml(i.id)}</id>
    <published>${i.date}</published>
    <updated>${i.date}</updated>
${tagsOf(i).map((t) => `    <category term="${xml(t)}" />`).join("\n")}
    <content type="html">${xml(bodyHtml(i))}</content>
  </entry>`
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="es">
  <title>${xml(`${topic.name} · Transparencia Ciudadana ${I.municipio}`)}</title>
  <subtitle>${xml(topic.description)}</subtitle>
  <link href="${origin}/feeds" />
  <link rel="self" href="${origin}/atom.xml" />
  <id>${origin}/</id>
  <updated>${updated}</updated>
${body}
</feed>`;
}

// One item in JSON Feed shape, also the body of webhook deliveries (src/notify.ts).
export function jsonFeedItem(i: FeedItem) {
  return {
    id: i.id,
    url: i.url,
    external_url: i.original,
    title: i.title,
    summary: i.summary || undefined,
    content_html: bodyHtml(i),
    date_published: i.date,
    tags: tagsOf(i),
    attachments: i.copia ? [{ url: i.copia, mime_type: "application/pdf", title: "Copia archivada" }] : undefined,
    _transparencia: {
      fuente: i.source,
      categoria: i.categoria,
      procedimiento: i.procedimiento,
      documentoOficial: i.original,
      copia: i.copia,
      datos: i.datos,
      puntos: i.puntos,
      expedientes: i.expedientes,
      resoluciones: i.resoluciones,
      plazosAbiertos: i.plazos,
      contrato: i.contrato
    }
  };
}

// JSON Feed 1.1. Structured fields go under "_transparencia" (the spec's extension
// mechanism), so bots don't have to parse the text.
export function renderJsonFeed(origin: string, topic: Topic, items: FeedItem[]): string {
  return JSON.stringify(
    {
      version: "https://jsonfeed.org/version/1.1",
      title: `${topic.name} · Transparencia Ciudadana ${I.municipio}`,
      description: topic.description,
      home_page_url: `${origin}/feeds`,
      feed_url: `${origin}/feeds/${topic.slug}.json`,
      language: "es-ES",
      icon: `${origin}/og/home.png`,
      favicon: `${origin}/favicon-32.png`,
      items: items.map(jsonFeedItem)
    },
    null,
    1
  );
}

export function renderFeedsPage(origin: string, items: FeedItem[]): string {
  const telegram = I.telegram ? `https://t.me/${I.telegram}` : null;
  const rows = TOPICS.map((t) => {
    const n = items.filter(t.match).length;
    const rss = t.slug === "todo" ? "/feed.xml" : `/feeds/${t.slug}.xml`;
    return `<li class="feed-topic">
        <div><h3>${esc(t.name)}</h3><p>${esc(t.description)}</p><p class="note">${n.toLocaleString("es-ES")} publicaciones ahora${n > FEED_LIMIT ? ` (el canal muestra las ${FEED_LIMIT} más recientes)` : ""}</p></div>
        <div class="feed-links"><a class="button" href="${rss}">RSS</a> <a class="button secondary" href="/feeds/${t.slug}.json">JSON</a></div>
      </li>`;
  }).join("");
  const body = `
      <section class="intro">
        <p class="eyebrow">Suscríbete</p>
        <h1>Canales por tema</h1>
        <p class="lede">Recibe solo lo que te interesa en tu lector de noticias (Feedly, Inoreader, NetNewsWire, Thunderbird…). Copia la dirección del canal RSS y pégala en tu lector.</p>
      </section>${telegram ? `
      <section class="panel" aria-labelledby="f-telegram">
        <h2 id="f-telegram">En Telegram</h2>
        <p>Cada mañana, un resumen de lo publicado el día anterior y un aviso de los plazos que terminan en los próximos días: <a class="button" href="${esc(telegram)}" rel="noopener">Únete al canal ${esc(telegram.replace("https://t.me/", "@"))}</a></p>
        <p class="note">Es un canal: solo publica el sitio, nadie ve quién está suscrito.</p>
        <p><strong>Avisos a tu medida.</strong> Escribe al bot del canal (lo tienes en el mensaje fijado) <code>/seguir Calle Real</code>, el nombre de una empresa o un tema, y te enviará un mensaje privado en cuanto se publique algo nuevo que lo mencione en el tablón, el boletín o los contratos. <code>/siguiendo</code> te dice lo que sigues y <code>/dejar</code> lo quita. Solo se guardan el número de tu chat y las palabras.</p>
      </section>` : ""}
      <section class="panel" aria-labelledby="f-topics">
        <h2 id="f-topics">Temas</h2>
        <ul class="feed-list">${rows}</ul>
        <p class="note">Una publicación puede aparecer en varios temas. Los temas se asignan automáticamente por la categoría, el procedimiento y el título.</p>
      </section>
      <section class="panel" aria-labelledby="f-dev">
        <h2 id="f-dev">Para programadores</h2>
        <p>Cada tema también está en <a href="https://jsonfeed.org/version/1.1">JSON Feed 1.1</a> (<code>/feeds/&lt;tema&gt;.json</code>). Además del texto, cada elemento lleva en <code>_transparencia</code> los datos clave, el orden del día, los números de expediente y de resolución, los plazos abiertos con fechas ISO, el enlace al documento oficial y a la copia archivada, y en los contratos, adjudicatario e importe. Temas: ${TOPICS.map((t) => `<code>${t.slug}</code>`).join(", ")}.</p>
        <p class="note">Los datos completos también están en <a href="/api/entries">/api/entries</a>, <a href="/api/bop">/api/bop</a> y <a href="/api/contratos">/api/contratos</a>. Los canales se actualizan cada hora; por favor, no los consultes más de una vez cada 15 minutos.</p>
        <p class="note">¿Necesitas enterarte al momento? Hay <strong>webhooks</strong>: tras cada revisión, las publicaciones nuevas de los temas que elijas se envían por POST a tu dirección, con el mismo formato que los elementos del canal JSON y firmadas con HMAC-SHA256 (cabecera <code>X-Transparencia-Firma</code>). Pídelo <a href="${REPO_URL}/issues" rel="noopener">abriendo una incidencia</a>.</p>
      </section>`;
  return layout({
    title: "Canales por tema",
    description: `Canales RSS y JSON por tema de lo que publica el ${I.ayuntamiento}: plazos, Pleno, empleo, subvenciones, urbanismo, contratos…`,
    canonical: `${origin}/feeds`,
    origin,
    active: "feeds",
    body
  });
}
