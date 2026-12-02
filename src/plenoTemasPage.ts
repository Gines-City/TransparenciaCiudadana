// /pleno/temas: what each group talks about in the Pleno, from the topics and matters that
// src/plenoTemas.ts finds. What a group brings: its motions (one each) and the matters it raises
// in "ruegos y preguntas" (each matter once). The government: its proposals on the agenda. The
// debate on each item counts under the item's topics, apart. Procedure ("trámites") is left out.

import { hbars } from "./charts";
import { esc, fmt, layout, truncate } from "./pages";
import { partyLabel } from "./parties";
import { puntoAnchor, puntoLabel, type Punto } from "./pleno";
import { day, sessionHref } from "./plenoPages";
import type { Turno } from "./plenoDebate";
import type { SesionPublicada } from "./plenoSync";
import { itemKey, TEMAS, TEMAS_MODEL, turnKey, type Tema, type TemasGuardados } from "./plenoTemas";

// A turn in the debate on an item, under the item's topics.
type Mention = { s: SesionPublicada; p: Punto; temas: Tema[]; who: string };
// Something brought to the Pleno: a motion, a proposal of the government, or a matter raised
// (or answered) in "ruegos y preguntas".
type Initiative = { s: SesionPublicada; who: string; temas: Tema[]; label: string; kind: "mocion" | "propuesta" | "ruego" | "respuesta"; p?: Punto };

const who = (t: Turno) => (t.rol === "alcaldía" ? "Alcaldía" : t.grupo ?? "");
const whoLabel = (g: string) => (g === "Gobierno" ? "Gobierno municipal" : partyLabel(g));
const plural = (n: number, one: string, many: string) => `${fmt(n)} ${n === 1 ? one : many}`;
const real = (temas: Tema[]) => temas.filter((t) => t !== "tramite");

// Council terms: from the June of an election year (as termOf in plenoPages).
const ELECTIONS = [2015, 2019, 2023, 2027, 2031];
const termStart = (y: number) => `${y}-06-01`;

function topicsOf(rows: { temas: Tema[] }[]): [Tema, number][] {
  const count = new Map<Tema, number>();
  for (const r of rows) for (const t of r.temas) count.set(t, (count.get(t) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1]);
}

// period: null for the last twelve months, or a term as "2023-2027". Null when unknown.
export async function renderTemasPage(origin: string, all: SesionPublicada[], stored: TemasGuardados, period: string | null = null): Promise<string | null> {
  const dated = all.filter((s) => s.fecha).sort((a, b) => b.fecha!.localeCompare(a.fecha!));
  const last = dated[0]?.fecha ?? new Date().toISOString().slice(0, 10);
  const terms = ELECTIONS.filter((y) => dated.some((s) => s.fecha! >= termStart(y) && s.fecha! < termStart(y + 4))).map((y) => `${y}-${y + 4}`).reverse();
  if (period && !terms.includes(period)) return null;
  const [from, to] = period ? [termStart(Number(period.slice(0, 4))), termStart(Number(period.slice(5)))] : [`${Number(last.slice(0, 4)) - 1}${last.slice(4)}`, "9999"];
  const recent = dated.filter((s) => s.fecha! > from && s.fecha! < to);
  const since = recent.at(-1)?.fecha ?? from;

  const debate: Mention[] = [];
  const initiatives: Initiative[] = [];
  let unclassified = 0;
  for (const s of recent) {
    // The governing group: the mayor's, as the parser gives it to the mayor's turns.
    const governing = (s.turnos ?? []).find((t) => t.rol === "alcaldía")?.grupo ?? null;
    const byLabel = new Map<string, { p: Punto; temas: Tema[] | null }>();
    for (const p of s.puntos) {
      if (p.tipo === "ruegos") continue;
      const c = stored.temas[await itemKey(p)];
      if (!c) unclassified++;
      const temas = c ? real(c.temas) : null;
      byLabel.set(puntoLabel(p), { p, temas });
      if (!temas?.length) continue;
      const label = c!.asuntos[0]?.a ?? truncate(p.titulo, 80);
      if (p.tipo === "mocion" && p.proponente) initiatives.push({ s, who: p.proponente, temas, label, kind: "mocion", p });
      else if (p.tipo !== "mocion" && p.tipo !== "dacion" && p.tipo !== "acta") initiatives.push({ s, who: "Gobierno", temas, label, kind: "propuesta", p });
    }
    for (const t of s.turnos ?? []) {
      if (t.rol === "secretaría" || !who(t)) continue;
      if (t.punto !== "ruegos") {
        const item = byLabel.get(t.punto);
        if (item?.temas?.length) debate.push({ s, p: item.p, temas: item.temas, who: who(t) });
        continue;
      }
      const c = stored.temas[await turnKey(t)];
      if (!c) { unclassified++; continue; }
      const answer = t.rol === "alcaldía" || t.grupo === governing;
      for (const a of c.asuntos) if (a.t !== "tramite") initiatives.push({ s, who: who(t), temas: [a.t], label: a.a, kind: answer ? "respuesta" : "ruego" });
    }
  }

  // What each group brings: its motions and the matters it raises; the government's proposals.
  const brought = (g: string) => initiatives.filter((i) => i.who === g && i.kind !== "respuesta");
  const order = [...new Set(initiatives.filter((i) => i.kind !== "respuesta").map((i) => i.who))].sort((a, b) => (a === "Gobierno" ? 1 : b === "Gobierno" ? -1 : brought(b).length - brought(a).length));
  const href = (i: Initiative) => `${sessionHref(i.s, all)}${i.p ? `#debate-${puntoAnchor(i.p)}` : "#se-preguntas"}`;

  const chartOf = (g: string, rows: Initiative[]) => {
    const topics = topicsOf(rows);
    const title = g === "Gobierno" ? "Gobierno municipal: sus propuestas por tema" : `${g}: lo que trae al Pleno, por tema`;
    const unit: [string, string] = g === "Gobierno" ? ["propuesta", "propuestas"] : ["asunto", "asuntos"];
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
  // The matters themselves, newest first: what the group actually raised.
  const matterList = (rows: Initiative[]) => {
    const seen = new Set<string>();
    const items = rows.filter((i) => !seen.has(`${i.s.id}|${i.label}`) && seen.add(`${i.s.id}|${i.label}`));
    const li = (i: Initiative) => `<li><a href="${href(i)}">${esc(i.label)}</a> <span class="muted">· ${i.kind === "mocion" ? "moción" : i.kind === "propuesta" ? "propuesta" : "ruego o pregunta"}, ${esc(day(i.s.fecha))}</span></li>`;
    const first = items.slice(0, 8).map(li).join("");
    const rest = items.slice(8);
    return `<ul class="matter-list">${first}</ul>${rest.length ? `<details class="matter-more"><summary>${plural(rest.length, "asunto más", "asuntos más")}</summary><ul class="matter-list">${rest.map(li).join("")}</ul></details>` : ""}`;
  };
  const debateLine = (g: string) => {
    const rows = topicsOf(debate.filter((m) => (g === "Gobierno" ? m.who === "Alcaldía" : m.who === g)));
    return rows.length ? `<p class="note"><strong>En los debates</strong> ${g === "Gobierno" ? "la Alcaldía habla" : "habla"} sobre todo de ${rows.slice(0, 4).map(([t, n]) => `${esc(TEMAS[t].toLowerCase())} (${fmt(n)})`).join(", ")}: el orden del día marca de qué se habla, así que se parece en todos los grupos.</p>` : "";
  };
  const cards = order
    .map((g) => {
      const rows = brought(g);
      const id = `tm-${g.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
      const nMotions = rows.filter((i) => i.kind === "mocion").length;
      const nRaised = rows.filter((i) => i.kind === "ruego").length;
      const intro =
        g === "Gobierno"
          ? `${plural(rows.length, "propuesta", "propuestas")} del gobierno municipal en el orden del día (sin actas, sorteos ni decretos).`
          : `${[nMotions ? plural(nMotions, "moción", "mociones") : "", nRaised ? `${plural(nRaised, "asunto", "asuntos")} en ruegos y preguntas` : ""].filter(Boolean).join(" y ")}.`.replace(/^./, (c) => c.toUpperCase());
      return `<section class="panel" aria-labelledby="${id}">
        <h2 id="${id}">${whoLabel(g)}</h2>
        <p>${intro}</p>
        ${chartOf(g, rows)}
        <h3>${g === "Gobierno" ? "Sus propuestas" : "Lo que ha planteado"}</h3>
        ${matterList(rows)}
        ${debateLine(g)}
      </section>`;
    })
    .join("");

  // The evidence: for each topic, the items debated and the matters raised, newest first.
  const evidence = topicsOf([...debate.filter((m, k) => debate.findIndex((x) => x.s === m.s && x.p === m.p) === k), ...initiatives.filter((i) => !i.p)])
    .map(([tema]) => {
      const items = [...new Set(debate.filter((m) => m.temas.includes(tema)).map((m) => m.p))];
      const raised = initiatives.filter((i) => !i.p && i.temas.includes(tema));
      const entries: { fecha: string; html: string }[] = [];
      for (const p of items) {
        const m = debate.find((x) => x.p === p)!;
        const speakers = [...new Set(debate.filter((x) => x.p === p).map((x) => x.who))].join(", ");
        entries.push({ fecha: m.s.fecha!, html: `<li><a href="${sessionHref(m.s, all)}#debate-${puntoAnchor(p)}">${esc(day(m.s.fecha))}</a> · ${esc(truncate(p.titulo, 140))} <span class="muted">· hablan ${esc(speakers)}</span></li>` });
      }
      for (const i of raised) entries.push({ fecha: i.s.fecha!, html: `<li><a href="${href(i)}">${esc(day(i.s.fecha))}</a> · <span class="muted">Ruegos y preguntas, ${esc(i.who)}${i.kind === "respuesta" ? " responde" : ""}:</span> ${esc(i.label)}</li>` });
      entries.sort((a, b) => b.fecha.localeCompare(a.fecha));
      const summary = [items.length ? plural(items.length, "punto debatido", "puntos debatidos") : "", raised.length ? `${plural(raised.length, "asunto", "asuntos")} de ruegos y preguntas` : ""].filter(Boolean).join(" y ");
      return `<details class="debate-item"><summary><strong>${esc(TEMAS[tema])}</strong> <span class="muted">· ${summary}</span></summary><ul class="question-list debate-list">${entries.map((e) => e.html).join("")}</ul></details>`;
    })
    .join("");

  const body = `
      <nav class="crumbs" aria-label="Ruta"><a href="/pleno">Pleno</a> <span aria-hidden="true">›</span> De qué se habla</nav>
      <section class="intro">
        <p class="eyebrow">Pleno · ${period ? `mandato ${period.replace("-", "–")}` : "último año"}</p>
        <h1>De qué se habla en el Pleno</h1>
        <p class="lede">Los temas que cada grupo lleva al Pleno con sus mociones y sus ruegos y preguntas, y los del gobierno municipal con sus propuestas. Del ${esc(day(since))} al ${esc(day(recent[0]?.fecha ?? last))}: ${plural(recent.length, "sesión", "sesiones")}.</p>
        <nav class="year-nav" aria-label="Periodo"><a href="/pleno/temas"${period ? "" : ' aria-current="page"'}>Último año</a>${terms.map((t) => `<a href="/pleno/temas-${t}"${t === period ? ' aria-current="page"' : ""}>Mandato ${t.replace("-", "–")}</a>`).join("")}</nav>
        <p class="note"><strong>Cómo se cuenta:</strong> cada moción cuenta una vez en su tema (o sus dos temas); en ruegos y preguntas, cada asunto distinto que plantea un grupo cuenta una vez. Una IA (${esc(TEMAS_MODEL.split("/").pop()!)}, de Workers AI) separa los asuntos, los resume en pocas palabras y elige su tema, a partir del título del punto y el comienzo de su debate, o del texto del ruego; puede equivocarse, y por eso cada asunto enlaza a la sesión donde se trató. Los trámites (actas, sorteos, decretos) no se cuentan. El acta resume lo que se dijo: se cuenta cuántas veces sale un tema, no cuánto tiempo se habla de él.${unclassified ? ` Quedan ${plural(unclassified, "punto o intervención", "puntos o intervenciones")} por leer; se completan en las próximas horas.` : ""}</p>
      </section>
      ${cards || `<section class="panel"><p>Aún no se ha leído ningún punto de este periodo.</p></section>`}
      ${evidence ? `<section class="panel" aria-labelledby="tm-temas"><h2 id="tm-temas">Todo lo tratado, tema por tema</h2><p>Cada tema con los puntos debatidos y los asuntos de ruegos y preguntas que reúne, incluidas las respuestas del gobierno, del más reciente al más antiguo. Cada fecha lleva a la página de la sesión.</p>${evidence}</section>` : ""}`;
  return layout({
    title: period ? `De qué se habla en el Pleno, mandato ${period.replace("-", "–")}` : "De qué se habla en el Pleno",
    description: `De qué habla cada grupo en el Pleno ${period ? `del mandato ${period.replace("-", "–")}` : "en el último año"}: los temas de sus mociones y de sus ruegos y preguntas, con enlace a cada debate.`,
    canonical: `${origin}/pleno/temas${period ? `-${period}` : ""}`,
    origin,
    active: "pleno",
    body
  });
}
