// Who governed the council each year: mayors and their parties, from the instance's
// gobierno.json (built from Wikipedia by tools/gobierno/wikipedia.py). Used to label the
// years of the budget and festivities pages. An instance without the data shows nothing.

import gobierno from "@instancia/gobierno.json";
import { esc } from "./pages";
import { partyLabel } from "./parties";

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

// The same as HTML, with each party's logo (src/parties.ts).
export function governmentHtml(year: number): string {
  const list = mayorsIn(year).map((m) => (m.partido ? `${esc(m.nombre)} (${partyLabel(m.partido)})` : esc(m.nombre)));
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
export function governmentBands(labels: string[]): { start: number; end: number; label: string; title: string }[] {
  if (!hasGovernment) return [];
  const bands: { start: number; end: number; label: string; title: string }[] = [];
  labels.forEach((label, i) => {
    const year = Number(label.match(/^(\d{4})/)?.[1]);
    const list = year ? mayorsIn(year) : [];
    const key = list.map(who).join(" → ");
    const short = list.map((m) => `${m.partido ? `${m.partido} · ` : ""}${surname(m.nombre)}`).join(" → ");
    const last = bands[bands.length - 1];
    if (key && last && last.end === i - 1 && last.title === `Alcaldía: ${key}`) last.end = i;
    else bands.push({ start: i, end: i, label: key ? short : "", title: key ? `Alcaldía: ${key}` : "" });
  });
  return bands;
}

export function governmentSource(): string {
  const f = data.fuente;
  if (!f) return "";
  const day = new Intl.DateTimeFormat("es-ES", { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${f.obtenido}T00:00:00Z`));
  return `Alcaldes y partidos según <a href="${f.url}" rel="noopener">Wikipedia</a> (${f.licencia}), consultada el ${day}.`;
}
