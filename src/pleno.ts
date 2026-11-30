// Pleno minutes (actas) → structured data: date and kind of session, who attended by group,
// each agenda item with who proposed it, its result and the vote of each group, and the
// requests and questions of the "Ruegos y preguntas" item. Deterministic: fixed rules over
// the text of the minutes (src/extract.ts, all pages), no AI. Shared by the Worker and
// tools/sede/plenos.ts. Councillors are named because they act as elected officials.

export type Voto = { grupo: string; concejales: number };

export type Punto = {
  numero: number;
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
export const PARSER_VERSION = 3;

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
};

const MONTHS: Record<string, number> = {
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12
};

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
function parseAttendance(lines: string[]) {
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
  const flat = unabbreviate(body.replace(/\s+/g, " "));
  const unanimidad = /\bunanimidad\b/i.test(flat);
  // The last vote of an item is its decision (earlier ones may be on amendments or urgency).
  const starts = [...flat.matchAll(/(?:somet\w+\s+a\s+votaci[óo]n|con el voto a favor|votos? a favor|votos? favorables?|con la abstenci[óo]n|con el voto en contra)/gi)].map((m) => m.index!);
  const from = starts.length ? starts[starts.length - 1] - 400 : 0;
  const tail = flat.slice(Math.max(0, from));
  const seg = (re: RegExp) => {
    const m = tail.match(re);
    return m ? m[1] : "";
  };
  const end = "(?=\\s*(?:,?\\s*(?:y\\s+)?(?:la|las|el|los)\\s+(?:abstenci|voto)|con el qu[óo]rum|,?\\s*quedando|\\.\\s|$))";
  const aFavor = votesIn(seg(new RegExp(`(?:a favor|votos? favorables?)\\s+(.*?)${end}`, "i")));
  const enContra = votesIn(seg(new RegExp(`en contra\\s+(.*?)${end}`, "i")));
  const abstencion = votesIn(seg(new RegExp(`abstenci[óo]n(?:es)?\\s+(.*?)${end}`, "i")));
  return { unanimidad, aFavor, enContra, abstencion, tail };
}

function itemKind(title: string): Punto["tipo"] {
  if (/ruegos\s+y\s+preguntas/i.test(title)) return "ruegos";
  if (/^aprobaci[óo]n,?\s+(?:si procede,?\s+)?(?:del?\s+)?(?:los?\s+)?(?:borrador(?:es)?\s+de\s+)?(?:las?\s+)?actas?/i.test(title)) return "acta";
  if (/moci[óo]n/i.test(title)) return "mocion";
  if (/dar cuenta|daci[óo]n de cuenta|toma de conocimiento|informe trimestral|resoluciones de (?:la )?alcald/i.test(title)) return "dacion";
  if (/asuntos? urgentes?|urgencia/i.test(title)) return "urgencia";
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
  if (/(?:queda|resulta|es)\s+rechazad|no (?:prospera|se aprueba)|desestim/i.test(flat)) return "rechazado";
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
const HEADING = /^(?:grupo\b|expediente\b|expte\.?|moci[óo]n|mociones|propuesta|proposici[óo]n|daci[óo]n|dar cuenta|ruegos|asuntos? urgente|aprobaci[óo]n|inclusi[óo]n por (?:la )?v[íi]a de urgencia|toma de posesi[óo]n|designaci[óo]n|elecci[óo]n|declaraci[óo]n|nombramiento|ratificaci[óo]n|modificaci[óo]n|informe|cuenta general|presupuesto|ordenanza|reconocimiento|sorteo|conocimiento|resoluciones|decretos)|^[^a-záéíóúñ]{12,}$/i;

function splitByHeadings(lines: string[]) {
  const items: { numero: number; titulo: string; body: string[] }[] = [];
  let expect = 1;
  for (const raw of lines) {
    const line = raw.trim();
    const m = line.match(/^(\d{1,2})\s*[.º]*\s*[-–.]\s*(.{3,})$/);
    if (m && Number(m[1]) === expect) {
      const current = items[items.length - 1];
      const closed = !current || CLOSED.test(current.body.join(" "));
      const title = m[2].trim();
      // Adopted texts (regulations, bases) are pasted after the vote with their own numbering,
      // so after a closed item a plain sentence is still not a new item.
      const plainHeading = title.length <= 110 && !/[.;:,]$/.test(title) && !/^(?:se|el|la|los|las|en|de|del|por|para|que|un|una|con|sin|cuando|si|no)\b/i.test(title);
      if (!current || HEADING.test(title) || (closed && plainHeading && /^[A-ZÁÉÍÓÚÑ]/.test(title) && title === title.toUpperCase())) {
        items.push({ numero: expect, titulo: m[2].trim(), body: [] });
        expect += 1;
        continue;
      }
    }
    const current = items[items.length - 1];
    if (!current) continue;
    // A heading wrapped over two lines: the second line still belongs to the title.
    if (!current.body.length && /^[^a-záéíóúñ]{8,}$/.test(line) && !/^\d/.test(line) && current.titulo === current.titulo.toUpperCase()) {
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

function splitItems(lines: string[]) {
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

// "con la asistencia de quince miembros de los diecisiete…": the most common count wins.
function attendance(text: string): Sesion["asistencia"] {
  const counts = new Map<string, number>();
  for (const m of text.replace(/\s+/g, " ").matchAll(/(?:asistencia de|presentes?)\s+(?:los\s+)?(\d{1,2}|[a-zé]+)\s+(?:miembros|concejales)(?:\s+presentes)?\s+de\s+(?:los|las)\s+(\d{1,2}|[a-zé]+)/gi)) {
    const p = number(m[1]), t = number(m[2]);
    if (p && t && p <= t) counts.set(`${p}/${t}`, (counts.get(`${p}/${t}`) ?? 0) + 1);
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (!best) return null;
  const [p, t] = best[0].split("/").map(Number);
  return { presentes: p, total: t };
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
  const start = lines.findIndex((l) => /PARTE RESOLUTIVA|ORDEN DEL D[ÍI]A/i.test(l) && !/remitido|incluidos/i.test(l));
  const items = splitItems(lines.slice(Math.max(0, start)));
  const puntos: Punto[] = [];
  // Questions: from the last line that is just the "Ruegos y preguntas" heading to the end.
  const qStart = lines.reduce((last, l, n) => (/^(?:[A-Z]\)\s*)?(?:\d{1,2}\s*[.º]*\s*[-–.]\s*)?ruegos\s+y\s+preguntas\.?:?$/i.test(l.trim()) ? n : last), -1);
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
    const expedientes = [...new Set([...body.matchAll(EXPEDIENTE)].map((m) => `${Number(m[1])}/${m[2]}`))];
    puntos.push({
      numero: item.numero,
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
  return { id, version: PARSER_VERSION, numero, fecha: header.fecha, tipo: header.tipo, horario: header.horario, asistencia: attendance(text), grupos, ausentes, presidente, puntos, intervenciones };
}
