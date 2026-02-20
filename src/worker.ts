import * as cheerio from "cheerio";
import DOMMatrix from "dommatrix";

type BoardEntry = {
  id: string;
  fechaPublicacion: string;
  categoria: string;
  procedimiento: string;
  link: string;
  resumen: string;
  pdfUrl?: string;
  creadoEn: string;
};

type Env = {
  TRANSPARENCIA_KV: KVNamespace;
  AI: Ai;
  ADMIN_TOKEN?: string;
  ASSETS: Fetcher;
};

const BOARD_URL = "https://ayuntamientodegines.sedelectronica.es/board/";
const MAX_ENTRIES = 200;
const MAX_NEW_PER_RUN = 10;
const PDF_TEXT_LIMIT = 20000;
const PDF_PAGE_LIMIT = 6;
const SITE_TITLE = "Transparencia Ciudadana - Gines";
const SITE_DESCRIPTION =
  "Resúmenes claros y breves de documentos municipales para que la información pública sea comprensible y útil.";

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/p/")) {
      const id = decodeURIComponent(url.pathname.slice(3));
      const entries = await loadEntries(env);
      const entry = entries.find((item) => item.id === id) ?? null;
      const html = renderSharePage(entry, url);
      const response = new Response(html, {
        status: entry ? 200 : 404,
        headers: {
          "content-type": "text/html; charset=utf-8"
        }
      });
      return withSecurityHeaders(
        response,
        "public, max-age=300, s-maxage=900, stale-while-revalidate=600"
      );
    }

    if (url.pathname === "/api/entries") {
      const response = jsonResponse(await loadEntries(env));
      return withSecurityHeaders(
        response,
        "public, max-age=300, s-maxage=900, stale-while-revalidate=600"
      );
    }

  if (url.pathname === "/api/status") {
    const response = jsonResponse(await loadStatus(env));
    return withSecurityHeaders(response, "no-store");
  }

  if (url.pathname === "/feed.xml") {
    const entries = await loadEntries(env);
    const response = new Response(renderRssFeed(entries, url), {
      headers: {
        "content-type": "application/rss+xml; charset=utf-8"
      }
    });
    return withSecurityHeaders(response, "public, max-age=300, s-maxage=900, stale-while-revalidate=600");
  }

  if (url.pathname === "/atom.xml") {
    const entries = await loadEntries(env);
    const response = new Response(renderAtomFeed(entries, url), {
      headers: {
        "content-type": "application/atom+xml; charset=utf-8"
      }
    });
    return withSecurityHeaders(response, "public, max-age=300, s-maxage=900, stale-while-revalidate=600");
  }

  if (isAssetRequest(url.pathname)) {
    const response = await env.ASSETS.fetch(request);
    return withSecurityHeaders(response);
  }

    return withSecurityHeaders(new Response("Not found", { status: 404 }));
  },

  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runMonitor(env));
  }
};

async function runMonitor(env: Env): Promise<void> {
  const startedAt = new Date().toISOString();
  try {
    const existing = await loadEntries(env);
    const knownIds = new Set(existing.map((entry) => entry.id));

    const boardEntries = await fetchBoardEntries();
    const newItems = boardEntries.filter((entry) => !knownIds.has(entry.id)).slice(0, MAX_NEW_PER_RUN);

    if (newItems.length === 0) {
      await saveStatus(env, { lastRun: startedAt, newEntries: 0, lastError: null });
      return;
    }

    const createdAt = startedAt;
    const enriched: BoardEntry[] = [];

    for (const item of newItems) {
      const details = await fetchDocumentDetails(item.link);
      const pdfUrl = details.pdfUrl;

      let pdfText = "";
      if (pdfUrl) {
        pdfText = await tryExtractPdfText(pdfUrl, item.link, details.cookie);
      }

      const summarySource = pdfText || `${details.title}\n${item.descripcion}`.trim();
      const resumen = await summarizeText(env, summarySource);

      enriched.push({
        id: item.id,
        fechaPublicacion: item.fechaPublicacion,
        categoria: item.categoria,
        procedimiento: item.procedimiento,
        link: item.link,
        resumen,
        pdfUrl: pdfUrl || undefined,
        creadoEn: createdAt
      });
    }

    const merged = [...enriched, ...existing].slice(0, MAX_ENTRIES);
    await saveEntries(env, merged);
    await saveStatus(env, { lastRun: startedAt, newEntries: enriched.length, lastError: null });
  } catch (error) {
    await saveStatus(env, {
      lastRun: startedAt,
      newEntries: 0,
      lastError: error instanceof Error ? error.message : "Unknown error"
    });
    console.error("runMonitor failed", error);
  }
}

async function loadEntries(env: Env): Promise<BoardEntry[]> {
  const raw = await env.TRANSPARENCIA_KV.get("entries");
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as BoardEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function saveEntries(env: Env, entries: BoardEntry[]): Promise<void> {
  await env.TRANSPARENCIA_KV.put("entries", JSON.stringify(entries));
}

type StatusInfo = {
  lastRun: string | null;
  newEntries: number;
  lastError: string | null;
};

async function loadStatus(env: Env): Promise<StatusInfo> {
  const raw = await env.TRANSPARENCIA_KV.get("status");
  if (!raw) return { lastRun: null, newEntries: 0, lastError: null };
  try {
    const parsed = JSON.parse(raw) as StatusInfo;
    return {
      lastRun: parsed.lastRun ?? null,
      newEntries: Number.isFinite(parsed.newEntries) ? parsed.newEntries : 0,
      lastError: parsed.lastError ?? null
    };
  } catch {
    return { lastRun: null, newEntries: 0, lastError: null };
  }
}

async function saveStatus(env: Env, status: StatusInfo): Promise<void> {
  await env.TRANSPARENCIA_KV.put("status", JSON.stringify(status));
}

async function fetchBoardEntries(): Promise<
  {
    id: string;
    fechaPublicacion: string;
    categoria: string;
    procedimiento: string;
    link: string;
    descripcion: string;
  }[]
> {
  const response = await fetch(BOARD_URL, {
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; TransparenciaCiudadana/1.0; +https://example.com)"
    }
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch board page: ${response.status}`);
  }

  const html = await response.text();
  const $ = cheerio.load(html);
  const rows = $("table tbody tr");

  const entries: {
    id: string;
    fechaPublicacion: string;
    categoria: string;
    procedimiento: string;
    link: string;
    descripcion: string;
  }[] = [];

  rows.each((_, row) => {
    const link = $(row).find("td.class_name a[href]").first().attr("href")?.trim() ?? "";
    if (!link) return;

    const absoluteLink = new URL(link, BOARD_URL).toString();
    const idMatch = absoluteLink.match(/preview-document\/(.+?)(\/|$)/);
    const id = idMatch ? idMatch[1] : absoluteLink;

    const procedimiento = cleanText($(row).find("td.class_folderName span").text());
    const categoria = cleanText($(row).find("td.class_boardCategory span").text());
    const fechaPublicacion = cleanText($(row).find("td.class_dateFrom span").last().text());
    const descripcion = cleanText($(row).find("td.class_description span").text());

    entries.push({
      id,
      fechaPublicacion,
      categoria,
      procedimiento,
      link: absoluteLink,
      descripcion
    });
  });

  return entries;
}

async function fetchDocumentDetails(
  link: string
): Promise<{ title: string; pdfUrl: string | null; cookie: string | null }> {
  const response = await fetch(link, {
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; TransparenciaCiudadana/1.0; +https://example.com)"
    }
  });

  if (!response.ok) {
    return { title: "", pdfUrl: null, cookie: null };
  }

  const cookie = extractSessionCookie(response.headers.get("set-cookie"));
  const html = await response.text();
  const $ = cheerio.load(html);
  const title = cleanText($("h1").first().text());

  const downloadHref = $("a")
    .filter((_, el) => cleanText($(el).text()).toLowerCase().includes("descargar una copia"))
    .first()
    .attr("href");

  const iframeSrc = $("iframe[src*='/preview/pdf/']").attr("src");
  const pdfCandidate = downloadHref || iframeSrc;
  const pdfUrl = pdfCandidate ? new URL(pdfCandidate, link).toString() : null;

  return { title, pdfUrl, cookie };
}

async function tryExtractPdfText(
  pdfUrl: string,
  referer: string,
  cookie: string | null
): Promise<string> {
  try {
    const headers: Record<string, string> = {
      "User-Agent": "Mozilla/5.0 (compatible; TransparenciaCiudadana/1.0; +https://example.com)",
      Referer: referer
    };
    if (cookie) {
      headers.Cookie = cookie;
    }

    const response = await fetch(pdfUrl, {
      headers
    });

    if (!response.ok) {
      return "";
    }

    const buffer = await response.arrayBuffer();
    return await extractPdfText(buffer);
  } catch {
    return "";
  }
}

async function extractPdfText(buffer: ArrayBuffer): Promise<string> {
  if (!("DOMMatrix" in globalThis)) {
    (globalThis as typeof globalThis & { DOMMatrix: typeof DOMMatrix }).DOMMatrix = DOMMatrix;
  }

  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf = await getDocument({ data: buffer, disableWorker: true } as unknown as Parameters<typeof getDocument>[0])
    .promise;
  const pageCount = Math.min(pdf.numPages, PDF_PAGE_LIMIT);
  const chunks: string[] = [];

  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    const pageText = content.items
      .map((item) => {
        if (typeof (item as { str?: string }).str === "string") {
          return (item as { str: string }).str;
        }
        return "";
      })
      .join(" ");
    chunks.push(pageText);
  }

  const combined = cleanText(chunks.join(" "));
  return combined.length > PDF_TEXT_LIMIT ? combined.slice(0, PDF_TEXT_LIMIT) : combined;
}

async function summarizeText(env: Env, text: string): Promise<string> {
  if (!text) {
    return "Resumen no disponible por falta de contenido.";
  }

  try {
    const response = await env.AI.run("@cf/meta/llama-3-8b-instruct", {
      messages: [
        {
          role: "system",
          content:
            "Eres un asistente que resume documentos administrativos en español claro. Produce un resumen corto, con 3 a 5 frases, sin inventar datos y sin usar viñetas."
        },
        {
          role: "user",
          content: text
        }
      ],
      max_tokens: 350
    });

    const output = (response as { response?: string }).response;
    if (output && output.trim()) {
      return output.trim();
    }
  } catch {
    return "Resumen no disponible por un error al procesar el documento.";
  }

  return "Resumen no disponible por un error al procesar el documento.";
}

function jsonResponse(data: unknown): Response {
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*"
    }
  });
}

function cleanText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function withSecurityHeaders(response: Response, cacheControl?: string): Response {
  const headers = new Headers(response.headers);
  headers.set("strict-transport-security", "max-age=31536000; includeSubDomains; preload");
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "no-referrer");
  headers.set("x-frame-options", "DENY");
  headers.set("permissions-policy", "geolocation=(), microphone=(), camera=()");
  headers.set(
    "content-security-policy",
    "default-src 'self'; img-src 'self' data:; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self'; connect-src 'self'"
  );
  if (cacheControl) {
    headers.set("cache-control", cacheControl);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

function isAssetRequest(pathname: string): boolean {
  if (pathname === "/" || pathname === "/index.html") return true;
  return [".css", ".js", ".png", ".jpg", ".jpeg", ".svg", ".ico", ".webp"].some((ext) =>
    pathname.endsWith(ext)
  );
}

function extractSessionCookie(setCookie: string | null): string | null {
  if (!setCookie) return null;
  const first = setCookie.split(",")[0];
  const cookiePair = first.split(";")[0]?.trim();
  return cookiePair || null;
}

function renderSharePage(entry: BoardEntry | null, url: URL): string {
  const origin = url.origin;
  const baseImage = `${origin}/og-default.png`;
  const canonical = entry ? `${origin}/p/${encodeURIComponent(entry.id)}` : `${origin}/`;
  const title = entry?.procedimiento
    ? `${entry.procedimiento} | Transparencia Ciudadana`
    : SITE_TITLE;
  const description = entry?.resumen || SITE_DESCRIPTION;
  const safeTitle = escapeHtml(title);
  const safeDescription = escapeHtml(truncateText(description, 200));
  const publishedIso = entry?.fechaPublicacion ? toIsoDate(entry.fechaPublicacion) : null;

  const bodyTitle = entry?.procedimiento || "Publicación no encontrada";
  const bodyMeta = entry?.categoria
    ? `${entry.categoria}${entry.fechaPublicacion ? ` · ${entry.fechaPublicacion}` : ""}`
    : entry?.fechaPublicacion || "";
  const summary = entry?.resumen || "La publicación solicitada no existe o todavía no está disponible.";
  const sourceLink = entry?.link;

  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${safeTitle}</title>
    <meta name="description" content="${safeDescription}" />
    <meta property="og:title" content="${safeTitle}" />
    <meta property="og:description" content="${safeDescription}" />
    <meta property="og:type" content="${entry ? "article" : "website"}" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:image" content="${baseImage}" />
    <meta property="og:site_name" content="Transparencia Ciudadana" />
    ${publishedIso ? `<meta property="article:published_time" content="${publishedIso}" />` : ""}
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${safeTitle}" />
    <meta name="twitter:description" content="${safeDescription}" />
    <meta name="twitter:image" content="${baseImage}" />
    <link rel="alternate" type="application/rss+xml" title="${escapeHtml(
      SITE_TITLE
    )} (RSS)" href="${origin}/feed.xml" />
    <link rel="alternate" type="application/atom+xml" title="${escapeHtml(
      SITE_TITLE
    )} (Atom)" href="${origin}/atom.xml" />
    <link rel="stylesheet" href="/styles.css" />
  </head>
  <body>
    <main>
      <section class="hero">
        <div>
          <div class="meta">
            <span>Ayuntamiento de Gines · Tablón de anuncios</span>
          </div>
          <h1>${escapeHtml(bodyTitle)}</h1>
          ${bodyMeta ? `<p class="meta">${escapeHtml(bodyMeta)}</p>` : ""}
          <p>${escapeHtml(summary)}</p>
          <p class="disclaimer">
            Este sitio es independiente y no es una web oficial del Ayuntamiento de Gines.
          </p>
          <p class="ai-note">
            Los resúmenes se generan con ayuda de IA y pueden contener errores.
          </p>
          <div class="meta">
            <span class="badge">Transparencia Ciudadana</span>
          </div>
        </div>
      </section>
      <div class="card-actions share-actions">
        <a href="/" rel="noopener">Ver todas las publicaciones</a>
        ${sourceLink ? `<a href="${escapeHtml(sourceLink)}" target="_blank" rel="noopener noreferrer">Ver documento oficial</a>` : ""}
      </div>
    </main>
  </body>
</html>`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function truncateText(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, maxLength - 1)}…`;
}

function toIsoDate(value: string): string | null {
  const match = value.match(/(\d{1,2})[\\/.\\-](\d{1,2})[\\/.\\-](\d{4})/);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (!Number.isFinite(day) || !Number.isFinite(month) || !Number.isFinite(year)) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function renderRssFeed(entries: BoardEntry[], url: URL): string {
  const origin = url.origin;
  const updated = latestUpdated(entries);
  const items = entries
    .map((entry) => {
      const itemLink = `${origin}/p/${encodeURIComponent(entry.id)}`;
      const published = toRfc2822Date(entry.fechaPublicacion) || toRfc2822Date(entry.creadoEn) || "";
      const title = escapeXml(entry.procedimiento || "Publicación");
      const description = escapeXml(entry.resumen || SITE_DESCRIPTION);
      const category = escapeXml(entry.categoria || "Documento municipal");
      return `    <item>
      <title>${title}</title>
      <link>${itemLink}</link>
      <guid isPermaLink="true">${itemLink}</guid>
      ${published ? `<pubDate>${published}</pubDate>` : ""}
      <category>${category}</category>
      <description>${description}</description>
    </item>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>${escapeXml(SITE_TITLE)}</title>
    <link>${origin}/</link>
    <description>${escapeXml(SITE_DESCRIPTION)}</description>
    ${updated ? `<lastBuildDate>${updated}</lastBuildDate>` : ""}
    ${items}
  </channel>
</rss>`;
}

function renderAtomFeed(entries: BoardEntry[], url: URL): string {
  const origin = url.origin;
  const updated = latestUpdated(entries, true);
  const items = entries
    .map((entry) => {
      const itemLink = `${origin}/p/${encodeURIComponent(entry.id)}`;
      const published = toIsoDate(entry.fechaPublicacion) || toIsoDate(entry.creadoEn) || "";
      const updatedEntry = published || updated || new Date().toISOString();
      const title = escapeXml(entry.procedimiento || "Publicación");
      const summary = escapeXml(entry.resumen || SITE_DESCRIPTION);
      return `  <entry>
    <title>${title}</title>
    <link href="${itemLink}" />
    <id>${itemLink}</id>
    ${published ? `<published>${published}</published>` : ""}
    <updated>${updatedEntry}</updated>
    <summary>${summary}</summary>
  </entry>`;
    })
    .join("\n");

  const feedUpdated = updated || new Date().toISOString();

  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>${escapeXml(SITE_TITLE)}</title>
  <link href="${origin}/" />
  <link rel="self" href="${origin}/atom.xml" />
  <id>${origin}/</id>
  <updated>${feedUpdated}</updated>
  <subtitle>${escapeXml(SITE_DESCRIPTION)}</subtitle>
${items}
</feed>`;
}

function latestUpdated(entries: BoardEntry[], rfc2822 = false): string | null {
  if (entries.length === 0) return null;
  const timestamps = entries
    .map((entry) => toIsoDate(entry.fechaPublicacion) || entry.creadoEn)
    .map((value) => new Date(value).getTime())
    .filter((value) => Number.isFinite(value));
  if (timestamps.length === 0) return null;
  const latest = new Date(Math.max(...timestamps));
  return rfc2822 ? latest.toUTCString() : latest.toISOString();
}

function toRfc2822Date(value: string): string | null {
  const iso = toIsoDate(value) || (Number.isNaN(new Date(value).getTime()) ? null : new Date(value).toISOString());
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date.toUTCString();
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}
