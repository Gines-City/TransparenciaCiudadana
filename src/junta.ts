import { hoursInWords } from "./pleno";
// Minutes of the Junta de Gobierno Local (the mayor and the deputy mayors), the body that takes
// most day-to-day decisions: grants applied for and accepted, contract awards, extensions and
// modifications, land sales, contest rules and prizes, building and activity licences (until
// ~2021), emergency social aid. This reads one set of minutes (text from src/extract.ts) into
// its date, attendance and agenda items, each with its case files, a category, the largest
// amount in the resolution, companies named, warning signs and a short, redacted extract.
//
// Three formats over the years: early 2019 narrative minutes ("1º.- LECTURA Y APROBACIÓN…"),
// the e-office template (a data table, then "A) PARTE RESOLUTIVA" with "2.1.-" sub-items), and
// from ~2021 "N.- Expediente X/AAAA. Título" with "Favorable Tipo de votación: Unanimidad".
//
// Privacy: private individuals are never named. Extracts drop "D./Dª/Sr./Sra. Name" (except
// members of the Junta), identity numbers, e-mails, phones, and any name given in `hide`
// (natural persons who won contracts); emergency social aid keeps only its category and amounts.

export const JUNTA_PARSER_VERSION = 8;

export type Categoria =
  | "subvenciones"
  | "contratacion"
  | "patrimonio"
  | "premios"
  | "ayudas"
  | "licencias"
  | "urbanismo"
  | "eventos"
  | "personal"
  | "convenios"
  | "tributos"
  | "gastos"
  | "tramite"
  | "otros";

export const CATEGORIAS: Record<Categoria, { nombre: string; info: string }> = {
  subvenciones: { nombre: "Subvenciones", info: "Ayudas que el Ayuntamiento pide, acepta o justifica ante la Diputación, la Junta, el Estado o la UE" },
  contratacion: { nombre: "Contratos", info: "Adjudicaciones, prórrogas, modificaciones, proyectos de obra, planes de seguridad y garantías" },
  patrimonio: { nombre: "Patrimonio", info: "Venta, compra, cesión o alquiler de terrenos y edificios municipales" },
  premios: { nombre: "Bases y premios", info: "Bases de concursos, certámenes y convocatorias, con sus premios" },
  ayudas: { nombre: "Ayudas sociales", info: "Ayudas económicas de emergencia social a vecinos (solo se muestran los importes)" },
  licencias: { nombre: "Licencias", info: "Licencias de obras, de actividad y de ocupación" },
  urbanismo: { nombre: "Urbanismo", info: "Planeamiento y gestión urbanística: estudios de detalle, plan general, sistemas de compensación y expropiaciones" },
  eventos: { nombre: "Fiestas y eventos", info: "Fiestas, festivales y eventos culturales y deportivos que organiza el Ayuntamiento" },
  personal: { nombre: "Personal", info: "Contrataciones de personal, bolsas de empleo, plantilla y programas de empleo" },
  convenios: { nombre: "Convenios", info: "Convenios y protocolos con otras administraciones y entidades" },
  tributos: { nombre: "Tasas y precios", info: "Precios públicos, tasas, devoluciones y bonificaciones" },
  gastos: { nombre: "Gastos y facturas", info: "Aprobación de gastos, facturas y reconocimientos de crédito" },
  tramite: { nombre: "Trámite", info: "Aprobación del acta anterior, urgencia y otros trámites de la sesión" },
  otros: { nombre: "Otros", info: "Asuntos que no encajan en las demás categorías" }
};

export type Senal = "modificacion" | "extrajudicial" | "convalidacion" | "omision" | "reparo" | "prorroga";

export const SENALES: Record<Senal, { nombre: string; info: string }> = {
  modificacion: { nombre: "Modificación de contrato", info: "Un contrato ya adjudicado cambia (normalmente sube de precio) sin nueva licitación. Es legal en los casos que prevé la ley de contratos; conviene ver el motivo y el importe." },
  extrajudicial: { nombre: "Reconocimiento extrajudicial de crédito", info: "Se reconocen y pagan gastos hechos sin crédito o sin el procedimiento ordinario, a menudo de años anteriores. Es el trámite legal para pagar a quien ya prestó el servicio." },
  convalidacion: { nombre: "Convalidación", info: "Se da por buena una actuación hecha sin seguir el procedimiento (sin acuerdo previo, fuera de plazo o sin el órgano competente)." },
  omision: { nombre: "Omisión de fiscalización", info: "Un gasto se hizo sin el control previo obligatorio de Intervención." },
  reparo: { nombre: "Reparo de Intervención", info: "Intervención se opuso al gasto o al procedimiento y el órgano decidió seguir adelante." },
  prorroga: { nombre: "Prórroga", info: "Un contrato se alarga más allá de su plazo inicial. Es normal si el contrato lo prevé; varias seguidas retrasan una nueva licitación." }
};

export type PuntoJunta = {
  numero: string; // "3", "6.1"
  titulo: string;
  expedientes: string[];
  categoria: Categoria;
  resultado: "favorable" | "desfavorable" | "retirado" | null;
  votacion: string | null; // "Unanimidad", "Mayoría absoluta", "Mayoría simple"
  votos?: { aFavor: number; enContra: number; abstenciones: number; ausentes: number }; // "A favor: 5, En contra: 0, …"
  importe: number | null; // the largest amount in the resolution (or the works budget, for licences)
  empresas: string[];
  senales: Senal[];
  acuerdo: string | null; // redacted extract of what was agreed
  detalles?: { expediente: string | null; texto: string; importe: number | null }[]; // licences listed in one item
  fase?: "solicitada" | "aceptada" | "justificada"; // grants: the stage this agreement is about
  encabezado?: true; // a heading whose matters are its sub-items ("5 AUTORIZACIÓN DE GASTOS…" over 5.1, 5.2)
  vacio?: true; // a standing item with nothing brought to it ("No se presentaron ninguno")
};

// An agreement of its own: not procedure, not a heading over sub-items, not an empty item.
export const isAgreement = (p: PuntoJunta) => p.categoria !== "tramite" && !p.encabezado && !p.vacio;

// "No se presentaron ninguno" (or "ninguna", "nunguno") near the start, after at most the tail of
// a wrapped title; or nothing but a rule of underscores.
const NOTHING_LEAD = /\bno se (?:han )?present\w*\s+(?:ning|nung)\w*|^\s*(?:ninguno|sin asuntos)\b/i;
const isEmptyItem = (flatBody: string) => NOTHING_LEAD.test(flatBody.slice(0, 140)) || /^[\s_.\-–]*$/.test(flatBody);

// "Factura n.º X, de la entidad CLECE S.A. con CIF n.º …, correspondiente al servicio de ayuda a
// domicilio del mes de octubre 2019, por importe de 40.567,48 €": who, what for and how much.
function invoices(body: string): string | null {
  const flat = body.replace(/\s+/g, " ");
  const found = [...flat.matchAll(/factura\s+n\.?\s*[º°o]?\s*[\w/.-]+,?\s+de\s+(?:la\s+(?:entidad|empresa|mercantil)\s+)?(.+?)(?:,?\s+con\s+(?:CIF|NIF)[^,]*?)?,?\s+(?:correspondiente|relativa|por el concepto)\s+(?:al?|a la|de)?\s*(.+?),?\s+por\s+(?:un\s+)?importe\s+(?:total\s+)?de\s+([\d.]+,\d{2})\s*€/gi)];
  if (!found.length) return null;
  const list = found.slice(0, 6).map((m) => `${m[1].trim()}, ${m[2].trim()}: ${m[3]} €`);
  return `Se aprueban ${found.length === 1 ? "la factura" : `${found.length} facturas`}: ${list.join("; ")}${found.length > 6 ? "; y otras" : ""}.`;
}

export type SesionJunta = {
  id: string;
  version: number;
  fecha: string | null;
  numero: string | null; // "JGL/2026/14"
  tipo: "ordinaria" | "extraordinaria" | "urgente" | null;
  horario: { inicio: string; fin: string } | null;
  presidente: string | null;
  asistentes: { nombre: string; asiste: boolean; motivo?: string }[];
  puntos: PuntoJunta[];
  escaneada: boolean; // no text layer (needs OCR)
  dniVisibles: boolean; // the council's own PDF shows full identity numbers: our copy is not served
};

const MONTHS: Record<string, number> = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };
const MONTH = Object.keys(MONTHS).join("|");

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const clean = (s: string) => s.replace(/\s+/g, " ").replace(/\s+([.,;:])/g, "$1").trim();
const iso = (d: number, m: number, y: number) => (d && m && y >= 2000 ? `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` : null);

// Page furniture: letterheads, footers and the e-signature margin.
const FURNITURE = [
  /^ayuntamiento de gines$/i,
  /^(?:plaza de españa|calle conde de ofalia)[^\n]*(?:tfno|tel)/i,
  /^excmo\.? ayto\.? de gines/i,
  /^documento firmado electr[oó]nicamente/i,
  /^(?:c[oó]d(?:igo)?\.? (?:de )?validaci[oó]n|verificaci[oó]n:|url de validaci[oó]n|sello de (?:la )?administraci)/i,
  /^p[aá]gina \d+ de \d+$/i,
  /^\d{1,3}$/,
  /^secretar[íi]a$/i
];

function lines(text: string): string[] {
  return text
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.replace(/[\u0000-\u0008\ufffd]/g, "").trimEnd())
    .filter((l) => !FURNITURE.some((re) => re.test(l.trim())));
}

const EUROS = /(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?\s*(?:\.-\s*)?(?:€|euros?\b|eur\b)/gi;
function amounts(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(EUROS)) {
    // An insurance's cover or limit is no cost: "capital asegurado … 601.000 euros", "máximo de
    // indemnización por riesgo de 1.202.024 €", "cubre un máximo de 1202,24 €", "cobertura … 600.000€
    // por siniestro".
    const before = text.slice(Math.max(0, m.index! - 90), m.index);
    const after = text.slice(m.index! + m[0].length, m.index! + m[0].length + 30);
    if (/(?:cobertura|capital asegurado|indemnizaci[oó]n|subl[ií]mite|cubre un m[aá]ximo)\b[^€]*$/i.test(before) || /^\s*(?:por siniestro|por v[ií]ctima)/i.test(after)) continue;
    const value = Number(m[1].replace(/\./g, "")) + (m[2] ? Number(m[2].padEnd(2, "0")) / 100 : 0);
    if (value > 0 && value < 1e9) out.push(value);
  }
  return out;
}

const EXP = /\b(?:expediente|expte)\s*\.?\s*(?:n\.?\s*[º°o]\.?)?\s*:?\s*(\d{1,2}(?:\.\d{3})|\d{1,6})\s*\/\s*(20\d{2}|\d{2})\b/gi;
function caseFiles(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(EXP)) {
    const year = m[2].length === 2 ? `20${m[2]}` : m[2];
    out.add(`${Number(m[1].replace(/\./g, ""))}/${year}`);
  }
  return [...out];
}

// Companies named in the item: a run of capitalised words ending in a legal form.
const COMPANY = /((?:[A-ZÁÉÍÓÚÑÜ0-9][A-ZÁÉÍÓÚÑÜ0-9&'’.\-]*,?\s+){1,8}?)(S\.?\s?L\.?\s?U\.?|S\.?\s?L\.?\s?L\.?|S\.?\s?L\.?\s?P\.?|S\.?\s?A\.?\s?U\.?|S\.?\s?L\.?|S\.?\s?A\.?|S\.?\s?COOP\.?(?:\s?AND\.?)?)(?=[\s,.;:)]|$)/g;
const NOT_COMPANY = /^(?:EL|LA|LOS|LAS|DE|DEL|Y|A|EN|POR|CON|PARA|AL|D|Dª|DON|DOÑA|SR|SRA|EMPRESA|ENTIDAD|MERCANTIL|ADJUDICATARIA|CONTRATISTA)\b\.?\s*/;
function companies(text: string): string[] {
  const out = new Map<string, string>();
  for (const m of text.replace(/\s+/g, " ").matchAll(COMPANY)) {
    let name = m[1].trim().replace(/,$/, "");
    while (NOT_COMPANY.test(name)) name = name.replace(NOT_COMPANY, "");
    if (name.split(/\s+/).length < 1 || name.length < 3 || /^\d/.test(name)) continue;
    const full = `${name}, ${m[2].replace(/\s/g, "").toUpperCase()}`;
    const key = fold(name).replace(/[^a-z0-9]/g, "");
    if (key.length >= 3 && !out.has(key)) out.set(key, full);
  }
  return [...out.values()].slice(0, 8);
}

const ROLE = /^(?:alcalde|alcaldesa|arquitect|secretari|vicesecretari|interventor|interventora|tesorer|concejal|teniente|tte|presidente|presidenta|t[eé]cnic|delegad|notari|letrad|aparejador|ingenier|director|directora|jefe|jefa|coordinador|coordinadora|trabajador|educador|psic[oó]log|registrador|juez|magistrad|fiscal|polic[ií]a|agente|portavoz|diputad|consejer|ministr|gerente)/i;
const HONORIFIC = /\b(?:D\.\s?ª|D\s?ª|Dña|DÑA|Doña|DOÑA|Don|DON|D|Sra|SRA|Sr|SR|Srta)\.?\s+((?:(?:[A-ZÁÉÍÓÚÑ][\p{L}'’-]*\.?|de|del|la|las|los|y)\s?){1,7})/gu;

export function redact(text: string, keep: Set<string>, hide: string[] = []): string {
  let out = text
    .replace(/\b\d{8}\s?-?[A-HJ-NP-TV-Z]\b|\b[XYZ]-?\d{7}-?[A-Z]\b/g, "[DNI]")
    .replace(/(?:\*{2,3}|X{3})\s?\d{3,5}\s?(?:\*{1,3}|X{2})/g, "[DNI]")
    // What is left of a masked id ("con DNI n.º 5358"): a person's, never a company's (letter first).
    .replace(/\b((?:con\s+)?(?:DNI|NIE|D\.N\.I\.)\s*(?:n\.?\s*[º°o]\.?)?\s*:?\s*)[\dXx*]{3,9}[A-Za-z*]?\b/g, "$1[DNI]")
    // Home addresses of private individuals.
    .replace(/\bcon domicilio(?: a efectos de notificaciones)?\s+(?:en|sito en)\s+[^,;]+?(?=,|;|\.\s|$)/gi, "con domicilio [dirección]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[correo]")
    .replace(/\b(?:\+34\s?)?[6-9]\d{2}\s?\d{2,3}\s?\d{2,3}\s?\d{0,3}\b/g, (m) => (m.replace(/\s/g, "").length >= 9 ? "[teléfono]" : m));
  // "Ntra. Sra. del Rocío" (Nuestra Señora) names a school or a street, not a person.
  out = out.replace(/\b(Ntra|NTRA|Nuestra|NUESTRA)\.?\s+(Sra|SRA|Señora|SEÑORA)\.?/g, "$1\u2060 $2\u2060");
  out = out.replace(HONORIFIC, (whole, name: string) => {
    const n = name.trim();
    if (ROLE.test(n)) return whole;
    const key = fold(n).replace(/\s+/g, " ").trim();
    for (const k of keep) if (key.startsWith(k) || k.startsWith(key)) return whole;
    return "[nombre] ";
  });
  for (const h of hide) {
    if (h.length < 8) continue;
    const pattern = new RegExp(h.normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/\s+/).map((w) => w.replace(/[^\w]/g, "").split("").map((c) => `${c}[\\u0300-\\u036f]?`).join("")).join("\\s+"), "gi");
    out = out.normalize("NFD").replace(pattern, "[persona física]").normalize("NFC");
  }
  return out
    .replace(/(Ntra|NTRA|Nuestra|NUESTRA)\u2060 (Sra|SRA|Señora|SEÑORA)\u2060/g, (_m, a: string, b: string) => `${a}${a.length <= 4 ? "." : ""} ${b}${b.length <= 3 ? "." : ""}`)
    .replace(/\[nombre\]\s+(?=[,.;:)])/g, "[nombre]")
    .replace(/\s{2,}/g, " ");
}

function categoryOf(title: string, body: string): Categoria {
  const t = fold(title);
  const b = fold(body.slice(0, 1500));
  const either = (re: RegExp) => re.test(t) || (/^(expediente \d+\/\d+\.?\s*)?$/.test(t) && re.test(b));
  if (/acta de la sesion anterior|aprobacion del acta(?! de (?:designacion|replanteo|recepcion|comprobacion|inicio|precios|la mesa))|^sometidos? (a votacion )?(el|los) borrador|aprobacion de (las )?actas|asuntos varios|no se presentaron|inclusion por razones de urgencia|caracter (urgente|telematico)|ratificacion (del?|el) ca\w{2,5}ter |ratificar el caracter|ratificacion de la urgencia|(?:inclusion|consideracion) por (?:la )?(?:via|razon|razones|orden) de urgencia|asuntos de urgencia|^urgencias?\.?$/.test(t)) return "tramite";
  // The works' health and safety coordinator ("APROBACIÓN DEL ACTA DE DESIGNACIÓN DEL COORDINADOR DE
  // SEGURIDAD Y SALUD … PLAN PROVINCIAL…"): part of running a works contract, whoever funds it.
  if (/designacion del coordinador|coordinador de seguridad y salud/.test(t)) return "contratacion";
  if (either(/emergencia social|prestaciones economicas|solicitud de prestacion|ayuda servicios sociales|ayudas? (economicas? )?(de )?emergencia|ayudas? economicas?|p\.?a\.?e\.?s|suministros (minimos )?vitales|ayuda(s)? (al|para el) alquiler|exclusion social.*ayuda|ayuda de alimentos|emergencias sociales|ayudas alimentarias/)) return "ayudas";
  if (either(/subvencion|subvenciones|programa .*diputacion|plan .*(provincial|contigo|actua)|fondos? (europeos|next)|feder\b|edusi|concertacion|subevncion|ppcos|convocatoria destinada a entidades locales|programa municipal mas sevilla|fondo fear|prevencion de la exclusion social/)) return "subvenciones";
  if (either(/enajenacion|concesion (de terreno|uso)|parcela|finca|permuta|cesion (gratuita|de uso)|arrendamiento|alquiler de (nave|local|inmueble)|reversion|inventario|concesion (demanial|administrativa|del uso)|uso privativo|adquisicion de (inmueble|terreno|vivienda)|patrimonio|autorizacion de uso y disfrute|huertos?|uso temporal de locales|regularizaciones? de(l)? cementerio|parcelas? (en|del) cementerio/)) return "patrimonio";
  if (either(/contrat(o|acion) (de|del|menor|mayor|administrativ)|adjudicacion|licitacion|pliego|prorroga|plan de seguridad y salud|acta de replanteo|replanteo|certificacion (de obra|n)|recepcion de (la )?obra|garantia|fianza definitiva|modificacion del contrato|revision de precios|proyecto (tecnico|basico|de ejecucion|de obra|de demolicion|de reforma|de rehabilitacion)|aprobacion (del |de )?(nuevo )?proyecto|aprobacion de .?proyecto|proyecto rehabilitacion|certificaciones? n|modificado|reformado|direccion de obra|mesa de contratacion|requerimiento .*adjudicat|\bcertificacion(es)?\b|modificacion (del )?contrato|acuerdo marco|planes de seguridad|recurso especial en materia de contratacion|ventaja competitiva|criterios evaluables|^(expediente \d+\/\d+\.?\s*)?contrato\b|inicio (del )?expediente (de )?contratacion|concesion de(l)? servicios?|convalidacion (de )?(las )?actuaciones (de )?obra|correccion (de errores en )?(el )?proyecto|refundido (del )?proyecto|proyecto de embellecimiento|memoria tecnica|actuacion proyectada|adquisicion (de )?vehiculo|contrato (de )?obra|precio hora/)) return "contratacion";
  if (either(/estudio de detalle|sistema de compensacion|expropiacion|reparcelacion|plan general de ordenacion|\bpgou\b|\bpgom\b|plan de participacion ciudadana|plan parcial|plan especial|innovacion (del|de la)|proyecto de urbanizacion/)) return "urbanismo";
  if (either(/\bbases\b|concurso|certamen|premio|convocatoria de (becas|ayudas a (asociaciones|entidades|clubes|deportistas))|becas|cartel(es)? de|carnaval/)) return "premios";
  if (either(/licencia|liencia|horario (de )?(cierre|actividad|apertura)|ampliacion (del? )?horario|cambio de titularidad|utilizacion de (un )?espacio|para (la )?actividad de|para oficina|declaracion responsable|eficacia de actividad|actividades (no )?sujetas|calificacion ambiental|ocupacion de (la )?via publica|primera ocupacion|segregacion|utilizacion de (la )?via|terraza|veladores|legalizacion (de )?obras?|calificacion ambienta|ocupacion (de(l)? )?espacio publico|aprovechamiento especial (del? )?dominio publico|autorizacion(es)? (especiales )?(para la )?(de )?celebracion|actividad ocasional|conciertos? pequeno formato|pequeno formato|^(expediente \d+\/\d+\.?\s*)?actividad de /)) return "licencias";
  if (either(/convenio|protocolo|adhesion|encomienda|acuerdo de colaboracion/)) return "convenios";
  if (either(/bolsa de (empleo|trabajo)|personal laboral|plantilla|relacion de puestos|oferta de empleo|nombramiento (de )?funcionari|programa de empleo|contratacion de personal|contrataciones$|productividad|gratificaci|retribuci|seleccion de personal|plan de empleo|oposicion|interin/)) return "personal";
  if (either(/precios? publicos?|tasas?\b|tributos|devolucion de ingresos|fraccionamiento|aplazamiento|bonificacion|exencion|liquidacion|ordenanza fiscal|padron|recargo|recurso de reposicion/)) return "tributos";
  if (either(/factura|reconocimiento (extrajudicial )?de (credito|obligaciones)|autorizacion de gastos|aprobacion del gasto|gastos? (de|para)|pago (a|de)|justificacion de (pagos|fondos)|anticipo/)) return "gastos";
  // Events the council organises ("Aprobación “VIII OPEN TENIS GINES”", "NOCHE DEL DEPORTE",
  // "Fiestas (Planificación, Organización o Celebración)"); not "FIESTAS LOCALES 2024", the choice of
  // the town's public holidays.
  if (either(/(?<!\bdias )fiestas(?! locales)|festival|open (de )?tenis|noche del deporte|\bevento\b|acciones de caracter cultural|programacion cultural|cabalgata/)) return "eventos";
  return "otros";
}

function signals(title: string, agreed: string): Senal[] {
  const t = fold(`${title} ${agreed}`);
  const out: Senal[] = [];
  if (/\bmodificado\b|\breformado de proyecto|modificacion (n\.?\s*º?\s*\d+\s*)?(del|de los) contratos?|modificado (del|de) proyecto|modificacion (del|de) proyecto|proyecto modificado/.test(t)) out.push("modificacion");
  if (/reconocimiento extrajudicial/.test(t)) out.push("extrajudicial");
  if (/convalid/.test(t)) out.push("convalidacion");
  if (/omision (de la )?(funcion )?(interventora|fiscalizacion)/.test(t)) out.push("omision");
  if (/\breparos?\b|levantamiento del reparo|discrepancia/.test(t)) out.push("reparo");
  if (/prorroga/.test(fold(title))) out.push("prorroga");
  return out;
}

// Emergency aid: one "por importe de X" per beneficiary; older tables give the requested and the
// granted amount on one line, so there the last amount of each line counts.
function aidTotal(body: string): number | null {
  const named = [...body.replace(/\s+/g, " ").matchAll(/importe (?:total )?de\s+([\d.]+(?:,\d{1,2})?\s*(?:\.-\s*)?(?:€|euros?))/gi)].flatMap((m) => amounts(m[1]));
  const perLine = body.split("\n").map((l) => amounts(l)).filter((a) => a.length).map((a) => a[a.length - 1]);
  const list = named.length ? named : perLine;
  return list.length ? Math.round(list.reduce((s, x) => s + x, 0) * 100) / 100 : null;
}

// What an aid item grants. The proposal and the agreement both say "por un importe total de
// 235,20 €": when the agreement names its amounts, only those count, or they count twice. An aid
// denied ("PRIMERO.- DENEGAR la Ayuda…") grants nothing: its amounts are what was asked for and the
// income limits.
function aidAmount(body: string, agreed: string | null): number | null {
  if (agreed && /^\s*denegar\b/i.test(agreed)) return null;
  const named = agreed && /importe (?:total )?de\s+[\d.]+(?:,\d{1,2})?\s*(?:\.-\s*)?(?:€|euros?)/i.test(agreed);
  return aidTotal(named ? agreed : body);
}

// The vote of an item, from the e-office block after its title. Three layouts:
//   "Favorable Tipo de votación: Unanimidad" (or "Unanimidad/Asentimiento");
//   "Favorable Tipo de votación: Ordinaria Tipo de mayoría: Unanimidad" (since 2026): "Ordinaria"
//   is how the vote was taken, the majority is the outcome ("Absoluta", "Simple");
//   the same with its columns apart: "Tipo de votación: / Favorable Tipo de mayoría: Unanimidad /
//   Ordinaria / A favor: 5, En contra: 0, Abstenciones: 0, Ausentes: 0".
const MAJORITY: Record<string, string> = { unanimidad: "Unanimidad", asentimiento: "Unanimidad", absoluta: "Mayoría absoluta", simple: "Mayoría simple", cualificada: "Mayoría cualificada" };
export function voteOf(flatBody: string): { resultado: "favorable" | "desfavorable" | null; votacion: string | null; votos?: PuntoJunta["votos"] } | null {
  const at = flatBody.search(/Tipo de votaci[oó]n/i);
  if (at < 0) return null;
  const block = flatBody.slice(Math.max(0, at - 16), at + 220);
  const outcome = block.match(/\b(Favorable|Desfavorable)\b/);
  const majority = block.match(/Tipo de mayor[íi]a:?\s*(Unanimidad|Absoluta|Simple|Cualificada)/i)?.[1] ?? block.match(/Tipo de votaci[oó]n:?\s*(Unanimidad|Asentimiento)/i)?.[1];
  const counts = block.match(/A favor:?\s*(\d+),?\s*En contra:?\s*(\d+),?\s*Abstenciones:?\s*(\d+)(?:,?\s*Ausentes:?\s*(\d+))?/i);
  return {
    resultado: outcome ? (outcome[1] === "Favorable" ? "favorable" : "desfavorable") : null,
    votacion: majority ? MAJORITY[majority.toLowerCase()] : null,
    ...(counts ? { votos: { aFavor: Number(counts[1]), enContra: Number(counts[2]), abstenciones: Number(counts[3]), ausentes: Number(counts[4] ?? 0) } } : {})
  };
}

// "PRIMERO.-", "PRIMERO . -", "PRIMERO:" and "Primero." (2019).
const FIRST_CLAUSE = /\b(?:PRIMERO|Primero)\s*(?:[.:\-–)]\s*)+(?=\S)/g;
// A technical report quoted before the proposal numbers its sections too ("PRIMERO.
// LEGISLACIÓN APLICABLE."): those are not the agreement.
const REPORT_SECTION = /^(?:LEGISLACI[ÓO]N|ANTECEDENTES|FUNDAMENTOS|CONSIDERACIONES|NORMATIVA|OBJETO|INFORME)\b/;

// Where the agreement's first clause starts, past any quoted report's sections; -1 if none.
function firstClause(flat: string): number {
  for (const m of flat.matchAll(FIRST_CLAUSE)) {
    if (!REPORT_SECTION.test(flat.slice(m.index + m[0].length))) return m.index;
  }
  return -1;
}

// The agreement: from "PRIMERO" (or "acuerda:") up to "SEGUNDO", as one paragraph.
function agreement(body: string): string | null {
  const flat = body.replace(/\s+/g, " ");
  const at = firstClause(flat);
  const first = at >= 0 ? flat.slice(at).match(/^(?:PRIMERO|Primero)\s*(?:[.:\-–)]\s*)+(.+?)(?=\s+(?:SEGUNDO|Segundo)\s*[.:\-–)]|\s+Vista la propuesta|\s+Y no habiendo|$)/) : null;
  if (first) return first[1];
  const agreed = flat.match(/(?:acuerda|adopta(?:n)? (?:por (?:la )?unanimidad(?: de sus miembros)?,? )?(?:el|del|los) siguientes? acuerdos?|adopt[oó],? (?:por (?:la )?unanimidad,? )?(?:el|los) siguientes? acuerdos?|se acuerda|acord[oó])\s*:?\s*(.{20,})/i);
  return agreed ? agreed[1] : null;
}

// The operative part: from "PRIMERO" (or "acuerda:") to the end of the item. The amounts and
// companies of an agreement are often in its later clauses ("TERCERO.- Aprobar el gasto…:
// PRESUPUESTO BASE DE LICITACIÓN … VALOR ESTIMADO 1.028.925,63 €", budgets by year,
// "SEGUNDO.- Requerir a ENDESA ENERGÍA, S.A.U.…"), while `acuerdo` shows the first clause only.
function operative(body: string): string | null {
  const flat = body.replace(/\s+/g, " ");
  const at = firstClause(flat);
  if (at >= 0) return flat.slice(at);
  return agreement(body);
}

/**
 * A date whose year cannot be yet takes the session number's year: the e-office title of
 * JGL/2021/33 says "28 JULIO 2921", and with no date in its scanned header that was its date
 * until December 2026. Without a number to go by, no date rather than an impossible one.
 */
export function fechaConNumero(fecha: string | null, numero: string | null, hoy = new Date()): string | null {
  if (!fecha || Number(fecha.slice(0, 4)) <= hoy.getUTCFullYear() + 1) return fecha;
  const year = numero?.match(/JGL\/(\d{4})\//)?.[1] ?? numero?.match(/^(20\d{2})-\d{4}$/)?.[1];
  return year ? `${year}${fecha.slice(4)}` : null;
}

// The session date in the e-office title: "ACTA JUNTA GOBIERNO LOCAL 11-10-2024_C",
// "JUNTA DE GOBIERNO LOCAL 7 DE FEBRERO DE 2019", "ACTA … 7 OCTUBRE 2024".
export function dateFromTitle(title: string): string | null {
  const t = title.replace(/_/g, " ");
  const m = t.match(new RegExp(`(\\d{1,2})\\s*(?:DE\\s+)?(${MONTH})\\s*(?:DE\\s+)?(\\d{2,4})`, "i")) ?? t.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (!m) return null;
  const month = /^\d+$/.test(m[2]) ? Number(m[2]) : MONTHS[m[2].toLowerCase()];
  const year = Number(m[3].length === 2 ? `20${m[3]}` : m[3]);
  return month >= 1 && month <= 12 ? iso(Number(m[1]), month, year) : null;
}

function header(text: string, title: string) {
  const head = text.slice(0, 6000).replace(/[ \t]+/g, " ");
  // The date of the session, in order of trust: the "Fecha" of the header table; the date
  // printed just before its "Desde las … hasta las …" (in OCR'd minutes the table's labels and
  // values come apart: "Tipo Convocatoria / Fecha / …" then "Ordinaria / 2 de Julio de 2021 /
  // Desde las 13:39"); "DÍA … DE … DE …"; the date in the e-office title; "celebrada el …".
  // Only then any "a 26 de febrero de 2020" in the first pages, which can be a date the minutes
  // cite (JGL/2021/29, f9246e5e: dated 2020-02-26 until December 2026), and only if the title
  // has no date.
  const at = (m: RegExpMatchArray | null) => (m ? iso(Number(m[1]), MONTHS[m[2].toLowerCase()], Number(m[3])) : null);
  const fecha =
    // The label starts its line: "… con fecha 26 de febrero de 2020" in an agreement is not it.
    at(head.match(new RegExp(`(?:^|\\n)[ \\t]*Fecha:?\\s*(\\d{1,2})\\s+de\\s+(${MONTH})\\s+de\\s+(\\d{4})`, "i"))) ??
    at(head.match(new RegExp(`(\\d{1,2})\\s+de\\s+(${MONTH})\\s+de\\s+(\\d{4})\\s*\\n\\s*Desde las`, "i"))) ??
    at(head.match(new RegExp(`D[ÍI]A\\s+(\\d{1,2})\\s+DE\\s+(${MONTH})\\s+DE\\s+(\\d{4})`, "i"))) ??
    dateFromTitle(title) ??
    // "celebrada el día …" is often the previous session, whose minutes are approved.
    at(head.match(new RegExp(`celebrada el\\s+(\\d{1,2})\\s+DE\\s+(${MONTH})\\s+DE\\s+(\\d{4})`, "i"))) ??
    at(head.match(new RegExp(`a\\s+(\\d{1,2})\\s+de\\s+(${MONTH})\\s+de\\s+(\\d{4})`, "i")));
  const kind = head.match(/Tipo Convocatoria:?\s*([^\n]+)/i)?.[1] ?? head.match(/SESI[ÓO]N\s+(ORDINARIA|EXTRAORDINARIA(?:\s+Y\s+URGENTE)?|URGENTE)/i)?.[1] ?? "";
  const tipo = /urgente/i.test(kind) ? "urgente" : /extra\s?ordinaria/i.test(kind) ? "extraordinaria" : /ordinaria/i.test(kind) ? "ordinaria" : null;
  const numero = head.match(/\b(JGL\/\d{4}\/\d{1,3})\b/)?.[1] ?? title.match(/\b(20\d{2}-\d{4})\b/)?.[1] ?? null;
  // "Desde las 11:40 hasta 11:59 horas", "Desde las 14,16 horas hasta las 15,05 horas", "Desde las
  // 14. 15 hasta las 14.3 8 horas" (the text layer's spacing), "Desde las 13:41hasta las 14:16".
  const hm = head.match(/Desde las\s+(\d{1,2})\s*[:.,]\s*(\d)\s*(\d)\s*(?:horas?\s*)?hasta\s+(?:las\s+)?(\d{1,2})\s*[:.,]\s*(\d)\s*(\d)\b/i);
  const horario = hm ? { inicio: `${hm[1]}:${hm[2]}${hm[3]}`, fin: `${hm[4]}:${hm[5]}${hm[6]}` } : hoursInWords(text);
  // In OCR'd minutes "Presidida por" can be followed by the next label ("Secretario").
  const chair = head.match(/Presidida por:?[ \t]*([^\n]+)/i)?.[1]?.trim();
  const presidente = (chair && !/^(?:Secretari[oa]|Tipo|Fecha|Duraci|Lugar|DNI|Asiste)/i.test(chair) ? chair : null) ?? head.match(/Presidiendo la sesi[óo]n el Sr\.? Alcalde,?\s*D\.?\s*([^,\n]+)/i)?.[1]?.trim() ?? null;
  return { fecha: fechaConNumero(fecha, numero), tipo: tipo as SesionJunta["tipo"], numero, horario, presidente };
}

// The attendance table: "Nombre y Apellidos Asiste" then "[DNI] Name SÍ|NO" lines; absences may
// come with a reason ("1. Name: «VACACIONES»").
function attendance(all: string[]): SesionJunta["asistentes"] {
  // "DNI Nombre y Apellidos Asiste", "Nº de identificación Nombre y Apellidos Asiste" (2024) and
  // "Nombre y Apellidos Tipo de miembro Asiste" (2024–2026), whose rows end "Miembro con derecho a
  // voto SÍ".
  const start = all.findIndex((l) => /^\s*(?:DNI\s+|N[ºo°] de identificaci[oó]n\s+)?Nombre y Apellidos\s+(?:Tipo de miembro\s+)?Asiste/i.test(l));
  if (start < 0) return nameList(all) ?? prose(all);
  const out: SesionJunta["asistentes"] = [];
  // An "Observaciones" column may follow: "MANUEL CAMINO GARRIDO … NO Vacaciones".
  const notes = /Observaciones/i.test(all[start]);
  // When the table's cells wrap, a name comes in pieces around its "SÍ": "María de las Mercedes
  // Camino Miembro con derecho a" / "SÍ" / "Villadiego voto" (2026). `pending` is a name still
  // waiting for its answer; `wrapped` the row just completed by an answer on a line of its own.
  let pending = "";
  let wrapped: SesionJunta["asistentes"][number] | null = null;
  for (const raw of all.slice(start + 1, start + 40)) {
    // The page's letterhead can fall inside the table.
    if (/^\s*(?:Ayuntamiento de Gines|Calle Conde de Ofalia|Plaza de España, 1)/i.test(raw)) continue;
    if (/^\s*(?:Asiste como|Una vez verificada|[A-H]\)\s|\d{1,2}\s*[.-])/i.test(raw)) {
      if (out.length) break;
      continue;
    }
    // The identity number column: a whole DNI, or the four digits the e-office shows (2024–2026).
    const l = raw
      .trim()
      .replace(/^(?:[0-9XYZ]\d{7}[A-Z]|[*\d]{1,8}[A-Za-z]?)\s+/, "")
      .replace(/\bMiembro (?:con|sin)(?: derecho(?: a(?: voto)?)?)?(?=\s|$)/gi, " ")
      .replace(/(?:^|\s)(?:derecho a voto|a voto|voto)$|^(?:derecho a voto|derecho a|voto)(?=\s|$)/i, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!l) continue;
    const m = l.match(notes ? /^(.*?)\s*\b(S[ÍI]|NO)(?:\s+(\S.{0,60}))?$/ : /^(.*?)\s*\b(S[ÍI]|NO)$/);
    if (m && (m[1] || pending)) {
      // "RAMÓN PERALÍAS GARCÍA (Sale a las 11:02) SÍ": a note on the name.
      const named = `${pending} ${m[1]}`.match(/^(.*?)\s*(?:\(([^)]*)\))?$/)!;
      const motivo = m[3] ?? named[2];
      const row: SesionJunta["asistentes"][number] = { nombre: titleCase(named[1]), asiste: /^S/i.test(m[2]), ...(motivo ? { motivo: motivo.trim().toLowerCase() } : {}) };
      out.push(row);
      // "RAMÓN CARLOS Miembro con SÍ" / (page break) / "PERALÍAS GARCÍA derecho a voto": a member
      // type cell cut short means the name cell wrapped too.
      wrapped = m[1] && !/\bMiembro (?:con|sin)\b(?! derecho a voto)/i.test(raw) ? null : row;
      pending = "";
      continue;
    }
    if (m) break;
    // A piece of a name: the end of the one just answered, or the start of the next.
    if (wrapped && !pending && l.split(" ").length <= 2) {
      wrapped.nombre = titleCase(`${wrapped.nombre} ${l}`);
      wrapped = null;
      continue;
    }
    wrapped = null;
    if (!/^[\p{L} .ªº'-]+$/u.test(l) || l.split(" ").length > 6) {
      if (out.length) break;
      continue;
    }
    pending = pending ? `${pending} ${l}` : l;
  }
  const reasons = all.slice(start, start + 60).join("\n");
  for (const m of reasons.matchAll(/^\s*\d+\.\s*(.+?):\s*[«"“](.+?)[»"”]/gm)) {
    const who = out.find((a) => fold(a.nombre) === fold(titleCase(m[1])));
    if (who) who.motivo = m[2].trim().toLowerCase();
  }
  return out;
}

// "ASISTENCIA A LA SESIÓN" / "Nombre y Apellidos" and then just the names of those present (2021–
// 2023), maybe followed by "NO ASISTEN:" ("Pablo Luis Rodríguez Sánchez, Vacaciones.") or
// "Excusas de asistencia presentadas:" ("1. David Ostos Ruiz: «baja»").
function nameList(all: string[]): SesionJunta["asistentes"] | null {
  const start = all.slice(0, 60).findIndex((l) => /^\s*ASISTENCIA A LA SESI[ÓO]N\b|^\s*Asisten los siguientes Concejal/i.test(l));
  if (start < 0) return null;
  const out: SesionJunta["asistentes"] = [];
  let absent = false;
  for (const raw of all.slice(start + 1, start + 30)) {
    const l = raw.trim();
    if (/^(?:Nombre y Apellidos|SRES\. CONCEJALES.*)$/i.test(l) || !l) continue;
    if (/^(?:NO ASISTEN|Excusas de asistencia)/i.test(l)) {
      absent = true;
      continue;
    }
    if (/^\s*(?:Ayuntamiento de Gines|Calle Conde de Ofalia|Plaza de España, 1)/i.test(l)) continue;
    if (/^(?:Asiste como|Una vez verificada)/i.test(l)) break;
    const m = absent
      ? l.match(/^(?:\d+\.\s*)?([\p{L} .ª'-]+?)\s*(?:[,:]\s*[«"“]?\s*([^»"”]+?)\s*[»"”]?)?\.?$/u)
      : l.match(/^([\p{L} .ª'-]+)$/u);
    if (!m || m[1].split(/\s+/).length < 2 || m[1].split(/\s+/).length > 7) break;
    out.push({ nombre: titleCase(m[1]), asiste: !absent, ...(absent && m[2] ? { motivo: m[2].trim().toLowerCase() } : {}) });
  }
  return out.length ? out : null;
}

// 2019: "Presidiendo la sesión el Sr. Alcalde, D. Romualdo Garrido Sánchez, … se reúnen en la Casa
// Consistorial los Sres. Ttes. de Alcalde, D. A, Dª B, … y Dª C, para celebrar sesión …". Only the
// members: the Secretary and the Comptroller who also attend are staff.
function prose(all: string[]): SesionJunta["asistentes"] {
  const head = all.slice(0, 30).join(" ").replace(/\s+/g, " ");
  const chair = head.match(/Presidiendo la sesi[óo]n el Sr\.? Alcalde,? D\.?ª?\s+([^,]+),/i)?.[1];
  const rest = head.match(/se re[úu]nen\b.*?\bTtes?\. de Alcalde,?\s+(.+?),? para celebrar/i)?.[1];
  if (!chair && !rest) return [];
  const names = [chair, ...(rest ?? "").split(/,\s*|\s+y\s+(?=(?:D\.|Dª|Doña|Don)\s)/)]
    .map((n) => n?.replace(/^(?:D\.ª|Dª|D\.|Doña|Don)\s*/, "").trim())
    .filter((n): n is string => !!n && /^[\p{L} .'-]+$/u.test(n) && n.split(" ").length >= 2);
  return names.map((n) => ({ nombre: titleCase(n), asiste: true }));
}

const SMALL = new Set(["de", "del", "la", "las", "los", "y"]);
function titleCase(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .map((w, i) => (i > 0 && SMALL.has(w) ? w : w.replace(/^(\p{L})/u, (c) => c.toUpperCase())))
    .join(" ")
    .replace(/\bMª\b/gi, "Mª");
}

// Item starts: "3.- …", "3º.- …", "6.1.- …", "8- …" (a dash after the number; plain "1." lists
// inside resolutions and bases have none). Numbers must follow on: the next item, or the next
// sub-item, so stray numbered lines in the body do not start items.
// "1,- APROBACIÓN DEL ACTA…": a comma typed for the dot.
const START = /^\s*(\d{1,2})\s*[º°]?\s*(?:\.\s*(\d{1,2}))?\s*[.,]?\s*[-–]+\s*(\S.*)$/;
// Since ~2024 items are "1. Expediente …" or even "5.Expediente …": a plain dot, then a heading.
const START_DOT = /^\s*(\d{1,2})\s*\.\s*((?:expediente|expte|aprobaci[oó]n|ratificaci[oó]n|daci[oó]n|dar cuenta|inclusi[oó]n|lectura|asuntos|ruegos|propuesta|moci[oó]n|toma de conocimiento)\b.*|[A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ ,.()"“”-]{11,}.*)$/i;
// "5.1. AYUDAS ECONÓMICAS DE EMERGENCIA…" (2020), "5.1 AYUDAS…" (2019), "12.1 ACEPTACIÓN…" (2022):
// a sub-item with no dash, in capitals,
// so the numbered clauses of quoted bases ("5.1. Objeto…") are not taken for one.
const START_SUBDOT = /^\s*(\d{1,2})\s*\.\s*(\d{1,2})\s*\.?\s+([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ ,.()"“”-]{11,}.*)$/;
// The fourth value says how the number was written: "dash" ("10.- …") or "dot" ("10. …").
const matchStart = (raw: string): [string, string | undefined, string, "dash" | "dot"] | null => {
  // "**11.- Expediente 7536/2025. … 2025.**Por el Sr. Alcalde…": the minutes' own bold marks;
  // "´1.- Ratificación…": a stray accent typed before the number.
  const line = raw.replace(/^(\s*)(?:\*{1,2}|[´`'‘’])(?=\s*\d)/, "$1");
  const m = line.match(START);
  if (m) return [m[1], m[2], m[3], "dash"];
  const s = line.match(START_SUBDOT);
  if (s && upperShare(s[3]) >= 0.8) return [s[1], s[2], s[3], "dot"];
  // "10.1. Asunto Urgente . Expediente 3043/2022. MODIFICACIÓN…" (2022).
  const u = line.match(/^\s*(\d{1,2})\s*\.\s*(\d{1,2})\s*\.\s+((?:asunto urgente|expediente|expte)\b.*)$/i);
  if (u) return [u[1], u[2], u[3], "dot"];
  const d = line.match(START_DOT);
  return d ? [d[1], undefined, d[2], "dot"] : null;
};
const TITLE_STOP = /^\s*(?:Abierto el punto|No se present|No se incorpora|Favorable|Desfavorable|Tipo de votaci|El Sr\.|La Sra\.|Visto|Vista|Vistos|De conformidad|S ?ometid[oa]s?|Se aprueba|El acta de la sesi|Se presenta|Se da cuenta|Se justifica|Se somete|Se propone|“|"|Por (?:la|el) |Dada cuenta|Considerando|Resultando|Antecedentes|Habi[eé]ndose|Conocid[oa]|PRIMERO)/i;

type Raw = { numero: string; titulo: string; body: string[] };

const HEAD_WORDS = /^(?:expediente|expte|aprobaci[oó]n|ratificaci[oó]n|ratificar|daci[oó]n|dar cuenta|inclusi[oó]n|lectura|asuntos|ruegos|propuesta|moci[oó]n|toma de conocimiento|licencias?|declaraci[oó]n de eficacia|autorizaci[oó]n de gastos|contrataci[oó]n|subvenci[oó]n|convenio|programa|solicitud|adjudicaci[oó]n|bases|urgencias?|sometid[oa]s? (?:a votaci[oó]n )?(?:el|los) borrador(?:es)?)\b/i;
const upperShare = (s: string) => {
  const letters = s.slice(0, 80).match(/\p{L}/gu) ?? [];
  return letters.length ? letters.filter((c) => c === c.toUpperCase() && c !== c.toLowerCase()).length / letters.length : 0;
};
// A top-level item reads as a heading; numbered conditions, form rows and absence reasons do not.
function headingLike(title: string): boolean {
  const t = title.trim();
  // "3.- Contratación artística para “Una Pará en Gines 2025”……………..20.022,11 €": a line of a
  // budget, with dot leaders.
  if (/(?:\.{4,}|…{2,})/.test(t)) return false;
  if (/:\s*[«"“]/.test(t) || /^[\p{L} .]{5,60}:$/u.test(t) || /^datos personales/i.test(t)) return false;
  // One word only when it is a heading of its own: "3.- URGENCIA." (09-09-2022).
  if (t.split(/\s+/).length < 2) return /^urgencias?\.?$/i.test(t);
  return HEAD_WORDS.test(t) || upperShare(t) >= 0.6;
}

// Documents quoted inside an item (a contract's specifications, a report) have numbered
// sections of their own, and their numbers can happen to continue the agenda ("13.- Expediente
// …" then "14. ASPECTOS A CONSIDERAR…"). So an item that doesn't start "Expediente …" must be
// written like the session's earlier items: with the same "N.-" or "N." style, and, when they
// all start with a heading word ("Expediente", "Aprobación", "Ruegos"…), with one too.
function fitsSession(title: string, style: "dash" | "dot", seen: { style: "dash" | "dot"; head: boolean }[]): boolean {
  // "Expediente 1234/2025. …" is always an item: the council mixes "N." and "N.-" in one
  // session, but quoted sections never start like that.
  if (/^(?:expediente|expte)\b/i.test(title.trim())) return true;
  // Nor do they have the Junta's own headings in capitals: "3. DECLARACIÓN DE EFICACIA DE
  // ACTIVIDADES NO SUJETAS A…" between "2.- LICENCIAS DE OBRAS" and "4.- …" (2019–2021).
  if (HEAD_WORDS.test(title.trim()) && upperShare(title) >= 0.8) return true;
  // Nor the heading that brings in urgent matters, whatever its style: "10. Inclusión por razones
  // de urgencia…" after "9.- Expediente …" (16-12-2022).
  if (/^inclusi[oó]n\b.*urgencia/i.test(title.trim())) return true;
  if (seen.length >= 2 && seen.every((x) => x.style !== style)) return false;
  const rest = seen.slice(1); // the first item is often "Aprobación del acta"
  if (rest.length >= 3 && rest.every((x) => x.head) && !HEAD_WORDS.test(title.trim())) return false;
  return true;
}

// The e-office vote block that follows an item's title: "Favorable Tipo de votación: Unanimidad…",
// or "Tipo de votación:" alone when its columns come apart.
const VOTE_LINE = /^\s*(?:(?:Favorable|Desfavorable)\s+)?Tipo de votaci[oó]n\b/i;

// An item the minutes do not number (2022–2026, often the urgent ones): its title is the lines
// just before its vote block, back to the end of the previous item ("…aprobada por unanimidad de
// sus miembros presentes."), a section ("B) ACUERDOS A ADOPTAR") or a blank line. `from` is the
// first line of the current item's text: a title can't reach back over it, as the lines above are
// that item's own title.
function unnumberedTitle(all: string[], vote: number, from: number): { at: number; title: string; numero: number | null; urgente: number | null; marked: boolean } | null {
  const title: string[] = [];
  let numero: number | null = null;
  let urgente: number | null = null;
  // Whether the title is plainly a new item's: it follows a section ("B) ACUERDOS A ADOPTAR") or
  // starts "Expediente 4047/2026.", "Asunto Urgente 3:" or with a number.
  let marked = false;
  let k = vote - 1;
  for (; k >= from; k -= 1) {
    const l = all[k].trim();
    if (!l) {
      if (title.length) break;
      continue;
    }
    if (/^[A-H]\)\s/.test(l)) {
      marked = true;
      break;
    }
    if (VOTE_LINE.test(l)) break;
    if (title.length && /[.:;”"»]$/.test(l)) break;
    if (title.length === 4) return null;
    // A number the minutes got wrong ("2.-" twice, "4. . Expediente"): the title starts there.
    const numbered = l.match(/^(\d{1,2})\s*[º°]?\s*(?:[.,]\s*){1,2}[-–]*\s*(\S.*)$/);
    // "Asunto Urgente 3: RESOLUCIÓN CONTRATO…" (2022).
    const urgent = l.match(/^Asunto Urgente\s+(\d{1,2})\s*[:.-]\s*(\S.*)$/i);
    if (numbered || urgent) {
      marked = true;
      if (numbered) numero = Number(numbered[1]);
      if (urgent) urgente = Number(urgent[1]);
      title.unshift((numbered ?? urgent)![2]);
      k -= 1;
      break;
    }
    title.unshift(l);
    // "Expediente 4261/2023. …" starts a title, whatever the line above ends with.
    if (/^(?:expediente|expte\.?)\s*\d/i.test(l)) {
      marked = true;
      k -= 1;
      break;
    }
  }
  // It must have ended at something that ends a text, not run out at `from`.
  if (!title.length || k < from) return null;
  const t = clean(title.join(" "));
  return (headingLike(t) || urgente !== null) && !TITLE_STOP.test(t) ? { at: k + 1, title: t, numero, urgente, marked } : null;
}

// In 2020–2024 minutes an urgent matter is announced before its number: its title in capitals,
// why it is urgent ("Por el Sr. Alcalde se somete directamente…", "La urgencia de la tramitación
// de este punto…"), the vote on the urgency, and "…se da cuenta directamente de la propuesta,
// …, siendo aceptada por unanimidad:"; only then "7.2.- LICENCIA DE OBRAS…". That announcement
// closes the previous item's text, but it is the next item's. Taken off `body` and returned. (In
// the e-office layout the same words come after the item's own vote block, inside it.)
const PREAMBLE = /^\s*Por (?:la Alcald[ií]a|el Sr\.? (?:Alcalde|Concejal)|el Presidente|la Presidencia)\b.{0,30}se somete directamente|^\s*L ?a urgencia (?:de|para) (?:la tramitaci[oó]n de )?este (?:punto|asunto)/i;
function urgencyPreamble(body: string[]): string[] {
  const end = body.length;
  if (!end) return [];
  // It ends the item, with the matter put to the board, and no proposal after it.
  const last = clean(body.slice(Math.max(0, end - 4)).join(" "));
  if (!/(?:directamente de la propuesta(?: siguiente)?|aceptad[oa] por (?:la )?unanimidad)[^.:]{0,160}[.:]?$/i.test(last)) return [];
  let at = -1;
  for (let k = end - 1; k >= Math.max(0, end - 40); k -= 1) {
    const l = body[k].trim();
    if (VOTE_LINE.test(l) || /^PRIMERO\b|^Vista la propuesta|siendo aprobad/i.test(l) || matchStart(l)) return [];
    if (PREAMBLE.test(l)) {
      at = k;
      break;
    }
  }
  if (at < 0) return [];
  const tail = clean(body.slice(at).join(" "));
  if (!/urgencia/i.test(tail)) return [];
  // The matter's title written above it ("- APROBACIÓN INSTRUCCIONES PROGRAMA…", "EXPTE. 3805/2021.").
  for (let n = 0; n < 4 && at > 0; n += 1) {
    const l = body[at - 1].trim();
    if (!l || /:$/.test(l) || (upperShare(l.replace(/^-\s*/, "")) < 0.6 && !/^EXPTE\b/i.test(l))) break;
    at -= 1;
  }
  return body.splice(at);
}

const STANDING = /^\s*(?:Aprobaci[oó]n del acta de la sesi[oó]n anterior|LICENCIAS DE OBRAS?|DECLARACI[OÓ]N DE EFICACIA DE ACTIVIDADES (?:NO )?SUJETAS A CALIFICACI[OÓ]N(?: AMBIENTAL)?|AUTORIZACI[OÓ]N DE GASTOS Y APROBACI[OÓ]N DE FACTURAS|ASUNTOS VARIOS)\.?\s*$/i;

function splitItems(all: string[]): Raw[] {
  const items: Raw[] = [];
  let top = 0;
  let sub = 0;
  let current: Raw | null = null;
  // Where the current item's text starts, and whether its vote block has been read.
  let bodyFrom = 0;
  let voted = false;
  // The open item brings in urgent matters ("3.- Inclusión por la vía de urgencia…"): those
  // without a number are its sub-items, as in the minutes that number them ("13.7").
  let urgencies = false;
  const seen: { style: "dash" | "dot"; head: boolean }[] = [];
  // Since 2024 the minutes end with an "ÍNDICE DE ANEXOS" that lists the items again ("1. Expediente
  // 4047/2026. …") followed by the annexed documents: no items there, and no item's text.
  const annexes = all.findIndex((l) => /^\s*[ÍI]NDICE DE ANEXOS\b/i.test(l));
  const end = annexes < 0 ? all.length : annexes;
  // Where each sub-item number ("3.2") is written, to tell whether the open item goes on.
  const subAt = new Map<string, number[]>();
  for (let i = 0; i < end; i += 1) {
    const m = matchStart(all[i]);
    if (m?.[1]) subAt.set(`${Number(m[0])}.${Number(m[1])}`, [...(subAt.get(`${Number(m[0])}.${Number(m[1])}`) ?? []), i]);
  }
  // A heading while the minutes still have the open item's next sub-item to come belongs to a
  // document quoted in it: an aid application form's "4. AUTORIZACIÓN PADRÓN MUNICIPAL…" and "5.
  // DATOS BANCARIOS" inside 3.1, before "3.2- REQUERIMIENTO PREVIO…" (19-08-2022).
  const stillOpen = (i: number) => sub > 0 && (subAt.get(`${top}.${sub + 1}`) ?? []).some((k) => k > i);
  // A document quoted in an item can have an index: "1.-CONTENIDO MÍNIMO…", "2.- FORMA DE
  // REMISIÓN…", "3.-…" on consecutive lines, with no text between (13-01-2024), or a table of
  // contents "3.- FINALIDAD 9" (with page numbers). The minutes' own items always have text.
  const indexLine = new Set<number>();
  for (let i = 0; i + 2 < end; i += 1) {
    const run = [i];
    while (run.length < 40 && run[run.length - 1] + 1 < end) {
      const a = matchStart(all[run[run.length - 1]]);
      const b = matchStart(all[run[run.length - 1] + 1]);
      if (!a || !b || a[1] || b[1] || Number(b[0]) !== Number(a[0]) + 1) break;
      run.push(run[run.length - 1] + 1);
    }
    if (run.length >= 3) {
      run.forEach((k) => indexLine.add(k));
      i = run[run.length - 1];
    }
  }
  // Then the document's sections repeat those entries: not items either.
  const key = (t: string) => fold(t).replace(/[^a-z]/g, "").slice(0, 30);
  const indexed = new Set([...indexLine].map((k) => key(matchStart(all[k])![2])));
  // A report quoted from its first numbered section ("“ 1.- ANTECEDENTES Y OBJETO") runs to its
  // closing ”: its sections ("3.- DOCUMENTACIÓN APORTADA") are not items (06-03-2025).
  let report = false;
  for (let i = 0; i < end; i += 1) {
    if (/^\s*“\s*\d{1,2}\s*[.-]/.test(all[i])) report = true;
    const inReport = report;
    if (report && /”\s*\.?\s*$/.test(all[i])) report = false;
    const m = indexLine.has(i) || indexed.has(key(matchStart(all[i])?.[2] ?? "")) || (inReport && !/^\s*(?:\d{1,2}\s*[.-]+\s*)?(?:expediente|expte)\b/i.test(all[i])) ? null : matchStart(all[i]);
    let accept = false;
    // "C.1.- Expediente 7245/2023. …" (13-01-2024): the urgent matters numbered by their section's
    // letter; and "D) DAR CONOCIMIENTO ASUNTOS SECRETARIA" then "1.- Instrucción de Secretaria…": a
    // section that starts its numbers again. Both are the session's next items.
    const lettered = all[i].match(/^\s*[A-H]\s*\.\s*\d{1,2}\s*\.?\s*[-–]+\s*((?:expediente|expte)\b.*)$/i);
    const restart = !lettered && m && !m[1] && m[0] === "1" && top >= 1 && i > 0 && /^\s*[A-H]\)\s/.test(all[i - 1]) && m[2].trim().split(/\s+/).length >= 2 && !TITLE_STOP.test(m[2]) && !items.some((x) => fold(x.titulo).slice(0, 30) === fold(clean(m[2])).slice(0, 30)) ? m : null;
    if (lettered || restart) {
      accept = true;
      top += 1;
      sub = 0;
      urgencies = false;
      seen.push({ style: "dash", head: true });
    }
    const mm: ReturnType<typeof matchStart> = lettered ? [String(top), undefined, lettered[1], "dash"] : restart ? [String(top), undefined, restart[2], restart[3]] : m;
    if (!accept && m) {
      let a = Number(m[0]);
      const b = m[1] ? Number(m[1]) : null;
      if (b === null && a === top + 1 && headingLike(m[2]) && fitsSession(m[2], m[3], seen) && !stillOpen(i)) accept = true;
      // Sub-items: the next one, or the first of a later item (whose own heading has no number).
      // "5.1. AYUDAS…" (dot, no dash) only under an item that was opened and is a heading of its
      // own, not "Expediente …": a document quoted in one has "1.1 LÍNEA GENERAL…" sections.
      else if (b !== null && m[3] === "dot") accept = a === top && b === sub + 1 && !!current && !/^(?:expediente|expte)\b/i.test(current.titulo);
      else if (b !== null && ((a === top && b === sub + 1) || (a > top && a <= top + 6 && b === 1))) accept = true;
      // A heading that skips numbers is still an item when it reads like one.
      // So is the heading that brings in urgent matters ("5.- ASUNTOS VARIOS" then "7.- INCLUSIÓN POR
      // ORDEN DE URGENCIA…": 30-12-2020), and a standing heading in capitals ("3º.- DECLARACIÓN DE
      // EFICACIA…" then "5º.-AUTORIZACIÓN DE GASTOS…": 14-02-2019).
      else if (b === null && a > top + 1 && a <= top + 3 && (/^(?:expediente|expte)\b/i.test(m[2]) || /^inclusi[oó]n\b.*urgencia/i.test(m[2]) || (HEAD_WORDS.test(m[2]) && upperShare(m[2]) >= 0.8)) && fitsSession(m[2], m[3], seen)) accept = true;
      // A number missing its first digit ("6.- Expediente 7944/2026" between 15 and 17): the next item.
      // Only "N.-": a summary at the end of some minutes lists the agreements again as "1. Expediente …".
      else if (b === null && m[3] === "dash" && a >= 2 && a < top && String(top + 1).length > m[0].length && String(top + 1).endsWith(m[0]) && /^(?:expediente|expte)\b/i.test(m[2]) && fitsSession(m[2], m[3], seen)) {
        accept = true;
        a = top + 1;
        m[0] = String(a);
      }
      if (accept && b === null) urgencies = /inclusi[oó]n .*urgencia|asuntos (?:de )?urgen|fuera del orden del d[ií]a/i.test(m[2]);
      if (accept && b === null) seen.push({ style: m[3], head: /^(?:expediente|expte)\b/i.test(m[2].trim()) || HEAD_WORDS.test(m[2].trim()) });
      if (accept) {
        if (b === null) { top = a; sub = 0; } else { top = a; sub = b; }
      }
    }
    if (accept && mm) {
      const m = mm;
      // The title ends at a closing bold mark ("… Halloween / Solidario 2025.**Por el Sr. Alcalde…"):
      // what follows it on that line is the item's text.
      let after = "";
      const cut = (line: string) => {
        const k = line.indexOf("**");
        if (k < 0) return line;
        after = line.slice(k).replace(/^\*+/, "").trim();
        return line.slice(0, k);
      };
      const titleLines = [cut(m[2])];
      let j = i + 1;
      const upper = upperShare(m[2]) >= 0.7;
      while (!after && j < end && titleLines.length < 4 && all[j].trim() && !TITLE_STOP.test(all[j]) && !matchStart(all[j]) && !/[.:]$/.test(titleLines[titleLines.length - 1].trim()) && !(upper && upperShare(all[j]) < 0.5)) {
        titleLines.push(cut(all[j].trim()));
        j += 1;
      }
      const announced: string[] = current ? urgencyPreamble(current.body) : [];
      current = { numero: m[1] ? `${m[0]}.${m[1]}` : m[0], titulo: clean(titleLines.join(" ")), body: [...announced, ...(after ? [after] : [])] };
      items.push(current);
      bodyFrom = j;
      voted = false;
      i = j - 1;
      continue;
    }
    // A motion the Mayor brings in on paper, with no number or vote block, right after the open
    // item was voted: "Toma la palabra el Sr. Alcalde presidente que presenta a la secretaria una
    // propuesta en soporte papel …, referida a la asignación de nombres a las calles en el sitio
    // “El Cortijuelo” manifestando la urgencia…" (13-10-2023). Its title is what it concerns.
    if (current && /^\s*Toma la palabra el Sr\.? Alcalde\b/i.test(all[i]) && /siendo\s+aprobad[oa]\b[^]*\.\s*$/i.test(clean(all.slice(Math.max(bodyFrom, i - 2), i).join(" ")))) {
      const about = clean(all.slice(i, i + 4).join(" ")).match(/^Toma la palabra el Sr\.? Alcalde\b.{0,120}?\bpropuesta\b.{0,120}?\breferida a (?:la |el |los |las )?(.{10,160}?)(?:,?\s+manifestando\b|\.\s|$)/i);
      if (about) {
        const titulo = about[1].replace(/^\p{L}/u, (c) => c.toUpperCase());
        let numero: string;
        if (urgencies) {
          sub += 1;
          numero = `${top}.${sub}`;
        } else {
          top += 1;
          sub = 0;
          numero = String(top);
        }
        current = { numero, titulo, body: [all[i]] };
        items.push(current);
        bodyFrom = i + 1;
        voted = true;
        continue;
      }
    }
    // 2019: some minutes write the standing headings with no number ("LICENCIAS DE OBRAS", then
    // "5.1.-AYUDAS…" under "AUTORIZACIÓN DE GASTOS Y APROBACIÓN DE FACTURAS"). Only until the
    // session numbers an item of its own, so that these words inside an item are not items.
    if (!seen.length && STANDING.test(all[i])) {
      top += 1;
      sub = 0;
      current = { numero: String(top), titulo: clean(all[i]), body: [] };
      items.push(current);
      bodyFrom = i + 1;
      voted = false;
      urgencies = false;
      continue;
    }
    // A second vote block in one item is the vote of an item without a number.
    if (VOTE_LINE.test(all[i])) {
      // The heading that brings in urgent matters may have no vote of its own: its first vote can
      // already be the first matter's.
      const opening: boolean = urgencies && !!current && !current.numero.includes(".");
      // An item without a vote block (the minutes' approval, in 2026) is followed by one that is
      // plainly new: after a section, or "Expediente …".
      const candidate: ReturnType<typeof unnumberedTitle> = unnumberedTitle(all, i, bodyFrom);
      // Not when it repeats the open item's own title above its vote (10-10-2025, item 11).
      const same = (a: string, b: string) => fold(a).replace(/[^a-z0-9]/g, "").slice(0, 40) === fold(b).replace(/[^a-z0-9]/g, "").slice(0, 40);
      const found: ReturnType<typeof unnumberedTitle> = candidate && (!current || voted || opening || (candidate.marked && !same(candidate.title, current.titulo))) ? candidate : null;
      if (found) {
        if (current) current.body.splice(current.body.length - (i - found.at));
        let numero: string;
        if (urgencies && found.numero === null) {
          sub = found.urgente ?? sub + 1;
          numero = `${top}.${sub}`;
        } else {
          // Numbered as the minutes number it, even twice ("2.-", "2.-", "3.-": 0f1495de), so the
          // items after it keep their numbers; with no number, the next one.
          const n: number = found.numero ?? top + 1;
          if (n === top + 1) {
            top = n;
            sub = 0;
            urgencies = /inclusi[oó]n .*urgencia|asuntos (?:de )?urgen|fuera del orden del d[ií]a/i.test(found.title);
          }
          numero = String(n);
        }
        current = { numero, titulo: found.title, body: [] };
        items.push(current);
        bodyFrom = i;
      }
      voted = true;
    }
    if (current) current.body.push(all[i]);
  }
  return items;
}

// Licences listed one by one inside an item (2019–2021): "- Expte. 1.297/2019.- XXXXX, para …,
// … presupuesto de 8.954,82 euros".
function licenceList(body: string, keep: Set<string>, hide: string[]): PuntoJunta["detalles"] {
  const parts = body.split(/\n\s*-\s*(?=Expte?\b)/i).slice(1);
  if (!parts.length) return undefined;
  return parts.slice(0, 40).map((p) => {
    const flat = p.replace(/\s+/g, " ");
    const what = flat.match(/(?:\.-|-)\s*(?:X{3,}|\[[^\]]+\]|[^,]{0,60}),?\s*(?:para\s+)?(.+?)(?:,?\s*seg[uú]n\s|,?\s*debiendo\s|\.\s)/i)?.[1] ?? flat.slice(0, 160);
    const budget = flat.match(/presupuesto (?:de ejecuci[oó]n material )?de\s+([\d.]+(?:,\d{1,2})?)\s*(?:€|euros)/i);
    return {
      expediente: caseFiles(`Expte. ${flat.slice(0, 40)}`)[0] ?? null,
      texto: redact(clean(what), keep, hide).slice(0, 220),
      importe: budget ? amounts(`${budget[1]} €`)[0] ?? null : null
    };
  });
}

function grantStage(title: string, agreed: string | null): PuntoJunta["fase"] {
  const t = fold(`${title} ${(agreed ?? "").slice(0, 120)}`);
  if (/justific/.test(t)) return "justificada";
  if (/acept|aceptacion|resolucion (definitiva )?de concesion|concedida|otorgada/.test(t)) return "aceptada";
  if (/solicit|presentacion|memoria|proyecto .*inclusion|participar|adhesion/.test(t)) return "solicitada";
  return undefined;
}

// A law cited in the text is not the board's decision: "Real Decreto 2568/1986, …, por el que se
// aprueba el Reglamento de Organización…", "…Entidades Locales, aprobado por el Real Decreto…".
const CITED = /\bpor (?:el|la|los|las) que se aprueban?\b|\baprobad[oa]s? (?:por|mediante) (?:el |la )?(?:Real Decreto|Decreto|Ley|Orden)\b/gi;

export function parseJunta(text: string, id: string, title = "", hide: string[] = []): SesionJunta {
  const all = lines(text);
  const legible = readable(text);
  const h = header(text, title);
  const asistentes = attendance(all);
  const keep = new Set([...asistentes.map((a) => fold(a.nombre)), ...(h.presidente ? [fold(h.presidente)] : [])].map((k) => k.replace(/\s+/g, " ").trim()));
  const puntos: PuntoJunta[] = [];
  // A sub-item ("2.1") whose own text says nothing of its kind (often just "EXPTE. 844/2020:
  // [name]") is of the kind of its heading ("2 LICENCIAS DE OBRAS").
  const headings = new Map<string, Categoria>();
  for (const raw of splitItems(all)) {
    // An item with no title of its own, whose first lines are its text: "1.- Sometido el borrador
    // del acta de la sesión celebrada el …, se aprueba por unanimidad…", "2.1.- De conformidad con
    // los informes del Sr. Arquitecto Municipal…, se acuerda aprobar por unanimidad las siguientes
    // licencias de obras:" (2019–2020).
    const body = (/^(?:sometid[oa]s?|de conformidad con)\b/i.test(raw.titulo) ? [raw.titulo, ...raw.body] : raw.body).join("\n");
    const flatBody = body.replace(/\s+/g, " ");
    const own = categoryOf(raw.titulo, body);
    const parent = raw.numero.includes(".") ? headings.get(raw.numero.split(".")[0]) : undefined;
    const categoria = own === "otros" && parent && parent !== "tramite" && parent !== "otros" ? parent : own;
    if (!raw.numero.includes(".")) headings.set(raw.numero, own);
    const agreed = agreement(body) ?? invoices(body);
    const vote = voteOf(flatBody);
    const withdrawn = /\b(?:queda sobre la mesa|se retira (?:del orden del d[ií]a|el punto)|retirad[oa] del orden)/i.test(flatBody);
    // "…sometiéndose a votación y siendo aceptada por unanimidad de los presentes en la sesión[, tras
    // lo cual, aceptada la urgencia, …]" is the vote on the urgency; what may follow it ("…se da
    // cuenta directamente de la propuesta, …, siendo aceptada por unanimidad.") is the matter's.
    const ownText = flatBody.replace(/sometiéndose a votación y siendo aceptad[oa] por (?:la )?unanimidad de los presentes(?: en la sesión)?/gi, "");
    const resultado = vote?.resultado ? vote.resultado : withdrawn ? "retirado" : /\b(?:se aprueb ?a[ns]?|aprobad[oa]s?|por (?:la )?unanimidad,? adopt[oó],? (?:el|los)|adopt[oó],? por (?:la )?unanimidad|aprob[aá]ndose (?:amb[oa]s |tod[oa]s )?por (?:la )?unanimidad|acuerda|adopta(?:n)? (?:por (?:la )?unanimidad(?: de sus miembros)?,? )?(?:el|del|los) siguientes? acuerdos?|es aceptad[oa]|siendo aceptad[oa])\b/i.test(ownText.replace(CITED, " ")) ? "favorable" : null;
    // The first clause's amounts when it names any; otherwise the later clauses' ("TERCERO.- Aprobar
    // el gasto…"). Taking the whole operative part first would let the largest figure win: an
    // insurance's cover ("cobertura … 600.000 €"), or a second agreement read into the same item.
    const scope = operative(body) ?? agreed ?? flatBody;
    const sums = (agreed && amounts(agreed).length ? amounts(agreed) : amounts(scope));
    const detalles = categoria === "licencias" ? licenceList(body, keep, hide) : undefined;
    const sensitive = categoria === "ayudas";
    puntos.push({
      numero: raw.numero,
      titulo: redact(raw.titulo, keep, hide).slice(0, 400),
      expedientes: caseFiles(`${raw.titulo} ${flatBody.slice(0, 4000)}`).slice(0, 6),
      categoria,
      resultado,
      // "por unanimidad", "por la unanimidad de sus miembros", and the typo "por unaminidad".
      votacion: vote?.votacion ?? (/\bpor (?:la )?una(?:nimi|mini)dad\b/i.test(ownText) ? "Unanimidad" : null),
      ...(vote?.votos ? { votos: vote.votos } : {}),
      importe: sensitive ? aidAmount(body, agreed) : detalles?.length ? Math.round(detalles.reduce((s, d) => s + (d.importe ?? 0), 0) * 100) / 100 || null : sums.length ? Math.max(...sums) : null,
      // The companies of the operative part; when it names none, those of the whole text (the
      // framework agreement's suppliers, named only in the background: 31/07/2020, 6.1).
      empresas: sensitive ? [] : (agreed && companies(`${raw.titulo} ${scope}`).length ? companies(`${raw.titulo} ${scope}`) : companies(`${raw.titulo} ${flatBody.slice(0, 6000)}`)),
      senales: categoria === "tramite" ? [] : signals(raw.titulo, agreed ?? ""),
      acuerdo: sensitive || !agreed ? null : redact(clean(agreed), keep, hide).slice(0, 480),
      ...(detalles?.length ? { detalles } : {}),
      ...(categoria === "subvenciones" && grantStage(raw.titulo, agreed) ? { fase: grantStage(raw.titulo, agreed) } : {}),
      // Nothing brought to it: the phrase, and no result, extract or amount of its own.
      ...(categoria !== "tramite" && !resultado && !agreed && !sums.length && !detalles?.length && isEmptyItem(flatBody) ? { vacio: true as const } : {})
    });
  }
  // A file number named in another item's title belongs to that item: an urgent matter is often
  // announced at the end of the item before it ("… APROBACIÓN DEL EXPEDIENTE DEL CONTRATO DE
  // ARRENDAMIENTO DE NAVE … EXPTE. 3978/2021." closing 6.1, which then got 3978/2021: JGL/2021/29).
  const titled = new Map<string, string[]>();
  for (const p of puntos) for (const e of caseFiles(p.titulo)) titled.set(e, [...(titled.get(e) ?? []), p.numero]);
  for (const p of puntos) {
    const own = new Set(caseFiles(p.titulo));
    p.expedientes = p.expedientes.filter((e) => own.has(e) || !(titled.get(e) ?? []).some((n) => n !== p.numero));
  }
  for (const p of puntos) {
    // A heading's own text is often empty before its first sub-item: it is a heading, not empty.
    if (puntos.some((q) => q.numero.startsWith(`${p.numero}.`))) {
      p.encabezado = true;
      delete p.vacio;
    }
  }
  return {
    id,
    version: JUNTA_PARSER_VERSION,
    ...h,
    asistentes,
    puntos,
    escaneada: !legible,
    dniVisibles: /\b\d{8}[A-HJ-NP-TV-Z]\b/.test(text)
  };
}

// Real text, or a scan: no text layer, only the signature stamp of each page ("Código Seguro De
// Verificación … Firmado Por …"), or a font without a character map (symbols instead of words).
export function readable(text: string): boolean {
  const body = text
    .split("\n")
    .filter((l) => !/Excmo\. Ayto\. de Gines|C[óo]digo Seguro De Verificaci|^Firmado Por|^Observaciones|^Url De Verificaci|vfirma|^Estado Fecha/i.test(l))
    .join(" ");
  const words = body.match(/\b(?:de|la|que|el|en|los|del|las|por|con)\b/gi)?.length ?? 0;
  return body.replace(/\s+/g, "").length >= 400 && words / Math.max(1, body.length / 1000) >= 8;
}

export function isJuntaMinutes(text: string): boolean {
  return /JUNTA DE GOBIERNO/i.test(text.slice(0, 5000)) || !readable(text);
}

// Checks on a session's date, shown in /api/junta ("avisos"): the e-office title gives another
// date; the year of its number (JGL/2021/29) differs from the year of its date; or an agreement
// cites as past ("de
// fecha …", "con fecha …", "celebrada el …") a date later than the session.
export function sessionDateIssues(s: Pick<SesionJunta, "fecha" | "numero" | "puntos"> & { titulo?: string }): string[] {
  const issues: string[] = [];
  if (!s.fecha) return ["sin fecha"];
  const titled = s.titulo ? dateFromTitle(s.titulo) : null;
  if (titled && titled.slice(0, 4) >= "2015" && titled.slice(0, 4) <= "2035" && titled !== s.fecha) issues.push(`el título de la sede dice ${titled} y la fecha leída es ${s.fecha}`);
  const year = s.numero?.match(/JGL\/(\d{4})\//)?.[1];
  // A session in the first days of January can still carry the old year's series (JGL/2025/58
  // on 2 January 2026), as the minutes print it.
  const carried = year && Number(year) === Number(s.fecha.slice(0, 4)) - 1 && s.fecha.slice(5) <= "01-15";
  if (year && year !== s.fecha.slice(0, 4) && !carried) issues.push(`el número ${s.numero} es de ${year} y la fecha es ${s.fecha}`);
  const cited = new RegExp(`(?:de fecha|con fecha|celebrada el(?: d[ií]a)?)\\s+(\\d{1,2})\\s+de\\s+(${MONTH})\\s+de\\s+(\\d{4})`, "gi");
  for (const p of s.puntos) {
    for (const m of `${p.titulo} ${p.acuerdo ?? ""}`.matchAll(cited)) {
      const d = iso(Number(m[1]), MONTHS[m[2].toLowerCase()], Number(m[3]));
      if (d && d > s.fecha) {
        issues.push(`el punto ${p.numero} cita como pasada una fecha posterior (${d})`);
        break;
      }
    }
  }
  return issues;
}
