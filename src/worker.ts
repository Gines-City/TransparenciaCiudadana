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
  intentos?: number;
  // Private archive copy in R2 (never exposed through the public API).
  archivo?: ArchiveRecord;
};

type ArchiveRecord =
  | { estado: "guardado"; clave: string; bytes: number; sha256: string; guardadoEn: string }
  | { estado: "no disponible"; comprobadoEn: string };

type Env = {
  TRANSPARENCIA_KV: KVNamespace;
  AI: Ai;
  ARCHIVE?: R2Bucket;
  ADMIN_TOKEN?: string;
  ASSETS: Fetcher;
};

const BOARD_URL = "https://ayuntamientodegines.sedelectronica.es/board/";
const MAX_ENTRIES = 200;
const MAX_NEW_PER_RUN = 10;
const PDF_TEXT_LIMIT = 20000;
const PDF_PAGE_LIMIT = 6;
// @cf/meta/llama-3-8b-instruct was retired on 2026-05-30 (HTTP 410), which made every summary fail.
const SUMMARY_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
// Entries whose summary failed are retried a few per run, so the backlog clears
// without blowing the Workers AI free daily allocation (10k neurons).
const RETRY_PER_RUN = 15;
const SUMMARY_FAILED = "Resumen no disponible por un error al procesar el documento.";
const SUMMARY_NO_TEXT = "Resumen no disponible: no se pudo leer el texto del documento.";
// After this many failed attempts an entry stops being retried.
const MAX_ATTEMPTS = 3;
// Each document costs up to 2 outgoing requests (preview page + file). The Workers
// Free plan allows 50 subrequests per invocation; keep a margin for the board fetch.
const DOCUMENTS_PER_RUN = 22;
const FULL_RUN_CRON = "0 6 * * *";
// Larger files are streamed straight to R2 instead of being held in memory.
const MAX_BUFFERED_BYTES = 40 * 1024 * 1024;
const USER_AGENT = "Mozilla/5.0 (compatible; TransparenciaCiudadana/1.0; +https://transparencia.gines.city/)";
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

    if (url.pathname === "/admin/run") {
      if (request.method !== "POST") {
        return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      }
      if (!(await isAuthorized(request, env))) {
        return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      }
      const status = await runMonitor(env);
      return withSecurityHeaders(jsonResponse(status), "no-store");
    }

    if (url.pathname.startsWith("/archivo/")) {
      return serveArchived(request, env, url);
    }

    if (url.pathname === "/api/entries") {
      const response = jsonResponse((await loadEntries(env)).map((entry) => toPublicEntry(entry, url.origin)));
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
    // The daily run also retries failed summaries (AI cost); the hourly runs only pick up
    // new notices and archive copies before the council removes them.
    ctx.waitUntil(runMonitor(env, { retrySummaries: event.cron === FULL_RUN_CRON }));
  }
};

async function runMonitor(env: Env, options: { retrySummaries: boolean } = { retrySummaries: true }): Promise<StatusInfo> {
  const startedAt = new Date().toISOString();
  let budget = DOCUMENTS_PER_RUN;
  let existing: BoardEntry[] = [];
  const enriched: BoardEntry[] = [];
  const stats = { newEntries: 0, retried: 0, failures: 0, fromPdf: 0, archived: 0, archiveMissing: 0 };
  let lastError: string | null = null;
  let changed = false;
  const touched = new Set<string>();

  const recordArchive = (entry: BoardEntry, archivo: ArchiveRecord | undefined) => {
    if (!archivo) return;
    entry.archivo = archivo;
    if (archivo.estado === "guardado") stats.archived += 1;
    else stats.archiveMissing += 1;
  };

  try {
    existing = await loadEntries(env);
    const knownIds = new Set(existing.map((entry) => entry.id));

    const boardEntries = await fetchBoardEntries();
    const boardById = new Map(boardEntries.map((entry) => [entry.id, entry]));
    const newItems = boardEntries
      .filter((entry) => !knownIds.has(entry.id))
      .slice(0, Math.min(MAX_NEW_PER_RUN, budget));
    budget -= newItems.length;

    for (const item of newItems) {
      const entry: BoardEntry = {
        id: item.id,
        fechaPublicacion: item.fechaPublicacion,
        categoria: item.categoria,
        procedimiento: item.procedimiento,
        link: item.link,
        resumen: SUMMARY_FAILED,
        creadoEn: startedAt
      };
      const result = await processDocument(env, entry, item.descripcion, true);
      recordArchive(entry, result.archivo);
      if (result.error) {
        stats.failures += 1;
        lastError = result.error;
      }
      if (result.fromPdf) stats.fromPdf += 1;
      entry.resumen = result.resumen;
      if (result.pdfUrl) entry.pdfUrl = result.pdfUrl;
      if (result.failure === "scan") entry.intentos = MAX_ATTEMPTS;
      else if (result.error && result.failure !== "ai") entry.intentos = 1;
      enriched.push(entry);
      touched.add(entry.id);
    }
    stats.newEntries = enriched.length;

    // Retry earlier failures, newest first. The preview-document link is stable,
    // so the (session-bound) PDF URL is re-resolved from it each time.
    const toRetry = options.retrySummaries
      ? existing.filter(isRetryable).slice(0, Math.min(RETRY_PER_RUN, budget))
      : [];
    budget -= toRetry.length;
    for (const entry of toRetry) {
      touched.add(entry.id);
      const descripcion = boardById.get(entry.id)?.descripcion ?? entry.procedimiento;
      const result = await processDocument(env, entry, descripcion, true);
      recordArchive(entry, result.archivo);
      changed = true;
      if (result.error) {
        stats.failures += 1;
        lastError = result.error;
        // AI errors (e.g. the daily neuron allowance running out) are transient: don't count them.
        if (result.failure === "ai") continue;
        // A scanned PDF will never have a text layer, so there is nothing to retry.
        entry.intentos = result.failure === "scan" ? MAX_ATTEMPTS : (entry.intentos ?? 0) + 1;
        if (entry.intentos >= MAX_ATTEMPTS) entry.resumen = result.resumen;
        continue;
      }
      delete entry.intentos;
      if (result.fromPdf) stats.fromPdf += 1;
      entry.resumen = result.resumen;
      if (result.pdfUrl) entry.pdfUrl = result.pdfUrl;
      stats.retried += 1;
    }

    // Archive-only catch-up for entries that have no copy yet, newest first.
    const toArchive = existing
      .filter((entry) => !entry.archivo && !touched.has(entry.id))
      .slice(0, Math.max(0, budget));
    for (const entry of toArchive) {
      const result = await processDocument(env, entry, "", false);
      if (result.archivo) {
        recordArchive(entry, result.archivo);
        changed = true;
      } else if (result.error) {
        stats.failures += 1;
        lastError = result.error;
      }
    }

  } catch (error) {
    lastError = error instanceof Error ? error.message : "Unknown error";
    console.error("runMonitor failed", error);
  }

  // Save whatever was done, even if the run stopped part-way.
  if (enriched.length > 0 || changed) {
    await saveEntries(env, [...enriched, ...existing].slice(0, MAX_ENTRIES));
  }

  const entries = await loadEntries(env);
  const status: StatusInfo = {
    lastRun: startedAt,
    ...stats,
    pendingRetries: entries.filter(isRetryable).length,
    pendingArchive: entries.filter((entry) => !entry.archivo).length,
    lastError
  };
  await saveStatus(env, status);
  console.log("runMonitor done", JSON.stringify(status));
  return status;
}

// Public view of an entry: the internal archive record is replaced by a link to the copy.
function toPublicEntry({ archivo, intentos: _intentos, ...entry }: BoardEntry, origin: string) {
  return archivo?.estado === "guardado" ? { ...entry, copiaUrl: archiveUrl(origin, archivo) } : entry;
}

function archiveUrl(origin: string, archivo: Extract<ArchiveRecord, { estado: "guardado" }>): string {
  return `${origin}/archivo/${archivo.clave.replace(/^documentos\//, "")}`;
}

const ARCHIVE_PATH = /^\/archivo\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\.([a-z0-9]{1,8}))?$/i;

// Public copies of archived documents: /archivo/<id>.<ext> (the file) or /archivo/<id>.json (its record).
// The saved portal HTML is deliberately not served, so third-party markup never runs on this origin.
async function serveArchived(request: Request, env: Env, url: URL): Promise<Response> {
  const notFound = () =>
    withSecurityHeaders(new Response("Documento no archivado", { status: 404 }), "public, max-age=300");
  const match = url.pathname.match(ARCHIVE_PATH);
  if (!env.ARCHIVE || !match || (request.method !== "GET" && request.method !== "HEAD")) return notFound();
  const id = match[1].toLowerCase();
  const ext = match[2]?.toLowerCase();

  const recordObject = await env.ARCHIVE.get(`documentos/${id}.json`);
  if (!recordObject) return notFound();
  const recordText = await recordObject.text();
  if (ext === "json") {
    const response = new Response(recordText, {
      headers: { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*" }
    });
    return withSecurityHeaders(response, "public, max-age=3600");
  }

  const record = JSON.parse(recordText) as {
    archivo: string;
    nombreOriginal: string | null;
    titulo?: string;
    fechaPublicacion?: string;
  };
  const fileExt = record.archivo.split(".").pop();
  if (!ext || ext !== fileExt) {
    return withSecurityHeaders(Response.redirect(`${url.origin}/archivo/${id}.${fileExt}`, 301), "public, max-age=86400");
  }

  const wantsRange = request.headers.has("range");
  const object = await env.ARCHIVE.get(record.archivo, {
    range: wantsRange ? request.headers : undefined,
    onlyIf: request.headers
  });
  if (!object) return notFound();

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("etag", object.httpEtag);
  headers.set("accept-ranges", "bytes");
  const name = downloadName(record, id, fileExt ?? "bin");
  headers.set("content-disposition", `inline; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`);

  if (!("body" in object)) {
    // Conditional request matched (If-None-Match / If-Modified-Since).
    return withSecurityHeaders(new Response(null, { status: 304, headers }), "public, max-age=31536000, immutable");
  }
  let status = 200;
  if (wantsRange && object.range && "offset" in object.range) {
    const start = object.range.offset ?? 0;
    const end = start + (object.range.length ?? object.size - start) - 1;
    headers.set("content-range", `bytes ${start}-${end}/${object.size}`);
    headers.set("content-length", String(end - start + 1));
    status = 206;
  } else {
    headers.set("content-length", String(object.size));
  }
  // Many notices name private individuals (e.g. applicant lists); keep the copies
  // reachable by link but out of search engines.
  headers.set("x-robots-tag", "noindex, noarchive");
  const response = new Response(request.method === "HEAD" ? null : object.body, { status, headers });
  // Archived files never change, so they can be cached for a long time.
  return withSecurityHeaders(response, "public, max-age=31536000, immutable");
}

// The portal sends Latin-1 filenames, which arrive garbled (U+FFFD); fall back to date + title.
function downloadName(
  record: { nombreOriginal: string | null; titulo?: string; fechaPublicacion?: string },
  id: string,
  ext: string
): string {
  const original = record.nombreOriginal?.replace(/["\\\r\n]/g, "");
  if (original && !original.includes("\uFFFD")) return original;
  const date = record.fechaPublicacion?.split("/").reverse().join("-");
  const title = record.titulo?.replace(/[\\/:*?"<>|\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
  return title ? `${date ? `${date} ` : ""}${title}.${ext}` : `${id}.${ext}`;
}

function isRetryable(entry: BoardEntry): boolean {
  return entry.resumen === SUMMARY_FAILED && (entry.intentos ?? 0) < MAX_ATTEMPTS;
}

type ProcessResult = {
  resumen: string;
  pdfUrl: string | null;
  error: string | null;
  fromPdf: boolean;
  failure?: "unavailable" | "scan" | "ai";
  // Set when the archive state was settled this time (saved, or confirmed withdrawn).
  archivo?: ArchiveRecord;
};

// Fetch a document once: archive a private copy (if not archived yet), then
// optionally extract its text and summarise it.
async function processDocument(
  env: Env,
  entry: BoardEntry,
  _descripcion: string,
  summarize: boolean
): Promise<ProcessResult> {
  const needsArchive = Boolean(env.ARCHIVE) && entry.archivo?.estado !== "guardado";
  const details = await fetchDocumentDetails(entry.link);
  if (!details.pdfUrl) {
    const error = `No PDF link on ${entry.link}: ${details.problem ?? "unknown"}`;
    console.error(error);
    const withdrawn = details.withdrawn && needsArchive && !entry.archivo;
    return {
      resumen: SUMMARY_NO_TEXT,
      pdfUrl: null,
      error,
      fromPdf: false,
      failure: "unavailable",
      archivo: withdrawn ? { estado: "no disponible", comprobadoEn: new Date().toISOString() } : undefined
    };
  }

  const download = await downloadDocument(details.pdfUrl, entry.link, details.cookie);
  if (!download.ok) {
    const error = `Download failed for ${entry.link}: ${download.problem}`;
    console.error(error);
    return { resumen: SUMMARY_NO_TEXT, pdfUrl: details.pdfUrl, error, fromPdf: false, failure: "unavailable" };
  }

  let archivo: ArchiveRecord | undefined;
  if (needsArchive) {
    try {
      archivo = await archiveDocument(env.ARCHIVE!, entry, details, download);
    } catch (error) {
      console.error(`Archive failed for ${entry.link}`, error instanceof Error ? error.message : error);
    }
  }

  if (!summarize) {
    return { resumen: entry.resumen, pdfUrl: details.pdfUrl, error: null, fromPdf: false, archivo };
  }

  if (!download.buffer || !download.isPdf) {
    const error = `No PDF text for ${entry.link}: ${download.isPdf ? "too large to parse" : `not a PDF (${download.type})`}`;
    console.error(error);
    return { resumen: SUMMARY_NO_TEXT, pdfUrl: details.pdfUrl, error, fromPdf: false, failure: "scan", archivo };
  }

  let text = "";
  let problem = "";
  try {
    text = await extractPdfText(download.buffer);
  } catch (error) {
    problem = `exception: ${error instanceof Error ? error.message : String(error)}`;
  }
  if (!text) {
    // Summarising only the title makes the model pad it out with invented filler,
    // so keep the entry pending instead.
    const error = `No PDF text for ${entry.link}: ${problem || `no text layer, likely a scan (${download.size}B)`}`;
    console.error(error);
    return {
      resumen: SUMMARY_NO_TEXT,
      pdfUrl: details.pdfUrl,
      error,
      fromPdf: false,
      failure: problem ? "unavailable" : "scan",
      archivo
    };
  }
  const { resumen, error } = await summarizeText(env, text);
  return { resumen, pdfUrl: details.pdfUrl, error, fromPdf: true, failure: error ? "ai" : undefined, archivo };
}

type Download =
  | { ok: false; problem: string }
  | {
      ok: true;
      type: string;
      filename: string | null;
      isPdf: boolean;
      size: number;
      // Held in memory for small files; large ones are only streamed into the archive.
      buffer: ArrayBuffer | null;
      stream: ReadableStream | null;
    };

async function downloadDocument(url: string, referer: string, cookie: string | null): Promise<Download> {
  try {
    const headers: Record<string, string> = { "User-Agent": USER_AGENT, Referer: referer };
    if (cookie) headers.Cookie = cookie;
    const response = await fetch(url, { headers });
    const type = response.headers.get("content-type") ?? "";
    if (!response.ok) {
      return { ok: false, problem: `HTTP ${response.status} (${type}), cookie=${Boolean(cookie)}` };
    }
    const filename = parseFilename(response.headers.get("content-disposition"));
    const length = Number(response.headers.get("content-length") ?? "NaN");

    if (Number.isFinite(length) && length > MAX_BUFFERED_BYTES && response.body) {
      return { ok: true, type, filename, isPdf: /pdf/i.test(type), size: length, buffer: null, stream: response.body };
    }

    const buffer = await response.arrayBuffer();
    const magic = new TextDecoder().decode(new Uint8Array(buffer, 0, Math.min(5, buffer.byteLength)));
    if (magic !== "%PDF-" && /text\/html/i.test(type)) {
      // The portal answers with an HTML error page when it throttles or the token is stale.
      const body = new TextDecoder().decode(buffer);
      const heading = cleanText((body.match(/<(?:h1|title)[^>]*>([^<]*)/i) ?? [])[1] ?? "").slice(0, 100);
      return { ok: false, problem: `got HTML instead of a file: ${buffer.byteLength}B, page="${heading}"` };
    }
    return { ok: true, type, filename, isPdf: magic === "%PDF-", size: buffer.byteLength, buffer, stream: null };
  } catch (error) {
    return { ok: false, problem: `exception: ${error instanceof Error ? error.message : String(error)}` };
  }
}

async function archiveDocument(
  bucket: R2Bucket,
  entry: BoardEntry,
  details: { title: string; html: string },
  download: Extract<Download, { ok: true }>
): Promise<ArchiveRecord> {
  const extension = fileExtension(download);
  const key = `documentos/${entry.id}.${extension}`;
  const savedAt = new Date().toISOString();
  let sha256 = "";
  if (download.buffer) {
    // Hash and store a copy: pdfjs later detaches the original buffer.
    const copy = download.buffer.slice(0);
    sha256 = toHex(await crypto.subtle.digest("SHA-256", copy));
    await bucket.put(key, copy, {
      httpMetadata: { contentType: download.type || "application/octet-stream" },
      customMetadata: { source: entry.link, sha256, savedAt }
    });
  } else if (download.stream) {
    const digest = new crypto.DigestStream("SHA-256");
    const [toBucket, toHash] = download.stream.tee();
    const hashing = toHash.pipeTo(digest);
    await bucket.put(key, toBucket, {
      httpMetadata: { contentType: download.type || "application/octet-stream" }
    });
    await hashing;
    sha256 = toHex(await digest.digest);
  }

  await bucket.put(`documentos/${entry.id}.html`, details.html, {
    httpMetadata: { contentType: "text/html; charset=utf-8" },
    customMetadata: { source: entry.link, savedAt }
  });
  const metadata = {
    id: entry.id,
    titulo: details.title,
    fechaPublicacion: entry.fechaPublicacion,
    categoria: entry.categoria,
    procedimiento: entry.procedimiento,
    enlace: entry.link,
    archivo: key,
    nombreOriginal: download.filename,
    tipo: download.type,
    bytes: download.size,
    sha256,
    guardadoEn: savedAt
  };
  await bucket.put(`documentos/${entry.id}.json`, JSON.stringify(metadata, null, 2), {
    httpMetadata: { contentType: "application/json; charset=utf-8" }
  });
  console.log("archived", key, download.size);
  return { estado: "guardado", clave: key, bytes: download.size, sha256, guardadoEn: savedAt };
}

function fileExtension(download: Extract<Download, { ok: true }>): string {
  if (download.isPdf) return "pdf";
  const fromName = download.filename?.match(/\.([a-z0-9]{1,8})$/i)?.[1];
  if (fromName) return fromName.toLowerCase();
  const fromType: Record<string, string> = {
    "video/mp4": "mp4",
    "audio/mpeg": "mp3",
    "audio/mp4": "m4a",
    "image/jpeg": "jpg",
    "image/png": "png",
    "application/zip": "zip"
  };
  return fromType[download.type.split(";")[0].trim().toLowerCase()] ?? "bin";
}

function parseFilename(disposition: string | null): string | null {
  if (!disposition) return null;
  const star = disposition.match(/filename\*=(?:UTF-8'')?([^;]+)/i);
  if (star) {
    try {
      return decodeURIComponent(star[1].trim().replace(/^"|"$/g, ""));
    } catch {
      /* fall through */
    }
  }
  return disposition.match(/filename="?([^";]+)"?/i)?.[1]?.trim() ?? null;
}

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function isAuthorized(request: Request, env: Env): Promise<boolean> {
  const expected = env.ADMIN_TOKEN;
  const header = request.headers.get("authorization") ?? "";
  const provided = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!expected || !provided) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(provided)),
    crypto.subtle.digest("SHA-256", enc.encode(expected))
  ]);
  return crypto.subtle.timingSafeEqual(a, b);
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
  retried?: number;
  failures?: number;
  fromPdf?: number;
  pendingRetries?: number;
  archived?: number;
  archiveMissing?: number;
  pendingArchive?: number;
  lastError: string | null;
};

async function loadStatus(env: Env): Promise<StatusInfo> {
  const raw = await env.TRANSPARENCIA_KV.get("status");
  if (!raw) return { lastRun: null, newEntries: 0, lastError: null };
  try {
    const parsed = JSON.parse(raw) as StatusInfo;
    return { ...parsed, lastRun: parsed.lastRun ?? null, lastError: parsed.lastError ?? null };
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
      "User-Agent": USER_AGENT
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
): Promise<{
  title: string;
  html: string;
  pdfUrl: string | null;
  cookie: string | null;
  problem?: string;
  withdrawn?: boolean;
}> {
  const response = await fetch(link, {
    headers: {
      "User-Agent": USER_AGENT
    }
  });

  if (!response.ok) {
    return { title: "", html: "", pdfUrl: null, cookie: null, problem: `preview page HTTP ${response.status}` };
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

  const problem = pdfUrl ? undefined : `no download link; h1="${title.slice(0, 80)}"`;
  // The portal shows this once a notice's display period is over; it doesn't come back.
  const withdrawn = !pdfUrl && /deshabilitada/i.test(title);
  return { title, html, pdfUrl, cookie, problem, withdrawn };
}

async function extractPdfText(buffer: ArrayBuffer): Promise<string> {
  if (!("DOMMatrix" in globalThis)) {
    (globalThis as typeof globalThis & { DOMMatrix: typeof DOMMatrix }).DOMMatrix = DOMMatrix;
  }

  // pdfjs v5 has no disableWorker option and Workers can't spawn a web worker.
  // Exposing the worker module on globalThis makes pdfjs run it in-thread ("fake worker").
  const scope = globalThis as typeof globalThis & { pdfjsWorker?: unknown };
  if (!scope.pdfjsWorker) {
    scope.pdfjsWorker = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  }
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf = await getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: false,
    isEvalSupported: false
  } as Parameters<typeof getDocument>[0]).promise;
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

async function summarizeText(env: Env, text: string): Promise<{ resumen: string; error: string | null }> {
  if (!text) {
    return { resumen: "Resumen no disponible por falta de contenido.", error: null };
  }

  try {
    const response = await env.AI.run(SUMMARY_MODEL, {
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
      return { resumen: output.trim(), error: null };
    }
    console.error("summarizeText: empty model response");
    return { resumen: SUMMARY_FAILED, error: "Empty model response" };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("summarizeText failed", message);
    return { resumen: SUMMARY_FAILED, error: `AI: ${message}` };
  }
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
  const copyLink = entry?.archivo?.estado === "guardado" ? archiveUrl(origin, entry.archivo) : null;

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
        ${copyLink ? `<a href="${escapeHtml(copyLink)}" target="_blank" rel="noopener">Copia archivada</a>` : ""}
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
