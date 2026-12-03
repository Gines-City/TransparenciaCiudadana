// Pleno minutes (actas) → structured data: date and kind of session, who attended by group,
// each agenda item with who proposed it, its result and the vote of each group, and the
// requests and questions of the "Ruegos y preguntas" item. Deterministic: fixed rules over
// the text of the minutes (src/extract.ts, all pages), no AI. Shared by the Worker and
// tools/sede/plenos.ts. Councillors are named because they act as elected officials.

import { parseTurns, type Turno } from "./plenoDebate";

export type Voto = { grupo: string; concejales: number };

export type Punto = {
  numero: number;
  apartado?: number; // 13.1, 13.2…: matters brought in by urgency under item 13
  titulo: string;
  tipo: "acta" | "mocion" | "propuesta" | "dacion" | "ruegos" | "urgencia" | "otro";
  proponente: string | null; // group, for motions and group proposals
  resultado: "aprobado" | "rechazado" | "enterado" | "retirado" | null;
  unanimidad: boolean;
  aFavor: Voto[];
  enContra: Voto[];
  abstencion: Voto[];
  presentes?: number; // councillors present at the vote, when the minutes say
  votosDeducidos?: boolean; // unanimous without seat counts: the groups present, as the attendance lists them
  urgenciaRechazada?: boolean; // brought in by urgency, which the Pleno did not accept: the votes are on the urgency
  expedientes: string[];
  // One item, several votes on separate matters (two minutes approved apart): each vote. The
  // item's own unanimity and seats then hold only when every vote agrees.
  votaciones?: VotacionPunto[];
  sinNumero?: boolean; // the minutes head it without a number: numero is its place in the order
};

export type VotacionPunto = {
  asunto: string | null; // "Acta de la sesión ordinaria del 30 de noviembre de 2023"
  resultado: "aprobado" | "rechazado" | null;
  unanimidad: boolean;
  aFavor: Voto[];
  enContra: Voto[];
  abstencion: Voto[];
  presentes?: number;
  votosDeducidos?: boolean;
};

export type Intervencion = { concejal: string; grupo: string | null; tipo: "pregunta" | "ruego"; texto: string; reiterada: boolean };

// Bump when the parser changes what it extracts: the weekly sync re-parses older sessions from
// their archived copy (src/plenoSync.ts).
export const PARSER_VERSION = 11;

export type Sesion = {
  id: string; // e-office document id
  version?: number; // PARSER_VERSION that produced it (absent: 1)
  numero: string | null; // "2026-0011"
  fecha: string | null; // ISO date
  tipo: "ordinaria" | "extraordinaria" | "urgente" | "constitutiva" | null;
  horario: { inicio: string; fin: string } | null; // "9:30"–"11:15", when the minutes say
  grupos: Record<string, string[]>; // group → councillors listed as present (best effort)
  asistencia: { presentes: number; total: number } | null; // "quince miembros de los diecisiete"
  ausentes: { concejal: string; grupo: string | null }[];
  // Present councillors whose group these minutes do not say (src/pleno.ts completeGroups places
  // them from the other minutes of the term; gruposDeducidos marks a session where it did).
  sinGrupo?: string[];
  gruposDeducidos?: boolean;
  presidente: string | null;
  puntos: Punto[];
  intervenciones: Intervencion[];
  turnos?: Turno[]; // the debate, turn by turn (src/plenoDebate.ts); from parser version 7
};

const MONTHS: Record<string, number> = {
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12
};

// "13" or "13.1", and the id of its row on the session page.
export const puntoLabel = (p: Pick<Punto, "numero" | "apartado">) => (p.apartado ? `${p.numero}.${p.apartado}` : String(p.numero));
export const puntoAnchor = (p: Pick<Punto, "numero" | "apartado">) => `p-${puntoLabel(p).replace(".", "-")}`;

// Group names as the minutes write them → one short name. Unknown names are kept, tidied.
export function groupName(raw: string): string {
  const s = raw
    .replace(/\s+/g, " ")
    .replace(/^(?:los\s+|las\s+|el\s+|la\s+|del\s+|de\s+)+/i, "")
    .replace(/^(?:grupos?\s+(?:municipal(?:es)?\s+)?(?:del?\s+)?(?:partido\s+)?)/i, "")
    .trim();
  // Letters split by the PDF ("Popula r") don't change the group.
  const c = s.replace(/\s+/g, "").toLowerCase();
  // Coalitions first: "Adelante Gines: Podemos, Izquierda Unida Andalucía" is its own group.
  if (/adelante/.test(c)) return "Adelante";
  if (/socialista|psoe/.test(c)) return "PSOE";
  if (/popular|^pp$|^pp\b/.test(c) || /\bpp\b/i.test(s)) return "PP";
  if (/vox/.test(c)) return "Vox";
  if (/izquierdaunida|^iu$|conandaluc/.test(c) || /\biu\b/i.test(s)) return "IU";
  if (/c?iudada?d?a?nos|^cs$/.test(c) || /\bcs\b/i.test(s)) return "Cs";
  if (/podemos/.test(c)) return "Podemos";
  return s.replace(/\s+(?:de\s+)?gines$/i, "").replace(/[.,;:]+$/, "").trim() || raw.trim();
}

const NAME_LINE = /^(?:D\.|Dª\.?|D\.ª|Don|Doña)\s+(.+?)\.?(?:\s*\(.*\))?$/;

// Names are written in capitals in some templates: compare without case or accents.
export const nameKey = (name: string) => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const titleCase = (name: string) =>
  name === name.toUpperCase() ? name.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()).replace(/\b(De|Del|La|Las|Los|Y)\b/g, (w) => w.toLowerCase()) : name;
// Periods of abbreviations are not sentence ends.
const unabbreviate = (text: string) => text.replace(/\b(Sres|Sras|Sr|Sra|Srs|Dª|D|Dña|Excmo|Excma|Ilmo|Ilma|núm|art|Avda|Tte|Ntra|Sto|Sta)\./g, "$1");

// Letters split by the PDF ("FEBR ERO", "20 23"): join single-space gaps inside a word or number.
const MONTH_RE = Object.keys({ enero: 0, febrero: 0, marzo: 0, abril: 0, mayo: 0, junio: 0, julio: 0, agosto: 0, septiembre: 0, setiembre: 0, octubre: 0, noviembre: 0, diciembre: 0 })
  .map((m) => m.split("").join("\\s?"))
  .join("|");

function isoDate(day: number, month: number, year: number): string | null {
  if (!day || !month || !year) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseHeader(text: string, title: string) {
  const head = text.slice(0, 7000).replace(/\s+/g, " ");
  const month = (m: string) => MONTHS[m.replace(/\s/g, "").toLowerCase()] ?? 0;
  const digits = (d: string) => Number(d.replace(/\s/g, ""));
  const patterns = [
    new RegExp(`CELEBRADA\\s+(?:EL\\s+)?(?:D[ÍI]A\\s+)?(\\d\\s?\\d?)\\s+DE\\s+(${MONTH_RE})\\s+(?:DE\\s+)+(\\d\\s?\\d\\s?\\d\\s?\\d)`, "i"),
    new RegExp(`Fecha:\\s*(\\d{1,2})\\s+de\\s+(${MONTH_RE})\\s+de\\s+(\\d{4})`, "i"),
    new RegExp(`(\\d{1,2})\\s+DE\\s*(${MONTH_RE})\\s+(?:DE\\s+)?(\\d{4})`, "i")
  ];
  let fecha: string | null = null;
  for (const [i, re] of patterns.entries()) {
    const m = (i === 2 ? title : head).match(re);
    if (m) {
      fecha = isoDate(digits(m[1]), month(m[2]), digits(m[3]));
      if (fecha) break;
    }
  }
  const kind = head.match(/Tipo Convocatoria:\s*([A-Za-zÁÉÍÓÚáéíóú ]+?)\s+Fecha/i)?.[1] ?? head.slice(0, 3000);
  const tipo = /constitu/i.test(kind) && /SESI[ÓO]N\s+CONSTITU/i.test(head)
    ? "constitutiva"
    : /urgente/i.test(kind)
      ? "urgente"
      : /extra\s?ordinaria/i.test(kind)
        ? "extraordinaria"
        : /ordinaria/i.test(kind)
          ? "ordinaria"
          : null;
  const numero = text.match(/N[úu]mero:\s*(\d{4}-\d{4})/)?.[1] ?? title.match(/(\d{4}-\d{4})/)?.[1] ?? null;
  const hours = head.match(/Desde las\s+(\d{1,2}[:.]\d{2})\s+hasta las\s+(\d{1,2}[:.]\d{2})/i);
  const horario = hours ? { inicio: hours[1].replace(".", ":"), fin: hours[2].replace(".", ":") } : hoursInWords(text);
  return { fecha, tipo: tipo as Sesion["tipo"], numero, horario };
}

// Numbers 0–59 as the minutes spell them, without spaces or accents: "treintaycuatro", "veintiun".
const SPELLED = (() => {
  const units = ["cero", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "once", "doce", "trece", "catorce", "quince", "dieciseis", "diecisiete", "dieciocho", "diecinueve", "veinte"];
  const map = new Map<string, number>(units.map((w, i) => [w, i]));
  map.set("un", 1).set("una", 1).set("veintiun", 21);
  ["veintiuno", "veintidos", "veintitres", "veinticuatro", "veinticinco", "veintiseis", "veintisiete", "veintiocho", "veintinueve"].forEach((w, i) => map.set(w, 21 + i));
  ["treinta", "cuarenta", "cincuenta"].forEach((t, k) => {
    map.set(t, 30 + 10 * k);
    for (let u = 1; u <= 9; u++) map.set(`${t}y${units[u]}`, 30 + 10 * k + u);
    map.set(`${t}yun`, 31 + 10 * k);
  });
  return map;
})();
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function spelled(words: string): number | null {
  const w = plain(words).replace(/\s+/g, "");
  if (/^\d{1,2}$/.test(w)) return Number(w);
  return SPELLED.get(w) ?? null;
}

// "siendo las doce horas y cinco minutos" → "12:05"; "siendo las 11 : 30 horas" → "11:30". Null when
// any part does not read as a number (the minutes have typos such as "cuarentaenta").
function clock(phrase: string): string | null {
  const p = phrase.replace(/\s+/g, " ").trim();
  const digits = p.match(/^(\d[\d ]{0,2}?)\s*[:.]\s*(\d[\d ]{0,2}?)\s*(?:h|horas|$)/i);
  if (digits) {
    const h = Number(digits[1].replace(/\s/g, "")), m = Number(digits[2].replace(/\s/g, ""));
    return h < 24 && m < 60 ? `${h}:${String(m).padStart(2, "0")}` : null;
  }
  const words = p.match(/^(.+?)\s+horas?\b(?:\s*(?:y\s+)?(.+?)(?:\s+minutos?)?)?\s*$/i);
  if (!words) return null;
  const h = spelled(words[1]);
  const m = words[2] ? spelled(words[2].replace(/^y\s+/i, "")) : 0;
  return h !== null && m !== null && h < 24 && m < 60 ? `${h}:${String(m).padStart(2, "0")}` : null;
}

// Older templates write the hours in the text: "…siendo las doce horas y cinco minutos, del día…"
// at the opening, "…levantó la sesión siendo las catorce horas y veinticinco minutos, extendiéndose…"
// at the close.
export function hoursInWords(text: string): { inicio: string; fin: string } | null {
  const flat = text.replace(/\s+/g, " ");
  const open = flat.slice(0, 5000).match(/siendo las\s+(.{2,70}?)(?=,|\s+del?\s+d[íi]a\b|\s+se\s+reuni|\s+previa\b)/i);
  const close = [...flat.matchAll(/(?:levant[óoaé]\w*|se\s+levanta)\s+la\s+sesi[óo]n(?:\s+por\s+la\s+Presidencia)?\s+(?:siendo\s+)?a?\s*las\s+(.{2,70}?)(?=\s*[,.]|\s+extendi|\s+redact|\s+de\s+lo\s+que)/gi)].pop();
  const inicio = open ? clock(open[1]) : null;
  const fin = close ? clock(close[1]) : null;
  if (!inicio || !fin) return null;
  const minutes = (c: string) => Number(c.split(":")[0]) * 60 + Number(c.split(":")[1]);
  return minutes(fin) > minutes(inicio) ? { inicio, fin } : null;
}

// Minutes or something else in the same folder (certificates of the video recording).
export function isMinutes(text: string): boolean {
  return !/^\s*CERTIFICADO\b[\s\S]{0,300}grabaci/i.test(text) && /PLENO/i.test(text.slice(0, 4000));
}

// Attendance: "Concejales/as asistentes del GRUPO X" followed by one name per line, until
// "Falta de asistencia" (absences, "D. Name, grupo X") or the opening of the session.
export function parseAttendance(lines: string[]) {
  const grupos: Record<string, string[]> = {};
  const ausentes: { concejal: string; grupo: string | null }[] = [];
  let presidente: string | null = null;
  let group: string | null = null;
  let absentGroup: string | null = null;
  let mode: "none" | "president" | "group" | "absent" | "table" = "none";
  // Present councillors whose group the minutes do not say (the 2024 table "Nombre y Apellidos Asiste").
  const sinGrupo: string[] = [];
  const staff = new Set<string>();
  let label: "chair" | "staff" | null = null;
  for (const raw of lines.slice(0, 200)) {
    // "Sr. Alcalde-Presidente, D. Romualdo Garrido Sánchez," under "Presidente:".
    const line = raw.trim().replace(/^Sr\.?\s+Alcalde(?:sa)?(?:\s*-\s*President[ea])?\s*,\s*(?=(?:D\.|Dª|Don|Doña)\s)/i, "");
    if (/^A\)\s|PARTE RESOLUTIVA/i.test(line)) break;
    // Some templates list attendance after the opening sentence: stop there only once it is read.
    if (/^Al existir el qu[óo]rum|^Abierta la sesi[óo]n|^Una vez verificad/i.test(line) && Object.keys(grupos).length) break;
    // 2024 template: "Presidida por: NAME", "Secretaria: NAME", then the table of attendance.
    // The label and the name may be on one line or on two.
    const chair = line.match(/^Presidid[ao]\s+por\s*:\s*(.{0,80})$/i);
    if (chair) { label = "chair"; if (!chair[1]) continue; }
    const post = line.match(/^(?:Secretari[ao]|Interventor[a]?|Vicesecretari[ao])(?:\s+General)?\s*:\s*(.{0,80})$/i);
    if (post) { label = "staff"; if (!post[1]) continue; }
    const labelled = (chair ?? post)?.[1] ?? (label && mode !== "table" ? line : null);
    if (label && labelled) {
      if (label === "chair") presidente ??= titleCase(labelled.trim());
      else staff.add(nameKey(labelled));
      label = null;
      continue;
    }
    if (/^Nombre\s+y\s+Apellidos\s+Asiste$/i.test(line)) { mode = "table"; continue; }
    if (/^Presiden\s*t\s*e/i.test(line)) { mode = "president"; continue; }
    // "Concejales no asistentes", "No asiste a la sesión:", "Falta de asistencia": absences follow.
    if (!/grupo/i.test(line) && /^(?:Faltas?\s+(?:de\s+)?asistencia|No\s+asist|Ausentes|Excusa)|^Concejal\w*(?:\/as)?\s+no\s+asist/i.test(line)) {
      mode = "absent";
      absentGroup = null;
      continue;
    }
    // Group headings: "Concejales/as asistentes del Grupo X", "Concejales/as del Grupo X:",
    // "Concejales de Izquierda Unida Gines", "La Concejala del Grupo X:" (among absences), with
    // letters split by the PDF ("C oncejales").
    const heading = NAME_LINE.test(line)
      ? null
      : line.match(/^(?:(?:Los|Las|La|El)\s+)?C\s?oncejal\w*(?:\s?\/\s?as)?\s+(?:(?:no\s+)?asistentes?\s+)?(?:del?\s+)?(?:los\s+)?(.{2,90}?)\s*:?$/i);
    // Not the opening sentence ("… y la asistencia de los Sres. Concejales que se relacionan …").
    if (heading && !/^(?:que|se|y|a)\b/i.test(heading[1])) {
      const name = groupName(heading[1]);
      if (mode === "absent" || /no\s+asist/i.test(line)) {
        mode = "absent";
        absentGroup = name;
      } else {
        group = name;
        grupos[group] ??= [];
        mode = "group";
      }
      continue;
    }
    // Staff (secretary, comptroller, treasurer) are listed after the groups, with or without article.
    if (/^(?:(?:La|El)\s+)?(?:Interventor|Intervenci[óo]n|Secretar[ií]|Vicesecretari|Tesorer)/i.test(line)) { mode = "none"; continue; }
    // 2024 template: "NAME (GRUPO X) SÍ|NO"; staff rows carry their post instead of a group.
    const row = line.match(/^(.+?)\s*\((GRUPO[^)]*|[^)]*ALCALDE[^)]*)\)\s*(S[ÍI]|NO)$/i);
    if (row) {
      const name = titleCase(row[1].replace(/,\s*ALCALDE.*$/i, "").trim());
      const grp = groupName(row[2].replace(/^.*\(/, "").replace(/ALCALDE\s+PRESIDENTE/i, "").trim() || "");
      const party = /GRUPO/i.test(row[2]) ? groupName(row[2]) : grp;
      if (/ALCALDE/i.test(line)) presidente = name;
      if (/^NO$/i.test(row[3])) ausentes.push({ concejal: name, grupo: party });
      else (grupos[party] ??= []).push(name);
      continue;
    }
    // The table without groups: "NAME SÍ|NO". Staff and the chair are listed too.
    // A remark may follow the name: "Antonio Lara Falcón. No se incorpora hasta las 9,13 h. SÍ".
    const bare = mode === "table" ? line.match(/^([\p{L}][^()]{4,140}?)\s+(S[ÍI]|NO)$/u) : null;
    if (bare) {
      const name = titleCase(bare[1].split(/\.\s|,/)[0].replace(/\.$/, "").trim());
      if (staff.has(nameKey(name)) || (presidente && nameKey(name) === nameKey(presidente))) continue;
      if (/^NO$/i.test(bare[2])) ausentes.push({ concejal: name, grupo: null });
      else sinGrupo.push(name);
      continue;
    }
    const n = line.match(NAME_LINE);
    if (!n) continue;
    // "Name, Concejala del Grupo X" (absences); "Name, incorporándose a las 13:10" (remarks).
    // "Name, Concejala del Grupo X", "Name grupo X.", "Name (X)".
    const [full, named] = n[1].split(/\s*,?\s+(?:concejal\w*\s+)?(?:del?\s+)?grupo\s+/i);
    const ofGroup = named ?? line.match(/\(\s*((?:grupo\s+)?(?:PSOE|PP|Vox|IU|Cs|Podemos|Adelante|Popular|Socialista|Izquierda Unida|Ciudadanos)[^)]*)\)/i)?.[1];
    const notHere = /\(\s*no\s+asist/i.test(line);
    const name = titleCase(full.replace(/\s*\(.*$/, "").replace(/\s*[,:].*$/, "").replace(/[.,\s]+$/, "").trim());
    if (mode === "president" && !presidente) presidente = name;
    else if (mode === "group" && group && notHere) ausentes.push({ concejal: name, grupo: group });
    // A name listed twice in a group (a slip of the minutes) is one councillor.
    else if (mode === "group" && group && !grupos[group].some((g) => nameKey(g) === nameKey(name))) grupos[group].push(name);
    else if (mode === "absent") ausentes.push({ concejal: name, grupo: ofGroup ? groupName(ofGroup) : absentGroup });
  }
  return { grupos, ausentes, presidente, sinGrupo };
}

// "Grupos PSOE (11), Grupo Popular (2) y Grupo VOX Gines (1)" → votes.
function votesIn(segment: string): Voto[] {
  const out: Voto[] = [];
  for (const m of segment.matchAll(/((?:grupos?\s+)?[A-ZÁÉÍÓÚÑ][\wÁÉÍÓÚÑáéíóúñ.\- ]{1,60}?)\s*\((\d{1,2})\)/gi)) {
    const name = groupName(m[1].replace(/^.*\b(?:y|e|,)\s+(?=(?:del?\s+)?grupo)/i, "").replace(/^.*?\b(?=grupos?\b)/i, ""));
    if (!name || /miembros|concejal/i.test(name)) continue;
    const prev = out.find((v) => v.grupo === name);
    if (prev) prev.concejales += Number(m[2]);
    else out.push({ grupo: name, concejales: Number(m[2]) });
  }
  return out;
}

// A vote of the Pleno, as the minutes state it: "se pasa al turno de votación, con la asistencia
// de quince miembros de los diecisiete…, y con el voto a favor de … PSOE (12) …, la abstención de
// … Popular (2) y el voto en contra de … VOX (1), con el quórum de MAYORÍA ABSOLUTA …,
// declarándola la Presidencia aprobada, adoptándose el siguiente acuerdo: …". One sentence per vote;
// what an item adopts or quotes ("la Mesa de Negociación … aprueba por unanimidad") is not a vote.
export type Votacion = {
  llamada: boolean; // called to vote or with seat counts, not just a mention of a vote
  urgencia: boolean; // the vote on taking the matter by urgency, not on the matter itself
  enmienda: boolean; // the vote on an amendment
  varias: boolean; // one sentence for several votes ("…respecto del acta de… y el voto favorable de…")
  unanimidad: boolean;
  aFavor: Voto[];
  enContra: Voto[];
  abstencion: Voto[];
  declarado: "aprobado" | "rechazado" | null; // what the Presidency declares, when it says
  presentes: number | null; // "con la asistencia de quince miembros de los diecisiete"
  texto: string;
  antes: string; // the sentences since the previous vote: what is put to the vote
  despues: string; // the next sentences: what the vote adopts
};

// The call to vote, in every wording found in the minutes.
const CALL = /s\s?omet\w*\s+(?:\S+\s+){0,14}?a\s+(?:su\s+)?votaci[óo]n|turno\s+de\s+votaci[óo]n|pas\w*\s+(?:directamente\s+)?a\s+(?:la\s+)?votaci[óo]n|procede\s+a\s+(?:la\s+)?votaci[óo]n|abre\s+(?:el\s+)?turno\s+de\s+votaci/i;
const QUORUM = /qu[óo]rum/i;
const UNANIMITY = /\bu\s?nanimidad\b/i;
const DECLARED = /declar[áa]\w*|\bquedan?\s+aprobad|aprecia\w*\s+la\s+urgencia|ratificad|aceptad|\bes\s+(?:aprobad|rechazad|desestimad)|aprob[áa]ndose|desestim[áa]ndose|rechaz[áa]ndose/i;
const REJECTED = /\bno\s+(?:(?:es|queda|resulta|ha\s+sido)\s+)?aprobad|\bno\s+se\s+aprecia|\bno\s+siendo\s+(?:considerad|apreciad|aprobad)|\bno\s+se\s+aprueba|\bno\s+prospera|\brechazad|\bdesestimad|rechaz[áa]ndose|desestim[áa]ndose/i;
const APPROVED = /aprobad|aprob[áa]ndose|se\s+aprueba|aceptad|ratificad|aprecia\w*\s+la\s+urgencia/i;
// Votes counted in words, without groups (elections of the Juez de Paz): "por mayoría absoluta …,
// con doce votos a favor y tres abstenciones".
const WORD_COUNT = /\bpor\s+mayor[íi]a\b.{0,120}?\bcon\s+(?:\d{1,2}|[a-zé]+)\s+votos?\s+a\s+favor/i;

// The groups' names as the minutes write them.
const PARTY = "PSOE|socialista|popular|PP|VOX|Izquierda\\s+Unida|IU|Ciudadanos|Adelante";
const KNOWN = /^(?:PSOE|PP|Vox|IU|Cs|Podemos|Adelante)$/;
// Where each list starts. "votando a favor", "los votos en contra", "la abstención (de)", "se abstiene".
const LIST = /\b(?:(?:votos?|votando)\s+)?a\s+favor\b|\bvotos?\s+favorables?\b|\b(?:en|a)\s+contra\b|\babs?t?enci[óo]\d?n(?:es|s)?\b|\bse\s+abstien\w*/gi;
// Where the lists end.
const LISTS_END = /,?\s*(?:con\s+el\s+)?qu[óo]rum\b|,?\s*(?:por\s+)?unanimidad\b|,?\s*declar[áa]\w*|,?\s*produci[ée]ndose\b|,?\s*obtenid[ao]\s+en\s+votaci|,?\s*(?:la\s+propuesta\s+)?se\s+declara|,?\s*adopt[áa]ndose|,?\s*quedando\b/gi;
// One councillor of a group voting apart from it: "PSOE (11) (exceptuando al Sr. Alcalde, que se
// abstiene)". The group's seat count is of those who voted with it.
const EXCEPT = /\(\s*(\d{1,2})\s*\)\s*,?\s*\(?\s*exceptuando\s+(?:al?|a\s+la)\s+[^()]{0,90}?,?\s*que\s+(se\s+abstiene|vota\s+en\s+contra|vota\s+a\s+favor)\s*\)?/gi;

// The minutes' running text without page furniture, abbreviations or seat counts split by the
// PDF ("PSOE (1 3 )", "PSOE (13, la abstención", "PP ( 1 y Grupo VOX").
function voteText(body: string): string {
  const kept = body.split("\n").filter((l) => !PAGE_FURNITURE.test(l.trim()));
  return unabbreviate(kept.join(" ").replace(/\s+/g, " "))
    .replace(/\(\s*(\d)\s?(\d)?\s*\)/g, (_, a, b = "") => `(${a}${b})`)
    .replace(/\(\s*(\d{1,2})\s*(?=,|\by\b|\be\b)/g, "($1) ")
    .replace(/\bGrupo(?=[A-ZÁÉÍÓÚÑ])/g, "Grupo ")
    // The coalition by its name alone, so that its parties do not read as more groups.
    .replace(/\bAdelante\s+Gines\s*:\s*Podemos(?:\s+Gines)?,?\s+Izquierda\s+Unida(?:\s+Andaluc[íi]a)?/gi, "Adelante Gines");
}

// Sentences, and a break before what the vote adopts ("adoptándose el siguiente acuerdo:", "Por todo
// ello, el Pleno … ACUERDA", "da lectura de la moción: “…") so that what an item says or adopts is
// never read as part of the vote.
function sentences(flat: string): string[] {
  const cuts = [0];
  for (const m of flat.matchAll(/\.\s+(?=[A-ZÁÉÍÓÚÑ¿“"«])|(?:siguiente\s+)?acuerdos?\s*:\s*|\bACUERDA\b\s*:?\s*|:\s*(?=[“"«])|(?=\bPor todo ello\b)/g)) cuts.push(m.index! + m[0].length);
  cuts.push(flat.length);
  const out: string[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const text = flat.slice(cuts[i], cuts[i + 1]).trim();
    if (text) out.push(text);
  }
  return out;
}

const kindOf = (mark: string): "aFavor" | "enContra" | "abstencion" => (/favor/i.test(mark) ? "aFavor" : /contra/i.test(mark) ? "enContra" : "abstencion");

function listsOf(text: string) {
  const lists = { aFavor: [] as Voto[], enContra: [] as Voto[], abstencion: [] as Voto[] };
  // Councillors voting apart from their group, taken out first so that their "se abstiene" does not
  // open a list.
  const apart: { at: number; kind: ReturnType<typeof kindOf> }[] = [];
  const clean = text.replace(EXCEPT, (_, n: string, how: string, at: number) => {
    apart.push({ at, kind: /abstiene/i.test(how) ? "abstencion" : kindOf(how) });
    return `(${n})`.padEnd(_.length, " ");
  });
  const first = clean.search(new RegExp(LIST.source, "i"));
  if (first < 0) return { ...lists, varias: false, sinCifra: [] };
  LISTS_END.lastIndex = first;
  const end = LISTS_END.exec(clean)?.index ?? clean.length;
  const scope = clean.slice(0, end);
  const marks = [...scope.matchAll(LIST)].map((m) => ({ at: m.index!, end: m.index! + m[0].length, kind: kindOf(m[0]) }));
  // A group in the same list twice: several votes in one sentence. (A group in two lists is a
  // group that split: "…el Sr. Concejal del grupo PSOE D. … (1)" voting apart.)
  let varias = false;
  // A group named without its seats ("a favor de los Sres. Concejales integrantes del Grupo PSOE").
  const sinCifra: { kind: ReturnType<typeof kindOf>; grupo: string }[] = [];
  const named = new Set<string>();
  marks.forEach((m, i) => {
    const seg = scope.slice(m.end, marks[i + 1]?.at ?? scope.length);
    const found = votesIn(seg).filter((v) => v.concejales > 0 && KNOWN.test(v.grupo));
    for (const v of found) {
      if (lists[m.kind].some((o) => o.grupo === v.grupo)) varias = true;
      lists[m.kind].push(v);
    }
    // A councillor voting apart, named or counted without a seat list: "…y el concejal del
    // grupo PSOE D. Miguel Ángel Antúnez", "…y de (1) Concejal del grupo PSOE".
    for (const c of seg.matchAll(new RegExp(`\\bconcejal[ae]?\\s+del?\\s+(?:grupo\\s+(?:municipal\\s+)?)?(?:del?\\s+)?(${PARTY})\\b(?:\\s+(?:D|Dª|Don|Doña)\\s+(?:[A-ZÁÉÍÓÚÑ][\\p{L}]+\\s*){1,4})?`, "giu"))) {
      if (/^\s*\(\s*\d/.test(seg.slice(c.index! + c[0].length))) continue; // with its seats: read above
      const before = seg.slice(0, c.index).match(/\((\d{1,2})\)\s*$/);
      const grupo = groupName(c[1]);
      const prev = lists[m.kind].find((v) => v.grupo === grupo && before);
      if (before && !prev) lists[m.kind].push({ grupo, concejales: Number(before[1]) });
      else if (!before) lists[m.kind].push({ grupo, concejales: 1 });
      named.add(`${m.kind}|${grupo}`);
    }
    // Groups named without seats: "…y la abstención de los grupos Izquierda Unida Gines (1) y Grupo VOX Gines,".
    for (const g of seg.matchAll(new RegExp(`\\b(${PARTY})\\b`, "gi"))) {
      const grupo = groupName(g[1]);
      if (!lists[m.kind].some((v) => v.grupo === grupo) && !named.has(`${m.kind}|${grupo}`) && !sinCifra.some((x) => x.grupo === grupo)) sinCifra.push({ kind: m.kind, grupo });
    }
  });
  for (const a of apart) {
    const group = votesIn(scope.slice(0, a.at + 4)).pop()?.grupo;
    if (group) lists[a.kind].push({ grupo: group, concejales: 1 });
  }
  return { ...lists, varias, sinCifra };
}

function presentesOf(text: string): number | null {
  const m = text.match(/asistencia\s+de\s+(?:los\s+)?(\d{1,2}|[a-zé]+)\s+(?:(?:miembros|concejales)\s+)?(?:presentes\s+)?(?:de\s+(?:los|las)\s+(?:\d{1,2}|[a-zé]+)\b|que\s+de\s+(?:hecho|derecho))/i);
  return m ? number(m[1]) || null : null;
}

export function voteStatements(body: string): Votacion[] {
  const out: Votacion[] = [];
  const all = sentences(voteText(body));
  let prevAt = -1;
  for (const [i, text] of all.entries()) {
    if (!/votaci|\bvot[oa]|qu[óo]rum|unanimidad/i.test(text)) continue;
    const call = text.match(CALL);
    const { varias, sinCifra, ...lists } = listsOf(text);
    const presentes = presentesOf(text);
    // One group without its seats: those present less everyone else's.
    if (sinCifra.length === 1 && presentes) {
      const rest = presentes - [...lists.aFavor, ...lists.enContra, ...lists.abstencion].reduce((n, v) => n + v.concejales, 0);
      if (rest > 0) lists[sinCifra[0].kind].push({ grupo: sinCifra[0].grupo, concejales: rest });
    }
    const counted = lists.aFavor.length + lists.enContra.length + lists.abstencion.length > 0;
    const unanimous = UNANIMITY.test(text);
    const words = WORD_COUNT.test(text);
    // A vote: its seats, its quorum, or a call or declaration with unanimity. A quorum in an
    // agreement ("…exige el quórum de mayoría absoluta") is not, without a call or a declaration.
    const isVote =
      (counted && (Boolean(call) || QUORUM.test(text) || DECLARED.test(text) || /\bvot/i.test(text))) ||
      (QUORUM.test(text) && (Boolean(call) || DECLARED.test(text))) ||
      (unanimous && (Boolean(call) || DECLARED.test(text))) ||
      words;
    if (!isVote) continue;
    // "…aprobándose por UNANIMIDAD de los asistentes. Voto a favor de … PSOE (13) …": the seats of
    // the unanimous vote just declared, in the next sentence, not a second vote.
    const prev = out[out.length - 1];
    if (!call && counted && prev && prevAt === i - 1 && prev.unanimidad && !prev.aFavor.length && !lists.enContra.length && !lists.abstencion.length) {
      prev.aFavor = lists.aFavor;
      prev.presentes ??= presentes;
      prev.texto = `${prev.texto} ${text}`;
      prevAt = i;
      continue;
    }
    const start = prevAt + 1;
    prevAt = i;
    // What is voted: from the call to the first seat count or attendance. A note before the call
    // ("Declarada la urgencia, …") is not.
    const from = call ? call.index! : 0;
    const rest = text.slice(from);
    const stop = rest.search(/asistencia|\(\s*\d|\ba\s+favor\b|votos?\s+favorables?/i);
    const head = rest.slice(0, stop >= 0 ? stop : rest.length).replace(/declarada\s+la\s+urgencia/gi, "");
    out.push({
      llamada: Boolean(call) || counted,
      // Older minutes take the urgency and the matter in one vote: "…declarándola la Presidencia
      // aceptada, adoptándose el siguiente acuerdo:".
      // "…procede someter previamente al Pleno la ratificación de su urgencia. [Justification.]
      // Esta es sometida a votación…": the pronoun stands for the urgency named just before.
      urgencia:
        (/urgencia|inclusi[óo]n\s+(?:en|del?)\s+(?:el\s+)?orden\s+del\s+d[íi]a/i.test(head) ||
          /aprecia\w*\s+la\s+urgencia/i.test(text) ||
          // "…plantea la urgencia del asunto, … se somete a votación la ratificación del presente
          // asunto, … se ratifica la inclusión en el debate y votación del presente punto".
          /ratificaci[óo]n\s+del\s+(?:presente\s+)?asunto|ratifica\s+la\s+inclusi[óo]n/i.test(text) ||
          (/^(?:[ÉE]sta|La\s+misma|Dicha\s+urgencia)\s+(?:es\s+)?sometid/i.test(text) && /urgencia/i.test(all.slice(Math.max(0, i - 2), i).join(" ")))) &&
        !/adopt[áa]ndose\s+(?:el\s+)?siguiente\s+acuerdo/i.test(text),
      enmienda: /enmienda/i.test(head),
      varias,
      unanimidad: unanimous && !lists.enContra.length && !lists.abstencion.length,
      ...lists,
      declarado: REJECTED.test(text) ? "rechazado" : APPROVED.test(text) || words ? "aprobado" : null,
      presentes,
      texto: text,
      antes: all.slice(start, i).join(" "),
      despues: all.slice(i + 1, i + 3).join(" ")
    });
  }
  return out;
}

// The vote that decides an item: its last one on the matter itself, after any vote on the urgency
// or on amendments. The urgency vote decides only an item about urgency ("Ratificación de la
// urgencia de la sesión", "Inclusión por la vía de urgencia de asuntos…").
// What a vote is on, when an item holds several: the minutes it approves. First the minutes put to
// the Pleno before it ("somete a consideración … el acta de la sesión extraordinaria y urgente
// celebrada el día 23 de febrero de 2023"), which the agenda title follows; else what the vote
// adopts ("PRIMERO: Aprobar el borrador del acta de la sesión ordinaria celebrada el día 30 de
// noviembre de 2023"); else the last minutes named before the vote.
const MINUTES = /\bactas?\s+de\s+(?:la|las)\s+sesi[óo]n(?:es)?\s+(.{0,60}?)\s*,?\s+celebrada\s+el\s+d[íi]a\s+(\d{1,2})\s+de\s+([a-záéíóú]+)(?:\s+de\s+(\d{4}))?/gi;
export function matterOf(v: Votacion): string | null {
  const flat = (t: string) => t.replace(/\s+/g, " ").replace(/\bde\s+l\s+acta/gi, "del acta");
  const before = flat(`${v.antes} ${v.texto}`);
  const put = before.search(/somete\s+a\s+(?:la\s+)?consideraci[óo]n(?![\s\S]*somete\s+a\s+(?:la\s+)?consideraci[óo]n)/i);
  const adopted = flat(v.despues).match(/^.{0,80}?\baprobar\s+(?:el\s+)?(?:borrador\s+)?(?:del?\s+)?(?:las?\s+)?acta.{0,160}/i)?.[0];
  const named = [...before.matchAll(MINUTES)];
  const m = (put >= 0 && [...before.slice(put).matchAll(MINUTES)][0]) || (adopted && [...adopted.matchAll(MINUTES)][0]) || named[named.length - 1];
  if (!m) return null;
  const kind = m[1].replace(/\bextra\s+ordinaria/gi, "extraordinaria").toLowerCase().trim();
  return `Acta de la sesión ${kind ? `${kind} ` : ""}del ${Number(m[2])} de ${m[3].toLowerCase()}${m[4] ? ` de ${m[4]}` : ""}`;
}

export function decidingVote(list: Votacion[], aboutUrgency: boolean): Votacion | null {
  // A vote called or counted first: a mention after it ("…se declara aprobada" in what the item
  // adopts) does not replace it.
  const pool = list.some((v) => v.llamada) ? list.filter((v) => v.llamada) : list;
  const last = (ok: (v: Votacion) => boolean) => [...pool].reverse().find(ok) ?? null;
  return last((v) => !v.urgencia && !v.enmienda) ?? last((v) => !v.urgencia) ?? (aboutUrgency ? last(() => true) : null);
}

function itemKind(title: string): Punto["tipo"] {
  if (/ruegos\s+(?:y\s+)?preguntas/i.test(title)) return "ruegos";
  // "Aprobación del acta…", "APROBACIÓN, SI PROCEDE, DEL BORRADOR DEL ACTA…", "Aprobación borrador del acta…".
  if (/^aprobaci[óo]n,?\s+(?:si procede,?\s+)?(?:(?:del?|los?|las?)\s+)*(?:borrador(?:es)?\s+)?(?:(?:del?|los?|las?)\s+)*actas?\b/i.test(title)) return "acta";
  if (/moci[óo]n|proposici[óo]n\s+(?:del?\s+)?grupo|grupo\b.{0,30}proposici[óo]n/i.test(title)) return "mocion";
  if (/dar cuenta|dar conocimiento|daci[óo]n de cuenta|toma de conocimiento|informe trimestral|resoluciones de (?:la )?alcald/i.test(title)) return "dacion";
  if (/asuntos? urgentes?|urgencia(?!s? social)/i.test(title)) return "urgencia";
  if (/propuesta|aprobaci[óo]n|modificaci[óo]n|declaraci[óo]n|nombramiento|designaci[óo]n|ratificaci|elecci[óo]n/i.test(title)) return "propuesta";
  return "otro";
}

// Titles whose letters the PDF spaced apart ("MOCIÓN C O N J U N T A D E L O S G R U P O S P S O E"):
// each run of single characters is joined again and cut into the words of a heading (the fewest
// that cover it); a run the lexicon cannot cut whole is left as the PDF has it.
const LEXICON = new Set(["CONJUNTA", "CONJUNTO", "DE", "DEL", "LOS", "LAS", "LA", "EL", "Y", "E", "EN", "A", "AL", "GRUPO", "GRUPOS", "MUNICIPAL", "MUNICIPALES", "PSOE", "PP", "VOX", "IU", "ADELANTE", "GINES", "PODEMOS", "IZQUIERDA", "UNIDA", "ANDALUCÍA", "POPULAR", "CIUDADANOS", "SOCIALISTA", "PARTIDO", "MOCIÓN", "MANIFIESTO", "DECLARACIÓN", "INSTITUCIONAL"]);
function cutWords(letters: string): string[] | null {
  const best: (string[] | null)[] = [[]];
  for (let i = 1; i <= letters.length; i += 1) {
    best[i] = null;
    for (let j = Math.max(0, i - 13); j < i; j += 1) {
      const word = letters.slice(j, i).toUpperCase();
      const prev = best[j];
      if (prev && LEXICON.has(word) && (!best[i] || prev.length + 1 < best[i]!.length)) best[i] = [...prev, letters.slice(j, i)];
    }
  }
  return best[letters.length];
}
export function respaceTitle(title: string): string {
  // A word cut by the PDF inside a heading word ("MOCI ÓN CONJUNTA").
  title = title.replace(/\bMOCI\s+[ÓO]\s*N\b|\bMOCI[ÓO]\s+N\b/g, "MOCIÓN");
  return title.replace(/(?<!\S)(?:\S ){3,}\S(?!\S)/g, (run) => {
    const out: string[] = [];
    for (const piece of run.replace(/ /g, "").split(/([^\p{L}]+)/u)) {
      if (!piece) continue;
      if (!/\p{L}/u.test(piece)) { out.push(piece); continue; }
      const words = cutWords(piece);
      if (!words) return run;
      out.push(words.join(" "));
    }
    // Punctuation sticks to the word before it; an opening quote to the word after it.
    return out.join(" ").replace(/\s+([,.:;”»)])/g, "$1").replace(/([,.:;])(?=[“«(])/g, "$1 ");
  }).replace(/([“«(])\s+/g, "$1");
}

function proposer(title: string, body: string): string | null {
  const t = title.replace(/\s+/g, " ");
  // "GRUPO POPULAR. MOCIÓN …", "GRUPO MUNICIPAL VOX: …"
  const lead = t.match(/^GRUPO\s+(?:MUNICIPAL\s+)?(?:DEL?\s+)?(?:PARTIDO\s+)?([^.:“"(]{2,50}?)\s*[.:“"(]/i);
  if (lead && !/conjunta/i.test(lead[1])) return groupName(lead[1]);
  if (/moci[óo]n\s+conjunta|conjunt[oa]\s+de\s+(?:los\s+|todos\s+los\s+)?grupos|grupos\s+municipales/i.test(t)) return "Varios grupos";
  // A known group named anywhere in the title: "MOCIÓN 2. GRUPO POPULAR.", "Moción grupo VOX - …".
  const any = t.match(/grupo\s+(?:municipal\s+)?(?:del?\s+)?(?:partido\s+)?(popular|socialista|psoe|pp|vox|izquierda unida|iu|ciudadanos|cs|podemos|adelante)\b/i);
  if (any) return groupName(any[1]);
  // "MOCIÓN DEL GRUPO VOX: …", "MOCIÓN IZQUIERDA UNIDA: …", "Moción que presenta el grupo …"
  // "MOCIÓN PATRICA. PSOE": the group after the title.
  const tail = t.match(/[.\-–]\s*(PSOE|PP|VOX|IU|Ciudadanos|Cs|Adelante Gines)\.?$/i);
  if (tail) return groupName(tail[1]);
  const m = `${t} ${body.slice(0, 600)}`.match(/(?:moci[óo]n|propuesta)\s+(?:que\s+presenta\s+)?(?:el\s+)?(?:del?\s+)?(?:grupo\s+(?:municipal\s+)?(?:del?\s+)?)?((?:partido\s+)?[A-ZÁÉÍÓÚÑ][^,.(:“"]{1,50}?)\s*(?:[:,.(“"]|\s+(?:sobre|para|relativa|en relaci[óo]n|de apoyo|por|relativo|instando|a favor|contra)\b)/i);
  const g = m ? groupName(m[1]) : null;
  if (g && (KNOWN.test(g) || /grupo/i.test(m![0]))) return g;
  // A title without its group: the text says who brings it ("la portavoz del Grupo Izquierda
  // Unida Gines … lee y expone esta moción", "el Grupo Municipal de Izquierda Unida … propone al
  // Pleno"). Only a known group, and only in the sentence that presents the motion.
  const by = body.replace(/(?<![\p{L}])(Dª|Dña|D|Sra?)\./gu, "$1").match(new RegExp(`portavoz\\s+del\\s+(?:grupo\\s+(?:municipal\\s+)?(?:de\\s+|del\\s+)?)(${PARTY})[^.]{0,160}?\\b(?:lee|expone|presenta|defiende)\\b[^.]{0,40}?\\bmoci[óo]n|\\bgrupo\\s+(?:municipal\\s+)?(?:de\\s+|del\\s+)?(${PARTY})[^.]{0,80}?\\b(?:propone\\s+al\\s+pleno|eleva\\s+a(?:l)?\\s+pleno|presenta\\s+(?:la\\s+siguiente|esta)\\s+moci[óo]n)`, "i"));
  if (by) {
    const found = groupName(by[1] ?? by[2]);
    if (KNOWN.test(found)) return found;
  }
  return null;
}

function result(kind: Punto["tipo"], body: string, vote: Votacion | null): Punto["resultado"] {
  // "DAR CUENTA Y RATIFICACIÓN DE DECRETO…": a dación with a vote of its own takes its result.
  if (kind === "dacion" && !vote) return "enterado";
  // Withdrawn, or left for a later session by its proponent ("prefiere que el asunto se deje para
  // el próximo pleno"): not decided in this one.
  if (/\bse retira\b|queda retirad|retirad[oa] (?:del orden|la moci)|\bretira (?:este|el) punto|\bretira (?:la|esta) moci[óo]n|\bla\s+moci[óo]n\s+la\s+retira\b|\bse\s+deje\s+para\s+el\s+pr[óo]ximo\s+pleno/i.test(body)) return "retirado";
  if (vote?.declarado) return vote.declarado;
  if (vote?.unanimidad) return "aprobado";
  const favor = (vote?.aFavor ?? []).reduce((s, v) => s + v.concejales, 0);
  const contra = (vote?.enContra ?? []).reduce((s, v) => s + v.concejales, 0);
  if (favor || contra) return favor > contra ? "aprobado" : "rechazado";
  if (kind === "dacion" || /se dan? por enterad|quedan?\s+enterad|toma(?:n)?\s+conocimiento/i.test(body)) return "enterado";
  return null;
}

// Agenda items: "1.-Title" lines numbered 1, 2, 3… in order. A motion's own numbered points
// look the same, so the next number only opens an item once the current one has closed (a
// vote or "se da cuenta"), or when the line reads as a heading.
const CALL_OR_COUNT = /somet\w*\s+a\s+votaci[óo]n|sometiéndose\s+a\s+votaci[óo]n|con el voto a favor|votos? a favor de|qu[óo]rum de/i;
const CLOSED = /somet\w*\s+a\s+votaci[óo]n|con el voto a favor|votos? a favor de|con la abstenci[óo]n|con el voto en contra|qu[óo]rum de|por unanimidad|se da cuenta|quedan?\s+enterad|dan? por enterad|darse por enterad|toma(?:n)?\s+(?:conocimiento|raz[óo]n)|se retira|la retira|se\s+deje\s+para\s+el\s+pr[óo]ximo\s+pleno|queda(?:n)?\s+(?:aprobad|informad)|no se produce|sin intervenciones|ruegos y preguntas/i;
// Words an agenda heading starts with; any line in capitals reads as a heading too.
const HEADING_WORD = /^(?:grupo\b|expediente\b|expte\.?|moci[óo]n|mociones|propuesta|proposici[óo]n|daci[óo]n|dar cuenta|ruegos|asuntos? urgente|aprobaci[óo]n|inclusi[óo]n por (?:la )?v[íi]a de urgencia|toma de posesi[óo]n|designaci[óo]n|elecci[óo]n|declaraci[óo]n|nombramiento|ratificaci[óo]n|modificaci[óo]n|informe|cuenta general|presupuesto|ordenanza|reconocimiento|sorteo|conocimiento|resoluciones|decretos)/i;
// Words only an agenda heading starts with, in any case ("Dar cuenta de Decretos", "Moción grupo
// VOX - …"); "Informe de Vida Laboral…" may be an entry of a list.
const AGENDA_WORD = /^(?:dar cuenta|daci[óo]n de cuenta|moci[óo]n|mociones|propuesta|proposici[óo]n|expediente|expte\.?|aprobaci[óo]n|ruegos|inclusi[óo]n por (?:la )?v[íi]a de urgencia|asuntos? urgentes?)\b/i;
const HEADING = new RegExp(`${HEADING_WORD.source}|^[^a-záéíóúñ]{12,}$`, "i");
// "13.1.- …" (an urgent matter under item 13) is not item 13.
// "10º:- APROBACIÓN…" is written with a colon too.
const NUMBERED = /^(\d{1,2})(?!\s*\.\s*\d)\s*([.ºª°:]*)\s*([-–.])\s*(.{3,})$/;
// "C) RUEGOS Y PREGUNTAS", "RUEGOS Y PREGUNTAS", "13ª.- Ruegos y preguntas."
export const QUESTIONS = /^(?:[A-Z]\)\s*)?(?:\d{1,2}\s*[.ºª°]*\s*[-–.]\s*)?ruegos\s+(?:y\s+)?preguntas\.?:?$/i;
// Header and footer of every page, which can fall in the middle of a title.
const PAGE_FURNITURE = /^(?:Ayuntamiento de [\p{L} ]+|.*\bTfno\.?.*|P[áa]gina \d+ de \d+|SECRETAR[ÍI]A)$/u;
const FILE_LEAD = /^(?:expediente|expte\.?)\s*(?:n\.?\s*[º°o]\.?)?\s*:?\s*\d{1,6}\s*\/\s*20\d{2}\.?\s*/i;
// The lettered parts of an ordinary session. Some minutes number the items inside them
// ("4.- Dar cuenta de Decretos"); others head them without a number: the first line of the
// control part ("Dar cuenta de Decretos de Alcaldía.") and each motion by its title in capitals.
const PART = /^[A-F]\)\s*(PARTE\s+RESOLUTIVA|ACTIVIDAD\s+DE\s+CONTROL|MOCIONES)\.?$/i;
const UNNUMBERED_MOTION = /^MOCI[ÓO]N\s+[^a-záéíóúñ]{15,}$/;

// A number whose digits the PDF spaced apart: "1 3 .- RUEGOS PREGUNTAS".
// "PUNTO PRIMERO.- CONSTITUCIÓN DEL AYUNTAMIENTO" (constitutive sessions): read as "1.- …". Only
// after "PUNTO": an agreement's "PRIMERO: Aprobar…" is not an item.
const ORDINALS = ["PRIMERO", "SEGUNDO", "TERCERO", "CUARTO", "QUINTO", "SEXTO", "S[ÉE]PTIMO", "OCTAVO", "NOVENO", "D[ÉE]CIMO"];
const ORDINAL_HEADING = new RegExp(`^PUNTO\\s+(${ORDINALS.join("|")})\\s*([.:]?\\s*[-–]|[.:])\\s*(?=\\S)`, "i");
const joinDigits = (line: string) =>
  line
    .replace(/^(\d) (\d)(?=\s*[.ºª°]*\s*[-–])/, "$1$2")
    .replace(ORDINAL_HEADING, (_, word: string) => `${ORDINALS.findIndex((o) => new RegExp(`^${o}$`, "i").test(word)) + 1}.- `);

function splitByHeadings(lines: string[]) {
  const items: { numero: number; titulo: string; body: string[]; lead?: string[]; sinNumero?: boolean }[] = [];
  const used = new Set<number>();
  let expect = 1;
  let previous = "";
  let plain = 0; // items headed "N." rather than "N.-" or "Nº"
  // Inside a lettered part: which one, whether its first line is still to come, and the lines
  // that introduce it ("El Sr. Alcalde … dar cuenta de las Mociones políticas siguientes:"),
  // which belong to its first item, not to the last item of the part before.
  let part: { name: string; fresh: boolean; held: string[]; holding: boolean } | null = null;
  const open = (item: (typeof items)[number]) => {
    if (part?.held.length) item.lead = part.held;
    if (part) { part.held = []; part.holding = false; }
    items.push(item);
  };
  for (const raw of lines) {
    const line = joinDigits(raw.trim());
    if (PAGE_FURNITURE.test(line)) continue;
    const last = items[items.length - 1];
    // The questions close the session: what follows (annexes) has no items.
    if (last && /ruegos\s+(?:y\s+)?preguntas/i.test(last.titulo)) {
      last.body.push(line);
      continue;
    }
    // Some minutes head the questions without a number ("C) RUEGOS Y PREGUNTAS"), or with one out
    // of step ("12. RUEGOS Y PREGUNTAS." after item 9 and its 9.1–9.4): the last item either way.
    const qNum = QUESTIONS.test(line) ? line.match(NUMBERED) : null;
    if (last && qNum && Number(qNum[1]) > expect && last.body.some((b) => b.trim())) {
      open({ numero: Number(qNum[1]), titulo: "Ruegos y preguntas", body: [] });
      used.add(Number(qNum[1]));
      expect = Number(qNum[1]) + 1;
      continue;
    }
    if (last && QUESTIONS.test(line) && !NUMBERED.test(line)) {
      open({ numero: expect, titulo: "Ruegos y preguntas", body: [], sinNumero: true });
      used.add(expect);
      expect += 1;
      continue;
    }
    const partHead = line.match(PART);
    if (partHead) {
      // Lines held for a part that opened no item stay with the item they followed.
      if (part?.held.length && last) last.body.push(...part.held);
      part = last && !/resolutiva/i.test(partHead[1]) ? { name: partHead[1].toLowerCase(), fresh: true, held: [], holding: true } : null;
      previous = line;
      continue;
    }
    if (part && line && !NUMBERED.test(line) && last && CLOSED.test(last.body.join(" "))) {
      const control = part.fresh && /actividad/.test(part.name) && line.length <= 110 && /^(?:dar cuenta|daci[óo]n)/i.test(line);
      const motion = /mociones/.test(part.name) && UNNUMBERED_MOTION.test(line);
      if (control || motion) {
        open({ numero: expect, titulo: line.replace(/[.:]$/, ""), body: [], sinNumero: true });
        used.add(expect);
        expect += 1;
        part.fresh = false;
        previous = line;
        continue;
      }
    }
    if (part && line) part.fresh = false;
    // A matter brought in by urgency between two items, headed without a number ("PUNTO URGENTE:
    // NUEVOS MIEMBROS …" between "7º" and "9º"): the next item, once the current one has closed.
    const urgent = line.match(/^(?:PUNTO|ASUNTO)\s+(?:URGENTE|DE\s+URGENCIA)\s*[:.\-–]+\s*(\S.{2,})$/i);
    if (urgent && last && CLOSED.test(last.body.join(" "))) {
      open({ numero: expect, titulo: urgent[1].trim(), body: [], sinNumero: true });
      used.add(expect);
      expect += 1;
      previous = line;
      continue;
    }
    const before = previous;
    if (line) previous = line;
    const m = line.match(NUMBERED);
    // An entry of a table of contents ("6.- Aprobación del PAI ........ 50") is not a heading.
    // A text pasted into an item (bases, a regulation, the documents a form asks for) numbers
    // its own entries: "5.- PERSONAS BENEFICIARIAS" right after "4. CONCEPTOS SUBVENCIONABLES"
    // goes on with that list when it is written like the list ("N.-" or "N."). A title in
    // capitals worded as an agenda heading ("5- DAR CUENTA Y RATIFICACIÓN…") still opens an item.
    const listGoesOn = (k: RegExpMatchArray) => {
      const n = Number(k[1]);
      const title = k[4].trim().replace(/^[-–.\s]+/, "");
      const core = title.replace(FILE_LEAD, "");
      if (n < 2 || FILE_LEAD.test(title) || AGENDA_WORD.test(core) || (HEADING_WORD.test(core) && core.slice(0, 30) === core.slice(0, 30).toUpperCase())) return false;
      const numbered = (items[items.length - 1]?.body ?? []).map((b) => b.match(NUMBERED)).filter((x): x is RegExpMatchArray => !!x);
      if (Number(numbered[numbered.length - 1]?.[1]) !== n - 1) return false;
      const run = [numbered[numbered.length - 1]];
      for (let i = numbered.length - 2; i >= 0 && Number(numbered[i][1]) === Number(run[0][1]) - 1; i -= 1) run.unshift(numbered[i]);
      const style = (x: RegExpMatchArray) => x[3] !== "." || /[ºª°]/.test(x[2]);
      return run.filter(style).length * 2 >= run.length === style(k);
    };
    // The agenda listed before the items ("ORDEN DEL DÍA / PUNTO PRIMERO.- … / PUNTO SEGUNDO.- …",
    // then "PUNTO PRIMERO.- …" with its text): when 1 comes again and nothing listed has a text
    // yet, the list was only the agenda, and the items start here.
    if (m && Number(m[1]) === 1 && items.length >= 2 && !items.some((it) => it.body.some((b) => b.trim()))) {
      items.length = 0;
      used.clear();
      expect = 1;
    }
    if (m && !/\.{4,}|…{2,}/.test(m[4]) && !listGoesOn(m)) {
      const n = Number(m[1]);
      const current = items[items.length - 1];
      const text = current ? current.body.join(" ") : "";
      const closed = !current || CLOSED.test(text);
      const title = m[4].trim().replace(/^[-–.\s]+/, "");
      // Adopted texts (regulations, bases) are pasted after the vote with their own numbering,
      // so after a closed item a plain sentence is still not a new item.
      const plainHeading = title.length <= 110 && !/[.;:,]$/.test(title) && !/^(?:se|el|la|los|las|en|de|del|por|para|que|un|una|con|sin|cuando|si|no)\b/i.test(title);
      const caps = title.replace(FILE_LEAD, "");
      const upper = /^[A-ZÁÉÍÓÚÑ"“«]/.test(caps) && caps.replace(/[^\p{L}]/gu, "").length >= 10 && caps.slice(0, 40) === caps.slice(0, 40).toUpperCase();
      // Headings in sentence case ("2.- Composición de los Grupos Políticos.") follow the end of
      // a paragraph; the items of a list ("1.- De 1 a 5 concejales: 75 €") do not.
      const marked = m[3] !== "." || /[ºª°]/.test(m[2]);
      // "N." right after "N-1." is the next entry of a list (sections of a form, articles).
      // Once the items are headed "N.-", a plain "N." in capitals is a section of an annex.
      const offStyle = items.length >= 2 && plain === 0;
      const listed = !marked && !HEADING_WORD.test(title) && (offStyle || (current?.body ?? []).slice(-15).some((b) => b.match(NUMBERED)?.[1] === String(n - 1)));
      // An item read out without a vote ("2.- Composición de los Grupos Políticos": the
      // secretary reads it) does not close: then the next number still heads an item when no
      // numbered line came before it in the current item, so it cannot continue a list.
      const noList = !!current && n >= 2 && !current.body.some((b) => { const k = b.match(NUMBERED); return !!k && Number(k[1]) < n; });
      const sentenceHeading = marked && (closed || noList) && title.length <= 110 && /^[A-ZÁÉÍÓÚÑ]/.test(title) && !/[;:,]$/.test(title) && !/^(?:se|el|la|los|las|en|de|del|por|para|que|un|una|con|sin|cuando|si|no)\b/i.test(title) && (!before || /[.”"»)]\s*“?$/.test(before)) &&
        // Not the next clause of a numbered list in the current item ("3º- Excluir…", "4º- Clasificar…"):
        // the last numbered line of the item is not N-1. Lists further up ("5. SUPLENTE: …" before
        // the agreement's closing paragraphs) do not stop "6.- Régimen de Retribuciones…".
        Number([...(current?.body ?? [])].reverse().map((b) => b.match(NUMBERED)?.[1]).find(Boolean) ?? 0) !== n - 1;
      if (n === expect && !listed && (!current || HEADING.test(title) || (closed && plainHeading && /^[A-ZÁÉÍÓÚÑ]/.test(title) && title === title.toUpperCase()) || sentenceHeading || (marked && upper && (/[ºª°]/.test(m[2]) || /\bgrupos?\b|moci[óo]n|\b(?:PSOE|PP|VOX|IU)\b/i.test(title))))) {
        open({ numero: n, titulo: title, body: [] });
        used.add(n);
        if (!marked) plain += 1;
        expect = n + 1;
        continue;
      }
      // The minutes are not always numbered right: a number skipped or repeated ("2º- Actas",
      // "2.- Dar cuenta"), an item deferred to the end of the session ("4º" after "12.-"). Once
      // the current item has closed, a line written as an agenda heading ("N.-", "Nº", or a file
      // number or keyword in capitals) still opens the next item. Not after the questions, which
      // close the session, and not "1. DATOS …" lists of forms and regulations.
      const strong = (FILE_LEAD.test(title) || upper) && (marked || HEADING.test(title.replace(FILE_LEAD, "")));
      // The first item may be missed too (its heading cut by the PDF).
      // A skipped number is not a skip when the current item already has an entry "N-1." of its
      // own and the line is not worded as an agenda heading ("7.- PROCEDIMIENTO" of pasted bases).
      const near = n >= expect && n <= expect + (current ? 3 : 2) && !(n > expect && !AGENDA_WORD.test(title.replace(FILE_LEAD, "")) && !FILE_LEAD.test(title) && (current?.body ?? []).some((b) => Number(b.match(NUMBERED)?.[1]) === n - 1));
      const repeated = used.has(n) && n === expect - 1;
      const deferred = !used.has(n) && n < expect && /[ºª°]/.test(m[2]);
      if (closed && strong && marked && (near || repeated || deferred) && !(current && /ruegos\s+(?:y\s+)?preguntas/i.test(current.titulo))) {
        const numero = repeated ? expect : n;
        open({ numero, titulo: title, body: [] });
        used.add(numero);
        expect = Math.max(expect, numero + 1);
        continue;
      }
    }
    const current = items[items.length - 1];
    if (!current) continue;
    // A heading wrapped over two lines: the second line still belongs to the title.
    // The title may be led by its file number in mixed case ("Expediente 3229/2025. APROBACIÓN …").
    const heading = current.titulo.replace(FILE_LEAD, "");
    // Dot leaders under a "heading": it was an entry of a table of contents.
    if (!current.body.length && /^[.…\s]{4,}\d*$/.test(line)) {
      items.pop();
      used.delete(current.numero);
      expect = current.numero;
      continue;
    }
    if (!current.body.length && !/^\d/.test(line) && line.length >= 3 && (/^[^a-záéíóúñ]{8,}$/.test(line) && heading === heading.toUpperCase() || continuesTitle(current.titulo, line))) {
      current.titulo = `${current.titulo} ${line}`;
      continue;
    }
    if (part?.holding) part.held.push(line);
    else current.body.push(line);
  }
  if (part?.held.length) items[items.length - 1]?.body.push(...part.held);
  return items.map(({ lead, ...item }) => (lead ? { ...item, body: [...lead, ...item.body] } : item));
}

// Some minutes list the agenda first ("1.- …" to "N.- …" on consecutive lines) and number the
// discussion differently: then the items are that list, each with the text from where its
// title reappears to where the next one does.
function agendaList(lines: string[]): { numero: number; titulo: string; at: number }[] {
  let best: { numero: number; titulo: string; at: number }[] = [];
  // The agenda comes before any vote, and reads as headings.
  const firstVote = lines.findIndex((l) => CLOSED.test(l));
  const limit = firstVote > 0 ? firstVote : Math.min(lines.length, 400);
  for (let i = 0; i < limit; i += 1) {
    const run: { numero: number; titulo: string; at: number }[] = [];
    let gap = 0;
    for (let j = i; j < lines.length && gap < 4; j += 1) {
      const m = lines[j].trim().match(/^(\d{1,2})\s*[.º]*\s*[-–.]\s*(.{3,})$/);
      if (m && Number(m[1]) === run.length + 1) { run.push({ numero: run.length + 1, titulo: m[2].trim(), at: j }); gap = 0; }
      else gap += 1;
    }
    const headingLike = run.filter((r) => HEADING.test(r.titulo)).length;
    if (run.length > best.length && headingLike >= run.length / 2) best = run;
    if (run.length > 2) i = run[run.length - 1].at;
  }
  return best;
}

type Item = { numero: number; apartado?: number; titulo: string; body: string[]; sinNumero?: boolean };

// Whether the line after a title is still the title, wrapped:
// - the title stops after "DE", "DEL", "Y"… (whatever the case);
// - a quotation or a bracket is still open ("…proyecto: "RENOVACIÓN" / DEL SERVIDOR CENTRAL"");
// - the title ends in capitals and the line is in capitals ("Moción grupo PP - MOCIÓN … PARA INSTAR" /
//   "AL GOBIERNO DE ESPAÑA…");
// - a short tail with no full stop before it ("…a la Guardia" / "Civil 2024").
const SENTENCE_LEAD = /^(?:(?:El|La|Los|Las|Don|Doña|Por|Se|Visto|Vista|Considerando|Resultando|Toma|Interviene|A continuación|Abierto|Sometid[oa])\b|D\.|Dª|Dña\.?)/;
// Capital headings inside an item's text, never part of its title.
const BODY_HEADING = /^(?:EXPOSICI[ÓO]N DE MOTIVOS|ANTECEDENTES|FUNDAMENTOS|ACUERDOS?|PROPUESTA DE ACUERDO|PARTE DISPOSITIVA|MOCI[ÓO]N|PROPUESTA|DICTAMEN)\b/;
function continuesTitle(titulo: string, line: string): boolean {
  if (!line || line.length < 3 || /^\d/.test(line) || BODY_HEADING.test(line)) return false;
  if (/\s(?:de|del|y|e|la|las|el|los|en|a|al|para|por|con|sobre|que)$/i.test(titulo)) return true;
  const open = (titulo.match(/[“«(]/g) ?? []).length > (titulo.match(/[”»)]/g) ?? []).length || (titulo.match(/"/g) ?? []).length % 2 === 1;
  if (open && line.length <= 200 && !SENTENCE_LEAD.test(line)) return true;
  const tail = titulo.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ]/g, "").slice(-20);
  if (tail.length >= 12 && tail === tail.toUpperCase() && /^[^a-záéíóúñ]{8,}$/.test(line)) return true;
  if (!/[.:;)»"”]\s*$/.test(titulo) && line.length <= 25 && /^\p{Lu}/u.test(line) && !SENTENCE_LEAD.test(line) && !/[:.]$/.test(line) && titulo !== titulo.toUpperCase()) return true;
  return false;
}

// Matters brought in by urgency are numbered under their item ("13.1.- MOCIÓN…", "8. 2 MOCIÓN…"),
// each with its own votes on the urgency and on the matter: each one is an item of its own.
function splitUrgent(items: Item[]): Item[] {
  return items.flatMap((item) => {
    if (!/urgen(?!cias? social)/i.test(item.titulo)) return [item];
    const out: Item[] = [{ ...item, body: [] }];
    let titling = false; // right after a sub-item's heading: its title may wrap to the next line
    for (const line of item.body) {
      const sub = line.match(/^(\d{1,2})\s*\.\s*(\d)\s*\.?\s*(?:[-–.]\s*)*(\S.{2,})$/);
      const title = sub ? sub[3].trim() : "";
      const current = out[out.length - 1];
      if (sub && Number(sub[1]) === item.numero && Number(sub[2]) === (current.apartado ?? 0) + 1 && (HEADING_WORD.test(title) || FILE_LEAD.test(title) || title.slice(0, 30) === title.slice(0, 30).toUpperCase())) {
        // A motion whose heading the minutes wrote without its number after the item before had
        // closed ("…se dan por enterados. / MOCIÓN DEL GRUPO A D E L A N T E … / [urgency, debate,
        // vote]"), numbering only the text it adopts ("9.3.- “MOCIÓN RELATIVA AL …"): the lines from
        // that heading are this item's.
        const motion = /^[“"«]?\s*MOCI[ÓO]N\b/i.test(title)
          ? current.body.findIndex((b, k) => k > 0 && /^MOCI[ÓO]N\s+(?:DEL?\s+)?(?:GRUPO|CONJUNTA)\b/.test(respaceTitle(b.trim())) && CLOSED.test(current.body.slice(0, k).join(" ")) && CALL_OR_COUNT.test(current.body.slice(k).join(" ")))
          : -1;
        out.push({ numero: item.numero, apartado: Number(sub[2]), titulo: title.replace(/^[“"«]\s*/, ""), body: motion > 0 ? current.body.splice(motion) : [] });
        titling = true;
        continue;
      }
      // A title wrapped over two lines goes on in the next one.
      if (current.apartado && titling && !/^\d/.test(line.trim()) && !PAGE_FURNITURE.test(line.trim()) && continuesTitle(current.titulo, line.trim())) {
        current.titulo = `${current.titulo} ${line.trim()}`;
        continue;
      }
      if (line.trim() && !PAGE_FURNITURE.test(line.trim())) titling = false;
      current.body.push(line);
    }
    return out;
  });
}

export function splitItems(lines: string[]): Item[] {
  return splitUrgent(splitAgenda(lines));
}

function splitAgenda(lines: string[]): Item[] {
  const byHeadings = splitByHeadings(lines);
  const agenda = agendaList(lines);
  if (agenda.length < 4 || agenda.length <= byHeadings.length + 1) return byHeadings;
  const key = (t: string) => nameKey(t).replace(/[^a-z0-9]/g, "").slice(0, 28);
  const after = agenda[agenda.length - 1].at + 1;
  const flatKeys = lines.map((l) => key(l));
  const found = agenda.map((item, k) => {
    const want = key(item.titulo.replace(/^expediente\s+\d+\/\d+\.?\s*/i, ""));
    const idx = want.length < 8 ? -1 : flatKeys.findIndex((lk, n) => n >= after && lk.length >= 8 && (lk.startsWith(want.slice(0, 20)) || want.startsWith(lk.slice(0, 20))));
    return { item, idx, k };
  });
  return found.map(({ item, idx }, k) => {
    const next = found.slice(k + 1).find((f) => f.idx > idx)?.idx ?? lines.length;
    return { numero: item.numero, titulo: item.titulo, body: idx >= 0 ? lines.slice(idx + 1, next) : [] };
  });
}

// "Ruegos y preguntas": each sentence led by a councillor is attributed to them; questions
// and requests are counted per sentence ("pregunta", "ruega", "- Ruego sobre…").
// Questions are asked by the opposition; members of the mayor's group answer them, so their
// sentences ("contesta a la pregunta…") are not counted.
function parseQuestions(body: string, roster: Map<string, { name: string; group: string }>, presidente: string | null, governing: string | null): Intervencion[] {
  const out: Intervencion[] = [];
  const text = body.replace(/([^.\n])\n(?!-\s)/g, "$1 ");
  const keys = [...roster.keys()].sort((a, b) => b.length - a.length);
  const presidentKey = presidente ? nameKey(presidente) : null;
  let speaker: string | null = null;
  for (const chunk of text.split(/\n|(?<=\.)\s+(?=(?:D\.|Dª|El Sr\.|La Sra\.|-\s))/)) {
    const s = chunk.trim();
    if (!s) continue;
    const lead = nameKey(s.slice(0, 90));
    const who = keys.find((k) => lead.includes(k) && lead.indexOf(k) < 60);
    if (who) speaker = who;
    else if (/^(?:El Sr\.|La Sra\.)\s*Alcalde|^El Presidente|^(?:D\.|Dª\.?)\s/i.test(s)) speaker = null;
    if (!speaker || speaker === presidentKey || (governing && roster.get(speaker)?.group === governing)) continue;
    if (/\b(?:responde|contesta|aclara|explica|informa)\b/i.test(s.slice(0, 120))) continue;
    // "RUEGO 1º … RUEGO 2º …", "PREGUNTA 1ª …": one per numbered heading.
    const numbered = [...s.matchAll(/\b(RUEGO|PREGUNTA)\s+(?:N[º°]\s*)?\d+\s*[ºª°]?/g)];
    if (numbered.length) {
      numbered.forEach((m, k) => {
        const part = s.slice(m.index!, numbered[k + 1]?.index ?? s.length);
        out.push({ concejal: roster.get(speaker!)!.name, grupo: roster.get(speaker!)!.group, tipo: m[1] === "RUEGO" ? "ruego" : "pregunta", texto: part.slice(0, 240), reiterada: /\breitera|\bvuelve a preguntar|\binsiste\b/i.test(part) });
      });
      continue;
    }
    const isRequest = /^-\s*Ruego|\bruega\b|\bruegos?\s+(?:que|sobre)/i.test(s);
    const isQuestion = /\bpregunta(?:s)?\b|\bpreguntando\b|\bse interesa por\b/i.test(s) && !/preguntas del mes|ruegos y preguntas/i.test(s.slice(0, 30));
    if (!isRequest && !isQuestion) continue;
    if (/presenta los siguientes ruegos|formula las siguientes preguntas/i.test(s)) continue;
    out.push({
      concejal: roster.get(speaker)!.name,
      grupo: roster.get(speaker)!.group,
      tipo: isRequest && !/^.{0,80}\bpregunta\b/i.test(s) ? "ruego" : "pregunta",
      texto: s.replace(/^-\s*/, "").slice(0, 240),
      reiterada: /\breitera|\breincide|\bvuelve a preguntar|\bde nuevo\b|\binsiste\b/i.test(s)
    });
  }
  return out.length ? out : questionsByGroup(body, governing);
}

// Minutes that list the questions under each group's name, with no speaker ("GRUPO VOX" /
// "1ª Pregunta: …" / "Ruego 1º.- …"): each one is the group's, as the minutes put it.
function questionsByGroup(body: string, governing: string | null): Intervencion[] {
  const out: Intervencion[] = [];
  let grupo: string | null = null;
  for (const raw of body.split("\n")) {
    const line = raw.trim();
    if (!line || PAGE_FURNITURE.test(line)) continue;
    const heading = line.match(/^GRUPO\s+(?:MUNICIPAL\s+)?([A-ZÁÉÍÓÚÑ ]{2,40}?)\s*:?$/);
    if (heading) {
      const g = groupName(heading[1]);
      grupo = KNOWN.test(g) && g !== governing ? g : null;
      continue;
    }
    if (!grupo) continue;
    const entry = line.match(/^(?:\d{1,2}\s*[ªº°]?\s*)?(Pregunta|Ruego)\b\s*(?:\d{1,2}\s*[ºª°]?)?\s*[.:\-–]+\s*(.*)$/i);
    if (entry) {
      out.push({ concejal: `Grupo ${grupo}`, grupo, tipo: /^ruego/i.test(entry[1]) ? "ruego" : "pregunta", texto: entry[2], reiterada: false });
      continue;
    }
    const last = out[out.length - 1];
    if (last && last.grupo === grupo && last.texto.length < 240) last.texto = `${last.texto} ${line}`;
  }
  return out.map((q) => ({ ...q, texto: q.texto.slice(0, 240), reiterada: /\breitera|\breincide|\bvuelve a preguntar|\bde nuevo\b|\binsiste\b/i.test(q.texto) }));
}

const EXPEDIENTE = /\b(?:expediente|expte\.?)\s*(?:n\.?\s*[º°o]\.?)?\s*:?\s*(\d{1,6})\s*\/\s*(20\d{2})\b/gi;

const NUMBER_WORDS: Record<string, number> = {
  uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14,
  quince: 15, dieciséis: 16, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20, veintiuno: 21, veintiún: 21
};
const number = (w: string) => (/^\d+$/.test(w) ? Number(w) : NUMBER_WORDS[w.toLowerCase()] ?? 0);

// How many attended, of the legal number of members. The minutes repeat the count at each vote
// ("con la asistencia de quince miembros de los diecisiete…"), and it grows when someone arrives
// late: the largest one, and never fewer than voted in a single item. Without a count, the
// councillors listed as present (and the mayor), still within the legal number.
function attendance(text: string, listed: number, voted: number): Sesion["asistencia"] {
  const flat = text.replace(/\s+/g, " ");
  const counted = [
    // "quince miembros de los diecisiete", "catorce de los diecisiete", "asistencia quince miembros de los…"
    ...[...flat.matchAll(/(?:asistencia(?:\s+de)?|presentes?)\s+(?:los\s+)?(\d{1,2}|[a-zé]+)\s+(?:(?:miembros|concejales)\s+)?(?:presentes\s+)?de\s+(?:los|las)\s+(\d{1,2}|[a-zé]+)\s+(?:miembros|concejales|que)/gi)].map((m) => [m[1], m[2]]),
    // "con la asistencia de (los) diecisiete miembros que de hecho y derecho integran…": all of them.
    ...[...flat.matchAll(/asistencia\s+de\s+(?:los\s+)?(\d{1,2}|[a-zé]+)\s+miembros\s+(?:de\s+los\s+)?que\s+de\s+(?:hecho|derecho)/gi)].map((m) => [m[1], m[1]])
  ]
    .map(([p, t]) => [number(p), number(t)])
    .filter(([p, t]) => p && t && p <= t);
  // The legal number: the most common total ("…de los diecisiete miembros que…").
  const totals = new Map<number, number>();
  for (const [, t] of counted) totals.set(t, (totals.get(t) ?? 0) + 1);
  for (const m of flat.matchAll(/de\s+(?:los|las)\s+(\d{1,2}|[a-zé]+)\s+(?:miembros|concejales)\s+que/gi)) {
    const t = number(m[1]);
    if (t >= 5) totals.set(t, (totals.get(t) ?? 0) + 1);
  }
  const total = [...totals.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!total) return null;
  // "All of them" is loose wording in some minutes ("con la asistencia de los diecisiete miembros que
  // de derecho integran…" in a session with an absence): believed when no other count or vote says less.
  const partial = counted.filter(([p, t]) => t === total && p < t).map(([p]) => p);
  const all = counted.some(([p, t]) => t === total && p === t) && (!partial.length || voted >= total);
  const said = all ? total : Math.max(0, ...partial);
  const presentes = Math.min(total, Math.max(said || listed, voted));
  return presentes ? { presentes, total } : null;
}

// Votes of the same group (after merging coalition names) add up.
function mergeVotes(list: Voto[]): Voto[] {
  const out: Voto[] = [];
  for (const v of list) {
    const prev = out.find((o) => o.grupo === v.grupo);
    if (prev) prev.concejales += v.concejales;
    else out.push({ ...v });
  }
  return out;
}

export function parseSession(text: string, id: string, title = ""): Sesion {
  const lines = text.split("\n");
  const header = parseHeader(text, title);
  const numero = header.numero;
  const { grupos, ausentes, presidente, sinGrupo } = parseAttendance(lines);
  // The minutes sometimes name a coalition by its parties: in a term where the attendance lists
  // "Adelante Gines: Podemos, Izquierda Unida", a vote or motion of "IU" or "Podemos" is theirs.
  // Absentees count too: a councillor listed as absent may arrive and vote later.
  const inTerm = new Set([...Object.keys(grupos), ...ausentes.map((a) => a.grupo).filter((g): g is string => Boolean(g))]);
  const asGroup = <T extends string | null>(g: T): T =>
    (g && /^(?:IU|Podemos)$/.test(g) && inTerm.has("Adelante") && !inTerm.has(g) ? "Adelante" : g) as T;
  const roster = new Map<string, { name: string; group: string }>();
  for (const [g, list] of Object.entries(grupos)) for (const n of list) roster.set(nameKey(n), { name: n, group: g });
  for (const a of ausentes) if (a.grupo) roster.set(nameKey(a.concejal), { name: a.concejal, group: a.grupo });
  // The governing group: the mayor's, else the largest present.
  const governing =
    (presidente ? roster.get(nameKey(presidente))?.group : undefined) ??
    Object.entries(grupos).sort((a, b) => b[1].length - a[1].length)[0]?.[0] ??
    null;
  // The agenda starts at its heading ("ORDEN DEL DÍA", "A) PARTE RESOLUTIVA") on a line of its own;
  // "para tratar los asuntos integrados en el Orden del Día" in the opening sentence comes before
  // the excused absences, whose list ("1. D. …:") is not item 1.
  // Neither that heading nor "… a la deliberación sobre los asuntos incluidos en el Orden del Día."
  // always comes first (item 1 may precede "A) PARTE RESOLUTIVA"): the first of the two.
  const heading = lines.findIndex((l) => /^\s*(?:[A-Z]\)\s*)?(?:PARTE RESOLUTIVA|ORDEN DEL D[ÍI]A)\s*[:.]?\s*$/i.test(l) || (/ORDEN DEL D[ÍI]A/i.test(l) && /deliberaci[óo]n/i.test(l)));
  const start = heading >= 0 ? heading : lines.findIndex((l) => /PARTE RESOLUTIVA|ORDEN DEL D[ÍI]A/i.test(l) && (!/remitido|incluidos/i.test(l) || /deliberaci[óo]n/i.test(l)));
  const items = splitItems(lines.slice(Math.max(0, start)));
  const puntos: Punto[] = [];
  // Questions: from the last line that is just the "Ruegos y preguntas" heading to the end.
  const qStart = lines.reduce((last, l, n) => (QUESTIONS.test(joinDigits(l.trim())) ? n : last), -1);
  const qBody = qStart >= 0 ? lines.slice(qStart + 1).join("\n").split(/no habiendo m[áa]s asuntos que tratar/i)[0] : "";
  const intervenciones = qBody ? parseQuestions(qBody, roster, presidente, governing) : [];
  for (const item of items) {
    const body = item.body.join("\n");
    const titulo = respaceTitle(item.titulo.replace(/\s+/g, " "));
    const tipo = itemKind(titulo);
    if (tipo === "ruegos") {
      puntos.push({ numero: item.numero, ...(item.sinNumero ? { sinNumero: true } : {}), titulo: item.titulo, tipo, proponente: null, resultado: null, unanimidad: false, aFavor: [], enContra: [], abstencion: [], expedientes: [] });
      continue;
    }
    const statements = voteStatements(body);
    let vote = decidingVote(statements, tipo === "urgencia" || /urgen/i.test(item.titulo));
    // A matter brought in by urgency whose urgency was not accepted is never debated: its result
    // is that vote ("NO siendo considerada por los votos en contra del Grupo PSOE (11)…").
    let urgenciaRechazada = false;
    const count = (l: Voto[]) => l.reduce((n, v) => n + v.concejales, 0);
    if (!vote) {
      const urgency = [...statements].reverse().find((v) => v.urgencia);
      if (urgency && (urgency.declarado === "rechazado" || (!urgency.declarado && count(urgency.enContra) > count(urgency.aFavor)))) {
        vote = { ...urgency, declarado: "rechazado" };
        urgenciaRechazada = true;
      }
    }
    // A vote's seats, as published: one sentence for several votes ("…respecto del acta de… y el
    // voto favorable de…") gives the result without seats. A unanimous vote without seat counts:
    // every councillor listed as present, the mayor in his group, marked as deduced, since someone
    // may have left the room. Only groups that exist: known parties, or a group in this session's
    // attendance list.
    const real = (v: Voto) => /^(?:PSOE|PP|Vox|IU|Cs|Podemos|Adelante)$/.test(v.grupo) || v.grupo in grupos;
    const clean = (l: Voto[]) => mergeVotes(l.filter(real).map((v) => ({ ...v, grupo: asGroup(v.grupo) })));
    const seatsOf = (v: Votacion | null) => {
      const seats = v && !v.varias ? v : null;
      const out = { unanimidad: v?.unanimidad ?? false, aFavor: clean(seats ? seats.aFavor : []), enContra: clean(seats ? seats.enContra : []), abstencion: clean(seats ? seats.abstencion : []), deducidos: false };
      if (out.unanimidad && !out.aFavor.length) {
        out.aFavor = clean(Object.entries(grupos).filter(([, l]) => l.length).map(([g, l]) => ({ grupo: g, concejales: l.length + (presidente && governing === g && !roster.has(nameKey(presidente)) ? 1 : 0) })));
        out.deducidos = out.aFavor.length > 0;
      }
      return out;
    };
    // Several votes on separate matters (each minute approved apart, "El Sr. Presidente somete a
    // consideración … el acta de la sesión ordinaria celebrada el día 30 de noviembre …"): each one.
    // Only votes called or counted: a secret ballot restated in the agreement ("Designar como Juez
    // de Paz titular … con doce votos a favor") is one election, already in the item's result.
    const matters = vote && !urgenciaRechazada ? statements.filter((v) => v.llamada && !v.urgencia && !v.enmienda) : [];
    const votaciones: VotacionPunto[] =
      matters.length > 1
        ? matters.map((v) => {
            const { deducidos, ...seats } = seatsOf(v);
            const r = result(tipo, body, v);
            return { asunto: matterOf(v), resultado: r === "aprobado" || r === "rechazado" ? r : null, ...seats, ...(v.presentes ? { presentes: v.presentes } : {}), ...(deducidos ? { votosDeducidos: true } : {}) };
          })
        : [];
    const { deducidos, ...votes } = seatsOf(vote);
    let presentes = vote?.presentes ?? undefined;
    let resultado = result(tipo, body, vote);
    let deducidosPunto = deducidos;
    if (votaciones.length) {
      // The item holds what every vote shares: unanimity, the seats, the result.
      const same = (k: "aFavor" | "enContra" | "abstencion") => votaciones.every((v) => JSON.stringify(v[k]) === JSON.stringify(votaciones[0][k]));
      const agree = same("aFavor") && same("enContra") && same("abstencion");
      votes.unanimidad = votaciones.every((v) => v.unanimidad);
      if (!agree) votes.aFavor = votes.enContra = votes.abstencion = [];
      deducidosPunto = agree && votaciones.every((v) => v.votosDeducidos);
      presentes = votaciones.every((v) => v.presentes === votaciones[0].presentes) ? votaciones[0].presentes : undefined;
      const results = new Set(votaciones.map((v) => v.resultado));
      resultado = results.size === 1 ? votaciones[0].resultado : null;
    }
    const expedientes = [...new Set([...`${item.titulo}\n${body}`.matchAll(EXPEDIENTE)].map((m) => `${Number(m[1])}/${m[2]}`))];
    puntos.push({
      numero: item.numero,
      ...(item.apartado ? { apartado: item.apartado } : {}),
      ...(item.sinNumero ? { sinNumero: true } : {}),
      // Whole: the longest agenda titles run to some 450 characters. A runaway heading (a
      // paragraph read as a title) is cut at a word.
      titulo: titulo.length > 600 ? `${titulo.slice(0, titulo.lastIndexOf(" ", 599))}…` : titulo,
      tipo,
      proponente: tipo === "mocion" || /grupo\s+municipal/i.test(item.titulo) ? asGroup(proposer(titulo, body)) : null,
      resultado,
      unanimidad: votes.unanimidad,
      aFavor: votes.aFavor,
      enContra: votes.enContra,
      abstencion: votes.abstencion,
      ...(presentes ? { presentes } : {}),
      ...(deducidosPunto ? { votosDeducidos: true } : {}),
      ...(urgenciaRechazada ? { urgenciaRechazada: true } : {}),
      expedientes,
      ...(votaciones.length ? { votaciones } : {})
    });
  }
  const listed = Object.values(grupos).reduce((n, l) => n + l.length, 0) + sinGrupo.length + (presidente && !roster.has(nameKey(presidente)) ? 1 : 0);
  const voted = Math.max(0, ...puntos.map((p) => [...p.aFavor, ...p.enContra, ...p.abstencion].reduce((n, v) => n + v.concejales, 0)));
  return { id, version: PARSER_VERSION, numero, fecha: header.fecha, tipo: header.tipo, horario: header.horario, asistencia: attendance(text, listed, voted), grupos, ausentes, ...(sinGrupo.length ? { sinGrupo } : {}), presidente, puntos, intervenciones, turnos: parseTurns(text).turnos };
}

// The words of a name that tell people apart: "María de las Mercedes Camino Villadiego" and
// "María Mercedes Camino Villadiego" are the same councillor.
const nameWords = (name: string) => nameKey(name).split(" ").filter((w) => !/^(?:de|del|la|las|los|y)$/.test(w));
const sameName = (a: string, b: string) => {
  const [x, y] = [nameWords(a), nameWords(b)].sort((p, q) => p.length - q.length);
  return x.length >= 3 && x.every((w) => y.includes(w));
};

// Councillors listed without their group (sinGrupo) are placed in the group the nearest other
// minutes of the same term list them in. Only when that is unambiguous; the rest stay in sinGrupo.
export function completeGroups<T extends Sesion>(list: T[]): T[] {
  const termOf = (fecha: string | null) => {
    // Municipal terms start with the constitutive session after each election.
    const starts = list.filter((s) => s.tipo === "constitutiva" && s.fecha).map((s) => s.fecha!).sort();
    return fecha ? starts.filter((d) => d <= fecha).pop() ?? "" : null;
  };
  const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b));
  for (const s of list) {
    if (!s.sinGrupo?.length || !s.fecha) continue; // only the minutes that list no groups
    const term = termOf(s.fecha);
    const others = list.filter((o) => o !== s && o.fecha && termOf(o.fecha) === term && Object.keys(o.grupos).length).sort((a, b) => days(a.fecha!, s.fecha!) - days(b.fecha!, s.fecha!));
    const groupOf = (name: string) => {
      const groups = new Set<string>();
      for (const o of others.slice(0, 6)) for (const [g, names] of Object.entries(o.grupos)) if (names.some((n) => sameName(n, name))) groups.add(g);
      return groups.size === 1 ? [...groups][0] : null;
    };
    const left: string[] = [];
    for (const name of s.sinGrupo) {
      const g = groupOf(name);
      if (g) {
        (s.grupos[g] ??= []).push(name);
        s.gruposDeducidos = true;
      } else left.push(name);
    }
    for (const a of s.ausentes) if (!a.grupo) a.grupo = groupOf(a.concejal);
    // Someone no other minutes of the term list as a councillor is staff (the comptroller is in the
    // table too), not a councillor.
    const known = (name: string) => others.some((o) => Object.values(o.grupos).flat().concat(o.ausentes.map((a) => a.concejal), o.presidente ?? []).some((n) => sameName(n, name)));
    const councillors = left.filter(known);
    if (councillors.length) s.sinGrupo = councillors;
    else delete s.sinGrupo;
  }
  return list;
}
