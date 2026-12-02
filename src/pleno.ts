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
  expedientes: string[];
};

export type Intervencion = { concejal: string; grupo: string | null; tipo: "pregunta" | "ruego"; texto: string; reiterada: boolean };

// Bump when the parser changes what it extracts: the weekly sync re-parses older sessions from
// their archived copy (src/plenoSync.ts).
export const PARSER_VERSION = 9;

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
  const horario = hours ? { inicio: hours[1].replace(".", ":"), fin: hours[2].replace(".", ":") } : null;
  return { fecha, tipo: tipo as Sesion["tipo"], numero, horario };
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
  let mode: "none" | "president" | "group" | "absent" = "none";
  for (const raw of lines.slice(0, 200)) {
    const line = raw.trim();
    if (/^A\)\s|PARTE RESOLUTIVA/i.test(line)) break;
    // Some templates list attendance after the opening sentence: stop there only once it is read.
    if (/^Al existir el qu[óo]rum|^Abierta la sesi[óo]n|^Una vez verificad/i.test(line) && Object.keys(grupos).length) break;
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
    else if (mode === "group" && group) grupos[group].push(name);
    else if (mode === "absent") ausentes.push({ concejal: name, grupo: ofGroup ? groupName(ofGroup) : absentGroup });
  }
  return { grupos, ausentes, presidente };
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

function parseVotes(body: string) {
  // Digits split by the PDF inside a seat count: "PSOE (1 3 )" → "PSOE (13)".
  const flat = unabbreviate(body.replace(/\s+/g, " ")).replace(/\(\s*(\d)\s?(\d)?\s*\)/g, (_, a, b = "") => `(${a}${b})`);
  const unanimidad = /\bunanimidad\b/i.test(flat);
  // The last vote of an item is its decision (earlier ones may be on amendments or urgency).
  const starts = [...flat.matchAll(/(?:somet\w+\s+a\s+votaci[óo]n|con el voto a favor|votos? a favor|votos? favorables?|con la abstenci[óo]n|con el voto en contra)/gi)].map((m) => m.index!);
  const last = starts.length ? starts[starts.length - 1] : 0;
  // From where that vote is called ("se somete a votación…", "se pasa al turno de votación"),
  // else a little before it: an amendment voted just before must not count.
  const called = [...flat.matchAll(/s\s?omet\w*\s+(?:\S+\s+){0,8}?a\s+votaci[óo]n|turno de votaci[óo]n|pasa\w*\s+a\s+(?:la\s+)?votaci[óo]n/gi)]
    .map((m) => m.index!)
    .filter((i) => i <= last);
  const from = Math.max(last - 400, called.length ? called[called.length - 1] : -1);
  const tail = flat.slice(Math.max(0, from));
  // The first mention with seat counts: the lead-in may quote the law ("el voto favorable de la
  // mayoría simple…") before the actual vote.
  const seg = (re: RegExp) => {
    for (const m of tail.matchAll(re)) {
      // "…a favor del grupo PSOE (12), grupo IU (1) y en contra del grupo Popular (2)": each list
      // ends where the next one starts.
      const votes = votesIn(m[1].split(/\ben\s+contra\b|\babstenci|\ba\s+favor\b/i)[0]);
      if (votes.length) return votes;
    }
    return [];
  };
  const end = "(?=\\s*(?:,?\\s*(?:y\\s+)?(?:la|las|el|los)\\s+(?:abstenci|voto)|\\s(?:(?:con\\s+)?(?:el|los)\\s+votos?\\s+)?a\\s+favor\\b|con el qu[óo]rum|,?\\s*quedando|\\.\\s|$))";
  const aFavor = seg(new RegExp(`(?:a favor|votos? favorables?)\\s+(.*?)${end}`, "gi"));
  const enContra = seg(new RegExp(`en contra\\s+(.*?)${end}`, "gi"));
  const abstencion = seg(new RegExp(`abstenci[óo]n(?:es)?\\s+(.*?)${end}`, "gi"));
  return { unanimidad, aFavor, enContra, abstencion, tail };
}

function itemKind(title: string): Punto["tipo"] {
  if (/ruegos\s+y\s+preguntas/i.test(title)) return "ruegos";
  if (/^aprobaci[óo]n,?\s+(?:si procede,?\s+)?(?:del?\s+)?(?:los?\s+)?(?:borrador(?:es)?\s+de\s+)?(?:las?\s+)?actas?/i.test(title)) return "acta";
  if (/moci[óo]n|proposici[óo]n\s+(?:del?\s+)?grupo|grupo\b.{0,30}proposici[óo]n/i.test(title)) return "mocion";
  if (/dar cuenta|daci[óo]n de cuenta|toma de conocimiento|informe trimestral|resoluciones de (?:la )?alcald/i.test(title)) return "dacion";
  if (/asuntos? urgentes?|urgencia(?!s? social)/i.test(title)) return "urgencia";
  if (/propuesta|aprobaci[óo]n|modificaci[óo]n|declaraci[óo]n|nombramiento|designaci[óo]n|ratificaci|elecci[óo]n/i.test(title)) return "propuesta";
  return "otro";
}

function proposer(title: string, body: string): string | null {
  const t = title.replace(/\s+/g, " ");
  // "GRUPO POPULAR. MOCIÓN …", "GRUPO MUNICIPAL VOX: …"
  const lead = t.match(/^GRUPO\s+(?:MUNICIPAL\s+)?(?:DEL?\s+)?(?:PARTIDO\s+)?([^.:“"(]{2,50}?)\s*[.:“"(]/i);
  if (lead && !/conjunta/i.test(lead[1])) return groupName(lead[1]);
  if (/moci[óo]n\s+conjunta|grupos\s+municipales/i.test(t)) return "Varios grupos";
  // A known group named anywhere in the title: "MOCIÓN 2. GRUPO POPULAR.", "Moción grupo VOX - …".
  const any = t.match(/grupo\s+(?:municipal\s+)?(?:del?\s+)?(?:partido\s+)?(popular|socialista|psoe|pp|vox|izquierda unida|iu|ciudadanos|cs|podemos|adelante)\b/i);
  if (any) return groupName(any[1]);
  // "MOCIÓN DEL GRUPO VOX: …", "MOCIÓN IZQUIERDA UNIDA: …", "Moción que presenta el grupo …"
  const m = `${t} ${body.slice(0, 600)}`.match(/(?:moci[óo]n|propuesta)\s+(?:que\s+presenta\s+)?(?:el\s+)?(?:del?\s+)?(?:grupo\s+(?:municipal\s+)?(?:del?\s+)?)?((?:partido\s+)?[A-ZÁÉÍÓÚÑ][^,.(:“"]{1,50}?)\s*(?:[:,.(“"]|\s+(?:sobre|para|relativa|en relaci[óo]n|de apoyo|por|relativo|instando|a favor|contra)\b)/i);
  if (!m) return null;
  const g = groupName(m[1]);
  return /^(?:PSOE|PP|Vox|IU|Cs|Podemos|Adelante)$/.test(g) || /grupo/i.test(m[0]) ? g : null;
}

function result(kind: Punto["tipo"], body: string, votes: ReturnType<typeof parseVotes>): Punto["resultado"] {
  const flat = votes.tail;
  if (kind === "dacion") return "enterado";
  if (/\bse retira\b|queda retirad|retirad[oa] (?:del orden|la moci)/i.test(body)) return "retirado";
  if (/(?:queda|resulta|es)\s+rechazad|no (?:prospera|se aprueba|aprobad)|desestim/i.test(flat)) return "rechazado";
  if (votes.unanimidad) return "aprobado";
  const favor = votes.aFavor.reduce((s, v) => s + v.concejales, 0);
  const contra = votes.enContra.reduce((s, v) => s + v.concejales, 0);
  if ( /se aprueb|queda aprobad|acuerda|aprobad[oa] por|declar[áa]ndola la Presidencia aprobada/i.test(flat)) return contra > favor ? "rechazado" : "aprobado";
  if (favor || contra) return favor > contra ? "aprobado" : "rechazado";
  if (/se dan? por enterad|quedan?\s+enterad|toma(?:n)?\s+conocimiento/i.test(body)) return "enterado";
  return null;
}

// Agenda items: "1.-Title" lines numbered 1, 2, 3… in order. A motion's own numbered points
// look the same, so the next number only opens an item once the current one has closed (a
// vote or "se da cuenta"), or when the line reads as a heading.
const CLOSED = /somet\w*\s+a\s+votaci[óo]n|con el voto a favor|votos? a favor de|con la abstenci[óo]n|con el voto en contra|qu[óo]rum de|por unanimidad|se da cuenta|quedan?\s+enterad|dan? por enterad|darse por enterad|toma(?:n)?\s+(?:conocimiento|raz[óo]n)|se retira|queda(?:n)?\s+(?:aprobad|informad)|no se produce|sin intervenciones|ruegos y preguntas/i;
// Words an agenda heading starts with; any line in capitals reads as a heading too.
const HEADING_WORD = /^(?:grupo\b|expediente\b|expte\.?|moci[óo]n|mociones|propuesta|proposici[óo]n|daci[óo]n|dar cuenta|ruegos|asuntos? urgente|aprobaci[óo]n|inclusi[óo]n por (?:la )?v[íi]a de urgencia|toma de posesi[óo]n|designaci[óo]n|elecci[óo]n|declaraci[óo]n|nombramiento|ratificaci[óo]n|modificaci[óo]n|informe|cuenta general|presupuesto|ordenanza|reconocimiento|sorteo|conocimiento|resoluciones|decretos)/i;
const HEADING = new RegExp(`${HEADING_WORD.source}|^[^a-záéíóúñ]{12,}$`, "i");
// "13.1.- …" (an urgent matter under item 13) is not item 13.
const NUMBERED = /^(\d{1,2})(?!\s*\.\s*\d)\s*([.ºª°]*)\s*([-–.])\s*(.{3,})$/;
// "C) RUEGOS Y PREGUNTAS", "RUEGOS Y PREGUNTAS", "13ª.- Ruegos y preguntas."
export const QUESTIONS = /^(?:[A-Z]\)\s*)?(?:\d{1,2}\s*[.ºª°]*\s*[-–.]\s*)?ruegos\s+y\s+preguntas\.?:?$/i;
// Header and footer of every page, which can fall in the middle of a title.
const PAGE_FURNITURE = /^(?:Ayuntamiento de [\p{L} ]+|.*\bTfno\.?.*|P[áa]gina \d+ de \d+|SECRETAR[ÍI]A)$/u;
const FILE_LEAD = /^(?:expediente|expte\.?)\s*(?:n\.?\s*[º°o]\.?)?\s*:?\s*\d{1,6}\s*\/\s*20\d{2}\.?\s*/i;

function splitByHeadings(lines: string[]) {
  const items: { numero: number; titulo: string; body: string[] }[] = [];
  const used = new Set<number>();
  let expect = 1;
  let previous = "";
  let plain = 0; // items headed "N." rather than "N.-" or "Nº"
  for (const raw of lines) {
    const line = raw.trim();
    if (PAGE_FURNITURE.test(line)) continue;
    const last = items[items.length - 1];
    // The questions close the session: what follows (annexes) has no items.
    if (last && /ruegos\s+y\s+preguntas/i.test(last.titulo)) {
      last.body.push(line);
      continue;
    }
    // Some minutes head the questions without a number ("C) RUEGOS Y PREGUNTAS").
    if (last && QUESTIONS.test(line) && !NUMBERED.test(line)) {
      items.push({ numero: expect, titulo: "Ruegos y preguntas", body: [] });
      used.add(expect);
      expect += 1;
      continue;
    }
    const before = previous;
    if (line) previous = line;
    const m = line.match(NUMBERED);
    // An entry of a table of contents ("6.- Aprobación del PAI ........ 50") is not a heading.
    if (m && !/\.{4,}|…{2,}/.test(m[4])) {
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
      const sentenceHeading = marked && closed && title.length <= 110 && /^[A-ZÁÉÍÓÚÑ]/.test(title) && !/[;:,]$/.test(title) && !/^(?:se|el|la|los|las|en|de|del|por|para|que|un|una|con|sin|cuando|si|no)\b/i.test(title) && (!before || /[.”"»)]$/.test(before)) &&
        // Not the next clause of a numbered list in the current item ("3º- Excluir…", "4º- Clasificar…").
        !(current?.body ?? []).some((b) => b.match(NUMBERED)?.[1] === String(n - 1));
      if (n === expect && !listed && (!current || HEADING.test(title) || (closed && plainHeading && /^[A-ZÁÉÍÓÚÑ]/.test(title) && title === title.toUpperCase()) || sentenceHeading || (marked && upper && (/[ºª°]/.test(m[2]) || /\bgrupos?\b|moci[óo]n|\b(?:PSOE|PP|VOX|IU)\b/i.test(title))))) {
        items.push({ numero: n, titulo: title, body: [] });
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
      const near = n >= expect && n <= expect + (current ? 3 : 2);
      const repeated = used.has(n) && n === expect - 1;
      const deferred = !used.has(n) && n < expect && /[ºª°]/.test(m[2]);
      if (closed && strong && marked && (near || repeated || deferred) && !(current && /ruegos\s+y\s+preguntas/i.test(current.titulo))) {
        const numero = repeated ? expect : n;
        items.push({ numero, titulo: title, body: [] });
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
    current.body.push(line);
  }
  return items;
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

type Item = { numero: number; apartado?: number; titulo: string; body: string[] };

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
    for (const line of item.body) {
      const sub = line.match(/^(\d{1,2})\s*\.\s*(\d)\s*\.?\s*(?:[-–.]\s*)*(\S.{2,})$/);
      const title = sub ? sub[3].trim() : "";
      const current = out[out.length - 1];
      if (sub && Number(sub[1]) === item.numero && Number(sub[2]) === (current.apartado ?? 0) + 1 && (HEADING_WORD.test(title) || FILE_LEAD.test(title) || title.slice(0, 30) === title.slice(0, 30).toUpperCase())) {
        out.push({ numero: item.numero, apartado: Number(sub[2]), titulo: title, body: [] });
        continue;
      }
      // A title wrapped over two lines goes on in the next one.
      if (current.apartado && !current.body.length && !/^\d/.test(line.trim()) && !PAGE_FURNITURE.test(line.trim()) && continuesTitle(current.titulo, line.trim())) {
        current.titulo = `${current.titulo} ${line.trim()}`;
        continue;
      }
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
  return out;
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
  const { grupos, ausentes, presidente } = parseAttendance(lines);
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
  const start = lines.findIndex((l) => /PARTE RESOLUTIVA|ORDEN DEL D[ÍI]A/i.test(l) && (!/remitido|incluidos/i.test(l) || /deliberaci[óo]n/i.test(l)));
  const items = splitItems(lines.slice(Math.max(0, start)));
  const puntos: Punto[] = [];
  // Questions: from the last line that is just the "Ruegos y preguntas" heading to the end.
  const qStart = lines.reduce((last, l, n) => (QUESTIONS.test(l.trim()) ? n : last), -1);
  const qBody = qStart >= 0 ? lines.slice(qStart + 1).join("\n").split(/no habiendo m[áa]s asuntos que tratar/i)[0] : "";
  const intervenciones = qBody ? parseQuestions(qBody, roster, presidente, governing) : [];
  for (const item of items) {
    const body = item.body.join("\n");
    const tipo = itemKind(item.titulo);
    if (tipo === "ruegos") {
      puntos.push({ numero: item.numero, titulo: item.titulo, tipo, proponente: null, resultado: null, unanimidad: false, aFavor: [], enContra: [], abstencion: [], expedientes: [] });
      continue;
    }
    const votes = parseVotes(body);
    if (votes.unanimidad && !votes.enContra.length && !votes.abstencion.length && !votes.aFavor.length) {
      votes.aFavor = Object.entries(grupos).filter(([, l]) => l.length).map(([g, l]) => ({ grupo: g, concejales: l.length }));
    }
    if (votes.unanimidad) { votes.enContra = []; votes.abstencion = []; }
    // Only groups that exist: known parties, or a group in this session's attendance list.
    const real = (v: Voto) => /^(?:PSOE|PP|Vox|IU|Cs|Podemos|Adelante)$/.test(v.grupo) || v.grupo in grupos;
    votes.aFavor = mergeVotes(votes.aFavor.filter(real).map((v) => ({ ...v, grupo: asGroup(v.grupo) })));
    votes.enContra = mergeVotes(votes.enContra.filter(real).map((v) => ({ ...v, grupo: asGroup(v.grupo) })));
    votes.abstencion = mergeVotes(votes.abstencion.filter(real).map((v) => ({ ...v, grupo: asGroup(v.grupo) })));
    const expedientes = [...new Set([...`${item.titulo}\n${body}`.matchAll(EXPEDIENTE)].map((m) => `${Number(m[1])}/${m[2]}`))];
    puntos.push({
      numero: item.numero,
      ...(item.apartado ? { apartado: item.apartado } : {}),
      titulo: item.titulo.replace(/\s+/g, " ").slice(0, 300),
      tipo,
      proponente: tipo === "mocion" || /grupo\s+municipal/i.test(item.titulo) ? asGroup(proposer(item.titulo, body)) : null,
      resultado: result(tipo, body, votes),
      unanimidad: votes.unanimidad,
      aFavor: votes.aFavor,
      enContra: votes.enContra,
      abstencion: votes.abstencion,
      expedientes
    });
  }
  const listed = Object.values(grupos).reduce((n, l) => n + l.length, 0) + (presidente && !roster.has(nameKey(presidente)) ? 1 : 0);
  const voted = Math.max(0, ...puntos.map((p) => [...p.aFavor, ...p.enContra, ...p.abstencion].reduce((n, v) => n + v.concejales, 0)));
  return { id, version: PARSER_VERSION, numero, fecha: header.fecha, tipo: header.tipo, horario: header.horario, asistencia: attendance(text, listed, voted), grupos, ausentes, presidente, puntos, intervenciones, turnos: parseTurns(text).turnos };
}
