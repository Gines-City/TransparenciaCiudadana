import * as cheerio from "cheerio";
import { renderDineroPage } from "./dineroPage";
import { renderAyuntamientoPage } from "./ayuntamientoPage";
import { renderDatosPage } from "./datosPage";
import { isV2, requestedUi, uiSwitch, varyByUi, withUi } from "./uiVariant";
import { type AiProvenance, cleanText, EXTRACTION_PROMPT, promptVersion, EXTRACTION_SCHEMA, extractPdfText, findReferences, normalizeExtraction, safeJson, SUMMARY_MODEL } from "./extract";
import budgetData from "@instancia/presupuesto.json";
import haciendaData from "@instancia/hacienda.json";
import cuentasData from "@instancia/cuentas.json";
import sociedadesData from "@instancia/sociedades.json";
import bormeData from "@instancia/borme.json";
import facturasSociedades from "@instancia/facturas-sociedades.json";
import vecinosPresupuestos from "@instancia/vecinos/presupuestos.json";
import vecinosHacienda from "@instancia/vecinos/hacienda.json";
import vecinosContratos from "@instancia/vecinos/contratos.json";
import I from "@instancia/instancia";
import { eur, renderBudgetPage, type BudgetData } from "./budget";
import { itemsFrom, jsonFeedItem, renderAtom, renderFeedsPage, renderJsonFeed, renderRss, topicBySlug, topicItems, TOPICS } from "./feeds";
import { ogKey, renderOgPng, type OgCard } from "./og";
import { isWeekend, openDeadlines } from "./deadlines";
import { sourceInfo } from "./version";
import { renderDataPage, renderMethodPage } from "./method";
import { annexDocuments, lastAnnexYear } from "./annexes";
import { renderToday } from "./today";
import { companyRedirect, renderCompaniesPage, renderCompanyPage } from "./companies";
import { governmentOf } from "./government";
import { renderYearPage, siteYears } from "./yearPage";
import { linkableCaseFiles, linkCaseFiles, renderCaseFilePage } from "./casePage";
import { caseFiles } from "./search";
import { renderMayorPage, renderTermPage, renderTermsIndex, shownTenures, shownTerms, termOgCard } from "./termPages";
import { dedupe, loadSessions, reparsePlenos, syncPlenos } from "./plenoSync";
import { renderMotionsPage, renderPlenoPage, renderSessionPage, sessionHref } from "./plenoPages";
import { loadTemas, runTemas, TEMAS_MAX_NEURONS } from "./plenoTemas";
import { compactRuns, countNeurons, etaHours, loadBacklog, loadPauses, loadRuns, logSkipped, nextRun, recordBacklog, RunLog, runsLeftToday, setPause } from "./runs";
import { renderTemasPage } from "./plenoTemasPage";
import { puntoAnchor } from "./pleno";
import { checkStamp, contactNotice, contactStamp, loadMessages, type Mensaje, parseContact, renderAboutPage, renderContactPage, saveMessages } from "./about";
import { allowRequest, type Bloqueo, detectPersonalData, findLock, graceOver, loadLocks, loadLockState, loadRequests, type Privacidad, RECHECK_DAYS, saveLocks, saveRequests, type Solicitud, WITHDRAWAL_CHECKS_PER_RUN } from "./privacy";
import { deliverNew, loadWebhooks, mailVia, MAX_FAILURES, newSecret, saveWebhooks, sendOperatorEmail, type Webhook } from "./notify";
import { followSummary, loadFollows, startPayload } from "./telegramAlertas";
import { changeTerms, cleanTerm, confirm, emailAlertsState, termProblem, getSubscription, runEmailAlerts, subscribe, unsubscribe } from "./emailAlertas";
import { renderAvisosPage, renderConfirmPage, renderGonePage, renderManagePage, renderUnsubscribePage } from "./emailAlertasPages";
import { renderRemovalLogPage, renderRemovalRequestPage, removalTombstone } from "./removal";
import { fillFromTitle, listCategory, loadContracts, parseNotice, Session, syncContracts } from "./contracts";
import { renderContractsPage } from "./contractsPage";
import { contractFacets } from "./contractFacets";
import { renderFiestasPage, type MinorContract } from "./fiestas";
import { adminFrame, adminStyles, readQuery } from "./reviewShell";
import { resumenPendiente, runTelegram, testTelegram, ultimoResumen, WHATSAPP_KEY } from "./telegram";
import { handleTelegramWebhook, setupTelegram } from "./telegramBot";
import { buildIndex, search, suggestions, type Kind } from "./search";
import { accessEmail, type EnvAccess } from "./access";
import { renderSearchPage } from "./searchPage";
import { computeSignals, renderSignalsPage } from "./signals";
import { isCodeName, publicContracts } from "./people";
import { checkContracts, tipoInferido, vatOf } from "./contractChecks";
import { handleMcp, renderMcpPage } from "./mcp";
import { loadJunta, saveJunta, syncJunta, dedupeJunta, JUNTA_COPY_MAX_FAILURES } from "./juntaSync";
import { configureSedeRelay, relayProblem, withSedeProbe } from "./egress";
import { Cortacircuitos, esTransitorio, mensajeDe, TRANSITORIO } from "./fallos";
import { porRepasar } from "./repaso";
import { enCuarentena, guardKv, hacerCopias } from "./respaldo";
import { agendaOf, loadOrdenes, pendingAgendas, syncOrdenes } from "./juntaOrdenes";
import { renderJuntaIndex, renderJuntaSession, renderJuntaYear } from "./juntaPages";
import { companySlug, buildCompanies, majorContracts, majorDone, unreadMajor, type JuntaMention } from "./companies";
import { SENALES, sessionDateIssues } from "./junta";
import { type Cambio, claveVersion, compararTextos, lineaAviso, porRevisar, siguienteVersion, ultimaHuella, type Vigilado } from "./cambios";
import { renderCambiosPage } from "./cambiosPage";
import { AFIRMACIONES_MAX_NEURONS, fechaIso, loadAfirmaciones, runAfirmaciones } from "./afirmaciones";
import { CRUCE_MAX_NEURONS, loadCruce, runCruce } from "./afirmacionesCruce";
import { DIJERON_FILTROS, dijeronPendientes, loadRevisiones, renderDijeronAdmin, renderDijeronPage, type Revisiones, vistas } from "./dijeron";
import { contadores, renderContadores } from "./contadores";
import { candidatas, CURIOSIDADES_FILTROS, curiosidadesPendientes, type Curiosidad, externa, publicada, KV_AVISOS, KV_EXTERNAS, KV_REVISION, loadExternas, loadRevisiones as loadCuriosidadesRevision, mensajeAviso, novedades, renderCuriosidadesAdmin, renderCuriosidadesPage } from "./curiosidades";
import { buildHechos } from "./hechos";
import { leidoHasta as licitacionesLeidas, licitaciones } from "./tenders";
import { alertText, checkHealth, shouldSend, signature, type Problem } from "./health";
import { REPO_URL } from "./version";
import { api as tgApi } from "./telegram";
import { renderTendersPage } from "./tenders";
import { OCR_MODEL, OCR_NEURONS, OCR_PAGES, scanPages, transcribe } from "./ocr";
import { loadNormaTexto, loadNormativa, syncNormativa, type BopRef } from "./normativa";
import { loadPublicNormativa } from "./normativaCurada";
import { normaHistory } from "./normaLinks";
import { boardUrls, bulletinUrls, companyUrls, latest, SITEMAP_NAMES, sitemapIndex, urlset, type SitemapUrl } from "./sitemap";
import { renderNormaPage, renderNormativaIndex } from "./normativaPages";
import { extractPdfPages } from "./extract";
import { renderHaciendaPage, type CuentasData, type HaciendaData } from "./hacienda";
import { hasVecinos, ownMinorStats, renderVecinosPage, vecinosJson, type VecinosContratos, type VecinosHacienda, type VecinosPresupuestos } from "./vecinos";
import { renderSociedadesPage, type BormeData, type FacturasData, type Mencion, type SociedadesData, type Transferencia } from "./sociedades";
import { loadSubvenciones, renderSubvencionesPage, syncSubvenciones } from "./subvenciones";
import { loadPrensa, PRENSA_MAX_FAILURES, renderPrensaPage, syncPrensa, type Publicacion } from "./prensa";
import { renderTransparencyPage, transparencyByYear, transparencySummary, type TransparencyInput } from "./transparency";
import { ASSET_VERSION, THEME_TOGGLE, esc, buildProcedures, notFoundPage, renderDeadlinesPage, renderBopPage, renderEntryPage, renderFiguresPage, renderPublicationsPage, renderProceduresPage, toDocs, entryTitle, dateValue, descriptiveTitle, truncate } from "./pages";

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
  // Model and prompt version that wrote the summary (absent for summaries made before 2026-11-29).
  ia?: AiProvenance;
  // Redos of a summary that failed or of a scan read with OCR, from the archived copy (max 3).
  rehecho?: number;
  // Tries of the OCR outside the Worker (Tesseract in GitHub Actions, tools/ocr/tablon.py) on a
  // scan the Worker's own OCR couldn't read (max 2).
  ocrExterno?: number;
  // Personal data found in the text, and when the council withdrew the notice (src/privacy.ts).
  privacidad?: Privacidad;
  // Last time the original was compared with the copy, and the changes found (src/cambios.ts).
  revisadoEn?: string;
  cambios?: Cambio[];
  // Attached when serving (from KV "bloqueos"), never stored with the entry.
  bloqueo?: Bloqueo;
};

export type Detalles = {
  datos: { etiqueta: string; valor: string }[];
  puntos: Punto[];
};

export type Punto = { numero: number; apartado?: string; texto: string; expediente?: string };

// A notice of the town in its provincial bulletin (Boletín Oficial de la Provincia).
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
  intentoEn?: string; // the last failed try
  // The bulletin's category of the notice (absent before 2023).
  metadato?: string;
  // Set once the archived copy was read for its numbers (ocr: the text came from a scan;
  // motor "tesseract": read in GitHub Actions, tools/ocr/bop.py, from the rendered pages).
  lectura?: { fecha: string; ocr: boolean; motor?: "tesseract" };
  // Attached when serving (from KV "bloqueos"), never stored with the notice.
  bloqueo?: Bloqueo;
};

export type Refs = { expedientes: string[]; resoluciones: string[] };

export type ArchiveRecord =
  | { estado: "guardado"; clave: string; bytes: number; sha256: string; guardadoEn: string }
  | { estado: "no disponible"; comprobadoEn: string };

type Env = EnvAccess & {
  TRANSPARENCIA_KV: KVNamespace;
  AI: Ai;
  ARCHIVE?: R2Bucket;
  ADMIN_TOKEN?: string;
  ASSETS: Fetcher;
  // The deployed version: part of the edge-cache key, so a deploy never serves old pages.
  CF_VERSION_METADATA?: { id: string };
  // Notifications (src/notify.ts): Email Routing binding, operator address (secret), sender.
  EMAIL?: SendEmail;
  NOTIFY_EMAIL?: string;
  NOTIFY_FROM?: string;
  // Resend API key (secret): when set, the operator's emails go through Resend, and the
  // neighbours' email alerts (src/emailAlertas.ts) are on. EMAIL_DAILY_LIMIT caps those a day.
  RESEND_API_KEY?: string;
  EMAIL_DAILY_LIMIT?: string;
  // Public address of this instance, for links built outside a request (scheduled runs).
  SITE_URL?: string;
  // Daily Workers AI limit for this instance (see aiBudgetAllows).
  AI_DAILY_NEURONS?: string;
  // A catch-up day (UTC date, YYYY-MM-DD): on that day only, the daily limit is AI_BOOST_NEURONS and
  // the backlogs that use AI take more per run (aiBoostToday). Any other day, nothing changes.
  AI_BOOST_DAY?: string;
  AI_BOOST_NEURONS?: string;
  // Telegram daily digest (src/telegram.ts); the channel is in the instance config.
  TELEGRAM_BOT_TOKEN?: string;
  // Read-only GitHub token for the health check of the workflows (workflowProblems): without it,
  // GitHub's API allows 60 requests an hour per IP, shared with everything else on Cloudflare's.
  GITHUB_TOKEN?: string;
  // Home relay for the e-office (src/egress.ts, tools/relay/relay.mjs): its tunnel URL and secret.
  SEDE_RELAY_URL?: string;
  SEDE_RELAY_TOKEN?: string;
  // Secret for the natural persons' codes (src/people.ts).
  PSEUDONYM_KEY?: string;
  // Token of the OCR workflow (.github/workflows/ocr-junta.yml): only /admin/junta/*.
  OCR_TOKEN?: string;
  // Callejero's /admin searches the press text with it (src/prensaTexto.ts): search only.
  PRENSA_TOKEN?: string;
};

const BOARD_URL = `${I.sede}/board/`;
// Kept for the figures and procedures; the board itself only lists recent notices.
const MAX_ENTRIES = 10000; // the oldest go past this: decades at the board's pace (about 1 KB each)
// One board run a day since 2026-12-17 (hourly before): room for a busy day.
const MAX_NEW_PER_RUN = 40;
// @cf/meta/llama-3-8b-instruct was retired on 2026-05-30 (HTTP 410), which made every summary fail.
// Entries whose summary failed are retried a few per run, so the backlog clears
// without blowing the Workers AI free daily allocation (10k neurons).
const RETRY_PER_RUN = 15;
// Entries summarised before key-information extraction existed are redone from their
// archived copy, a few per daily run (each costs ~300 neurons).
const REDO_PER_RUN = 12;
// Archived copies re-read for case-file and resolution numbers (no AI), per run.
const TEXT_SCAN_PER_RUN = 200;
const SUMMARY_FAILED = "Resumen no disponible por un error al procesar el documento.";
const SUMMARY_NO_TEXT = "Resumen no disponible: no se pudo leer el texto del documento.";
// The e-office shows "Página deshabilitada" instead of the notice: usually taken down once its
// procedure is over or replaced by a newer notice. It will not come back, so it is not retried.
const SUMMARY_WITHDRAWN = "Resumen no disponible: el Ayuntamiento retiró el documento de su sede antes de que se pudiera leer.";
// After this many failed attempts an entry stops being retried.
const MAX_ATTEMPTS = 3;
// Each document costs up to 2 outgoing requests (preview page + file): e-office requests per run.
const DOCUMENTS_PER_RUN = 80;
const FULL_RUN_CRON = "0 6 * * *";
// Larger files are streamed straight to R2 instead of being held in memory.
const MAX_BUFFERED_BYTES = 40 * 1024 * 1024;
const USER_AGENT = `Mozilla/5.0 (compatible; TransparenciaCiudadana/1.0; +${I.sitio}/)`;

// Public pages are answered from the edge cache, so traffic (or a bot flood) costs
// almost no KV or R2 reads. The cache key drops the query string, which none of these
// pages use, so random ?x= parameters can't bypass it.
const CACHEABLE = /^\/(|\d{4}|expedientes\/\d{1,6}-\d{4}|mandatos|mandatos\/\d{4}-\d{4}|alcaldes\/[a-z0-9-]+|normativa|normativa\/[a-z0-9-]+|sitemap\.xml|sitemaps\/[a-z]+\.xml|publicaciones|empresas|empresas\/[a-z0-9-]+|contratos|pleno|pleno\/[\w-]+|api\/plenos|junta-de-gobierno|junta-de-gobierno\/[\w-]+|api\/junta|metodo|quienes-somos|datos|datos\/manifiesto\.json|feeds|feeds\/[a-z]+\.(?:xml|json)|og\/.+\.png|api\/contratos|procedimientos|plazos|presupuesto(?:\/\d{4}|\/anexos)?|fiestas|transparencia|prensa|cambios|dijeron-hicieron|subvenciones|dinero|ayuntamiento|en-cifras|deuda-y-pagos|vecinos|api\/vecinos|sociedades-municipales|cifras|p\/.+|bop\/.+|api\/entries|api\/bop|feed\.xml|atom\.xml|archivo\/.+)$/;

async function cachedFetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  configureSedeRelay(env);
  const url = new URL(request.url);
  // A locked archive copy is answered before the cache, so a removal applies at once.
  if (url.pathname.startsWith("/archivo/")) {
    const withheld = await withheldJuntaCopy(env, url);
    if (withheld) return withheld;
    const locked = await lockedArchiveResponse(env, url);
    if (locked) return locked;
  }
  // Development (wrangler dev has no version metadata) always renders fresh.
  const version = env.CF_VERSION_METADATA?.id;
  const cacheable = Boolean(version) && request.method === "GET" && !request.headers.has("range") && CACHEABLE.test(url.pathname);
  if (!cacheable) return withCaseLinks(await route(request, env, ctx), env, url);
  // The lock version is in the key: after a removal or a restore, pages render afresh.
  const locks = (await loadLockState(env.TRANSPARENCIA_KV)).v;
  // Query strings are left out of the key, except the filters of the motions list (only those
  // three, so other parameters cannot fill the cache with copies).
  const filters = url.pathname === "/pleno/mociones" ? ["mandato", "grupo", "resultado"].map((k) => `&${k}=${encodeURIComponent(url.searchParams.get(k) ?? "")}`).join("") : "";
  const key = new Request(`${url.origin}${url.pathname}?v=${version}&l=${locks}${filters}${isV2() ? "" : "&ui=v1"}`, { method: "GET" });
  const hit = await caches.default.match(key);
  if (hit) return hit;
  const response = await withCaseLinks(await route(request, env, ctx), env, url);
  if (response.status === 200) ctx.waitUntil(caches.default.put(key, response.clone()));
  return response;
}

// Pages that show case-file numbers: each number cited by two or more documents links to its
// /expedientes page (src/casePage.ts). Done here, once, rather than in every template.
const CASE_LINKED = /^\/(?:junta-de-gobierno\/[\w-]+|pleno\/[\w-]+|p\/.+|bop\/.+|empresas\/[a-z0-9-]+|procedimientos)$/;
let caseCache: { docs: unknown; index: ReturnType<typeof caseFiles>; linkable: Set<string> } | null = null;
async function caseIndex(env: Env, origin: string) {
  const docs = await searchIndex(env, origin);
  if (caseCache?.docs !== docs) {
    const index = caseFiles(docs);
    caseCache = { docs, index, linkable: linkableCaseFiles(index) };
  }
  return caseCache;
}
async function withCaseLinks(response: Response, env: Env, url: URL): Promise<Response> {
  if (response.status !== 200 || !CASE_LINKED.test(url.pathname) || !(response.headers.get("content-type") ?? "").startsWith("text/html")) return response;
  const { linkable } = await caseIndex(env, url.origin);
  return new Response(linkCaseFiles(await response.text(), linkable), response);
}

async function route(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    const htmlPage = (html: string, status = 200) =>
      withSecurityHeaders(
        new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8" } }),
        "public, max-age=300, s-maxage=900, stale-while-revalidate=600"
      );

    // Budget pages: the data is bundled (instancias/<slug>/presupuesto.json, see tools/conprel); only
    // the transparency summary reads contracts and minutes.
    const budgetMatch = url.pathname.match(/^\/presupuesto(?:\/(\d{4}))?\/?$/);
    if (I.bdns && (url.pathname === "/subvenciones" || url.pathname === "/subvenciones/")) {
      return htmlPage(renderSubvencionesPage(url.origin, await loadSubvenciones(env.TRANSPARENCIA_KV)));
    }

    // /ayuntamiento and /en-cifras: the council and the data sections at a glance (v2 design only).
    if (url.pathname === "/ayuntamiento" || url.pathname === "/ayuntamiento/") {
      if (!isV2()) return withSecurityHeaders(Response.redirect(`${url.origin}/${I.actasPleno ? "pleno" : "publicaciones"}`, 302), "no-store");
      const [entries, sessions, junta, normativa] = await Promise.all([loadPublicEntries(env), I.actasPleno ? loadSessions(env.TRANSPARENCIA_KV) : Promise.resolve([]), I.actasJunta ? loadJunta(env.TRANSPARENCIA_KV) : Promise.resolve([]), loadPublicNormativa(env.TRANSPARENCIA_KV)]);
      return htmlPage(renderAyuntamientoPage(url.origin, { entries, sessions: dedupe(sessions), junta: dedupeJunta(junta), normas: normativa.normas }));
    }
    if (url.pathname === "/en-cifras" || url.pathname === "/en-cifras/") {
      if (!isV2()) return withSecurityHeaders(Response.redirect(`${url.origin}/cifras`, 302), "no-store");
      const [entries, bop, sessions, contracts] = await Promise.all([loadPublicEntries(env), loadPublicBop(env), I.actasPleno ? loadSessions(env.TRANSPARENCIA_KV) : Promise.resolve([]), loadPublicContracts(env)]);
      return htmlPage(renderDatosPage(url.origin, { budget: budgetData as unknown as BudgetData, sessions: dedupe(sessions), contracts, docs: toDocs(entries, bop) }));
    }

    // /dinero: the money section at a glance (src/dineroPage.ts), in the v2 design only.
    if (url.pathname === "/dinero" || url.pathname === "/dinero/") {
      if (!isV2()) return withSecurityHeaders(Response.redirect(`${url.origin}/presupuesto`, 302), "no-store");
      const [contracts, subvenciones] = await Promise.all([loadPublicContracts(env), I.bdns ? loadSubvenciones(env.TRANSPARENCIA_KV) : Promise.resolve(null)]);
      return htmlPage(renderDineroPage(url.origin, { budget: budgetData as unknown as BudgetData, hacienda: haciendaData as unknown as HaciendaData, contracts, subvenciones }));
    }

    if (url.pathname === "/deuda-y-pagos" || url.pathname === "/deuda-y-pagos/") {
      return htmlPage(renderHaciendaPage(url.origin, haciendaData as unknown as HaciendaData, budgetData as unknown as BudgetData, cuentasData as unknown as CuentasData));
    }

    // /vecinos (src/vecinos.ts): the council next to the towns it compares itself with. Their
    // figures are bundled (instancias/<slug>/vecinos/); the council's own minor contracts come
    // from its sede, as they are not on the Plataforma de Contratación.
    if (hasVecinos(vecinosPresupuestos as unknown as VecinosPresupuestos) && (url.pathname === "/vecinos" || url.pathname === "/vecinos/" || url.pathname === "/api/vecinos")) {
      const p = vecinosPresupuestos as unknown as VecinosPresupuestos;
      const h = vecinosHacienda as unknown as VecinosHacienda;
      const c = vecinosContratos as unknown as VecinosContratos;
      if (url.pathname === "/api/vecinos") return withSecurityHeaders(jsonResponse(vecinosJson(p, h, c)), "public, max-age=3600");
      const programas = (budgetData as unknown as BudgetData).programas;
      return htmlPage(renderVecinosPage(url.origin, { presupuestos: p, hacienda: h, contratos: c, programas, propiosMenores: ownMinorStats(await loadPublicContracts(env)), hoy: madridToday() }));
    }

    // /sociedades-municipales: the council's companies (src/sociedades.ts), with the minutes that name them.
    if (url.pathname === "/sociedades-municipales" || url.pathname === "/sociedades-municipales/") {
      return htmlPage(renderSociedadesPage(url.origin, sociedadesData as unknown as SociedadesData, await minutesItems(env), bormeData as unknown as BormeData, companyTransfers(), facturasSociedades as unknown as FacturasData));
    }

    if (I.prensa && (url.pathname === "/dijeron-hicieron" || url.pathname === "/dijeron-hicieron/")) {
      const { list, cobertura } = await dijeronVistas(env);
      return htmlPage(renderDijeronPage(url.origin, list, cobertura));
    }

    // /curiosidades (src/curiosidades.ts): only what the operator published; not edge-cached, so a
    // publication shows at once. The counters on top (src/contadores.ts) are computed from the
    // contracts, the Pleno and the board, and the Ministry's files.
    if (url.pathname === "/curiosidades" || url.pathname === "/curiosidades/") {
      const [revisiones, contratos, sesiones, anuncios] = await Promise.all([
        loadCuriosidadesRevision(env.TRANSPARENCIA_KV),
        loadPublicContracts(env),
        I.actasPleno ? loadSessions(env.TRANSPARENCIA_KV).then(dedupe) : Promise.resolve([]),
        loadPublicEntries(env)
      ]);
      const hoy = madridToday();
      const budget = budgetData as unknown as BudgetData;
      const poblacion = Object.keys(budget.años).sort().reverse().map((y) => budget.años[y].poblacion).find((n) => n > 0) ?? null;
      const lista = contadores({ contratos, sesiones, anuncios, cuentas: cuentasData as unknown as CuentasData, hacienda: haciendaData as unknown as HaciendaData, poblacion, hoy });
      return htmlPage(renderCuriosidadesPage(url.origin, revisiones, renderContadores(lista, hoy)));
    }

    if (url.pathname === "/cambios" || url.pathname === "/cambios/") {
      return htmlPage(renderCambiosPage(url.origin, await loadPublicEntries(env), I.prensa ? (await loadPrensa(env.TRANSPARENCIA_KV)).publicaciones : []));
    }

    if (I.prensa && (url.pathname === "/prensa" || url.pathname === "/prensa/")) {
      return htmlPage(renderPrensaPage(url.origin, await loadPrensa(env.TRANSPARENCIA_KV)));
    }

    if (url.pathname === "/transparencia" || url.pathname === "/transparencia/") {
      return htmlPage(renderTransparencyPage(url.origin, await transparencyInput(env)));
    }

    if (url.pathname === "/fiestas" || url.pathname === "/fiestas/") {
      return htmlPage(renderFiestasPage(url.origin, budgetData as unknown as BudgetData, await loadPublicContracts(env), await companyLookup(env)));
    }

    // The annexes moved to the year pages.
    if (url.pathname === "/presupuesto/anexos" || url.pathname === "/presupuesto/anexos/") {
      return withSecurityHeaders(Response.redirect(`${url.origin}/${lastAnnexYear() ?? ""}${lastAnnexYear() ? "#personal" : ""}`, 301), "public, max-age=86400");
    }

    // /empresas/licitaciones: tenders from the Plataforma de Contratación (src/tenders.ts).
    if (url.pathname === "/empresas/licitaciones") {
      return htmlPage(renderTendersPage(url.origin, await loadPublicContracts(env)));
    }

    // /contratos: how the minor contracts are made (src/contractsPage.ts).
    if (url.pathname === "/contratos" && I.contratosMenores) {
      const [contracts, cases, junta] = await Promise.all([loadPublicContracts(env), caseIndex(env, url.origin), I.actasJunta ? loadJunta(env.TRANSPARENCIA_KV) : Promise.resolve(null)]);
      return htmlPage(renderContractsPage(url.origin, contracts, { linkable: cases.linkable, junta: junta ? juntaCounts(junta) : undefined }));
    }

    // /empresas/senales: patterns in the minor contracts (src/signals.ts).
    if (url.pathname === "/empresas/senales") {
      return htmlPage(renderSignalsPage(url.origin, computeSignals(await loadPublicContracts(env))));
    }

    // /empresas and /empresas/<slug>: companies and their minor contracts (src/companies.ts).
    const companyMatch = url.pathname.match(/^\/empresas(?:\/([a-z0-9-]+))?\/?$/);
    if (companyMatch && I.contratosMenores) {
      const contracts = await loadPublicContracts(env);
      // A spelling joined to another (src/companies.ts, joinKeys): its old URL moves there.
      const moved = companyMatch[1] ? companyRedirect(contracts, companyMatch[1]) : null;
      if (moved) return withSecurityHeaders(Response.redirect(`${url.origin}/empresas/${moved}`, 301), "public, max-age=3600");
      const html = companyMatch[1] ? renderCompanyPage(url.origin, contracts, companyMatch[1], I.actasJunta ? juntaMentions(await loadJunta(env.TRANSPARENCIA_KV), companyMatch[1]) : []) : renderCompaniesPage(url.origin, contracts, unreadMajor(JSON.parse((await env.TRANSPARENCIA_KV.get("mayoresNuevos")) ?? "null")));
      return html ? htmlPage(html) : htmlPage(notFoundPage(url.origin, `${url.origin}/empresas`), 404);
    }

    // /expedientes/<n>-<year>: every document that cites one case file (src/casePage.ts).
    const caseMatch = url.pathname.match(/^\/expedientes\/(\d{1,6}-\d{4})\/?$/);
    if (caseMatch) {
      const html = renderCaseFilePage(url.origin, caseMatch[1], (await caseIndex(env, url.origin)).index);
      return html ? htmlPage(html) : htmlPage(notFoundPage(url.origin, `${url.origin}/procedimientos`), 404);
    }

    // /<year>: one page per year with every source (src/yearPage.ts).
    const yearMatch = url.pathname.match(/^\/(\d{4})\/?$/);
    if (yearMatch) {
      const [entries, bop, sessions, contracts] = await Promise.all([loadPublicEntries(env), loadPublicBop(env), loadSessions(env.TRANSPARENCIA_KV), loadPublicContracts(env)]);
      const html = renderYearPage(url.origin, yearMatch[1], { budget: budgetData as unknown as BudgetData, sessions: dedupe(sessions), contracts, docs: toDocs(entries, bop) });
      return html ? htmlPage(html) : htmlPage(notFoundPage(url.origin, `${url.origin}/`), 404);
    }

    // /mandatos, /mandatos/<desde-hasta> and /alcaldes/<slug>: the year page over a council
    // term or a mayor's time in office (src/termPages.ts).
    const termMatch = url.pathname.match(/^\/(?:mandatos(?:\/(\d{4}-\d{4}))?|alcaldes\/([a-z0-9-]+))\/?$/);
    if (termMatch) {
      const [entries, bop, sessions, contracts] = await Promise.all([loadPublicEntries(env), loadPublicBop(env), loadSessions(env.TRANSPARENCIA_KV), loadPublicContracts(env)]);
      const yctx = { budget: budgetData as unknown as BudgetData, sessions: dedupe(sessions), contracts, docs: toDocs(entries, bop) };
      const html = termMatch[1] ? renderTermPage(url.origin, termMatch[1], yctx) : termMatch[2] ? renderMayorPage(url.origin, termMatch[2], yctx) : renderTermsIndex(url.origin, yctx);
      return html ? htmlPage(html) : htmlPage(notFoundPage(url.origin, `${url.origin}/mandatos`), 404);
    }

    if (budgetMatch) {
      const html = renderBudgetPage(url.origin, budgetData as unknown as BudgetData, budgetMatch[1], transparencySummary(await transparencyInput(env)));
      return html ? htmlPage(html) : htmlPage(notFoundPage(url.origin, `${url.origin}/presupuesto`), 404);
    }

    if (url.pathname === "/" || url.pathname === "/index.html") {
      const [entries, bop, sessions, contracts, normativa] = await Promise.all([loadPublicEntries(env), loadPublicBop(env), loadSessions(env.TRANSPARENCIA_KV), loadPublicContracts(env), loadPublicNormativa(env.TRANSPARENCIA_KV)]);
      return htmlPage(renderToday(url.origin, entries, bop, dedupe(sessions), contracts, normativa.normas));
    }

    if (url.pathname === "/publicaciones" || url.pathname === "/procedimientos" || url.pathname === "/plazos" || url.pathname === "/cifras" || url.pathname.startsWith("/p/") || url.pathname.startsWith("/bop/")) {
      const [entries, bop] = await Promise.all([loadPublicEntries(env), loadPublicBop(env)]);
      const docs = toDocs(entries, bop);
      const procedures = buildProcedures(docs);
      if (url.pathname === "/publicaciones") return htmlPage(renderPublicationsPage(url.origin, entries, bop, procedures));
      if (url.pathname === "/plazos") return htmlPage(renderDeadlinesPage(url.origin, entries));
      if (url.pathname === "/procedimientos") return htmlPage(renderProceduresPage(url.origin, procedures, docs));
      if (url.pathname === "/cifras") return htmlPage(renderFiguresPage(url.origin, entries, bop, procedures));
      const { normas } = await loadPublicNormativa(env.TRANSPARENCIA_KV);
      if (url.pathname.startsWith("/p/")) {
        const id = decodeURIComponent(url.pathname.slice(3));
        const entry = entries.find((item) => item.id === id) ?? null;
        return htmlPage(renderEntryPage(url.origin, entry, entries, bop, procedures, normas), entry ? 200 : 404);
      }
      const cve = url.pathname.slice(5).toUpperCase();
      const notice = bop.find((item) => item.cve === cve) ?? null;
      return htmlPage(notice ? renderBopPage(url.origin, notice, procedures, normas) : notFoundPage(url.origin, `${url.origin}/`), notice ? 200 : 404);
    }

    if (url.pathname === "/admin/run") {
      if (request.method !== "POST") {
        return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      }
      if (!(await isAuthorized(request, env))) {
        return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      }
      const status = await runMonitor(env);
      await runNotifications(env);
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
      const response = jsonResponse((await loadPublicBop(env)).map((notice) => toPublicBop(notice, url.origin)));
      return withSecurityHeaders(response, "public, max-age=300, s-maxage=900, stale-while-revalidate=600");
    }

    if (url.pathname === "/admin/plenos") {
      if (request.method !== "POST") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      if (!(await isAuthorized(request, env))) return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      // ?forzar: list the whole category even if its document count is unchanged.
      return withSecurityHeaders(jsonResponse(await runPlenosSync(env, { force: url.searchParams.has("forzar") })), "no-store");
    }

    if (url.pathname === "/admin/junta") {
      if (request.method !== "POST") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      if (!(await isAuthorized(request, env))) return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      if (!I.actasJunta) return withSecurityHeaders(new Response("Not found", { status: 404 }), "no-store");
      return withSecurityHeaders(jsonResponse(await runJuntaSync(env, { force: url.searchParams.has("forzar") })), "no-store");
    }

    if (url.pathname === "/admin/contratos-mayores") {
      if (request.method !== "POST") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      if (!(await isAuthorized(request, env))) return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      return withSecurityHeaders(jsonResponse(await detectMajorContracts(env)), "no-store");
    }

    if (url.pathname === "/admin/anexos") {
      if (request.method !== "POST") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      if (!(await isAuthorized(request, env))) return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      return withSecurityHeaders(jsonResponse(await archiveAnnexes(env)), "no-store");
    }

    if (url.pathname === "/mcp") {
      if (request.method === "GET" && (request.headers.get("accept") ?? "").includes("text/html")) return htmlPage(renderMcpPage(url.origin));
      return handleMcp(request, {
        origin: url.origin,
        search: async (q, kind, limit) => search(await searchIndex(env, url.origin), q, { kind, limit }),
        contracts: () => loadPublicContracts(env),
        normas: async () => (await loadPublicNormativa(env.TRANSPARENCIA_KV)).normas,
        normaText: (id) => loadNormaTexto(env.TRANSPARENCIA_KV, id),
        sessions: async () => dedupe(await loadSessions(env.TRANSPARENCIA_KV)),
        feed: () => loadFeedItems(env, url.origin),
        junta: async () => (I.actasJunta ? dedupeJunta(await loadJunta(env.TRANSPARENCIA_KV)) : []),
        budget: budgetData as unknown as BudgetData
      });
    }

    if (url.pathname === "/telegram/webhook" && request.method === "POST") {
      const find = async (q: string) => search(await searchIndex(env, url.origin), q, { limit: 8 });
      return withSecurityHeaders(await handleTelegramWebhook(request, env, url.origin, () => loadFeedItems(env, url.origin), find), "no-store");
    }

    // Suggestions for the search box in the top bar (public/v2.js): the best few hits of each kind,
    // grouped, with where the query words fall in each title.
    if (url.pathname === "/api/sugerencias") {
      const q = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
      const results = q.length >= 2 ? search(await searchIndex(env, url.origin), q, { limit: 60 }) : null;
      return withSecurityHeaders(jsonResponse(suggestions(q, results, url.origin)), "public, max-age=300");
    }

    if (url.pathname === "/buscar" || url.pathname === "/api/buscar") {
      const q = (url.searchParams.get("q") ?? "").trim();
      const tipo = url.searchParams.get("tipo");
      const kind = (["norma", "anuncio", "pleno", "junta", "contrato", "empresa"] as const).find((k) => k === tipo) ?? null;
      const results = q ? search(await searchIndex(env, url.origin), q, { kind: kind ?? undefined, limit: kind ? 100 : 200 }) : null;
      if (url.pathname === "/api/buscar") {
        const hits = (results?.hits ?? []).map(({ score: _s, ...h }) => ({ ...h, url: new URL(h.url, url.origin).toString() }));
        return withSecurityHeaders(jsonResponse({ q, total: results?.total ?? 0, porTipo: results?.counts ?? {}, resultados: hits }), "public, max-age=300");
      }
      return htmlPage(renderSearchPage(url.origin, results, kind as Kind | null));
    }

    // OCR of scanned Junta minutes (.github/workflows/ocr-junta.yml): the list of scans, and their text.
    // Scanned regulations read outside the Worker (tools/ocr/normativa.py, Tesseract): the list of
    // those with pages left, and their text page by page. The text takes the place of the AI's
    // (normativaSync.ocr), and the next daily run (NORMATIVA_CRON) builds the regulation from it.
    if (url.pathname === "/admin/normativa/escaneadas" || url.pathname === "/admin/normativa/texto") {
      if (!(await isAuthorized(request, env)) && !(await hasToken(request, env.OCR_TOKEN))) return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      const kv = env.TRANSPARENCIA_KV;
      const state = (JSON.parse((await kv.get("normativaSync")) ?? "{}") ?? {}) as { ocr?: Record<string, { textos: string[]; total: number }> };
      const pending = Object.entries(state.ocr ?? {}).filter(([, p]) => p.textos.length < p.total);
      if (url.pathname === "/admin/normativa/escaneadas") {
        const normas = await loadNormativa(kv);
        return withSecurityHeaders(
          jsonResponse(
            // Every scan is archived at normativa/<id>.pdf, also one joined to another publication.
            pending.map(([id, p]) => {
              const n = normas.find((x) => x.id === id) ?? normas.find((x) => (x.publicaciones ?? []).some((q) => q.enlace.includes(id)));
              return { id, titulo: n?.titulo ?? id, copia: `/archivo/normativa/${id}.pdf`, paginas: p.total, leidas: p.textos.length };
            })
          ),
          "no-store"
        );
      }
      if (request.method !== "POST") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      const body = (await request.json().catch(() => null)) as { id?: string; paginas?: unknown } | null;
      const pages = Array.isArray(body?.paginas) && body.paginas.length <= 400 && body.paginas.every((t) => typeof t === "string") ? (body.paginas as string[]) : null;
      if (!body?.id || !/^[0-9a-f-]{36}$/.test(body.id) || !pages?.length || pages.join("").replace(/\s+/g, "").length < 200 || pages.join("").length > 3_000_000) {
        return withSecurityHeaders(new Response("Bad request", { status: 400 }), "no-store");
      }
      if (!pending.some(([id]) => id === body.id)) return withSecurityHeaders(new Response("Not waiting for OCR", { status: 404 }), "no-store");
      // Every page from this reading, so a document is not half AI and half Tesseract.
      state.ocr![body.id] = { textos: pages, total: pages.length };
      await kv.put("normativaSync", JSON.stringify(state));
      return withSecurityHeaders(jsonResponse({ id: body.id, paginas: pages.length, publica: "en la próxima pasada (cada día, 5:40 hora de Madrid en invierno)" }), "no-store");
    }

    if (url.pathname === "/admin/junta/escaneadas" || url.pathname === "/admin/junta/texto") {
      if (!(await isAuthorized(request, env)) && !(await hasToken(request, env.OCR_TOKEN))) return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      if (url.pathname === "/admin/junta/escaneadas") {
        const scans = (await loadJunta(env.TRANSPARENCIA_KV)).filter((s) => s.escaneada && !s.ocr);
        return withSecurityHeaders(jsonResponse(scans.map((s) => ({ id: s.id, enlace: s.enlace, fecha: s.fecha }))), "no-store");
      }
      if (request.method !== "POST") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      const body = (await request.json().catch(() => null)) as { id?: string; texto?: string } | null;
      if (!body?.id || !/^[0-9a-f-]{36}$/.test(body.id) || !body.texto || body.texto.length < 200) return withSecurityHeaders(new Response("Bad request", { status: 400 }), "no-store");
      const sessions = await loadJunta(env.TRANSPARENCIA_KV, true);
      const s = sessions.find((x) => x.id === body.id);
      if (!s) return withSecurityHeaders(new Response("Unknown session", { status: 404 }), "no-store");
      await env.TRANSPARENCIA_KV.put(`junta-ocr/${s.id}`, body.texto.slice(0, 3_000_000));
      const { parseJunta } = await import("./junta");
      Object.assign(s, parseJunta(body.texto, s.id, s.titulo, await personNames(env)), { ocr: true });
      await saveJunta(env.TRANSPARENCIA_KV, sessions);
      return withSecurityHeaders(jsonResponse({ id: s.id, fecha: s.fecha, puntos: s.puntos.length, escaneada: s.escaneada }), "no-store");
    }

    // The text of the council's newspaper and Feria magazines (src/prensaTexto.ts): read page by
    // page in GitHub Actions (tools/ocr/prensa.py) and posted here; searched only by an
    // authorised caller (callejero.gines.city's review queue, with PRENSA_TOKEN). Never public.
    if (url.pathname === "/admin/prensa/sin-texto" || url.pathname === "/admin/prensa/texto" || url.pathname === "/admin/prensa/buscar") {
      const admin = await isAuthorized(request, env);
      const lector = admin || (await hasToken(request, env.OCR_TOKEN));
      const buscador = lector || (await hasToken(request, env.PRENSA_TOKEN));
      if (!(url.pathname === "/admin/prensa/buscar" ? buscador : lector) || !I.prensa)
        return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      const { sinTexto, guardarTexto, buscarPrensa, buscarVarias } = await import("./prensaTexto");
      const state = await loadPrensa(env.TRANSPARENCIA_KV);
      if (url.pathname === "/admin/prensa/sin-texto")
        return withSecurityHeaders(jsonResponse((await sinTexto(env.TRANSPARENCIA_KV, state)).map((p) => ({ id: p.id, titulo: p.titulo, archivo: `/archivo/prensa/${p.id}.pdf`, origen: p.origen }))), "no-store");
      if (url.pathname === "/admin/prensa/buscar" && request.method === "POST") {
        const body = (await request.json().catch(() => null)) as { consultas?: Record<string, unknown> } | null;
        const consultas = Object.fromEntries(Object.entries(body?.consultas ?? {}).slice(0, 400)
          .filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k.slice(0, 120), (v as unknown[]).filter((f): f is string => typeof f === "string").slice(0, 12)]));
        return withSecurityHeaders(jsonResponse(await buscarVarias(env.TRANSPARENCIA_KV, state, url.origin, consultas)), "no-store");
      }
      if (url.pathname === "/admin/prensa/buscar") {
        const frases = url.searchParams.getAll("f").slice(0, 12);
        return withSecurityHeaders(jsonResponse(await buscarPrensa(env.TRANSPARENCIA_KV, state, url.origin, frases)), "no-store");
      }
      if (request.method !== "POST") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      const body = (await request.json().catch(() => null)) as { id?: string; paginas?: unknown; ocr?: number } | null;
      const pub = state.publicaciones.find((p) => p.id === body?.id);
      if (!pub || !Array.isArray(body?.paginas) || !body.paginas.length || !body.paginas.every((x) => typeof x === "string"))
        return withSecurityHeaders(new Response("Bad request", { status: 400 }), "no-store");
      const t = await guardarTexto(env.TRANSPARENCIA_KV, pub.id, body.paginas as string[], Number(body.ocr) || 0);
      return withSecurityHeaders(jsonResponse({ id: t.id, paginas: t.paginas.length, ocr: t.ocr, caracteres: t.paginas.reduce((n, x) => n + x.length, 0) }), "no-store");
    }

    // Scanned board notices the Worker's OCR couldn't read: Tesseract reads them in GitHub
    // Actions (tools/ocr/tablon.py) and posts the text here, which is summarised like any notice.
    if (url.pathname === "/admin/tablon/escaneados" || url.pathname === "/admin/tablon/texto") {
      if (!(await isAuthorized(request, env)) && !(await hasToken(request, env.OCR_TOKEN))) return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      const unread = (e: BoardEntry) => e.resumen === SUMMARY_NO_TEXT && !needsRedo(e) && e.archivo?.estado !== "no disponible" && (e.ocrExterno ?? 0) < 2;
      if (url.pathname === "/admin/tablon/escaneados") {
        const entries = await loadEntries(env);
        // The site's own copy when there is one: the council often withdraws a notice once it has expired.
        return withSecurityHeaders(jsonResponse(entries.filter(unread).map((e) => ({ id: e.id, enlace: e.link, fecha: e.fechaPublicacion, copia: e.archivo?.estado === "guardado" ? `/archivo/${e.archivo.clave.replace(/^documentos\//, "")}` : null }))), "no-store");
      }
      if (request.method !== "POST") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      const body = (await request.json().catch(() => null)) as { id?: string; texto?: string; paginas?: number } | null;
      if (!body?.id || !body.texto) return withSecurityHeaders(new Response("Bad request", { status: 400 }), "no-store");
      const entries = await loadEntries(env);
      const entry = entries.find((e) => e.id === body.id);
      if (!entry || !unread(entry)) return withSecurityHeaders(new Response("Unknown or already read", { status: 404 }), "no-store");
      const tries = entry.ocrExterno ?? 0;
      entry.ocrExterno = tries + 1;
      const text = body.texto.slice(0, 200_000);
      let result: { leido: boolean; error?: string | null } = { leido: false, error: "OCR read no usable text" };
      if (text.replace(/\s+/g, " ").trim().length >= 80) {
        const { resumen, titulo, detalles, ia, error } = await summarizeText(env, text, entry.procedimiento);
        if (!error) {
          entry.resumen = resumen;
          if (titulo) entry.titulo = titulo;
          if (detalles) entry.detalles = detalles;
          if (ia) entry.ia = { ...ia, ocr: { modelo: "Tesseract (spa)", paginas: Math.max(1, Math.min(body.paginas ?? 1, 99)) } };
          setRefs(entry, findReferences(text));
          setPrivacy(entry, detectPersonalData(text, privacyContext(entry)));
          delete entry.ocrExterno;
        }
        result = { leido: !error, error };
        // No AI left today is not a failed reading: Tesseract tries it again next night.
        if (error === AI_BUDGET_ERROR) entry.ocrExterno = tries;
      }
      await saveEntries(env, entries);
      return withSecurityHeaders(jsonResponse({ id: entry.id, ...result }), "no-store");
    }

    // BOP notices whose PDF gave no case-file or resolution number: most have no usable text
    // layer (2023: a Type 3 font with no Unicode map; since 2024 the body is drawn as outlines).
    // Tesseract reads the rendered pages in GitHub Actions (tools/ocr/bop.py) and posts the text
    // here; only the numbers are kept, never the text (notices name people).
    if (url.pathname === "/admin/bop/sin-numeros" || url.pathname === "/admin/bop/texto") {
      if (!(await isAuthorized(request, env)) && !(await hasToken(request, env.OCR_TOKEN))) return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      if (url.pathname === "/admin/bop/sin-numeros") {
        const notices = await loadBop(env);
        return withSecurityHeaders(jsonResponse(bopSinNumeros(notices).map((n) => ({ cve: n.cve, fecha: n.fecha, copia: `/archivo/${(n.archivo as { clave: string }).clave}` }))), "no-store");
      }
      if (request.method !== "POST") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      const body = (await request.json().catch(() => null)) as { cve?: string; texto?: string } | null;
      if (!body?.cve || typeof body.texto !== "string") return withSecurityHeaders(new Response("Bad request", { status: 400 }), "no-store");
      const notices = await loadBop(env);
      const notice = bopSinNumeros(notices).find((n) => n.cve === body.cve);
      if (!notice) return withSecurityHeaders(new Response("Unknown or already read", { status: 404 }), "no-store");
      const refs = findReferences(body.texto.slice(0, 200_000));
      setRefs(notice, refs);
      // Read once: Tesseract gives the same text again, so a notice with no numbers is not retried.
      notice.lectura = { fecha: new Date().toISOString(), ocr: true, motor: "tesseract" };
      await env.TRANSPARENCIA_KV.put("bop", JSON.stringify(notices));
      return withSecurityHeaders(jsonResponse({ cve: notice.cve, expedientes: refs.expedientes.length, resoluciones: refs.resoluciones.length }), "no-store");
    }

    // Operator alerts: a one-time link that ties this person's Telegram chat to the alerts, and
    // the health check on demand (?enviar=1 also sends the alert, as the daily run does).
    if (url.pathname === "/admin/telegram/vincular" || url.pathname === "/admin/salud") {
      if (!(await isAuthorized(request, env))) return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      if (url.pathname === "/admin/salud") {
        if (url.searchParams.get("enviar") === "1") return withSecurityHeaders(jsonResponse(await runHealthCheck(env)), "no-store");
        return withSecurityHeaders(jsonResponse({ problemas: await healthProblems(env) }), "no-store");
      }
      if (request.method !== "POST") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      if (!env.TELEGRAM_BOT_TOKEN) return withSecurityHeaders(jsonResponse({ error: "Telegram no está configurado" }, 400), "no-store");
      const code = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => "ABCDEFGHJKMNPQRSTVWXYZabcdefghjkmnpqrstvwxyz23456789"[b % 52]).join("");
      await env.TRANSPARENCIA_KV.put("telegramAdminCode", code, { expirationTtl: 900 });
      const bot = (await tgApi(env, "getMe", {})) as { username: string };
      return withSecurityHeaders(jsonResponse({ enlace: `https://t.me/${bot.username}?start=adm_${code}`, caduca: "15 minutos" }), "no-store");
    }

    if (url.pathname === "/admin/telegram/configurar") {
      if (request.method !== "POST") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      if (!(await isAuthorized(request, env))) return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      return withSecurityHeaders(jsonResponse(await setupTelegram(env, url.origin, true)), "no-store");
    }

    if (url.pathname === "/admin/telegram/probar" || url.pathname === "/admin/telegram/enviar") {
      if (request.method !== "POST") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      if (!(await isAuthorized(request, env))) return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      if (url.pathname.endsWith("/probar")) return withSecurityHeaders(jsonResponse(await testTelegram(env)), "no-store");
      // Posts the digest now (what is queued since the last one), without waiting for 08:00.
      const origin = (env.SITE_URL ?? I.sitio).replace(/\/$/, "");
      const [entries, bop, contracts] = await Promise.all([loadPublicEntries(env), loadPublicBop(env), loadPublicContracts(env)]);
      return withSecurityHeaders(jsonResponse(await runTelegram(env, origin, itemsFrom(origin, entries, bop, contracts), { force: true })), "no-store");
    }

    // POST /admin/pausar {cron, horas}: hold a cron (horas null: until resumed; 0: resume now).
    if (url.pathname === "/admin/pausar") {
      if (request.method !== "POST") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      if (!(await isAuthorized(request, env))) return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      const body = (await request.json().catch(() => null)) as { cron?: string; horas?: number | null; motivo?: string } | null;
      const hours = body?.horas === null ? null : Number(body?.horas);
      if (!body?.cron || !SCHEDULE().some((j) => j.cron === body.cron) || (hours !== null && !(Number.isFinite(hours) && hours >= 0 && hours <= 24 * 30))) {
        return withSecurityHeaders(jsonResponse({ error: "cron u horas no válidos" }, 400), "no-store");
      }
      return withSecurityHeaders(jsonResponse({ pausas: await setPause(env.TRANSPARENCIA_KV, body.cron, hours, body.motivo) }), "no-store");
    }

    // POST /admin/plenos/releer: the daily re-reading of Pleno minutes, now.
    if (url.pathname === "/admin/plenos/releer") {
      if (request.method !== "POST") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      if (!(await isAuthorized(request, env))) return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      if (!I.actasPleno || !env.ARCHIVE) return withSecurityHeaders(new Response("Not found", { status: 404 }), "no-store");
      return withSecurityHeaders(jsonResponse(await reparsePlenos(env.TRANSPARENCIA_KV, { extractPdfText, readArchive: async (key) => (await env.ARCHIVE?.get(key))?.arrayBuffer() ?? null })), "no-store");
    }

    // The admin page (public/admin.js asks for the token and reads /admin/estado).
    if (url.pathname === "/admin" || url.pathname === "/admin/") {
      const html = `<!doctype html><html lang="es" class="v2"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><meta name="robots" content="noindex, nofollow" /><title>Estado · ${esc(I.municipio)}</title>${adminStyles(ASSET_VERSION)}</head><body class="admin-body">${adminFrame({
        subtitle: `Panel · ${esc(I.municipio)}`,
        nav: `<nav id="tabs" class="adm-tabs" role="tablist" aria-label="Secciones" hidden></nav>`,
        title: "Panel de control",
        titleExtra: `<span id="pulse" class="adm-pulse" hidden></span>`,
        actions: `<button id="refresh" class="adm-icon-btn" type="button" title="Actualizar ahora" hidden>↻</button>${THEME_TOGGLE}<button id="logout" class="adm-link adm-plain" type="button" hidden>Salir</button>`,
        main: `<form id="login" class="adm-login panel" hidden><h2>Entrar</h2><label class="field"><span>Token de administración</span><input type="password" id="token" autocomplete="current-password" required /></label><button class="button" type="submit">Entrar</button></form><p id="msg" class="adm-msg muted" aria-live="polite"></p><div id="estado"></div>`
      })}<div id="tip" class="adm-tip" role="tooltip" hidden></div><script src="/admin.js?v=${ASSET_VERSION}" type="module"></script></body></html>`;
      return withSecurityHeaders(new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "x-robots-tag": "noindex, nofollow" } }), "no-store");
    }

    // Everything the scheduled jobs record, in one place: progress, backlogs, last errors.
    if (url.pathname === "/admin/estado") {
      if (!(await isAuthorized(request, env))) return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      return withSecurityHeaders(jsonResponse(await adminState(env)), "no-store");
    }

    if (url.pathname === "/admin/normativa") {
      if (request.method !== "POST") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      if (!(await isAuthorized(request, env))) return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      return withSecurityHeaders(jsonResponse(await runNormativa(env, { forceList: url.searchParams.has("listar") })), "no-store");
    }

    if (url.pathname === "/admin/subvenciones") {
      if (request.method !== "POST") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      if (!(await isAuthorized(request, env))) return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      return withSecurityHeaders(jsonResponse(await syncSubvenciones(env.TRANSPARENCIA_KV, USER_AGENT)), "no-store");
    }

    // Review of the claims (src/dijeron.ts): the page, a decision, or a matching run now.
    if (url.pathname === "/admin/dijeron" || url.pathname === "/admin/dijeron/revisar" || url.pathname === "/admin/dijeron/cruzar") {
      if (!(await isAuthorized(request, env))) return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      if (!I.prensa) return withSecurityHeaders(new Response("Not found", { status: 404 }), "no-store");
      if (url.pathname === "/admin/dijeron") {
        const [{ list }, pendientes] = await Promise.all([dijeronVistas(env), loadPendientes(env.TRANSPARENCIA_KV)]);
        await savePendientes(env.TRANSPARENCIA_KV, { dijeron: dijeronPendientes(list) });
        const others = [{ href: "/admin/curiosidades", label: "Curiosidades", pending: pendientes.curiosidades ?? null }];
        return withSecurityHeaders(new Response(renderDijeronAdmin(list, readQuery(url.searchParams, DIJERON_FILTROS), others), { headers: { "content-type": "text/html; charset=utf-8", "x-robots-tag": "noindex, nofollow" } }), "no-store");
      }
      if (request.method !== "POST") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      if (url.pathname === "/admin/dijeron/cruzar") return withSecurityHeaders(jsonResponse(await runCruceJob(env, Math.min(10, Math.max(0, Number(url.searchParams.get("llamadas")) || 3)))), "no-store");
      const body = (await request.json().catch(() => null)) as { id?: unknown; estado?: unknown; confirmados?: unknown; nota?: unknown } | null;
      const estado = await loadAfirmaciones(env.TRANSPARENCIA_KV);
      const bulk = (body as { ids?: unknown })?.ids;
      if (Array.isArray(bulk) && body!.estado === "descartada") {
        const all = new Set(Object.values(estado.publicaciones).flatMap((l) => l.afirmaciones.map((a) => a.id)));
        const revisiones: Revisiones = await loadRevisiones(env.TRANSPARENCIA_KV);
        const ids = bulk.filter((x): x is string => typeof x === "string" && all.has(x)).slice(0, 200);
        const fecha = new Date().toISOString();
        let fromPending = 0;
        for (const i of ids) {
          if (!revisiones[i]) fromPending++;
          revisiones[i] = { estado: "descartada", confirmados: [], fecha };
        }
        await env.TRANSPARENCIA_KV.put("afirmaciones-revision", JSON.stringify(revisiones));
        const n = (await loadPendientes(env.TRANSPARENCIA_KV)).dijeron;
        if (n !== undefined) await savePendientes(env.TRANSPARENCIA_KV, { dijeron: Math.max(0, n - fromPending) });
        return withSecurityHeaders(jsonResponse({ ok: true, descartadas: ids.length, deLasPendientes: fromPending }), "no-store");
      }
      const known = typeof body?.id === "string" && Object.values(estado.publicaciones).some((l) => l.afirmaciones.some((a) => a.id === body.id));
      if (!known || (body!.estado !== "publicada" && body!.estado !== "descartada" && body!.estado !== "pendiente"))
        return withSecurityHeaders(new Response("Bad request", { status: 400 }), "no-store");
      const revisiones: Revisiones = await loadRevisiones(env.TRANSPARENCIA_KV);
      const id = body!.id as string;
      const wasPending = !revisiones[id];
      if (body!.estado === "pendiente") delete revisiones[id];
      else
        revisiones[id] = {
          estado: body!.estado as "publicada" | "descartada",
          confirmados: Array.isArray(body!.confirmados) ? (body!.confirmados as unknown[]).filter((x): x is string => typeof x === "string" && /^[a-zé ]+:/i.test(x)).slice(0, 20) : [],
          ...(typeof body!.nota === "string" && body!.nota.trim() ? { nota: body!.nota.trim().slice(0, 500) } : {}),
          fecha: new Date().toISOString()
        };
      await env.TRANSPARENCIA_KV.put("afirmaciones-revision", JSON.stringify(revisiones));
      await adjustPendientes(env.TRANSPARENCIA_KV, "dijeron", wasPending, !revisiones[id]);
      return withSecurityHeaders(jsonResponse({ ok: true }), "no-store");
    }

    // Curiosities (src/curiosidades.ts): the review page, a decision, a candidate found offline
    // (tools/curiosidades), or the Telegram notice now.
    if (url.pathname.startsWith("/admin/curiosidades")) {
      if (!(await isAuthorized(request, env))) return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      const kv = env.TRANSPARENCIA_KV;
      if (url.pathname === "/admin/curiosidades") {
        const [todas, revisiones, pendientes] = await Promise.all([curiosidades(env), loadCuriosidadesRevision(kv), loadPendientes(kv)]);
        await savePendientes(kv, { curiosidades: curiosidadesPendientes(todas, revisiones) });
        const others = I.prensa ? [{ href: "/admin/dijeron", label: "Lo que dijeron", pending: pendientes.dijeron ?? null }] : [];
        return withSecurityHeaders(new Response(renderCuriosidadesAdmin(todas, revisiones, readQuery(url.searchParams, CURIOSIDADES_FILTROS), others), { headers: { "content-type": "text/html; charset=utf-8", "x-robots-tag": "noindex, nofollow" } }), "no-store");
      }
      if (request.method !== "POST") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      if (url.pathname === "/admin/curiosidades/avisar") return withSecurityHeaders(jsonResponse(await avisarCuriosidades(env)), "no-store");
      if (url.pathname === "/admin/curiosidades/anadir") {
        const item = externa(await request.json().catch(() => null));
        if (!item) return withSecurityHeaders(jsonResponse({ error: "id, titulo, enlace (https) y cita son obligatorios" }, 400), "no-store");
        const list = (await loadExternas(kv)).filter((c) => c.id !== item.id);
        await kv.put(KV_EXTERNAS, JSON.stringify([item, ...list].slice(0, 500)));
        return withSecurityHeaders(jsonResponse({ ok: true, id: item.id }), "no-store");
      }
      if (url.pathname === "/admin/curiosidades/revisar") {
        const body = (await request.json().catch(() => null)) as { id?: unknown; estado?: unknown; nota?: unknown; partidas?: unknown } | null;
        const [todas, revisiones] = await Promise.all([curiosidades(env), loadCuriosidadesRevision(kv)]);
        // Bulk discard (the review page's selection): one write for all of them.
        if (Array.isArray((body as { ids?: unknown })?.ids) && body!.estado === "descartada") {
          const known = new Set([...todas.map((c) => c.id), ...Object.keys(revisiones)]);
          const ids = ((body as { ids: unknown[] }).ids).filter((x): x is string => typeof x === "string" && known.has(x)).slice(0, 200);
          const fecha = new Date().toISOString();
          let fromPending = 0;
          for (const i of ids) {
            if (!revisiones[i]) fromPending++;
            revisiones[i] = { estado: "descartada", fecha };
          }
          await kv.put(KV_REVISION, JSON.stringify(revisiones));
          await savePendientes(kv, { curiosidades: curiosidadesPendientes(todas, revisiones) });
          return withSecurityHeaders(jsonResponse({ ok: true, descartadas: ids.length, deLasPendientes: fromPending }), "no-store");
        }
        const id = typeof body?.id === "string" ? body.id : "";
        const item = todas.find((c) => c.id === id) ?? revisiones[id]?.item;
        if (!item || (body!.estado !== "publicada" && body!.estado !== "descartada" && body!.estado !== "pendiente")) return withSecurityHeaders(new Response("Bad request", { status: 400 }), "no-store");
        if (body!.estado === "pendiente") delete revisiones[id];
        else
          revisiones[id] = {
            estado: body!.estado as "publicada" | "descartada",
            ...(typeof body!.nota === "string" && body!.nota.trim() ? { nota: body!.nota.trim().slice(0, 500) } : {}),
            fecha: new Date().toISOString(),
            // A copy of what was reviewed: the public page shows it as published.
            ...(body!.estado === "publicada" ? { item: publicada(item, body!.partidas) } : {})
          };
        await kv.put(KV_REVISION, JSON.stringify(revisiones));
        await savePendientes(kv, { curiosidades: curiosidadesPendientes(todas, revisiones) });
        return withSecurityHeaders(jsonResponse({ ok: true }), "no-store");
      }
      return withSecurityHeaders(new Response("Not found", { status: 404 }), "no-store");
    }

    // Claims in the newspaper: one run now (?llamadas=N, at most 6), or the state as read so far.
    if (url.pathname === "/admin/dijeron/leer" || url.pathname === "/admin/dijeron/estado") {
      if (!(await isAuthorized(request, env))) return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      if (!I.prensa) return withSecurityHeaders(new Response("Not found", { status: 404 }), "no-store");
      if (url.pathname === "/admin/dijeron/estado") return withSecurityHeaders(jsonResponse(await loadAfirmaciones(env.TRANSPARENCIA_KV)), "no-store");
      if (request.method !== "POST") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      const calls = Math.min(6, Math.max(1, Number(url.searchParams.get("llamadas")) || 2));
      return withSecurityHeaders(jsonResponse(await runAfirmacionesJob(env, calls)), "no-store");
    }

    if (url.pathname === "/admin/prensa") {
      if (request.method !== "POST") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      if (!(await isAuthorized(request, env))) return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      if (!I.prensa || !env.ARCHIVE) return withSecurityHeaders(new Response("Not found", { status: 404 }), "no-store");
      return withSecurityHeaders(jsonResponse(await runPrensa(env)), "no-store");
    }

    if (url.pathname === "/admin/contratos/revisar") {
      if (request.method !== "POST") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      if (!(await isAuthorized(request, env))) return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      return withSecurityHeaders(jsonResponse(await retryUnparsedContracts(env)), "no-store");
    }

    // The same, from the admin page: reads the archived copies in the Worker, one batch per
    // request (?desde=<last id of the previous batch>); the page calls it until "siguiente" is null.
    if (url.pathname === "/admin/contratos/campos/releer") {
      if (request.method !== "POST") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      if (!(await isAuthorized(request, env))) return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      const n = Math.min(Math.max(Number(url.searchParams.get("n")) || FIELDS_REREAD_BATCH, 1), 60);
      return withSecurityHeaders(jsonResponse(await rereadContractFields(env, url.searchParams.get("desde") ?? "", n)), "no-store");
    }

    // Fields read again from the archived notices by tools/contratos/campos.ts (its campos.json).
    if (url.pathname === "/admin/contratos/campos") {
      if (request.method !== "POST") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      if (!(await isAuthorized(request, env))) return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      let patch: unknown;
      try {
        patch = await request.json();
      } catch {
        return withSecurityHeaders(new Response("Invalid JSON", { status: 400 }), "no-store");
      }
      if (!patch || typeof patch !== "object" || Array.isArray(patch)) return withSecurityHeaders(new Response("Expected {id: {campo: valor}}", { status: 400 }), "no-store");
      return withSecurityHeaders(jsonResponse(await mergeContractFields(env.TRANSPARENCIA_KV, patch as Record<string, Record<string, unknown>>, { corrections: true })), "no-store");
    }

    if (url.pathname === "/admin/contratos/copias") {
      if (request.method !== "POST") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      if (!(await isAuthorized(request, env))) return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      const limit = Math.min(Math.max(Number(url.searchParams.get("n")) || CONTRACT_COPIES_PER_RUN, 1), 100);
      return withSecurityHeaders(jsonResponse(await archiveMissingContracts(env, { limit, retryFailed: true })), "no-store");
    }

    if (url.pathname === "/admin/contratos") {
      if (request.method !== "POST") {
        return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
      }
      if (!(await isAuthorized(request, env))) {
        return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
      }
      return withSecurityHeaders(jsonResponse(await runContractsSync(env, { force: url.searchParams.has("forzar") })), "no-store");
    }

    if (url.pathname === "/api/contratos") {
      // As printed, plus the values /contratos groups them by (src/contractFacets.ts).
      // Every document, each with its checks (duplicadoDe, avisos), what is known about its VAT,
      // and the contract type inferred from the title where the notice gives none.
      const response = jsonResponse(
        (await loadPublicContracts(env, { withDuplicates: true })).map((c) => {
          const tipo = tipoInferido(c);
          // fechaAdjudicacion: the "FECHA DE ADJUDICACIÓN" the notice prints (same as fecha).
          return { ...c, ...contractFacets(c), fechaAdjudicacion: c.fecha, importePublicado: c.importe ?? null, ...vatOf(c), ...(tipo ? { tipoInferido: tipo, tipoInferidoDe: "título" } : {}) };
        })
      );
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
      const response = jsonResponse((await loadPublicEntries(env)).map((entry) => toPublicEntry(entry, url.origin)));
      return withSecurityHeaders(
        response,
        "public, max-age=300, s-maxage=900, stale-while-revalidate=600"
      );
    }

  // What is still waiting to be read or copied, for the status line in every page's footer
  // (public/ui.js). Kept for five minutes at the edge: it is read on every page view.
  if (url.pathname === "/api/pendiente") {
    const key = new Request(`${url.origin}/api/pendiente`, { method: "GET" });
    const hit = await caches.default.match(key);
    if (hit) return hit;
    const response = withSecurityHeaders(jsonResponse(await pendingWork(env)), "public, max-age=300, s-maxage=300");
    ctx.waitUntil(caches.default.put(key, response.clone()));
    return response;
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
    const [entries, bop, contracts] = await Promise.all([loadPublicEntries(env), loadPublicBop(env), loadPublicContracts(env)]);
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

  // Regulations (src/normativa.ts): the index and one page per regulation.
  if (url.pathname === "/normativa" || url.pathname === "/api/normativa") {
    const { normas } = await loadPublicNormativa(env.TRANSPARENCIA_KV);
    if (url.pathname === "/api/normativa") return withSecurityHeaders(jsonResponse(normas), "public, max-age=3600");
    return htmlPage(renderNormativaIndex(url.origin, normas));
  }
  const normaMatch = url.pathname.match(/^\/normativa\/([a-z0-9-]+)$/);
  if (normaMatch) {
    const { normas, alias } = await loadPublicNormativa(env.TRANSPARENCIA_KV);
    const norma = normas.find((n) => n.slug === normaMatch[1]);
    // The address of a regulation renamed, or of a copy joined to another one.
    if (!norma && alias.has(normaMatch[1])) return withSecurityHeaders(Response.redirect(`${url.origin}/normativa/${alias.get(normaMatch[1])}`, 301), "public, max-age=86400");
    const [texto, sessions, bop] = norma ? await Promise.all([loadNormaTexto(env.TRANSPARENCIA_KV, norma.id), I.actasPleno ? loadSessions(env.TRANSPARENCIA_KV) : Promise.resolve([]), loadPublicBop(env)]) : [null, [], []];
    if (!norma || !texto) return htmlPage(notFoundPage(url.origin, `${url.origin}/normativa`), 404);
    return htmlPage(renderNormaPage(url.origin, norma, texto, normaHistory(norma, normas, dedupe(sessions), bop)));
  }

  // Sitemap: the sections, every regulation and every Pleno session.
  // Sitemaps (src/sitemap.ts): the index and one sitemap per part of the site.
  const sitemapMatch = url.pathname === "/sitemap.xml" ? "" : url.pathname.match(/^\/sitemaps\/([a-z]+)\.xml$/)?.[1];
  if (sitemapMatch !== undefined && (sitemapMatch === "" || SITEMAP_NAMES.includes(sitemapMatch))) {
    const parts = await sitemaps(env);
    const xml = sitemapMatch === "" ? sitemapIndex(url.origin, SITEMAP_NAMES.filter((name) => parts[name]?.length).map((name) => ({ name, lastmod: latest((parts[name] ?? []).map((u) => u.lastmod)) }))) : urlset(url.origin, parts[sitemapMatch] ?? []);
    return withSecurityHeaders(new Response(xml, { headers: { "content-type": "application/xml; charset=utf-8" } }), "public, max-age=3600");
  }

  if (url.pathname === "/robots.txt") {
    const body = I.indexable ? `User-agent: *\nDisallow: /admin/\nDisallow: /buscar\nDisallow: /api/buscar\nSitemap: ${url.origin}/sitemap.xml\n` : "User-agent: *\nDisallow: /\n";
    return withSecurityHeaders(new Response(body, { headers: { "content-type": "text/plain; charset=utf-8" } }), "public, max-age=86400");
  }

  if (url.pathname === "/metodo") return htmlPage(renderMethodPage(url.origin, await promptVersion()));
  if (url.pathname === "/quienes-somos") return htmlPage(renderAboutPage(url.origin));
  if (url.pathname === "/contacto") {
    if (request.method === "POST") return handleContact(request, env, url);
    const pagina = url.searchParams.get("pagina") ?? "";
    return withSecurityHeaders(
      new Response(renderContactPage(url.origin, { pagina: pagina.startsWith(url.origin) ? pagina : "", stamp: env.ADMIN_TOKEN ? await contactStamp(env.ADMIN_TOKEN) : undefined }), { headers: { "content-type": "text/html; charset=utf-8" } }),
      "no-store"
    );
  }
  // GET /admin/mensajes: contact messages; POST /admin/mensajes/borrar {id}. GET /admin/whatsapp:
  // the last daily digest as plain text, ready to paste into the WhatsApp channel.
  if (url.pathname === "/admin/mensajes" || url.pathname === "/admin/mensajes/borrar" || url.pathname === "/admin/whatsapp") {
    if (!(await isAuthorized(request, env))) return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
    if (url.pathname === "/admin/whatsapp") {
      const last = JSON.parse((await env.TRANSPARENCIA_KV.get(WHATSAPP_KEY)) ?? "null") as { fecha: string; partes: string[] } | null;
      return withSecurityHeaders(new Response(last ? last.partes.join("\n\n— — —\n\n") : "Todavía no hay resumen.", { headers: { "content-type": "text/plain; charset=utf-8" } }), "no-store");
    }
    const list = await loadMessages(env.TRANSPARENCIA_KV);
    if (url.pathname === "/admin/mensajes") return withSecurityHeaders(jsonResponse({ mensajes: list }), "no-store");
    if (request.method !== "POST") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
    const { id } = (await request.json().catch(() => ({}))) as { id?: string };
    await saveMessages(env.TRANSPARENCIA_KV, list.filter((m) => m.id !== id));
    return withSecurityHeaders(jsonResponse({ ok: true, quedan: list.filter((m) => m.id !== id).length }), "no-store");
  }

  // Pleno minutes: /pleno, /pleno/<date>[-<acta number>], /api/plenos.
  if (I.actasPleno && (url.pathname === "/pleno" || url.pathname.startsWith("/pleno/") || url.pathname === "/api/plenos")) {
    const sessions = dedupe(await loadSessions(env.TRANSPARENCIA_KV));
    if (url.pathname === "/api/plenos") return withSecurityHeaders(jsonResponse(sessions), "public, max-age=900, s-maxage=900");
    if (url.pathname === "/pleno") return htmlPage(renderPlenoPage(url.origin, sessions));
    const key = url.pathname.slice("/pleno/".length);
    if (key === "mociones") return htmlPage(renderMotionsPage(url.origin, sessions, url.searchParams));
    if (key === "temas" || key.startsWith("temas-")) {
      const html = await renderTemasPage(url.origin, sessions, await loadTemas(env.TRANSPARENCIA_KV), key === "temas" ? null : key.slice("temas-".length));
      return html ? htmlPage(html) : htmlPage(notFoundPage(url.origin, `${url.origin}/pleno/temas`), 404);
    }
    const [date, extra] = [key.slice(0, 10), key.slice(11)];
    const session = sessions.find((s) => s.fecha === date && (!extra || s.numero === extra || s.id.startsWith(extra)));
    return session ? htmlPage(renderSessionPage(url.origin, session, url.pathname, (await loadPublicNormativa(env.TRANSPARENCIA_KV)).normas, sessions)) : htmlPage(notFoundPage(url.origin, `${url.origin}/pleno`), 404);
  }

  if (I.actasJunta && (url.pathname === "/junta-de-gobierno" || url.pathname.startsWith("/junta-de-gobierno/") || url.pathname === "/api/junta")) {
    const sessions = dedupeJunta(await loadJunta(env.TRANSPARENCIA_KV));
    // escaneada: the minutes are a scan (an image), whether already read by OCR or not;
    // lectura says how the text was obtained ("texto": the PDF's text layer; "ocr"; "pendiente":
    // a scan not read yet), as the session page says it. Until December 2026 escaneada meant
    // only "not read yet", so a scan read by OCR showed escaneada: false.
    if (url.pathname === "/api/junta")
      return withSecurityHeaders(
        jsonResponse(
          sessions.map(({ copiaFallos: _f, ...s }) => {
            const avisos = sessionDateIssues(s);
            return { ...s, escaneada: s.escaneada || Boolean(s.ocr), lectura: s.escaneada ? "pendiente" : s.ocr ? "ocr" : "texto", ...(avisos.length ? { avisos } : {}) };
          })
        ),
        "public, max-age=900, s-maxage=900"
      );
    const known = await companyLookup(env);
    const ordenes = I.ordenesJunta ? await loadOrdenes(env.TRANSPARENCIA_KV) : [];
    if (url.pathname === "/junta-de-gobierno") {
      const today = new Date().toISOString().slice(0, 10);
      return htmlPage(renderJuntaIndex(url.origin, sessions, known, pendingAgendas(ordenes, sessions, today), today));
    }
    const key = url.pathname.slice("/junta-de-gobierno/".length).replace(/\/$/, "");
    if (/^\d{4}$/.test(key)) {
      const html = renderJuntaYear(url.origin, sessions, key, known);
      return html ? htmlPage(html) : htmlPage(notFoundPage(url.origin, `${url.origin}/junta-de-gobierno`), 404);
    }
    const session = sessions.find((s) => s.id === key.toLowerCase());
    return session ? htmlPage(renderJuntaSession(url.origin, session, known, agendaOf(ordenes, session))) : htmlPage(notFoundPage(url.origin, `${url.origin}/junta-de-gobierno`), 404);
  }

  if (url.pathname === "/avisos" || url.pathname.startsWith("/avisos/")) return handleEmailAlerts(request, env, url);

  if (url.pathname === "/retirada") {
    if (request.method === "POST") return handleRemovalRequest(request, env, url);
    const pagina = url.searchParams.get("pagina") ?? "";
    return withSecurityHeaders(
      new Response(renderRemovalRequestPage(url.origin, { pagina: pagina.startsWith(url.origin) ? pagina : "" }), { headers: { "content-type": "text/html; charset=utf-8" } }),
      "no-store"
    );
  }
  if (url.pathname === "/retiradas") {
    return withSecurityHeaders(
      new Response(renderRemovalLogPage(url.origin, await loadLocks(env.TRANSPARENCIA_KV)), { headers: { "content-type": "text/html; charset=utf-8" } }),
      "public, max-age=300"
    );
  }
  if (url.pathname === "/admin/webhooks" || url.pathname.startsWith("/admin/webhooks/") || url.pathname === "/admin/correo-prueba") {
    if (!(await isAuthorized(request, env))) return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
    return handleAdminNotify(request, env, url);
  }
  if (url.pathname === "/admin/solicitudes" || url.pathname === "/admin/retirar" || url.pathname === "/admin/restaurar" || url.pathname === "/admin/descartar") {
    if (!(await isAuthorized(request, env))) return withSecurityHeaders(new Response("Unauthorized", { status: 401 }), "no-store");
    // POST /admin/descartar {id}: close a request without removing anything (its data is deleted).
    if (url.pathname === "/admin/descartar" && request.method === "POST") {
      const { id } = (await request.json().catch(() => ({}))) as { id?: string };
      const list = await loadRequests(env.TRANSPARENCIA_KV);
      await saveRequests(env.TRANSPARENCIA_KV, list.filter((r) => r.id !== id));
      return withSecurityHeaders(jsonResponse({ ok: true, pendientes: list.length - (list.some((r) => r.id === id) ? 1 : 0) }), "no-store");
    }
    if (url.pathname === "/admin/solicitudes") {
      return withSecurityHeaders(jsonResponse({ solicitudes: await loadRequests(env.TRANSPARENCIA_KV), bloqueos: await loadLocks(env.TRANSPARENCIA_KV, true) }), "no-store");
    }
    if (request.method !== "POST") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
    return handleAdminRemoval(request, env, url, url.pathname === "/admin/restaurar");
  }

  if (url.pathname === "/datos" || url.pathname === "/datos/manifiesto.json") {
    const [entries, bop, contracts] = await Promise.all([loadPublicEntries(env), loadPublicBop(env), loadPublicContracts(env)]);
    const manifest = await buildManifest(env, url.origin, entries, bop);
    if (url.pathname === "/datos") {
      return htmlPage(renderDataPage(url.origin, { tablon: entries.length, bop: bop.length, contratos: contracts.length, copias: manifest.archivos.length }));
    }
    return withSecurityHeaders(jsonResponse(manifest), "public, max-age=900, s-maxage=900");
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

  // Any other address: the 404 page, with a way back.
  return htmlPage(notFoundPage(url.origin, `${url.origin}/`), 404);
}

// Every read and write of the stored lists goes through src/respaldo.ts.
const guarded = (env: Env): Env => ({ ...env, TRANSPARENCIA_KV: guardKv(env.TRANSPARENCIA_KV, env.ARCHIVE) });

// The two designs (src/uiVariant.ts): ?ui=v1 / ?ui=v2 switch, then every page in the chosen design.
async function fetchWithUi(request: Request, bindings: Env, ctx: ExecutionContext): Promise<Response> {
  const env = guarded(bindings);
  const switched = uiSwitch(request);
  if (switched) return switched;
  return varyByUi(await withUi(requestedUi(request), () => cachedFetch(request, env, ctx)));
}

export default {
  fetch: fetchWithUi,

  async scheduled(event: ScheduledEvent, bindings: Env, _ctx: ExecutionContext): Promise<void> {
    // Every job runs once a day (hourly until 2026-12-17), each on its own cron; the board's run
    // (FULL_RUN_CRON) also retries failed summaries and checks health.
    // After every run, new publications go to the webhooks (src/notify.ts).
    // Every job is awaited: a cron invocation may run for minutes while its handler is pending,
    // but work left to waitUntil is cancelled shortly after the handler returns.
    // Each job is timed and logged for /admin, with the AI neurons it used (src/runs.ts).
    const env = guarded(bindings);
    configureSedeRelay(env);
    if (event.cron === REPASO_CRON) return runRepaso(env);
    // Paused from /admin: this invocation is only logged, so the gap shows as deliberate.
    const pausa = (await loadPauses(env.TRANSPARENCIA_KV))[event.cron];
    if (pausa) return logSkipped(env.TRANSPARENCIA_KV, event.cron, pausa);
    await runCron(event.cron, env);
  }
};

// Recovery passes (src/repaso.ts): the jobs whose last run failed, was cut off or never happened
// are run again. Nothing to do on a day when all went well.
const REPASO_CRON = "50 7,9,12,16,20 * * *";
const REPASO_START_MS = 6 * 60_000; // no other cron is started after this long: the next pass takes it

async function runRepaso(env: Env): Promise<void> {
  const started = Date.now();
  const kv = env.TRANSPARENCIA_KV;
  const crons = SCHEDULE().map((j) => j.cron);
  const [runs, pauses] = await Promise.all([loadRuns(kv, crons), loadPauses(kv)]);
  const due = porRepasar(crons, runs, Object.keys(pauses), new Date(started));
  if (due.length) console.log("repaso", JSON.stringify(due));
  for (const { cron, hechas } of due) {
    if (Date.now() - started > REPASO_START_MS) break;
    try {
      await runCron(cron, env, hechas);
    } catch (error) {
      console.error("repaso", cron, error);
    }
  }
  const log = new RunLog(kv, FULL_RUN_CRON, true);
  if (await resumenPendiente(env)) await log.run("avisos", () => runNotifications(env));
  // The alert of the morning, if there was one, is cleared (or confirmed) now, not tomorrow.
  if (due.length) await log.run("salud", () => runHealthCheck(env));
}

// The jobs of one cron. hechas: on a recovery pass, those that need no other go.
async function runCron(cron: string, env: Env, hechas?: string[]): Promise<void> {
  const log = new RunLog(env.TRANSPARENCIA_KV, cron, hechas !== undefined);
  // A cron run may last 15 minutes: the optional jobs at the end are skipped past this.
  const started = Date.now();
  const timeFor = (minutes: number) => Date.now() - started < minutes * 60_000;
  // Each job's requests to the e-office, with the address they left from (src/egress.ts).
  const now = <T>(name: string, job: () => Promise<T>) => log.run(name, () => withSedeProbe(env.TRANSPARENCIA_KV, cron, name, job));
  // On a recovery pass, only what is not done yet.
  const pending = (name: string) => !hechas?.includes(name);
  const run = async <T>(name: string, job: () => Promise<T>) => (pending(name) ? now(name, job) : undefined);
  const withNotifications = async (name: string, job: () => Promise<unknown>) => {
    if (!pending(name) && !pending("avisos")) return;
    await run(name, job);
    await now("avisos", () => runNotifications(env));
  };
  if (cron === CONTRACTS_CRON) {
    if (I.contratosMenores) await withNotifications("contratos menores", () => runContractsSync(env).then(async (r) => (await retryUnparsedContracts(env), r)));
    await run("contratos mayores", () => detectMajorContracts(env));
    return;
  }
  if (cron === PLENOS_REPARSE_CRON) {
    if (I.prensa && env.ARCHIVE) await run("periódico", () => runPrensa(env));
    if (I.actasPleno && env.ARCHIVE) await run("pleno: releer actas", () => reparsePlenos(env.TRANSPARENCIA_KV, { extractPdfText, readArchive: async (key) => (await env.ARCHIVE?.get(key))?.arrayBuffer() ?? null }, aiBoostToday(env) ? BOOST_PLENO_REPARSE : undefined));
    // Topics of what is said in the Pleno (src/plenoTemas.ts); keeps a reserve for the board summaries.
    if (I.actasPleno && timeFor(8))
      await run("pleno: temas", async () =>
        runTemas(env.TRANSPARENCIA_KV, dedupe(await loadSessions(env.TRANSPARENCIA_KV)), { ai: env.AI, budgetAllows: (need) => aiBudgetAllows(env, need + AI_RESERVE_FOR_SUMMARIES), record: (usage) => recordAiUsage(env, usage, undefined, TEMAS_MAX_NEURONS), calls: aiBoostToday(env) ? BOOST_TEMAS_CALLS : undefined })
      );
    // What the newspaper says the council does (src/afirmaciones.ts), after the Pleno topics.
    if (I.prensa && timeFor(9)) await run("periódico: afirmaciones", () => runAfirmacionesJob(env));
    if (I.prensa && timeFor(11)) await run("periódico: cruce", () => runCruceJob(env));
    return;
  }
  if (cron === PLENOS_CRON) return withNotifications("pleno: actas nuevas", () => (I.actasPleno ? runPlenosSync(env) : Promise.resolve()).then(async (r) => (await archiveAnnexes(env), r)));
  if (cron === BOP_CRON) return withNotifications("BOP", () => syncBop(env));
  if (cron === JUNTA_CRON) {
    if (I.actasJunta) await run("Junta de Gobierno", () => runJuntaSync(env));
    return;
  }
  // Regulations on their own cron: reading long PDFs needs this invocation's whole CPU allowance.
  if (cron === NORMATIVA_CRON) {
    if (I.normativa?.length && env.ARCHIVE) await run("normativa", () => runNormativa(env));
    return;
  }
  if (cron !== FULL_RUN_CRON) return;
  // The board run and the contract copies (ids that failed 3 times are retried last).
  await Promise.all([
    run("copias de contratos", () => archiveMissingContracts(env, { retryFailed: true, until: started + 7 * 60_000 }).then(async (r) => (I.contratosMenores ? (await retryUnparsedContracts(env), r) : r))),
    withNotifications("tablón", () => runMonitor(env, { retrySummaries: true, redoSummaries: aiBoostToday(env) }))
  ]);
  // After the copies: it reads them, and writes the contracts list (not at the same time).
  if (I.contratosMenores && timeFor(11)) await run("contratos: releer IVA y CIF", () => rereadPendingContracts(env, started + 12 * 60_000));
  if (I.bdns) await run("subvenciones", () => syncSubvenciones(env.TRANSPARENCIA_KV, USER_AGENT));
  await run("salud", () => runHealthCheck(env));
  await run("curiosidades", () => avisarCuriosidades(env));
  if (env.ARCHIVE) await run("copia de seguridad", () => hacerCopias(env.TRANSPARENCIA_KV, env.ARCHIVE!));
  // Once a day, what is still pending, for the backlog charts in /admin.
  if (!hechas) await sampleBacklog(env).catch((error) => console.error("backlog not sampled", error));
}

async function runMonitor(env: Env, options: { retrySummaries: boolean; redoSummaries?: boolean } = { retrySummaries: true }): Promise<StatusInfo> {
  const startedAt = new Date().toISOString();
  let budget = DOCUMENTS_PER_RUN;
  let existing: BoardEntry[] = [];
  const enriched: BoardEntry[] = [];
  const stats = { newEntries: 0, retried: 0, redone: 0, failures: 0, fromPdf: 0, archived: 0, archiveMissing: 0 };
  let lastError: string | null = null;
  let changed = false;
  const touched = new Set<string>();
  const cambiosNuevos: string[] = [];
  // The e-office out of reach part-way: the rest of the run does only what needs no portal.
  const sede = new Cortacircuitos();
  // One notice that fails, however it fails, never stops the others.
  const process = async (entry: BoardEntry, descripcion: string, summarize: boolean): Promise<ProcessResult> => {
    let result: ProcessResult;
    try {
      result = await processDocument(env, entry, descripcion, summarize);
    } catch (error) {
      console.error("notice failed", entry.id, error);
      result = { resumen: SUMMARY_NO_TEXT, pdfUrl: null, error: `${entry.link}: ${mensajeDe(error)}`, fromPdf: false, failure: "unavailable" };
    }
    if (result.failure !== "ai") sede.anota(result.error);
    return result;
  };

  const recordArchive = (entry: BoardEntry, archivo: ArchiveRecord | undefined) => {
    if (!archivo) return;
    entry.archivo = archivo;
    if (archivo.estado === "guardado") stats.archived += 1;
    else stats.archiveMissing += 1;
  };

  try {
    existing = await loadEntries(env);
    const knownIds = new Set(existing.map((entry) => entry.id));

    // A board that doesn't answer stops only what needs the portal: notices already known as
    // withdrawn are still settled and summaries still redone from the archived copies.
    let boardEntries: Awaited<ReturnType<typeof fetchBoardEntries>> = [];
    let boardDown = false;
    try {
      boardEntries = await fetchBoardEntries();
    } catch (error) {
      boardDown = true;
      lastError = error instanceof Error ? error.message : String(error);
      console.error("board unavailable", lastError);
    }
    const boardById = new Map(boardEntries.map((entry) => [entry.id, entry]));
    const newItems = boardEntries
      .filter((entry) => !knownIds.has(entry.id))
      .slice(0, Math.min(MAX_NEW_PER_RUN, budget));
    budget -= newItems.length;

    for (const item of newItems) {
      if (sede.abierto) break; // still on the board next run, and still new
      const entry: BoardEntry = {
        id: item.id,
        fechaPublicacion: item.fechaPublicacion,
        categoria: item.categoria,
        procedimiento: item.procedimiento,
        link: item.link,
        resumen: SUMMARY_FAILED,
        creadoEn: startedAt
      };
      const result = await process(entry, item.descripcion, true);
      recordArchive(entry, result.archivo);
      if (result.error) {
        stats.failures += 1;
        lastError = result.error;
      }
      if (result.fromPdf) stats.fromPdf += 1;
      // Not downloaded this time: it stays as failed, which is what the next runs retry.
      entry.resumen = result.failure === "unavailable" ? SUMMARY_FAILED : result.resumen;
      applyResult(entry, result);
      if (result.pdfUrl) entry.pdfUrl = result.pdfUrl;
      if (result.withdrawn) giveUpWithdrawn(entry);
      else if (result.failure === "scan") entry.intentos = MAX_ATTEMPTS;
      else if (result.error && result.failure !== "ai" && !esTransitorio(result.error)) entry.intentos = 1;
      enriched.push(entry);
      touched.add(entry.id);
    }
    stats.newEntries = enriched.length;

    // Retry earlier failures, newest first. The preview-document link is stable,
    // so the (session-bound) PDF URL is re-resolved from it each time.
    // Notices already found withdrawn are settled without asking the portal again.
    for (const entry of existing) {
      if (isRetryable(entry) && entry.archivo?.estado === "no disponible") {
        giveUpWithdrawn(entry);
        changed = true;
      }
    }
    const toRetry = options.retrySummaries && !boardDown
      ? existing.filter(isRetryable).slice(0, Math.min(RETRY_PER_RUN, budget))
      : [];
    budget -= toRetry.length;
    for (const entry of toRetry) {
      if (sede.abierto) break;
      touched.add(entry.id);
      const descripcion = boardById.get(entry.id)?.descripcion ?? entry.procedimiento;
      const result = await process(entry, descripcion, true);
      recordArchive(entry, result.archivo);
      changed = true;
      if (result.error) {
        stats.failures += 1;
        lastError = result.error;
        // AI errors (e.g. the daily neuron allowance running out) are transient: don't count them.
        // So is the e-office being out of reach: three bad days must not give a notice up.
        if (result.failure === "ai" || (!result.withdrawn && esTransitorio(result.error))) continue;
        if (result.withdrawn) {
          giveUpWithdrawn(entry);
          continue;
        }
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
    const toArchive = (boardDown ? [] : existing)
      .filter((entry) => !entry.archivo && !touched.has(entry.id))
      .slice(0, Math.max(0, budget));
    for (const entry of toArchive) {
      if (sede.abierto) break;
      const result = await process(entry, "", false);
      if (result.refs) {
        setRefs(entry, result.refs);
        changed = true;
      }
      if (result.privacidad) setPrivacy(entry, result.privacidad);
      if (result.archivo) {
        recordArchive(entry, result.archivo);
        changed = true;
      } else if (result.error) {
        stats.failures += 1;
        lastError = result.error;
      }
    }

    // Older entries are redone from the archived copy: this needs no portal request,
    // so it doesn't use the subrequest budget. AI only on the daily run (every run on a catch-up day).
    const toRedo = existing.filter((entry) => !touched.has(entry.id) && entry.archivo?.estado === "guardado");
    const withAi = options.retrySummaries || options.redoSummaries ? toRedo.filter(needsRedo).slice(0, REDO_PER_RUN) : [];
    const textOnly = toRedo.filter((entry) => (!entry.resoluciones || !entry.privacidad) && !withAi.includes(entry)).slice(0, TEXT_SCAN_PER_RUN);
    // Once the AI fails (e.g. the daily budget is used up), the rest only get the cheap text scan.
    let aiAvailable = true;
    for (const entry of [...withAi, ...textOnly]) {
      const useAi = aiAvailable && withAi.includes(entry);
      const error = await reprocessFromArchive(env, entry, useAi).catch((e) => `${entry.id}: ${mensajeDe(e)}`);
      changed = true;
      if (error) {
        stats.failures += 1;
        lastError = error;
        if (error.startsWith("AI:")) aiAvailable = false;
        // Count only real failures of a notice without a summary, not a missing budget.
        else if (useAi && (entry.resumen === SUMMARY_FAILED || entry.resumen === SUMMARY_NO_TEXT)) entry.rehecho = (entry.rehecho ?? 0) + 1;
      } else if (useAi) {
        stats.redone += 1;
        delete entry.rehecho;
      }
    }

    // Changes: notices still on the board are downloaded again, now and then, and compared with
    // the copy. Two portal requests each, so only what the subrequest budget leaves.
    if (!boardDown && !sede.abierto && env.ARCHIVE) {
      const onBoard = existing.filter((entry) => boardById.has(entry.id) && entry.archivo?.estado === "guardado" && !touched.has(entry.id));
      const due = porRevisar(onBoard, Math.min(CHANGE_CHECKS_PER_RUN, Math.max(0, budget)), Date.now(), CHANGE_CHECK_GAP_HOURS);
      budget -= due.length;
      for (const entry of due) {
        if (sede.abierto) break;
        const found = await checkBoardChange(env, entry, sede).catch((error) => {
          console.error("change check failed", entry.id, error);
          lastError = `${entry.id}: ${mensajeDe(error)}`;
          return null;
        });
        changed = true;
        if (found) cambiosNuevos.push(lineaAviso(entry.titulo ?? entry.procedimiento, `${siteUrl(env)}/p/${encodeURIComponent(entry.id)}`, found));
      }
    }

    // Personal data: check whether flagged notices are still on the e-office, and lock the
    // copies whose grace period after withdrawal is over (daily run only).
    if (options.retrySummaries && (await applyPrivacyPolicy(env, existing, boardDown || sede.abierto ? 0 : Math.min(WITHDRAWAL_CHECKS_PER_RUN, Math.max(0, budget))))) {
      changed = true;
    }

  } catch (error) {
    lastError = error instanceof Error ? error.message : "Unknown error";
    console.error("runMonitor failed", error);
  }

  // Save whatever was done, even if the run stopped part-way.
  if (enriched.length > 0 || changed) {
    await saveEntries(env, [...enriched, ...existing].slice(0, MAX_ENTRIES));
  }
  await alertChanges(env, "tablón", cambiosNuevos);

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
function toPublicEntry({ archivo, intentos: _intentos, bloqueo, ...entry }: BoardEntry, origin: string) {
  if (bloqueo) {
    return { ...entry, copiaRetirada: { fecha: bloqueo.fecha, motivo: bloqueo.motivo, alcance: bloqueo.alcance }, ...(archivo?.estado === "guardado" ? { huella: archivo.sha256 } : {}) };
  }
  if (archivo?.estado === "guardado") return { ...entry, copiaUrl: archiveUrl(origin, archivo) };
  // Removed from the council's site before a copy could be saved.
  return archivo?.estado === "no disponible" ? { ...entry, retirado: true } : entry;
}

function archiveUrl(origin: string, archivo: Extract<ArchiveRecord, { estado: "guardado" }>): string {
  return `${origin}/archivo/${archivo.clave.replace(/^documentos\//, "")}`;
}

const JUNTA_ARCHIVE_PATH = /^\/archivo\/junta\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\.([a-z0-9]{1,8}))?$/i;
const ACTA_ARCHIVE_PATH = /^\/archivo\/actas\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\.([a-z0-9]{1,8}))?$/i;
const NORMA_ARCHIVE_PATH = /^\/archivo\/normativa\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\.([a-z0-9]{1,8}))?$/i;
const ANNEX_ARCHIVE_PATH = /^\/archivo\/presupuestos\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\.([a-z0-9]{1,8}))?$/i;
const CONTRACT_ARCHIVE_PATH = /^\/archivo\/contratos\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\.([a-z0-9]{1,8}))?$/i;
// The council's newspaper and magazines (src/prensa.ts): /archivo/prensa/el-periodico-de-gines-2023-04.pdf
const PRENSA_ARCHIVE_PATH = /^\/archivo\/prensa\/([a-z0-9][a-z0-9-]{2,80})(?:\.((?:v\d{1,3}\.)?[a-z0-9]{1,8}))?$/;
const BOP_ARCHIVE_PATH = /^\/archivo\/bop\/(BOP-SE-\d{4}-\d{6})(?:\.([a-z0-9]{1,8}))?$/i;
// Board and newspaper copies the council changed later keep each version: /archivo/<id>.v2.pdf (src/cambios.ts).
const ARCHIVE_PATH = /^\/archivo\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\.((?:v\d{1,3}\.)?[a-z0-9]{1,8}))?$/i;

// Public copies of archived documents: /archivo/<id>.<ext> (the file) or /archivo/<id>.json (its record).
// The saved portal HTML is deliberately not served, so third-party markup never runs on this origin.
async function serveArchived(request: Request, env: Env, url: URL): Promise<Response> {
  const notFound = () =>
    withSecurityHeaders(new Response("Documento no archivado", { status: 404 }), "public, max-age=300");
  const board = url.pathname.match(ARCHIVE_PATH);
  const bop = url.pathname.match(BOP_ARCHIVE_PATH);
  const contract = url.pathname.match(CONTRACT_ARCHIVE_PATH);
  const acta = url.pathname.match(ACTA_ARCHIVE_PATH);
  const annex = url.pathname.match(ANNEX_ARCHIVE_PATH);
  const norma = url.pathname.match(NORMA_ARCHIVE_PATH);
  const junta = url.pathname.match(JUNTA_ARCHIVE_PATH);
  const prensa = url.pathname.match(PRENSA_ARCHIVE_PATH);
  const match = board ?? bop ?? contract ?? acta ?? annex ?? norma ?? junta ?? prensa;
  if (!env.ARCHIVE || !match || (request.method !== "GET" && request.method !== "HEAD")) return notFound();
  const id = bop ? match[1].toUpperCase() : match[1].toLowerCase();
  // "v2.pdf" is version 2; a bare "v2" too (redirected to its extension below).
  const [, versionText, rest] = (match[2]?.toLowerCase() ?? "").match(/^(?:v(\d+)(?:\.|$))?(.*)$/) ?? [];
  const ext = rest || undefined;
  const version = versionText ? Number(versionText) : null;
  // Board copies live under documentos/ and are served at /archivo/<id>; BOP copies under bop/.
  const prefix = board ? "documentos/" : bop ? "bop/" : acta ? "actas/" : annex ? "presupuestos/" : norma ? "normativa/" : junta ? "junta/" : prensa ? "prensa/" : "contratos/";
  const publicPath = board ? "/archivo/" : bop ? "/archivo/bop/" : acta ? "/archivo/actas/" : annex ? "/archivo/presupuestos/" : norma ? "/archivo/normativa/" : junta ? "/archivo/junta/" : prensa ? "/archivo/prensa/" : "/archivo/contratos/";

  const recordObject = await env.ARCHIVE.get(`${prefix}${id}.json`);
  if (!recordObject) return notFound();
  const recordText = await recordObject.text();
  if (ext === "json" && !version) {
    const lock = findLock(await loadLocks(env.TRANSPARENCIA_KV), board ? "tablon" : bop ? "bop" : "contrato", id);
    const body = lock
      ? JSON.stringify({ ...JSON.parse(recordText), accesoPublico: { retirada: lock.fecha, motivo: lock.motivo } }, null, 2)
      : recordText;
    const response = new Response(body, {
      headers: { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*" }
    });
    return withSecurityHeaders(response, "public, max-age=3600");
  }

  const record = JSON.parse(recordText) as {
    archivo: string;
    nombreOriginal: string | null;
    titulo?: string;
    fechaPublicacion?: string;
    cambios?: Cambio[];
  };
  const fileExt = record.archivo.split(".").pop();
  // A later version (src/cambios.ts): only those listed in the record.
  const later = version ? record.cambios?.find((c) => c.version === version) : undefined;
  if (version && !later) return notFound();
  if (!ext || ext !== fileExt) {
    return withSecurityHeaders(Response.redirect(`${url.origin}${publicPath}${id}.${version ? `v${version}.` : ""}${fileExt}`, 301), "public, max-age=86400");
  }

  const wantsRange = request.headers.has("range");
  const object = await env.ARCHIVE.get(later?.clave ?? record.archivo, {
    range: wantsRange ? request.headers : undefined,
    onlyIf: request.headers
  });
  if (!object) return notFound();

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("etag", object.httpEtag);
  headers.set("accept-ranges", "bytes");
  const name = downloadName(record, id, fileExt ?? "bin").replace(/(\.[a-z0-9]+)$/i, version ? ` (versión ${version})$1` : "$1");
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

// With a saved copy the summary is still redone from it (needsRedo), so only the portal is given up.
function giveUpWithdrawn(entry: BoardEntry): void {
  entry.resumen = entry.archivo?.estado === "guardado" ? SUMMARY_NO_TEXT : SUMMARY_WITHDRAWN;
  entry.intentos = MAX_ATTEMPTS;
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
  ia?: AiProvenance;
  privacidad?: Privacidad;
  // Set when the archive state was settled this time (saved, or confirmed withdrawn).
  archivo?: ArchiveRecord;
  // The e-office shows the notice as withdrawn ("Página deshabilitada").
  withdrawn?: boolean;
};

// Worst case for reading OCR_PAGES scanned pages (measured: ~1,200 neurons for two A4 pages).
const OCR_MAX_NEURONS = 2000;

// The text of a PDF: its text layer, or, for a scan, what the vision model reads on its first
// pages (src/ocr.ts). An "AI:" error is transient (budget, model) and worth retrying.
async function documentText(env: Env, buffer: ArrayBuffer, allowOcr: boolean): Promise<{ text: string; ocr?: { modelo: string; paginas: number }; error?: string }> {
  const copy = buffer.slice(0); // pdf.js detaches the buffer it reads
  let text = "";
  try {
    text = await extractPdfText(buffer);
  } catch (error) {
    return { text: "", error: `exception: ${error instanceof Error ? error.message : String(error)}` };
  }
  if (text || !allowOcr) return { text };
  const pages = scanPages(copy, OCR_PAGES);
  if (!pages.length) return { text: "", error: "no text layer and no JPEG page images (unsupported scan)" };
  if (!(await aiBudgetAllows(env, OCR_MAX_NEURONS + MAX_NEURONS_PER_CALL))) return { text: "", error: "AI: daily neuron budget reached (OCR)" };
  try {
    const result = await transcribe(env.AI, pages);
    await recordAiUsage(env, result.usage, OCR_NEURONS, OCR_MAX_NEURONS);
    if (result.text.length < 40) return { text: "", error: "OCR read no usable text" };
    return { text: result.text, ocr: { modelo: OCR_MODEL, paginas: pages.length } };
  } catch (error) {
    await recordAiUsage(env, undefined, OCR_NEURONS, OCR_MAX_NEURONS);
    return { text: "", error: `AI: OCR ${error instanceof Error ? error.message : String(error)}` };
  }
}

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
      archivo: withdrawn ? { estado: "no disponible", comprobadoEn: new Date().toISOString() } : undefined,
      withdrawn: details.withdrawn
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
    const facts = download.buffer && download.isPdf ? await textFacts(download.buffer, privacyContext(entry)) : undefined;
    return { resumen: entry.resumen, pdfUrl: details.pdfUrl, error: null, fromPdf: false, archivo, refs: facts?.refs, privacidad: facts?.privacidad };
  }

  if (!download.buffer || !download.isPdf) {
    const error = `No PDF text for ${entry.link}: ${download.isPdf ? "too large to parse" : `not a PDF (${download.type})`}`;
    console.error(error);
    return { resumen: SUMMARY_NO_TEXT, pdfUrl: details.pdfUrl, error, fromPdf: false, failure: "scan", archivo };
  }

  const read = await documentText(env, download.buffer, true);
  const text = read.text;
  if (!text) {
    // Summarising only the title makes the model pad it out with invented filler,
    // so keep the entry pending instead.
    const error = `No PDF text for ${entry.link}: ${read.error ?? `no text layer (${download.size}B)`}`;
    console.error(error);
    return {
      resumen: SUMMARY_NO_TEXT,
      pdfUrl: details.pdfUrl,
      error,
      fromPdf: false,
      // A scan the OCR couldn't read now (budget, model) is retried; an unsupported one isn't.
      failure: read.error?.startsWith("AI:") ? "ai" : read.error?.startsWith("exception") ? "unavailable" : "scan",
      archivo
    };
  }
  const summary = await summarizeText(env, text, entry.procedimiento);
  const { resumen, titulo, detalles, error } = summary;
  const ia = summary.ia && read.ocr ? { ...summary.ia, ocr: read.ocr } : summary.ia;
  return {
    resumen,
    titulo,
    detalles,
    ia,
    refs: findReferences(text),
    privacidad: detectPersonalData(text, privacyContext(entry)),
    pdfUrl: details.pdfUrl,
    error,
    fromPdf: true,
    failure: error ? "ai" : undefined,
    archivo
  };
}

async function textFacts(buffer: ArrayBuffer, context: string): Promise<{ refs: Refs; privacidad: Privacidad } | undefined> {
  try {
    const text = await extractPdfText(buffer);
    return { refs: findReferences(text), privacidad: detectPersonalData(text, context) };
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
  // OCR only when the AI is used anyway (the daily run), never for the cheap text scan.
  const read = await documentText(env, await object.arrayBuffer(), useAi);
  if (read.error?.startsWith("exception")) return `PDF text: ${read.error}`;
  const text = read.text;
  setRefs(entry, findReferences(text));
  setPrivacy(entry, detectPersonalData(text, privacyContext(entry)));
  if (!useAi) return null;
  if (!text) return read.error?.startsWith("AI:") ? read.error : `no text: ${read.error ?? "empty"}`;
  const { resumen, titulo, detalles, ia, error } = await summarizeText(env, text, entry.procedimiento);
  if (error) return error;
  entry.resumen = resumen;
  if (ia) entry.ia = read.ocr ? { ...ia, ocr: read.ocr } : ia;
  if (titulo) entry.titulo = titulo;
  if (detalles) entry.detalles = detalles;
  return null;
}

// Entries with a real summary from before key-information extraction was added.
// Also notices that ended without a summary but have a copy: one whose summary kept failing, or a
// scan; up to 3 more tries each. A scan goes first to Tesseract (/admin/tablon/escaneados, free
// and every page) and comes back here, to the AI's OCR, only once Tesseract has tried it twice.
function needsRedo(entry: BoardEntry): boolean {
  if (entry.archivo?.estado !== "guardado") return false;
  if (entry.resumen === SUMMARY_NO_TEXT && (entry.ocrExterno ?? 0) < 2) return false;
  if (entry.resumen === SUMMARY_FAILED || entry.resumen === SUMMARY_NO_TEXT) return (entry.rehecho ?? 0) < MAX_ATTEMPTS && !isRetryable(entry);
  return !entry.detalles || !entry.titulo;
}

function applyResult(entry: BoardEntry, result: ProcessResult): void {
  if (result.detalles) entry.detalles = result.detalles;
  if (result.titulo) entry.titulo = result.titulo;
  if (result.ia) entry.ia = result.ia;
  if (result.refs) setRefs(entry, result.refs);
  if (result.privacidad) setPrivacy(entry, result.privacidad);
}

// New detection results keep what is known about the notice's withdrawal.
function setPrivacy(entry: BoardEntry, found: Privacidad): void {
  const { retiradoEnSede, comprobadoEn } = entry.privacidad ?? {};
  entry.privacidad = { ...found, ...(retiradoEnSede ? { retiradoEnSede } : {}), ...(comprobadoEn ? { comprobadoEn } : {}) };
}

const privacyContext = (entry: BoardEntry) => `${entry.categoria} ${entry.procedimiento} ${entry.titulo ?? ""}`;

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
    return { ok: false, problem: `connection lost (${mensajeDe(error)})` };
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

  if (html) {
    await bucket.put(`${base}.html`, html, {
      httpMetadata: { contentType: "text/html; charset=utf-8" },
      customMetadata: { source, savedAt }
    });
  }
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

// ---------------------------------------------------------------------------
// Changes to documents already copied (src/cambios.ts).

const CHANGE_CHECKS_PER_RUN = 40; // a download each, plus the preview page
const CHANGE_CHECK_GAP_HOURS = 20; // about once a day per notice while it is on the board

function siteUrl(env: Env): string {
  return (env.SITE_URL ?? I.sitio).replace(/\/$/, "");
}

// Downloads a board notice again and compares it with the latest version kept. Returns the change, if any.
async function checkBoardChange(env: Env, entry: BoardEntry, sede: Cortacircuitos): Promise<Cambio | null> {
  const archivo = entry.archivo;
  if (archivo?.estado !== "guardado" || !archivo.sha256) return null;
  const now = new Date().toISOString();
  const details = await fetchDocumentDetails(entry.link);
  if (details.problem) sede.anota(details.problem);
  if (esTransitorio(details.problem)) return null; // not compared: still due next run
  // Withdrawn: the privacy check deals with that; check again tomorrow.
  if (!details.pdfUrl) return ((entry.revisadoEn = now), null);
  const download = await downloadDocument(details.pdfUrl, entry.link, details.cookie);
  sede.anota(download.ok ? null : download.problem);
  if (!download.ok && esTransitorio(download.problem)) return null;
  if (!download.ok || !download.buffer) return ((entry.revisadoEn = now), null);
  entry.revisadoEn = now;
  const sha256 = toHex(await crypto.subtle.digest("SHA-256", download.buffer));
  const anterior = ultimaHuella(archivo.sha256, entry);
  if (sha256 === anterior) return null;
  const cambio = await recordVersion(env.ARCHIVE!, `documentos/${entry.id}`, archivo.clave, entry, sha256, anterior, download, now);
  entry.cambios = [...(entry.cambios ?? []), cambio];
  console.log("board change", entry.id, cambio.version, cambio.texto);
  return cambio;
}

// Stores a new version next to the first copy, compares its text with the previous version and
// adds the change to the public record (<base>.json). The first copy is left as it was.
async function recordVersion(
  bucket: R2Bucket,
  base: string,
  original: string,
  item: Vigilado,
  sha256: string,
  anterior: string,
  download: Extract<Download, { ok: true }>,
  now: string
): Promise<Cambio> {
  const version = siguienteVersion(item);
  const clave = claveVersion(original, version);
  const previousKey = item.cambios?.at(-1)?.clave ?? original;
  const buffer = download.buffer;
  if (buffer) {
    await bucket.put(clave, buffer.slice(0), {
      httpMetadata: { contentType: download.type || "application/octet-stream" },
      customMetadata: { sha256, savedAt: now, version: String(version) }
    });
  } else if (download.stream) {
    await bucket.put(clave, download.stream, {
      httpMetadata: { contentType: download.type || "application/octet-stream" },
      customMetadata: { sha256, savedAt: now, version: String(version) }
    });
  }
  let texto: Cambio["texto"] = "sin comparar";
  let pasajes: { añadido?: string[]; quitado?: string[] } = {};
  if (buffer && download.isPdf && buffer.byteLength <= MAX_BUFFERED_BYTES) {
    try {
      const previous = await (await bucket.get(previousKey))?.arrayBuffer();
      const [antes, despues] = previous ? await Promise.all([extractPdfText(previous), extractPdfText(buffer)]) : ["", ""];
      if (antes.trim() && despues.trim()) {
        const diff = compararTextos(antes, despues);
        texto = diff.igual ? "igual" : "distinto";
        if (!diff.igual) pasajes = { añadido: diff.añadido, quitado: diff.quitado };
      }
    } catch (error) {
      console.error("text comparison failed", clave, error instanceof Error ? error.message : error);
    }
  }
  const cambio: Cambio = { detectadoEn: now, version, clave, bytes: download.size, sha256, anterior, texto, ...pasajes };
  await appendChange(bucket, base, cambio);
  return cambio;
}

async function appendChange(bucket: R2Bucket, base: string, cambio: Cambio): Promise<void> {
  const record = await bucket.get(`${base}.json`);
  if (!record) return;
  const data = JSON.parse(await record.text()) as { cambios?: Cambio[] };
  data.cambios = [...(data.cambios ?? []), cambio];
  await bucket.put(`${base}.json`, JSON.stringify(data, null, 2), { httpMetadata: { contentType: "application/json; charset=utf-8" } });
}

// A newspaper issue the server says has changed: streamed (they are 10–40 MB) to the next version's
// key while it is hashed; dropped again if the bytes turn out to be the same. Too large to compare
// their text here, so the change is recorded as "sin comparar".
async function prensaVersion(bucket: R2Bucket, p: Publicacion, response: Response): Promise<Cambio | null> {
  if (!p.copia || !response.body) return null;
  const now = new Date().toISOString();
  const version = siguienteVersion(p);
  const clave = claveVersion(p.copia.clave, version);
  const digest = new crypto.DigestStream("SHA-256");
  const [toBucket, toHash] = response.body.tee();
  const hashing = toHash.pipeTo(digest);
  const stored = await bucket.put(clave, toBucket, { httpMetadata: { contentType: response.headers.get("content-type") ?? "application/pdf" } });
  await hashing;
  const sha256 = toHex(await digest.digest);
  const anterior = ultimaHuella(p.copia.sha256, p);
  if (sha256 === anterior) {
    await bucket.delete(clave);
    return null;
  }
  const cambio: Cambio = { detectadoEn: now, version, clave, bytes: stored?.size ?? 0, sha256, anterior, texto: "sin comparar" };
  await appendChange(bucket, `prensa/${p.id}`, cambio);
  return cambio;
}

async function alertChanges(env: Env, fuente: string, lines: string[]): Promise<void> {
  if (!lines.length) return;
  const text = `El Ayuntamiento ha cambiado ${lines.length === 1 ? "un documento" : `${lines.length} documentos`} después de que se guardara su copia (${fuente}). Las dos versiones se conservan.\n\n${lines.join("\n")}\n\nTodos los cambios: ${siteUrl(env)}/cambios`;
  await sendOperatorEmail(env, `Documentos cambiados después de publicarse (${fuente})`, text).catch((error) => console.error("change alert not sent", error));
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

// A bearer token for one narrow job (OCR_TOKEN: the OCR workflow), compared in constant time.
async function hasToken(request: Request, expected: string | undefined): Promise<boolean> {
  const header = request.headers.get("authorization") ?? "";
  const provided = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!expected || !provided) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(provided)), crypto.subtle.digest("SHA-256", enc.encode(expected))]);
  return crypto.subtle.timingSafeEqual(a, b);
}

// The operator: logged in by Cloudflare Access (src/access.ts, the browser on /admin), or a script
// with ADMIN_TOKEN as a bearer token.
async function isAuthorized(request: Request, env: Env): Promise<boolean> {
  if (await accessEmail(request, env)) return true;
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
  // Since when the runs have failed in a row (src/health.ts: an unreachable portal is reported
  // only once it lasts).
  failingSince?: string | null;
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
  const previous = status.lastError ? await loadStatus(env) : null;
  status.failingSince = status.lastError ? (previous?.lastError ? previous.failingSince ?? previous.lastRun ?? status.lastRun : status.lastRun) : null;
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
  // The portal sometimes refuses a connection (Cloudflare 522) and answers the next one.
  let response: Response | null = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      response = await fetch(BOARD_URL, { headers: { "User-Agent": USER_AGENT } });
      if (response.ok || attempt === 3) break;
    } catch (error) {
      if (attempt === 3) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 3000 * attempt));
  }
  if (!response) throw new Error("tablón: HTTP 0 (sin respuesta)");

  if (!response.ok) {
    throw new Error(`tablón: HTTP ${response.status}`);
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

  // The board always shows something: an empty one is a maintenance page or a new design.
  if (!entries.length) throw new Error("tablón: la página no tiene ningún anuncio (¿mantenimiento, o ha cambiado su diseño?)");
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
  // A connection that drops is one more answer for the caller, not an exception that ends its run.
  let response: Response;
  let html: string;
  try {
    response = await fetch(link, { headers: { "User-Agent": USER_AGENT } });
    if (!response.ok) return { title: "", html: "", pdfUrl: null, cookie: null, problem: `preview page HTTP ${response.status}` };
    html = await response.text();
  } catch (error) {
    return { title: "", html: "", pdfUrl: null, cookie: null, problem: `preview page: connection lost (${mensajeDe(error)})` };
  }

  const cookie = extractSessionCookie(response.headers.get("set-cookie"));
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

type Extraction = { resumen: string; titulo?: string; detalles?: Detalles; ia?: AiProvenance; error: string | null };

async function summarizeText(env: Env, text: string, title: string): Promise<Extraction> {
  if (!text) {
    return { resumen: "Resumen no disponible por falta de contenido.", error: null };
  }

  // Never go past the free daily allowance: on Workers Paid, extra neurons are billed.
  if (!(await aiBudgetAllows(env))) {
    return { resumen: SUMMARY_FAILED, error: AI_BUDGET_ERROR };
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
    if (extraction) return { ...extraction, ia: { modelo: SUMMARY_MODEL, prompt: await promptVersion(), generadoEn: new Date().toISOString() }, error: null };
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
// Per instance (var AI_DAILY_NEURONS): instances on one account share the 10,000 free neurons a day,
// so their limits must add up to less than that.
const AI_DAILY_NEURONS_DEFAULT = 8000;
// On a catch-up day (aiBoostToday), per run: Pleno minutes re-read (no AI, but they feed the
// topics), Pleno topic calls and scanned normativa pages. Within the CPU of one run.
const BOOST_PLENO_REPARSE = 48;
const BOOST_TEMAS_CALLS = 60;
const BOOST_NORMATIVA_OCR_PAGES = 60;
// Background jobs (Pleno topics, normativa) stop while less than this is left of the day's allowance.
const AI_RESERVE_FOR_SUMMARIES = 3000;
const AI_BUDGET_ERROR = "AI: daily neuron budget reached";
// @cf/meta/llama-3.3-70b-instruct-fp8-fast: neurons per token, from its published price.
const NEURONS_PER_INPUT_TOKEN = 26668 / 1e6;
const NEURONS_PER_OUTPUT_TOKEN = 204805 / 1e6;
// Worst case for one call: ~7k input tokens (PDF_TEXT_LIMIT) and max_tokens of output.
const MAX_NEURONS_PER_CALL = Math.ceil(7500 * NEURONS_PER_INPUT_TOKEN + 2500 * NEURONS_PER_OUTPUT_TOKEN);

type AiUsage = { prompt_tokens?: number; completion_tokens?: number; neurons?: number };

function aiUsageKey(): string {
  return `aiNeurons:${new Date().toISOString().slice(0, 10)}`;
}

async function aiNeuronsToday(env: Env): Promise<number> {
  return Number((await env.TRANSPARENCIA_KV.get(aiUsageKey())) ?? 0) || 0;
}

// The catch-up day (vars AI_BOOST_DAY and AI_BOOST_NEURONS): it ends by itself at 00:00 UTC.
function aiBoostToday(env: Env): boolean {
  return Boolean(env.AI_BOOST_DAY) && env.AI_BOOST_DAY === new Date().toISOString().slice(0, 10) && Number(env.AI_BOOST_NEURONS) > 0;
}

function aiDailyLimit(env: Env): number {
  return aiBoostToday(env) ? Number(env.AI_BOOST_NEURONS) : Number(env.AI_DAILY_NEURONS ?? AI_DAILY_NEURONS_DEFAULT);
}

async function aiBudgetAllows(env: Env, need = MAX_NEURONS_PER_CALL): Promise<boolean> {
  return (await aiNeuronsToday(env)) + need <= aiDailyLimit(env);
}

async function recordAiUsage(env: Env, usage: AiUsage | undefined, rates = { input: NEURONS_PER_INPUT_TOKEN, output: NEURONS_PER_OUTPUT_TOKEN }, worstCase = MAX_NEURONS_PER_CALL): Promise<void> {
  const used =
    typeof usage?.neurons === "number"
      ? usage.neurons
      : usage && typeof usage.prompt_tokens === "number" && typeof usage.completion_tokens === "number"
        ? usage.prompt_tokens * rates.input + usage.completion_tokens * rates.output
        : worstCase;
  countNeurons(used);
  const total = (await aiNeuronsToday(env)) + Math.ceil(used);
  await env.TRANSPARENCIA_KV.put(aiUsageKey(), String(total), { expirationTtl: 3 * 24 * 3600 });
}

// The model sometimes writes labels like JSON keys: "FechaDeLaSesión", "fecha_2".
// Cloudflare numbers weekdays from 1 = Sunday: names avoid the ambiguity.
const CONTRACTS_CRON = "0 5 * * MON";

// ---------------------------------------------------------------------------------------
// Health check (src/health.ts): daily, after the 06:00 run. Alerts go to the operator's
// Telegram chat (linked from /admin) and e-mail.

async function workflowProblems(now: number, token?: string): Promise<Problem[]> {
  const repo = REPO_URL.replace("https://github.com/", "");
  const headers: Record<string, string> = { "user-agent": USER_AGENT, accept: "application/vnd.github+json", ...(token ? { authorization: `Bearer ${token}` } : {}) };
  const api = (path: string) => fetch(`https://api.github.com/repos/${repo}/actions/workflows/${path}`, { headers, signal: AbortSignal.timeout(15000) });
  // [file, label, days without a run that are still normal, days a failed run is tolerated while
  // an earlier one succeeded]. The inventory needs the e-office to answer GitHub's machines, and
  // it sometimes doesn't (it walks fine from elsewhere): a failed week is only reported once
  // there has been no good run for two. The tenders' source (PLACSP) is down for a day or two now
  // and then, and the next good run reads what was missed: reported after four days.
  const expected: [string, string, number, number?][] = [
    ["licitaciones.yml", "Licitaciones (GitHub)", 2, 4],
    ["ocr-junta.yml", "OCR de la Junta (GitHub)", 2],
    ["ocr-normativa.yml", "OCR de la normativa (GitHub)", 2],
    ["domicilios.yml", "Domicilio de las empresas (GitHub)", 9],
    ["hacienda.yml", "Deuda y cuentas de Hacienda (GitHub)", 35],
    ["vigilancia.yml", "Vigilancia externa (GitHub)", 2],
    ["dependencias.yml", "Seguridad de las dependencias (GitHub)", 2],
    ["datos.yml", "Copia semanal de datos (GitHub)", 9],
    ["inventario-sede.yml", "Inventario de la sede (GitHub)", 9, 16],
    ["conprel.yml", "Presupuestos CONPREL (GitHub)", 35],
    ["vecinos.yml", "Contratos de los vecinos (GitHub)", 9],
    ["keepalive.yml", "Mantener activos los flujos (GitHub)", 35]
  ];
  const out: Problem[] = [];
  for (const [file, label, maxDays, toleratedDays] of expected) {
    try {
      const r = await api(`${file}/runs?per_page=${toleratedDays ? 10 : 1}&exclude_pull_requests=true`);
      if (r.status === 404) continue; // not created yet
      // A refused request says nothing about the workflow. Without a token that is GitHub's limit
      // for anonymous requests (shared with others on the same IP): not reported. With one, the
      // token itself is wrong or expired, and that is reported once.
      if (!r.ok) {
        if (token) return [{ fuente: "GitHub", detalle: `no se pudo consultar el estado de los flujos (${r.status}): revisa GITHUB_TOKEN` }];
        return out;
      }
      const data = (await r.json()) as { workflow_runs?: { conclusion: string | null; status: string; created_at: string; html_url: string }[] };
      const run = data.workflow_runs?.[0];
      if (!run) {
        // A workflow added recently may not have reached its first scheduled run yet.
        const w = await api(file);
        const created = w.ok ? Date.parse(((await w.json()) as { created_at?: string }).created_at ?? "") : NaN;
        if (Number.isFinite(created) && (now - created) / 86400000 <= maxDays) continue;
        out.push({ fuente: label, detalle: "nunca se ha ejecutado" });
        continue;
      }
      const days = (now - Date.parse(run.created_at)) / 86400000;
      if (days > maxDays) out.push({ fuente: label, detalle: `no se ejecuta desde hace ${Math.round(days)} días (¿desactivado por GitHub?)` });
      else if (run.status === "completed" && run.conclusion !== "success" && run.conclusion !== "skipped") {
        const good = toleratedDays ? data.workflow_runs?.find((r) => r.conclusion === "success") : undefined;
        if (good && (now - Date.parse(good.created_at)) / 86400000 <= toleratedDays!) continue;
        out.push({ fuente: label, detalle: `la última ejecución terminó en «${run.conclusion}»${toleratedDays ? ` (ninguna correcta en ${toleratedDays} días)` : ""}: ${run.html_url}` });
      }
    } catch {
      // GitHub unreachable: not the site's problem
    }
  }
  return out;
}

async function healthProblems(env: Env): Promise<Problem[]> {
  const kv = env.TRANSPARENCIA_KV;
  const get = async (key: string) => { try { return JSON.parse((await kv.get(key)) ?? "null"); } catch { return null; } };
  const now = Date.now();
  const [status, bopStatus, contratosStatus, plenosStatus, normativaStatus, juntaStatus, copias, entries, bop, contracts, plenos, junta, nuevos, ordenesStatus, ordenes] = await Promise.all([
    get("status"), get("bopStatus"), get("contratosStatus"), get("plenosStatus"), get("normativaStatus"), get("juntaStatus"), get("contratosCopias"),
    loadPublicEntries(env), loadPublicBop(env), loadContracts(kv), loadSessions(kv), I.actasJunta ? loadJunta(kv) : Promise.resolve([]), get("mayoresNuevos"),
    get("juntaOrdenesSync"), I.ordenesJunta ? loadOrdenes(kv) : Promise.resolve([])
  ]);
  const max = (dates: (string | null | undefined)[]) => dates.filter((d): d is string => Boolean(d)).sort().pop() ?? null;
  const budget = /neuron budget|presupuesto diario/i;
  const extra: Problem[] = [...(await workflowProblems(now, env.GITHUB_TOKEN))];
  const relay = await relayProblem(env.SEDE_RELAY_URL);
  if (relay) extra.push({ fuente: "Relé de la sede", detalle: relay });
  const digest = await ultimoResumen(env);
  if (digest && now - Date.parse(digest) > 60 * 3600_000) extra.push({ fuente: "Canal de Telegram", detalle: `sin resumen diario desde el ${digest}` });
  for (const key of await enCuarentena(kv)) extra.push({ fuente: "Datos guardados", detalle: `«${key}» estaba dañado: se recuperó de la copia o se empezó de nuevo; el valor dañado está en KV «cuarentena:${key}» (30 días)` });
  const pending = unreadMajor(nuevos).length;
  if (pending) extra.push({ fuente: "Contratos mayores", detalle: `${pending} ${pending === 1 ? "contrato nuevo publicado" : "contratos nuevos publicados"} en la sede, pendientes de leer (están en /empresas)` });
  return checkHealth({
    now,
    statuses: {
      // Daily jobs: late after 26 h. The e-office (board, transparency section) answers 52x now
      // and then to Cloudflare's machines while it answers everyone else: reported once two daily
      // runs in a row have failed (failingSince 20 h or more back).
      tablon: { status, maxHours: 26, label: "Tablón de anuncios", ignoreErrors: budget, transient: { pattern: TRANSITORIO, hours: 20 } },
      // The BOP's server is out of reach for an hour now and then: the same.
      bop: { status: bopStatus, maxHours: 26, label: "BOP de Sevilla", transient: { pattern: TRANSITORIO, hours: 20 } },
      copias: { status: copias, maxHours: 26, label: "Copias de contratos" },
      normativa: { status: normativaStatus, maxHours: 26, label: "Normativa", ignoreErrors: budget, transient: { pattern: TRANSITORIO, hours: 20 } },
      ...(I.actasJunta ? { junta: { status: juntaStatus, maxHours: 26, label: "Junta de Gobierno", transient: { pattern: TRANSITORIO, hours: 20 } } } : {}),
      // From the first run on (added in December 2026).
      ...(I.ordenesJunta && ordenesStatus ? { ordenes: { status: ordenesStatus, maxHours: 26, label: "Órdenes del día de la Junta", transient: { pattern: TRANSITORIO, hours: 20 } } } : {}),
      ...(I.contratosMenores ? { contratos: { status: contratosStatus, maxHours: 8 * 24, label: "Contratos menores" } } : {}),
      ...(I.actasPleno ? { plenos: { status: plenosStatus, maxHours: 8 * 24, label: "Pleno" } } : {})
    },
    newest: [
      { label: "Tablón de anuncios", date: max(entries.map((e) => e.fechaPublicacion)), maxDays: 10 },
      { label: "BOP de Sevilla", date: max(bop.map((n) => n.fecha)), maxDays: 60 },
      // The state's feed, not this council's tenders: it has entries every working day. When it
      // freezes (14 December 2026) the workflow still ends well, having read the same page again.
      ...(licitacionesLeidas ? [{ label: "Licitaciones (datos abiertos de la Plataforma de Contratación)", date: licitacionesLeidas.slice(0, 10), maxDays: 5 }] : []),
      ...(I.contratosMenores ? [{ label: "Contratos menores", date: max(contracts.map((c) => c.fecha)), maxDays: 45 }] : []),
      ...(I.actasPleno ? [{ label: "Pleno", date: max(plenos.map((s) => s.fecha)), maxDays: 100 }] : []),
      ...(I.actasJunta ? [{ label: "Junta de Gobierno", date: max(junta.map((s) => s.fecha)), maxDays: 45 }] : []),
      // An agenda nearly every week, though none in August.
      ...(I.ordenesJunta && ordenesStatus ? [{ label: "Órdenes del día de la Junta", date: max(ordenes.map((o) => o.fecha)), maxDays: 40 }] : [])
    ],
    extra
  });
}

async function runHealthCheck(env: Env) {
  const problems = await healthProblems(env);
  const last = JSON.parse((await env.TRANSPARENCIA_KV.get("salud")) ?? "null") as { firma?: string; enviado?: string } | null;
  const now = Date.now();
  const state = { firma: signature(problems), enviado: last?.enviado, revisado: new Date(now).toISOString(), problemas: problems };
  if (shouldSend(problems, last, now)) {
    const origin = (env.SITE_URL ?? I.sitio).replace(/\/$/, "");
    const text = alertText(problems, origin);
    const chat = await env.TRANSPARENCIA_KV.get("telegramAdmin");
    const sent: string[] = [];
    if (chat && env.TELEGRAM_BOT_TOKEN) {
      try { await tgApi(env, "sendMessage", { chat_id: Number(chat), text, link_preview_options: { is_disabled: true } }); sent.push("telegram"); } catch (e) { console.error("health telegram", e); }
    }
    const mail = await sendOperatorEmail(env, problems.length ? `Transparencia: ${problems.length} problema(s)` : "Transparencia: todo funciona", text);
    if (!mail) sent.push("email");
    if (sent.length) state.enviado = new Date(now).toISOString();
  }
  await env.TRANSPARENCIA_KV.put("salud", JSON.stringify(state));
  return state;
}

// ---------------------------------------------------------------------------------------
// New major contracts: weekly, the e-office contracts section (contratosMayores) is listed and
// any document not yet in instancias/<slug>/contratos-mayores.json is archived and listed on
// /empresas as pending (reading them stays a checked, manual step: see tools/sede).

async function detectMajorContracts(env: Env) {
  if (!I.contratosMayores || !env.ARCHIVE) return { skipped: true };
  const kv = env.TRANSPARENCIA_KV;
  const state = (JSON.parse((await kv.get("mayoresNuevos")) ?? "null") ?? { pendientes: [] }) as { pendientes: { id: string; titulo: string; enlace: string; detectado: string; copia?: string }[]; revisado?: string };
  const known = majorDone;
  state.pendientes = unreadMajor(state);
  const listing = await listCategory(new Session(USER_AGENT), I.contratosMayores, {});
  let added = 0;
  for (const link of listing.links) {
    const id = link.slice(-36);
    if (known.has(id) || state.pendientes.some((p) => p.id === id) || added >= 8) continue;
    const details = await fetchDocumentDetails(link);
    const download = details.pdfUrl ? await downloadDocument(details.pdfUrl, link, details.cookie) : null;
    const record = download?.ok ? await storeArchive(env.ARCHIVE, `contratos/${id}`, link, details.html, download, { id, titulo: details.title, enlace: link }) : null;
    state.pendientes.push({ id, titulo: details.title || "Contrato", enlace: link, detectado: new Date().toISOString(), copia: record && "clave" in record ? record.clave : undefined });
    added += 1;
  }
  state.revisado = new Date().toISOString();
  await kv.put("mayoresNuevos", JSON.stringify(state));
  return { listed: listing.links.length, pending: state.pendientes.length, added };
}

// Junta de Gobierno minutes (src/juntaSync.ts): daily, new ones and the archive copies.
const JUNTA_CRON = "10 4 * * *";

async function runJuntaSync(env: Env, options: { force?: boolean } = {}) {
  const status = await syncJunta(env.TRANSPARENCIA_KV, {
    userAgent: USER_AGENT,
    fetchDocumentDetails,
    downloadDocument,
    extractPdfText,
    readArchive: async (key) => (await env.ARCHIVE?.get(key))?.arrayBuffer() ?? null,
    archive: (base, source, html, download, fields) => storeArchive(env.ARCHIVE!, base, source, html, download, fields),
    hide: () => personNames(env),
    ocrText: (id) => env.TRANSPARENCIA_KV.get(`junta-ocr/${id}`)
  }, options);
  // The agendas (src/juntaOrdenes.ts) after the minutes, in the same run.
  const ordenes = await syncOrdenes(env.TRANSPARENCIA_KV, { userAgent: USER_AGENT, fetchDocumentDetails, downloadDocument, extractPdfText, hide: () => personNames(env) });
  return { ...status, ordenes, lastError: ("lastError" in status ? status.lastError : null) ?? ordenes.error };
}

// Junta de Gobierno agreements that name a company (by its /empresas slug), newest first.
function juntaMentions(sessions: Awaited<ReturnType<typeof loadJunta>>, slug: string): JuntaMention[] {
  return dedupeJunta(sessions)
    .flatMap((s) => s.puntos.filter((p) => p.empresas.some((e) => companySlug(e) === slug)).map((p) => ({ fecha: s.fecha, titulo: p.titulo, importe: p.importe, url: `/junta-de-gobierno/${s.id}#p-${p.numero}`, senales: p.senales.map((x) => SENALES[x].nombre) })))
    .slice(0, 60);
}

// How many Junta de Gobierno agreements name each company (by its /empresas slug).
function juntaCounts(sessions: Awaited<ReturnType<typeof loadJunta>>): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of dedupeJunta(sessions))
    for (const p of s.puntos) for (const slug of new Set(p.empresas.map(companySlug))) out.set(slug, (out.get(slug) ?? 0) + 1);
  return out;
}

// Transfers to the council's own companies (economic article 44) in each year's final accounts.
function companyTransfers(): Transferencia[] {
  const years = (budgetData as unknown as { años: Record<string, { liquidacion?: { gastosArticulos?: Record<string, number> } }> }).años;
  return Object.entries(years)
    .filter(([, v]) => v.liquidacion?.gastosArticulos)
    .map(([y, v]) => ({ año: Number(y), importe: v.liquidacion!.gastosArticulos!["44"] ?? 0 }))
    .sort((a, b) => a.año - b.año);
}

// Every Junta de Gobierno and Pleno item, board notice and BOP notice, as the text
// /sociedades-municipales searches for company names and tax ids.
async function minutesItems(env: Env): Promise<Mencion[]> {
  const [junta, plenos, entries, bop] = await Promise.all([I.actasJunta ? loadJunta(env.TRANSPARENCIA_KV) : Promise.resolve([]), I.actasPleno ? loadSessions(env.TRANSPARENCIA_KV) : Promise.resolve([]), loadPublicEntries(env), loadPublicBop(env)]);
  const day = (d: string) => {
    const t = dateValue(d);
    return Number.isFinite(t) && t > 0 ? new Date(t).toISOString().slice(0, 10) : null;
  };
  return [
    ...entries.map((e): Mencion => ({ fecha: day(e.fechaPublicacion), fuente: "Tablón", titulo: entryTitle(e), texto: [e.titulo, e.resumen, ...(e.detalles?.datos ?? []).map((d) => d.valor), ...(e.detalles?.puntos ?? []).map((p) => p.texto)].join(" "), importe: null, url: `/p/${encodeURIComponent(e.id)}` })),
    ...bop.map((b): Mencion => ({ fecha: b.fecha.slice(0, 10), fuente: "BOP", titulo: b.titulo, texto: "", importe: null, url: `/bop/${b.cve}` })),
    ...dedupeJunta(junta).flatMap((s) => s.puntos.map((p): Mencion => ({ fecha: s.fecha, fuente: "Junta de Gobierno", titulo: p.titulo, texto: `${p.empresas.join(" ")} ${p.acuerdo ?? ""}`, importe: p.importe, url: `/junta-de-gobierno/${s.id}#p-${p.numero}` }))),
    ...dedupe(plenos).flatMap((s, _, all) => s.puntos.map((p): Mencion => ({ fecha: s.fecha, fuente: "Pleno", titulo: p.titulo, texto: "", importe: null, url: `${sessionHref(s, all)}#${puntoAnchor(p)}` })))
  ];
}

// Names of natural persons who won contracts (never shown in Junta extracts).
async function personNames(env: Env): Promise<string[]> {
  const all = await loadContracts(env.TRANSPARENCIA_KV);
  const pub = await publicContracts(all, env.PSEUDONYM_KEY);
  const persons = new Set(pub.filter((c) => c.personaFisica).map((c) => c.id));
  return [...new Set(all.filter((c) => persons.has(c.id) && c.adjudicatario).map((c) => c.adjudicatario!.trim()))];
}

// Company name -> its /empresas slug, when it has a page there.
let companyCache: { at: number; slugs: Set<string> } | null = null;
async function companyLookup(env: Env): Promise<(name: string) => string | null> {
  if (!companyCache || Date.now() - companyCache.at > 600000) {
    companyCache = { at: Date.now(), slugs: new Set(buildCompanies(await loadPublicContracts(env)).companies.map((c) => c.slug)) };
  }
  const slugs = companyCache.slugs;
  return (name) => {
    const slug = companySlug(name);
    return slugs.has(slug) ? slug : null;
  };
}

// Pleno minutes (src/plenoSync.ts): Mondays, after the contracts.
const PLENOS_CRON = "45 5 * * MON";
// Sessions from an older parser, read again from their copy (src/plenoSync.ts): a few each day.
const PLENOS_REPARSE_CRON = "20 5 * * *";

function runPlenosSync(env: Env, options: { force?: boolean } = {}) {
  return syncPlenos(env.TRANSPARENCIA_KV, {
    userAgent: USER_AGENT,
    fetchDocumentDetails,
    downloadDocument,
    extractPdfText,
    readArchive: async (key) => (await env.ARCHIVE?.get(key))?.arrayBuffer() ?? null,
    archive: (base, source, html, download, fields) => storeArchive(env.ARCHIVE!, base, source, html, download, fields)
  }, options);
}

// Copies of the budget documents cited on /presupuesto (src/annexes.ts): archived once each,
// a few per run, after the Pleno minutes.
async function archiveAnnexes(env: Env) {
  const archived: string[] = [];
  const failed: string[] = [];
  if (!env.ARCHIVE) return { archived, failed };
  for (const doc of annexDocuments()) {
    if (archived.length >= 6) break;
    if (await env.ARCHIVE.head(`presupuestos/${doc.id}.json`)) continue;
    const details = await fetchDocumentDetails(doc.enlace);
    const download = details.pdfUrl ? await downloadDocument(details.pdfUrl, doc.enlace, details.cookie) : null;
    if (!download?.ok) { failed.push(doc.id); continue; }
    await storeArchive(env.ARCHIVE, `presupuestos/${doc.id}`, doc.enlace, details.html, download, { id: doc.id, titulo: doc.titulo, enlace: doc.enlace });
    archived.push(doc.id);
  }
  return { archived, failed };
}

// Copies of minor-contract notices that the weekly sync never downloaded (the first 1,438
// were loaded offline with tools/contratos, without archiving): a batch per daily run,
// newest first. An id that failed 3 times is retried after the others, so a notice
// withdrawn from the portal doesn't use up the batch but is never given up on. The
// batch stops after 3 failures in a row: the portal is probably down, and failures counted
// then would say nothing about the notices.
const CONTRACT_COPIES_PER_RUN = 150; // daily (40 an hour until 2026-12-17); 2 portal requests each
const CONTRACT_COPY_MAX_FAILURES = 3;
const CONTRACT_COPY_FAILURES_IN_A_ROW = 3;

async function archiveMissingContracts(env: Env, { limit = CONTRACT_COPIES_PER_RUN, retryFailed = false, until = Infinity } = {}) {
  const result = { archived: [] as string[], failed: [] as string[], missing: 0, lastError: null as string | null };
  if (!env.ARCHIVE || !I.contratosMenores) return result;
  const archived = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await env.ARCHIVE.list({ prefix: "contratos/", cursor });
    for (const o of page.objects) if (o.key.endsWith(".json")) archived.add(o.key.slice(10, -5));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);

  const state = JSON.parse((await env.TRANSPARENCIA_KV.get("contratosCopias")) ?? "{}") as { fallos?: Record<string, number>; problemas?: Record<string, string> };
  const failures = state.fallos ?? {};
  const problems = state.problemas ?? {};
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  // The portal throttles bursts (it answers with an HTML page instead of the file): a pause
  // between notices, and one retry after a longer one.
  const copy = async (contract: (typeof todo)[number]) => {
    const details = await fetchDocumentDetails(contract.url);
    const download = details.pdfUrl ? await downloadDocument(details.pdfUrl, contract.url, details.cookie) : null;
    if (!download?.ok || !download.isPdf) throw new Error(details.problem ?? (download?.ok ? "no es un PDF" : download?.problem ?? "sin enlace"));
    await storeArchive(env.ARCHIVE!, `contratos/${contract.id}`, contract.url, details.html, download, {
      id: contract.id,
      titulo: contract.titulo,
      fechaPublicacion: contract.fecha,
      enlace: contract.url
    });
  };
  // Those that failed 3 times go last: retried with what the run leaves, so a few withdrawn
  // notices (three failures in a row end the batch) don't hold up the others every day.
  const givenUp = (c: { id: string }) => (failures[c.id] ?? 0) >= CONTRACT_COPY_MAX_FAILURES;
  const missing = (await loadContracts(env.TRANSPARENCIA_KV)).filter((c) => !archived.has(c.id));
  const todo = [...missing.filter((c) => !givenUp(c)), ...missing.filter(givenUp)];
  result.missing = todo.length;
  let inARow = 0;
  for (const contract of todo) {
    if (result.archived.length + result.failed.length >= limit || Date.now() > until) break;
    if (!retryFailed && givenUp(contract)) continue;
    if (inARow >= CONTRACT_COPY_FAILURES_IN_A_ROW) break;
    if (result.archived.length + result.failed.length) await pause(1500);
    try {
      await copy(contract).catch(async () => {
        await pause(10000);
        await copy(contract);
      });
      delete failures[contract.id];
      delete problems[contract.id];
      result.archived.push(contract.id);
      inARow = 0;
    } catch (error) {
      console.error("contract copy failed", contract.id, error);
      problems[contract.id] = (error instanceof Error ? error.message : String(error)).slice(0, 200);
      result.failed.push(contract.id);
      inARow += 1;
    }
  }
  // A run that copied nothing and only got server errors or timeouts saw the e-office down
  // (HTTP 522 for hours at a time): that is not the notices' fault, so it costs them no try.
  // Otherwise three outage hours in a row would leave the first notices in line marked as
  // impossible to copy, retried only by the daily run.
  const outage = !result.archived.length && result.failed.every((id) => esTransitorio(problems[id]));
  // Reported as a failure of the run, so a recovery pass tries again today.
  if (outage && result.failed.length) result.lastError = problems[result.failed[0]];
  if (!outage) for (const id of result.failed) failures[id] = (failures[id] ?? 0) + 1;
  result.missing -= result.archived.length;
  await env.TRANSPARENCIA_KV.put("contratosCopias", JSON.stringify({ fallos: failures, problemas: problems, ultimaEjecucion: new Date().toISOString(), faltan: result.missing }));
  console.log("archiveMissingContracts", JSON.stringify(result));
  return result;
}

// Notices the sync couldn't parse (contratosSync.noText: award decrees before the decree
// parser, scans before OCR) are read again from their archived copy; the ones that parse join
// the list. Up to 3 tries each (KV contratosRevision). Runs daily with the board: a scan is read
// with the AI only while the reserve for the board's summaries is still free.
// Re-read the 2024-template notices (plantilla "2020") from their archived copies, in id order,
// and merge what the parser finds now (mergeContractFields). Text layer only: these notices all
// have one, so it costs no AI. One KV write per batch.
const FIELDS_REREAD_BATCH = 25;
async function rereadContractFields(env: Env, after: string, limit: number) {
  const all = (await loadContracts(env.TRANSPARENCIA_KV)).filter((c) => c.plantilla === "2020").map((c) => c.id).sort();
  const todo = all.filter((id) => id > after).slice(0, limit);
  const patch: Record<string, Record<string, unknown>> = {};
  const sinCopia: string[] = [];
  const sinLeer: string[] = [];
  for (const id of todo) {
    const object = await env.ARCHIVE?.get(`contratos/${id}.pdf`);
    if (!object) {
      sinCopia.push(id);
      continue;
    }
    const read = await documentText(env, await object.arrayBuffer(), false);
    const parsed = read.text ? parseNotice(read.text, `${I.sede}/preview-document/${id}`) : null;
    if (!parsed || parsed.plantilla !== "2020") {
      sinLeer.push(id);
      continue;
    }
    patch[id] = { tramitacion: parsed.tramitacion ?? null, tipoContrato: parsed.tipoContrato ?? null, duracion: parsed.duracion ?? null, organo: parsed.organo ?? null, cpv: parsed.cpv ?? null, adjudicatario: parsed.adjudicatario };
  }
  const merged = await mergeContractFields(env.TRANSPARENCIA_KV, patch);
  const last = todo[todo.length - 1];
  const done = last ? all.indexOf(last) + 1 : all.length;
  return { total: all.length, hechos: done, leidos: Object.keys(patch).length, actualizados: merged.updated, campos: merged.fields, sinCopia, sinLeer, siguiente: done < all.length ? last : null };
}

// The fields added after the December 2026 audit (src/contracts.ts): VAT as the document states
// it and the company's CIF. Every contract with a text layer is read again from its archived copy
// by the daily run, CONTRACT_REREAD_PER_RUN at a time, until all carry CONTRACT_FIELDS_VERSION
// (scans keep what they have: their figures stay as published, VAT unknown). The published
// amount is never changed here.
const CONTRACT_FIELDS_VERSION = 2;
const CONTRACT_REREAD_PER_RUN = 300;
async function rereadPendingContracts(env: Env, until = Infinity) {
  if (!env.ARCHIVE) return { pendientes: 0 };
  const contracts = await loadContracts(env.TRANSPARENCIA_KV);
  const todo = contracts.filter((c) => (c.campos ?? 0) < CONTRACT_FIELDS_VERSION).slice(0, CONTRACT_REREAD_PER_RUN);
  const patch: Record<string, Record<string, unknown>> = {};
  let sinCopia = 0;
  for (const c of todo) {
    if (Date.now() > until) break;
    const object = await env.ARCHIVE.get(`contratos/${c.id}.pdf`);
    if (!object) {
      sinCopia += 1;
      continue; // retried when the copy exists
    }
    const read = await documentText(env, await object.arrayBuffer(), false);
    const parsed = read.text ? parseNotice(read.text, c.url) : null;
    const fields: Record<string, unknown> = { campos: CONTRACT_FIELDS_VERSION };
    if (parsed) {
      Object.assign(fields, { cif: parsed.cif ?? null, ivaIncluido: parsed.ivaIncluido ?? null, importeSinIva: parsed.importeSinIva ?? null, importeConIva: parsed.importeConIva ?? null, cifrasNoCuadran: parsed.cifrasNoCuadran ?? null });
      // The published amount stays: a difference is logged for review, never applied.
      if ((parsed.importe ?? null) !== (c.importe ?? null)) console.warn(`contrato ${c.id}: importe publicado ${c.importe}, releído ${parsed.importe}`);
      if (parsed.plantilla === "2020") Object.assign(fields, { tramitacion: parsed.tramitacion ?? null, tipoContrato: parsed.tipoContrato ?? null, duracion: parsed.duracion ?? null, organo: parsed.organo ?? null, cpv: parsed.cpv ?? null });
    }
    patch[c.id] = fields;
  }
  const merged = await mergeContractFields(env.TRANSPARENCIA_KV, patch);
  const left = contracts.filter((c) => (c.campos ?? 0) < CONTRACT_FIELDS_VERSION).length - Object.keys(patch).length;
  return { releidos: Object.keys(patch).length, actualizados: merged.updated, campos: merged.fields, sinCopia, pendientes: left };
}

// Only these fields are merged, and only as strings or null; the awardee only where the
// stored contract has none (the notices whose label the parser used to miss). Ids not in the
// list are ignored. Running it twice changes nothing the second time.
const MERGEABLE_FIELDS = ["tramitacion", "tipoContrato", "duracion", "organo", "cpv"] as const;
// Typed fields of the re-read: a CIF only in a legal entity's form, numbers, flags.
const TYPED_FIELDS: Record<string, (v: unknown) => boolean> = {
  cif: (v) => v === null || (typeof v === "string" && /^[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]$/.test(v)),
  ivaIncluido: (v) => v === null || typeof v === "boolean",
  importeSinIva: (v) => v === null || (typeof v === "number" && Number.isFinite(v)),
  importeConIva: (v) => v === null || (typeof v === "number" && Number.isFinite(v)),
  cifrasNoCuadran: (v) => v === null || v === true,
  campos: (v) => typeof v === "number" && Number.isInteger(v)
};
// Corrections of a published title or amount (a parser fix, read again from the archived copy
// and reviewed by hand: tools/contratos/README.md). Only POST /admin/contratos/campos applies
// them; the automatic re-reads never do. The value they replace is kept in `corregido`.
const CORRECTABLE_FIELDS: Record<string, (v: unknown) => boolean> = {
  titulo: (v) => typeof v === "string" && v.trim().length > 0 && v.length <= 300,
  importe: (v) => typeof v === "number" && Number.isFinite(v) && v > 0
};
async function mergeContractFields(kv: KVNamespace, patch: Record<string, Record<string, unknown>>, options: { corrections?: boolean } = {}) {
  const contracts = await loadContracts(kv);
  const byId = new Map(contracts.map((c) => [c.id, c]));
  const result = { received: Object.keys(patch).length, updated: 0, unknown: [] as string[], fields: {} as Record<string, number> };
  const value = (v: unknown) => (typeof v === "string" ? v.slice(0, 300) || null : null);
  for (const [id, fields] of Object.entries(patch)) {
    const c = byId.get(id) as (MinorContract & Record<string, unknown>) | undefined;
    if (!c || !fields || typeof fields !== "object") {
      result.unknown.push(id);
      continue;
    }
    let changed = false;
    for (const f of MERGEABLE_FIELDS) {
      if (!(f in fields)) continue;
      const v = value(fields[f]);
      if ((c[f] ?? null) !== v) {
        c[f] = v;
        result.fields[f] = (result.fields[f] ?? 0) + 1;
        changed = true;
      }
    }
    for (const [f, ok] of Object.entries(TYPED_FIELDS)) {
      if (!(f in fields) || !ok(fields[f])) continue;
      const v = fields[f] === null ? undefined : fields[f];
      if (c[f] !== v) {
        if (v === undefined) delete c[f];
        else c[f] = v;
        if (f !== "campos") result.fields[f] = (result.fields[f] ?? 0) + 1;
        changed = true;
      }
    }
    const awardee = value(fields.adjudicatario);
    if (awardee && !c.adjudicatario) {
      c.adjudicatario = awardee;
      result.fields.adjudicatario = (result.fields.adjudicatario ?? 0) + 1;
      changed = true;
    }
    if (options.corrections) {
      for (const [f, ok] of Object.entries(CORRECTABLE_FIELDS)) {
        if (!(f in fields) || !ok(fields[f]) || c[f] === fields[f]) continue;
        const before = (c.corregido ?? {}) as Record<string, unknown>;
        // The first published value is the one kept: a second correction doesn't overwrite it.
        c.corregido = { ...before, [f]: f in before ? before[f] : (c[f] ?? null), fecha: new Date().toISOString().slice(0, 10) };
        c[f] = fields[f];
        result.fields[f] = (result.fields[f] ?? 0) + 1;
        changed = true;
      }
    }
    if (changed) result.updated += 1;
  }
  if (result.updated) await kv.put("contratos", JSON.stringify(contracts));
  console.log("mergeContractFields", JSON.stringify(result));
  return result;
}

async function retryUnparsedContracts(env: Env, limit = 60) {
  const result = { added: [] as string[], failed: [] as string[] };
  if (!env.ARCHIVE) return result;
  const kv = env.TRANSPARENCIA_KV;
  const sync = JSON.parse((await kv.get("contratosSync")) ?? "{}") as { count?: number; pending?: string[]; noText?: string[] };
  const tries = JSON.parse((await kv.get("contratosRevision")) ?? "{}") as Record<string, number>;
  const todo = (sync.noText ?? []).filter((id) => (tries[id] ?? 0) < MAX_ATTEMPTS).slice(0, limit);
  if (!todo.length) return result;
  const contracts = await loadContracts(kv);
  const known = new Set(contracts.map((c) => c.id));
  let budgetLeft = true;
  let changed = false;
  for (const id of todo) {
    // OCR only with the summaries' reserve left over (it is background work, like the Pleno topics).
    if (budgetLeft && !(await aiBudgetAllows(env, OCR_MAX_NEURONS + MAX_NEURONS_PER_CALL + AI_RESERVE_FOR_SUMMARIES))) budgetLeft = false;
    const object = await env.ARCHIVE.get(`contratos/${id}.pdf`);
    const read = object ? await documentText(env, await object.arrayBuffer(), budgetLeft) : { text: "", error: "no archived copy" };
    // A scan with no AI budget left waits for another day without counting a try; the notices
    // behind it that have a text layer are still read (a break here used to leave them stuck).
    if (read.error?.startsWith("AI: daily")) {
      budgetLeft = false;
      continue;
    }
    if (!read.text && !budgetLeft && !read.error) continue; // a scan seen after the budget ran out
    changed = true;
    if (read.error?.startsWith("AI:")) {
      tries[id] = (tries[id] ?? 0) + 1;
      result.failed.push(id);
      console.error("retryUnparsedContracts", id, read.error);
      continue;
    }
    const contract = read.text ? parseNotice(read.text, `${I.sede}/preview-document/${id}`) : null;
    if (contract && (!contract.expediente || !contract.año)) {
      // The e-office's title, kept next to the copy (contratos/<id>.json).
      const record = await env.ARCHIVE.get(`contratos/${id}.json`);
      const titulo = record ? ((await record.json().catch(() => null)) as { titulo?: string } | null)?.titulo : null;
      fillFromTitle(contract, titulo);
    }
    if (contract) {
      // Already in the list (read by another path): it only has to leave the unread list.
      if (!known.has(id)) contracts.push(contract);
      known.add(id);
      result.added.push(id);
      delete tries[id];
    } else {
      tries[id] = (tries[id] ?? 0) + 1;
      result.failed.push(id);
    }
  }
  if (result.added.length) {
    contracts.sort((a, b) => (b.fecha ?? b.año ?? "").localeCompare(a.fecha ?? a.año ?? ""));
    await kv.put("contratos", JSON.stringify(contracts));
    await kv.put("contratosSync", JSON.stringify({ ...sync, noText: (sync.noText ?? []).filter((id) => !result.added.includes(id)) }));
  }
  if (changed) await kv.put("contratosRevision", JSON.stringify(tries));
  console.log("retryUnparsedContracts", JSON.stringify(result));
  return result;
}

// --- Run watcher (/admin): the cron schedule, the run log and the AI spend per job --------
// The schedule as wrangler.toml sets it (UTC); "tareas" says what each cron does.
const AI_USD_PER_1000_NEURONS = 0.011;
// A function: some of the cron constants are declared further down.
// acciones: the /admin buttons (public/admin.js ACTIONS) that do the same work now.
const SCHEDULE = (): { cron: string; tareas: string; acciones: string[] }[] => [
  { cron: FULL_RUN_CRON, tareas: "Tablón (anuncios nuevos resumidos con IA, y los reintentos), copias de contratos y reintento de los no leídos (OCR con IA si queda la reserva), relectura de IVA y CIF de los contratos (hasta acabar), subvenciones de la BDNS, revisión de salud y avisos; curiosidades nuevas por revisar (aviso por Telegram)", acciones: ["tablon", "subvenciones", "salud", "curiosidades"] },
  { cron: BOP_CRON, tareas: "BOP: anuncios nuevos y archivo hacia atrás; avisos", acciones: ["bop"] },
  { cron: PLENOS_REPARSE_CRON, tareas: "Periódico municipal (copias y comprobación de cambios), relectura de actas del Pleno con el lector nuevo, temas del Pleno con IA, y lo que dice el periódico (afirmaciones con IA y su cruce con contratos y acuerdos)", acciones: ["prensa", "plenoReleer", "dijeronLeer"] },
  { cron: NORMATIVA_CRON, tareas: "Normativa: textos nuevos y OCR de las escaneadas con IA", acciones: ["normativa"] },
  { cron: JUNTA_CRON, tareas: "Junta de Gobierno: actas nuevas", acciones: ["junta"] },
  { cron: CONTRACTS_CRON, tareas: "Contratos menores (lista y lectura) y detección de contratos mayores; avisos", acciones: ["contratos", "mayores"] },
  { cron: PLENOS_CRON, tareas: "Pleno: actas nuevas y sus anexos; avisos", acciones: ["pleno", "anexos"] }
];

async function runsState(env: Env) {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const weekAgo = new Date(now.getTime() - 7 * 86400_000).toISOString();
  const [runs, pauses] = await Promise.all([loadRuns(env.TRANSPARENCIA_KV, SCHEDULE().map((j) => j.cron)), loadPauses(env.TRANSPARENCIA_KV, now)]);
  const neuronsToday = await aiNeuronsToday(env);
  const limit = aiDailyLimit(env);
  const week = runs.filter((e) => e.inicio >= weekAgo && e.ms !== null);
  // Per job: its runs this week, mean neurons per run, and what it used today.
  const tasks = [...new Set(runs.map((e) => `${e.cron}|${e.tarea}`))].map((k) => {
    const [cron, tarea] = k.split("|");
    const own = week.filter((e) => e.cron === cron && e.tarea === tarea);
    const last = runs.find((e) => e.cron === cron && e.tarea === tarea)!;
    const neurons = own.reduce((n, e) => n + e.neuronas, 0);
    return {
      cron,
      tarea,
      ultima: last,
      ejecuciones7d: own.length,
      fallos7d: own.filter((e) => e.ok === false).length,
      msMedio: own.length ? Math.round(own.reduce((n, e) => n + (e.ms ?? 0), 0) / own.length) : null,
      neuronas7d: neurons,
      neuronasPorEjecucion: own.length ? Math.round(neurons / own.length) : 0,
      neuronasHoy: own.filter((e) => e.inicio.startsWith(today)).reduce((n, e) => n + e.neuronas, 0)
    };
  });
  const schedule = SCHEDULE().map((j) => {
    const quedanHoy = runsLeftToday(j.cron, now);
    const own = tasks.filter((t) => t.cron === j.cron);
    return {
      cron: j.cron,
      tareas: j.tareas,
      acciones: j.acciones,
      proxima: nextRun(j.cron, now)?.toISOString() ?? null,
      pausa: pauses[j.cron] ?? null,
      quedanHoy,
      // Expected AI use for the rest of the day, from this week's mean per run.
      previsionNeuronas: own.reduce((n, t) => n + t.neuronasPorEjecucion, 0) * quedanHoy,
      trabajos: own
    };
  });
  const byDay = new Map<string, number>();
  for (const e of week) byDay.set(e.inicio.slice(0, 10), (byDay.get(e.inicio.slice(0, 10)) ?? 0) + e.neuronas);
  const logged = tasks.reduce((n, t) => n + t.neuronasHoy, 0);
  // The guard stops the jobs at the limit; what is already spent stays spent.
  const forecast = Math.max(neuronsToday, Math.min(limit, neuronsToday + schedule.reduce((n, j) => n + j.previsionNeuronas, 0)));
  const usd = (n: number) => Math.round(Math.max(0, n - 10000) * AI_USD_PER_1000_NEURONS) / 1000;
  return {
    ahora: now.toISOString(),
    enCurso: runs.filter((e) => e.ms === null),
    programa: schedule,
    recientes: runs.filter((e) => e.ms !== null).slice(0, 40),
    // Seven days of runs for the charts: [tarea, inicio, ms, ok, neuronas, cron].
    historial: compactRuns(runs, weekAgo),
    ia: {
      hoy: neuronsToday,
      limite: limit,
      gratis: 10000,
      // AI used outside the scheduled jobs (admin buttons, runs from before the log).
      fueraDeTareasHoy: Math.max(0, neuronsToday - logged),
      previsionHoy: forecast,
      costeHoyUsd: usd(neuronsToday),
      costePrevistoHoyUsd: usd(forecast),
      porDia: [...byDay].sort((a, b) => b[0].localeCompare(a[0])).map(([dia, neuronas]) => ({ dia, neuronas, costeUsd: usd(neuronas) })),
      usdPorMil: AI_USD_PER_1000_NEURONS
    }
  };
}

// One point of the backlog history (src/runs.ts): the totals and each backlog by its key.
async function sampleBacklog(env: Env) {
  const work = await pendingWork(env);
  const porClave: Record<string, number> = {};
  for (const i of work.items) if (i.estado === "pendiente" && i.clave) porClave[i.clave] = (porClave[i.clave] ?? 0) + i.n;
  await recordBacklog(env.TRANSPARENCIA_KV, work.pendiente, work.fallido, porClave);
}

// The backlogs for /admin: what is pending now, its last 14 days and, at that pace, when it ends.
async function backlogState(env: Env) {
  const [work, history] = await Promise.all([pendingWork(env), loadBacklog(env.TRANSPARENCIA_KV)]);
  const series = (clave: string) => history.map(([t, , , by]) => ({ t, n: by[clave] ?? 0 }));
  return {
    pendiente: work.pendiente,
    fallido: work.fallido,
    total: work.total,
    historial: history.map(([t, pendiente, fallido]) => ({ t, pendiente, fallido })),
    eta: etaHours(history.map(([t, n]) => ({ t, n }))),
    items: work.items.map((i) => {
      const s = i.clave ? series(i.clave) : [];
      // Where the history has no point for the current hour yet, the count of now ends the series.
      const points = [...s, { t: new Date().toISOString(), n: i.n }];
      return { clave: i.clave ?? null, fuente: i.fuente, texto: i.texto, n: i.n, estado: i.estado, docs: i.docs ?? [], historial: s.map((p) => p.n), eta: i.estado === "pendiente" ? etaHours(points) : null };
    })
  };
}

async function adminState(env: Env) {
  const kv = env.TRANSPARENCIA_KV;
  const get = async (key: string) => {
    const raw = await kv.get(key);
    try {
      return raw ? JSON.parse(raw) : null;
    } catch {
      return raw;
    }
  };
  const [status, bopStatus, bopSync, contratosStatus, contratosSync, copias, revision, plenosStatus, normativaStatus, normativaSync, telegram, telegramConfig, normas, bop, contracts, hooks, neurons, salud, juntaStatus, mayoresNuevos, alertChat] = await Promise.all([
    get("status"), get("bopStatus"), get("bopSync"), get("contratosStatus"), get("contratosSync"), get("contratosCopias"), get("contratosRevision"), get("plenosStatus"),
    get("normativaStatus"), get("normativaSync"), get("telegram"), get("telegramConfig"), loadNormativa(kv), loadBop(env), loadContracts(kv), loadWebhooks(kv), aiNeuronsToday(env),
    get("salud"), get("juntaStatus"), get("mayoresNuevos"), kv.get("telegramAdmin")
  ]);
  const [prensa, subvenciones] = await Promise.all([I.prensa ? loadPrensa(kv) : Promise.resolve(null), I.bdns ? loadSubvenciones(kv) : Promise.resolve(null)]);
  const hacienda = haciendaData as unknown as HaciendaData;
  const ocr = Object.entries((normativaSync?.ocr ?? {}) as Record<string, { textos: string[]; total: number }>).map(([id, p]) => ({
    id,
    titulo: normas.find((n) => n.id === id)?.titulo ?? id,
    leidas: p.textos.length,
    total: p.total
  }));
  const historico = I.boletin.historico;
  return {
    generado: new Date().toISOString(),
    codigo: sourceInfo(),
    tareas: await runsState(env),
    pendiente: await backlogState(env),
    ia: { neuronasHoy: neurons, limiteDiario: aiDailyLimit(env), gratisDiario: 10000 },
    tablon: status,
    bop: {
      ...bopStatus,
      anuncios: bop.length,
      haciaAtras: historico
        ? (() => {
            const start = Date.parse(addDays(BOP_START, -1));
            const end = Date.parse(historico);
            const at = bopSync?.atras ? Date.parse(bopSync.atras) : start;
            return { leidoHasta: bopSync?.atras ?? null, objetivo: historico, progreso: Math.max(0, Math.min(1, (start - at) / Math.max(1, start - end))) };
          })()
        : null,
      porCategoria: Object.fromEntries(Object.entries(bop.reduce((acc: Record<string, number>, n) => ((acc[n.metadato ?? "sin categoría"] = (acc[n.metadato ?? "sin categoría"] ?? 0) + 1), acc), {})).sort((a, b) => b[1] - a[1]))
    },
    contratos: {
      ...contratosStatus,
      enLista: contracts.length,
      sinLeer: (contratosSync?.noText ?? []).length,
      // 2024-template notices still without the fields added in December 2026 (re-read them
      // with the "Releer tramitación, plazo y órgano" button).
      sinCampos: contracts.filter((c) => c.plantilla === "2020" && !c.tramitacion).length,
      copiasPendientes: copias?.faltan ?? null,
      copiasFallidas: Object.keys(copias?.fallos ?? {}).length,
      ultimasCopias: copias?.ultimaEjecucion ?? null,
      revision
    },
    pleno: plenosStatus,
    normativa: {
      ...normativaStatus,
      normas: normas.length,
      articulos: normas.reduce((s, n) => s + n.articulos, 0),
      porTipo: normas.reduce((acc: Record<string, number>, n) => ((acc[n.tipo] = (acc[n.tipo] ?? 0) + 1), acc), {}),
      ocrPendiente: ocr,
      paginasOcrPendientes: ocr.reduce((s, o) => s + o.total - o.leidas, 0),
      descartados: Object.keys(normativaSync?.fallos ?? {}).length,
      listadoEn: normativaSync?.listadoEn ?? null
    },
    telegram: telegram ? { canal: I.telegram ? `@${I.telegram}` : null, ultimoResumen: telegram.ultimoResumen ?? null, enCola: (telegram.cola ?? []).length, ultimoError: telegram.ultimoError ?? null, presentacion: telegramConfig } : null,
    seguimientos: await followsState(env),
    webhooks: hooks.map((h) => ({ url: h.url.replace(/^(https?:\/\/[^/]+).*/, "$1/…"), temas: h.temas, ultimoEstado: h.ultimoEstado ?? null, fallos: h.fallos })),
    salud: { ...(salud ?? {}), alertasTelegram: Boolean(alertChat), alertasEmail: Boolean(mailVia(env)), correoVia: mailVia(env) },
    junta: juntaStatus,
    contratosMayoresNuevos: mayoresNuevos ? { ...mayoresNuevos, pendientes: unreadMajor(mayoresNuevos) } : mayoresNuevos,
    prensa: prensa
      ? {
          ultimaEjecucion: prensa.ultimaEjecucion ?? null,
          ultimaBusqueda: prensa.ultimaBusqueda ?? null,
          publicaciones: prensa.publicaciones.length,
          copiadas: prensa.publicaciones.filter((p) => p.copia).length,
          noEnlazadas: prensa.publicaciones.filter((p) => p.fuente === "sondeo").length,
          porCopiar: prensa.publicaciones.filter((p) => !p.copia && (p.fallos ?? 0) < PRENSA_MAX_FAILURES).length,
          fallidas: prensa.publicaciones.filter((p) => !p.copia && (p.fallos ?? 0) >= PRENSA_MAX_FAILURES).map((p) => `${p.titulo}: ${p.problema ?? ""}`),
          sondeadoHasta: prensa.sondeado ?? {},
          lastError: prensa.lastError ?? null,
          cambiadas: prensa.publicaciones.filter((p) => p.cambios?.length).length,
          // Claims read from the issues (src/afirmaciones.ts) and how many await review.
          afirmaciones: await (async () => {
            const [estado, revisiones] = await Promise.all([loadAfirmaciones(env.TRANSPARENCIA_KV), loadRevisiones(env.TRANSPARENCIA_KV)]);
            const lecturas = Object.values(estado.publicaciones);
            const all = lecturas.flatMap((l) => l.afirmaciones);
            return {
              leidas: lecturas.filter((l) => l.hechos === l.bloques).length,
              afirmaciones: all.length,
              sinRevisar: all.filter((a) => !revisiones[a.id]).length,
              publicadas: all.filter((a) => revisiones[a.id]?.estado === "publicada").length,
              actualizado: estado.actualizado ?? null
            };
          })()
        }
      : null,
    // Curiosities (src/curiosidades.ts): what has been reviewed and the last notice; how many
    // are pending is on /admin/curiosidades (computing the candidates here would slow /admin).
    curiosidades: await (async () => {
      const [revisiones, avisos] = await Promise.all([loadCuriosidadesRevision(env.TRANSPARENCIA_KV), env.TRANSPARENCIA_KV.get<{ avisados: string[]; enviado?: string }>(KV_AVISOS, "json")]);
      const r = Object.values(revisiones);
      const pend = await loadPendientes(env.TRANSPARENCIA_KV);
      return { pendientes: pend.curiosidades ?? null, pendientesFecha: pend.fecha ?? null, publicadas: r.filter((x) => x.estado === "publicada").length, descartadas: r.filter((x) => x.estado === "descartada").length, avisadas: avisos?.avisados.length ?? 0, ultimoAviso: avisos?.enviado ?? null };
    })(),
    subvenciones: subvenciones
      ? {
          actualizado: subvenciones.actualizado ?? null,
          convocatorias: subvenciones.convocatorias.length,
          conConcesiones: subvenciones.convocatorias.filter((c) => c.concesiones > 0).length,
          recibidas: subvenciones.recibidas.length,
          retiradasDeLaBdns: subvenciones.recibidas.filter((r) => r.retiradaEn).length,
          importeRecibido: Math.round(subvenciones.recibidas.reduce((n, r) => n + r.importe, 0)),
          lastError: subvenciones.lastError ?? null
        }
      : null,
    hacienda: {
      generado: hacienda.generado,
      deuda: hacienda.deuda.at(-1) ?? null,
      ultimoTrimestre: hacienda.pmp.filter((q) => q.dias !== null).at(-1) ?? null,
      sinComunicar: hacienda.pmp.filter((q) => !q.comunicado).length,
      cuentas: (() => {
        const c = cuentasData as unknown as CuentasData;
        return { generado: c.generado, años: c.años.length, noRendidas: c.años.filter((a) => a.estado === "no rendida").map((a) => a.año), ultimaRendida: c.años.filter((a) => a.estado === "rendida").at(-1)?.año ?? null };
      })(),
      sociedades: (sociedadesData as unknown as SociedadesData).sociedades.map((s) => ({ nombre: s.nombre, ultimaRendida: s.años.filter((a) => a.estado === "rendida" && !a.vacia).at(-1)?.año ?? null, sinRendir: s.años.filter((a) => a.estado !== "rendida" || a.vacia).length, años: s.años.length })),
      flujo: `https://github.com/Gines-City/TransparenciaCiudadana/actions/workflows/hacienda.yml`
    },
    // /vecinos: when each source was last read and the PLACSP files still to read (weekly).
    vecinos: hasVecinos(vecinosPresupuestos as unknown as VecinosPresupuestos)
      ? (() => {
          const p = vecinosPresupuestos as unknown as VecinosPresupuestos;
          const c = vecinosContratos as unknown as VecinosContratos;
          return {
            presupuestos: p.generado,
            años: Object.keys(p.años).filter((y) => p.años[y].liquidacion),
            hacienda: (vecinosHacienda as unknown as VecinosHacienda).generado,
            contratos: c.generado,
            pendientes: c.pendientes ?? {},
            flujo: `https://github.com/Gines-City/TransparenciaCiudadana/actions/workflows/vecinos.yml`
          };
        })()
      : null
  };
}

// What /transparencia measures: contracts, Pleno and Junta minutes, budget (src/transparency.ts).
async function transparencyInput(env: Env): Promise<TransparencyInput> {
  const [contracts, sessions, junta] = await Promise.all([loadPublicContracts(env), I.actasPleno ? loadSessions(env.TRANSPARENCIA_KV) : Promise.resolve([]), I.actasJunta ? loadJunta(env.TRANSPARENCIA_KV) : Promise.resolve([])]);
  return { budget: budgetData as unknown as BudgetData, contracts, plenos: dedupe(sessions), junta };
}

// The public backlog, in two parts. Pending: documents found but not yet read (summary,
// minutes, contract) or copied, which the scheduled jobs (or the operator) will still do.
// Failed: what they have given up on after several attempts, or cannot read (a scan with no
// text, a contract with no readable text).
// docs: for what failed, the documents themselves (title and link to the official original),
// so anyone can open them; at most FAILED_DOCS per group.
// clave: which backlog it is, stable across wording changes (/admin charts it and offers the job behind it).
type PendingItem = { clave?: string; fuente: string; texto: string; n: number; estado: "pendiente" | "fallido"; docs?: { titulo: string; enlace: string }[] };
const FAILED_DOCS = 100;
async function pendingWork(env: Env) {
  const kv = env.TRANSPARENCIA_KV;
  const get = async (key: string) => {
    try {
      return JSON.parse((await kv.get(key)) ?? "null");
    } catch {
      return null;
    }
  };
  const [status, bopStatus, contratosSync, copias, plenosStatus, juntaStatus, normativaSync, nuevos, prensa, entries, contracts, bop, junta] = await Promise.all([
    get("status"), get("bopStatus"), get("contratosSync"), get("contratosCopias"), get("plenosStatus"), get("juntaStatus"), get("normativaSync"), get("mayoresNuevos"), get("prensa"),
    loadPublicEntries(env), loadPublicContracts(env), loadPublicBop(env), I.actasJunta ? loadJunta(kv) : Promise.resolve([])
  ]);
  const items: PendingItem[] = [];
  const add = (estado: PendingItem["estado"], fuente: string, n: unknown, one: string, many: string, docs?: PendingItem["docs"], clave?: string) => {
    const count = typeof n === "number" && n > 0 ? n : 0;
    if (count) items.push({ ...(clave ? { clave } : {}), fuente, n: count, estado, texto: `${count.toLocaleString("es-ES")} ${count === 1 ? one : many}`, ...(docs?.length ? { docs: docs.slice(0, FAILED_DOCS) } : {}) });
  };
  const pending = (clave: string, fuente: string, n: unknown, one: string, many: string) => add("pendiente", fuente, n, one, many, undefined, clave);
  // A failed group is counted from its documents, and lists them.
  const failed = (fuente: string, docs: { titulo: string; enlace: string }[], one: string, many: string) => add("fallido", fuente, docs.length, one, many, docs);
  const entryDoc = (e: BoardEntry) => ({ titulo: `${e.fechaPublicacion} · ${entryTitle(e)}`, enlace: e.link });

  pending("tablon-resumir", "Tablón", (status?.pendingRetries ?? 0) + (status?.pendingRedo ?? 0), "anuncio por resumir", "anuncios por resumir");
  pending("tablon-copiar", "Tablón", status?.pendingArchive, "anuncio por copiar", "anuncios por copiar");
  // Notices the council withdrew before they were copied are not counted: that is how the board
  // works (most were withdrawn before this site existed), not something that failed here.
  failed("Tablón", entries.filter((e) => e.resumen === SUMMARY_FAILED && !isRetryable(e) && !needsRedo(e)).map(entryDoc), "anuncio que no se pudo resumir", "anuncios que no se pudieron resumir");
  // Without a copy the notice was never read: the e-office showed it as disabled ("deshabilitada")
  // before the site could copy it. With a copy, it is a scan: waiting for Tesseract (nightly, in
  // GitHub Actions: tools/ocr/tablon.py), or one that neither Tesseract nor the AI could read.
  const unreadable = entries.filter((e) => e.resumen === SUMMARY_NO_TEXT && !needsRedo(e));
  const scans = unreadable.filter((e) => e.archivo?.estado !== "no disponible");
  const forTesseract = (e: BoardEntry) => (e.ocrExterno ?? 0) < 2;
  failed("Tablón", unreadable.filter((e) => e.archivo?.estado === "no disponible").map(entryDoc), "anuncio retirado de la sede antes de poder copiarlo", "anuncios retirados de la sede antes de poder copiarlos");
  pending("tablon-ocr", "Tablón", scans.filter(forTesseract).length, "anuncio escaneado por leer (OCR nocturno)", "anuncios escaneados por leer (OCR nocturno)");
  failed("Tablón", scans.filter((e) => !forTesseract(e)).map(entryDoc), "anuncio sin texto legible (escaneado)", "anuncios sin texto legible (escaneados)");
  pending("bop-copiar", "BOP", bopStatus?.pending, "anuncio del BOP por copiar", "anuncios del BOP por copiar");
  failed("BOP", bop.filter((n) => !n.archivo && (n.intentos ?? 0) >= BOP_MAX_ATTEMPTS).map((n) => ({ titulo: `${n.fecha} · ${n.titulo}`, enlace: n.url })), "anuncio del BOP que no se pudo copiar", "anuncios del BOP que no se pudieron copiar");
  if (I.contratosMenores) {
    const failedIds = Object.entries((copias?.fallos ?? {}) as Record<string, number>).filter(([, n]) => n >= CONTRACT_COPY_MAX_FAILURES).map(([id]) => id);
    const byId = new Map(contracts.map((c) => [c.id, c]));
    const copyFailed = failedIds.map((id) => byId.get(id)).filter((c): c is MinorContract => Boolean(c)).map((c) => ({ titulo: `${c.fecha ? c.fecha.split("-").reverse().join("/") : (c.año ?? "")} · ${truncate(c.titulo, 140)}`, enlace: c.url }));
    pending("contratos-leer", "Contratos", (contratosSync?.pending ?? []).length, "contrato por leer", "contratos por leer");
    pending("contratos-copiar", "Contratos", Math.max(0, (copias?.faltan ?? 0) - failedIds.length), "contrato por copiar", "contratos por copiar");
    failed("Contratos", copyFailed, "contrato que no se pudo copiar", "contratos que no se pudieron copiar");
    // Notices the contracts reader could not read: known only by their e-office document id.
    failed("Contratos", ((contratosSync?.noText ?? []) as string[]).map((id) => ({ titulo: `Anuncio de contrato ${id.slice(0, 8)}`, enlace: `${I.sede}/preview-document/${id}` })), "contrato sin texto legible", "contratos sin texto legible");
  }
  pending("mayores-revisar", "Contratos mayores", unreadMajor(nuevos).length, "contrato mayor nuevo por revisar", "contratos mayores nuevos por revisar");
  if (I.actasPleno) pending("pleno-releer", "Pleno", plenosStatus?.porReleer, "acta del Pleno por releer", "actas del Pleno por releer");
  if (I.actasJunta) {
    pending("junta-ocr", "Junta de Gobierno", juntaStatus?.scans, "acta escaneada de la Junta por leer", "actas escaneadas de la Junta por leer");
    pending("junta-copiar", "Junta de Gobierno", juntaStatus?.withoutCopy, "acta de la Junta por copiar", "actas de la Junta por copiar");
    failed("Junta de Gobierno", junta.filter((x) => !x.copia && (x.copiaFallos ?? 0) >= JUNTA_COPY_MAX_FAILURES).map((x) => ({ titulo: `${x.fecha ? x.fecha.split("-").reverse().join("/") : ""} · ${x.titulo}`, enlace: x.enlace })), "acta de la Junta que no se pudo copiar", "actas de la Junta que no se pudieron copiar");
  }
  const ocr = Object.values((normativaSync?.ocr ?? {}) as Record<string, { textos: string[]; total: number }>).reduce((n, p) => n + Math.max(0, p.total - p.textos.length), 0);
  pending("normativa-ocr", "Normativa", ocr, "página escaneada de normativa por leer", "páginas escaneadas de normativa por leer");
  const pubs = ((prensa?.publicaciones ?? []) as Publicacion[]).filter((p) => !p.copia);
  pending("prensa-copiar", "Prensa municipal", pubs.filter((p) => (p.fallos ?? 0) < PRENSA_MAX_FAILURES).length, "número del periódico o revista por copiar", "números del periódico o revistas por copiar");
  failed("Prensa municipal", pubs.filter((p) => (p.fallos ?? 0) >= PRENSA_MAX_FAILURES).map((p) => ({ titulo: p.titulo, enlace: p.origen })), "número que no se pudo copiar", "números que no se pudieron copiar");

  const sum = (estado: PendingItem["estado"]) => items.filter((i) => i.estado === estado).reduce((n, i) => n + i.n, 0);
  const pendiente = sum("pendiente");
  const fallido = sum("fallido");
  const total = entries.length + (bopStatus?.total ?? 0) + (I.contratosMenores ? contracts.length : 0) + (plenosStatus?.sessions ?? 0) + (juntaStatus?.sessions ?? 0);
  const runs = [status?.lastRun, bopStatus?.lastRun, plenosStatus?.lastRun, juntaStatus?.lastRun].filter((d): d is string => typeof d === "string").sort();
  return { alDia: pendiente === 0, pendiente, fallido, total: Math.max(total, pendiente + fallido), revisado: runs[runs.length - 1] ?? null, items };
}

// The council's newspaper and magazines (src/prensa.ts): the list and the month-by-month names
// once a day, and a batch of copies each day, streamed to R2 (prensa/<id>.pdf and its record).
async function runPrensa(env: Env) {
  const result = await syncPrensa(env.TRANSPARENCIA_KV, {
    userAgent: USER_AGENT,
    version: (p, response) => prensaVersion(env.ARCHIVE!, p, response),
    store: async (p, response) => {
      const type = response.headers.get("content-type") ?? "application/pdf";
      const length = Number(response.headers.get("content-length") ?? "NaN");
      // Streamed when the size is known (R2 needs it); a file without it is small enough to buffer.
      const download: Extract<Download, { ok: true }> =
        Number.isFinite(length) && response.body
          ? { ok: true, type, filename: decodeURIComponent(p.origen.slice(p.origen.lastIndexOf("/") + 1)), isPdf: true, size: length, buffer: null, stream: response.body }
          : await response.arrayBuffer().then((buffer) => ({ ok: true as const, type, filename: decodeURIComponent(p.origen.slice(p.origen.lastIndexOf("/") + 1)), isPdf: true, size: buffer.byteLength, buffer, stream: null }));
      const record = await storeArchive(env.ARCHIVE!, `prensa/${p.id}`, p.origen, "", download, {
        id: p.id,
        titulo: p.titulo,
        publicacion: p.tipo,
        año: p.año,
        mes: p.mes,
        subidaEn: p.subidaEn ?? null,
        enlace: p.origen
      });
      if (record.estado !== "guardado") throw new Error("copia no guardada");
      return { clave: record.clave, bytes: record.bytes, sha256: record.sha256, guardadoEn: record.guardadoEn };
    }
  });
  const origin = siteUrl(env);
  await alertChanges(env, "periódico", [
    ...result.changed.map(({ pub, cambio }) => lineaAviso(pub.titulo, `${origin}/prensa`, cambio)),
    ...result.removed.map((id) => `- ${id}: ya no está en la web del Ayuntamiento. ${origin}/prensa`)
  ]);
  return result;
}

// Claims in the newspaper (src/afirmaciones.ts): a few blocks of pages per run, leaving the
// reserve for the board's summaries.
async function runAfirmacionesJob(env: Env, calls?: number) {
  const kv = env.TRANSPARENCIA_KV;
  return runAfirmaciones(kv, (await loadPrensa(kv)).publicaciones, {
    ai: env.AI,
    texto: async (id) => (await kv.get<{ paginas: string[] }>(`prensa-texto/${id}`, "json"))?.paginas ?? null,
    budgetAllows: (need) => aiBudgetAllows(env, need + AI_RESERVE_FOR_SUMMARIES),
    record: (usage) => recordAiUsage(env, usage, undefined, AFIRMACIONES_MAX_NEURONS),
    calls: calls ?? (aiBoostToday(env) ? 18 : undefined)
  });
}

// What the council did, as records to match the claims with (src/hechos.ts).
async function loadHechos(env: Env) {
  const origin = siteUrl(env);
  const [entries, bop, contracts, sessions, junta] = await Promise.all([loadPublicEntries(env), loadPublicBop(env), loadPublicContracts(env), loadSessions(env.TRANSPARENCIA_KV), I.actasJunta ? loadJunta(env.TRANSPARENCIA_KV) : Promise.resolve([])]);
  return buildHechos({ items: itemsFrom(origin, entries, bop, contracts), contracts, major: majorContracts, tenders: licitaciones, junta: dedupeJunta(junta), plenos: dedupe(sessions) });
}

async function runCruceJob(env: Env, calls?: number) {
  const kv = env.TRANSPARENCIA_KV;
  const [estado, prensa, hechos] = await Promise.all([loadAfirmaciones(kv), loadPrensa(kv), loadHechos(env)]);
  const pubs = new Map(prensa.publicaciones.map((p) => [p.id, p]));
  const claims = Object.values(estado.publicaciones).flatMap((l) => l.afirmaciones.flatMap((afirmacion) => (pubs.has(afirmacion.pub) ? [{ afirmacion, fechaNumero: fechaIso(pubs.get(afirmacion.pub)!) }] : [])));
  return runCruce(kv, claims, hechos, {
    ai: env.AI,
    budgetAllows: (need) => aiBudgetAllows(env, need + AI_RESERVE_FOR_SUMMARIES),
    record: (usage) => recordAiUsage(env, usage, undefined, CRUCE_MAX_NEURONS),
    calls
  });
}

// Curiosities (src/curiosidades.ts): every candidate, from what the site holds and what was sent
// from the offline full-text tool.
async function curiosidades(env: Env): Promise<Curiosidad[]> {
  const [contratos, junta, anuncios, externas] = await Promise.all([
    loadPublicContracts(env),
    I.actasJunta ? loadJunta(env.TRANSPARENCIA_KV).then(dedupeJunta) : Promise.resolve([]),
    loadPublicEntries(env),
    loadExternas(env.TRANSPARENCIA_KV)
  ]);
  return candidatas({ contratos, junta, anuncios, mayores: majorContracts, externas });
}

// Daily: tells the operator's Telegram chat (KV telegramAdmin) about candidates not seen before.
// A failed send leaves them unseen, so the next day tries again.
async function avisarCuriosidades(env: Env) {
  const kv = env.TRANSPARENCIA_KV;
  const [todas, revisiones, avisos, chat] = await Promise.all([curiosidades(env), loadCuriosidadesRevision(kv), kv.get<{ avisados: string[] }>(KV_AVISOS, "json"), kv.get("telegramAdmin")]);
  const avisados = new Set(avisos?.avisados ?? []);
  const nuevas = novedades(todas, revisiones, avisados);
  const pendientes = curiosidadesPendientes(todas, revisiones);
  await savePendientes(kv, { curiosidades: pendientes });
  if (!nuevas.length) return { nuevas: 0, pendientes };
  if (!chat || !env.TELEGRAM_BOT_TOKEN) return { nuevas: nuevas.length, pendientes, aviso: "sin chat de Telegram de administración" };
  const origin = (env.SITE_URL ?? I.sitio).replace(/\/$/, "");
  await tgApi(env, "sendMessage", { chat_id: Number(chat), text: mensajeAviso(origin, nuevas, pendientes), link_preview_options: { is_disabled: true } });
  for (const c of nuevas) avisados.add(c.id);
  // Only ids that still come up are kept, so the list doesn't grow forever.
  const vigentes = new Set(todas.map((c) => c.id));
  await kv.put(KV_AVISOS, JSON.stringify({ avisados: [...avisados].filter((id) => vigentes.has(id)), enviado: new Date().toISOString() }));
  return { nuevas: nuevas.length, pendientes, aviso: "enviado" };
}

// How many items wait in each review queue, saved whenever a queue is computed (its page, the
// daily curiosity notice), so /admin can show them without computing the candidates.
type Pendientes = { dijeron?: number; curiosidades?: number; fecha?: string };
async function loadPendientes(kv: KVNamespace): Promise<Pendientes> {
  return (await kv.get<Pendientes>("revisionPendientes", "json")) ?? {};
}
async function savePendientes(kv: KVNamespace, change: Pendientes) {
  const now = await loadPendientes(kv);
  const next = { ...now, ...change, fecha: new Date().toISOString() };
  if (next.dijeron !== now.dijeron || next.curiosidades !== now.curiosidades) await kv.put("revisionPendientes", JSON.stringify(next));
}

async function adjustPendientes(kv: KVNamespace, queue: "dijeron" | "curiosidades", was: boolean, now: boolean) {
  const n = (await loadPendientes(kv))[queue];
  if (n !== undefined && was !== now) await savePendientes(kv, { [queue]: Math.max(0, n + (now ? 1 : -1)) });
}

async function dijeronVistas(env: Env) {
  const kv = env.TRANSPARENCIA_KV;
  const [estado, cruce, revisiones, prensa, hechos] = await Promise.all([loadAfirmaciones(kv), loadCruce(kv), loadRevisiones(kv), loadPrensa(kv), loadHechos(env)]);
  return { list: vistas(estado, cruce, revisiones, prensa.publicaciones, hechos, madridToday()), cobertura: cruce.cobertura };
}

// Regulations: documents and scanned pages per daily run, on their own cron (src/normativa.ts).
const NORMATIVA_CRON = "40 4 * * *";
function runNormativa(env: Env, options: { forceList?: boolean } = {}) {
  return syncNormativa(env.TRANSPARENCIA_KV, {
    userAgent: USER_AGENT,
    fetchDocumentDetails,
    downloadDocument,
    archive: (base, source, html, download, fields) => storeArchive(env.ARCHIVE!, base, source, html, download, fields),
    readArchive: async (key) => (await env.ARCHIVE?.get(key))?.arrayBuffer() ?? null,
    loadBop: async () => (await loadBop(env)) as BopRef[],
    extractPdfPages,
    ai: env.AI,
    // Like the Pleno topics, it leaves a reserve for the board's summaries (the 06:00 run among them).
    aiBudgetAllows: (need) => aiBudgetAllows(env, need + AI_RESERVE_FOR_SUMMARIES),
    recordAiUsage: (usage, kind) => (kind === "ocr" ? recordAiUsage(env, usage, OCR_NEURONS, 1400) : recordAiUsage(env, usage)),
    respaceModel: SUMMARY_MODEL,
    ocrPagesPerRun: aiBoostToday(env) ? BOOST_NORMATIVA_OCR_PAGES : undefined
  }, options);
}

function runContractsSync(env: Env, options: { force?: boolean } = {}) {
  return syncContracts(env.TRANSPARENCIA_KV, {
    userAgent: USER_AGENT,
    fetchDocumentDetails,
    downloadDocument,
    // Scanned notices are read with OCR (src/ocr.ts), within the daily AI budget.
    extractPdfText: async (buffer) => (await documentText(env, buffer, true)).text,
    archive: (base, source, html, download, fields) => storeArchive(env.ARCHIVE!, base, source, html, download, fields)
  }, options);
}

const BOP_BASE = I.boletin.url;
const BOP_CRON = "25 4 * * *";
const BOP_TOWN = I.boletin.municipio;
// The oldest board entries are from June 2026.
const BOP_START = I.boletin.desde;
// Runs on its own cron, once a day (hourly at 120 requests until 2026-12-17), one request at a time.
const BOP_REQUESTS_PER_RUN = 600;
// Bulletin pages read per run while catching up, leaving room to archive what they list.
const BOP_DAYS_PER_RUN = 60;
// Stop starting requests after this long, well within a cron run's 15 minutes.
const BOP_RUN_MS = 9 * 60_000;
const BOP_MAX_ATTEMPTS = 3;
const BOP_RETRY_DAYS = 7;
// A bulletin page with no notices at all is a page we no longer know how to read: the sync waits
// there (and reports it) this long before it takes the day as empty and goes on.
const BOP_EMPTY_DAYS = 7;

// atras: the next day to read backwards (down to I.boletin.historico).
type BopSyncState = { cursor: string; atras?: string };
type BopStatus = {
  lastRun: string;
  cursor: string;
  bulletins: number;
  found: number;
  archived: number;
  pending: number;
  total: number;
  lastError: string | null;
  // When the runs started failing, while they still fail (src/health.ts waits before reporting
  // the BOP's server being out of reach).
  failingSince?: string | null;
};

async function loadBop(env: Env): Promise<BopNotice[]> {
  const raw = await env.TRANSPARENCIA_KV.get("bop");
  const parsed = raw ? (safeJson(raw) as BopNotice[] | null) : null;
  return Array.isArray(parsed) ? parsed : [];
}

function toPublicBop({ archivo, intentos: _intentos, intentoEn: _intentoEn, bloqueo, ...notice }: BopNotice, origin: string) {
  if (bloqueo) return { ...notice, copiaRetirada: { fecha: bloqueo.fecha, motivo: bloqueo.motivo, alcance: bloqueo.alcance }, ...(archivo?.estado === "guardado" ? { huella: archivo.sha256 } : {}) };
  return archivo?.estado === "guardado"
    ? { ...notice, copiaUrl: `${origin}/archivo/${archivo.clave}` }
    : notice;
}

// Archived BOP notices with no number read from them, not yet read by Tesseract.
export function bopSinNumeros(notices: BopNotice[]): BopNotice[] {
  return notices.filter((n) => n.archivo?.estado === "guardado" && n.archivo.clave.endsWith(".pdf") && !n.expedientes?.length && !n.resoluciones?.length && n.lectura?.motor !== "tesseract");
}

async function syncBop(env: Env): Promise<BopStatus> {
  const startedAt = new Date().toISOString();
  let budget = BOP_REQUESTS_PER_RUN;
  const deadline = Date.now() + BOP_RUN_MS;
  const timeLeft = () => Date.now() < deadline;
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
    while (state.cursor <= today && bulletins < BOP_DAYS_PER_RUN && budget > 0 && timeLeft()) {
      // The BOP does not publish on Saturdays or Sundays: no request, on to Monday. On a
      // weekend the cursor may so wait a day ahead of today.
      if (isWeekend(state.cursor)) {
        state.cursor = addDays(state.cursor, 1);
        continue;
      }
      budget -= 1;
      const day = await fetchBopDay(state.cursor);
      if (day.status === 404) {
        // No bulletin that day; today's may simply not be out yet.
        if (state.cursor === today) break;
        state.cursor = addDays(state.cursor, 1);
        continue;
      }
      if (!day.items) {
        lastError = `BOP ${state.cursor}: ${day.problem ?? `HTTP ${day.status}`}`;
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
    // Those given up are tried once more every BOP_RETRY_DAYS.
    const retryBefore = new Date(Date.now() - BOP_RETRY_DAYS * 86400_000).toISOString();
    const pending = notices
      .filter((notice) => !notice.archivo && ((notice.intentos ?? 0) < BOP_MAX_ATTEMPTS || (notice.intentoEn ?? "") < retryBefore))
      .sort((a, b) => b.cve.localeCompare(a.cve));
    const servidor = new Cortacircuitos();
    for (const notice of pending) {
      if (budget < 2 || !timeLeft() || servidor.abierto) break;
      budget -= 2;
      const error = await archiveBopNotice(env, notice).catch((e) => `BOP ${notice.cve}: ${mensajeDe(e)}`);
      servidor.anota(error);
      if (error) {
        lastError = error;
        // The bulletin's server being down is not the notice's fault: it costs it no try.
        if (!esTransitorio(error)) {
          notice.intentos = (notice.intentos ?? 0) + 1;
          notice.intentoEn = startedAt;
        }
      } else {
        delete notice.intentos;
        delete notice.intentoEn;
        archived += 1;
      }
    }
    // 3. The archive backwards, day by day down to I.boletin.historico, with the requests left.
    const from = I.boletin.historico;
    if (from) {
      state.atras ??= addDays(BOP_START, -1);
      while (state.atras >= from && budget > 0 && timeLeft()) {
        budget -= 1;
        const day = await fetchBopDay(state.atras);
        if (day.status !== 404 && !day.items) {
          lastError = `BOP ${state.atras}: ${day.problem ?? `HTTP ${day.status}`}`;
          break;
        }
        for (const item of day.items ?? []) {
          if (known.has(item.cve)) continue;
          known.add(item.cve);
          notices.push({ ...item, creadoEn: startedAt });
          found += 1;
        }
        state.atras = addDays(state.atras, -1);
      }
    }

    // 4. Numbers of older image-only notices, read with OCR (a few per run, within the AI budget).
    const read = await readOldBopScans(env, notices);
    if (read) console.log("BOP numbers read from scans", read);
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error);
    console.error("syncBop failed", error);
  }

  notices.sort((a, b) => b.cve.localeCompare(a.cve));
  await env.TRANSPARENCIA_KV.put("bop", JSON.stringify(notices));
  await env.TRANSPARENCIA_KV.put("bopSync", JSON.stringify(state));
  const previous = lastError ? (safeJson((await env.TRANSPARENCIA_KV.get("bopStatus")) ?? "null") as BopStatus | null) : null;
  const status: BopStatus = {
    lastRun: startedAt,
    cursor: state.cursor,
    bulletins,
    found,
    archived,
    pending: notices.filter((notice) => !notice.archivo && (notice.intentos ?? 0) < BOP_MAX_ATTEMPTS).length,
    total: notices.length,
    lastError,
    failingSince: lastError ? (previous?.lastError ? previous.failingSince ?? previous.lastRun : startedAt) : null
  };
  await env.TRANSPARENCIA_KV.put("bopStatus", JSON.stringify(status));
  console.log("syncBop done", JSON.stringify(status));
  return status;
}

async function fetchBopDay(
  isoDate: string
): Promise<{ status: number; items?: Omit<BopNotice, "creadoEn">[]; problem?: string }> {
  const [year, month, day] = isoDate.split("-");
  const url = `${BOP_BASE}/publica/consulta-de-bops/buscador/BOP-${day}-${month}-${year}/`;
  // The BOP's server sometimes does not answer Cloudflare in time (HTTP 522 after ~20 s): one
  // more try a few seconds later usually gets through.
  let response: Response | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 5000));
    try {
      response = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
    } catch (error) {
      // Not thrown: the notices already listed are still archived in this run.
      if (attempt) return { status: 0, problem: `connection lost (${mensajeDe(error)})` };
      continue;
    }
    if (!esTransitorio(`HTTP ${response.status}`)) break;
  }
  if (!response) return { status: 0 };
  if (!response.ok) return { status: response.status };
  // Plain string scanning: a full HTML parse of the ~180 KB page costs too much CPU on the
  // Free plan (10 ms per invocation).
  const html = await response.text();
  const boletin = (html.match(/BOP\s+núm\.\s*(\d+)/) ?? [])[1] ?? "";
  const items: Omit<BopNotice, "creadoEn">[] = [];
  const blocks = html.split('<li class="elementoListado').slice(1);
  if (!blocks.length && isoDate > addDays(madridToday(), -BOP_EMPTY_DAYS)) return { status: response.status, problem: "la página del boletín no tiene ningún anuncio (¿ha cambiado su diseño?)" };
  for (const block of blocks) {
    // Older bulletins (2022-2023) name the advertiser "Ayuntamiento de Gines".
    const town = cleanText((block.match(/campo_1">[\s\S]*?<div class="container">([^<]*)</) ?? [])[1] ?? "").replace(/^ayuntamiento de\s+/i, "");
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
  // The bulletin's own category ("Fiscales", "Reglamentos", "Empleados y Cargos Electos"), since 2023.
  const metadato = cleanText((html.match(/Metadato:\s*<\/[^>]+>\s*(?:<[^>]+>\s*)*([^<]+)</) ?? [])[1] ?? "");
  if (metadato) notice.metadato = decodeEntities(metadato);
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
  if (buffer && download.isPdf) await readBopNumbers(env, notice, buffer);
  return null;
}

// Case-file and resolution numbers of a BOP notice, with OCR for image-only PDFs (src/ocr.ts).
// Returns false when the AI budget ran out, so the notice is tried again later.
async function readBopNumbers(env: Env, notice: BopNotice, buffer: ArrayBuffer): Promise<boolean> {
  const read = await documentText(env, buffer, true);
  if (read.error?.startsWith("AI:")) return false;
  if (read.text) setRefs(notice, findReferences(read.text));
  notice.lectura = { fecha: new Date().toISOString(), ocr: Boolean(read.ocr) };
  return true;
}

// Older notices archived before OCR: image-only PDFs whose numbers were never read.
const BOP_OCR_PER_RUN = 3;
async function readOldBopScans(env: Env, notices: BopNotice[]): Promise<number> {
  if (!env.ARCHIVE) return 0;
  let done = 0;
  // Only this year's: the backfilled archive (2022-2025) has a text layer, and an old scan's
  // numbers are not worth the AI budget.
  const recent = (n: BopNotice) => n.fecha.slice(-4) >= String(new Date().getUTCFullYear());
  const todo = notices.filter((n) => recent(n) && n.archivo?.estado === "guardado" && n.archivo.clave.endsWith(".pdf") && !n.lectura && !n.expedientes?.length && !n.resoluciones?.length);
  for (const notice of todo.slice(0, BOP_OCR_PER_RUN)) {
    const object = await env.ARCHIVE.get((notice.archivo as { clave: string }).clave);
    if (!object) continue;
    if (!(await readBopNumbers(env, notice, await object.arrayBuffer()))) break;
    done += 1;
  }
  return done;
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

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*"
    }
  });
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
    // Cloudflare Web Analytics (I.analitica): its beacon script and where it reports.
    `default-src 'self'; img-src 'self' data:; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self'${I.analitica ? " https://static.cloudflareinsights.com" : ""}; connect-src 'self'${I.analitica ? " https://cloudflareinsights.com" : ""}`
  );
  if (cacheControl) {
    headers.set("cache-control", cacheControl);
  }
  // Test instances stay out of search engines entirely.
  if (!I.indexable) headers.set("x-robots-tag", "noindex, nofollow, noarchive");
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
      const [entries, bop] = await Promise.all([loadPublicEntries(env), loadPublicBop(env)]);
      return {
        eyebrow: `Hoy en el ${I.ayuntamiento}`,
        title: "Lo que publica tu Ayuntamiento, explicado y guardado",
        detail: `${entries.length.toLocaleString("es-ES")} anuncios del tablón y ${bop.length.toLocaleString("es-ES")} del BOP, con sus datos clave y una copia de cada documento.`
      };
    }
    case "plazos": {
      const { dated, relative } = openDeadlines(await loadPublicEntries(env));
      const n = dated.length + relative.length;
      const next = dated[0];
      return {
        eyebrow: `${I.ayuntamiento} · plazos abiertos`,
        title: n ? `${n} ${n === 1 ? "plazo abierto" : "plazos abiertos"} para participar` : "Plazos abiertos",
        detail: next ? `El próximo cierra el ${formatDay(next.end!)}: ${entryTitle(next.entry)}.` : "Solicitudes, inscripciones y convocatorias en las que todavía puedes participar."
      };
    }
    case "pleno":
      return I.actasPleno
        ? { eyebrow: `${I.ayuntamiento} · Pleno municipal`, title: "Qué decide el Pleno y cómo vota cada grupo", detail: "Acuerdos, votaciones por grupo, mociones y ruegos y preguntas de la oposición, leídos de las actas." }
        : null;
    case "procedimientos":
      return { eyebrow: `${I.ayuntamiento} · seguimiento`, title: "Cuánto tarda cada asunto, de la convocatoria a la resolución", detail: "Documentos del tablón y del BOP agrupados por expediente, con el tiempo entre el primero y el último." };
    case "presupuesto":
      return liq
        ? {
            eyebrow: `${I.ayuntamiento} · cuentas de ${lastYear}`,
            title: "Presupuesto y gasto: en qué se va el dinero del municipio",
            detail: `${eur(liq.total)} gastados en ${lastYear}${provisional}, ${Math.round(liq.total / pop).toLocaleString("es-ES")} € por habitante, comparado con municipios similares.`
          }
        : null;
    case "fiestas": {
      const f = (liq as unknown as { fiestas?: { total: number; comparacionPorHabitante: number } })?.fiestas;
      return f && lastYear
        ? {
            eyebrow: `${I.ayuntamiento} · fiestas ${lastYear}`,
            title: `Cuánto gasta el Ayuntamiento de ${I.municipio} en fiestas`,
            detail: `${eur(f.total)} en fiestas en ${lastYear}${provisional}: ${Math.round(f.total / pop)} € por habitante, frente a ${Math.round(f.comparacionPorHabitante)} € de media en municipios similares.`
          }
        : null;
    }
    case "empresas":
      return I.contratosMenores
        ? { eyebrow: `${I.ayuntamiento} · contratos menores`, title: "Qué empresas contratan con el Ayuntamiento y cuánto cobran", detail: "Contratos menores por empresa y año, con el importe cuando el anuncio lo publica." }
        : null;
    case "contratos":
      return I.contratosMenores
        ? { eyebrow: `${I.ayuntamiento} · contratos menores`, title: "Cómo contrata el Ayuntamiento: urgencias, emergencias, plazos y quién adjudica", detail: "Cada contrato menor por tramitación, tipo, plazo de ejecución y órgano de contratación, con el concejal responsable." }
        : null;
    case "transparencia": {
      const last = transparencyByYear(await transparencyInput(env)).scores.filter((x) => x.score !== null && !x.current).pop();
      return {
        eyebrow: `${I.ayuntamiento} · transparencia`,
        title: "Cuánto publica el Ayuntamiento cada año",
        detail: `Una nota de 0 a 100 según los contratos con su importe, las actas, el presupuesto y las cuentas${last ? `: ${last.score} en ${last.year}` : ""}.`
      };
    }
    case "subvenciones":
      return I.bdns
        ? { eyebrow: `${I.ayuntamiento} · subvenciones`, title: "El dinero que recibe de otras administraciones y el que reparte", detail: "Según la Base de Datos Nacional de Subvenciones: quién da, cuánto y para qué." }
        : null;
    case "vecinos": {
      const p = vecinosPresupuestos as unknown as VecinosPresupuestos;
      if (!hasVecinos(p)) return null;
      const names = Object.entries(p.municipios).filter(([code]) => code !== p.propio).map(([, n]) => n).sort((a, b) => a.localeCompare(b, "es"));
      return { eyebrow: `${I.ayuntamiento} · comparado con sus vecinos`, title: `${I.municipio} y sus vecinos, por habitante`, detail: `Gasto, deuda, días en pagar y contratos al lado de ${names.length > 1 ? `${names.slice(0, -1).join(", ")} y ${names.at(-1)}` : names.join("")}.` };
    }
    case "deuda":
      return { eyebrow: `${I.ayuntamiento} · Ministerio de Hacienda`, title: "Cuánto debe, cuánto tarda en pagar y si rinde sus cuentas a tiempo", detail: "Deuda, días de pago frente al límite legal de 30, caja, facturas pendientes y plazos de la Cuenta General." };
    case "sociedades":
      return { eyebrow: `${I.ayuntamiento} · sus empresas`, title: "Las sociedades del Ayuntamiento: si rinden cuentas, qué ganan y qué deben", detail: "De quién son, sus ingresos, pérdidas y deudas, y dónde aparecen en las actas de la Junta de Gobierno y del Pleno." };
    case "prensa":
      return I.prensa
        ? { eyebrow: `${I.ayuntamiento} · lo que dijo`, title: "El periódico y las revistas del Ayuntamiento, guardados", detail: "Cada número, con su original y una copia, para comparar lo que se anunció con lo que se hizo." }
        : null;
    case "dijeron-hicieron":
      return I.prensa ? { eyebrow: `${I.ayuntamiento} · lo que dijo y lo que hizo`, title: "Lo que dijeron y lo que hicieron", detail: "Lo que el Ayuntamiento cuenta en su periódico, junto a los contratos y acuerdos que lo respaldan o no." } : null;
    case "curiosidades":
      return { eyebrow: `${I.ayuntamiento} · en sus propios documentos`, title: "Curiosidades", detail: "Detalles llamativos de contratos, acuerdos y anuncios, con las palabras del documento y el enlace al original." };
    case "cambios":
      return { eyebrow: `${I.ayuntamiento} · documentos`, title: "Documentos cambiados después de publicarse", detail: "Cada documento copiado se vuelve a comprobar; si cambia, se guardan las dos versiones y se dice qué cambió." };
    case "cifras":
      return { eyebrow: `${I.ayuntamiento} · últimos 12 meses`, title: "Qué publica el Ayuntamiento, cuánto y qué pasa con esos documentos", detail: "Anuncios por mes y por tema, documentos retirados, Pleno y tiempos de cada procedimiento." };
    case "feeds":
      return { eyebrow: "Suscríbete", title: "Canales por tema: recibe solo lo que te interesa", detail: `RSS y JSON Feed: ${TOPICS.filter((t) => t.slug !== "todo").map((t) => t.name.toLowerCase()).slice(2, 8).join(", ")}…` };
  }
  if (path.startsWith("p/")) {
    const entry = (await loadPublicEntries(env)).find((e) => e.id === path.slice(2));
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
  const termCard = termOgCard(path, budget);
  if (termCard) return termCard;
  const yearCard = path.match(/^anio\/(\d{4})$/);
  if (yearCard) {
    const y = budget.años[yearCard[1]];
    const spent = y?.liquidacion ? Object.values(y.liquidacion.gastos).reduce((n, c) => n + c.obligaciones, 0) : null;
    const mayor = governmentOf(Number(yearCard[1]));
    return {
      eyebrow: `${I.ayuntamiento} · año a año`,
      title: `${yearCard[1]} en ${I.municipio}`,
      detail: [spent ? `${eur(spent)} gastados` : "", mayor ? `Alcaldía: ${mayor}` : "", "dinero, Pleno, contratos y publicaciones"].filter(Boolean).join(" · ")
    };
  }
  if (path.startsWith("bop/")) {
    const notice = (await loadBop(env)).find((n) => n.cve === path.slice(4).toUpperCase());
    if (!notice) return null;
    return { eyebrow: `${I.boletin.nombre} · ${notice.fecha}`, tag: /^\d+$/.test(notice.boletin) ? `BOP núm. ${notice.boletin}` : notice.boletin, title: notice.titulo, detail: `Anuncio del ${I.ayuntamiento} en el ${I.boletin.nombreLargo}.` };
  }
  return null;
}

function formatDay(isoDate: string): string {
  return new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${isoDate}T00:00:00Z`));
}

// Every archived copy with where it came from and its SHA-256, so anyone (and the weekly
// mirrors) can check that a copy is unchanged. Board and BOP records live in KV; minor
// contract copies are listed from R2, whose objects carry the same fields as metadata.
async function buildManifest(env: Env, origin: string, entries: BoardEntry[], bop: BopNotice[]) {
  type Item = { tipo: "tablon" | "bop" | "contrato" | "acta" | "presupuesto" | "junta"; id: string; copia: string | null; registro: string; origen: string | null; sha256: string | null; bytes: number | null; guardadoEn: string | null; version?: number; retirada?: { fecha: string; motivo: string } };
  const item = (tipo: Item["tipo"], id: string, clave: string, origen: string | null, a: { sha256?: string; bytes?: number; guardadoEn?: string }): Item => {
    const copia = `${origin}/archivo/${clave.replace(/^documentos\//, "")}`;
    return { tipo, id, copia, registro: copia.replace(/(?:\.v\d+)?\.[a-z0-9]+$/i, ".json"), origen, sha256: a.sha256 || null, bytes: a.bytes ?? null, guardadoEn: a.guardadoEn ?? null };
  };
  const archivos: Item[] = [];
  for (const e of entries) {
    if (e.archivo?.estado !== "guardado") continue;
    archivos.push(item("tablon", e.id, e.archivo.clave, e.link, e.archivo));
    // Later versions, when the council replaced the file (src/cambios.ts).
    for (const c of e.cambios ?? []) archivos.push({ ...item("tablon", e.id, c.clave, e.link, { sha256: c.sha256, bytes: c.bytes, guardadoEn: c.detectadoEn }), version: c.version });
  }
  for (const n of bop) if (n.archivo?.estado === "guardado") archivos.push(item("bop", n.cve, n.archivo.clave, n.url, n.archivo));
  for (const [listPrefix, tipo] of [["contratos/", "contrato"], ["actas/", "acta"], ["presupuestos/", "presupuesto"], ["junta/", "junta"]] as const) {
    if (!env.ARCHIVE) break;
    let cursor: string | undefined;
    do {
      const page = await env.ARCHIVE.list({ prefix: listPrefix, cursor, include: ["customMetadata"] });
      for (const object of page.objects) {
        if (/\.(json|html)$/.test(object.key)) continue;
        const meta = object.customMetadata ?? {};
        const id = object.key.replace(/^(?:contratos|actas|presupuestos|junta)\//, "").replace(/\.[a-z0-9]+$/i, "");
        // Uploaded by hand (documents the council handed over): the details are only in the record.
        const record = meta.sha256 || tipo !== "presupuesto" ? null : await env.ARCHIVE.get(`presupuestos/${id}.json`).then((r) => r?.json<{ sha256?: string; guardadoEn?: string }>() ?? null);
        archivos.push(item(tipo, id, object.key, meta.source ?? null, { sha256: meta.sha256 ?? record?.sha256, bytes: object.size, guardadoEn: meta.savedAt ?? record?.guardadoEn }));
      }
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
  }
  // Locked copies keep their record and hash; only the file link goes.
  const locks = await loadLocks(env.TRANSPARENCIA_KV);
  for (const a of archivos) {
    const lock = a.tipo === "acta" || a.tipo === "presupuesto" || a.tipo === "junta" ? undefined : findLock(locks, a.tipo, a.id);
    if (lock) Object.assign(a, { copia: null, retirada: { fecha: lock.fecha, motivo: lock.motivo } });
  }
  archivos.sort((a, b) => (b.guardadoEn ?? "").localeCompare(a.guardadoEn ?? ""));
  return {
    descripcion: "Copias archivadas por Transparencia Ciudadana: cada archivo tal como lo publicó (o lo entregó) el organismo, con su origen y su huella SHA-256.",
    licencia: "CC BY 4.0 (los documentos son del organismo que los publicó)",
    generado: new Date().toISOString(),
    codigo: sourceInfo(),
    total: archivos.length,
    archivos
  };
}

// ---------------------------------------------------------------------------------------
// Personal data policy (src/privacy.ts)

async function applyPrivacyPolicy(env: Env, entries: BoardEntry[], maxChecks: number): Promise<boolean> {
  const now = Date.now();
  let changed = false;
  const due = entries
    .filter(
      (e) =>
        e.privacidad?.datosPersonales &&
        e.archivo?.estado === "guardado" &&
        !e.privacidad.retiradoEnSede &&
        (!e.privacidad.comprobadoEn || now - Date.parse(e.privacidad.comprobadoEn) > RECHECK_DAYS * 86400000)
    )
    .sort((a, b) => dateValueOf(a.fechaPublicacion) - dateValueOf(b.fechaPublicacion))
    .slice(0, maxChecks);
  for (const entry of due) {
    try {
      const details = await fetchDocumentDetails(entry.link);
      if (details.problem && !details.withdrawn) continue; // portal error: try again another day
      const checked = new Date().toISOString();
      entry.privacidad = { ...entry.privacidad!, comprobadoEn: checked, ...(details.withdrawn ? { retiradoEnSede: checked } : {}) };
      changed = true;
    } catch (error) {
      console.error("privacy check failed", entry.id, error);
    }
  }

  const locks = await loadLocks(env.TRANSPARENCIA_KV, true);
  let added = 0;
  for (const entry of entries) {
    if (!graceOver(entry.privacidad, now) || findLock(locks, "tablon", entry.id)) continue;
    locks.push({ tipo: "tablon", id: entry.id, motivo: "datos personales", alcance: "copia", fecha: new Date(now).toISOString(), titulo: descriptiveTitle(entry) });
    added += 1;
  }
  if (added) await saveLocks(env.TRANSPARENCIA_KV, locks);
  return changed;
}

function dateValueOf(dmy: string): number {
  const [d, m, y] = dmy.split("/").map(Number);
  return Date.UTC(y || 1970, (m || 1) - 1, d || 1);
}

// Entries and notices as the public sees them: with their lock, and with everything but the
// date and procedure removed when a removal covered the whole page.
async function loadPublicEntries(env: Env): Promise<BoardEntry[]> {
  const [entries, locks] = await Promise.all([loadEntries(env), loadLocks(env.TRANSPARENCIA_KV)]);
  return entries.map((entry) => {
    const lock = findLock(locks, "tablon", entry.id);
    if (!lock) return entry;
    if (lock.alcance === "copia") return { ...entry, bloqueo: lock };
    return {
      id: entry.id,
      fechaPublicacion: entry.fechaPublicacion,
      categoria: entry.categoria,
      procedimiento: entry.procedimiento,
      link: entry.link,
      resumen: "",
      titulo: "Documento retirado a petición",
      creadoEn: entry.creadoEn,
      archivo: entry.archivo,
      bloqueo: lock
    };
  });
}

async function loadPublicBop(env: Env): Promise<BopNotice[]> {
  const [notices, locks] = await Promise.all([loadBop(env), loadLocks(env.TRANSPARENCIA_KV)]);
  return notices.map((notice) => {
    const lock = findLock(locks, "bop", notice.cve);
    return lock ? { ...notice, bloqueo: lock } : notice;
  });
}

// Which archive file a path names: kind, id and R2 prefix.
function archiveTarget(pathname: string): { tipo: Bloqueo["tipo"]; id: string; prefix: string; ext?: string } | null {
  const board = pathname.match(ARCHIVE_PATH);
  if (board) return { tipo: "tablon", id: board[1].toLowerCase(), prefix: "documentos/", ext: board[2]?.toLowerCase().replace(/^v\d+\./, "") };
  const bop = pathname.match(BOP_ARCHIVE_PATH);
  if (bop) return { tipo: "bop", id: bop[1].toUpperCase(), prefix: "bop/", ext: bop[2]?.toLowerCase() };
  const contract = pathname.match(CONTRACT_ARCHIVE_PATH);
  if (contract) return { tipo: "contrato", id: contract[1].toLowerCase(), prefix: "contratos/", ext: contract[2]?.toLowerCase() };
  return null;
}

// Junta de Gobierno minutes whose official PDF shows full identity numbers (early ones list the
// members with their DNI): the copy is kept, with its record and hash, but not served.
async function withheldJuntaCopy(env: Env, url: URL): Promise<Response | null> {
  const m = url.pathname.match(JUNTA_ARCHIVE_PATH);
  if (!m || m[2]?.toLowerCase() === "json") return null;
  const s = (await loadJunta(env.TRANSPARENCIA_KV)).find((x) => x.id === m[1].toLowerCase());
  if (!s?.dniVisibles) return null;
  const html = `<!doctype html><html lang="es"><meta charset="utf-8"><title>Copia no disponible</title><body style="font-family:system-ui;max-width:40rem;margin:3rem auto;padding:0 1rem"><h1>Copia no disponible</h1><p>El acta oficial de esta sesión muestra números de DNI completos, así que este sitio guarda su copia pero no la sirve.</p><p><a href="${s.enlace}" rel="noopener" target="_blank">Acta en la sede electrónica</a> · <a href="/junta-de-gobierno/${s.id}">Acuerdos de la sesión</a> · <a href="/archivo/junta/${s.id}.json" rel="noopener" target="_blank">Registro de la copia (huella SHA-256)</a></p></body></html>`;
  return withSecurityHeaders(new Response(html, { status: 410, headers: { "content-type": "text/html; charset=utf-8", "x-robots-tag": "noindex" } }), "no-store");
}

// A locked copy: 410 Gone with an explanation; its record (.json) is still served.
async function lockedArchiveResponse(env: Env, url: URL): Promise<Response | null> {
  const target = archiveTarget(url.pathname);
  if (!target || target.ext === "json") return null;
  const lock = findLock(await loadLocks(env.TRANSPARENCIA_KV), target.tipo, target.id);
  if (!lock) return null;
  const record = env.ARCHIVE ? await env.ARCHIVE.get(`${target.prefix}${target.id}.json`) : null;
  const sha = record ? ((JSON.parse(await record.text()) as { sha256?: string }).sha256 ?? null) : null;
  const recordUrl = url.pathname.replace(/(?:\.v\d+)?\.[a-z0-9]+$/i, "") + ".json";
  const response = new Response(removalTombstone(url.origin, lock, sha, recordUrl), {
    status: 410,
    headers: { "content-type": "text/html; charset=utf-8", "x-robots-tag": "noindex" }
  });
  return withSecurityHeaders(response, "no-store");
}

async function handleContact(request: Request, env: Env, url: URL): Promise<Response> {
  const page = (html: string, status: number) =>
    withSecurityHeaders(new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8" } }), "no-store");
  // Every form shown again carries a fresh stamp (src/about.ts, checkStamp).
  const render = async (o: { mensaje?: string; error?: string; pagina?: string }) =>
    renderContactPage(url.origin, { ...o, stamp: env.ADMIN_TOKEN ? await contactStamp(env.ADMIN_TOKEN) : undefined });
  const form = await request.formData().catch(() => null);
  const thanks = "Mensaje recibido. Gracias.";
  const stamp = env.ADMIN_TOKEN ? await checkStamp(env.ADMIN_TOKEN, String(form?.get("sello") ?? "")) : "ok";
  const parsed = parseContact(form, url.origin);
  if (stamp === "spam" || "spam" in parsed) {
    console.log("contacto: descartado", stamp === "spam" ? "sello" : "honeypot");
    return page(await render({ mensaje: thanks }), 200);
  }
  if ("error" in parsed) return page(await render({ error: parsed.error }), 400);
  if (stamp === "expired") return page(await render({ error: "El formulario llevaba demasiado tiempo abierto. Vuelve a escribir el mensaje y envíalo." }), 400);
  if (!(await allowRequest(env.TRANSPARENCIA_KV, request.headers.get("cf-connecting-ip") ?? "unknown", "Contacto"))) {
    return page(await render({ error: "Has enviado varios mensajes hoy. Inténtalo mañana." }), 429);
  }
  const m: Mensaje = { id: crypto.randomUUID(), fecha: new Date().toISOString(), ...parsed.mensaje };
  await saveMessages(env.TRANSPARENCIA_KV, [m, ...(await loadMessages(env.TRANSPARENCIA_KV))]);
  const notice = contactNotice(url.origin, m);
  await sendOperatorEmail(env, notice.subject, notice.text, m.contacto || undefined);
  const chat = await env.TRANSPARENCIA_KV.get("telegramAdmin");
  if (chat && env.TELEGRAM_BOT_TOKEN) {
    try { await tgApi(env, "sendMessage", { chat_id: Number(chat), text: `${notice.subject}\n\n${m.mensaje.slice(0, 3000)}${m.contacto ? `\n\nResponder a: ${m.contacto}` : ""}`, link_preview_options: { is_disabled: true } }); } catch (e) { console.error("contact telegram", e); }
  }
  return page(await render({ mensaje: m.contacto ? `${thanks} Te responderemos por correo.` : thanks }), 200);
}

// Email alerts (src/emailAlertas.ts, src/emailAlertasPages.ts). Never cached: every page is per
// person or answers a form.
async function handleEmailAlerts(request: Request, env: Env, url: URL): Promise<Response> {
  const page = (html: string, status = 200) => withSecurityHeaders(new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8" } }), "no-store");
  const back = (path: string) => withSecurityHeaders(new Response(null, { status: 303, headers: { location: path } }), "no-store");
  const kv = env.TRANSPARENCIA_KV;
  const post = request.method === "POST";
  const form = post ? await request.formData().catch(() => null) : null;
  const field = (name: string, max: number) => String(form?.get(name) ?? "").trim().slice(0, max);

  const bot = await telegramBotName(env);
  if (url.pathname === "/avisos/telegram") {
    // "Seguir en Telegram": to the bot, with the term in the start link when it fits.
    const termino = cleanTerm(url.searchParams.get("termino") ?? "").slice(0, 120);
    const problem = termino ? termProblem(termino, []) : null;
    if (problem) return page(renderAvisosPage(url.origin, { termino, bot, telegramError: problem }), 400);
    const payload = termino ? startPayload(termino) : null;
    const target = bot ? `https://t.me/${bot}${payload ? `?start=${payload}` : ""}` : `https://t.me/${I.telegram}`;
    return withSecurityHeaders(new Response(null, { status: 302, headers: { location: target } }), "no-store");
  }
  if (url.pathname === "/avisos" || url.pathname === "/avisos/") {
    if (!post) return page(renderAvisosPage(url.origin, { termino: (url.searchParams.get("termino") ?? "").slice(0, 60), bot }));
    const termino = field("termino", 120);
    const correo = field("correo", 200);
    if (field("web", 200)) return page(renderAvisosPage(url.origin, { enviado: true, bot })); // honeypot
    if (!(await allowRequest(kv, request.headers.get("cf-connecting-ip") ?? "unknown", "Avisos"))) {
      return page(renderAvisosPage(url.origin, { termino, correo, bot, error: "Has enviado el formulario varias veces hoy. Inténtalo mañana." }), 429);
    }
    const result = await subscribe(env, url.origin, correo, termino);
    return result.ok ? page(renderAvisosPage(url.origin, { enviado: true, bot })) : page(renderAvisosPage(url.origin, { termino, correo, bot, error: result.error }), 400);
  }

  const m = url.pathname.match(/^\/avisos\/(confirmar|gestionar|baja)\/([0-9a-f]{32})$/);
  if (!m) return page(renderGonePage(url.origin, "invalido"), 404);
  const [, what, id] = m;
  const sub = await getSubscription(kv, id);

  if (what === "baja") {
    if (post) {
      await unsubscribe(kv, id);
      // One-click unsubscribe from the mail client (RFC 8058) gets a plain answer.
      return form?.get("List-Unsubscribe") ? withSecurityHeaders(new Response("ok"), "no-store") : page(renderGonePage(url.origin, "baja"));
    }
    return sub ? page(renderUnsubscribePage(url.origin, sub)) : page(renderGonePage(url.origin, "invalido"), 404);
  }
  if (!sub) return page(renderGonePage(url.origin, "invalido"), 404);
  if (what === "confirmar") {
    if (!post) return sub.confirmado ? back(`/avisos/gestionar/${id}`) : page(renderConfirmPage(url.origin, sub));
    await confirm(kv, id);
    return back(`/avisos/gestionar/${id}?hecho=confirmado`);
  }
  // gestionar
  if (post) {
    const accion = field("accion", 10) === "quitar" ? "quitar" : "anadir";
    const termino = field("termino", 120);
    const error = await changeTerms(kv, id, accion, termino);
    if (error) return page(renderManagePage(url.origin, (await getSubscription(kv, id)) ?? sub, { termino: accion === "anadir" ? termino : "", error }), 400);
    return back(`/avisos/gestionar/${id}?hecho=${accion}`);
  }
  const hecho = url.searchParams.get("hecho");
  const mensaje = hecho === "confirmado" ? "Listo: tu correo está confirmado. Te escribiremos cuando salga algo nuevo." : hecho === "anadir" ? "Añadido." : hecho === "quitar" ? "Quitado." : undefined;
  return page(renderManagePage(url.origin, sub, { termino: (url.searchParams.get("termino") ?? "").slice(0, 60), mensaje }));
}

// The bot's username (for t.me links), asked once to Telegram and kept a week.
async function telegramBotName(env: Env): Promise<string | null> {
  if (!env.TELEGRAM_BOT_TOKEN) return null;
  const kept = await env.TRANSPARENCIA_KV.get("telegramBotUsuario");
  if (kept) return kept;
  try {
    const bot = (await tgApi(env, "getMe", {})) as { username?: string };
    if (!bot.username) return null;
    await env.TRANSPARENCIA_KV.put("telegramBotUsuario", bot.username, { expirationTtl: 7 * 86400 });
    return bot.username;
  } catch {
    return null;
  }
}

async function handleRemovalRequest(request: Request, env: Env, url: URL): Promise<Response> {
  const page = (html: string, status: number) =>
    withSecurityHeaders(new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8" } }), "no-store");
  const form = await request.formData().catch(() => null);
  const field = (name: string, max: number) => String(form?.get(name) ?? "").trim().slice(0, max);
  const pagina = field("pagina", 300);
  if (field("web", 200)) return page(renderRemovalRequestPage(url.origin, { mensaje: "Solicitud recibida." }), 200); // honeypot
  const contacto = field("contacto", 200);
  const explicacion = field("explicacion", 2000);
  if (!pagina || !explicacion || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contacto)) {
    return page(renderRemovalRequestPage(url.origin, { pagina, error: "Faltan datos: indica la página, explica el motivo y deja un correo válido." }), 400);
  }
  if (!(await allowRequest(env.TRANSPARENCIA_KV, request.headers.get("cf-connecting-ip") ?? "unknown"))) {
    return page(renderRemovalRequestPage(url.origin, { pagina, error: "Has enviado varias solicitudes hoy. Inténtalo mañana." }), 429);
  }
  const list = await loadRequests(env.TRANSPARENCIA_KV);
  const solicitud: Solicitud = {
    id: crypto.randomUUID(),
    fecha: new Date().toISOString(),
    pagina,
    motivo: field("motivo", 80),
    explicacion,
    contacto,
    estado: "pendiente"
  };
  await saveRequests(env.TRANSPARENCIA_KV, [solicitud, ...list]);
  const mail = removalRequestEmail(url.origin, solicitud);
  await sendOperatorEmail(env, mail.subject, mail.text, contacto);
  return page(renderRemovalRequestPage(url.origin, { mensaje: "Solicitud recibida. Te responderemos por correo en un plazo máximo de un mes." }), 200);
}

// POST /admin/retirar {tipo, id, alcance?, nota?, solicitud?}: remove a copy (or the whole page)
// on request. POST /admin/restaurar {tipo, id}: undo it. Both Bearer ADMIN_TOKEN.
async function handleAdminRemoval(request: Request, env: Env, url: URL, restore: boolean): Promise<Response> {
  const body = (await request.json().catch(() => ({}))) as { tipo?: string; id?: string; alcance?: string; nota?: string; solicitud?: string };
  const tipo = body.tipo as Bloqueo["tipo"];
  if (!["tablon", "bop", "contrato"].includes(tipo) || !body.id) {
    return withSecurityHeaders(jsonResponse({ error: "tipo (tablon|bop|contrato) e id son obligatorios" }, 400), "no-store");
  }
  const id = tipo === "bop" ? body.id.toUpperCase() : body.id.toLowerCase();
  const locks = await loadLocks(env.TRANSPARENCIA_KV, true);
  const existing = findLock(locks, tipo, id);
  if (restore) {
    if (!existing) return withSecurityHeaders(jsonResponse({ error: "no está retirado" }, 404), "no-store");
    await saveLocks(env.TRANSPARENCIA_KV, locks.filter((l) => l !== existing));
  } else {
    let titulo = id;
    if (tipo === "tablon") {
      const entry = (await loadEntries(env)).find((e) => e.id === id);
      if (!entry) return withSecurityHeaders(jsonResponse({ error: "anuncio no encontrado" }, 404), "no-store");
      titulo = descriptiveTitle(entry);
    } else if (tipo === "bop") {
      const notice = (await loadBop(env)).find((n) => n.cve === id);
      if (!notice) return withSecurityHeaders(jsonResponse({ error: "anuncio del BOP no encontrado" }, 404), "no-store");
      titulo = notice.titulo;
    } else {
      titulo = (await loadContracts(env.TRANSPARENCIA_KV)).find((c) => c.id === id)?.titulo ?? "Contrato menor";
    }
    const lock: Bloqueo = {
      tipo,
      id,
      motivo: "a petición",
      alcance: body.alcance === "todo" && tipo === "tablon" ? "todo" : "copia",
      fecha: new Date().toISOString(),
      titulo,
      ...(body.nota ? { nota: String(body.nota).slice(0, 300) } : {})
    };
    await saveLocks(env.TRANSPARENCIA_KV, [...locks.filter((l) => l !== existing), lock]);
    if (body.solicitud) {
      const list = await loadRequests(env.TRANSPARENCIA_KV);
      await saveRequests(env.TRANSPARENCIA_KV, list.filter((r) => r.id !== body.solicitud));
    }
  }
  return withSecurityHeaders(jsonResponse({ ok: true, bloqueos: (await loadLocks(env.TRANSPARENCIA_KV, true)).length }), "no-store");
}

// ---------------------------------------------------------------------------------------
// Notifications (src/notify.ts)

const REMINDER_DAYS = 20; // removal requests must be answered within a month

// Every URL of the sitemaps, by part (src/sitemap.ts), with the date its content last changed.
async function sitemaps(env: Env): Promise<Record<string, SitemapUrl[]>> {
  const [{ normas }, sessions, junta, entries, bop, contracts] = await Promise.all([
    loadPublicNormativa(env.TRANSPARENCIA_KV),
    loadSessions(env.TRANSPARENCIA_KV),
    I.actasJunta ? loadJunta(env.TRANSPARENCIA_KV) : Promise.resolve([]),
    loadPublicEntries(env),
    loadPublicBop(env),
    I.contratosMenores ? loadPublicContracts(env) : Promise.resolve([])
  ]);
  const budget = budgetData as unknown as BudgetData;
  const plenos = dedupe(sessions);
  const juntas = dedupeJunta(junta).filter((s) => !s.escaneada);
  const tablon = boardUrls(entries);
  const boletin = bulletinUrls(bop);
  const news = latest([...tablon, ...boletin].map((u) => u.lastmod));
  const lastPleno = latest(plenos.map((s) => s.fecha));
  const lastJunta = latest(juntas.map((s) => s.fecha));
  const lastContract = latest(contracts.map((c) => c.fecha));
  const lastNorma = latest(normas.map((n) => n.actualizado));
  const section = (loc: string, lastmod: string | null, changefreq: SitemapUrl["changefreq"], priority: number): SitemapUrl => ({ loc, lastmod, changefreq, priority });
  const secciones: SitemapUrl[] = [
    section("/", news, "daily", 1),
    section("/publicaciones", news, "daily", 0.8),
    section("/plazos", news, "daily", 0.8),
    section("/normativa", lastNorma, "weekly", 0.9),
    section("/pleno", lastPleno, "weekly", 0.8),
    ...(I.actasPleno ? [section("/pleno/temas", lastPleno, "weekly", 0.7)] : []),
    ...(I.actasJunta ? [section("/junta-de-gobierno", lastJunta, "weekly", 0.7), ...[...new Set(juntas.map((s) => s.fecha?.slice(0, 4)).filter((y): y is string => Boolean(y)))].map((y) => section(`/junta-de-gobierno/${y}`, latest(juntas.filter((s) => s.fecha?.startsWith(y)).map((s) => s.fecha)), "monthly", 0.5))] : []),
    ...(I.contratosMenores ? [section("/contratos", lastContract, "weekly", 0.8), section("/empresas", lastContract, "weekly", 0.7), section("/empresas/senales", lastContract, "weekly", 0.6)] : []),
    section("/empresas/licitaciones", null, "daily", 0.7),
    section("/presupuesto", null, "monthly", 0.8),
    section("/fiestas", lastContract, "monthly", 0.6),
    section("/transparencia", null, "monthly", 0.6),
    ...(I.prensa ? [section("/prensa", null, "monthly", 0.5)] : []),
    section("/cambios", null, "weekly", 0.4),
    ...(I.prensa ? [section("/dijeron-hicieron", null, "weekly", 0.6)] : []),
    section("/curiosidades", null, "weekly", 0.5),
    ...(I.bdns ? [section("/subvenciones", null, "weekly", 0.6)] : []),
    section("/deuda-y-pagos", null, "monthly", 0.6),
    ...(hasVecinos(vecinosPresupuestos as unknown as VecinosPresupuestos) ? [section("/vecinos", null, "monthly", 0.6)] : []),
    section("/sociedades-municipales", null, "monthly", 0.5),
    section("/cifras", news, "weekly", 0.5),
    section("/datos", null, "monthly", 0.4),
    section("/metodo", null, "monthly", 0.4),
    section("/quienes-somos", null, "yearly", 0.3),
    section("/feeds", null, "monthly", 0.3),
    ...siteYears(budget).map((y) => section(`/${y}`, null, "monthly", 0.6)),
    ...(shownTerms(budget).length ? [section("/mandatos", null, "monthly", 0.5)] : []),
    ...shownTerms(budget).map((t) => section(`/mandatos/${t.slug}`, null, "monthly", 0.5)),
    ...shownTenures(budget).map((t) => section(`/alcaldes/${t.slug}`, null, "monthly", 0.5))
  ];
  return {
    secciones,
    normativa: normas.map((n) => ({ loc: `/normativa/${n.slug}`, lastmod: n.actualizado, changefreq: "monthly", priority: 0.9 })),
    pleno: plenos.map((s) => ({ loc: sessionHref(s, plenos), lastmod: s.fecha, changefreq: "yearly", priority: 0.6 })),
    junta: juntas.map((s) => ({ loc: `/junta-de-gobierno/${s.id}`, lastmod: s.fecha, changefreq: "yearly", priority: 0.5 })),
    tablon,
    bop: boletin,
    empresas: companyUrls(buildCompanies(contracts).companies.filter((c) => !isCodeName(c.name)))
  };
}

// The search index (src/search.ts), rebuilt at most every 10 minutes per isolate: building it
// takes ~30 ms, a search ~3 ms.
let searchCache: { at: number; origin: string; docs: ReturnType<typeof buildIndex> } | null = null;
async function searchIndex(env: Env, origin: string) {
  if (searchCache && searchCache.origin === origin && Date.now() - searchCache.at < 600000) return searchCache.docs;
  const [entries, bop, contracts, sessions, normativa, junta] = await Promise.all([loadPublicEntries(env), loadPublicBop(env), loadPublicContracts(env), loadSessions(env.TRANSPARENCIA_KV), loadPublicNormativa(env.TRANSPARENCIA_KV).then((x) => x.normas), I.actasJunta ? loadJunta(env.TRANSPARENCIA_KV) : Promise.resolve([])]);
  const normas = (await Promise.all(normativa.map(async (norma) => ({ norma, texto: await loadNormaTexto(env.TRANSPARENCIA_KV, norma.id) })))).filter((x): x is { norma: typeof x.norma; texto: NonNullable<typeof x.texto> } => Boolean(x.texto));
  const docs = buildIndex(itemsFrom(origin, entries, bop, contracts), dedupe(sessions), contracts, normas, dedupeJunta(junta));
  searchCache = { at: Date.now(), origin, docs };
  return docs;
}

// The contracts as published: natural persons by code, never by name (src/people.ts). The
// syncs keep reading loadContracts (with the names, to group a person's spellings).
// With the checks of src/contractChecks.ts; a notice the council published twice is left out
// (counted once) unless asked for, as /api/contratos does, where it is marked.
async function loadPublicContracts(env: Env, options: { withDuplicates?: boolean } = {}) {
  const checked = checkContracts(await publicContracts(await loadContracts(env.TRANSPARENCIA_KV), env.PSEUDONYM_KEY));
  return options.withDuplicates ? checked : checked.filter((c) => !c.duplicadoDe);
}

// What the feeds publish (withdrawn notices excluded), for the Telegram bot.
// What people follow with the Telegram bot (src/telegramAlertas.ts), for the admin page.
async function followsState(env: Env) {
  const [follows, correo] = await Promise.all([loadFollows(env.TRANSPARENCIA_KV), emailAlertsState(env)]);
  const { seguimientos: emailFollows, ...correoState } = correo;
  if (!Object.keys(follows).length && !Object.keys(emailFollows).length) return { ...followSummary({}, [], {}), correo: correoState };
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const recent = (await loadFeedItems(env, (env.SITE_URL ?? I.sitio).replace(/\/$/, ""))).filter((item) => item.date >= since);
  return { ...followSummary(follows, recent, emailFollows), correo: correoState };
}

async function loadFeedItems(env: Env, origin: string) {
  const [entries, bop, contracts] = await Promise.all([loadPublicEntries(env), loadPublicBop(env), loadPublicContracts(env)]);
  return itemsFrom(origin, entries, bop, contracts);
}

async function runNotifications(env: Env) {
  const origin = (env.SITE_URL ?? I.sitio).replace(/\/$/, "");
  const problems: string[] = [];
  // Each channel on its own: Telegram being down must not keep the emails from going out.
  const channel = async (name: string, send: () => Promise<string | null | undefined>) => {
    const problem = await send().catch((error) => (console.error(`${name} failed`, error), mensajeDe(error)));
    if (problem) problems.push(`${name}: ${problem}`);
  };
  const [entries, bop, contracts] = await Promise.all([loadPublicEntries(env), loadPublicBop(env), loadPublicContracts(env)]);
  // Notices still waiting for their summary go out once they have it (or it is given up),
  // but not for more than two days: late news without a summary is better than none.
  const waitSince = new Date(Date.now() - 2 * 86400_000).toISOString();
  const ready = entries.filter((e) => !(e.resumen === SUMMARY_FAILED && (e.intentos ?? 0) < MAX_ATTEMPTS && e.creadoEn > waitSince));
  // Only what was published in the last 30 days goes out: the BOP archive read backwards
  // (2022-2026) must not reach subscribers as news.
  const recentSince = new Date(Date.now() - 30 * 86400000).toISOString();
  const items = itemsFrom(origin, ready, bop, contracts).filter((i) => i.date >= recentSince);
  await channel("webhooks", async () => {
    const result = await deliverNew(env.TRANSPARENCIA_KV, items, jsonFeedItem);
    if (result.envios) console.log("webhooks", result);
    return null; // a subscriber's server failing is theirs: /admin/webhooks shows it
  });
  await channel("Telegram", async () => {
    const telegram = await runTelegram(env, origin, items);
    if (telegram.estado !== "en cola") console.log("telegram", JSON.stringify(telegram));
    return telegram.estado === "error" ? String((telegram as { error?: unknown }).error) : null;
  });
  await channel("correo", async () => {
    const correo = await runEmailAlerts(env, origin, items);
    if (correo && (correo.enviados || correo.ultimoError)) console.log("email alerts", JSON.stringify(correo));
    return correo?.ultimoError;
  });
  await channel("Telegram (comandos)", async () => {
    const setup = await setupTelegram(env, origin);
    if (setup.estado !== "ya aplicado" && setup.estado !== "sin configurar") console.log("telegram setup", JSON.stringify(setup));
    return null;
  });
  // A reminder for removal requests still open after REMINDER_DAYS.
  await channel("recordatorio de retiradas", async () => {
    const requests = await loadRequests(env.TRANSPARENCIA_KV);
    const due = requests.filter((r) => !r.recordado && Date.now() - Date.parse(r.fecha) > REMINDER_DAYS * 86400000);
    if (!due.length) return null;
    const error = await sendOperatorEmail(
      env,
      `Recordatorio: ${due.length} ${due.length === 1 ? "solicitud de retirada pendiente" : "solicitudes de retirada pendientes"}`,
      `Estas solicitudes llevan más de ${REMINDER_DAYS} días sin resolver; el plazo para responder es de un mes desde su envío.\n\n${due
        .map((r) => `- ${r.fecha.slice(0, 10)} · ${r.pagina} · ${r.motivo}`)
        .join("\n")}\n\nGET ${origin}/admin/solicitudes`
    );
    if (!error) await saveRequests(env.TRANSPARENCIA_KV, requests.map((r) => (due.includes(r) ? { ...r, recordado: true } : r)));
    return error;
  });
  return { publicaciones: items.length, lastError: problems.length ? problems.join("; ") : null };
}

function removalRequestEmail(origin: string, r: Solicitud): { subject: string; text: string } {
  const deadline = new Date(Date.parse(r.fecha));
  deadline.setUTCMonth(deadline.getUTCMonth() + 1);
  return {
    subject: `Solicitud de retirada: ${r.motivo}`,
    text: `Nueva solicitud de retirada en ${origin}

Página:     ${r.pagina}
Motivo:     ${r.motivo}
Contacto:   ${r.contacto} (responder a este correo le escribe directamente)
Recibida:   ${r.fecha}
Responder antes del ${deadline.toISOString().slice(0, 10)} (un mes).

${r.explicacion}

---
Identificador: ${r.id}

Retirar la copia (o "alcance":"todo" para la página entera):
  curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -H "content-type: application/json" \\
    -d '{"tipo":"tablon|bop|contrato","id":"<id del documento>","solicitud":"${r.id}"}' ${origin}/admin/retirar

Cerrarla sin retirar nada:
  curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -H "content-type: application/json" \\
    -d '{"id":"${r.id}"}' ${origin}/admin/descartar

Todas las pendientes: GET ${origin}/admin/solicitudes
`
  };
}

// Admin: GET /admin/webhooks; POST /admin/webhooks {url, temas}; POST /admin/webhooks/borrar {id};
// POST /admin/webhooks/probar {id}; POST /admin/correo-prueba.
async function handleAdminNotify(request: Request, env: Env, url: URL): Promise<Response> {
  const json = (data: unknown, status = 200) => withSecurityHeaders(jsonResponse(data, status), "no-store");
  if (url.pathname === "/admin/correo-prueba" && request.method === "POST") {
    const error = await sendOperatorEmail(env, "Prueba de avisos", `Los avisos de ${url.origin} llegan a esta dirección.`);
    return json({ ok: !error, error });
  }
  const hooks = await loadWebhooks(env.TRANSPARENCIA_KV);
  if (url.pathname === "/admin/webhooks" && request.method === "GET") return json({ webhooks: hooks, temas: TOPICS.map((t) => t.slug) });
  if (request.method !== "POST") return withSecurityHeaders(new Response("Method not allowed", { status: 405 }), "no-store");
  const body = (await request.json().catch(() => ({}))) as { id?: string; url?: string; temas?: string[] };
  if (url.pathname === "/admin/webhooks") {
    let target: URL;
    try {
      target = new URL(String(body.url));
    } catch {
      return json({ error: "url no válida" }, 400);
    }
    if (target.protocol !== "https:") return json({ error: "la url debe ser https" }, 400);
    const temas = (Array.isArray(body.temas) && body.temas.length ? body.temas : ["todo"]).filter((t) => TOPICS.some((topic) => topic.slug === t));
    if (!temas.length) return json({ error: `temas válidos: ${TOPICS.map((t) => t.slug).join(", ")}` }, 400);
    const hook: Webhook = { id: crypto.randomUUID(), url: target.toString(), temas, secreto: newSecret(), creadoEn: new Date().toISOString(), fallos: 0 };
    await saveWebhooks(env.TRANSPARENCIA_KV, [...hooks, hook]);
    return json({ webhook: hook, nota: "Guarda el secreto: firma cada envío (cabecera X-Transparencia-Firma: sha256=<HMAC del cuerpo>)." }, 201);
  }
  const hook = hooks.find((h) => h.id === body.id);
  if (!hook) return json({ error: "webhook no encontrado" }, 404);
  if (url.pathname === "/admin/webhooks/borrar") {
    await saveWebhooks(env.TRANSPARENCIA_KV, hooks.filter((h) => h !== hook));
    return json({ ok: true });
  }
  if (url.pathname === "/admin/webhooks/probar") {
    const payload = JSON.stringify({ evento: "prueba", generado: new Date().toISOString(), temas: hook.temas, items: [] });
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(hook.secreto), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const mac = [...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)))].map((b) => b.toString(16).padStart(2, "0")).join("");
    try {
      const response = await fetch(hook.url, {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": "TransparenciaCiudadana-webhook/1", "x-transparencia-evento": "prueba", "x-transparencia-firma": `sha256=${mac}` },
        body: payload,
        signal: AbortSignal.timeout(10000)
      });
      hook.fallos = response.ok ? 0 : Math.min(MAX_FAILURES, hook.fallos + 1);
      hook.ultimoEstado = `HTTP ${response.status}`;
    } catch (error) {
      hook.ultimoEstado = error instanceof Error ? error.message.slice(0, 120) : "error";
    }
    hook.ultimoEnvio = new Date().toISOString();
    await saveWebhooks(env.TRANSPARENCIA_KV, hooks);
    return json({ webhook: hook });
  }
  return json({ error: "no encontrado" }, 404);
}
