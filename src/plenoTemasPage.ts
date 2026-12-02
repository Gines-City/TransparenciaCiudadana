// /pleno/temas: what each group talks about in the Pleno. Every turn of the debate counts once
// under the topics of its item; every turn of "ruegos y preguntas" under its own topics
// (src/plenoTemas.ts). Procedure ("trámites") is left out: it says nothing about priorities.

import { hbars } from "./charts";
import { esc, fmt, layout, truncate } from "./pages";
import { partyLabel } from "./parties";
import { puntoAnchor, puntoLabel, type Punto } from "./pleno";
import { day, sessionHref } from "./plenoPages";
import type { Turno } from "./plenoDebate";
import type { SesionPublicada } from "./plenoSync";
import { itemKey, TEMAS, TEMAS_MODEL, turnKey, type Tema, type TemasGuardados } from "./plenoTemas";

type Mention = { s: SesionPublicada; t: Turno; p: Punto | null; temas: Tema[]; who: string };

const who = (t: Turno) => (t.rol === "alcaldía" ? "Alcaldía" : t.grupo ?? "");
const whoLabel = (g: string) => (g === "Alcaldía" ? "Alcaldía" : partyLabel(g));

async function mentions(sessions: SesionPublicada[], stored: TemasGuardados): Promise<{ list: Mention[]; unclassified: number }> {
  const list: Mention[] = [];
  let unclassified = 0;
  for (const s of sessions) {
    const byLabel = new Map(s.puntos.map((p) => [puntoLabel(p), p]));
    const itemTopics = new Map<string, Tema[] | undefined>();
    for (const p of s.puntos) itemTopics.set(puntoLabel(p), stored.temas[await itemKey(p)]);
    for (const t of s.turnos ?? []) {
      if (t.rol === "secretaría" || !who(t)) continue;
      const p = t.punto === "ruegos" ? null : byLabel.get(t.punto) ?? null;
      const temas = p ? itemTopics.get(t.punto) : t.punto === "ruegos" ? stored.temas[await turnKey(t)] : undefined;
      if (!temas) { unclassified++; continue; }
      const real = temas.filter((x) => x !== "tramite");
      if (real.length) list.push({ s, t, p, temas: real, who: who(t) });
    }
  }
  return { list, unclassified };
}

const plural = (n: number, one: string, many: string) => `${fmt(n)} ${n === 1 ? one : many}`;

// Council terms: from the June of an election year (as termOf in plenoPages).
const ELECTIONS = [2015, 2019, 2023, 2027, 2031];
const termStart = (y: number) => `${y}-06-01`;

// period: null for the last twelve months, or a term as "2023-2027". Null when unknown.
export async function renderTemasPage(origin: string, all: SesionPublicada[], stored: TemasGuardados, period: string | null = null): Promise<string | null> {
  const dated = all.filter((s) => s.fecha).sort((a, b) => b.fecha!.localeCompare(a.fecha!));
  const last = dated[0]?.fecha ?? new Date().toISOString().slice(0, 10);
  const terms = ELECTIONS.filter((y) => dated.some((s) => s.fecha! >= termStart(y) && s.fecha! < termStart(y + 4))).map((y) => `${y}-${y + 4}`).reverse();
  if (period && !terms.includes(period)) return null;
  const [from, to] = period ? [termStart(Number(period.slice(0, 4))), termStart(Number(period.slice(5)))] : [`${Number(last.slice(0, 4)) - 1}${last.slice(4)}`, "9999"];
  const recent = dated.filter((s) => s.fecha! > from && s.fecha! < to);
  const { list, unclassified } = await mentions(recent, stored);
  const since = recent.at(-1)?.fecha ?? from;
  // The governing group: the mayor's, as the parser gives it to the mayor's turns.
  const governing = new Map(recent.map((s) => [s.id, (s.turnos ?? []).find((t) => t.rol === "alcaldía")?.grupo ?? null]));

  const groups = [...new Set(list.map((m) => m.who))].sort((a, b) => (a === "Alcaldía" ? 1 : b === "Alcaldía" ? -1 : list.filter((m) => m.who === b).length - list.filter((m) => m.who === a).length));
  const topicsOf = (own: Mention[]) => {
    const count = new Map<Tema, number>();
    for (const m of own) for (const t of m.temas) count.set(t, (count.get(t) ?? 0) + 1);
    return [...count].sort((a, b) => b[1] - a[1]);
  };

  // What a group brings to the Pleno: its motions (one each) and its turns in "ruegos y
  // preguntas" (opposition only: the government's are answers). The government: the
  // items on the agenda that are not motions, by their own topics.
  const keys = new Map<Punto, string>();
  for (const sess of recent) for (const p of sess.puntos) keys.set(p, await itemKey(p));
  const initiatives = new Map<string, Tema[][]>();
  const add = (g: string, temas: Tema[]) => initiatives.set(g, [...(initiatives.get(g) ?? []), temas]);
  for (const sess of recent)
    for (const p of sess.puntos) {
      const temas = (stored.temas[keys.get(p)!] ?? []).filter((t) => t !== "tramite");
      if (!temas.length) continue;
      if (p.tipo === "mocion" && p.proponente) add(p.proponente, temas);
      else if (p.tipo !== "mocion" && p.tipo !== "dacion" && p.tipo !== "acta" && p.tipo !== "ruegos") add("Gobierno", temas);
    }
  for (const m of list) if (!m.p && m.t.rol === "concejal" && m.who !== governing.get(m.s.id)) add(m.who, m.temas);
  const counted = (rows: Tema[][]) => topicsOf(rows.map((temas) => ({ temas }) as Mention));
  const order = [...initiatives.keys()].sort((a, b) => (a === "Gobierno" ? 1 : b === "Gobierno" ? -1 : initiatives.get(b)!.length - initiatives.get(a)!.length));
  const chartOf = (g: string, rows: Tema[][], unit: [string, string]) => {
    const topics = counted(rows);
    const title = g === "Gobierno" ? "Gobierno municipal: sus propuestas por tema" : `${g}: lo que trae al Pleno, por tema`;
    return hbars(
      title,
      topics.slice(0, 8).map(([t, n]) => ({ label: TEMAS[t], value: n, tip: `${g === "Gobierno" ? "Gobierno" : g}: ${plural(n, unit[0], unit[1])} sobre ${TEMAS[t].toLowerCase()}` })),
      {
        format: fmt,
        table: `<details class="chart-table"><summary>Ver datos</summary><div class="table-scroll" tabindex="0" role="region" aria-label="${esc(title)}: datos"><table><caption class="sr-only">${esc(title)}</caption><thead><tr><th scope="col">Tema</th><th scope="col">${esc(unit[1][0].toUpperCase() + unit[1].slice(1))}</th></tr></thead><tbody>${topics
          .map(([t, n]) => `<tr><td>${esc(TEMAS[t])}</td><td>${fmt(n)}</td></tr>`)
          .join("")}</tbody></table></div></details>`
      }
    );
  };
  const debateLine = (g: string) => {
    const rows = topicsOf(list.filter((m) => m.p && (g === "Gobierno" ? m.who === "Alcaldía" || m.who === governing.get(m.s.id) : m.who === g)));
    return rows.length ? `<p class="note"><strong>En los debates</strong> habla sobre todo de ${rows.slice(0, 4).map(([t, n]) => `${esc(TEMAS[t].toLowerCase())} (${fmt(n)})`).join(", ")}: el orden del día marca de qué se habla, así que se parece en todos los grupos.</p>` : "";
  };
  const cards = order
    .map((g) => {
      const rows = initiatives.get(g)!;
      const id = `tm-${g.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
      const nMotions = recent.flatMap((x) => x.puntos).filter((p) => p.tipo === "mocion" && p.proponente === g && stored.temas[keys.get(p)!]?.some((t) => t !== "tramite")).length;
      const intro =
        g === "Gobierno"
          ? `${plural(rows.length, "propuesta", "propuestas")} del gobierno municipal en el orden del día (sin actas, sorteos ni decretos).`
          : `${[nMotions ? plural(nMotions, "moción", "mociones") : "", rows.length - nMotions ? `${plural(rows.length - nMotions, "turno", "turnos")} de ruegos y preguntas` : ""].filter(Boolean).join(" y ")}.`.replace(/^./, (c) => c.toUpperCase());
      return `<section class="panel" aria-labelledby="${id}">
        <h2 id="${id}">${g === "Gobierno" ? "Gobierno municipal" : whoLabel(g)}</h2>
        <p>${intro}</p>
        ${chartOf(g, rows, g === "Gobierno" ? ["propuesta", "propuestas"] : ["iniciativa", "iniciativas"])}
        ${debateLine(g)}
      </section>`;
    })
    .join("");

  // The evidence: for each topic, the items and questions, newest first.
  const allTopics = topicsOf(list);
  const evidence = allTopics
    .map(([tema, n]) => {
      const own = list.filter((m) => m.temas.includes(tema));
      const by = [...new Set(own.map((m) => m.who))].map((g) => `${g} ${own.filter((m) => m.who === g).length}`).join(", ");
      const entries = new Map<string, string>();
      for (const m of own) {
        const href = sessionHref(m.s, all);
        if (m.p) {
          const key = `${m.s.id}|${puntoLabel(m.p)}`;
          if (entries.has(key)) continue;
          const speakers = [...new Set(own.filter((x) => x.s === m.s && x.p === m.p).map((x) => x.who))].join(", ");
          entries.set(key, `<li><a href="${href}#debate-${puntoAnchor(m.p)}">${esc(day(m.s.fecha))}</a> · ${esc(truncate(m.p.titulo, 140))} <span class="muted">· hablan ${esc(speakers)}</span></li>`);
        } else {
          entries.set(`${m.s.id}|${entries.size}`, `<li><a href="${href}#se-preguntas">${esc(day(m.s.fecha))}</a> · <span class="muted">Ruegos y preguntas, ${esc(m.who)}:</span> ${esc(truncate(m.t.texto, 180))}</li>`);
        }
      }
      return `<details class="debate-item"><summary><strong>${esc(TEMAS[tema])}</strong> <span class="muted">· ${plural(n, "intervención", "intervenciones")}: ${esc(by)}</span></summary><ul class="question-list debate-list">${[...entries.values()].join("")}</ul></details>`;
    })
    .join("");

  const body = `
      <nav class="crumbs" aria-label="Ruta"><a href="/pleno">Pleno</a> <span aria-hidden="true">›</span> De qué se habla</nav>
      <section class="intro">
        <p class="eyebrow">Pleno · ${period ? `mandato ${period.replace("-", "–")}` : "último año"}</p>
        <h1>De qué se habla en el Pleno</h1>
        <p class="lede">Los temas que cada grupo lleva al Pleno con sus mociones y sus ruegos y preguntas, y los del gobierno municipal con sus propuestas. Del ${esc(day(since))} al ${esc(day(recent[0]?.fecha ?? last))}: ${plural(recent.length, "sesión", "sesiones")}.</p>
        <nav class="year-nav" aria-label="Periodo"><a href="/pleno/temas"${period ? "" : ' aria-current="page"'}>Último año</a>${terms.map((t) => `<a href="/pleno/temas-${t}"${t === period ? ' aria-current="page"' : ""}>Mandato ${t.replace("-", "–")}</a>`).join("")}</nav>
        <p class="note"><strong>Cómo se cuenta:</strong> cada moción cuenta una vez en su tema (o sus dos temas); cada turno de un grupo en ruegos y preguntas, en el tema de lo que pregunta o pide. El tema lo elige una IA (${esc(TEMAS_MODEL.split("/").pop()!)}, de Workers AI) a partir del título del punto o del texto del ruego, y puede equivocarse: cada tema enlaza abajo a las intervenciones que reúne. Los trámites (actas, sorteos, decretos) no se cuentan. El acta resume lo que se dijo: se cuenta cuántas veces sale un tema, no cuánto tiempo se habla de él.${unclassified ? ` Hay ${plural(unclassified, "intervención", "intervenciones")} aún sin clasificar; se completan en unas horas.` : ""}</p>
      </section>
      ${cards || `<section class="panel"><p>Aún no hay intervenciones clasificadas.</p></section>`}
      ${evidence ? `<section class="panel" aria-labelledby="tm-temas"><h2 id="tm-temas">Todo lo dicho, tema por tema</h2><p>Cada tema con los puntos debatidos y los ruegos y preguntas que reúne, incluidas las respuestas del gobierno, del más reciente al más antiguo. Cada fecha lleva al debate en la página de la sesión.</p>${evidence}</section>` : ""}`;
  return layout({
    title: period ? `De qué se habla en el Pleno, mandato ${period.replace("-", "–")}` : "De qué se habla en el Pleno",
    description: `De qué habla cada grupo en el Pleno ${period ? `del mandato ${period.replace("-", "–")}` : "en el último año"}: los temas de sus mociones y de sus ruegos y preguntas, con enlace a cada debate.`,
    canonical: `${origin}/pleno/temas${period ? `-${period}` : ""}`,
    origin,
    active: "pleno",
    body
  });
}
