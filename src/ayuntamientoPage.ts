// /ayuntamiento (v2 design only; v1 redirects to /pleno): who decides what, at a glance. The next
// Pleno, its agreements year by year and how each group votes, the Junta de Gobierno, the rules in
// force, and the pages of the section.

import I from "@instancia/instancia";
import { madridToday, nextPleno } from "./deadlines";
import { isAgreement } from "./junta";
import { sessionPath } from "./juntaPages";
import type { SesionJuntaPublicada } from "./juntaSync";
import type { Norma } from "./normativa";
import { esc, fmt, layout, plenoCard } from "./pages";
import { partyLabel } from "./parties";
import type { Punto } from "./pleno";
import { day } from "./plenoPages";
import type { SesionPublicada } from "./plenoSync";
import { lastPlenoBlock } from "./today";
import { kpiCard, kpiRow, sectionCards, sparkBars } from "./v2Widgets";
import type { BoardEntry } from "./worker";

const shortDate = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", timeZone: "UTC" });
const decided = (p: Punto) => (p.resultado === "aprobado" || p.resultado === "rechazado") && !p.urgenciaRechazada;

// Whole percentages that add up to 100 (largest remainder).
function shares(values: number[]): number[] {
  const total = values.reduce((a, b) => a + b, 0);
  if (!total) return values.map(() => 0);
  const raw = values.map((v) => (v / total) * 100);
  const out = raw.map(Math.floor);
  let left = 100 - out.reduce((a, b) => a + b, 0);
  raw.map((r, i) => ({ i, f: r - Math.floor(r) })).sort((a, b) => b.f - a.f).forEach(({ i }) => {
    if (left-- > 0) out[i] += 1;
  });
  return out;
}

// How each group voted on what the Pleno decided in the last twelve months.
function votesPanel(sessions: SesionPublicada[], today: string): string {
  const since = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  const recent = sessions.filter((s) => s.fecha && s.fecha > since && s.fecha <= today);
  const tally = new Map<string, { favor: number; contra: number; abst: number }>();
  const add = (grupo: string, k: "favor" | "contra" | "abst") => {
    const t = tally.get(grupo) ?? { favor: 0, contra: 0, abst: 0 };
    t[k] += 1;
    tally.set(grupo, t);
  };
  let points = 0;
  for (const s of recent)
    for (const p of s.puntos.filter(decided)) {
      if (!p.aFavor.length && !p.enContra.length && !p.abstencion.length) continue;
      points += 1;
      p.aFavor.forEach((v) => add(v.grupo, "favor"));
      p.enContra.forEach((v) => add(v.grupo, "contra"));
      p.abstencion.forEach((v) => add(v.grupo, "abst"));
    }
  const rows = [...tally].sort((a, b) => b[1].favor + b[1].contra + b[1].abst - (a[1].favor + a[1].contra + a[1].abst));
  if (!rows.length) return "";
  const list = rows
    .map(([grupo, t]) => {
      const n = t.favor + t.contra + t.abst;
      const [f, c, a] = shares([t.favor, t.contra, t.abst]);
      return `<li>
          <span class="v2-vote-group">${partyLabel(grupo) || esc(grupo)}</span>
          <span class="v2-votebar" role="img" aria-label="${esc(grupo)}: ${f} % a favor, ${c} % en contra, ${a} % abstención, en ${fmt(n)} votaciones"><span class="v2-vb-favor w-${f}"></span><span class="v2-vb-abst w-${a}"></span><span class="v2-vb-contra w-${c}"></span></span>
          <span class="v2-vote-n">${f} % a favor <span class="muted">· ${fmt(n)}</span></span>
        </li>`;
    })
    .join("");
  return `<section class="panel" aria-labelledby="votos-title">
      <div class="section-head"><h2 id="votos-title">Cómo vota cada grupo</h2><a href="/pleno/mociones">Mociones y votos</a></div>
      <p class="muted">Lo que votó cada grupo en los ${fmt(points)} asuntos que decidió el Pleno en los últimos doce meses, según las actas.</p>
      <ul class="legend v2-vote-legend" aria-hidden="true"><li><span class="key v2-vb-favor"></span>A favor</li><li><span class="key v2-vb-abst"></span>Abstención</li><li><span class="key v2-vb-contra"></span>En contra</li></ul>
      <ul class="v2-votes">${list}</ul>
    </section>`;
}

function juntaPanel(junta: SesionJuntaPublicada[], today: string): string {
  const last = junta.filter((s) => s.fecha && s.fecha <= today).sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? "")).slice(0, 5);
  if (!last.length) return "";
  return `<section class="panel" aria-labelledby="junta-title">
      <div class="section-head"><h2 id="junta-title">Junta de Gobierno</h2><a href="/junta-de-gobierno">Todas las sesiones</a></div>
      <p class="muted">El alcalde y sus concejales deciden cada semana licencias, contratos, ayudas y subvenciones.</p>
      <ol class="v2-rank">${last
        .map((s) => {
          const n = s.puntos.filter(isAgreement).length;
          return `<li><span class="v2-rank-n v2-rank-date">${esc(shortDate.format(new Date(`${s.fecha}T00:00:00Z`)).replace(".", ""))}</span><a href="${sessionPath(s)}">Sesión ${esc(s.tipo ?? "")} del ${esc(day(s.fecha))}</a><span class="v2-rank-v">${n ? `${fmt(n)} acuerdos` : s.escaneada ? "acta escaneada" : ""}</span></li>`;
        })
        .join("")}</ol>
    </section>`;
}

export type AyuntamientoInput = { entries: BoardEntry[]; sessions: SesionPublicada[]; junta: SesionJuntaPublicada[]; normas: Norma[] };

export function renderAyuntamientoPage(origin: string, d: AyuntamientoInput): string {
  const today = madridToday();
  const year = today.slice(0, 4);
  const pleno = nextPleno(d.entries, today);

  const plenoYears = [...new Set(d.sessions.map((s) => s.fecha?.slice(0, 4)).filter((y): y is string => Boolean(y)))].sort().slice(-8);
  const agreements = plenoYears.map((y) => d.sessions.filter((s) => s.fecha?.startsWith(y)).reduce((n, s) => n + s.puntos.filter((p) => p.resultado === "aprobado").length, 0));
  const thisYear = d.sessions.filter((s) => s.fecha?.startsWith(year));
  const votedThisYear = thisYear.flatMap((s) => s.puntos.filter(decided));
  const unanimous = votedThisYear.filter((p) => p.unanimidad).length;

  const juntaYears = [...new Set(d.junta.map((s) => s.fecha?.slice(0, 4)).filter((y): y is string => Boolean(y)))].sort().slice(-8);
  const juntaSessions = juntaYears.map((y) => d.junta.filter((s) => s.fecha?.startsWith(y)).length);
  const juntaThisYear = d.junta.filter((s) => s.fecha?.startsWith(year));
  const juntaAgreements = juntaThisYear.reduce((n, s) => n + s.puntos.filter(isAgreement).length, 0);

  const inForce = d.normas.filter((n) => n.estado === "Publicada").length;

  const cards = kpiRow([
    pleno
      ? kpiCard({ tone: "cobalt", icon: "pleno", href: `/p/${encodeURIComponent(pleno.entry.id)}`, label: pleno.upcoming ? "Próximo Pleno" : "Último Pleno convocado", value: shortDate.format(new Date(`${pleno.date}T00:00:00Z`)).replace(".", ""), detail: `${pleno.time ? `${pleno.time} h · ` : ""}${pleno.puntos.length ? `${fmt(pleno.puntos.length)} asuntos` : "Sesión pública"}` })
      : "",
    I.actasPleno && plenoYears.length
      ? kpiCard({ tone: "terracota", icon: "cifras", href: "/pleno", label: `Acuerdos del Pleno en ${year}`, value: fmt(agreements.at(-1) ?? 0), detail: `En ${fmt(thisYear.length)} ${thisYear.length === 1 ? "sesión" : "sesiones"} con acta`, extra: sparkBars(agreements, plenoYears.map((y, i) => `${y}: ${fmt(agreements[i])} acuerdos`), "Acuerdos aprobados por año") })
      : "",
    votedThisYear.length
      ? kpiCard({ tone: "teal", icon: "junta", href: "/pleno/mociones", label: `Por unanimidad en ${year}`, value: `${Math.round((unanimous / votedThisYear.length) * 100)} %`, detail: `${fmt(unanimous)} de ${fmt(votedThisYear.length)} asuntos votados` })
      : "",
    I.actasJunta && juntaYears.length
      ? kpiCard({ tone: "albero", icon: "junta", href: "/junta-de-gobierno", label: `Junta de Gobierno en ${year}`, value: fmt(juntaThisYear.length), detail: `${fmt(juntaAgreements)} acuerdos en sus sesiones`, extra: sparkBars(juntaSessions, juntaYears.map((y, i) => `${y}: ${fmt(juntaSessions[i])} sesiones`), "Sesiones de la Junta por año") })
      : "",
    d.normas.length ? kpiCard({ tone: "cobalt", icon: "normativa", href: "/normativa", label: "Ordenanzas y reglamentos", value: fmt(inForce), detail: `En vigor${d.normas.length > inForce ? ` · ${fmt(d.normas.length - inForce)} en tramitación` : ""}` }) : ""
  ], "El Ayuntamiento en cifras");

  const sections = sectionCards([
    ...(I.actasPleno ? [
      { icon: "pleno", href: "/pleno", title: "Pleno", text: "Cada sesión, sus acuerdos y lo que votó cada grupo.", tone: "cobalt" as const },
      { icon: "junta", href: "/pleno/mociones", title: "Mociones", text: "Lo que propone cada grupo y si sale adelante.", tone: "terracota" as const },
      { icon: "prensa", href: "/pleno/temas", title: "De qué se habla", text: "Los temas de cada grupo en el último año.", tone: "teal" as const }
    ] : []),
    ...(I.actasJunta ? [{ icon: "junta", href: "/junta-de-gobierno", title: "Junta de Gobierno", text: "Licencias, contratos y ayudas que aprueba cada semana.", tone: "albero" as const }] : []),
    { icon: "publicaciones", href: "/publicaciones", title: "Publicaciones", text: "Todo lo publicado en el tablón y en el boletín, explicado.", tone: "cobalt" },
    ...(I.normativa?.length ? [{ icon: "normativa", href: "/normativa", title: "Normativa", text: "Ordenanzas y reglamentos, con preguntas frecuentes.", tone: "teal" as const }] : []),
    ...(I.prensa ? [{ icon: "prensa", href: "/prensa", title: "Periódico municipal", text: "Lo que cuenta el Ayuntamiento, y lo que luego hizo.", tone: "albero" as const }] : []),
    { icon: "transparencia", href: "/transparencia", title: "Transparencia", text: "Qué publica el Ayuntamiento y qué le falta por publicar.", tone: "terracota" }
  ]);

  const body = `
      <section class="intro">
        <p class="eyebrow">${esc(I.ayuntamiento)}</p>
        <h1>Quién decide y qué se decide</h1>
        <p class="lede">El Pleno, donde votan todos los grupos; la Junta de Gobierno, donde el equipo de gobierno aprueba el día a día; y las normas que salen de ellos.</p>
      </section>
      ${cards}
      <div class="v2-dash">
        <div class="v2-dash-main">
          ${I.actasPleno ? votesPanel(d.sessions, today) : ""}
          ${I.actasPleno ? lastPlenoBlock(d.sessions) : ""}
        </div>
        <div class="v2-dash-side">
          ${plenoCard(pleno)}
          ${I.actasJunta ? juntaPanel(d.junta, today) : ""}
        </div>
      </div>
      <section class="v2-section" aria-labelledby="secciones-title">
        <h2 id="secciones-title">En esta sección</h2>
        ${sections}
      </section>`;

  return layout({
    title: "Quién decide y qué se decide",
    description: `El Pleno, la Junta de Gobierno y la normativa del ${I.ayuntamiento}, en un vistazo.`,
    canonical: `${origin}/ayuntamiento`,
    origin,
    active: "ayuntamiento",
    ogImage: "pleno",
    body
  });
}
