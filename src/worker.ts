import * as cheerio from "cheerio";
import DOMMatrix from "dommatrix";
import budgetData from "../data/presupuesto.json";
import { eur, renderBudgetPage, type BudgetData } from "./budget";
import { itemsFrom, renderAtom, renderFeedsPage, renderJsonFeed, renderRss, topicBySlug, topicItems, TOPICS } from "./feeds";
import { ogKey, renderOgPng, type OgCard } from "./og";
import { openDeadlines } from "./deadlines";
import { sourceInfo } from "./version";
import { loadContracts, syncContracts } from "./contracts";
import { renderFiestasPage } from "./fiestas";
import { buildProcedures, notFoundPage, renderDeadlinesPage, renderBopPage, renderEntryPage, renderFiguresPage, renderHome, renderProceduresPage, toDocs, entryTitle, descriptiveTitle } from "./pages";

export type BoardEntry = {
  id: string;
  fechaPublicacion: string;
  categoria: string;
  procedimiento: string;
  link: string;
  resumen: string;
  // Short descriptive title from the document (the board only gives a category-like name).
  titulo?: string;
  pdfUrl?: string;
  creadoEn: string;
  intentos?: number;
  // Key facts and the numbered list of items (agenda, agreements) extracted from the document.
  detalles?: Detalles;
  // Case-file numbers ("938/2026") found in the document text, used to link related notices.
  expedientes?: string[];
  // Resolution / decree numbers ("2026-3499") cited in the text: the BOP republishes the same
  // resolutions, so they link board notices to the bulletin.
  resoluciones?: string[];
  // Private archive copy in R2 (never exposed through the public API).
  archivo?: ArchiveRecord;
};

export type Detalles = {
  datos: { etiqueta: string; valor: string }[];
  puntos: Punto[];
};

export type Punto = { numero: number; apartado?: string; texto: string; expediente?: string };

// A Gines notice in the Boletín Oficial de la Provincia de Sevilla.
export type BopNotice = {
  cve: string;
  fecha: string;
  boletin: string;
  titulo: string;
  url: string;
  creadoEn: string;
  pdfUrl?: string;
  archivo?: ArchiveRecord;
  expedientes?: string[];
  resoluciones?: string[];
  intentos?: number;
};

type Refs = { expedientes: string[]; resoluciones: string[] };

export type ArchiveRecord =
  | { estado: "guardado"; clave: string; bytes: number; sha256: string; guardadoEn: string }
  | { estado: "no disponible"; comprobadoEn: string };

type Env = {
  TRANSPARENCIA_KV: KVNamespace;
  AI: Ai;
  ARCHIVE?: R2Bucket;
  ADMIN_TOKEN?: string;
  ASSETS: Fetcher;
  // The deployed version: part of the edge-cache key, so a deploy never serves old pages.
  CF_VERSION_METADATA?: { id: string };
};

const BOARD_URL = "https://ayuntamientodegines.sedelectronica.es/board/";
// Kept for the figures and procedures; the board itself only lists recent notices.
const MAX_ENTRIES = 1000;
const MAX_NEW_PER_RUN = 10;
const PDF_TEXT_LIMIT = 20000;
const PDF_PAGE_LIMIT = 8;
// @cf/meta/llama-3-8b-instruct was retired on 2026-05-30 (HTTP 410), which made every summary fail.
const SUMMARY_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
// Entries whose summary failed are retried a few per run, so the backlog clears
// without blowing the Workers AI free daily allocation (10k neurons).
const RETRY_PER_RUN = 15;
// Entries summarised before key-information extraction existed are redone from their
// archived copy, a few per daily run (each costs ~300 neurons).
const REDO_PER_RUN = 12;
// Archived copies re-read for case-file and resolution numbers (no AI), per run.
const TEXT_SCAN_PER_RUN = 60;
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

// Public pages are answered from the edge cache, so traffic (or a bot flood) costs
// almost no KV or R2 reads. The cache key drops the query string, which none of these
// pages use, so random ?x= parameters can't bypass it.
const CACHEABLE = /^\/(|feeds|feeds\/[a-z]+\.(?:xml|json)|og\/.+\.png|api\/contratos|procedimientos|plazos|presupuesto(?:\/\d{4})?|fiestas|cifras|p\/.+|bop\/.+|api\/entries|api\/bop|feed\.xml|atom\.xml|archivo\/.+)$/;

async function cachedFetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  // Development (wrangler dev has no version metadata) always renders fresh.
  const version = env.CF_VERSION_METADATA?.id;
  const cacheable = Boolean(version) && request.method === "GET" && !request.headers.has("range") && CACHEABLE.test(url.pathname);
  if (!cacheable) return route(request, env, ctx);
  const key = new Request(`${url.origin}${url.pathname}?v=${version}`, { method: "GET" });
  const hit = await caches.default.match(key);
  if (hit) return hit;
  const response = await route(request, env, ctx);
  if (response.status === 200) ctx.waitUntil(caches.default.put(key, response.clone()));
  return response;
}

async function route(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    const htmlPage = (html: string, status = 200) =>
      withSecurityHeaders(
        new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8" } }),
        "public, max-age=300, s-maxage=900, stale-while-revalidate=600"
      );

    // Budget pages need no KV: the data is bundled (data/presupuesto.json, see tools/conprel).
    const budgetMatch = url.pathname.match(/^\/presupuesto(?:\/(\d{4}))?\/?$/);
    if (url.pathname === "/fiestas" || url.pathname === "/fiestas/") {
      return htmlPage(renderFiestasPage(url.origin, budgetData as unknown as BudgetData, await loadContracts(env.TRANSPARENCIA_KV)));
    }

    if (budgetMatch) {
      const html = renderBudgetPage(url.origin, budgetData as unknown as BudgetData, budgetMatch[1]);
      return html ? htmlPage(html) : htmlPage(notFoundPage(url.origin, `${url.origin}/presupuesto`), 404);
    }

    if (url.pathname === "/" || url.pathname === "/index.html" || url.pathname === "/procedimientos" || url.pathname === "/plazos" || url.pathname === "/cifras" || url.pathname.startsWith("/p/") || url.pathname.startsWith("/bop/")) {
      const [entries, bop] = await Promise.all([loadEntries(env), loadBop(env)]);
      const docs = toDocs(entries, bop);
      const procedures = buildProcedures(docs);
      if (url.pathname === "/" || url.pathname === "/index.html") return htmlPage(renderHome(url.origin, entries, bop, procedures));
      if (url.pathname === "/plazos") return htmlPage(renderDeadlinesPage(url.origin, entries));
      if (url.pathname === "/procedimientos") return htmlPage(renderProceduresPage(url.origin, procedures, docs));
      if (url.pathname === "/cifras") return htmlPage(renderFiguresPage(url.origin, entries, bop, procedures));
      if (url.pathname.startsWith("/p/")) {
        const id = decodeURIComponent(url.pathname.slice(3));
        const entry = entries.find((item) => item.id === id) ?? null;
        return htmlPage(renderEntryPage(url.origin, entry, entries, bop, procedures), entry ? 200 : 404);
      }
      const cve = url.pathname.slice(5).toUpperCase();
      const notice = bop.find((item) => item.cve === cve) ?? null;
      return htmlPage(notice ? renderBopPage(url.origin, notice, procedures) : notFoundPage(url.origin, `${url.origin}/`), notice ? 200 : 404);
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

    // POST /admin/reprocess/<id>: redo one entry's summary from its archived copy.
    if (url.pathname.startsWith("/admin/reprocess/")) {
      if (request.method !== "POST") {
        return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      }
      if (!(await isAuthorized(request, env))) {
        return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      }
      const id = url.pathname.slice("/admin/reprocess/".length);
      const entries = await loadEntries(env);
      const entry = entries.find((item) => item.id === id);
      if (!entry) return withSecurityHeaders(new Response("Not found", { status: 404 }), "no-store");
      const error = await reprocessFromArchive(env, entry, true);
      if (!error) await saveEntries(env, entries);
      return withSecurityHeaders(jsonResponse({ error, entry: toPublicEntry(entry, url.origin) }), "no-store");
    }

    if (url.pathname.startsWith("/archivo/")) {
      return serveArchived(request, env, url);
    }

    if (url.pathname === "/api/bop") {
      const response = jsonResponse((await loadBop(env)).map((notice) => toPublicBop(notice, url.origin)));
      return withSecurityHeaders(response, "public, max-age=300, s-maxage=900, stale-while-revalidate=600");
    }

    if (url.pathname === "/admin/contratos") {
      if (request.method !== "POST") {
        return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      }
      if (!(await isAuthorized(request, env))) {
        return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      }
      return withSecurityHeaders(jsonResponse(await runContractsSync(env)), "no-store");
    }

    if (url.pathname === "/api/contratos") {
      const response = jsonResponse(await loadContracts(env.TRANSPARENCIA_KV));
      return withSecurityHeaders(response, "public, max-age=3600");
    }

    if (url.pathname === "/admin/bop") {
      if (request.method !== "POST") {
        return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      }
      if (!(await isAuthorized(request, env))) {
        return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      }
      return withSecurityHeaders(jsonResponse(await syncBop(env)), "no-store");
    }

    if (url.pathname === "/api/entries") {
      const response = jsonResponse((await loadEntries(env)).map((entry) => toPublicEntry(entry, url.origin)));
      return withSecurityHeaders(
        response,
        "public, max-age=300, s-maxage=900, stale-while-revalidate=600"
      );
    }

  if (url.pathname === "/api/status") {
    const response = jsonResponse({ ...(await loadStatus(env)), codigo: sourceInfo() });
    return withSecurityHeaders(response, "no-store");
  }

  // Feeds by topic (src/feeds.ts); /feed.xml and /atom.xml are the "todo" topic.
  const feedMatch = url.pathname.match(/^\/feeds\/([a-z]+)\.(xml|json)$/);
  if (url.pathname === "/feeds" || url.pathname === "/feed.xml" || url.pathname === "/atom.xml" || feedMatch) {
    const topic = feedMatch ? topicBySlug(feedMatch[1]) : topicBySlug("todo")!;
    if (!topic) return withSecurityHeaders(new Response("Not found", { status: 404 }), "public, max-age=3600");
    const [entries, bop, contracts] = await Promise.all([loadEntries(env), loadBop(env), loadContracts(env.TRANSPARENCIA_KV)]);
    const items = itemsFrom(url.origin, entries, bop, contracts);
    const feedCache = "public, max-age=900, s-maxage=900, stale-while-revalidate=600";
    if (url.pathname === "/feeds") return htmlPage(renderFeedsPage(url.origin, items));
    const selected = topicItems(topic, items);
    if (url.pathname === "/atom.xml") {
      return withSecurityHeaders(new Response(renderAtom(url.origin, topic, selected), { headers: { "content-type": "application/atom+xml; charset=utf-8" } }), feedCache);
    }
    if (feedMatch?.[2] === "json") {
      return withSecurityHeaders(
        new Response(renderJsonFeed(url.origin, topic, selected), { headers: { "content-type": "application/feed+json; charset=utf-8", "access-control-allow-origin": "*" } }),
        feedCache
      );
    }
    return withSecurityHeaders(new Response(renderRss(url.origin, topic, selected), { headers: { "content-type": "application/rss+xml; charset=utf-8" } }), feedCache);
  }

  // Preview images: /og/<page>.png (src/og.ts), rendered once per content and kept in R2.
  if (url.pathname.startsWith("/og/") && url.pathname.endsWith(".png")) {
    const card = await ogCardFor(decodeURIComponent(url.pathname.slice(4, -4)), env);
    if (!card) return withSecurityHeaders(new Response("Not found", { status: 404 }), "public, max-age=3600");
    const host = url.host;
    const key = await ogKey(card, host);
    const stored = await env.ARCHIVE?.get(key);
    const bytes = stored ? new Uint8Array(await stored.arrayBuffer()) : await renderOgPng(card, host);
    if (!stored && env.ARCHIVE) ctx.waitUntil(env.ARCHIVE.put(key, bytes, { httpMetadata: { contentType: "image/png" } }));
    return withSecurityHeaders(new Response(bytes, { headers: { "content-type": "image/png" } }), "public, max-age=86400, s-maxage=86400");
  }

  if (isAssetRequest(url.pathname)) {
    try {
      return withSecurityHeaders(await env.ASSETS.fetch(request));
    } catch {
      // A missing asset (e.g. /favicon.ico) must be a 404, not an exception.
      return withSecurityHeaders(new Response("Not found", { status: 404 }), "public, max-age=3600");
    }
  }

    return withSecurityHeaders(new Response("Not found", { status: 404 }));
}

export default {
  fetch: cachedFetch,

  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    // The daily run also retries failed summaries (AI cost); the hourly runs only pick up
    // new notices and archive copies before the council removes them.
    if (event.cron === CONTRACTS_CRON) {
      ctx.waitUntil(runContractsSync(env));
      return;
    }
    if (event.cron === BOP_CRON) {
      ctx.waitUntil(syncBop(env));
      return;
    }
    ctx.waitUntil(runMonitor(env, { retrySummaries: event.cron === FULL_RUN_CRON }));
  }
};

async function runMonitor(env: Env, options: { retrySummaries: boolean } = { retrySummaries: true }): Promise<StatusInfo> {
  const startedAt = new Date().toISOString();
  let budget = DOCUMENTS_PER_RUN;
  let existing: BoardEntry[] = [];
  const enriched: BoardEntry[] = [];
  const stats = { newEntries: 0, retried: 0, redone: 0, failures: 0, fromPdf: 0, archived: 0, archiveMissing: 0 };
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
      applyResult(entry, result);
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
      applyResult(entry, result);
      if (result.pdfUrl) entry.pdfUrl = result.pdfUrl;
      stats.retried += 1;
    }

    // Archive-only catch-up for entries that have no copy yet, newest first.
    const toArchive = existing
      .filter((entry) => !entry.archivo && !touched.has(entry.id))
      .slice(0, Math.max(0, budget));
    for (const entry of toArchive) {
      const result = await processDocument(env, entry, "", false);
      if (result.refs) {
        setRefs(entry, result.refs);
        changed = true;
      }
      if (result.archivo) {
        recordArchive(entry, result.archivo);
        changed = true;
      } else if (result.error) {
        stats.failures += 1;
        lastError = result.error;
      }
    }

    // Older entries are redone from the archived copy: this needs no portal request,
    // so it doesn't use the subrequest budget. AI only on the daily run.
    const toRedo = existing.filter((entry) => !touched.has(entry.id) && entry.archivo?.estado === "guardado");
    const withAi = options.retrySummaries ? toRedo.filter(needsRedo).slice(0, REDO_PER_RUN) : [];
    const textOnly = toRedo.filter((entry) => !entry.resoluciones && !withAi.includes(entry)).slice(0, TEXT_SCAN_PER_RUN);
    // Once the AI fails (e.g. the daily budget is used up), the rest only get the cheap text scan.
    let aiAvailable = true;
    for (const entry of [...withAi, ...textOnly]) {
      const useAi = aiAvailable && withAi.includes(entry);
      const error = await reprocessFromArchive(env, entry, useAi);
      changed = true;
      if (error) {
        stats.failures += 1;
        lastError = error;
        if (error.startsWith("AI:")) aiAvailable = false;
      } else if (useAi) {
        stats.redone += 1;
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
    pendingRedo: entries.filter(needsRedo).length,
    aiNeuronsToday: await aiNeuronsToday(env),
    lastError
  };
  await saveStatus(env, status);
  console.log("runMonitor done", JSON.stringify(status));
  return status;
}

// Public view of an entry: the internal archive record is replaced by a link to the copy.
function toPublicEntry({ archivo, intentos: _intentos, ...entry }: BoardEntry, origin: string) {
  if (archivo?.estado === "guardado") return { ...entry, copiaUrl: archiveUrl(origin, archivo) };
  // Removed from the council's site before a copy could be saved.
  return archivo?.estado === "no disponible" ? { ...entry, retirado: true } : entry;
}

function archiveUrl(origin: string, archivo: Extract<ArchiveRecord, { estado: "guardado" }>): string {
  return `${origin}/archivo/${archivo.clave.replace(/^documentos\//, "")}`;
}

const CONTRACT_ARCHIVE_PATH = /^\/archivo\/contratos\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\.([a-z0-9]{1,8}))?$/i;
const BOP_ARCHIVE_PATH = /^\/archivo\/bop\/(BOP-SE-\d{4}-\d{6})(?:\.([a-z0-9]{1,8}))?$/i;
const ARCHIVE_PATH = /^\/archivo\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\.([a-z0-9]{1,8}))?$/i;

// Public copies of archived documents: /archivo/<id>.<ext> (the file) or /archivo/<id>.json (its record).
// The saved portal HTML is deliberately not served, so third-party markup never runs on this origin.
async function serveArchived(request: Request, env: Env, url: URL): Promise<Response> {
  const notFound = () =>
    withSecurityHeaders(new Response("Documento no archivado", { status: 404 }), "public, max-age=300");
  const board = url.pathname.match(ARCHIVE_PATH);
  const bop = url.pathname.match(BOP_ARCHIVE_PATH);
  const contract = url.pathname.match(CONTRACT_ARCHIVE_PATH);
  const match = board ?? bop ?? contract;
  if (!env.ARCHIVE || !match || (request.method !== "GET" && request.method !== "HEAD")) return notFound();
  const id = bop ? match[1].toUpperCase() : match[1].toLowerCase();
  const ext = match[2]?.toLowerCase();
  // Board copies live under documentos/ and are served at /archivo/<id>; BOP copies under bop/.
  const prefix = board ? "documentos/" : bop ? "bop/" : "contratos/";
  const publicPath = board ? "/archivo/" : bop ? "/archivo/bop/" : "/archivo/contratos/";

  const recordObject = await env.ARCHIVE.get(`${prefix}${id}.json`);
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
    return withSecurityHeaders(Response.redirect(`${url.origin}${publicPath}${id}.${fileExt}`, 301), "public, max-age=86400");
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
  titulo?: string;
  detalles?: Detalles;
  refs?: Refs;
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
    // No AI here, but the case-file numbers are cheap to pick up for cross-links.
    const refs = download.buffer && download.isPdf ? await refsFromPdf(download.buffer) : undefined;
    return { resumen: entry.resumen, pdfUrl: details.pdfUrl, error: null, fromPdf: false, archivo, refs };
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
  const { resumen, titulo, detalles, error } = await summarizeText(env, text, entry.procedimiento);
  return {
    resumen,
    titulo,
    detalles,
    refs: findReferences(text),
    pdfUrl: details.pdfUrl,
    error,
    fromPdf: true,
    failure: error ? "ai" : undefined,
    archivo
  };
}

async function refsFromPdf(buffer: ArrayBuffer): Promise<Refs | undefined> {
  try {
    return findReferences(await extractPdfText(buffer));
  } catch {
    return undefined;
  }
}

// Redo the summary and key information from our archived copy (no portal request).
async function reprocessFromArchive(env: Env, entry: BoardEntry, useAi: boolean): Promise<string | null> {
  if (!env.ARCHIVE || entry.archivo?.estado !== "guardado") return "no archived copy";
  const object = await env.ARCHIVE.get(entry.archivo.clave);
  if (!object) return `archived copy missing: ${entry.archivo.clave}`;
  if (!entry.archivo.clave.endsWith(".pdf")) {
    setRefs(entry, { expedientes: [], resoluciones: [] });
    return null;
  }
  let text = "";
  try {
    text = await extractPdfText(await object.arrayBuffer());
  } catch (error) {
    return `PDF text: ${error instanceof Error ? error.message : String(error)}`;
  }
  setRefs(entry, findReferences(text));
  if (!useAi || !text) return null;
  const { resumen, titulo, detalles, error } = await summarizeText(env, text, entry.procedimiento);
  if (error) return error;
  entry.resumen = resumen;
  if (titulo) entry.titulo = titulo;
  if (detalles) entry.detalles = detalles;
  return null;
}

// Entries with a real summary from before key-information extraction was added.
function needsRedo(entry: BoardEntry): boolean {
  return (
    (!entry.detalles || !entry.titulo) &&
    entry.archivo?.estado === "guardado" &&
    entry.resumen !== SUMMARY_FAILED &&
    entry.resumen !== SUMMARY_NO_TEXT
  );
}

function applyResult(entry: BoardEntry, result: ProcessResult): void {
  if (result.detalles) entry.detalles = result.detalles;
  if (result.titulo) entry.titulo = result.titulo;
  if (result.refs) setRefs(entry, result.refs);
}

function setRefs(target: { expedientes?: string[]; resoluciones?: string[] }, refs: Refs): void {
  target.expedientes = refs.expedientes;
  target.resoluciones = refs.resoluciones;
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
  return storeArchive(bucket, `documentos/${entry.id}`, entry.link, details.html, download, {
    id: entry.id,
    titulo: details.title,
    fechaPublicacion: entry.fechaPublicacion,
    categoria: entry.categoria,
    procedimiento: entry.procedimiento,
    enlace: entry.link
  });
}

// Stores <base>.<ext> (the file), <base>.html (the source page, kept as evidence but never
// served) and <base>.json (the public record).
async function storeArchive(
  bucket: R2Bucket,
  base: string,
  source: string,
  html: string,
  download: Extract<Download, { ok: true }>,
  fields: Record<string, unknown>
): Promise<ArchiveRecord> {
  const extension = fileExtension(download);
  const key = `${base}.${extension}`;
  const savedAt = new Date().toISOString();
  let sha256 = "";
  if (download.buffer) {
    // Hash and store a copy: pdfjs later detaches the original buffer.
    const copy = download.buffer.slice(0);
    sha256 = toHex(await crypto.subtle.digest("SHA-256", copy));
    await bucket.put(key, copy, {
      httpMetadata: { contentType: download.type || "application/octet-stream" },
      customMetadata: { source, sha256, savedAt }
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

  await bucket.put(`${base}.html`, html, {
    httpMetadata: { contentType: "text/html; charset=utf-8" },
    customMetadata: { source, savedAt }
  });
  const metadata = {
    ...fields,
    archivo: key,
    nombreOriginal: download.filename,
    tipo: download.type,
    bytes: download.size,
    sha256,
    guardadoEn: savedAt
  };
  await bucket.put(`${base}.json`, JSON.stringify(metadata, null, 2), {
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
  redone?: number;
  pendingRedo?: number;
  aiNeuronsToday?: number;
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
  const pages: string[] = [];

  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    pages.push(pageToText(content.items as { str?: string; transform?: number[] }[]));
  }

  const combined = pages.join("\n\n").trim();
  return combined.length > PDF_TEXT_LIMIT ? combined.slice(0, PDF_TEXT_LIMIT) : combined;
}

// Rebuild reading order from text positions: the order of runs inside a PDF often
// differs from the visual order (justified lines, page breaks), which scrambles lists.
// Rotated runs (the vertical validation stamp in the margin) are dropped unless a page
// has nothing else.
function pageToText(items: { str?: string; transform?: number[] }[]): string {
  const runs = items
    .filter((item) => typeof item.str === "string" && item.str.trim() && Array.isArray(item.transform))
    .map((item) => {
      const [a, b, c, d, x, y] = item.transform!;
      return { text: item.str!, x, y, height: Math.abs(d) || Math.abs(a) || 10, upright: Math.abs(b) < 1e-3 && Math.abs(c) < 1e-3 };
    });
  const upright = runs.filter((run) => run.upright);
  if (upright.length === 0) return cleanText(runs.map((run) => run.text).join(" "));

  upright.sort((p, q) => q.y - p.y || p.x - q.x);
  const lines: { y: number; runs: typeof upright }[] = [];
  for (const run of upright) {
    const line = lines[lines.length - 1];
    if (line && Math.abs(line.y - run.y) <= Math.max(2, run.height * 0.4)) line.runs.push(run);
    else lines.push({ y: run.y, runs: [run] });
  }
  return lines
    .map((line) => cleanText(line.runs.sort((p, q) => p.x - q.x).map((run) => run.text).join(" ")))
    .filter(Boolean)
    .join("\n");
}

const EXTRACTION_PROMPT = `Extraes la información clave de documentos del Ayuntamiento de Gines para que cualquier vecino los entienda. Responde solo con JSON.
- "titulo": un título descriptivo de 4 a 12 palabras que diga de qué trata el documento, sin fecha ni nombre del Ayuntamiento (por ejemplo "Convocatoria del Pleno ordinario de diciembre", "Bases del concurso de fotografía del Mercado Medieval", "Lista definitiva de admitidos para la plaza de Administrativo").
- "resumen": 1 o 2 frases en español claro: qué es y qué supone para el vecino. No repitas los datos ni los puntos.
- "datos": hechos concretos que aparezcan en el texto y sean útiles para el vecino: fecha y hora, lugar, plazo para presentar solicitudes o alegaciones, importes, requisitos, a quién va dirigido. Cada etiqueta es texto normal en español, corto, con espacios y mayúscula inicial, y dice qué es el dato ("Fecha y hora", "Lugar", "Plazo de solicitudes", "Premios"); no repitas etiquetas. Pon fecha y hora juntas en un mismo dato. Si hay primera y segunda convocatoria, usa las etiquetas "Primera convocatoria" y "Segunda convocatoria". Como máximo 6. No incluyas la fecha del propio documento, resolución o informe, ni plazos legales internos, teléfonos, direcciones del Ayuntamiento, códigos de validación, hashes, firmas ni fechas de firma. Si no hay, devuelve [].
- "puntos": solo si el documento tiene un orden del día o una lista numerada de asuntos o acuerdos. Para cada punto: su número original, el apartado al que pertenece si lo hay (por ejemplo "Parte resolutiva" o "Actividad de control"), el número de expediente si aparece (formato 1234/2026, si no, "") y el texto del asunto copiado literalmente, sin resumir ni cambiar mayúsculas. No cuentes como puntos los apartados o artículos de unas bases, reglamentos o pliegos. Ignora encabezados y pies de página. Si no hay lista, devuelve [].
No inventes nada que no esté en el texto.`;

const EXTRACTION_SCHEMA = {
  type: "object",
  properties: {
    titulo: { type: "string" },
    resumen: { type: "string" },
    datos: {
      type: "array",
      items: {
        type: "object",
        properties: { etiqueta: { type: "string" }, valor: { type: "string" } },
        required: ["etiqueta", "valor"]
      }
    },
    puntos: {
      type: "array",
      items: {
        type: "object",
        properties: {
          numero: { type: "integer" },
          apartado: { type: "string" },
          expediente: { type: "string" },
          texto: { type: "string" }
        },
        required: ["numero", "texto"]
      }
    }
  },
  required: ["resumen", "datos", "puntos"]
};

type Extraction = { resumen: string; titulo?: string; detalles?: Detalles; error: string | null };

async function summarizeText(env: Env, text: string, title: string): Promise<Extraction> {
  if (!text) {
    return { resumen: "Resumen no disponible por falta de contenido.", error: null };
  }

  // Never go past the free daily allowance: on Workers Paid, extra neurons are billed.
  if (!(await aiBudgetAllows(env))) {
    return { resumen: SUMMARY_FAILED, error: "AI: daily neuron budget reached" };
  }

  try {
    const response = await env.AI.run(SUMMARY_MODEL, {
      messages: [
        { role: "system", content: EXTRACTION_PROMPT },
        { role: "user", content: `Título en el tablón: ${title}\n\n${text}` }
      ],
      max_tokens: 2500,
      response_format: { type: "json_schema", json_schema: EXTRACTION_SCHEMA }
    } as Parameters<Ai["run"]>[1]);

    await recordAiUsage(env, (response as { usage?: AiUsage }).usage);
    const raw = (response as { response?: unknown }).response;
    const parsed = typeof raw === "string" ? safeJson(raw) : raw;
    const extraction = parsed ? normalizeExtraction(parsed, text) : null;
    if (extraction) return { ...extraction, error: null };
    console.error("summarizeText: unusable model response", typeof raw === "string" ? raw.slice(0, 300) : raw);
    return { resumen: SUMMARY_FAILED, error: "AI: unusable model response" };
  } catch (error) {
    // A failed call may still have been billed: count the worst case.
    await recordAiUsage(env, undefined);
    const message = error instanceof Error ? error.message : String(error);
    console.error("summarizeText failed", message);
    return { resumen: SUMMARY_FAILED, error: `AI: ${message}` };
  }
}

// --- Workers AI spending guard -------------------------------------------------------
// The account gets 10,000 free neurons per day (reset at 00:00 UTC). On Workers Paid,
// usage above that is billed, so the site stops calling the model well before it.
const AI_DAILY_NEURONS = 8000;
// @cf/meta/llama-3.3-70b-instruct-fp8-fast: neurons per token, from its published price.
const NEURONS_PER_INPUT_TOKEN = 26668 / 1e6;
const NEURONS_PER_OUTPUT_TOKEN = 204805 / 1e6;
// Worst case for one call: ~7k input tokens (PDF_TEXT_LIMIT) and max_tokens of output.
const MAX_NEURONS_PER_CALL = Math.ceil(7500 * NEURONS_PER_INPUT_TOKEN + 2500 * NEURONS_PER_OUTPUT_TOKEN);

type AiUsage = { prompt_tokens?: number; completion_tokens?: number };

function aiUsageKey(): string {
  return `aiNeurons:${new Date().toISOString().slice(0, 10)}`;
}

async function aiNeuronsToday(env: Env): Promise<number> {
  return Number((await env.TRANSPARENCIA_KV.get(aiUsageKey())) ?? 0) || 0;
}

async function aiBudgetAllows(env: Env): Promise<boolean> {
  return (await aiNeuronsToday(env)) + MAX_NEURONS_PER_CALL <= AI_DAILY_NEURONS;
}

async function recordAiUsage(env: Env, usage: AiUsage | undefined): Promise<void> {
  const used =
    usage && typeof usage.prompt_tokens === "number" && typeof usage.completion_tokens === "number"
      ? usage.prompt_tokens * NEURONS_PER_INPUT_TOKEN + usage.completion_tokens * NEURONS_PER_OUTPUT_TOKEN
      : MAX_NEURONS_PER_CALL;
  const total = (await aiNeuronsToday(env)) + Math.ceil(used);
  await env.TRANSPARENCIA_KV.put(aiUsageKey(), String(total), { expirationTtl: 3 * 24 * 3600 });
}

// The model sometimes writes labels like JSON keys: "FechaDeLaSesión", "fecha_2".
function tidyLabel(value: string): string {
  const words = value
    .replace(/([a-záéíóúñ])([A-ZÁÉÍÓÚÑ])/g, "$1 $2")
    .replace(/[_]+/g, " ")
    .replace(/\s*\d+$/, "")
    .trim()
    .toLocaleLowerCase("es");
  return words.slice(0, 40);
}

function safeJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

// The model's output is checked against the source: expediente numbers must appear in the
// text, items are put back in numeric order and each item inherits its section heading.
function normalizeExtraction(value: unknown, text: string): { resumen: string; titulo?: string; detalles: Detalles } | null {
  const data = value as { titulo?: unknown; resumen?: unknown; datos?: unknown; puntos?: unknown };
  const resumen = typeof data.resumen === "string" ? data.resumen.trim() : "";
  if (!resumen) return null;

  const str = (v: unknown, max: number) => (typeof v === "string" ? cleanText(v).slice(0, max) : "");
  const datos = (Array.isArray(data.datos) ? data.datos : [])
    .map((d) => ({ etiqueta: tidyLabel(str(d?.etiqueta, 60)), valor: str(d?.valor, 300) }))
    .filter((d) => d.etiqueta && d.valor && !/^(no (aplica|consta|especificad[oa]|indicad[oa])|n\/a|ninguno|-)$/i.test(d.valor))
    .map((d) => ({ ...d, etiqueta: d.etiqueta[0].toUpperCase() + d.etiqueta.slice(1) }))
    .reduce<{ etiqueta: string; valor: string }[]>((merged, dato) => {
      const same = merged.find((m) => m.etiqueta.toLowerCase() === dato.etiqueta.toLowerCase());
      // "Fecha y hora" repeating "Primera convocatoria": keep the more specific label.
      const duplicate = merged.findIndex((m) => m.valor.toLowerCase() === dato.valor.toLowerCase());
      if (duplicate >= 0 && !same) {
        if (/^fecha/i.test(merged[duplicate].etiqueta)) merged[duplicate] = dato;
        return merged;
      }
      if (!same) merged.push(dato);
      else if (!same.valor.includes(dato.valor)) same.valor = `${same.valor}; ${dato.valor}`;
      return merged;
    }, [])
    .slice(0, 8);

  const known = new Set(findExpedientes(text));
  // Item wording and section headings come from the document itself: the model only
  // says whether there is a list. It rewrites casing and makes typos in names otherwise.
  const source = parseNumberedList(text);
  const seen = new Set<number>();
  const puntos: Punto[] = [];
  for (const item of Array.isArray(data.puntos) ? data.puntos : []) {
    const numero = Number(item?.numero);
    let texto = str(item?.texto, 600);
    if (!Number.isInteger(numero) || numero < 0 || seen.has(numero) || !texto) continue;
    seen.add(numero);
    const original = source.get(numero);
    if (original) texto = original.texto;
    const expediente = normalizeExpediente(str(item?.expediente, 20)) ?? (original ? normalizeExpediente(original.texto) : null);
    texto = texto.replace(ORDINAL_PREFIX, "").replace(/^(?:expediente|expte\.?)\s*(?:n\.?\s*[º°o]\.?)?\s*:?\s*\d{1,6}\s*\/\s*20\d{2}\s*[.:,-]?\s*/i, "");
    const punto: Punto = { numero, texto: texto[0].toUpperCase() + texto.slice(1) };
    const apartado = original ? original.apartado : str(item?.apartado, 80);
    if (apartado) punto.apartado = apartado;
    if (expediente && known.has(expediente)) punto.expediente = expediente;
    puntos.push(punto);
  }
  puntos.sort((a, b) => a.numero - b.numero);
  if (source.size === 0) {
    for (let i = 1; i < puntos.length; i += 1) {
      if (!puntos[i].apartado && puntos[i - 1].apartado) puntos[i].apartado = puntos[i - 1].apartado;
    }
  }

  const titulo = typeof data.titulo === "string" ? cleanText(data.titulo).replace(/[.]$/, "").slice(0, 140) : "";
  return {
    resumen,
    titulo: titulo ? titulo[0].toUpperCase() + titulo.slice(1) : undefined,
    detalles: { datos, puntos: puntos.slice(0, 80) }
  };
}

// "PRIMERO.-", "SEGUNDO:" ... in front of resolution items, redundant with the number.
const ORDINAL_PREFIX = /^(?:primero|segundo|tercero|cuarto|quinto|sexto|s[eé]ptimo|octavo|noveno|d[eé]cimo(?:\s*\S+?)?|und[eé]cimo|duod[eé]cimo)\s*[.:]?\s*[-–]?\s*/i;

const FOOTER_LINE = /^(calle conde de ofalia|documento firmado|c[oó]d\. validaci[oó]n|verificaci[oó]n:|p[aá]gina \d+ de \d+)/i;
const SECTION_LINE = /^([A-Z])\)\s+(.+)$/;
const ITEM_LINE = /^(\d{1,3})\s*[.)-]\s+(.+)$/;

// The longest run of consecutively numbered lines ("1. ...", "2. ...") with their
// continuation lines and the "A) SECTION" heading each one falls under.
function parseNumberedList(text: string): Map<number, { texto: string; apartado?: string }> {
  let best: Map<number, { texto: string; apartado?: string }> = new Map();
  let current: typeof best = new Map();
  let last = 0;
  let section: string | undefined;
  let open: { texto: string; apartado?: string } | null = null;

  const finish = () => {
    if (current.size > best.size) best = current;
  };

  const lines = text.split("\n").map((line) => line.trim());
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) continue;
    // The page footer starts with the council's name on its own line, followed by its address.
    const footerName = /^ayuntamiento de gines$/i.test(line) && /^calle conde de ofalia/i.test(lines[i + 1] ?? "");
    if (footerName || FOOTER_LINE.test(line)) {
      open = null;
      continue;
    }
    const heading = line.match(SECTION_LINE);
    if (heading && heading[2] === heading[2].toUpperCase()) {
      section = sentenceCase(heading[2]);
      open = null;
      continue;
    }
    const item = line.match(ITEM_LINE);
    const numero = item ? Number(item[1]) : 0;
    if (item && numero === last + 1 && current.size > 0) {
      open = { texto: item[2], apartado: section };
      current.set(numero, open);
      last = numero;
    } else if (item && numero === 1) {
      finish();
      current = new Map();
      open = { texto: item[2], apartado: section };
      current.set(1, open);
      last = 1;
    } else if (open) {
      open.texto = `${open.texto} ${line}`;
    }
  }
  finish();
  for (const value of best.values()) value.texto = value.texto.slice(0, 600);
  return best.size >= 2 ? best : new Map();
}

function sentenceCase(value: string): string {
  const lower = value.toLocaleLowerCase("es");
  return lower[0].toLocaleUpperCase("es") + lower.slice(1);
}

const EXPEDIENTE_PATTERN = /\b(?:expediente|expte\.?)\s*(?:n\.?\s*[º°o]\.?)?\s*:?\s*(\d{1,6})\s*\/\s*(20\d{2})\b/gi;

// "Resolución de Alcaldía n.º 3499 /2026", "Resolución n.º 2026-3423", "Decreto n.º 3484-2026".
const RESOLUCION_PATTERN =
  /\b(?:resoluci[oó]n|decreto)(?:\s+de\s+(?:la\s+)?alcald[ií]a(?:\s*-\s*presidencia)?)?\s*(?:n\.?\s*[º°o]\.?|n[uú]m(?:ero|\.)?)\s*:?\s*(?:(20\d{2})\s*[-\/]\s*(\d{1,5})|(\d{1,5})\s*[-\/]\s*(20\d{2}))\b/gi;

function findReferences(text: string): Refs {
  const resoluciones = new Set<string>();
  for (const match of text.matchAll(RESOLUCION_PATTERN)) {
    const year = match[1] ?? match[4];
    const number = Number(match[2] ?? match[3]);
    resoluciones.add(`${year}-${number}`);
  }
  return { expedientes: findExpedientes(text), resoluciones: [...resoluciones] };
}

function findExpedientes(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(EXPEDIENTE_PATTERN)) {
    found.add(`${Number(match[1])}/${match[2]}`);
  }
  return [...found];
}

function normalizeExpediente(value: string): string | null {
  const match = value.match(/(\d{1,6})\s*\/\s*(20\d{2})/);
  return match ? `${Number(match[1])}/${match[2]}` : null;
}

// ---------------------------------------------------------------------------
// Boletín Oficial de la Provincia de Sevilla (BOP)
//
// Each bulletin has a public page listing all its notices with the issuing town
// (one request per day; days without a bulletin answer 404). The notice search is
// behind a reCAPTCHA and is not used. Gines notices are archived like board documents
// and linked to board entries through shared expediente / resolution numbers.

// Minor contracts from the e-office, weekly (Mondays 05:00 UTC). See src/contracts.ts.
const CONTRACTS_CRON = "0 5 * * 1";

function runContractsSync(env: Env) {
  return syncContracts(env.TRANSPARENCIA_KV, {
    userAgent: USER_AGENT,
    fetchDocumentDetails,
    downloadDocument,
    extractPdfText,
    archive: (base, source, html, download, fields) => storeArchive(env.ARCHIVE!, base, source, html, download, fields)
  });
}

const BOP_BASE = "https://bopsevilla.dipusevilla.es";
const BOP_CRON = "15 * * * *";
const BOP_TOWN = "gines";
// The oldest board entries are from June 2026.
const BOP_START = "2026-06-01";
// Runs on its own cron, so it has its own 50-subrequest allowance.
const BOP_REQUESTS_PER_RUN = 44;
// Bulletin pages read per run while catching up, leaving room to archive what they list.
const BOP_DAYS_PER_RUN = 12;
const BOP_MAX_ATTEMPTS = 3;

type BopSyncState = { cursor: string };
type BopStatus = {
  lastRun: string;
  cursor: string;
  bulletins: number;
  found: number;
  archived: number;
  pending: number;
  total: number;
  lastError: string | null;
};

async function loadBop(env: Env): Promise<BopNotice[]> {
  const raw = await env.TRANSPARENCIA_KV.get("bop");
  const parsed = raw ? (safeJson(raw) as BopNotice[] | null) : null;
  return Array.isArray(parsed) ? parsed : [];
}

function toPublicBop({ archivo, intentos: _intentos, ...notice }: BopNotice, origin: string) {
  return archivo?.estado === "guardado"
    ? { ...notice, copiaUrl: `${origin}/archivo/${archivo.clave}` }
    : notice;
}

async function syncBop(env: Env): Promise<BopStatus> {
  const startedAt = new Date().toISOString();
  let budget = BOP_REQUESTS_PER_RUN;
  let lastError: string | null = null;
  let bulletins = 0;
  let found = 0;
  let archived = 0;

  const notices = await loadBop(env);
  const known = new Set(notices.map((notice) => notice.cve));
  const stateRaw = await env.TRANSPARENCIA_KV.get("bopSync");
  const state = ((stateRaw && safeJson(stateRaw)) as BopSyncState | null) ?? { cursor: BOP_START };
  const today = madridToday();

  try {
    // 1. Read bulletins from the cursor up to today.
    while (state.cursor <= today && bulletins < BOP_DAYS_PER_RUN && budget > 0) {
      budget -= 1;
      const day = await fetchBopDay(state.cursor);
      if (day.status === 404) {
        // No bulletin that day; today's may simply not be out yet.
        if (state.cursor === today) break;
        state.cursor = addDays(state.cursor, 1);
        continue;
      }
      if (!day.items) {
        lastError = `BOP ${state.cursor}: HTTP ${day.status}`;
        break;
      }
      bulletins += 1;
      for (const item of day.items) {
        if (known.has(item.cve)) continue;
        known.add(item.cve);
        notices.push({ ...item, creadoEn: startedAt });
        found += 1;
      }
      state.cursor = addDays(state.cursor, 1);
    }

    // 2. Archive pending notices, newest first (2 requests each: detail page + PDF).
    const pending = notices
      .filter((notice) => !notice.archivo && (notice.intentos ?? 0) < BOP_MAX_ATTEMPTS)
      .sort((a, b) => b.cve.localeCompare(a.cve));
    for (const notice of pending) {
      if (budget < 2) break;
      budget -= 2;
      const error = await archiveBopNotice(env, notice);
      if (error) {
        lastError = error;
        notice.intentos = (notice.intentos ?? 0) + 1;
      } else {
        delete notice.intentos;
        archived += 1;
      }
    }
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error);
    console.error("syncBop failed", error);
  }

  notices.sort((a, b) => b.cve.localeCompare(a.cve));
  await env.TRANSPARENCIA_KV.put("bop", JSON.stringify(notices));
  await env.TRANSPARENCIA_KV.put("bopSync", JSON.stringify(state));
  const status: BopStatus = {
    lastRun: startedAt,
    cursor: state.cursor,
    bulletins,
    found,
    archived,
    pending: notices.filter((notice) => !notice.archivo && (notice.intentos ?? 0) < BOP_MAX_ATTEMPTS).length,
    total: notices.length,
    lastError
  };
  await env.TRANSPARENCIA_KV.put("bopStatus", JSON.stringify(status));
  console.log("syncBop done", JSON.stringify(status));
  return status;
}

async function fetchBopDay(
  isoDate: string
): Promise<{ status: number; items?: Omit<BopNotice, "creadoEn">[] }> {
  const [year, month, day] = isoDate.split("-");
  const url = `${BOP_BASE}/publica/consulta-de-bops/buscador/BOP-${day}-${month}-${year}/`;
  const response = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!response.ok) return { status: response.status };
  // Plain string scanning: a full HTML parse of the ~180 KB page costs too much CPU on the
  // Free plan (10 ms per invocation).
  const html = await response.text();
  const boletin = (html.match(/BOP\s+núm\.\s*(\d+)/) ?? [])[1] ?? "";
  const items: Omit<BopNotice, "creadoEn">[] = [];
  for (const block of html.split('<li class="elementoListado').slice(1)) {
    const town = cleanText((block.match(/campo_1">[\s\S]*?<div class="container">([^<]*)</) ?? [])[1] ?? "");
    if (town.toLowerCase() !== BOP_TOWN) continue;
    const href = (block.match(/<a href="([^"]+)"[^>]*class="enlace_elemento"/) ?? [])[1];
    const cve = cleanText((block.match(/campo_3">([^<]*)</) ?? [])[1] ?? "");
    const titulo = decodeEntities(cleanText((block.match(/<h3 class="titulo_elemento">([^<]*)</) ?? [])[1] ?? ""));
    if (!href || !/^BOP-SE-\d{4}-\d{6}$/.test(cve)) continue;
    items.push({ cve, fecha: `${day}/${month}/${year}`, boletin, titulo, url: new URL(href, BOP_BASE).toString() });
  }
  return { status: response.status, items };
}

async function archiveBopNotice(env: Env, notice: BopNotice): Promise<string | null> {
  if (!env.ARCHIVE) return "no archive bucket";
  const page = await fetch(notice.url, { headers: { "User-Agent": USER_AGENT } });
  if (!page.ok) return `BOP ${notice.cve}: detail HTTP ${page.status}`;
  const html = await page.text();
  const href = (html.match(/href="([^"]*Documentos-Anuncios-en-PDF\/[^"]+\.pdf)"/i) ?? [])[1];
  if (!href) return `BOP ${notice.cve}: no PDF link`;
  notice.pdfUrl = new URL(href, BOP_BASE).toString();

  const download = await downloadDocument(notice.pdfUrl, notice.url, null);
  if (!download.ok) return `BOP ${notice.cve}: ${download.problem}`;
  const buffer = download.buffer ? download.buffer.slice(0) : null;
  notice.archivo = await storeArchive(env.ARCHIVE, `bop/${notice.cve}`, notice.url, html, download, {
    cve: notice.cve,
    titulo: notice.titulo,
    fechaPublicacion: notice.fecha,
    boletin: notice.boletin,
    enlace: notice.url,
    pdfOriginal: notice.pdfUrl
  });
  if (buffer && download.isPdf) {
    const refs = await refsFromPdf(buffer);
    if (refs) setRefs(notice, refs);
  }
  return null;
}

function decodeEntities(value: string): string {
  return value
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function madridToday(): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date());
}

function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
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







// What each page's preview image says. Numbers come from the same data as the page.
async function ogCardFor(path: string, env: Env): Promise<OgCard | null> {
  const budget = budgetData as unknown as BudgetData;
  const lastYear = Object.keys(budget.años).filter((y) => budget.años[y].liquidacion).sort().pop();
  const liq = lastYear ? budget.años[lastYear].liquidacion : undefined;
  const pop = lastYear ? budget.años[lastYear].poblacion : 0;
  const provisional = liq && (liq as { estado?: string }).estado === "avance" ? " (datos provisionales)" : "";
  switch (path) {
    case "home": {
      const [entries, bop] = await Promise.all([loadEntries(env), loadBop(env)]);
      return {
        eyebrow: "Ayuntamiento de Gines · tablón y BOP de Sevilla",
        title: "Lo que publica tu Ayuntamiento, explicado y guardado",
        detail: `${entries.length.toLocaleString("es-ES")} anuncios del tablón y ${bop.length.toLocaleString("es-ES")} del BOP, con sus datos clave y una copia de cada documento.`
      };
    }
    case "plazos": {
      const { dated, relative } = openDeadlines(await loadEntries(env));
      const n = dated.length + relative.length;
      const next = dated[0];
      return {
        eyebrow: "Ayuntamiento de Gines · plazos abiertos",
        title: n ? `${n} ${n === 1 ? "plazo abierto" : "plazos abiertos"} para participar` : "Plazos abiertos",
        detail: next ? `El próximo cierra el ${formatDay(next.end!)}: ${entryTitle(next.entry)}.` : "Solicitudes, inscripciones y convocatorias en las que todavía puedes participar."
      };
    }
    case "procedimientos":
      return { eyebrow: "Ayuntamiento de Gines · seguimiento", title: "Cuánto tarda cada asunto, de la convocatoria a la resolución", detail: "Documentos del tablón y del BOP agrupados por expediente, con el tiempo entre el primero y el último." };
    case "presupuesto":
      return liq
        ? {
            eyebrow: `Ayuntamiento de Gines · cuentas de ${lastYear}`,
            title: "Presupuesto y gasto: en qué se va el dinero del municipio",
            detail: `${eur(liq.total)} gastados en ${lastYear}${provisional}, ${Math.round(liq.total / pop).toLocaleString("es-ES")} € por habitante, comparado con municipios similares.`
          }
        : null;
    case "fiestas": {
      const f = (liq as unknown as { fiestas?: { total: number; comparacionPorHabitante: number } })?.fiestas;
      return f && lastYear
        ? {
            eyebrow: `Ayuntamiento de Gines · fiestas ${lastYear}`,
            title: "Cuánto cuestan el Carnaval, la Feria, La Pará y la Navidad",
            detail: `${eur(f.total)} en fiestas en ${lastYear}${provisional}: ${Math.round(f.total / pop)} € por habitante, frente a ${Math.round(f.comparacionPorHabitante)} € de media en municipios similares.`
          }
        : null;
    }
    case "cifras":
      return { eyebrow: "Ayuntamiento de Gines · últimos 12 meses", title: "Qué publica el Ayuntamiento, cuánto y qué pasa con esos documentos", detail: "Anuncios por mes y por tema, documentos retirados, Pleno y tiempos de cada procedimiento." };
    case "feeds":
      return { eyebrow: "Suscríbete", title: "Canales por tema: recibe solo lo que te interesa", detail: `RSS y JSON Feed: ${TOPICS.filter((t) => t.slug !== "todo").map((t) => t.name.toLowerCase()).slice(2, 8).join(", ")}…` };
  }
  if (path.startsWith("p/")) {
    const entry = (await loadEntries(env)).find((e) => e.id === path.slice(2));
    if (!entry) return null;
    const datos = entry.detalles?.datos ?? [];
    const fact = datos.find((d) => /plazo|inscripci|solicitud|primera convocatoria|fecha/i.test(d.etiqueta)) ?? datos[0];
    return {
      eyebrow: `Tablón de anuncios · ${entry.fechaPublicacion}`,
      tag: entry.categoria,
      title: descriptiveTitle(entry),
      detail: [fact ? `${fact.etiqueta}: ${fact.valor}` : entry.resumen || entry.procedimiento, (entry.detalles?.puntos.length ?? 0) >= 3 ? `${entry.detalles!.puntos.length} asuntos en el orden del día` : ""]
        .filter(Boolean)
        .join(" · ")
    };
  }
  if (path.startsWith("bop/")) {
    const notice = (await loadBop(env)).find((n) => n.cve === path.slice(4).toUpperCase());
    if (!notice) return null;
    return { eyebrow: `BOP de Sevilla · ${notice.fecha}`, tag: /^\d+$/.test(notice.boletin) ? `BOP núm. ${notice.boletin}` : notice.boletin, title: notice.titulo, detail: "Anuncio del Ayuntamiento de Gines en el Boletín Oficial de la Provincia de Sevilla." };
  }
  return null;
}

function formatDay(isoDate: string): string {
  return new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${isoDate}T00:00:00Z`));
}
