// Who speaks in the Pleno and what they say. The minutes summarise the debate on each item turn by
// turn ("D. X, portavoz del Grupo Y, toma la palabra para…"; "El Sr. Alcalde responde…"): each
// turn is attributed to the councillor, by the attendance list of that session, and to their
// group. What is not said (the text of a motion, the proposal's formulas, the vote, someone
// leaving the room) is left out, and so are the annexes after the signatures.
// Checked against the 2025-2026 minutes with tools/sede/debate.ts.

import { groupName, nameKey, parseAttendance, QUESTIONS, splitItems } from "./pleno";

export type Turno = {
  punto: string; // the item's label ("4", "13.1"), or "ruegos"
  concejal: string | null; // null: the mayor or an official, named by office
  grupo: string | null;
  rol: "alcaldía" | "concejal" | "secretaría";
  presenta?: boolean; // presenting the item, not debating it
  texto: string; // as the minutes word it
};

const FURNITURE = [
  /^ayuntamiento de gines$/i,
  /^(?:plaza de españa|calle conde de ofalia)[^\n]*(?:tfno|tel)/i,
  /^documento firmado electr[oó]nicamente/i,
  /^(?:c[oó]d(?:igo)?\.? (?:de )?validaci[oó]n|verificaci[oó]n:|url de validaci[oó]n)/i,
  /^acta del pleno$/i,
  /^n[úu]mero: \d{4}-\d{4} fecha:/i,
  /^p[aá]gina \d+ de \d+$/i,
  /^\d{1,3}$/
];

// Where a turn ends: the vote, the officials' formulas, the text of the proposal.
const END = /^(?:se pasa (?:a|al) (?:la |el )?(?:turno de )?votaci|sometid[oa] a votaci|(?:finalizado|concluido|terminado|tras) el debate|por orden del sr\.? alcalde|esta alcald[íi]a,? propone|vist[oa]s?\b|considerando|resultando|atendiendo a|de conformidad con|en virtud de|por todo (?:lo|ello)|exposici[óo]n de motivos|propuesta de (?:acuerdo|resoluci)|(?:primero|segundo|tercero|cuarto|quinto)\s*[.:-]|acuerdos?\s*:?$|y no habiendo m[áa]s asuntos)/i;
// The chair calling a vote is not a turn.
const CALLS_VOTE = /^(?:a continuaci[óo]n,?\s*)?(?:el|la) (?:sr|sra)\.? (?:alcalde|alcaldesa|presidente|presidenta)(?:-presidente)?,?\s+somete\b/i;
// Someone arriving or leaving: recorded, not said.
const COMES_GOES = /^[^.]{0,160}\b(?:se ausenta|abandona|se incorpora|se reincorpora)\b[^.]*\.?$/i;
// The member who brings an item explaining it ("da cuenta de la propuesta"): government business
// or the motion's own group, told apart from the debate.
const PRESENTS = /\b(?:da cuenta de (?:la|el) (?:siguiente )?(?:propuesta|moci[óo]n|proposici[óo]n|expediente|asunto)|presenta para su (?:debate|aprobaci)|defiende (?:la|su) (?:moci[óo]n|propuesta|proposici[óo]n)|da lectura (?:a|de) la (?:moci[óo]n|propuesta|proposici[óo]n))/i;
// The signatures at the end ("El Alcalde. El Vicesecretario P.S."): an office and nothing said.
const SIGNATURE = (t: string) => t.length < 60 && /^(?:el|la)\s+(?:sr\.?\s*|sra\.?\s*)?(?:alcalde|alcaldesa|presidente|secretari|vicesecretari)/i.test(t) && !/\b(?:informa|responde|indica|manifiesta|recuerda|explica|pregunta|ruega|señala|dice|contesta|añade|agradece|considera|propone)\b/i.test(t);
// A heading in capitals (the title of a motion, of a section of it) is not part of a turn.
const CAPS = (line: string) => line.length > 15 && (line.match(/\p{Lu}/gu)?.length ?? 0) > 0.7 * (line.match(/\p{L}/gu)?.length ?? 1);
const LEAD = /^(?:(?:a continuaci[óo]n|seguidamente|acto seguido|en (?:el )?turno de r[ée]plica|por (?:su |otra )?parte)[,:]?\s*)?(?:(?:toma|pide|toma de nuevo|retoma) la palabra|interviene(?: de nuevo)?|responde|contesta|replica|cierra (?:el debate|el turno))?[,:]?\s*(?:el |la )?/i;
const MAYOR = /^(?:sr\.?|sra\.?|señor|señora)?\s*(?:alcald\s?e|alcaldesa|presidente|presidenta)(?:-presidente)?\b/i;
// "Sr. Portavoz del grupo PSOE D. …", "Sra. Concejala Delegada de … Dª. …": the office first.
const OFFICE_FIRST = /^(?:sr|sra)\.?\s+(?:portavoz|concejal[a]?)\b[^.]{0,110}?\s(?=(?:d\.|dª\.?|dña\.?|don|doña)\s)/i;
const CLERK = /^(?:sr\.?|sra\.?)?\s*(?:secretari[oa]|vicesecretari[oa]|interventor[a]?)\b/i;
// "Sr. Alcalde, cuando comenzó este mandato…": a councillor addressing the mayor, not the mayor.
const ADDRESS = /^(?:sr|sra)\.?\s+(?:alcalde|alcaldesa|presidente|presidenta)\s*,/i;
// Older minutes: "Por el Grupo Ciudadanos Gines, su portavoz D. Isidro Pérez Pérez, informa…",
// or with no name, "Por el Grupo Adelante Gines: Podemos…, su portavoz manifiesta…".
const BY_GROUP = /^por (?:parte )?(?:del|el) grupo\s+(?:municipal\s+)?([^,]{2,80}?),\s*(?:(?:su|el|la) portavoz,?\s*)?/i;
// Where a new turn can start in the middle of a line: after a full stop, a speaker's lead.
const MIDLINE = /(?<=[.:;]\s)(?<!\b(?:Sr|Sra|Sres|Sras|Srta|Excmo|Excma|Ilmo|Ilma)\.\s)(?=(?:Por (?:parte )?(?:del|el) Grupo\b|(?:El|La) Sr[a]?\.? (?:Alcalde|Alcaldesa|Presidente|portavoz|Portavoz|Concejal)|(?:D\.|Dª\.?|Dña\.)\s+\p{Lu}))/u;
const TITLE = /^(?:(?:sr|sra)\.?\s*)?(?:d\.|dª\.?|dña\.?|don|doña)\s*|^(?:sr|sra)\.\s*/i;

function variants(name: string): string[] {
  const t = nameKey(name).replace(/^maria /, "").split(" ").filter(Boolean);
  const out = new Set([t.join(" ")]);
  if (t.length >= 3) {
    out.add(t.slice(0, -1).join(" ")); // without the second surname
    out.add(t.slice(-2).join(" ")); // the two surnames
    out.add(`${t[0]} ${t[t.length - 2]}`); // first name and first surname
  }
  return [...out].filter((v) => v.includes(" "));
}

// The first surname alone ("Antúnez"), for names the PDF breaks ("Miguel Ange Antúnez Morenol"),
// when no one else in the session has it.
function surnames(roster: { name: string }[]): Map<string, string> {
  const count = new Map<string, string[]>();
  for (const r of roster) {
    const t = nameKey(r.name).split(" ");
    const key = t.length >= 3 ? t[t.length - 2] : t[t.length - 1];
    if (key.length >= 5) count.set(key, [...(count.get(key) ?? []), r.name]);
  }
  return new Map([...count].filter(([, names]) => names.length === 1).map(([k, names]) => [k, names[0]]));
}

type Speaker = Pick<Turno, "concejal" | "grupo" | "rol"> | { unknown: string } | null;

function speakerOf(line: string, roster: { v: string[]; name: string; group: string }[], presidente: string | null, alone: Map<string, string>, mayorGroup: string | null): Speaker {
  if (CAPS(line) || ADDRESS.test(line)) return null;
  const byGroup = line.match(BY_GROUP);
  if (byGroup) {
    const group = groupName(byGroup[1].replace(/:.*$/, ""));
    const named: Speaker = speakerOf(line.slice(byGroup[0].length), roster, presidente, alone, mayorGroup);
    if (named && !("unknown" in named)) return named;
    if (roster.some((r) => r.group === group)) return { concejal: null, grupo: group, rol: "concejal" as const };
  }
  const rest = line.replace(LEAD, "").replace(OFFICE_FIRST, "");
  // "El Sr. Alcalde…", "Responde el Alcalde…": the office with its article or title.
  const office = rest !== line || /^(?:el|la)\s/i.test(line) || /^(?:sr|sra)\.?\s/i.test(rest);
  if (office && MAYOR.test(rest)) return { concejal: null, grupo: mayorGroup, rol: "alcaldía" as const };
  if (office && CLERK.test(rest)) return { concejal: null, grupo: null, rol: "secretaría" as const };
  if (!TITLE.test(rest) || /^\s*\d/.test(rest.replace(TITLE, ""))) return null;
  const head = nameKey(rest.replace(TITLE, "")).replace(/^m[ªa]\.? /, "").replace(/^maria (?:de las? )?/, "");
  // The name is at the start: the earliest match in the first words, the longest if two start there.
  let best: { name: string; group: string; at: number; len: number } | null = null;
  for (const r of roster)
    for (const v of r.v) {
      const at = head.indexOf(v);
      if (at >= 0 && at <= 12 && (!best || at < best.at || (at === best.at && v.length > best.len))) best = { name: r.name, group: r.group, at, len: v.length };
    }
  if (!best) {
    const words = head.split(" ").slice(0, 4);
    const name = words.map((w) => alone.get(w)).find(Boolean);
    const r = name ? roster.find((x) => x.name === name) : undefined;
    if (r) best = { name: r.name, group: r.group, at: 0, len: 0 };
  }
  if (best) return { concejal: best.name, grupo: best.group, rol: presidente && best.name === presidente ? ("alcaldía" as const) : ("concejal" as const) };
  return { unknown: rest.slice(0, 70) };
}

function turns(body: string[], punto: string, roster: { v: string[]; name: string; group: string }[], presidente: string | null, unknown: string[], mayorGroup: string | null): Turno[] {
  const alone = surnames(roster);
  const out: Turno[] = [];
  let cur: Turno | null = null;
  let quoted = false;
  for (const raw of body.flatMap((l) => l.split(MIDLINE))) {
    const line = raw.trim();
    if (!line || FURNITURE.some((re) => re.test(line))) continue;
    // The text of a motion or proposal, in quotes: not a turn.
    if (quoted) {
      if (/[”"]\s*\.?$/.test(line)) quoted = false;
      continue;
    }
    if (/^[“"]/.test(line)) {
      cur = null;
      quoted = !/[”"]\s*\.?$/.test(line.slice(1));
      continue;
    }
    if (END.test(line) || CAPS(line) || CALLS_VOTE.test(line)) {
      cur = null;
      continue;
    }
    const who = speakerOf(line, roster, presidente, alone, mayorGroup);
    if (who && "unknown" in who && !/\bDNI\b/.test(line)) unknown.push(`${punto}: ${who.unknown}`);
    if (who && !("unknown" in who)) {
      cur = { punto, ...who, texto: line };
      out.push(cur);
    } else if (cur) cur.texto += ` ${line}`;
  }
  for (const t of out)
    t.texto = t.texto
      .replace(/(\w)- (\w)/g, "$1$2")
      .replace(/\s+/g, " ")
      // The vote, when it starts in the middle of a line: from the sentence that opens it.
      .replace(/(?:^|(?<=[.;]\s))[^.;]*?\b(?:turno de votaci|se pasa (?:directamente )?(?:a|al) (?:la )?votaci|sometid[oa] a votaci)[\s\S]*$/i, "")
      // The close of the session, from the sentence that closes it.
      .replace(/(?:^|(?<=[.;]\s))[^.;]*?\b(?:no habiendo m[áa]s asuntos|se levanta la sesi[óo]n)[\s\S]*$/i, "")
      .trim();
  return out
    // A turn left with almost nothing ("El Sr.") was the close of the session.
    .filter((t) => t.texto.length > 15 && !COMES_GOES.test(t.texto) && !SIGNATURE(t.texto))
    .map((t) => (PRESENTS.test(t.texto.slice(0, 220)) ? { ...t, presenta: true } : t));
}


// Every turn of a session, and the lines that looked like a speaker but matched no one (to check).
export function parseTurns(text: string): { turnos: Turno[]; sinIdentificar: string[] } {
  const lines = text.split(/\n\s*[ÍI]NDICE DE ANEXOS\b/)[0].split("\n");
  const { grupos, ausentes, presidente } = parseAttendance(lines);
  const roster = [
    ...Object.entries(grupos).flatMap(([group, names]) => names.map((name) => ({ name, group }))),
    ...ausentes.filter((a) => a.grupo).map((a) => ({ name: a.concejal, group: a.grupo! }))
  ].map((r) => ({ ...r, v: variants(r.name) }));
  // The mayor's group: by the name in the attendance list, else the largest group (as parseSession).
  const mayorGroup = roster.find((r) => presidente && nameKey(r.name) === nameKey(presidente))?.group ?? Object.entries(grupos).sort((a, b) => b[1].length - a[1].length)[0]?.[0] ?? null;
  const unknown: string[] = [];
  const start = lines.findIndex((l) => /PARTE RESOLUTIVA|ORDEN DEL D[ÍI]A/i.test(l) && (!/remitido|incluidos/i.test(l) || /deliberaci[óo]n/i.test(l)));
  const found: Turno[] = [];
  for (const it of splitItems(lines.slice(Math.max(0, start)))) {
    const punto = /ruegos/i.test(it.titulo) ? "ruegos" : it.apartado ? `${it.numero}.${it.apartado}` : String(it.numero);
    found.push(...turns(it.body, punto, roster, presidente, unknown, mayorGroup));
  }
  // The questions may come after the last item rather than as one: once, either way.
  const qStart = lines.reduce((last, l, n) => (QUESTIONS.test(l.trim()) ? n : last), -1);
  if (qStart >= 0) {
    const qBody = lines.slice(qStart + 1).join("\n").split(/no habiendo m[áa]s asuntos que tratar/i)[0].split("\n");
    const seen = new Set(found.filter((t) => t.punto === "ruegos").map((t) => t.texto.slice(0, 40)));
    for (const t of turns(qBody, "ruegos", roster, presidente, unknown, mayorGroup)) if (!seen.has(t.texto.slice(0, 40))) found.push(t);
  }
  return { turnos: found, sinIdentificar: unknown };
}
