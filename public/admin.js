// The admin page: asks for the token once (kept for this tab only), then shows /admin/estado.
// Each card that has a job behind it can run that job now ("Revisar ahora"), without leaving
// the page; the result shows in the card and the page is read again.
const form = document.getElementById("login");
const tokenEl = document.getElementById("token");
const msg = document.getElementById("msg");
const out = document.getElementById("estado");
const KEY = "adminToken";

// The job behind each card: the request that runs it now, and a full listing where there is one.
const ACTIONS = {
  salud: { run: ["GET", "/admin/salud?enviar=1"], note: "Avisa solo si los problemas cambian." },
  junta: { run: ["POST", "/admin/junta"], full: ["POST", "/admin/junta?forzar"] },
  mayores: { run: ["POST", "/admin/contratos-mayores"] },
  tablon: { run: ["POST", "/admin/run"] },
  bop: { run: ["POST", "/admin/bop"] },
  normativa: { run: ["POST", "/admin/normativa"], full: ["POST", "/admin/normativa?listar"] },
  contratos: {
    run: ["POST", "/admin/contratos"],
    full: ["POST", "/admin/contratos?forzar"],
    extra: { req: ["POST", "/admin/contratos/revisar"], label: "Releer los que no tienen texto", title: "Vuelve a leer, desde su copia, los anuncios que no se pudieron leer (hasta 20; los escaneados usan OCR)" },
    // Called batch after batch until the server says there is no next one.
    loop: { url: "/admin/contratos/campos/releer", label: "Releer tramitación, plazo y órgano", title: "Vuelve a leer, desde su copia, todos los anuncios desde 2024 y guarda su tramitación, tipo, plazo y órgano de contratación (25 por petición, sin IA)" }
  },
  pleno: { run: ["POST", "/admin/plenos"], full: ["POST", "/admin/plenos?forzar"] },
  prensa: { run: ["POST", "/admin/prensa"], note: "Copia hasta 3 números; la búsqueda de números nuevos va una vez al día." },
  subvenciones: { run: ["POST", "/admin/subvenciones"], note: "Tarda cerca de un minuto: la BDNS limita las peticiones seguidas." }
};
// Kept across the refresh every minute: what is running, and the last result of each card.
const running = new Map(); // key → start time
const results = new Map(); // key → { ok, text, at }
const progress = new Map(); // key → text, while a looping job runs

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = String(text);
  return e;
};
const fmt = (n) => (typeof n === "number" ? n.toLocaleString("es-ES") : n ?? "—");
const when = (iso) => (iso ? new Date(iso).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" }) : "—");
const auth = () => ({ authorization: `Bearer ${sessionStorage.getItem(KEY)}` });

// Names of the counts the jobs answer with.
const LABELS = {
  classified: "clasificados", dropped: "descartados", total: "total",
  listed: "en la sede", sessions: "sesiones", added: "nuevas", copies: "copias", reparsed: "releídas", porReleer: "por releer",
  newEntries: "nuevos", retried: "reintentados", redone: "rehechos", failures: "fallos", fromPdf: "del PDF", archived: "archivados",
  pendingRetries: "por reintentar", pendingRedo: "por rehacer", pending: "pendientes", scans: "escaneadas", withoutCopy: "sin copia",
  skipped: "omitido", count: "documentos", nuevos: "nuevos", pendientes: "pendientes",
  probed: "nombres probados", found: "encontrados", copied: "copiados", failed: "fallidos",
  convocatorias: "convocatorias", recibidas: "recibidas", nuevas: "nuevas", retiradas: "retiradas de la BDNS"
};

// The answer of a job in one line: its counts and its error, not the whole object.
function summary(data) {
  if (!data || typeof data !== "object") return String(data ?? "hecho");
  if (Array.isArray(data.problemas)) return data.problemas.length ? `${data.problemas.length} problema(s): ${data.problemas.map((p) => p.fuente).join(", ")}` : "Sin problemas";
  const parts = [];
  for (const [k, v] of Object.entries(data)) {
    if (k === "lastError" || k === "lastRun" || k === "generado") continue;
    if (typeof v === "number" || typeof v === "boolean") parts.push(`${LABELS[k] ?? k}: ${typeof v === "number" ? fmt(v) : v ? "sí" : "no"}`);
    else if (Array.isArray(v)) parts.push(`${LABELS[k] ?? k}: ${fmt(v.length)}`);
  }
  if (data.lastError) parts.push(`error: ${data.lastError}`);
  return parts.slice(0, 8).join(" · ") || "Hecho";
}

async function runAction(key, [method, url]) {
  if (running.has(key)) return;
  running.set(key, Date.now());
  results.delete(key);
  refreshActions(key);
  try {
    const r = await fetch(url, { method, headers: auth(), cache: "no-store" });
    const data = await r.json().catch(() => null);
    if (r.status === 401) throw new Error("token incorrecto");
    if (!r.ok) throw new Error(data?.error ?? `respuesta ${r.status}`);
    results.set(key, { ok: !data?.lastError && !data?.error, text: summary(data), at: new Date().toISOString() });
  } catch (error) {
    results.set(key, { ok: false, text: `No se pudo: ${error.message}`, at: new Date().toISOString() });
  } finally {
    running.delete(key);
    await load();
    refreshActions(key);
  }
}

// A job done in batches: each answer says how far it got and where the next batch starts.
async function runLoop(key, spec) {
  if (running.has(key)) return;
  running.set(key, Date.now());
  results.delete(key);
  refreshActions(key);
  const totals = { leidos: 0, actualizados: 0, sinCopia: 0, sinLeer: 0 };
  let cursor = "";
  try {
    for (let batch = 0; batch < 500; batch += 1) {
      const r = await fetch(`${spec.url}?desde=${encodeURIComponent(cursor)}`, { method: "POST", headers: auth(), cache: "no-store" });
      const data = await r.json().catch(() => null);
      if (r.status === 401) throw new Error("token incorrecto");
      if (!r.ok || !data) throw new Error(data?.error ?? `respuesta ${r.status}`);
      totals.leidos += data.leidos;
      totals.actualizados += data.actualizados;
      totals.sinCopia += data.sinCopia.length;
      totals.sinLeer += data.sinLeer.length;
      progress.set(key, `${fmt(data.hechos)} de ${fmt(data.total)} anuncios…`);
      refreshActions(key);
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
    refreshActions(key);
  }
}

// The buttons and the result line of a card, drawn from `running` and `results`.
function actions(key) {
  const spec = ACTIONS[key];
  const box = el("div", "admin-actions");
  box.dataset.key = key;
  const busy = running.has(key);
  const now = el("button", "button small", busy ? "Revisando…" : "Revisar ahora");
  now.type = "button";
  now.disabled = busy;
  now.addEventListener("click", () => runAction(key, spec.run));
  box.append(now);
  if (spec.full) {
    const full = el("button", "button secondary small", "Listado completo");
    full.type = "button";
    full.disabled = busy;
    full.title = "Lista toda la categoría aunque no haya cambiado el número de documentos";
    full.addEventListener("click", () => runAction(key, spec.full));
    box.append(full);
  }
  if (spec.extra) {
    const extra = el("button", "button secondary small", spec.extra.label);
    extra.type = "button";
    extra.disabled = busy;
    extra.title = spec.extra.title;
    extra.addEventListener("click", () => runAction(key, spec.extra.req));
    box.append(extra);
  }
  if (spec.loop) {
    const loop = el("button", "button secondary small", spec.loop.label);
    loop.type = "button";
    loop.disabled = busy;
    loop.title = spec.loop.title;
    loop.addEventListener("click", () => runLoop(key, spec.loop));
    box.append(loop);
  }
  const res = results.get(key);
  const line = el("p", res ? (res.ok ? "admin-result" : "admin-result is-error") : "admin-result muted");
  if (busy && progress.has(key)) line.textContent = progress.get(key);
  else if (busy) line.textContent = `En marcha desde las ${new Date(running.get(key)).toLocaleTimeString("es-ES", { timeStyle: "short" })}; puede tardar un minuto.`;
  else if (res) line.textContent = `${when(res.at)} · ${res.text}`;
  else if (spec.note) line.textContent = spec.note;
  box.append(line);
  return box;
}

function refreshActions(key) {
  const old = out.querySelector(`.admin-actions[data-key="${key}"]`);
  if (old) old.replaceWith(actions(key));
}

function card(title, rows, error, key) {
  const c = el("section", "panel admin-card");
  c.append(el("h2", "", title));
  const dl = el("dl");
  for (const [k, v] of rows) {
    const row = el("div", k ? "" : "is-wide");
    if (k) row.append(el("dt", "", k));
    const dd = el("dd");
    if (v instanceof Node) dd.append(v);
    else dd.textContent = v ?? "—";
    row.append(dd);
    dl.append(row);
  }
  c.append(dl);
  if (error) c.append(el("p", "admin-error", `Último error: ${error}`));
  if (key && ACTIONS[key]) c.append(actions(key));
  return c;
}

function tags(obj) {
  const box = el("div", "admin-tags");
  for (const [k, v] of Object.entries(obj ?? {})) box.append(el("span", "", `${k}: ${v}`));
  return box.childElementCount ? box : "—";
}

function list(items) {
  const ul = el("ul", "admin-list");
  for (const text of items) ul.append(el("li", "", text));
  return ul;
}

function bar(fraction, label) {
  const wrap = el("div", fraction > 0.85 ? "admin-bar is-high" : "admin-bar");
  const fill = el("span");
  fill.style.width = `${Math.round(fraction * 100)}%`;
  wrap.append(fill);
  const box = el("div");
  box.append(wrap, el("small", "muted", label));
  return box;
}

// --- Run watcher: what is running, what ran, what comes next and what the AI costs ---------
const usd = (n) => (n ? `${n.toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 3 })} $` : "0 $");
const dur = (ms) => (ms === null || ms === undefined ? "—" : ms < 1000 ? `${ms} ms` : ms < 120000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60000)} min`);
const time = (iso) => new Date(iso).toLocaleTimeString("es-ES", { timeStyle: "short" });
const DOW = { MON: "los lunes", TUE: "los martes", WED: "los miércoles", THU: "los jueves", FRI: "los viernes", SAT: "los sábados", SUN: "los domingos" };

// "cada hora, a las y 25", "cada día a las 07:00", "los lunes a las 06:45": local time.
function cronText(cron) {
  const [m, h, , , dow] = cron.split(/\s+/);
  if (h === "*") return `cada hora, a y ${m.padStart(2, "0")}`;
  const d = new Date();
  d.setUTCHours(Number(h), Number(m), 0, 0);
  return `${dow === "*" ? "cada día" : DOW[dow.toUpperCase()] ?? dow} a las ${time(d.toISOString())}`;
}

function until(iso) {
  if (!iso) return "—";
  const min = Math.round((Date.parse(iso) - Date.now()) / 60000);
  const rel = min < 1 ? "ahora" : min < 60 ? `en ${min} min` : min < 48 * 60 ? `en ${Math.floor(min / 60)} h ${min % 60 ? `${min % 60} min` : ""}` : `en ${Math.round(min / 1440)} días`;
  return `${new Date(iso).toLocaleString("es-ES", { weekday: "short", hour: "2-digit", minute: "2-digit" })} (${rel.trim()})`;
}

function runLine(e) {
  const state = e.ms === null ? "en marcha" : e.ok === false ? "error" : "bien";
  const li = el("li", e.ok === false ? "is-error" : e.ms === null ? "is-running" : "");
  li.append(el("strong", "", e.tarea), el("span", "muted", ` · ${when(e.inicio)} · ${e.ms === null ? `en marcha desde las ${time(e.inicio)}` : dur(e.ms)} · ${state}${e.neuronas ? ` · ${fmt(e.neuronas)} neuronas` : ""}`));
  const detail = e.error ? `Error: ${e.error}` : e.resultado ? summary(e.resultado) : "";
  if (detail) li.append(el("div", "run-detail", detail));
  return li;
}

function runsPanel(t) {
  const box = el("section", "panel admin-runs");
  box.append(el("h2", "", "Tareas programadas"));
  if (!t) return box;
  // Running now.
  const now = el("p", t.enCurso.length ? "runs-now is-running" : "runs-now muted");
  now.textContent = t.enCurso.length ? `En marcha: ${t.enCurso.map((e) => `${e.tarea} (desde las ${time(e.inicio)})`).join(", ")}` : "Nada en marcha ahora.";
  box.append(now);
  // AI today, the forecast and the cost.
  const ia = t.ia;
  const ai = el("div", "runs-ai");
  const stat = (label, value, note) => {
    const d = el("div", "runs-stat");
    d.append(el("span", "muted", label), el("strong", "", value));
    if (note) d.append(el("small", "muted", note));
    return d;
  };
  ai.append(
    stat("IA hoy", `${fmt(ia.hoy)} neuronas`, `límite ${fmt(ia.limite)} · gratis ${fmt(ia.gratis)}`),
    stat("Previsión al cerrar el día", `${fmt(ia.previsionHoy)} neuronas`, "media de la semana × ejecuciones que quedan; el límite la corta"),
    stat("Coste hoy", usd(ia.costeHoyUsd), `previsto: ${usd(ia.costePrevistoHoyUsd)} · ${ia.usdPorMil} $ por 1.000 neuronas pasadas las gratis`),
    stat("Fuera de las tareas", `${fmt(ia.fueraDeTareasHoy)} neuronas`, "botones de esta página, o antes de que hubiera registro")
  );
  box.append(ai);
  box.append(bar(Math.min(1, ia.hoy / (ia.limite || 1)), `${Math.round((ia.hoy / (ia.limite || 1)) * 100)} % del límite diario; se reinicia a las ${time(new Date(new Date().setUTCHours(24, 0, 0, 0)).toISOString())}`));
  // The schedule: when, what, next, last run of each job and its AI use.
  const wrap = el("div", "table-scroll");
  const table = el("table", "runs-table");
  const head = el("tr");
  for (const h of ["Cuándo", "Qué hace", "Próxima", "Última ejecución de cada tarea", "IA"]) head.append(el("th", "", h));
  table.append(el("thead"), el("tbody"));
  table.tHead.append(head);
  for (const j of [...t.programa].sort((a, b) => (a.proxima ?? "").localeCompare(b.proxima ?? ""))) {
    const tr = el("tr");
    const cell = (label, text) => {
      const td = el("td", "", text);
      td.dataset.label = label;
      return td;
    };
    tr.append(cell("Cuándo", cronText(j.cron)), cell("Qué hace", j.tareas), cell("Próxima", until(j.proxima)));
    const last = cell("Última ejecución");
    if (j.trabajos.length) {
      const ul = el("ul", "runs-list");
      for (const w of j.trabajos) {
        const li = runLine(w.ultima);
        li.append(el("div", "run-detail muted", `7 días: ${fmt(w.ejecuciones7d)} ejecuciones${w.fallos7d ? `, ${fmt(w.fallos7d)} con error` : ""} · ${dur(w.msMedio)} de media`));
        ul.append(li);
      }
      last.append(ul);
    } else last.textContent = "sin registro aún";
    tr.append(last);
    const aiCell = cell("IA");
    const perRun = j.trabajos.reduce((n, w) => n + w.neuronasPorEjecucion, 0);
    const today = j.trabajos.reduce((n, w) => n + w.neuronasHoy, 0);
    aiCell.textContent = perRun || today ? `${fmt(perRun)} por ejecución · hoy ${fmt(today)} · quedan ${fmt(j.quedanHoy)} hoy ≈ ${fmt(j.previsionNeuronas)}` : `—${j.quedanHoy ? ` · quedan ${fmt(j.quedanHoy)} hoy` : ""}`;
    tr.append(aiCell);
    table.tBodies[0].append(tr);
  }
  wrap.append(table);
  box.append(wrap);
  // Per day this week, and the full log.
  if (ia.porDia.length) box.append(el("p", "muted runs-days", `IA registrada por día: ${ia.porDia.map((d) => `${d.dia.slice(5)}: ${fmt(d.neuronas)}${d.costeUsd ? ` (${usd(d.costeUsd)})` : ""}`).join(" · ")}`));
  const wasOpen = out.querySelector(".runs-log")?.open ?? false;
  const log = el("details", "runs-log");
  log.open = wasOpen;
  log.append(el("summary", "", `Últimas ejecuciones (${t.recientes.length})`));
  const ul = el("ul", "runs-list");
  for (const e of t.recientes) ul.append(runLine(e));
  log.append(ul);
  box.append(log);
  return box;
}

function render(s) {
  const grid = el("div", "admin-grid");
  const h = s.salud ?? {};
  const link = el("button", "button secondary small", h.alertasTelegram ? "Vincular otro chat de Telegram" : "Recibir alertas en Telegram");
  link.type = "button";
  link.addEventListener("click", async () => {
    const r = await fetch("/admin/telegram/vincular", { method: "POST", headers: auth() });
    const d = await r.json().catch(() => ({}));
    if (d.enlace) window.open(d.enlace, "_blank", "noopener");
    else msg.textContent = d.error ?? "No se pudo generar el enlace.";
  });
  grid.append(card("Salud", [
    ["Última revisión", when(h.revisado)],
    ["Problemas", (h.problemas ?? []).length ? list(h.problemas.map((p) => `${p.fuente}: ${p.detalle}`)) : "ninguno"],
    ["Último aviso", when(h.enviado)],
    ["Alertas", `${h.alertasTelegram ? "Telegram ✓" : "Telegram no vinculado"} · ${h.alertasEmail ? "correo ✓" : "sin correo"}`],
    ["", link]
  ], null, "salud"));
  const t = s.tablon ?? {};
  grid.append(card("Tablón", [
    ["Última revisión", when(t.lastRun)],
    ["Nuevos en la última", fmt(t.newEntries)],
    ["Resúmenes por reintentar", fmt(t.pendingRetries)],
    ["Por rehacer", fmt(t.pendingRedo)]
  ], t.lastError, "tablon"));
  const p = s.pleno ?? {};
  grid.append(card("Pleno", [["Última revisión", when(p.lastRun)], ["Sesiones", fmt(p.sessions)], ["Nuevas", fmt(p.added)], ["Por releer (lector nuevo)", p.porReleer ? `${fmt(p.porReleer)} · 3 cada hora` : fmt(p.porReleer ?? "—")]], p.lastError, "pleno"));
  const j = s.junta ?? {};
  grid.append(card("Junta de Gobierno", [["Última revisión", when(j.lastRun)], ["Sesiones", fmt(j.sessions)], ["Escaneadas sin leer", fmt(j.scans)], ["Sin copia", fmt(j.withoutCopy)]], j.lastError, "junta"));
  const b = s.bop ?? {};
  const back = b.haciaAtras;
  grid.append(card("BOP", [
    ["Última revisión", when(b.lastRun)],
    ["Anuncios de Gines", fmt(b.anuncios)],
    ["Pendientes de copia", fmt(b.pending)],
    ["Archivo hacia atrás", back ? bar(back.progreso, `${Math.round(back.progreso * 100)} % · leído hasta ${back.leidoHasta ?? "—"} · objetivo ${back.objetivo}`) : "—"],
    ["Por categoría", tags(b.porCategoria)]
  ], b.lastError, "bop"));
  const k = s.contratos ?? {};
  grid.append(card("Contratos menores", [
    ["En la lista", fmt(k.enLista)],
    ["Copias pendientes", fmt(k.copiasPendientes)],
    ["Copias fallidas", fmt(k.copiasFallidas)],
    ["Última tanda de copias", when(k.ultimasCopias)],
    ["Sin leer (por revisar)", fmt(k.sinLeer)],
    ["Sin tramitación, plazo ni órgano", fmt(k.sinCampos)]
  ], k.lastError, "contratos"));
  const m = s.contratosMayoresNuevos;
  if (m) grid.append(card("Contratos mayores nuevos", [["Última revisión", when(m.revisado)], ["Pendientes de leer", fmt((m.pendientes ?? []).length)]], null, "mayores"));
  const n = s.normativa ?? {};
  grid.append(card("Normativa", [
    ["Última revisión", when(n.lastRun)],
    ["Normas", `${fmt(n.normas)} (${fmt(n.articulos)} artículos)`],
    ["Por tipo", tags(n.porTipo)],
    ["Documentos en la sede", fmt(n.listed)],
    ["Descartados (no son normas)", fmt(n.descartados)],
    ["Anuncios del BOP revisados", fmt(n.fromBop)],
    ["Escaneados por leer", (n.ocrPendiente ?? []).length ? list(n.ocrPendiente.map((o) => `${o.titulo}: ${o.leidas} de ${o.total} páginas`)) : "ninguno"],
    ["Páginas pendientes", fmt(n.paginasOcrPendientes)]
  ], n.lastError, "normativa"));
  const pr = s.prensa;
  if (pr) grid.append(card("Periódico municipal", [
    ["Última ejecución", when(pr.ultimaEjecucion)],
    ["Última búsqueda de números", when(pr.ultimaBusqueda)],
    ["Números", `${fmt(pr.publicaciones)} (${fmt(pr.noEnlazadas)} no enlazados)`],
    ["Copias", bar(pr.publicaciones ? pr.copiadas / pr.publicaciones : 0, `${fmt(pr.copiadas)} de ${fmt(pr.publicaciones)} · ${fmt(pr.porCopiar)} por copiar, 3 cada hora`)],
    ["No se pudieron copiar", pr.fallidas.length ? list(pr.fallidas) : "ninguno"],
    ["Nombres probados hasta", tags(pr.sondeadoHasta)]
  ], pr.lastError, "prensa"));
  const sv = s.subvenciones;
  if (sv) grid.append(card("Subvenciones (BDNS)", [
    ["Última consulta", when(sv.actualizado)],
    ["Recibidas", `${fmt(sv.recibidas)} · ${fmt(sv.importeRecibido)} €`],
    ["Ya retiradas de la BDNS (guardadas aquí)", fmt(sv.retiradasDeLaBdns)],
    ["Convocatorias propias", `${fmt(sv.convocatorias)} · ${fmt(sv.conConcesiones)} con concesiones registradas`]
  ], sv.lastError, "subvenciones"));
  const hc = s.hacienda;
  if (hc) {
    const flow = el("a", "", "Ver o lanzar el flujo en GitHub");
    flow.href = hc.flujo;
    flow.target = "_blank";
    flow.rel = "noopener";
    grid.append(card("Deuda, pagos, cuentas y sociedades", [
      ["Datos del", hc.generado ? new Date(hc.generado).toLocaleDateString("es-ES") : "—"],
      ["Deuda viva", hc.deuda ? `${fmt(hc.deuda.euros)} € a final de ${hc.deuda.año}` : "—"],
      ["Último periodo de pago", hc.ultimoTrimestre ? `${fmt(hc.ultimoTrimestre.dias)} días (${hc.ultimoTrimestre.trimestre})` : "—"],
      ["Trimestres sin comunicar", fmt(hc.sinComunicar)],
      ["Cuentas anuales", hc.cuentas ? `última rendida: ${hc.cuentas.ultimaRendida ?? "—"} · sin rendir: ${hc.cuentas.noRendidas.join(", ") || "ninguna"}` : "—"],
      ...(hc.sociedades ?? []).map((so) => [so.nombre, `última cuenta con cifras: ${so.ultimaRendida ?? "ninguna"} · ${fmt(so.sinRendir)} de ${fmt(so.años)} años sin rendir`]),
      ["Se actualiza", "cada mes, con GitHub Actions"],
      ["", flow]
    ]));
  }
  const tg = s.telegram;
  if (tg) grid.append(card("Telegram", [["Canal", tg.canal], ["Último resumen", tg.ultimoResumen], ["En cola", fmt(tg.enCola)], ["Presentación", tg.presentacion ? `versión ${tg.presentacion.version ?? "—"}${tg.presentacion.errores?.length ? ` · ${tg.presentacion.errores.join("; ")}` : ""}` : "—"]], tg.ultimoError));
  grid.append(card("Webhooks", (s.webhooks ?? []).length ? s.webhooks.map((h) => [h.url, `${h.ultimoEstado ?? "sin envíos"} · ${h.fallos} fallos`]) : [["Suscriptores", "ninguno"]]));
  // Keep the JSON panel open across refreshes if it was.
  const wasOpen = out.querySelector(".admin-raw")?.open ?? false;
  const raw = el("details", "panel admin-raw");
  raw.open = wasOpen;
  raw.append(el("summary", "", "Datos completos (JSON)"), el("pre", "admin-json", JSON.stringify(s, null, 2)));
  out.replaceChildren(runsPanel(s.tareas), grid, raw);
  msg.textContent = `Actualizado ${when(s.generado)} · versión ${s.codigo?.commit?.slice(0, 7) ?? "—"} · se actualiza cada minuto`;
}

async function load() {
  const token = sessionStorage.getItem(KEY);
  if (!token) return;
  form.hidden = true;
  const r = await fetch("/admin/estado", { headers: auth(), cache: "no-store" });
  if (r.status === 401) {
    sessionStorage.removeItem(KEY);
    form.hidden = false;
    msg.textContent = "Token incorrecto.";
    return;
  }
  render(await r.json());
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  sessionStorage.setItem(KEY, tokenEl.value.trim());
  tokenEl.value = "";
  load();
});
load();
setInterval(load, 60000);
