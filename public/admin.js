// The admin page: asks for the token once (kept for this tab only), then shows /admin/estado.
const form = document.getElementById("login");
const tokenEl = document.getElementById("token");
const msg = document.getElementById("msg");
const out = document.getElementById("estado");
const KEY = "adminToken";

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = String(text);
  return e;
};
const fmt = (n) => (typeof n === "number" ? n.toLocaleString("es-ES") : n ?? "—");
const when = (iso) => (iso ? new Date(iso).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" }) : "—");

function card(title, rows, error) {
  const c = el("section", "panel admin-card");
  c.append(el("h2", "", title));
  const dl = el("dl");
  for (const [k, v] of rows) {
    const row = el("div");
    row.append(el("dt", "", k));
    const dd = el("dd");
    if (v instanceof Node) dd.append(v);
    else dd.textContent = v ?? "—";
    row.append(dd);
    dl.append(row);
  }
  c.append(dl);
  if (error) c.append(el("p", "admin-error", `Último error: ${error}`));
  return c;
}

function tags(obj) {
  const box = el("div", "admin-tags");
  for (const [k, v] of Object.entries(obj ?? {})) box.append(el("span", "", `${k}: ${v}`));
  return box.childElementCount ? box : "—";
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

function render(s) {
  out.replaceChildren();
  const grid = el("div", "admin-grid");
  const h = s.salud ?? {};
  const problems = el("ul", "admin-list");
  for (const p of h.problemas ?? []) problems.append(el("li", "", `${p.fuente}: ${p.detalle}`));
  const link = el("button", "button secondary", h.alertasTelegram ? "Vincular otro chat de Telegram" : "Recibir alertas en Telegram");
  link.type = "button";
  link.addEventListener("click", async () => {
    const r = await fetch("/admin/telegram/vincular", { method: "POST", headers: { authorization: `Bearer ${sessionStorage.getItem(KEY)}` } });
    const d = await r.json().catch(() => ({}));
    if (d.enlace) window.open(d.enlace, "_blank", "noopener");
    else msg.textContent = d.error ?? "No se pudo generar el enlace.";
  });
  grid.append(card("Salud", [
    ["Última revisión", when(h.revisado)],
    ["Problemas", (h.problemas ?? []).length ? problems : "ninguno"],
    ["Último aviso", when(h.enviado)],
    ["Alertas", `${h.alertasTelegram ? "Telegram ✓" : "Telegram no vinculado"} · ${h.alertasEmail ? "correo ✓" : "sin correo"}`],
    ["", link]
  ]));
  const j = s.junta ?? {};
  grid.append(card("Junta de Gobierno", [["Última revisión", when(j.lastRun)], ["Sesiones", fmt(j.sessions)], ["Escaneadas sin leer", fmt(j.scans)], ["Sin copia", fmt(j.withoutCopy)]], j.lastError));
  const m = s.contratosMayoresNuevos;
  if (m) grid.append(card("Contratos mayores nuevos", [["Última revisión", when(m.revisado)], ["Pendientes de leer", fmt((m.pendientes ?? []).length)]]));
  const ia = s.ia ?? {};
  grid.append(card("IA hoy", [
    ["Neuronas usadas", `${fmt(ia.neuronasHoy)} de ${fmt(ia.limiteDiario)}`],
    ["Uso", bar(Math.min(1, (ia.neuronasHoy ?? 0) / (ia.limiteDiario || 1)), `${Math.round(((ia.neuronasHoy ?? 0) / (ia.limiteDiario || 1)) * 100)} % del límite · gratis hasta ${fmt(ia.gratisDiario)} al día`)]
  ]));
  const t = s.tablon ?? {};
  grid.append(card("Tablón", [
    ["Última revisión", when(t.lastRun)],
    ["Nuevos en la última", fmt(t.newEntries)],
    ["Resúmenes por reintentar", fmt(t.pendingRetries)],
    ["Por rehacer", fmt(t.pendingRedo)]
  ], t.lastError));
  const b = s.bop ?? {};
  const back = b.haciaAtras;
  grid.append(card("BOP", [
    ["Última revisión", when(b.lastRun)],
    ["Anuncios de Gines", fmt(b.anuncios)],
    ["Pendientes de copia", fmt(b.pending)],
    ["Archivo hacia atrás", back ? bar(back.progreso, `${Math.round(back.progreso * 100)} % · leído hasta ${back.leidoHasta ?? "—"} · objetivo ${back.objetivo}`) : "—"],
    ["Por categoría", tags(b.porCategoria)]
  ], b.lastError));
  const n = s.normativa ?? {};
  const pending = el("ul", "admin-list");
  for (const o of n.ocrPendiente ?? []) pending.append(el("li", "", `${o.titulo}: ${o.leidas} de ${o.total} páginas`));
  grid.append(card("Normativa", [
    ["Última revisión", when(n.lastRun)],
    ["Normas", `${fmt(n.normas)} (${fmt(n.articulos)} artículos)`],
    ["Por tipo", tags(n.porTipo)],
    ["Documentos en la sede", fmt(n.listed)],
    ["Descartados (no son normas)", fmt(n.descartados)],
    ["Anuncios del BOP revisados", fmt(n.fromBop)],
    ["Escaneados por leer", (n.ocrPendiente ?? []).length ? pending : "ninguno"],
    ["Páginas pendientes", fmt(n.paginasOcrPendientes)]
  ], n.lastError));
  const k = s.contratos ?? {};
  grid.append(card("Contratos menores", [
    ["En la lista", fmt(k.enLista)],
    ["Copias pendientes", fmt(k.copiasPendientes)],
    ["Copias fallidas", fmt(k.copiasFallidas)],
    ["Última tanda de copias", when(k.ultimasCopias)],
    ["Sin leer (por revisar)", fmt(k.sinLeer)]
  ], k.lastError));
  const p = s.pleno ?? {};
  grid.append(card("Pleno", [["Última revisión", when(p.lastRun)], ["Sesiones", fmt(p.sessions)], ["Nuevas", fmt(p.added)]], p.lastError));
  const tg = s.telegram;
  if (tg) grid.append(card("Telegram", [["Canal", tg.canal], ["Último resumen", tg.ultimoResumen], ["En cola", fmt(tg.enCola)], ["Presentación", tg.presentacion ? `versión ${tg.presentacion.version ?? "—"}${tg.presentacion.errores?.length ? ` · ${tg.presentacion.errores.join("; ")}` : ""}` : "—"]], tg.ultimoError));
  grid.append(card("Webhooks", (s.webhooks ?? []).length ? s.webhooks.map((h) => [h.url, `${h.ultimoEstado ?? "sin envíos"} · ${h.fallos} fallos`]) : [["Suscriptores", "ninguno"]]));
  out.append(grid);
  const raw = el("details", "panel admin-raw");
  raw.append(el("summary", "", "Datos completos (JSON)"), el("pre", "admin-json", JSON.stringify(s, null, 2)));
  out.append(raw);
  msg.textContent = `Actualizado ${when(s.generado)} · versión ${s.codigo?.commit?.slice(0, 7) ?? "—"} · se actualiza cada minuto`;
}

async function load() {
  const token = sessionStorage.getItem(KEY);
  if (!token) return;
  form.hidden = true;
  const r = await fetch("/admin/estado", { headers: { authorization: `Bearer ${token}` }, cache: "no-store" });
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
