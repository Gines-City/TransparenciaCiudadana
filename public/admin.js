// The admin page: Cloudflare Access logs the operator in (the same login as callejero's /admin);
// without Access it asks for the token once (kept for this tab only). Then it shows /admin/estado
// as a dashboard in tabs: a summary, the backlogs ("Cola"), the scheduled jobs, each source,
// the AI spend, the alerts and the raw data. The page is read again every minute.
// Control: every job can run now; a backlog can be "sped up" (its job run again and again
// until it is empty, it stops shrinking, or the operator stops it); a cron can be paused.
// Charts are plain SVG: one series each, in the site's accent; run states carry an icon too.

const $ = (id) => document.getElementById(id);
const form = $("login");
const tokenEl = $("token");
const msg = $("msg");
const out = $("estado");
const tabsEl = $("tabs");
const tip = $("tip");
const KEY = "adminToken";

let S = null; // the last /admin/estado
let loadedAt = 0;
const running = new Map(); // action key → start time
const results = new Map(); // action key → { ok, text, at }
const progress = new Map(); // action key → text, while a looping job runs
const loops = new Map(); // backlog key → { stop: boolean }
const open = new Set(); // <details> kept open across refreshes

// --- Small helpers --------------------------------------------------------------------------
function el(tag, cls, ...kids) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const k of kids) if (k !== null && k !== undefined && k !== false) e.append(k instanceof Node ? k : String(k));
  return e;
}
const svgNS = "http://www.w3.org/2000/svg";
function svg(tag, attrs = {}, ...kids) {
  const e = document.createElementNS(svgNS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) e.setAttribute(k, String(v));
  for (const k of kids) if (k) e.append(k);
  return e;
}
const fmt = (n) => (typeof n === "number" ? n.toLocaleString("es-ES") : n ?? "—");
const compact = (n) => (typeof n !== "number" ? "—" : Math.abs(n) >= 10000 ? `${(n / 1000).toLocaleString("es-ES", { maximumFractionDigits: 1 })} mil` : n.toLocaleString("es-ES"));
const when = (iso) => (iso ? new Date(iso).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" }) : "—");
const time = (iso) => new Date(iso).toLocaleTimeString("es-ES", { timeStyle: "short" });
const auth = () => (sessionStorage.getItem(KEY) ? { authorization: `Bearer ${sessionStorage.getItem(KEY)}` } : {});
// An Access session that ran out answers with a redirect to its login page: load the page again
// so Access asks for the login.
const expired = (r) => r.type === "opaqueredirect" && (location.reload(), true);
const usd = (n) => (n ? `${n.toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 3 })} $` : "0 $");
const dur = (ms) => (ms === null || ms === undefined ? "—" : ms < 1000 ? `${ms} ms` : ms < 120000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60000)} min`);
const plural = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;

// "hace 5 min", "en 2 h"
function rel(iso) {
  if (!iso) return "—";
  const min = Math.round((Date.parse(iso) - Date.now()) / 60000);
  const a = Math.abs(min);
  const t = a < 1 ? "ahora" : a < 60 ? `${a} min` : a < 48 * 60 ? `${Math.floor(a / 60)} h${a % 60 && a < 600 ? ` ${a % 60} min` : ""}` : `${Math.round(a / 1440)} días`;
  return a < 1 ? "ahora" : min < 0 ? `hace ${t}` : `en ${t}`;
}
function etaText(h) {
  if (h === null || h === undefined) return null;
  if (h === 0) return "al día";
  if (h < 1) return "menos de 1 h a este ritmo";
  if (h < 48) return `≈ ${Math.round(h)} h a este ritmo`;
  return `≈ ${Math.round(h / 24)} días a este ritmo`;
}

const DOW = { MON: "lunes", TUE: "martes", WED: "miércoles", THU: "jueves", FRI: "viernes", SAT: "sábados", SUN: "domingos" };
// "cada hora, a y 25", "cada día, 07:00", "lunes, 06:45": local time.
function cronText(cron) {
  const [m, h, , , dow] = cron.split(/\s+/);
  if (h === "*") return `cada hora, a y ${m.padStart(2, "0")}`;
  const d = new Date();
  d.setUTCHours(Number(h), Number(m), 0, 0);
  return `${dow === "*" ? "cada día" : `los ${DOW[dow.toUpperCase()] ?? dow}`}, ${time(d.toISOString())}`;
}

// --- Tooltip (one for the page) ---------------------------------------------------------------
function showTip(evt, lines) {
  tip.replaceChildren(...lines.map((l, i) => el(i ? "span" : "strong", "", l)));
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  let x = evt.clientX + 14;
  let y = evt.clientY + 14;
  if (x + r.width > innerWidth - 8) x = evt.clientX - r.width - 14;
  if (y + r.height > innerHeight - 8) y = evt.clientY - r.height - 14;
  tip.style.transform = `translate(${Math.max(8, x)}px, ${Math.max(8, y)}px)`;
}
const hideTip = () => (tip.hidden = true);
function hover(node, lines) {
  node.addEventListener("pointermove", (e) => showTip(e, typeof lines === "function" ? lines() : lines));
  node.addEventListener("pointerleave", hideTip);
  return node;
}

// --- Charts ---------------------------------------------------------------------------------
// A line over time with its area: points [{t: ISO, v}], one series, crosshair + tooltip.
// Charts are drawn at the width they get on the page (paint() calls box.draw once it is
// placed, and again on resize), so their text stays at its real size.
function chartBox(label, draw) {
  const box = el("figure", "a-chart");
  if (label) box.append(el("figcaption", "a-chart-cap", label));
  box.draw = () => {
    const w = Math.max(280, Math.round(box.clientWidth || 600));
    if (box.drawnAt === w) return;
    box.drawnAt = w;
    box.querySelector("svg")?.remove();
    box.append(draw(w));
  };
  return box;
}

function lineChart(points, { height = 170, label, format = fmt, empty = "Aún no hay historial: se toma un punto cada hora." } = {}) {
  if (points.length < 2) {
    const box = el("figure", "a-chart");
    if (label) box.append(el("figcaption", "a-chart-cap", label));
    box.append(el("p", "a-chart-empty muted", empty));
    return box;
  }
  return chartBox(label, (W) => drawLine(points, W, height, label, format));
}
function drawLine(points, W, height, label, format) {
  const H = height;
  const P = { l: 44, r: 12, t: 10, b: 22 };
  const t0 = Date.parse(points[0].t);
  const t1 = Date.parse(points[points.length - 1].t);
  const max = Math.max(1, ...points.map((p) => p.v));
  const nice = niceMax(max);
  const x = (t) => P.l + ((Date.parse(t) - t0) / Math.max(1, t1 - t0)) * (W - P.l - P.r);
  const y = (v) => P.t + (1 - v / nice) * (H - P.t - P.b);
  const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "a-chart-svg", role: "img", "aria-label": label ?? "gráfico" });
  for (const f of [0, 0.5, 1]) {
    s.append(svg("line", { x1: P.l, x2: W - P.r, y1: y(nice * f), y2: y(nice * f), class: f ? "grid" : "axis" }));
    s.append(svg("text", { x: P.l - 6, y: y(nice * f) + 4, class: "tick", "text-anchor": "end" }, document.createTextNode(compact(nice * f))));
  }
  // Day ticks along the bottom: one every ~80 px.
  const days = Math.max(1, Math.round((t1 - t0) / 86400_000));
  const every = Math.ceil(days / Math.max(2, Math.floor((W - P.l - P.r) / 80)));
  for (let d = new Date(t0), i = 0; d.getTime() <= t1; d = new Date(d.getTime() + 86400_000), i++) {
    if (i % every) continue;
    const mid = new Date(d);
    mid.setHours(0, 0, 0, 0);
    if (mid.getTime() < t0) continue;
    s.append(svg("text", { x: x(mid.toISOString()), y: H - 6, class: "tick", "text-anchor": "middle" }, document.createTextNode(mid.toLocaleDateString("es-ES", { day: "numeric", month: "short" }))));
  }
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
  s.append(svg("path", { d: `${d}L${x(points[points.length - 1].t).toFixed(1)},${y(0)}L${x(points[0].t).toFixed(1)},${y(0)}Z`, class: "area" }));
  s.append(svg("path", { d, class: "line" }));
  const last = points[points.length - 1];
  s.append(svg("circle", { cx: x(last.t), cy: y(last.v), r: 4, class: "dot" }));
  const cross = svg("line", { y1: P.t, y2: H - P.b, class: "cross", visibility: "hidden" });
  const knob = svg("circle", { r: 4.5, class: "dot knob", visibility: "hidden" });
  s.append(cross, knob);
  const hit = svg("rect", { x: P.l, y: 0, width: W - P.l - P.r, height: H, fill: "transparent" });
  hit.addEventListener("pointermove", (e) => {
    const r = s.getBoundingClientRect();
    const tx = t0 + ((((e.clientX - r.left) / r.width) * W - P.l) / (W - P.l - P.r)) * (t1 - t0);
    let best = points[0];
    for (const p of points) if (Math.abs(Date.parse(p.t) - tx) < Math.abs(Date.parse(best.t) - tx)) best = p;
    cross.setAttribute("x1", x(best.t));
    cross.setAttribute("x2", x(best.t));
    knob.setAttribute("cx", x(best.t));
    knob.setAttribute("cy", y(best.v));
    cross.setAttribute("visibility", "visible");
    knob.setAttribute("visibility", "visible");
    showTip(e, [format(best.v), new Date(best.t).toLocaleString("es-ES", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })]);
  });
  hit.addEventListener("pointerleave", () => {
    cross.setAttribute("visibility", "hidden");
    knob.setAttribute("visibility", "hidden");
    hideTip();
  });
  s.append(hit);
  return s;
}

function niceMax(v) {
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

// Vertical bars: items [{label, v, tip: [lines], mark?: "limit"}], one series.
function barChart(items, { height = 190, label, format = fmt, limit = null } = {}) {
  if (!items.length) {
    const box = el("figure", "a-chart");
    if (label) box.append(el("figcaption", "a-chart-cap", label));
    box.append(el("p", "a-chart-empty muted", "Sin datos aún."));
    return box;
  }
  return chartBox(label, (W) => drawBars(items, W, height, label, format, limit));
}
function drawBars(items, W, height, label, format, limit) {
  const H = height;
  const P = { l: 44, r: 8, t: 10, b: 22 };
  const max = niceMax(Math.max(1, limit ?? 0, ...items.map((i) => i.v)));
  const y = (v) => P.t + (1 - v / max) * (H - P.t - P.b);
  const band = (W - P.l - P.r) / items.length;
  const bw = Math.min(42, band - 6);
  const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "a-chart-svg", role: "img", "aria-label": label ?? "gráfico" });
  for (const f of [0, 0.5, 1]) {
    s.append(svg("line", { x1: P.l, x2: W - P.r, y1: y(max * f), y2: y(max * f), class: f ? "grid" : "axis" }));
    s.append(svg("text", { x: P.l - 6, y: y(max * f) + 4, class: "tick", "text-anchor": "end" }, document.createTextNode(compact(max * f))));
  }
  if (limit) {
    s.append(svg("line", { x1: P.l, x2: W - P.r, y1: y(limit), y2: y(limit), class: "limit" }));
    s.append(svg("text", { x: W - P.r, y: y(limit) - 4, class: "tick", "text-anchor": "end" }, document.createTextNode(`límite ${compact(limit)}`)));
  }
  items.forEach((it, i) => {
    const cx = P.l + band * i + band / 2;
    const h = Math.max(it.v ? 2 : 0, y(0) - y(it.v));
    // Rounded top, square base.
    const r = Math.min(4, bw / 2, h);
    const x0 = cx - bw / 2;
    const top = y(0) - h;
    const path = `M${x0},${y(0)}V${top + r}Q${x0},${top} ${x0 + r},${top}H${x0 + bw - r}Q${x0 + bw},${top} ${x0 + bw},${top + r}V${y(0)}Z`;
    const g = svg("g", { class: "bar-g" });
    g.append(svg("rect", { x: cx - band / 2, y: P.t, width: band, height: H - P.t - P.b, fill: "transparent" }));
    g.append(svg("path", { d: path, class: limit && it.v > limit ? "bar is-over" : "bar" }));
    g.append(svg("text", { x: cx, y: H - 6, class: "tick", "text-anchor": "middle" }, document.createTextNode(it.label)));
    hover(g, it.tip ?? [format(it.v), it.label]);
    s.append(g);
  });
  return s;
}

// A tiny trend line (no axes) for a stat tile.
function sparkline(values, { w = 120, h = 32 } = {}) {
  if (!values || values.length < 2) return null;
  const max = Math.max(1, ...values);
  const x = (i) => (i / (values.length - 1)) * (w - 4) + 2;
  const y = (v) => h - 3 - (v / max) * (h - 6);
  const d = values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  return svg("svg", { viewBox: `0 0 ${w} ${h}`, class: "spark", "aria-hidden": "true" }, svg("path", { d, class: "line" }), svg("circle", { cx: x(values.length - 1), cy: y(values[values.length - 1]), r: 2.5, class: "dot" }));
}

// The runs of a job over the last days, one tick per run: ✓ fine, ✕ error, ‖ paused.
function runStrip(runs, { days = 7 } = {}) {
  const box = el("div", "strip-box");
  box.draw = () => {
    const w = Math.max(200, Math.round(box.clientWidth || 600));
    if (box.drawnAt === w) return;
    box.drawnAt = w;
    box.replaceChildren(drawStrip(runs, days, w));
  };
  return box;
}
function drawStrip(runs, days, W) {
  const H = 26;
  const end = Date.now();
  const start = end - days * 86400_000;
  const x = (iso) => ((Date.parse(iso) - start) / (end - start)) * W;
  const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "strip", role: "img", "aria-label": `ejecuciones de los últimos ${days} días` });
  for (let d = 1; d < days; d++) s.append(svg("line", { x1: (d / days) * W, x2: (d / days) * W, y1: 0, y2: H, class: "grid" }));
  for (const [tarea, inicio, ms, ok, neur] of runs) {
    if (Date.parse(inicio) < start) continue;
    const cls = tarea === "en pausa" ? "tick-pause" : ok === 0 ? "tick-err" : "tick-ok";
    const r = svg("rect", { x: x(inicio) - 1.5, y: ok === 0 ? 2 : 6, width: 3, height: ok === 0 ? H - 4 : H - 12, rx: 1.5, class: cls });
    hover(r, [`${ok === 0 ? "✕ error" : tarea === "en pausa" ? "‖ en pausa" : "✓ bien"} · ${tarea}`, when(inicio), `${dur(ms)}${neur ? ` · ${fmt(neur)} neuronas` : ""}`]);
    s.append(r);
  }
  return s;
}

// A horizontal meter: fill = value, optional marker (forecast) and tick (free allowance).
function meter(value, max, { marker = null, tick = null, high = 0.85 } = {}) {
  const f = Math.min(1, value / (max || 1));
  const box = el("div", f > high ? "a-meter is-high" : "a-meter");
  const fill = el("span", "a-meter-fill");
  fill.style.width = `${(f * 100).toFixed(1)}%`;
  box.append(fill);
  if (marker !== null) {
    const m = el("span", "a-meter-marker");
    m.style.left = `${(Math.min(1, marker / (max || 1)) * 100).toFixed(1)}%`;
    box.append(m);
  }
  if (tick !== null) {
    const t = el("span", "a-meter-tick");
    t.style.left = `${(Math.min(1, tick / (max || 1)) * 100).toFixed(1)}%`;
    box.append(t);
  }
  return box;
}

// --- Building blocks ----------------------------------------------------------------------
function stat(label, value, { note, spark, tone } = {}) {
  const d = el("div", `stat${tone ? ` is-${tone}` : ""}`);
  d.append(el("span", "stat-label", label), el("strong", "stat-value", value));
  if (spark) d.append(spark);
  if (note) d.append(el("small", "stat-note", note));
  return d;
}
function section(title, ...kids) {
  const s = el("section", "panel adm-panel");
  if (title) s.append(title instanceof Node ? title : el("h2", "adm-h2", title));
  s.append(...kids.filter(Boolean));
  return s;
}
function badge(text, tone) {
  return el("span", `badge${tone ? ` is-${tone}` : ""}`, text);
}
function button(label, onClick, { secondary = false, small = true, title, disabled = false, danger = false } = {}) {
  const b = el("button", `button${secondary ? " secondary" : ""}${small ? " small" : ""}${danger ? " is-danger" : ""}`, label);
  b.type = "button";
  b.disabled = disabled;
  if (title) b.title = title;
  b.addEventListener("click", onClick);
  return b;
}
function details(id, summary, ...kids) {
  const d = el("details", "adm-details");
  d.open = open.has(id);
  d.addEventListener("toggle", () => (d.open ? open.add(id) : open.delete(id)));
  d.append(el("summary", "", summary), ...kids);
  return d;
}
function kv(rows) {
  const dl = el("dl", "kv");
  for (const [k, v] of rows) {
    if (v === undefined) continue;
    const row = el("div");
    row.append(el("dt", "", k));
    const dd = el("dd");
    if (v instanceof Node) dd.append(v);
    else dd.textContent = v ?? "—";
    row.append(dd);
    dl.append(row);
  }
  return dl;
}
function chips(obj) {
  const box = el("div", "a-chips");
  for (const [k, v] of Object.entries(obj ?? {})) box.append(el("span", "", `${k} `, el("b", "", fmt(v))));
  return box.childElementCount ? box : "—";
}

// --- Jobs that can run now ----------------------------------------------------------------
// key → { label, req: [method, url], note }
const ACTIONS = {
  tablon: { label: "Revisar el tablón", req: ["POST", "/admin/run"], note: "Anuncios nuevos, resúmenes pendientes y copias; después, avisos." },
  bop: { label: "Revisar el BOP", req: ["POST", "/admin/bop"] },
  pleno: { label: "Buscar actas del Pleno", req: ["POST", "/admin/plenos"] },
  plenoFull: { label: "Listado completo", req: ["POST", "/admin/plenos?forzar"], note: "Lista toda la categoría aunque no haya cambiado el número de documentos." },
  plenoReleer: { label: "Releer actas", req: ["POST", "/admin/plenos/releer"], note: "Relee unas pocas actas con el lector nuevo." },
  anexos: { label: "Copiar anexos", req: ["POST", "/admin/anexos"] },
  junta: { label: "Buscar actas de la Junta", req: ["POST", "/admin/junta"] },
  juntaFull: { label: "Listado completo", req: ["POST", "/admin/junta?forzar"] },
  contratos: { label: "Revisar contratos", req: ["POST", "/admin/contratos"] },
  contratosFull: { label: "Listado completo", req: ["POST", "/admin/contratos?forzar"] },
  contratosCopias: { label: "Copiar contratos", req: ["POST", "/admin/contratos/copias"], note: "Copia los que faltan, incluidos los que fallaron." },
  contratosRevisar: { label: "Releer los que no tienen texto", req: ["POST", "/admin/contratos/revisar"], note: "Hasta 20, desde su copia; los escaneados usan OCR." },
  contratosCampos: { label: "Releer tramitación, plazo y órgano", loop: "/admin/contratos/campos/releer", note: "Todos los anuncios desde 2024, por tandas, sin IA." },
  mayores: { label: "Detectar contratos mayores", req: ["POST", "/admin/contratos-mayores"] },
  normativa: { label: "Avanzar normativa", req: ["POST", "/admin/normativa"] },
  normativaFull: { label: "Listado completo", req: ["POST", "/admin/normativa?listar"] },
  prensa: { label: "Copiar periódico", req: ["POST", "/admin/prensa"], note: "Hasta 3 números por pasada." },
  curiosidades: { label: "Avisar ahora", req: ["POST", "/admin/curiosidades/avisar"], note: "Manda al chat de Telegram las curiosidades nuevas por revisar." },
  dijeronLeer: { label: "Leer afirmaciones", req: ["POST", "/admin/dijeron/leer?llamadas=3"], note: "Tres bloques de páginas con IA; luego el cruce se hace en la pasada de la hora." },
  subvenciones: { label: "Consultar la BDNS", req: ["POST", "/admin/subvenciones"], note: "Tarda cerca de un minuto." },
  salud: { label: "Revisar salud y avisar", req: ["GET", "/admin/salud?enviar=1"], note: "Avisa solo si los problemas cambian." },
  tgEnviar: { label: "Enviar resumen ahora", req: ["POST", "/admin/telegram/enviar"] },
  tgProbar: { label: "Probar el bot", req: ["POST", "/admin/telegram/probar"] },
  tgConfigurar: { label: "Configurar presentación", req: ["POST", "/admin/telegram/configurar"] },
  correo: { label: "Correo de prueba", req: ["POST", "/admin/correo-prueba"] }
};
// The job that works each backlog down (keys from pendingWork in src/worker.ts).
const BACKLOG_ACTIONS = {
  "tablon-resumir": "tablon",
  "tablon-copiar": "tablon",
  "bop-copiar": "bop",
  "contratos-leer": "contratos",
  "contratos-copiar": "contratosCopias",
  "mayores-revisar": "mayores",
  "pleno-releer": "plenoReleer",
  "junta-copiar": "junta",
  "normativa-ocr": "normativa",
  "prensa-copiar": "prensa"
};
const OCR_FLOW = "https://github.com/Gines-City/TransparenciaCiudadana/actions/workflows/ocr-junta.yml";

const LABELS = {
  classified: "clasificados", dropped: "descartados", total: "total",
  listed: "en la sede", sessions: "sesiones", added: "nuevas", copies: "copias", reparsed: "releídas", porReleer: "por releer",
  newEntries: "nuevos", retried: "reintentados", redone: "rehechos", failures: "fallos", fromPdf: "del PDF", archived: "archivados",
  pendingRetries: "por reintentar", pendingRedo: "por rehacer", pending: "pendientes", scans: "escaneadas", withoutCopy: "sin copia",
  skipped: "omitido", count: "documentos", nuevos: "nuevos", pendientes: "pendientes",
  probed: "nombres probados", found: "encontrados", copied: "copiados", failed: "fallidos",
  convocatorias: "convocatorias", recibidas: "recibidas", nuevas: "nuevas", retiradas: "retiradas de la BDNS", hasta: "hasta"
};
function summary(data) {
  if (!data || typeof data !== "object") return String(data ?? "hecho");
  if (Array.isArray(data.problemas)) return data.problemas.length ? `${data.problemas.length} problema(s): ${data.problemas.map((p) => p.fuente).join(", ")}` : "Sin problemas";
  const parts = [];
  for (const [k, v] of Object.entries(data)) {
    if (k === "lastError" || k === "lastRun" || k === "generado") continue;
    if (typeof v === "number" || typeof v === "boolean") parts.push(`${LABELS[k] ?? k}: ${typeof v === "number" ? fmt(v) : v ? "sí" : "no"}`);
    else if (Array.isArray(v)) parts.push(`${LABELS[k] ?? k}: ${fmt(v.length)}`);
    else if (typeof v === "string" && v.length < 60 && !/^\d{4}-/.test(v)) parts.push(`${LABELS[k] ?? k}: ${v}`);
  }
  if (data.lastError) parts.push(`error: ${data.lastError}`);
  if (data.error) parts.push(`error: ${data.error}`);
  return parts.slice(0, 8).join(" · ") || "Hecho";
}

async function call(method, url, body) {
  const r = await fetch(url, { method, headers: { ...auth(), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined, cache: "no-store", redirect: "manual" });
  if (expired(r)) throw new Error("la sesión ha caducado");
  const data = await r.json().catch(() => null);
  if (r.status === 401) throw new Error("sin permiso");
  if (!r.ok) throw new Error(data?.error ?? `respuesta ${r.status}`);
  return data;
}

async function runAction(key, { reload = true } = {}) {
  const spec = ACTIONS[key];
  if (!spec || running.has(key)) return null;
  if (spec.loop) return runBatches(key);
  running.set(key, Date.now());
  results.delete(key);
  paint();
  let data = null;
  try {
    data = await call(...spec.req);
    results.set(key, { ok: !data?.lastError && !data?.error, text: summary(data), at: new Date().toISOString() });
    toast(`${spec.label}: ${summary(data)}`, !data?.lastError && !data?.error);
  } catch (error) {
    results.set(key, { ok: false, text: `No se pudo: ${error.message}`, at: new Date().toISOString() });
    toast(`${spec.label}: ${error.message}`, false);
  } finally {
    running.delete(key);
    if (reload) await load();
    else paint();
  }
  return data;
}

// A job done in batches: each answer says how far it got and where the next batch starts.
async function runBatches(key) {
  const spec = ACTIONS[key];
  running.set(key, Date.now());
  results.delete(key);
  paint();
  const totals = { leidos: 0, actualizados: 0, sinCopia: 0, sinLeer: 0 };
  let cursor = "";
  try {
    for (let batch = 0; batch < 500; batch += 1) {
      const data = await call("POST", `${spec.loop}?desde=${encodeURIComponent(cursor)}`);
      totals.leidos += data.leidos;
      totals.actualizados += data.actualizados;
      totals.sinCopia += data.sinCopia.length;
      totals.sinLeer += data.sinLeer.length;
      progress.set(key, `${fmt(data.hechos)} de ${fmt(data.total)} anuncios…`);
      paint();
      if (!data.siguiente) break;
      cursor = data.siguiente;
    }
    const problems = totals.sinCopia + totals.sinLeer;
    results.set(key, { ok: problems === 0, text: `releídos: ${fmt(totals.leidos)} · actualizados: ${fmt(totals.actualizados)}${totals.sinCopia ? ` · sin copia: ${fmt(totals.sinCopia)}` : ""}${totals.sinLeer ? ` · no se pudieron leer: ${fmt(totals.sinLeer)}` : ""}`, at: new Date().toISOString() });
  } catch (error) {
    results.set(key, { ok: false, text: `No se pudo (${progress.get(key) ?? "al empezar"}): ${error.message}. Puede volver a pulsarse: lo ya guardado no cambia.`, at: new Date().toISOString() });
  } finally {
    running.delete(key);
    progress.delete(key);
    await load();
  }
}

// Speed up a backlog: run its job, read the state again, and repeat while it keeps shrinking.
// Stops when it is empty, after two passes without progress, after `max` passes, or on "Parar".
async function drain(clave, max = 30) {
  const key = BACKLOG_ACTIONS[clave];
  if (!key || loops.has(clave)) return;
  const ctl = { stop: false, pass: 0, start: count(clave), now: count(clave) };
  loops.set(clave, ctl);
  let stalled = 0;
  paint();
  try {
    while (!ctl.stop && ctl.pass < max) {
      ctl.pass += 1;
      paint();
      // Two backlogs can share a job (the board's summaries and copies): wait for the other.
      while (running.has(key) && !ctl.stop) await new Promise((r) => setTimeout(r, 1000));
      if (ctl.stop) break;
      const before = count(clave);
      await runAction(key);
      ctl.now = count(clave);
      if (ctl.now === 0) break;
      stalled = ctl.now >= before ? stalled + 1 : 0;
      if (stalled >= 2) {
        toast(`${ACTIONS[key].label}: la cola no baja en dos pasadas; me detengo (¿límite de IA o la sede no responde?).`, false);
        break;
      }
    }
  } finally {
    loops.delete(clave);
    const done = ctl.start - count(clave);
    toast(`${ctl.pass} ${ctl.pass === 1 ? "pasada" : "pasadas"} · ${done > 0 ? `${fmt(done)} menos en la cola` : "sin cambios en la cola"}`, done > 0);
    paint();
  }
}
const count = (clave) => (S?.pendiente?.items ?? []).filter((i) => i.clave === clave && i.estado === "pendiente").reduce((n, i) => n + i.n, 0);

async function pause(cron, horas) {
  try {
    await call("POST", "/admin/pausar", { cron, horas });
    toast(horas === 0 ? "Reanudada." : horas === null ? "En pausa hasta que la reanudes." : `En pausa ${horas} h.`, true);
  } catch (error) {
    toast(`No se pudo: ${error.message}`, false);
  }
  await load();
}

// The buttons of an action and its last result.
function actionRow(keys, { primary = 0 } = {}) {
  const box = el("div", "a-actions");
  const notes = el("div", "action-notes");
  keys.forEach((key, i) => {
    const spec = ACTIONS[key];
    if (!spec) return;
    const busy = running.has(key);
    const b = button(busy ? "En marcha…" : spec.label, () => runAction(key), { secondary: i !== primary, disabled: busy, title: spec.note });
    if (busy) b.classList.add("is-busy");
    box.append(b);
    const res = results.get(key);
    if (busy) notes.append(el("p", "action-note is-running", progress.get(key) ?? `${spec.label}: en marcha desde las ${time(new Date(running.get(key)).toISOString())}…`));
    else if (res) notes.append(el("p", `action-note ${res.ok ? "is-ok" : "is-error"}`, `${res.ok ? "✓" : "✕"} ${spec.label} · ${time(res.at)} · ${res.text}`));
  });
  const wrap = el("div", "action-wrap");
  wrap.append(box);
  if (notes.childElementCount) wrap.append(notes);
  return wrap;
}

// --- Toasts -------------------------------------------------------------------------------
function toast(text, ok) {
  let host = document.querySelector(".toasts");
  if (!host) {
    host = el("div", "toasts");
    host.setAttribute("aria-live", "polite");
    document.body.append(host);
  }
  const t = el("div", `toast ${ok ? "is-ok" : "is-error"}`, el("span", "toast-icon", ok ? "✓" : "✕"), el("span", "", text));
  host.append(t);
  setTimeout(() => t.classList.add("is-out"), 6000);
  setTimeout(() => t.remove(), 6500);
}

// --- Tabs ---------------------------------------------------------------------------------
const TABS = [
  ["resumen", "Resumen"],
  ["revisar", "Revisar"],
  ["cola", "Cola de trabajo"],
  ["tareas", "Tareas"],
  ["fuentes", "Fuentes"],
  ["ia", "IA y coste"],
  ["avisos", "Avisos"],
  ["datos", "Datos"]
];
const currentTab = () => {
  const h = location.hash.slice(1);
  return TABS.some(([k]) => k === h) ? h : "resumen";
};
function renderTabs() {
  const s = S;
  const problems = (s.salud?.problemas ?? []).length;
  const badges = {
    cola: s.pendiente?.pendiente ? compact(s.pendiente.pendiente) : null,
    revisar: reviewPending(s) ? compact(reviewPending(s)) : null,
    tareas: s.tareas?.enCurso?.length ? "●" : null,
    avisos: problems ? String(problems) : null
  };
  const tab = currentTab();
  tabsEl.replaceChildren(
    ...TABS.map(([k, label]) => {
      const a = el("a", `adm-tab${k === tab ? " is-active" : ""}`, label);
      a.href = `#${k}`;
      a.setAttribute("role", "tab");
      a.setAttribute("aria-selected", String(k === tab));
      if (badges[k]) a.append(badge(badges[k], k === "avisos" ? "danger" : k === "tareas" ? "live" : null));
      return a;
    })
  );
  tabsEl.hidden = false;
}
addEventListener("hashchange", () => {
  if (S) paint();
  scrollTo({ top: 0 });
});

// --- Tab: Resumen -------------------------------------------------------------------------
function healthState(s) {
  const problems = s.salud?.problemas ?? [];
  const errors = (s.tareas?.programa ?? []).flatMap((j) => j.trabajos).filter((w) => w.ultima?.ok === false);
  if (problems.length) return { tone: "danger", icon: "✕", text: plural(problems.length, "problema detectado", "problemas detectados"), detail: problems.map((p) => `${p.fuente}: ${p.detalle}`) };
  if (errors.length) return { tone: "warn", icon: "!", text: `${plural(errors.length, "tarea", "tareas")} con error en su última ejecución`, detail: errors.map((w) => `${w.tarea}: ${w.ultima.error ?? "error"}`) };
  return { tone: "ok", icon: "✓", text: "Todo funciona", detail: [] };
}

function tabResumen(s) {
  const t = s.tareas;
  const p = s.pendiente ?? { items: [], historial: [] };
  const h = healthState(s);
  const hero = el("section", `hero is-${h.tone}`);
  const head = el("div", "hero-head", el("span", "hero-icon", h.icon), el("div", "", el("strong", "hero-title", h.text), el("span", "hero-sub", t.enCurso.length ? `En marcha: ${t.enCurso.map((e) => e.tarea).join(", ")}` : `Nada en marcha · revisado ${rel(s.salud?.revisado)}`)));
  hero.append(head);
  if (h.detail.length) hero.append(el("ul", "hero-list", ...h.detail.slice(0, 5).map((d) => el("li", "", d))));
  const next = [...t.programa].filter((j) => j.proxima && !j.pausa).sort((a, b) => a.proxima.localeCompare(b.proxima))[0];
  if (next) hero.append(el("p", "hero-next", `Próxima: ${CRON_LABEL(next)} ${rel(next.proxima)} (${time(next.proxima)})`));

  // Headline numbers.
  const week = (t.historial ?? []).filter((r) => r[0] !== "en pausa");
  const day = week.filter((r) => Date.parse(r[1]) > Date.now() - 86400_000);
  const ok24 = day.filter((r) => r[3] !== 0).length;
  const paused = t.programa.filter((j) => j.pausa).length;
  const stats = el(
    "div",
    "stats",
    stat("Pendiente", compact(p.pendiente ?? 0), { note: etaText(p.eta) ?? (p.historial?.length > 1 ? "no baja aún" : "midiendo ritmo…"), spark: sparkline((p.historial ?? []).slice(-72).map((x) => x.pendiente)), tone: p.pendiente ? null : "ok" }),
    stat("Fallido", compact(p.fallido ?? 0), { note: "se dejó de intentar o no se puede leer" }),
    stat("Ejecuciones 24 h", day.length ? `${Math.round((ok24 / day.length) * 100)} %` : "—", { note: `${fmt(ok24)} bien de ${fmt(day.length)}${paused ? ` · ${paused} en pausa` : ""}`, tone: day.length && ok24 < day.length ? "warn" : null }),
    stat("IA hoy", `${Math.round((t.ia.hoy / (t.ia.limite || 1)) * 100)} %`, { note: `${compact(t.ia.hoy)} de ${compact(t.ia.limite)} neuronas · ${usd(t.ia.costeHoyUsd)}`, tone: t.ia.hoy / (t.ia.limite || 1) > 0.85 ? "warn" : null })
  );

  const trend = section(
    el("div", "adm-h2row", el("h2", "adm-h2", "Trabajo pendiente"), el("a", "adm-more", "Ver la cola →")),
    lineChart((p.historial ?? []).map((x) => ({ t: x.t, v: x.pendiente })), { label: "Documentos por leer o copiar, últimos 14 días", format: (v) => plural(v, "documento", "documentos") })
  );
  trend.querySelector(".adm-more").href = "#cola";

  // The busiest backlogs, with a quick "Acelerar".
  const top = (p.items ?? []).filter((i) => i.estado === "pendiente").sort((a, b) => b.n - a.n).slice(0, 4);
  const queue = section(el("div", "adm-h2row", el("h2", "adm-h2", "Mayores colas")), top.length ? el("div", "queue", ...top.map((i) => queueRow(i, { compact: true }))) : el("p", "muted", "Sin colas: todo al día. ✓"));

  // Coming up next.
  const upcoming = section("Próximas ejecuciones", upcomingList(t, 5));
  const recent = section("Últimas ejecuciones", runList(t.recientes.slice(0, 6)));

  const review = reviewPending(s);
  const reviewNote = review ? el("p", "adm-msg", el("a", "", `${plural(review, "cosa espera", "cosas esperan")} revisión →`)) : null;
  if (reviewNote) reviewNote.querySelector("a").href = "#revisar";
  return [hero, reviewNote, stats, el("div", "grid2", trend, queue), el("div", "grid2", upcoming, recent)];
}
const CRON_LABEL = (j) => (j.trabajos[0]?.tarea ? j.trabajos.map((w) => w.tarea).filter((x) => x !== "avisos" && x !== "en pausa").slice(0, 2).join(" + ") : j.tareas.split(/[:(,]/)[0]);

function upcomingList(t, n) {
  const ul = el("ul", "upcoming");
  const list = [...t.programa].filter((j) => j.proxima).sort((a, b) => a.proxima.localeCompare(b.proxima)).slice(0, n);
  for (const j of list) {
    const li = el("li", j.pausa ? "is-paused" : "");
    li.append(el("span", "up-time", time(j.proxima)), el("span", "up-what", el("strong", "", CRON_LABEL(j)), el("small", "muted", j.pausa ? `‖ en pausa${j.pausa.hasta ? ` hasta ${when(j.pausa.hasta)}` : ""}` : rel(j.proxima))));
    const acts = cronActions(j);
    if (acts.length) {
      const busy = acts.some((k) => running.has(k));
      li.append(button(busy ? "…" : "Ahora", () => runCron(j.cron), { secondary: true, disabled: busy, title: "Ejecutar ahora sin esperar" }));
    }
    ul.append(li);
  }
  return ul;
}
// The buttons that do a cron's work now, as the server lists them (SCHEDULE in src/worker.ts).
const cronActions = (j) => (j.acciones ?? []).filter((k) => ACTIONS[k]);
async function runCron(cron) {
  const j = S.tareas.programa.find((x) => x.cron === cron);
  for (const key of j ? cronActions(j) : []) await runAction(key, { reload: false });
  await load();
}

function runLine(e) {
  const state = e.tarea === "en pausa" ? ["‖", "pause", "en pausa"] : e.ms === null ? ["●", "live", "en marcha"] : e.ok === false ? ["✕", "err", "error"] : ["✓", "ok", "bien"];
  const li = el("li", `run is-${state[1]}`);
  li.append(el("span", "run-icon", state[0]), el("div", "run-body", el("div", "", el("strong", "", e.tarea), el("span", "muted", ` · ${rel(e.inicio)} · ${e.ms === null ? `desde las ${time(e.inicio)}` : dur(e.ms)}${e.neuronas ? ` · ${fmt(e.neuronas)} neuronas` : ""}`))));
  const detail = e.error ? `Error: ${e.error}` : e.resultado ? summary(e.resultado) : "";
  if (detail) li.lastChild.append(el("div", "run-detail", detail));
  return li;
}
function runList(list) {
  return list.length ? el("ul", "runs", ...list.map(runLine)) : el("p", "muted", "Sin registro aún.");
}

// --- Tab: Cola de trabajo -------------------------------------------------------------------
function queueRow(i, { compact: small = false } = {}) {
  const row = el("div", `q-row${i.estado === "fallido" ? " is-failed" : ""}`);
  const key = i.clave ? BACKLOG_ACTIONS[i.clave] : null;
  const loop = i.clave ? loops.get(i.clave) : null;
  const peak = Math.max(i.n, ...(i.historial ?? []));
  const left = el("div", "q-main", el("div", "q-title", el("span", "q-source", i.fuente), el("strong", "", i.texto)));
  if (i.estado === "pendiente") {
    if (peak > i.n) left.append(meter(peak - i.n, peak, { high: 2 }), el("small", "muted", `${fmt(peak - i.n)} hechos de ${fmt(peak)} en 14 días · ${etaText(i.eta) ?? "aún no baja"}`));
    else left.append(el("small", "muted", etaText(i.eta) ?? (i.historial?.length ? "no ha bajado en estos días" : "midiendo ritmo…")));
  } else left.append(el("small", "muted", "Se dejó de intentar, o no tiene texto legible."));
  row.append(left);
  const sp = !small && sparkline(i.historial?.length ? [...i.historial, i.n] : null, { w: 110, h: 30 });
  if (sp) row.append(sp);
  const acts = el("div", "q-actions");
  if (i.estado === "pendiente" && key) {
    if (loop) {
      acts.append(el("span", "q-live", `Pasada ${loop.pass} · quedan ${fmt(count(i.clave))}`), button("Parar", () => ((loop.stop = true), paint()), { secondary: true, danger: true }));
    } else {
      const busy = running.has(key);
      acts.append(
        button(busy ? "En marcha…" : "Una pasada", () => runAction(key), { secondary: true, disabled: busy, title: ACTIONS[key].label }),
        button("Hasta vaciar", () => drain(i.clave), { disabled: busy, title: "Repite la tarea mientras la cola baje (hasta 30 pasadas). Usa IA si la tarea la usa: el límite diario sigue mandando." })
      );
    }
  } else if (i.clave === "junta-ocr") {
    const a = el("a", "button small secondary", "Lanzar OCR en GitHub");
    a.href = OCR_FLOW;
    a.target = "_blank";
    a.rel = "noopener";
    acts.append(a);
  }
  if (acts.childElementCount) row.append(acts);
  if (!small && i.docs?.length) {
    const ul = el("ul", "doclist", ...i.docs.map((d) => {
      const a = el("a", "", d.titulo);
      a.href = d.enlace;
      a.target = "_blank";
      a.rel = "noopener";
      return el("li", "", a);
    }));
    row.append(details(`docs:${i.fuente}:${i.texto}`, `Ver ${plural(i.docs.length, "documento", "documentos")}`, ul));
  }
  return row;
}

function tabCola(s) {
  const p = s.pendiente ?? { items: [], historial: [] };
  const pend = p.items.filter((i) => i.estado === "pendiente").sort((a, b) => b.n - a.n);
  const failed = p.items.filter((i) => i.estado === "fallido").sort((a, b) => b.n - a.n);
  const done = Math.max(0, (p.total ?? 0) - (p.pendiente ?? 0) - (p.fallido ?? 0));
  const overall = section(
    "Progreso general",
    el("div", "stats", stat("Hecho", compact(done), { note: `de ${compact(p.total)} documentos`, tone: "ok" }), stat("Pendiente", compact(p.pendiente), { note: etaText(p.eta) ?? "midiendo ritmo…" }), stat("Fallido", compact(p.fallido))),
    meter(done, p.total || 1, { high: 2 }),
    lineChart((p.historial ?? []).map((x) => ({ t: x.t, v: x.pendiente })), { label: "Pendiente, últimos 14 días", format: (v) => plural(v, "documento", "documentos") })
  );
  const draining = [...loops.keys()];
  const bulk = draining.length
    ? button(`Parar todo (${draining.length})`, () => {
        for (const l of loops.values()) l.stop = true;
        paint();
      }, { secondary: true, danger: true })
    : null;
  return [
    overall,
    section(el("div", "adm-h2row", el("h2", "adm-h2", `Pendiente (${pend.length})`), bulk), el("p", "muted adm-help", "Cada cola baja sola con su tarea programada. «Una pasada» la ejecuta ahora; «Hasta vaciar» la repite mientras la cola baje."), pend.length ? el("div", "queue", ...pend.map((i) => queueRow(i))) : el("p", "muted", "Nada pendiente. ✓")),
    failed.length ? section(`Fallido (${failed.length})`, el("div", "queue", ...failed.map((i) => queueRow(i)))) : null
  ];
}

// --- Tab: Tareas ----------------------------------------------------------------------------
function tabTareas(s) {
  const t = s.tareas;
  const filter = sessionStorage.getItem("adm-runs-filter") ?? "todas";
  const hist = t.historial ?? [];
  const cards = [...t.programa]
    .sort((a, b) => (a.proxima ?? "").localeCompare(b.proxima ?? ""))
    .map((j) => {
      const own = hist.filter((r) => r[5] === j.cron);
      const fails = j.trabajos.reduce((n, w) => n + w.fallos7d, 0);
      const runsN = j.trabajos.reduce((n, w) => n + w.ejecuciones7d, 0);
      const c = el("section", `panel job${j.pausa ? " is-paused" : ""}`);
      const status = j.pausa ? badge(`‖ en pausa${j.pausa.hasta ? ` · ${rel(j.pausa.hasta).replace("en ", "")} más` : ""}`, "pause") : j.trabajos.some((w) => w.ultima?.ms === null) ? badge("● en marcha", "live") : j.trabajos.some((w) => w.ultima?.ok === false) ? badge("✕ último con error", "danger") : j.trabajos.length ? badge("✓ bien", "ok") : badge("sin registro");
      c.append(el("div", "job-head", el("div", "", el("h3", "", cronText(j.cron)), el("p", "muted job-what", j.tareas)), status));
      c.append(el("div", "job-meta", el("span", "", el("small", "muted", "Próxima "), el("b", "", j.pausa ? "—" : `${time(j.proxima)} (${rel(j.proxima)})`)), el("span", "", el("small", "muted", "7 días "), el("b", "", `${plural(runsN, "ejecución", "ejecuciones")}${fails ? ` · ${fails} con error` : ""}`)), el("span", "", el("small", "muted", "IA "), el("b", "", `${fmt(j.trabajos.reduce((n, w) => n + w.neuronasPorEjecucion, 0))} por ejecución`))));
      c.append(el("div", "strip-wrap", runStrip(own), el("div", "strip-axis muted", el("span", "", "hace 7 días"), el("span", "", "ahora"))));
      // Each job of this cron.
      if (j.trabajos.length)
        c.append(
          el(
            "ul",
            "job-list",
            ...j.trabajos.map((w) => {
              const u = w.ultima;
              const icon = u.ms === null ? "●" : u.ok === false ? "✕" : "✓";
              return el("li", u.ok === false ? "is-err" : "", el("span", "run-icon", icon), el("span", "", el("strong", "", w.tarea), el("small", "muted", ` · ${rel(u.inicio)} · ${dur(w.msMedio)} de media${w.neuronasHoy ? ` · hoy ${fmt(w.neuronasHoy)} neuronas` : ""}`), u.error ? el("div", "run-detail", u.error) : null));
            })
          )
        );
      // Control.
      const ctl = el("div", "job-ctl");
      const acts = cronActions(j);
      if (acts.length) {
        const busy = acts.some((k) => running.has(k));
        ctl.append(button(busy ? "En marcha…" : "Ejecutar ahora", () => runCron(j.cron), { disabled: busy, title: acts.map((k) => ACTIONS[k].label).join(" + ") }));
      }
      if (j.pausa) ctl.append(button("Reanudar", () => pause(j.cron, 0), { secondary: true }));
      else {
        const sel = el("select", "adm-select");
        sel.setAttribute("aria-label", "Pausar");
        for (const [v, l] of [["", "Pausar…"], ["1", "1 hora"], ["6", "6 horas"], ["24", "24 horas"], ["168", "una semana"], ["null", "hasta reanudarla"]]) {
          const o = el("option", "", l);
          o.value = v;
          sel.append(o);
        }
        sel.addEventListener("change", () => {
          if (!sel.value) return;
          const horas = sel.value === "null" ? null : Number(sel.value);
          if (confirm(`¿Pausar «${cronText(j.cron)}» ${horas === null ? "hasta reanudarla" : `${horas} h`}? Mientras tanto no se ejecuta (los anuncios retirados de la sede en ese tiempo pueden quedarse sin copia).`)) pause(j.cron, horas);
          else sel.value = "";
        });
        ctl.append(sel);
      }
      c.append(ctl);
      return c;
    });

  // The log, with a filter.
  const seg = el("div", "seg");
  for (const [k, l] of [["todas", "Todas"], ["errores", "Con error"], ["ia", "Con IA"]]) {
    const b = button(l, () => {
      sessionStorage.setItem("adm-runs-filter", k);
      paint();
    }, { secondary: k !== filter });
    seg.append(b);
  }
  const list = t.recientes.filter((e) => (filter === "errores" ? e.ok === false : filter === "ia" ? e.neuronas > 0 : true));
  return [
    section(el("div", "adm-h2row", el("h2", "adm-h2", "Ahora")), t.enCurso.length ? runList(t.enCurso) : el("p", "muted", "Nada en marcha."), upcomingList(t, 8)),
    el("div", "jobs", ...cards),
    section(el("div", "adm-h2row", el("h2", "adm-h2", "Registro"), seg), runList(list))
  ];
}

// --- Tab: Fuentes ---------------------------------------------------------------------------
function sourceCard(title, { last, error, stats: st = [], rows = [], actions = [], extra = [] }) {
  const tone = error ? "danger" : "ok";
  const c = el("section", "panel src");
  c.append(el("div", "src-head", el("h3", "", title), last !== undefined ? badge(last ? `${error ? "✕" : "✓"} ${rel(last)}` : "sin revisar", last ? tone : null) : null));
  if (st.length) c.append(el("div", "stats small", ...st));
  if (rows.length) c.append(kv(rows));
  c.append(...extra.filter(Boolean));
  if (error) c.append(el("p", "src-error", `Último error: ${error}`));
  if (actions.length) c.append(actionRow(actions));
  return c;
}

function tabFuentes(s) {
  const cards = [];
  const t = s.tablon ?? {};
  cards.push(sourceCard("Tablón de anuncios", { last: t.lastRun, error: t.lastError, stats: [stat("Nuevos (última)", fmt(t.newEntries)), stat("Por reintentar", fmt(t.pendingRetries)), stat("Por rehacer", fmt(t.pendingRedo))], actions: ["tablon"] }));
  const b = s.bop ?? {};
  const back = b.haciaAtras;
  cards.push(sourceCard("BOP", {
    last: b.lastRun,
    error: b.lastError,
    stats: [stat("Anuncios", fmt(b.anuncios)), stat("Por copiar", fmt(b.pending))],
    extra: [back ? el("div", "progress", el("div", "progress-head", el("span", "", "Archivo hacia atrás"), el("b", "", `${Math.round(back.progreso * 100)} %`)), meter(back.progreso, 1, { high: 2 }), el("small", "muted", `leído hasta ${back.leidoHasta ?? "—"} · objetivo ${back.objetivo}`)) : null, details("bop-cat", "Por categoría", chips(b.porCategoria))],
    actions: ["bop"]
  }));
  const p = s.pleno ?? {};
  cards.push(sourceCard("Pleno", { last: p.lastRun, error: p.lastError, stats: [stat("Sesiones", fmt(p.sessions)), stat("Nuevas", fmt(p.added)), stat("Por releer", fmt(p.porReleer ?? 0), { note: p.porReleer ? "3 cada hora" : null })], actions: ["pleno", "plenoReleer", "plenoFull", "anexos"] }));
  const j = s.junta ?? {};
  if (s.junta) cards.push(sourceCard("Junta de Gobierno", { last: j.lastRun, error: j.lastError, stats: [stat("Sesiones", fmt(j.sessions)), stat("Escaneadas sin leer", fmt(j.scans)), stat("Sin copia", fmt(j.withoutCopy))], actions: ["junta", "juntaFull"] }));
  const k = s.contratos ?? {};
  const copied = k.enLista && k.copiasPendientes !== null ? k.enLista - k.copiasPendientes : null;
  cards.push(sourceCard("Contratos menores", {
    last: k.lastRun,
    error: k.lastError,
    stats: [stat("En la lista", fmt(k.enLista)), stat("Sin leer", fmt(k.sinLeer)), stat("Sin tramitación", fmt(k.sinCampos))],
    extra: [copied !== null ? el("div", "progress", el("div", "progress-head", el("span", "", "Copias"), el("b", "", `${fmt(copied)} de ${fmt(k.enLista)}`)), meter(copied, k.enLista, { high: 2 }), el("small", "muted", `${fmt(k.copiasPendientes)} por copiar · ${fmt(k.copiasFallidas)} fallidas · última tanda ${rel(k.ultimasCopias)}`)) : null],
    actions: ["contratos", "contratosCopias", "contratosRevisar", "contratosCampos", "contratosFull"]
  }));
  const m = s.contratosMayoresNuevos;
  if (m) cards.push(sourceCard("Contratos mayores nuevos", { last: m.revisado, stats: [stat("Por revisar", fmt((m.pendientes ?? []).length))], actions: ["mayores"] }));
  const n = s.normativa ?? {};
  cards.push(sourceCard("Normativa", {
    last: n.lastRun,
    error: n.lastError,
    stats: [stat("Normas", fmt(n.normas), { note: `${fmt(n.articulos)} artículos` }), stat("Páginas OCR", fmt(n.paginasOcrPendientes), { note: "por leer" }), stat("Descartados", fmt(n.descartados))],
    extra: [
      ...(n.ocrPendiente ?? []).slice(0, 4).map((o) => el("div", "progress", el("div", "progress-head", el("span", "", o.titulo), el("b", "", `${o.leidas}/${o.total}`)), meter(o.leidas, o.total, { high: 2 }))),
      details("norm-tipo", "Por tipo", chips(n.porTipo))
    ],
    actions: ["normativa", "normativaFull"]
  }));
  const pr = s.prensa;
  if (pr) cards.push(sourceCard("Periódico municipal", {
    last: pr.ultimaEjecucion,
    error: pr.lastError,
    stats: [
      stat("Números", fmt(pr.publicaciones), { note: `${fmt(pr.noEnlazadas)} no enlazados` }),
      stat("Por copiar", fmt(pr.porCopiar)),
      ...(pr.afirmaciones ? [stat("Afirmaciones", fmt(pr.afirmaciones.afirmaciones), { note: `${fmt(pr.afirmaciones.leidas)} números leídos · ${fmt(pr.afirmaciones.publicadas)} publicadas` }), stat("Por revisar", fmt(pr.afirmaciones.sinRevisar), { tone: pr.afirmaciones.sinRevisar ? "warn" : null })] : []),
      ...(pr.cambiadas ? [stat("Cambiados", fmt(pr.cambiadas), { note: "después de copiarse" })] : [])
    ],
    extra: [el("div", "progress", el("div", "progress-head", el("span", "", "Copias"), el("b", "", `${fmt(pr.copiadas)} de ${fmt(pr.publicaciones)}`)), meter(pr.copiadas, pr.publicaciones || 1, { high: 2 })), pr.fallidas.length ? details("prensa-f", `No se pudieron copiar (${pr.fallidas.length})`, el("ul", "doclist", ...pr.fallidas.map((f) => el("li", "", f)))) : null],
    actions: ["prensa", "dijeronLeer"]
  }));
  if (pr?.afirmaciones) {
    const link = el("a", "", "Revisar lo que dijeron →");
    link.href = "/admin/dijeron";
    cards.at(-1)?.append(el("p", "", link));
  }
  const cu = s.curiosidades;
  if (cu) {
    cards.push(sourceCard("Curiosidades", {
      last: cu.ultimoAviso,
      stats: [stat("Publicadas", fmt(cu.publicadas)), stat("Descartadas", fmt(cu.descartadas)), stat("Avisadas", fmt(cu.avisadas), { note: "por Telegram" })],
      actions: ["curiosidades"]
    }));
    const link = el("a", "", "Revisar curiosidades →");
    link.href = "/admin/curiosidades";
    cards.at(-1)?.append(el("p", "", link));
  }
  const sv = s.subvenciones;
  if (sv) cards.push(sourceCard("Subvenciones (BDNS)", { last: sv.actualizado, error: sv.lastError, stats: [stat("Recibidas", fmt(sv.recibidas), { note: `${fmt(sv.importeRecibido)} €` }), stat("Convocatorias", fmt(sv.convocatorias), { note: `${fmt(sv.conConcesiones)} con concesiones` }), stat("Retiradas de la BDNS", fmt(sv.retiradasDeLaBdns))], actions: ["subvenciones"] }));
  const hc = s.hacienda;
  if (hc) {
    const flow = el("a", "button small secondary", "Ver o lanzar en GitHub");
    flow.href = hc.flujo;
    flow.target = "_blank";
    flow.rel = "noopener";
    cards.push(sourceCard("Deuda, pagos, cuentas y sociedades", {
      stats: [stat("Deuda viva", hc.deuda ? `${compact(hc.deuda.euros)} €` : "—", { note: hc.deuda ? `final de ${hc.deuda.año}` : null }), stat("Periodo de pago", hc.ultimoTrimestre ? `${fmt(hc.ultimoTrimestre.dias)} días` : "—", { note: hc.ultimoTrimestre?.trimestre }), stat("Sin comunicar", fmt(hc.sinComunicar), { note: "trimestres" })],
      rows: [["Datos del", hc.generado ? new Date(hc.generado).toLocaleDateString("es-ES") : "—"], ["Cuentas anuales", hc.cuentas ? `última rendida ${hc.cuentas.ultimaRendida ?? "—"} · sin rendir: ${hc.cuentas.noRendidas.join(", ") || "ninguna"}` : "—"], ...(hc.sociedades ?? []).map((so) => [so.nombre, `última con cifras ${so.ultimaRendida ?? "ninguna"} · ${so.sinRendir} de ${so.años} sin rendir`])],
      extra: [el("div", "a-actions", flow)]
    }));
  }
  return [el("div", "srcs", ...cards)];
}

// --- Tab: IA y coste ------------------------------------------------------------------------
function tabIa(s) {
  const ia = s.tareas.ia;
  const reset = new Date(new Date().setUTCHours(24, 0, 0, 0)).toISOString();
  const today = section(
    "Hoy",
    el("div", "stats", stat("Usadas", compact(ia.hoy), { note: `${Math.round((ia.hoy / (ia.limite || 1)) * 100)} % del límite` }), stat("Previsión al cerrar", compact(ia.previsionHoy), { note: "media de la semana × ejecuciones que quedan" }), stat("Coste hoy", usd(ia.costeHoyUsd), { note: `previsto ${usd(ia.costePrevistoHoyUsd)}` }), stat("Fuera de tareas", compact(ia.fueraDeTareasHoy), { note: "botones de este panel" })),
    meter(ia.hoy, ia.limite, { marker: ia.previsionHoy, tick: ia.gratis }),
    el("div", "a-legend muted", el("span", "lg lg-fill", "usadas"), el("span", "lg lg-marker", "previsión"), el("span", "lg lg-tick", `gratis (${compact(ia.gratis)})`), el("span", "", `se reinicia ${rel(reset)}`))
  );
  const days = [...ia.porDia].sort((a, b) => a.dia.localeCompare(b.dia)).slice(-7);
  const chart = section("Últimos 7 días", barChart(days.map((d) => ({ label: new Date(`${d.dia}T12:00:00Z`).toLocaleDateString("es-ES", { weekday: "short", day: "numeric" }), v: d.neuronas, tip: [`${fmt(d.neuronas)} neuronas`, d.dia, d.costeUsd ? usd(d.costeUsd) : "dentro de lo gratis"] })), { label: "Neuronas registradas por día", limit: ia.limite }));
  // Per job: share of the week.
  // The same job can run from two crons (the board, hourly and daily): one row per job.
  const merged = new Map();
  for (const w of s.tareas.programa.flatMap((j) => j.trabajos)) {
    const m = merged.get(w.tarea) ?? { tarea: w.tarea, neuronas7d: 0, ejecuciones7d: 0, neuronasHoy: 0 };
    m.neuronas7d += w.neuronas7d;
    m.ejecuciones7d += w.ejecuciones7d;
    m.neuronasHoy += w.neuronasHoy;
    merged.set(w.tarea, m);
  }
  const jobs = [...merged.values()].filter((w) => w.neuronas7d > 0).map((w) => ({ ...w, neuronasPorEjecucion: Math.round(w.neuronas7d / Math.max(1, w.ejecuciones7d)) })).sort((a, b) => b.neuronas7d - a.neuronas7d);
  const max = Math.max(1, ...jobs.map((w) => w.neuronas7d));
  const table = el("table", "adm-table");
  table.append(el("thead", "", el("tr", "", el("th", "", "Tarea"), el("th", "num", "7 días"), el("th", "", ""), el("th", "num", "Por ejecución"), el("th", "num", "Hoy"))));
  const tb = el("tbody");
  for (const w of jobs) {
    const barCell = el("td", "bar-cell");
    const bar = el("span", "inline-bar");
    bar.style.width = `${((w.neuronas7d / max) * 100).toFixed(1)}%`;
    barCell.append(bar);
    tb.append(el("tr", "", el("td", "", w.tarea), el("td", "num", fmt(w.neuronas7d)), barCell, el("td", "num", fmt(w.neuronasPorEjecucion)), el("td", "num", fmt(w.neuronasHoy))));
  }
  table.append(tb);
  return [today, chart, section("Por tarea", jobs.length ? el("div", "table-scroll", table) : el("p", "muted", "Ninguna tarea ha usado IA esta semana."), el("p", "muted adm-help", `${ia.usdPorMil.toLocaleString("es-ES")} $ por 1.000 neuronas pasadas las ${fmt(ia.gratis)} gratis de cada día.`))];
}

// --- Tab: Avisos ----------------------------------------------------------------------------
function tabAvisos(s) {
  const h = s.salud ?? {};
  const link = button(h.alertasTelegram ? "Vincular otro chat" : "Recibir alertas en Telegram", async () => {
    try {
      const d = await call("POST", "/admin/telegram/vincular");
      if (d.enlace) window.open(d.enlace, "_blank", "noopener");
    } catch (error) {
      toast(`No se pudo generar el enlace: ${error.message}`, false);
    }
  }, { secondary: true });
  const problems = h.problemas ?? [];
  const health = section(
    el("div", "adm-h2row", el("h2", "adm-h2", "Salud"), badge(problems.length ? `✕ ${problems.length}` : "✓ bien", problems.length ? "danger" : "ok")),
    problems.length ? el("ul", "problems", ...problems.map((p) => el("li", "", el("strong", "", p.fuente), ` ${p.detalle}`))) : el("p", "muted", "Ningún problema en la última revisión."),
    kv([["Última revisión", `${when(h.revisado)} (${rel(h.revisado)})`], ["Último aviso", when(h.enviado)], ["Alertas", `${h.alertasTelegram ? "Telegram ✓" : "Telegram ✕"} · ${h.alertasEmail ? `correo ✓ (${h.correoVia === "resend" ? "Resend" : "Cloudflare Email Routing"})` : "correo ✕"}`]]),
    el("div", "a-actions", link),
    actionRow(["salud", "correo"])
  );
  const tg = s.telegram;
  const telegram = tg
    ? section("Telegram", el("div", "stats small", stat("En cola", fmt(tg.enCola)), stat("Último resumen", tg.ultimoResumen ?? "—")), kv([["Canal", tg.canal], ["Presentación", tg.presentacion ? `versión ${tg.presentacion.version ?? "—"}${tg.presentacion.errores?.length ? ` · ${tg.presentacion.errores.join("; ")}` : ""}` : "—"]]), tg.ultimoError ? el("p", "src-error", `Último error: ${tg.ultimoError}`) : null, actionRow(["tgEnviar", "tgProbar", "tgConfigurar"]))
    : section("Telegram", el("p", "muted", "No configurado."));
  const hooks = s.webhooks ?? [];
  const wh = section(`Webhooks (${hooks.length})`, hooks.length ? el("ul", "hooks", ...hooks.map((x) => el("li", "", el("code", "", x.url), el("span", "muted", ` ${x.temas.join(", ")}`), badge(x.fallos ? `${x.fallos} fallos` : x.ultimoEstado ?? "sin envíos", x.fallos ? "danger" : x.ultimoEstado ? "ok" : null)))) : el("p", "muted", "Ningún suscriptor."));
  return [el("div", "grid2", health, telegram), following(s.seguimientos), wh];
}

// What people follow, with the Telegram bot's /seguir and by email (/avisos): each term, how
// many people follow it on each channel and what it matched in the last 30 days (a term that
// never matches may be misspelt or too specific). Counts only: never who.
function following(f) {
  if (!f) return null;
  const c = f.correo ?? {};
  const head = el(
    "div",
    "stats small",
    stat("Telegram", fmt(f.chats), { note: "personas" }),
    stat("Correo", fmt(f.correos), { note: c.sinConfirmar ? `confirmadas · ${fmt(c.sinConfirmar)} sin confirmar` : "confirmadas" }),
    stat("Correos hoy", `${fmt(c.enviadosHoy ?? 0)} / ${fmt(c.limiteDiario ?? 0)}`, { note: c.enCola ? `${fmt(c.enCola)} avisos esperando al límite` : "límite diario" }),
    stat("Términos distintos", fmt(f.terminos.length))
  );
  const status = c.activo === false
    ? el("p", "src-error", "Avisos por correo apagados: falta el secreto RESEND_API_KEY.")
    : c.ultimoError
      ? el("p", "src-error", `Último error al enviar: ${c.ultimoError}`)
      : c.ultimaPasada
        ? el("p", "muted adm-help", `Última pasada de avisos por correo: ${when(c.ultimaPasada)}.`)
        : null;
  if (!f.terminos.length) return section("Qué sigue la gente", head, status, el("p", "muted", "Nadie sigue nada todavía. Se sigue con /seguir en el bot de Telegram o en /avisos por correo."));
  const table = el("table", "adm-table");
  table.append(el("thead", "", el("tr", "", el("th", "", "Término"), el("th", "num", "Telegram"), el("th", "num", "Correo"), el("th", "num", "Publicaciones en 30 días"))));
  const tb = el("tbody");
  for (const t of f.terminos) {
    tb.append(el("tr", "", el("td", "", t.termino), el("td", "num", t.chats ? fmt(t.chats) : "—"), el("td", "num", t.correos ? fmt(t.correos) : "—"), el("td", "num", t.coincidencias ? fmt(t.coincidencias) : el("span", "muted", "ninguna"))));
  }
  table.append(tb);
  return section("Qué sigue la gente", head, status, el("div", "table-scroll", table), el("p", "muted adm-help", "Solo los términos y cuántas personas siguen cada uno: no se muestra quién ni sus direcciones."));
}

// --- Tab: Datos -----------------------------------------------------------------------------
function tabDatos(s) {
  const copy = button("Copiar JSON", async () => {
    await navigator.clipboard.writeText(JSON.stringify(s, null, 2));
    toast("Copiado.", true);
  }, { secondary: true });
  return [section(el("div", "adm-h2row", el("h2", "adm-h2", "Datos completos de /admin/estado"), copy), el("pre", "adm-json", JSON.stringify(s, null, 2)))];
}

// --- Painting -------------------------------------------------------------------------------
// --- Tab: Revisar (the review queues, src/reviewShell.ts) ----------------------------------
function reviewQueues(s) {
  const q = [];
  const af = s.prensa?.afirmaciones;
  if (af) q.push({ href: "/admin/dijeron", title: "Lo que dijeron", pending: af.sinRevisar ?? 0, help: "Afirmaciones del periódico municipal junto a los contratos y acuerdos que las respaldan.", meta: `${fmt(af.publicadas)} publicadas · ${fmt(af.leidas)} números leídos` });
  const cu = s.curiosidades;
  if (cu) q.push({ href: "/admin/curiosidades", title: "Curiosidades", pending: cu.pendientes, help: "Detalles llamativos de contratos, acuerdos y anuncios, encontrados por palabras.", meta: `${fmt(cu.publicadas)} publicadas · ${fmt(cu.descartadas)} descartadas${cu.pendientesFecha ? ` · contado ${rel(cu.pendientesFecha)}` : ""}` });
  return q;
}
const reviewPending = (s) => reviewQueues(s).reduce((n, q) => n + (q.pending ?? 0), 0);
function tabRevisar(s) {
  const queues = reviewQueues(s);
  if (!queues.length) return [el("p", "muted", "No hay colas de revisión en esta instancia.")];
  return [
    el("p", "adm-help muted", "Lo que se publica en la web después de que una persona lo revise. Atajos de teclado dentro: j/k para moverse, p publicar, d descartar, o abrir el documento."),
    el("div", "rv-queues", ...queues.map((q) => {
      const a = el("a", "panel rv-queue",
        el("span", `rv-queue-n${q.pending ? "" : " is-zero"}`, q.pending === null || q.pending === undefined ? "—" : fmt(q.pending)),
        el("h2", "", `${q.title}: ${q.pending === null || q.pending === undefined ? "sin contar todavía" : q.pending ? "por revisar" : "al día"}`),
        el("p", "muted", q.help),
        el("p", "muted", q.meta),
        el("strong", "adm-more", "Revisar →"));
      a.href = q.href;
      return a;
    }))
  ];
}

const VIEWS = { resumen: tabResumen, revisar: tabRevisar, cola: tabCola, tareas: tabTareas, fuentes: tabFuentes, ia: tabIa, avisos: tabAvisos, datos: tabDatos };
function paint() {
  if (!S) return;
  hideTip();
  renderTabs();
  const tab = currentTab();
  // Keep the scroll position of a repaint (refresh, a button), not of a tab change.
  const y = scrollY;
  out.replaceChildren(el("div", `view view-${tab}`, ...VIEWS[tab](S).filter(Boolean)));
  drawCharts();
  scrollTo({ top: y });
  pulse();
}
function pulse() {
  const p = $("pulse");
  const busy = running.size + loops.size + (S?.tareas?.enCurso?.length ?? 0);
  const age = Math.round((Date.now() - loadedAt) / 1000);
  p.hidden = false;
  p.className = `adm-pulse${busy ? " is-live" : ""}`;
  p.textContent = busy ? `${busy} en marcha` : `actualizado ${age < 60 ? "ahora" : `hace ${Math.floor(age / 60)} min`}`;
  p.title = `versión ${S?.codigo?.commit?.slice(0, 7) ?? "—"} · se actualiza cada minuto`;
}

function drawCharts() {
  for (const box of out.querySelectorAll(".a-chart, .strip-box")) box.draw?.();
}
let resizeTimer = 0;
addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(drawCharts, 150);
});

let loading = null;
async function load() {
  if (loading) return loading;
  $("refresh").classList.add("is-spinning");
  loading = (async () => {
    try {
      const r = await fetch("/admin/estado", { headers: auth(), cache: "no-store", redirect: "manual" });
      if (expired(r)) return;
      if (r.status === 401) {
        logout(sessionStorage.getItem(KEY) ? "Token incorrecto." : "");
        return;
      }
      form.hidden = true;
      $("refresh").hidden = false;
      $("logout").hidden = false;
      if (!r.ok) throw new Error(`respuesta ${r.status}`);
      S = await r.json();
      loadedAt = Date.now();
      msg.textContent = "";
      paint();
    } catch (error) {
      msg.textContent = `No se pudo leer el estado: ${error.message}. Se reintenta en un minuto.`;
    } finally {
      $("refresh").classList.remove("is-spinning");
      loading = null;
    }
  })();
  return loading;
}
function logout(text = "") {
  // Logged in by Access, not with a token: end the Access session (callejero's /admin too).
  if (S && !sessionStorage.getItem(KEY)) {
    location.href = "/cdn-cgi/access/logout";
    return;
  }
  sessionStorage.removeItem(KEY);
  S = null;
  out.replaceChildren();
  tabsEl.hidden = true;
  $("refresh").hidden = true;
  $("logout").hidden = true;
  $("pulse").hidden = true;
  form.hidden = false;
  msg.textContent = text;
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  sessionStorage.setItem(KEY, tokenEl.value.trim());
  tokenEl.value = "";
  load();
});
$("refresh").addEventListener("click", () => load());
$("logout").addEventListener("click", () => logout());
// Keys 1–7 switch tabs (not while typing).
addEventListener("keydown", (e) => {
  if (!S || e.metaKey || e.ctrlKey || e.altKey || /input|select|textarea/i.test(document.activeElement?.tagName ?? "")) return;
  const i = Number(e.key) - 1;
  if (i >= 0 && i < TABS.length) location.hash = TABS[i][0];
  if (e.key === "r") load();
});
load();
setInterval(() => {
  // Not while the page is hidden; not while a job is running (each run reads it again anyway).
  if (document.visibilityState === "visible" && !loading && !running.size) load();
}, 60000);
setInterval(() => S && pulse(), 15000);
