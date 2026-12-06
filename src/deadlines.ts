// Open deadlines and the next Pleno, derived from the key facts extracted from each notice.
// Dates are parsed from the Spanish text deterministically; nothing here calls the AI.

import type { BoardEntry, Punto } from "./worker";

export type Deadline = {
  entry: BoardEntry;
  label: string;
  text: string;
  start: string | null; // ISO date
  end: string | null; // ISO date
  relative: string | null; // e.g. "10 días hábiles" when no date is given
};

export type PlenoInfo = {
  entry: BoardEntry;
  date: string; // ISO date of the (first) call
  time: string | null;
  second: string | null; // text of the second call
  place: string | null;
  puntos: Punto[];
  upcoming: boolean;
};

const MONTHS: Record<string, number> = {
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8,
  septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12
};
const MONTH = "(enero|febrero|marzo|abril|mayo|junio|julio|agosto|se?ptiembre|setiembre|octubre|noviembre|diciembre)";

// Facts that are a deadline for the public to do something.
const DEADLINE_LABEL = /plazo|inscripci|solicitud|presentaci|fecha l[ií]mite|hasta/i;
// Deadlines that only concern the parties to a procedure, or the council itself.
const NOT_FOR_PUBLIC = /recurso|demanda|resoluci[oó]n|notificaci|reclamaci[oó]n previa|ejecuci[oó]n|justificaci/i;

export function madridToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date());
}

function iso(y: number, m: number, d: number): string | null {
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2000 && y <= 2100)) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1) return null;
  return date.toISOString().slice(0, 10);
}

function pubDate(entry: BoardEntry): { y: number; m: number; d: number } {
  const [d, m, y] = entry.fechaPublicacion.split("/").map(Number);
  return { y, m, d };
}

// All calendar dates mentioned in a text, in order. Day ranges ("del 1 al 16 de diciembre")
// yield both ends; a missing year is taken from a later date in the text, else from the
// notice's publication (rolling into the next year if that would put it well in the past).
export function datesIn(text: string, entry: BoardEntry): string[] {
  const pub = pubDate(entry);
  const found: { index: number; d: number; m: number; y: number | null }[] = [];
  const range = new RegExp(`\\b(\\d{1,2})\\s+(?:al?|y)\\s+(?:el\\s+)?(\\d{1,2})\\s+de\\s+${MONTH}(?:\\s+(?:de|del)\\s+(\\d{4}))?`, "gi");
  for (const m of text.matchAll(range)) {
    const month = MONTHS[m[3].toLowerCase().replace(/^septiembre$|^setiembre$/, "septiembre")] ?? MONTHS[m[3].toLowerCase()];
    found.push({ index: m.index!, d: Number(m[1]), m: month, y: m[4] ? Number(m[4]) : null });
    found.push({ index: m.index! + 1, d: Number(m[2]), m: month, y: m[4] ? Number(m[4]) : null });
  }
  const single = new RegExp(`\\b(\\d{1,2})\\s+de\\s+${MONTH}(?:\\s+(?:de|del)\\s+(\\d{4}))?`, "gi");
  for (const m of text.matchAll(single)) {
    if (found.some((f) => Math.abs(f.index - m.index!) < 12 && f.d === Number(m[1]))) continue;
    found.push({ index: m.index!, d: Number(m[1]), m: MONTHS[m[2].toLowerCase()], y: m[3] ? Number(m[3]) : null });
  }
  for (const m of text.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/g)) {
    const y = Number(m[3]);
    found.push({ index: m.index!, d: Number(m[1]), m: Number(m[2]), y: y < 100 ? 2000 + y : y });
  }
  found.sort((a, b) => a.index - b.index);
  return found
    .map((f, i) => {
      let y = f.y ?? found.slice(i + 1).find((g) => g.y)?.y ?? pub.y;
      if (!f.y && !found.slice(i + 1).some((g) => g.y) && (f.m < pub.m - 1)) y = pub.y + 1;
      return iso(y, f.m, f.d);
    })
    .filter((d): d is string => Boolean(d));
}

const RELATIVE = /\b(\d+|un|una|dos|tres|cinco|diez|quince|veinte|treinta)\s+(d[ií]as?\s+h[aá]biles|d[ií]as?\s+naturales|d[ií]as|semanas?|meses|mes)\b/i;

export function extractDeadlines(entries: BoardEntry[]): Deadline[] {
  const out: Deadline[] = [];
  for (const entry of entries) {
    for (const dato of entry.detalles?.datos ?? []) {
      if (!DEADLINE_LABEL.test(dato.etiqueta) || NOT_FOR_PUBLIC.test(dato.etiqueta)) continue;
      const dates = datesIn(dato.valor, entry);
      const relative = dates.length ? null : (dato.valor.match(RELATIVE)?.[0] ?? null);
      if (!dates.length && !relative) continue;
      out.push({
        entry,
        label: dato.etiqueta,
        text: dato.valor,
        start: dates.length > 1 ? dates[0] : null,
        end: dates.length ? dates[dates.length - 1] : null,
        relative
      });
    }
  }
  return out;
}

// Deadlines still open today (or opening soon), soonest first; relative ones only while
// the notice is recent, since their end date isn't stated.
export function openDeadlines(entries: BoardEntry[], today = madridToday()) {
  const all = extractDeadlines(entries);
  const dated = all
    .filter((d) => d.end && d.end >= today)
    .sort((a, b) => a.end!.localeCompare(b.end!));
  const recent = (entry: BoardEntry) => {
    const { y, m, d } = pubDate(entry);
    const published = iso(y, m, d);
    return published ? daysBetween(published, today) <= 30 : false;
  };
  const relative = all.filter((d) => !d.end && d.relative && recent(d.entry));
  return { dated, relative };
}

// Saturday or Sunday, for an ISO date (YYYY-MM-DD).
export function isWeekend(isoDate: string): boolean {
  const day = new Date(`${isoDate}T12:00:00Z`).getUTCDay();
  return day === 0 || day === 6;
}

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86400000);
}

// Every Pleno call on the board with a readable session date, newest session first.
export function plenoCalls(entries: BoardEntry[], today = madridToday()): PlenoInfo[] {
  return entries
    .filter((e) => /pleno/i.test(e.procedimiento) && /convocatoria/i.test(e.procedimiento))
    .map((entry) => {
      const datos = entry.detalles?.datos ?? [];
      const first = datos.find((d) => /primera convocatoria|fecha/i.test(d.etiqueta));
      const second = datos.find((d) => /segunda convocatoria/i.test(d.etiqueta));
      const place = datos.find((d) => /lugar/i.test(d.etiqueta));
      const source = first?.valor ?? entry.resumen;
      const date = datesIn(source, entry)[0];
      if (!date) return null;
      const time = source.match(/(\d{1,2}[:.]\d{2})\s*(?:h|horas)?/)?.[1]?.replace(".", ":") ?? null;
      return {
        entry,
        date,
        time,
        second: second?.valor ?? null,
        place: place?.valor ?? null,
        puntos: entry.detalles?.puntos ?? [],
        upcoming: date >= today
      } satisfies PlenoInfo;
    })
    .filter((p): p is PlenoInfo => p !== null)
    .sort((a, b) => b.date.localeCompare(a.date));
}

// The latest Pleno call with a readable session date: upcoming if the date is today or later.
export function nextPleno(entries: BoardEntry[], today = madridToday()): PlenoInfo | null {
  const calls = plenoCalls(entries, today);
  const soonest = calls.filter((p) => p.upcoming).sort((a, b) => a.date.localeCompare(b.date))[0];
  return soonest ?? calls[0] ?? null;
}
