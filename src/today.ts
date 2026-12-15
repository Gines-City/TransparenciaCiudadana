// The home page, "Hoy": what is happening in the council now. Open deadlines and the next
// Pleno, what was published this week, recent contracts, what the last Pleno decided, and
// a strip with the current year that leads to /<year>. Nothing historical beyond that.

import I from "@instancia/instancia";
import type { MinorContract } from "./fiestas";
import { daysBetween, madridToday, openDeadlines } from "./deadlines";
import { isV2 } from "./uiVariant";
import { icon } from "./layoutV2";
import { civicBlock, esc, firstSentence, fmt, hasSummary, layout, SITE_NAME, sourceChip, tile, toDocs, truncate, type Doc } from "./pages";
import { day, sessionHref } from "./plenoPages";
import type { Punto, Voto } from "./pleno";
import type { SesionPublicada } from "./plenoSync";
import { isEntity, yearFacts } from "./yearPage";
import { limitFlag } from "./limits";
import type { Norma } from "./normativa";
import type { BoardEntry, BopNotice } from "./worker";

const longDay = new Intl.DateTimeFormat("es-ES", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Madrid" });
const dayHeading = new Intl.DateTimeFormat("es-ES", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const euros = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const DAY_MS = 86_400_000;

const groups = (list: Voto[]) => list.map((v) => v.grupo).join(", ");
function voteLine(p: Punto): string {
  if (p.unanimidad) return "por unanimidad";
  if (p.votaciones && !p.aFavor.length) return `en ${p.votaciones.length} votaciones por separado`;
  const parts = [p.aFavor.length && `a favor ${groups(p.aFavor)}`, p.enContra.length && `en contra ${groups(p.enContra)}`, p.abstencion.length && `abstención ${groups(p.abstencion)}`].filter(Boolean);
  return parts.join("; ");
}

function weekBlock(entries: BoardEntry[], bop: BopNotice[]): string {
  const docs = toDocs(entries, bop).sort((a, b) => b.time - a.time);
  const today = Date.parse(`${madridToday()}T00:00:00Z`);
  const week = docs.filter((d) => d.time >= today - 6 * DAY_MS);
  const shown = week.length >= 4 ? week : docs.slice(0, 8);
  const byId = new Map(entries.map((e) => [e.id, e]));
  const summary = (d: Doc) => {
    const e = d.kind === "tablon" ? byId.get(d.key) : undefined;
    return e && hasSummary(e) ? `<span class="week-summary">${esc(firstSentence(e.resumen, 180))}</span>` : "";
  };
  // At most MAX_ITEMS lines; notices with the same title on the same day become one line.
  const MAX_ITEMS = 12;
  let used = 0;
  const days = [...new Set(shown.map((d) => d.time))];
  const list = days
    .map((t) => {
      if (used >= MAX_ITEMS) return "";
      const seen = new Map<string, Doc[]>();
      for (const d of shown.filter((x) => x.time === t)) seen.set(`${d.kind}|${d.title}`, [...(seen.get(`${d.kind}|${d.title}`) ?? []), d]);
      const lines = [...seen.values()].slice(0, MAX_ITEMS - used);
      used += lines.length;
      const label = t === today ? "Hoy" : t === today - DAY_MS ? "Ayer" : dayHeading.format(new Date(t)).replace(/^./, (c) => c.toUpperCase());
      return `<li class="week-day"><h3>${esc(label)}</h3><ul>${lines
        .map((group) => {
          const d = group[0];
          return `<li>${sourceChip(d.kind)} <a href="${d.page}">${esc(d.title)}</a>${group.length > 1 ? ` <span class="muted">· ${fmt(group.length)} anuncios</span>` : summary(d)}</li>`;
        })
        .join("")}</ul></li>`;
    })
    .join("");
  return `<section class="panel" aria-labelledby="week-title">
      <div class="section-head"><h2 id="week-title">${week.length >= 4 ? "Esta semana" : "Lo último publicado"}</h2><a href="/publicaciones">Todas las publicaciones</a></div>
      <p class="muted">${week.length >= 4 ? `${fmt(week.length)} anuncios en los últimos siete días, del tablón y del ${esc(I.boletin.nombre)}.` : `Esta semana se ha publicado poco; estos son los últimos anuncios.`} Se revisa cada hora.</p>
      ${list ? `<ol class="week">${list}</ol>` : `<p class="empty">Todavía no hay publicaciones.</p>`}
      ${used >= MAX_ITEMS && shown.length > used ? `<p><a href="/publicaciones">Ver el resto de anuncios de la semana</a></p>` : ""}
    </section>`;
}

function contractsBlock(contracts: MinorContract[]): string {
  const today = madridToday();
  const since = new Date(Date.parse(`${today}T00:00:00Z`) - 30 * DAY_MS).toISOString().slice(0, 10);
  const recent = contracts.filter((c) => c.fecha && c.fecha >= since && c.fecha <= today).sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? ""));
  if (!recent.length) return "";
  const items = recent
    .slice(0, 5)
    .map((c) => `<li><a href="${esc(c.url)}" rel="noopener noreferrer">${esc(truncate(c.titulo, 140))}</a> <span class="muted">· ${c.fecha ? `${esc(day(c.fecha))} · ` : ""}${isEntity(c) ? `${esc(c.adjudicatario!)} · ` : ""}${c.importe !== null ? euros.format(c.importe) : "importe no publicado"}</span>${limitFlag(c)}</li>`)
    .join("");
  return `<section class="panel" aria-labelledby="contracts-title">
      <div class="section-head"><h2 id="contracts-title">Contratos adjudicados este mes</h2><a href="/${today.slice(0, 4)}#y-contracts">Todos los de ${today.slice(0, 4)}</a></div>
      <p class="muted">${fmt(recent.length)} contratos menores en los últimos 30 días, de los anuncios de la sede electrónica.</p>
      <ul class="plain-list">${items}</ul>
    </section>`;
}

function lastPlenoBlock(sessions: SesionPublicada[]): string {
  const today = madridToday();
  // The latest session that voted something (an extraordinary session may only take note).
  const isDecided = (p: Punto) => p.resultado === "aprobado" || p.resultado === "rechazado";
  const last = [...sessions].filter((s) => s.fecha && s.fecha <= today && s.puntos.some(isDecided)).sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? ""))[0];
  if (!last) return "";
  const decided = last.puntos.filter(isDecided);
  const items = decided
    .slice(0, 6)
    .map((p) => `<li><span class="result result-${p.resultado}">${p.resultado === "aprobado" ? "Aprobado" : "Rechazado"}</span> ${esc(truncate(p.titulo, 140))}${voteLine(p) ? ` <span class="muted">· ${esc(voteLine(p))}</span>` : ""}</li>`)
    .join("");
  return `<section class="panel" aria-labelledby="last-pleno-title">
      <div class="section-head"><h2 id="last-pleno-title">Lo que decidió el último Pleno</h2><a href="/pleno">Todos los plenos</a></div>
      <p class="muted">Sesión ${esc(last.tipo ?? "")} del ${esc(day(last.fecha))}: ${fmt(decided.length)} asuntos votados${last.intervenciones.length ? ` y ${fmt(last.intervenciones.length)} ruegos y preguntas de la oposición` : ""}. Leído del acta, que se publica semanas después de la sesión.</p>
      ${items ? `<ul class="plain-list decisions">${items}</ul>` : ""}
      <p><a class="button secondary" href="${sessionHref(last, sessions)}">${decided.length > 6 ? `Ver los ${fmt(decided.length)} acuerdos` : "Ver la sesión"}</a></p>
    </section>`;
}

function yearStrip(entries: BoardEntry[], bop: BopNotice[], sessions: SesionPublicada[], contracts: MinorContract[]): string {
  const year = madridToday().slice(0, 4);
  const f = yearFacts(year, { sessions, contracts, docs: toDocs(entries, bop) });
  return `<section class="panel year-strip" aria-labelledby="year-title">
      <div class="section-head"><h2 id="year-title">${year} hasta hoy</h2><a href="/${year}">Ver todo ${year}</a></div>
      <div class="tiles">
        ${tile(fmt(f.publicaciones), "publicaciones", "/publicaciones")}
        ${I.actasPleno ? tile(fmt(f.plenos), f.plenos === 1 ? "pleno con acta" : "plenos con acta", "/pleno", `${fmt(f.acuerdos)} acuerdos aprobados`) : ""}
        ${tile(fmt(f.contratos), "contratos menores", `/${year}#y-contracts`)}
      </div>
      <p class="muted">Cada año tiene su página: dinero, personal, Pleno, contratos y publicaciones. <a href="/${Number(year) - 1}">Ver ${Number(year) - 1}</a>.</p>
    </section>`;
}

// The regulations of daily life, with their questions answered: noise, rubbish, the IBI…
function normasBlock(normas: Norma[]): string {
  const pick = [...normas.filter((n) => n.preguntas?.length), ...normas.filter((n) => !n.preguntas?.length && (n.numero === 2 || n.numero === 4))];
  if (!pick.length) return "";
  return `<section class="panel" aria-labelledby="normas-title">
      <div class="section-head"><h2 id="normas-title">Normas del día a día</h2><a href="/normativa">Todas las ordenanzas</a></div>
      <ul class="plain-list">${pick.map((n) => `<li><a href="/normativa/${esc(n.slug)}">${esc(n.titulo)}</a>${n.preguntas?.length ? ` <span class="muted">· ${n.preguntas.length} preguntas frecuentes</span>` : ""}</li>`).join("")}</ul>
    </section>`;
}

// Where to get the daily digest: the channels this instance has, then the feeds.
function subscribeLine(): string {
  const channels = [
    I.telegram ? `<a href="https://t.me/${esc(I.telegram)}" rel="noopener">Telegram</a>` : "",
    I.whatsapp ? `<a href="${esc(I.whatsapp)}" rel="noopener">WhatsApp</a>` : ""
  ].filter(Boolean);
  if (!channels.length) return "";
  return `<p class="subscribe"><strong>Recíbelo cada mañana</strong> en ${channels.join(" o ")}: un resumen al día con lo nuevo y los plazos que terminan. También por <a href="/feeds">RSS</a>.</p>`;
}

// v2 design (src/uiVariant.ts): the headline numbers as dashboard cards, with the last twelve
// weeks of publications as columns.
const shortDay = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", timeZone: "UTC" });
function weeklyChart(counts: number[], today: number): string {
  const max = Math.max(1, ...counts);
  const W = 12, GAP = 5, H = 56;
  const cols = counts
    .map((n, i) => {
      const h = Math.max(2, Math.round((n / max) * H));
      const x = i * (W + GAP);
      const from = shortDay.format(new Date(today - (counts.length - i) * 7 * DAY_MS + DAY_MS));
      return `<rect class="${i === counts.length - 1 ? "is-now" : ""}" x="${x}" y="${H - h}" width="${W}" height="${h}" rx="3"><title>Semana del ${from}: ${fmt(n)} anuncios</title></rect>`;
    })
    .join("");
  return `<svg class="v2-spark" viewBox="0 0 ${counts.length * (W + GAP) - GAP} ${H}" preserveAspectRatio="none" role="img" aria-label="Anuncios por semana en las últimas ${counts.length} semanas">${cols}</svg>`;
}

function dashboardCards(entries: BoardEntry[], bop: BopNotice[], sessions: SesionPublicada[], contracts: MinorContract[]): string {
  const todayIso = madridToday();
  const today = Date.parse(`${todayIso}T00:00:00Z`);
  const docs = toDocs(entries, bop);
  const weeks = Array.from({ length: 12 }, (_, k) => {
    const end = today - (11 - k) * 7 * DAY_MS;
    return docs.filter((d) => d.time <= end && d.time > end - 7 * DAY_MS).length;
  });
  const now = weeks[11];
  const before = weeks[10];
  const delta = now - before;
  const trend = delta === 0 ? "igual que la semana anterior" : `${delta > 0 ? "+" : "−"}${fmt(Math.abs(delta))} frente a la semana anterior`;

  const { dated, relative } = openDeadlines(entries, todayIso);
  const next = dated[0];
  const left = next?.end ? daysBetween(todayIso, next.end) : null;
  const nextText = next && left !== null ? (left === 0 ? "El primero termina hoy" : left === 1 ? "El primero termina mañana" : `El primero termina en ${fmt(left)} días`) : "Sin plazos con fecha ahora mismo";

  const since = new Date(today - 30 * DAY_MS).toISOString().slice(0, 10);
  const recent = contracts.filter((c) => c.fecha && c.fecha >= since && c.fecha <= todayIso);
  const total = recent.reduce((n, c) => n + (c.importe ?? 0), 0);

  const year = todayIso.slice(0, 4);
  const f = yearFacts(year, { sessions, contracts, docs });

  const card = (tone: string, iconName: string, href: string, label: string, value: string, detail: string, extra = "") =>
    `<a class="v2-kpi v2-tone-${tone}" href="${href}"><span class="v2-kpi-icon">${icon(iconName, 20)}</span><span class="v2-kpi-label">${label}</span><span class="tile-value v2-kpi-value">${value}</span><span class="v2-kpi-detail">${detail}</span>${extra}</a>`;
  return `<section class="v2-kpis" aria-label="Resumen en cifras">
      ${card("cobalt", "publicaciones", "/publicaciones", "Publicado esta semana", fmt(now), trend, weeklyChart(weeks, today))}
      ${card("albero", "plazos", "/plazos", "Plazos abiertos", fmt(dated.length + relative.length), nextText)}
      ${card("teal", "contratos", `/${year}#y-contracts`, "Contratos en 30 días", fmt(recent.length), total ? `${euros.format(total)} adjudicados` : "Contratos menores de la sede")}
      ${I.actasPleno ? card("terracota", "pleno", "/pleno", `Acuerdos del Pleno en ${year}`, fmt(f.acuerdos), `${fmt(f.plenos)} ${f.plenos === 1 ? "sesión con acta" : "sesiones con acta"}`) : card("terracota", "anios", `/${year}`, `Publicaciones en ${year}`, fmt(f.publicaciones), "Todo el año, mes a mes")}
    </section>`;
}

function renderTodayV2(origin: string, entries: BoardEntry[], bop: BopNotice[], sessions: SesionPublicada[], contracts: MinorContract[], normas: Norma[]): string {
  const hour = Number(new Intl.DateTimeFormat("es-ES", { hour: "numeric", hourCycle: "h23", timeZone: "Europe/Madrid" }).format(new Date()));
  const greeting = hour < 6 ? "Buenas noches" : hour < 14 ? "Buenos días" : hour < 21 ? "Buenas tardes" : "Buenas noches";
  const body = `
      <section class="intro v2-hero">
        <p class="eyebrow">${esc(longDay.format(new Date()).replace(/^./, (c) => c.toUpperCase()))}</p>
        <h1>${greeting}, ${esc(I.municipio)}</h1>
        <p class="lede">Lo que el ${esc(I.ayuntamiento)} acaba de publicar, explicado en lenguaje claro: plazos en los que puedes participar, lo que decide el Pleno y en qué se gasta el dinero.</p>
      </section>
      ${dashboardCards(entries, bop, sessions, contracts)}
      <div class="v2-dash">
        <div class="v2-dash-main">
          ${weekBlock(entries, bop)}
          ${lastPlenoBlock(sessions)}
          ${contractsBlock(contracts)}
        </div>
        <div class="v2-dash-side">
          ${civicBlock(entries)}
          ${yearStrip(entries, bop, sessions, contracts)}
          ${normasBlock(normas)}
        </div>
      </div>`;
  return layout({
    title: SITE_NAME,
    description: `Lo que publica hoy el ${I.ayuntamiento}, explicado: anuncios del tablón y del ${I.boletin.nombre}, plazos abiertos, el Pleno y los contratos.`,
    canonical: `${origin}/`,
    origin,
    active: "hoy",
    body
  });
}

export function renderToday(origin: string, entries: BoardEntry[], bop: BopNotice[], sessions: SesionPublicada[], contracts: MinorContract[], normas: Norma[] = []): string {
  if (isV2()) return renderTodayV2(origin, entries, bop, sessions, contracts, normas);
  const body = `
      <section class="intro">
        <p class="eyebrow">${esc(longDay.format(new Date()).replace(/^./, (c) => c.toUpperCase()))}</p>
        <h1>Hoy en el ${esc(I.ayuntamiento)}</h1>
        <p class="lede">Lo que el Ayuntamiento acaba de publicar, explicado en lenguaje claro, los plazos en los que todavía puedes participar y lo que se decide en el Pleno. Con una copia de cada documento, aunque se retire del tablón.</p>
        ${subscribeLine()}
      </section>

      ${civicBlock(entries)}
      ${weekBlock(entries, bop)}
      ${lastPlenoBlock(sessions)}
      ${contractsBlock(contracts)}
      ${yearStrip(entries, bop, sessions, contracts)}
      ${normasBlock(normas)}`;
  return layout({
    title: SITE_NAME,
    description: `Lo que publica hoy el ${I.ayuntamiento}, explicado: anuncios del tablón y del ${I.boletin.nombre}, plazos abiertos, el Pleno y los contratos.`,
    canonical: `${origin}/`,
    origin,
    active: "hoy",
    body
  });
}

