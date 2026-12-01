// Who governed the council each year: mayors and their parties, from the instance's
// gobierno.json (built from Wikipedia by tools/gobierno/wikipedia.py). Used to label the
// years of the budget and festivities pages. An instance without the data shows nothing.

import gobierno from "@instancia/gobierno.json";
import { esc } from "./pages";
import { partyKey, partyLabel } from "./parties";

type Mayor = { nombre: string; partido: string; desde: number; hasta: number };
type Data = {
  fuente?: { nombre: string; url: string; licencia: string; revision: number; obtenido: string };
  mandatos: { desde: number; hasta: number; alcaldes: Mayor[] }[];
};

const data = gobierno as unknown as Data;

export const hasGovernment = data.mandatos.length > 0;

// Every mayor in office at some point of the year (two in a year with a change).
export function mayorsIn(year: number): { nombre: string; partido: string }[] {
  const seen = new Map<string, { nombre: string; partido: string }>();
  for (const term of data.mandatos) {
    for (const m of term.alcaldes) {
      if (m.desde <= year && year <= m.hasta) seen.set(`${m.nombre}|${m.partido}`, { nombre: m.nombre, partido: m.partido });
    }
  }
  return [...seen.values()];
}

const who = (m: { nombre: string; partido: string }) => (m.partido ? `${m.nombre} (${m.partido})` : m.nombre);

// The same as HTML, with each party's logo (src/parties.ts); with links, each name goes to
// the mayor's page (src/termPages.ts).
export function governmentHtml(year: number, links = false): string {
  const name = (n: string) => (links ? `<a href="/alcaldes/${personSlug(n)}">${esc(n)}</a>` : esc(n));
  const list = mayorsIn(year).map((m) => (m.partido ? `${name(m.nombre)} (${partyLabel(m.partido)})` : name(m.nombre)));
  return list.length > 1 ? `${list.slice(0, -1).join(", ")} y ${list[list.length - 1]}` : list[0] ?? "";
}

// "Romualdo Garrido Sánchez (PSOE)", or "A (PSOE) y B (PP)" in a year with a change.
export function governmentOf(year: number): string {
  const list = mayorsIn(year);
  return list.length > 1 ? `${list.slice(0, -1).map(who).join(", ")} y ${who(list[list.length - 1])}` : list.length ? who(list[0]) : "";
}

// First surname, for short labels: "Romualdo Garrido Sánchez" → "Garrido".
function surname(name: string): string {
  const parts = name.split(/\s+/);
  return parts.length >= 3 ? parts[parts.length - 2] : parts[parts.length - 1];
}

// Consecutive years with the same mayor(s), as bands under a year chart. labels are the
// chart's x labels ("2019", "2025*", "2021 (sin datos)"); non-year labels break a band.
// party is the class key of the governing party when there was a single mayor (its colour).
export function governmentBands(labels: string[]): { start: number; end: number; label: string; title: string; party?: string }[] {
  if (!hasGovernment) return [];
  const bands: { start: number; end: number; label: string; title: string; party?: string }[] = [];
  labels.forEach((label, i) => {
    const year = Number(label.match(/^(\d{4})/)?.[1]);
    const list = year ? mayorsIn(year) : [];
    const key = list.map(who).join(" → ");
    const short = list.map((m) => `${m.partido ? `${m.partido} · ` : ""}${surname(m.nombre)}`).join(" → ");
    const last = bands[bands.length - 1];
    if (key && last && last.end === i - 1 && last.title === `Alcaldía: ${key}`) last.end = i;
    else bands.push({ start: i, end: i, label: key ? short : "", title: key ? `Alcaldía: ${key}` : "", party: list.length === 1 ? partyKey(list[0].partido) : undefined });
  });
  return bands;
}

export function governmentSource(): string {
  const f = data.fuente;
  if (!f) return "";
  const day = new Intl.DateTimeFormat("es-ES", { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${f.obtenido}T00:00:00Z`));
  return `Alcaldes y partidos según <a href="${f.url}" rel="noopener">Wikipedia</a> (${f.licencia}), consultada el ${day}.`;
}

// Municipal elections are held on the fourth Sunday of May (LOREG art. 42.3) and the new
// corporation takes office on the twentieth day after (art. 195). Both as ISO dates.
export function electionDay(year: number): string {
  const may1 = new Date(Date.UTC(year, 4, 1)).getUTCDay();
  return new Date(Date.UTC(year, 4, 1 + ((7 - may1) % 7) + 21)).toISOString().slice(0, 10);
}
export function constitutionDay(year: number): string {
  const d = new Date(`${electionDay(year)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 20);
  return d.toISOString().slice(0, 10);
}

// One council term: from the day the corporation takes office to the day the next one does.
export type Term = { desde: number; hasta: number; alcaldes: Mayor[]; from: string; to: string; slug: string };
export const terms: Term[] = data.mandatos.map((t) => ({ ...t, from: constitutionDay(t.desde), to: constitutionDay(t.hasta), slug: `${t.desde}-${t.hasta}` }));

export const termOf = (isoDate: string) => terms.find((t) => t.from <= isoDate && isoDate < t.to) ?? null;

export const personSlug = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

// Each mayor's time in office, consecutive terms joined. Wikipedia only gives years: a change
// at an election uses the day the corporation took office; a change mid-term uses 1 January
// of the year the new mayor appears (approx: true).
export type Tenure = { nombre: string; partidos: string[]; slug: string; desde: number; hasta: number; from: string; to: string; approx: boolean; terms: Term[] };
export const tenures: Tenure[] = (() => {
  const list: Tenure[] = [];
  for (const term of terms) {
    term.alcaldes.forEach((m, i) => {
      const last = list[list.length - 1];
      if (last && last.nombre === m.nombre) {
        last.hasta = m.hasta;
        if (m.partido && !last.partidos.includes(m.partido)) last.partidos.push(m.partido);
        if (!last.terms.includes(term)) last.terms.push(term);
        return;
      }
      const atElection = i === 0 && m.desde === term.desde;
      const from = atElection ? term.from : `${m.desde}-01-01`;
      if (last) last.to = from;
      list.push({ nombre: m.nombre, partidos: m.partido ? [m.partido] : [], slug: personSlug(m.nombre), desde: m.desde, hasta: m.hasta, from, to: "", approx: !atElection, terms: [term] });
    });
  }
  const end = terms[terms.length - 1];
  if (list.length && end) list[list.length - 1].to = end.to;
  // A tenure that ended mid-term (its successor's start is approximate) is approximate too.
  list.forEach((t, i) => (t.approx ||= Boolean(list[i + 1]?.approx)));
  return list;
})();
