// /pleno and /pleno/<date>: what the Pleno decides and how each group votes, from the
// minutes (src/pleno.ts). All figures are read automatically from the text of each acta;
// every session links to its minutes so any figure can be checked.

import I from "@instancia/instancia";
import { esc, fmt, layout, tile, truncate } from "./pages";
import { governmentHtml, governmentOf } from "./government";
import { partyLabel } from "./parties";
import { puntoAnchor, puntoLabel, type Punto, type Voto } from "./pleno";
import type { Turno } from "./plenoDebate";
import type { SesionPublicada } from "./plenoSync";
import { normasCitadas } from "./normaLinks";
import type { Norma } from "./normativa";

const ELECTIONS = [2015, 2019, 2023, 2027, 2031];
const dayFmt = new Intl.DateTimeFormat("es-ES", { dateStyle: "long", timeZone: "UTC" });
export const day = (iso: string | null) => (iso ? dayFmt.format(new Date(`${iso}T00:00:00Z`)) : "fecha no leída");

// Council term of a date: from the June of an election year to the next one.
function termOf(iso: string | null): string {
  if (!iso) return "?";
  const [y, m] = iso.split("-").map(Number);
  const start = [...ELECTIONS].reverse().find((e) => y > e || (y === e && m >= 6)) ?? ELECTIONS[0];
  return `${start}–${start + 4}`;
}

const seats = (list: Voto[]) => list.reduce((s, v) => s + v.concejales, 0);
const decided = (p: Punto) => p.resultado === "aprobado" || p.resultado === "rechazado";
const resultLabel = { aprobado: "Aprobado", rechazado: "Rechazado", enterado: "Información", retirado: "Retirado" } as const;

function positionOf(p: Punto, group: string): "favor" | "contra" | "abstencion" | null {
  if (p.aFavor.some((v) => v.grupo === group)) return "favor";
  if (p.enContra.some((v) => v.grupo === group)) return "contra";
  if (p.abstencion.some((v) => v.grupo === group)) return "abstencion";
  return null;
}

// /pleno/<date>, or /pleno/<date>-<numero> when two sessions share a date.
// Summer time in Spain: from the last Sunday of March to the last Sunday of October.
function madridOffset(iso: string): string {
  const y = Number(iso.slice(0, 4));
  const lastSunday = (m: number) => {
    const d = new Date(Date.UTC(y, m + 1, 0));
    return new Date(Date.UTC(y, m, d.getUTCDate() - d.getUTCDay())).toISOString().slice(0, 10);
  };
  return iso >= lastSunday(2) && iso < lastSunday(9) ? "02:00" : "01:00";
}

// What was decided, for search results: how many items and the first matters debated.
function sessionDescription(s: SesionPublicada): string {
  const matters = s.puntos.filter((p) => p.tipo !== "acta" && p.tipo !== "ruegos" && p.tipo !== "dacion");
  const first = matters.slice(0, 3).map((p) => p.titulo.replace(/\.$/, "")).join("; ");
  const kind = s.tipo === "extraordinaria" ? "extraordinario" : s.tipo === "urgente" ? "urgente" : s.tipo === "ordinaria" ? "ordinario" : "";
  return `Pleno ${kind} del ${I.ayuntamiento} del ${day(s.fecha)}: ${s.puntos.length} ${s.puntos.length === 1 ? "punto" : "puntos"}, con sus votaciones por grupo${first ? `. ${matters.length > 3 ? "Entre otros asuntos" : matters.length === 1 ? "Asunto" : "Asuntos"}: ${first}` : ""}.`.replace("Pleno  del", "Pleno del");
}

export function sessionHref(s: SesionPublicada, all: SesionPublicada[]): string {
  return `/pleno/${s.fecha}${all.filter((x) => x.fecha === s.fecha).length > 1 ? `-${s.numero ?? s.id.slice(0, 8)}` : ""}`;
}

const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)} %` : "—");

export function renderPlenoPage(origin: string, sessions: SesionPublicada[]): string {
  const list = [...sessions].sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? ""));
  const items = list.flatMap((s) => s.puntos.map((p) => ({ s, p })));
  const voted = items.filter(({ p }) => decided(p) && (p.unanimidad || p.aFavor.length));
  const unanimous = voted.filter(({ p }) => p.unanimidad).length;
  const motions = items.filter(({ p }) => p.tipo === "mocion");
  const governing = list.map((s) => s.presidente && Object.entries(s.grupos).find(([, l]) => l.includes(s.presidente!))?.[0]).find(Boolean) ?? "PSOE";
  const terms = [...new Set(list.map((s) => termOf(s.fecha)))].sort().reverse();
  const groups = [...new Set(items.flatMap(({ p }) => [...p.aFavor, ...p.enContra, ...p.abstencion].map((v) => v.grupo)))];

  // Motions by group and term.
  const motionRows = terms
    .flatMap((term) => {
      const inTerm = motions.filter(({ s }) => termOf(s.fecha) === term);
      const by = [...new Set(inTerm.map(({ p }) => p.proponente ?? "Sin identificar"))];
      return by.map((g) => {
        const own = inTerm.filter(({ p }) => (p.proponente ?? "Sin identificar") === g);
        const ok = own.filter(({ p }) => p.resultado === "aprobado").length;
        const ko = own.filter(({ p }) => p.resultado === "rechazado").length;
        // Each count opens the list behind it (/pleno/mociones).
        const link = (n: number, resultado?: MotionFilter["resultado"]) => (n ? `<a href="${esc(motionsHref({ mandato: term, grupo: g, resultado }))}">${n}</a>` : "0");
        return `<tr><td>${term}</td><th scope="row">${partyLabel(g)}</th><td>${link(own.length)}</td><td>${link(ok, "aprobado")}</td><td>${link(ko, "rechazado")}</td><td>${pct(ok, ok + ko)}</td></tr>`;
      });
    })
    .join("");

  // Questions and requests by group and term.
  const qRows = terms
    .flatMap((term) => {
      const inTerm = list.filter((s) => termOf(s.fecha) === term);
      const ordinary = inTerm.filter((s) => s.tipo === "ordinaria").length;
      const qs = inTerm.flatMap((s) => s.intervenciones);
      const by = [...new Set(qs.map((q) => q.grupo ?? "?"))].sort((a, b) => qs.filter((q) => q.grupo === b).length - qs.filter((q) => q.grupo === a).length);
      return by.map((g) => {
        const own = qs.filter((q) => (q.grupo ?? "?") === g);
        return `<tr><td>${term}</td><th scope="row">${partyLabel(g)}</th><td>${own.filter((q) => q.tipo === "pregunta").length}</td><td>${own.filter((q) => q.tipo === "ruego").length}</td><td>${own.filter((q) => q.reiterada).length}</td><td>${ordinary}</td></tr>`;
      });
    })
    .join("");

  // How each group votes on decided items, and how often it votes like the governing group.
  const voteRows = groups
    .map((g) => {
      const mine = voted.filter(({ p }) => positionOf(p, g));
      if (mine.length < 3) return "";
      const favor = mine.filter(({ p }) => positionOf(p, g) === "favor").length;
      const contra = mine.filter(({ p }) => positionOf(p, g) === "contra").length;
      const abst = mine.filter(({ p }) => positionOf(p, g) === "abstencion").length;
      const same = g === governing ? null : mine.filter(({ p }) => positionOf(p, governing) && positionOf(p, governing) === positionOf(p, g)).length;
      const both = mine.filter(({ p }) => positionOf(p, governing)).length;
      return `<tr><th scope="row">${partyLabel(g)}</th><td>${mine.length}</td><td>${pct(favor, mine.length)}</td><td>${pct(abst, mine.length)}</td><td>${pct(contra, mine.length)}</td><td>${same === null ? "—" : pct(same, both)}</td></tr>`;
    })
    .join("");

  const withCount = list.filter((s) => s.asistencia);
  const attendance = withCount.length ? withCount.reduce((s, x) => s + x.asistencia!.presentes / x.asistencia!.total, 0) / withCount.length : 0;

  const sessionRows = list
    .map((s) => {
      const ok = s.puntos.filter((p) => p.resultado === "aprobado").length;
      return `<tr><td><a href="${sessionHref(s, list)}">${esc(day(s.fecha))}</a></td><td>${esc(s.tipo ?? "—")}</td><td>${s.puntos.length}</td><td>${ok}</td><td>${s.intervenciones.length}</td><td>${s.asistencia ? `${s.asistencia.presentes}/${s.asistencia.total}` : "—"}</td></tr>`;
    })
    .join("");

  const first = list[list.length - 1]?.fecha;
  const body = `
      <section class="intro">
        <p class="eyebrow">Pleno municipal · actas desde ${esc(day(first ?? null))}</p>
        <h1>Qué decide el Pleno y cómo vota cada grupo</h1>
        <p class="lede">Cada sesión del Pleno, sus acuerdos, la votación de cada grupo y los ruegos y preguntas de la oposición, leídos de las actas que el Ayuntamiento publica en su portal de transparencia.</p>
        <nav class="year-nav" aria-label="El Pleno de cada año">${[...new Set(list.map((s) => s.fecha?.slice(0, 4)).filter(Boolean))].sort().map((y) => `<a href="/${y}#y-pleno">${y}</a>`).join("")}</nav>
        <div class="tiles">
          ${tile(fmt(list.length), "sesiones con acta legible")}
          ${tile(fmt(voted.length), "acuerdos votados", undefined, `${pct(unanimous, voted.length)} por unanimidad`)}
          ${tile(fmt(motions.length), "mociones de los grupos", undefined, `${motions.filter(({ p }) => p.resultado === "aprobado").length} aprobadas`)}
          ${tile(fmt(list.reduce((s, x) => s + x.intervenciones.length, 0)), "ruegos y preguntas de la oposición")}
        </div>
        <p><a href="/pleno/temas">De qué se habla en el Pleno</a>: los temas de cada grupo en el último año, intervención por intervención.</p>
        <p class="note"><strong>Lectura automática:</strong> las cifras salen del texto de cada acta con reglas fijas, sin IA, y pueden contener errores (actas escaneadas o con formatos distintos). Cada sesión enlaza a su acta para comprobarlo. Las actas en vídeo y las escaneadas no se pueden leer.</p>
      </section>

      <section class="panel" aria-labelledby="pl-mociones">
        <h2 id="pl-mociones">Mociones por grupo</h2>
        <p>Propuestas que cada grupo lleva al Pleno y cuántas salen adelante. El grupo de gobierno (${partyLabel(governing)}) tiene mayoría absoluta, así que una moción de la oposición solo prospera si la apoya o se abstiene. Cada cifra abre su lista; <a href="/pleno/mociones">todas las mociones</a>, con lo que votó cada grupo.</p>
        <div class="table-scroll" tabindex="0" role="region" aria-label="Tabla de mociones por grupo"><table class="budget-table data-table pleno-table">
          <thead><tr><th scope="col">Mandato</th><th scope="col">Grupo</th><th scope="col">Mociones</th><th scope="col">Aprobadas</th><th scope="col">Rechazadas</th><th scope="col">Éxito</th></tr></thead>
          <tbody>${motionRows}</tbody></table></div>
      </section>

      <section class="panel" aria-labelledby="pl-preguntas">
        <h2 id="pl-preguntas">Ruegos y preguntas de la oposición</h2>
        <p>Lo que cada grupo pregunta o pide al gobierno municipal en el último punto de cada pleno ordinario. «Reiteradas» son las que el acta recoge como repetidas de otra sesión: una pista de preguntas sin responder.</p>
        <div class="table-scroll" tabindex="0" role="region" aria-label="Tabla de ruegos y preguntas"><table class="budget-table data-table pleno-table">
          <thead><tr><th scope="col">Mandato</th><th scope="col">Grupo</th><th scope="col">Preguntas</th><th scope="col">Ruegos</th><th scope="col">Reiteradas</th><th scope="col">Plenos ordinarios</th></tr></thead>
          <tbody>${qRows}</tbody></table></div>
        <p class="note">Se cuentan las frases del acta en que un concejal de la oposición pregunta o ruega; el acta las resume, así que es una cuenta aproximada. Las respuestas del gobierno no se cuentan.</p>
      </section>

      <section class="panel" aria-labelledby="pl-votos">
        <h2 id="pl-votos">Cómo vota cada grupo</h2>
        <p>En los acuerdos que se votaron, qué hizo cada grupo, y con qué frecuencia votó lo mismo que el grupo de gobierno.</p>
        <div class="table-scroll" tabindex="0" role="region" aria-label="Tabla de votaciones por grupo"><table class="budget-table data-table pleno-table">
          <thead><tr><th scope="col">Grupo</th><th scope="col">Votaciones</th><th scope="col">A favor</th><th scope="col">Abstención</th><th scope="col">En contra</th><th scope="col">Igual que ${esc(governing)}</th></tr></thead>
          <tbody>${voteRows}</tbody></table></div>
        ${withCount.length ? `<p class="note">Asistencia media: ${pct(attendance, 1)} de los concejales, en las ${withCount.length} sesiones cuya acta indica cuántos asistieron.</p>` : ""}
      </section>

      <section class="panel" aria-labelledby="pl-sesiones">
        <h2 id="pl-sesiones">Sesiones</h2>
        <div class="table-scroll" tabindex="0" role="region" aria-label="Tabla de sesiones"><table class="budget-table data-table pleno-table">
          <thead><tr><th scope="col">Fecha</th><th scope="col">Tipo</th><th scope="col">Puntos</th><th scope="col">Aprobados</th><th scope="col">Ruegos y preguntas</th><th scope="col">Asistencia</th></tr></thead>
          <tbody>${sessionRows}</tbody></table></div>
      </section>`;
  return layout({
    title: "Pleno",
    description: "Acuerdos del Pleno, votaciones de cada grupo, mociones y ruegos y preguntas de la oposición, leídos de las actas.",
    canonical: `${origin}/pleno`,
    origin,
    active: "pleno",
    body
  });
}

// --- /pleno/mociones: every motion, filtered by term, group and result -------------------
export type MotionFilter = { mandato?: string | null; grupo?: string | null; resultado?: "aprobado" | "rechazado" | null };
const NO_GROUP = "Sin identificar";

export function motionsHref(f: MotionFilter): string {
  const q = new URLSearchParams();
  if (f.mandato) q.set("mandato", f.mandato.replace("–", "-"));
  if (f.grupo) q.set("grupo", f.grupo);
  if (f.resultado) q.set("resultado", f.resultado);
  const s = q.toString();
  return `/pleno/mociones${s ? `?${s}` : ""}`;
}

export function renderMotionsPage(origin: string, sessions: SesionPublicada[], params: URLSearchParams): string {
  const list = [...sessions].sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? ""));
  const all = list.flatMap((s) => s.puntos.filter((p) => p.tipo === "mocion").map((p) => ({ s, p, term: termOf(s.fecha), grupo: p.proponente ?? NO_GROUP })));
  const terms = [...new Set(all.map((m) => m.term))].sort().reverse();
  // Unknown values are ignored, so a stale or mistyped link still shows a list.
  const mandato = terms.find((t) => t === params.get("mandato")?.replace("-", "–")) ?? null;
  const inTerm = all.filter((m) => !mandato || m.term === mandato);
  const groups = [...new Set(inTerm.map((m) => m.grupo))].sort((a, b) => inTerm.filter((m) => m.grupo === b).length - inTerm.filter((m) => m.grupo === a).length);
  const grupo = groups.find((g) => g === params.get("grupo")) ?? null;
  const r = params.get("resultado");
  const resultado = r === "aprobado" || r === "rechazado" ? r : null;
  const ofGroup = inTerm.filter((m) => !grupo || m.grupo === grupo);
  const shown = ofGroup.filter((m) => !resultado || m.p.resultado === resultado);
  const f: MotionFilter = { mandato, grupo, resultado };

  const pill = (label: string, next: MotionFilter, current: boolean) => `<a href="${esc(motionsHref(next))}"${current ? ' aria-current="page"' : ""}>${label}</a>`;
  const filters = `
        <nav class="year-nav" aria-label="Mandato">${pill("Todos los mandatos", { ...f, mandato: null, grupo: null }, !mandato)}${terms.map((t) => pill(t, { ...f, mandato: t, grupo: null }, t === mandato)).join("")}</nav>
        <nav class="year-nav" aria-label="Grupo">${pill("Todos los grupos", { ...f, grupo: null }, !grupo)}${groups.map((g) => pill(`${esc(g)} (${inTerm.filter((m) => m.grupo === g).length})`, { ...f, grupo: g }, g === grupo)).join("")}</nav>
        <nav class="year-nav" aria-label="Resultado">${pill(`Todas (${ofGroup.length})`, { ...f, resultado: null }, !resultado)}${pill(`Aprobadas (${ofGroup.filter((m) => m.p.resultado === "aprobado").length})`, { ...f, resultado: "aprobado" }, resultado === "aprobado")}${pill(`Rechazadas (${ofGroup.filter((m) => m.p.resultado === "rechazado").length})`, { ...f, resultado: "rechazado" }, resultado === "rechazado")}</nav>`;

  const rows = shown
    .map(({ s, p, grupo: g }) => `<tr><td data-sort="${esc(s.fecha ?? "")}"><a href="${sessionHref(s, list)}#${puntoAnchor(p)}">${esc(day(s.fecha))}</a></td><td>${g === NO_GROUP ? g : partyLabel(g)}</td><th scope="row">${esc(p.titulo)}</th><td>${p.resultado ? resultLabel[p.resultado] : "—"}${p.urgenciaRechazada ? " (no se admitió la urgencia)" : ""}${p.unanimidad ? " (unanimidad)" : ""}</td><td>${p.unanimidad ? "Todos" : votesCell(p.aFavor)}</td><td>${votesCell(p.abstencion)}</td><td>${votesCell(p.enContra)}</td></tr>`)
    .join("");
  // "Mociones de Vox rechazadas en el mandato 2023–2027": group, result, term.
  const what = [grupo ? (grupo === NO_GROUP ? "sin grupo identificado" : `de ${grupo}`) : "", resultado === "aprobado" ? "aprobadas" : resultado === "rechazado" ? "rechazadas" : "", mandato ? `en el mandato ${mandato}` : ""].filter(Boolean).join(" ");
  const title = `Mociones${what ? ` ${what}` : " del Pleno"}`;

  const body = `
      <section class="intro">
        <p class="eyebrow"><a href="/pleno">Pleno municipal</a> · mociones</p>
        <h1>${esc(title)}</h1>
        <p class="lede">Cada moción que un grupo llevó al Pleno, si salió adelante y qué votó cada grupo. La fecha abre el punto en el acta de su sesión.</p>
        ${filters}
      </section>

      <section class="panel" aria-label="Lista de mociones">
        ${
          shown.length
            ? `<div class="table-scroll" tabindex="0" role="region" aria-label="${esc(title)}"><table class="budget-table data-table pleno-table">
          <thead><tr><th scope="col">Fecha</th><th scope="col">Grupo</th><th scope="col">Moción</th><th scope="col">Resultado</th><th scope="col">A favor</th><th scope="col">Abstención</th><th scope="col">En contra</th></tr></thead>
          <tbody>${rows}</tbody></table></div>`
            : "<p>No hay mociones con estos filtros.</p>"
        }
        <p class="note"><strong>Lectura automática:</strong> el grupo que propone y los votos salen del texto de cada acta con reglas fijas, sin IA, y pueden contener errores. «Sin identificar»: el acta no dice qué grupo la presentó de forma que se pueda leer.</p>
      </section>`;
  return layout({
    title,
    description: `${title}: cada moción con su resultado y el voto de cada grupo, leído de las actas.`,
    canonical: `${origin}${motionsHref(f)}`,
    origin,
    active: "pleno",
    body
  });
}

// An item with several votes (each minute approved apart): one row per vote, under the item.
function separateVotes(p: Punto): string {
  return (p.votaciones ?? [])
    .map((v, i) => `<tr class="voto-separado"><td></td><th scope="row">Votación ${i + 1}${v.asunto ? `: ${esc(v.asunto)}` : ""}</th><td>${v.resultado ? resultLabel[v.resultado] : "—"}${v.unanimidad ? " (unanimidad)" : ""}</td><td>${v.unanimidad ? "Todos" : votesCell(v.aFavor)}</td><td>${votesCell(v.abstencion)}</td><td>${votesCell(v.enContra)}</td></tr>`)
    .join("");
}

function votesCell(list: Voto[]): string {
  return list.length ? list.map((v) => `${partyLabel(v.grupo)} (${v.concejales})`).join(", ") : "—";
}

// Who is speaking in a turn: the councillor and their group, or the office.
function speaker(t: Turno, presidente: string | null): string {
  if (t.rol === "secretaría") return "Secretaría";
  const name = t.concejal ?? (t.rol === "alcaldía" ? presidente : null);
  const office = t.rol === "alcaldía" ? "Alcaldía" : null;
  return [office, name ? `<strong>${esc(name)}</strong>` : "", t.grupo ? partyLabel(t.grupo) : ""].filter(Boolean).join(" · ");
}

function turnList(turnos: Turno[], presidente: string | null): string {
  return `<ul class="question-list debate-list">${turnos.map((t) => `<li><span class="ref">${speaker(t, presidente)}${t.presenta ? " · presenta el punto" : ""}</span><br />${esc(t.texto)}</li>`).join("")}</ul>`;
}

// "PSOE, IU y Vox": the groups that spoke, in order of first turn.
function whoSpoke(turnos: Turno[]): string {
  const groups = [...new Set(turnos.filter((t) => t.rol !== "secretaría").map((t) => t.grupo).filter((g): g is string => Boolean(g)))];
  return groups.length > 1 ? `${groups.slice(0, -1).join(", ")} y ${groups.at(-1)}` : groups[0] ?? "";
}

// The same numbered matter ("RECONOCIMIENTO EXTRAJUDICIAL DE CRÉDITO N.º 1/2021") in another
// session: said on both, since it can be a matter brought twice or two matters the council
// numbered alike (in 2021 two different debt recognitions were both "1/2021": 5 February,
// 16 invoices; 31 March, one). The minutes are the reference.
const numbered = (t: string) => {
  const n = t.match(/\b(?:n\.?\s*[º°o]\.?\s*)?(\d{1,4}\/20\d{2})\b/i)?.[1];
  const head = t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/^aprobacion,?\s*(?:si procede,?)?\s*(?:del?\s+)?/, "").replace(/[^a-z ]+/g, " ").trim().split(/\s+/).slice(0, 3).join(" ");
  return n ? `${head}|${n}` : null;
};
export function sameMatterElsewhere(s: SesionPublicada, p: Punto, all: SesionPublicada[]): { s: SesionPublicada; p: Punto }[] {
  const key = numbered(p.titulo);
  if (!key) return [];
  return all.filter((o) => o.id !== s.id).flatMap((o) => o.puntos.filter((q) => numbered(q.titulo) === key).map((q) => ({ s: o, p: q })));
}

export function renderSessionPage(origin: string, s: SesionPublicada, path: string, normas: Norma[] = [], all: SesionPublicada[] = []): string {
  const debate = new Map<string, Turno[]>();
  for (const t of s.turnos ?? []) debate.set(t.punto, [...(debate.get(t.punto) ?? []), t]);
  const spoken = (p: Punto) => (debate.get(puntoLabel(p)) ?? []).filter((t) => t.rol !== "secretaría");
  const rows = s.puntos
    .map(
      (p) => `<tr id="${puntoAnchor(p)}"><td>${puntoLabel(p)}</td><th scope="row">${esc(p.titulo)}${p.proponente ? ` <span class="ref">${esc(p.proponente)}</span>` : ""}${p.expedientes?.length ? ` <span class="ref">exp. ${p.expedientes.map(esc).join(", ")}</span>` : ""}${sameMatterElsewhere(s, p, all).map((o) => ` <span class="ref">Un punto con el mismo título y número se trató también en el <a href="${sessionHref(o.s, all)}#${puntoAnchor(o.p)}">Pleno del ${esc(day(o.s.fecha))}</a>: compruébalo en las actas</span>`).join("")}${normasCitadas(p.titulo, normas).map((n) => ` <a class="ref" href="/normativa/${esc(n.slug)}">Texto: ${esc(n.titulo.length > 60 ? `${n.titulo.slice(0, n.titulo.lastIndexOf(" ", 58))}…` : n.titulo)}</a>`).join("")}${p.tipo !== "ruegos" && spoken(p).length ? ` <a class="ref" href="#debate-${puntoAnchor(p)}">Debate (${spoken(p).length})</a>` : ""}</th><td>${p.resultado ? resultLabel[p.resultado] : "—"}${p.urgenciaRechazada ? " (no se admitió la urgencia)" : ""}${p.unanimidad ? " (unanimidad)" : ""}${p.votaciones ? ` (${p.votaciones.length} votaciones)` : ""}</td><td>${p.unanimidad ? "Todos" : votesCell(p.aFavor)}</td><td>${votesCell(p.abstencion)}</td><td>${votesCell(p.enContra)}</td></tr>${separateVotes(p)}`
    )
    .join("");
  const questions = s.intervenciones
    .map((q) => `<li><strong>${esc(q.concejal)}</strong> <span class="ref">${partyLabel(q.grupo)} · ${q.tipo}${q.reiterada ? " · reiterada" : ""}</span><br />${esc(q.texto)}</li>`)
    .join("");
  // The debate on each item, folded: the table stays the summary.
  const debated = s.puntos.filter((p) => p.tipo !== "ruegos" && spoken(p).length);
  const debateHtml = debated.length
    ? `<section class="panel" aria-labelledby="se-debate"><h2 id="se-debate">El debate, punto por punto</h2>
        <p class="muted">Lo que dijo cada grupo en cada punto, tal como lo resume el acta.</p>
        ${debated
          .map((p) => {
            const list = debate.get(puntoLabel(p)) ?? [];
            return `<div id="debate-${puntoAnchor(p)}" class="debate-item"><details><summary><strong>${puntoLabel(p)}.</strong> ${esc(truncate(p.titulo, 120))} <span class="muted">· ${spoken(p).length} ${spoken(p).length === 1 ? "intervención" : "intervenciones"}${whoSpoke(list) ? `: ${esc(whoSpoke(list))}` : ""}</span></summary>${turnList(list, s.presidente)}<p><a href="#${puntoAnchor(p)}">Ver la votación</a></p></details></div>`;
          })
          .join("")}
        <p class="note">Resumen de la Secretaría del Ayuntamiento, no transcripción literal; leído automáticamente del acta.</p>
      </section>`
    : "";
  const ruegos = debate.get("ruegos") ?? [];
  const copy = s.copia ? `/archivo/${s.copia.replace(/^documentos\//, "")}` : null;
  const body = `
      <nav class="crumbs" aria-label="Ruta"><a href="/pleno">Pleno</a> <span aria-hidden="true">›</span> ${esc(day(s.fecha))}</nav>
      <section class="intro">
        <p class="eyebrow">Sesión ${esc(s.tipo ?? "")}${s.numero ? ` · acta ${esc(s.numero)}` : ""}</p>
        <h1>Pleno del ${esc(day(s.fecha))}</h1>
        <p class="lede">${s.asistencia ? `Asistieron ${s.asistencia.presentes} de ${s.asistencia.total} concejales. ` : ""}${s.horario ? `De ${esc(s.horario.inicio)} a ${esc(s.horario.fin)}. ` : ""}${s.fecha && governmentOf(Number(s.fecha.slice(0, 4))) ? `Alcaldía: ${governmentHtml(Number(s.fecha.slice(0, 4)))}.` : ""}</p>
        <div class="actions">
          <a class="button" href="${esc(s.enlace)}" rel="noopener noreferrer">Acta oficial</a>
          ${copy ? `<a class="button secondary" href="${esc(copy)}">Copia archivada</a>` : ""}
        </div>
      </section>
      <section class="panel" aria-labelledby="se-puntos">
        <h2 id="se-puntos">Orden del día y votaciones</h2>
        <div class="table-scroll" tabindex="0" role="region" aria-label="Tabla de puntos y votaciones"><table class="budget-table data-table pleno-table">
          <thead><tr><th scope="col">Nº</th><th scope="col">Asunto</th><th scope="col">Resultado</th><th scope="col">A favor</th><th scope="col">Abstención</th><th scope="col">En contra</th></tr></thead>
          <tbody>${rows}</tbody></table></div>
        <p class="note">Leído automáticamente del acta; si algo no cuadra, el acta oficial es la referencia.</p>
      </section>
      ${debateHtml}
      ${questions || ruegos.length ? `<section class="panel" aria-labelledby="se-preguntas"><h2 id="se-preguntas">Ruegos y preguntas</h2>${questions ? `<ul class="question-list">${questions}</ul>` : ""}${ruegos.length ? `<details class="debate-item"><summary>Todo lo que se dijo en este turno <span class="muted">· ${ruegos.length} ${ruegos.length === 1 ? "intervención" : "intervenciones"}, con las respuestas del gobierno</span></summary>${turnList(ruegos, s.presidente)}</details>` : ""}</section>` : ""}`;
  return layout({
    title: `Pleno del ${day(s.fecha)}`,
    description: sessionDescription(s),
    canonical: `${origin}${path}`,
    origin,
    active: "pleno",
    ogType: "article",
    publishedIso: s.fecha,
    // A public session of the council: an event at the town hall.
    jsonLd: s.fecha
      ? {
          "@context": "https://schema.org",
          "@type": "Event",
          name: `Pleno del ${I.ayuntamiento} del ${day(s.fecha)}`,
          description: sessionDescription(s),
          startDate: /^\d{1,2}:\d{2}$/.test(s.horario?.inicio ?? "") ? `${s.fecha}T${s.horario!.inicio.padStart(5, "0")}:00+${madridOffset(s.fecha)}` : s.fecha,
          ...(/^\d{1,2}:\d{2}$/.test(s.horario?.fin ?? "") && /^\d{1,2}:\d{2}$/.test(s.horario?.inicio ?? "") ? { endDate: `${s.fecha}T${s.horario!.fin.padStart(5, "0")}:00+${madridOffset(s.fecha)}` } : {}),
          eventStatus: "https://schema.org/EventScheduled",
          eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
          location: { "@type": "Place", name: `Casa Consistorial, ${I.ayuntamiento}`, address: { "@type": "PostalAddress", addressLocality: I.municipio, addressRegion: I.provincia, addressCountry: "ES" } },
          organizer: { "@type": "GovernmentOrganization", name: I.ayuntamiento },
          url: `${origin}${path}`
        }
      : undefined,
    body
  });
}
