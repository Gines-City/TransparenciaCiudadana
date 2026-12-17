// "Lo que dijeron y lo que hicieron": what the council says in its own newspaper and magazines
// (src/prensa.ts) set against the record of what it did (contracts, tenders, Junta and Pleno
// agreements, board and BOP notices).
//
// 1. Extraction (Workers AI): the text of each issue (src/prensaTexto.ts), newest first, in blocks
//    of pages, gives the council's verifiable claims: works, purchases, services, investments,
//    grants, plans with a deadline. Each claim keeps the passage that says it, which must be found
//    on its page (a claim the model made up has no passage to show). Nothing about private people.
// 2. Matching (src/afirmacionesCruce.ts): candidates by words, place, date and amount, without AI;
//    then the model says which of them are the claim's own record.
// 3. Review: nothing is public until the operator has looked at it (/admin/dijeron).

import { limpiar, plano } from "./prensaTexto";
import type { Publicacion } from "./prensa";
import { TEMA_KEYS, TEMAS, type Tema } from "./plenoTemas";

export const AFIRMACIONES_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
// Bump when the prompt or the blocks change: every issue is read again.
export const AFIRMACIONES_VERSION = 1;

export type TipoAfirmacion = "hecho" | "en_curso" | "anuncio";

export type Afirmacion = {
  id: string; // <issue>#<hash of the passage>
  pub: string;
  pagina: number; // 1-based, as in the PDF
  tipo: TipoAfirmacion;
  que: string; // what is claimed, in one plain sentence
  cita: string; // the passage, as printed
  tema: Tema;
  importe: number | null;
  iva: "sin" | "con" | null; // "+ IVA" (sin) or "IVA incluido" (con), as the text says
  financiacion: string | null;
  plazo: string | null;
  lugar: string | null;
};

export type LecturaPublicacion = { version: number; bloques: number; hechos: number; leidoEn: string; afirmaciones: Afirmacion[] };
export type EstadoAfirmaciones = { modelo: string; publicaciones: Record<string, LecturaPublicacion>; actualizado?: string };

export type Bloque = { paginas: number[]; texto: string };

const TEMAS_AFIRMACION = TEMA_KEYS.filter((k) => k !== "tramite" && k !== "politica");

const PROMPT = `Lees páginas del periódico o de la revista que edita el propio Ayuntamiento de Gines (Sevilla). Extrae lo que el Ayuntamiento dice que ha hecho, está haciendo o va a hacer y que deja rastro en documentos oficiales (contratos, licitaciones, acuerdos, presupuestos):
- obras, reformas, construcciones y mejoras de calles, edificios, parques o instalaciones;
- compras y suministros (vehículos, equipos, mobiliario);
- servicios contratados o nuevos servicios municipales;
- inversiones o gastos con importe;
- subvenciones que el Ayuntamiento ha conseguido o que reparte;
- planes y proyectos con plazo (urbanismo, vivienda, ampliaciones);
- impuestos, tasas, ordenanzas y plazas de empleo municipal.
No incluyas: opiniones y artículos firmados, historia, saludos, felicitaciones, necrológicas, horarios, ni lo que hacen otras administraciones si el Ayuntamiento no lo paga, contrata ni ejecuta. Una jornada, un curso, un acto, una fiesta o una campaña de concienciación no son afirmaciones, salvo que el texto diga lo que costó o lo que se compró o construyó para ellos. Nada sobre personas particulares (vecinos, premiados, alumnos, trabajadores).
Una afirmación por obra o proyecto, no por cada una de sus partes: las mejoras de un mismo edificio van juntas en una sola. Si la misma obra sale varias veces, solo una, la más concreta. Como máximo 12.
Para cada una:
- pagina: el número de la marca "=== Página N ===" donde está.
- tipo: "hecho" (terminado o ya hecho), "en_curso" (empezado, en obras, en tramitación) o "anuncio" (previsto, proyectado, se hará).
- que: una frase corta y clara, para cualquier vecino, con el lugar y lo que se hace ("Nuevo comedor del CEIP Nuestra Señora de Belén, terminado").
- cita: el fragmento del texto que lo dice, copiado literalmente, de 80 a 300 caracteres.
- importe: los euros, como número, si el texto da una cifra para esta actuación; si no, 0.
- financiacion: quién lo paga, si lo dice ("fondos propios", "Remanente de Tesorería", "Plan de Cooperación de la Diputación"); si no, "".
- plazo: cuándo se terminará, adjudicará o empezará, si lo dice, con el año si se sabe por la fecha del número ("antes de finales de 2026"); si no, "".
- lugar: el edificio, calle, barrio o instalación; si no, "".
- tema: una clave de esta lista: ${TEMAS_AFIRMACION.map((k) => `${k} (${TEMAS[k]})`).join(", ")}.
Responde solo con JSON, así: {"afirmaciones":[{"pagina":1,"tipo":"","que":"","cita":"","importe":0,"financiacion":"","plazo":"","lugar":"","tema":""}]}`;

// A page worth reading: it speaks of the council and of something it does that costs or builds.
const COUNCIL = /ayuntamiento|consistorio|municipal|alcald|delegaci[oó]n|concejal/i;
const ACTION = /obras?\b|reforma|mejora|construc|instala|inversi[oó]n|€|euros|proyecto|licitaci|adjudica|contrat|suministro|subvenci|ampliaci|renova|remodela|urbaniza|asfalt|pavimenta|plan\b|programa|presupuesto|ordenanza|plazas?\b/i;
const BLOCK_CHARS = 14_000;
const PAGE_CHARS = 9_000;

/** The pages to read, in blocks of at most BLOCK_CHARS, each page marked with its number. */
export function bloquesDe(paginas: string[]): Bloque[] {
  const blocks: Bloque[] = [];
  let current: Bloque = { paginas: [], texto: "" };
  paginas.forEach((raw, i) => {
    const text = limpiar(raw).slice(0, PAGE_CHARS);
    if (!COUNCIL.test(text) || !ACTION.test(text)) return;
    const part = `=== Página ${i + 1} ===\n${text}\n`;
    if (current.texto && current.texto.length + part.length > BLOCK_CHARS) {
      blocks.push(current);
      current = { paginas: [], texto: "" };
    }
    current.paginas.push(i + 1);
    current.texto += part;
  });
  if (current.texto) blocks.push(current);
  return blocks;
}

/** The model's answer as an object: already parsed, or the first {...} in its text. */
export function jsonDe(answer: unknown): unknown {
  if (answer && typeof answer === "object") return answer;
  const text = String(answer ?? "");
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

/**
 * Whether the amount as printed includes VAT: "40.000€ + IVA" is without, "IVA incluido" with.
 * Read from the page, not asked of the model, which took "+ IVA" for "con IVA".
 */
export function ivaDe(texto: string, importe: number): "sin" | "con" | null {
  const whole = Math.floor(importe);
  const forms = [whole.toLocaleString("es-ES"), String(whole), whole.toLocaleString("es-ES").replace(/\./g, " ")];
  if (whole >= 1000 && whole % 1000 === 0) forms.push(`${whole / 1000}.000`);
  if (whole >= 1_000_000 && whole % 1_000_000 === 0) forms.push(`${whole / 1_000_000} millones`, `${(whole / 1_000_000).toLocaleString("es-ES")} millones`);
  for (const f of forms) {
    let at = texto.indexOf(f);
    while (at >= 0) {
      const after = texto.slice(at + f.length, at + f.length + 40).toLowerCase();
      const lead = /^\s*(?:,\d+)?\s*(?:€|euros)?\s*[,(]?\s*/.exec(after)?.[0].length ?? 0;
      const rest = after.slice(lead);
      if (/^(?:\+|más)\s*iva|^(?:iva no incluido|sin iva)/.test(rest) || /^\s*(?:,\d+)?\s*(?:€|euros)?\s*(?:\+|más)\s*iva/.test(after)) return "sin";
      if (/^(?:iva incluido|con iva)/.test(rest)) return "con";
      at = texto.indexOf(f, at + 1);
    }
  }
  return null;
}

const words = (s: string) => plano(s).split(/\s+/).filter((w) => w.length > 2);

/**
 * How much of a quoted passage is on the page: the share of its pairs of consecutive words found
 * there. OCR of columns interleaves lines, so the model may join a sentence the page splits.
 */
export function enPagina(cita: string, pagina: string): number {
  const w = words(cita);
  if (w.length < 4) return 0;
  const page = ` ${words(pagina).join(" ")} `;
  let found = 0;
  for (let i = 0; i < w.length - 1; i++) if (page.includes(` ${w[i]} ${w[i + 1]} `)) found++;
  return found / (w.length - 1);
}
const MIN_EN_PAGINA = 0.6;

async function shortHash(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(plano(text).replace(/\s+/g, " ").trim()));
  return [...new Uint8Array(digest)].slice(0, 5).map((b) => b.toString(16).padStart(2, "0")).join("");
}

const str = (v: unknown, max: number) => {
  const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  return s && !/^(null|ninguno|no consta|n\/a)$/i.test(s) ? s.slice(0, max) : null;
};

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
/** The issue's date as an ISO day: mid-month, or for a yearly magazine its upload or mid-year. */
export const fechaIso = (pub: Publicacion) =>
  pub.año && pub.mes ? `${pub.año}-${String(pub.mes).padStart(2, "0")}-15` : pub.año ? (pub.subidaEn?.startsWith(String(pub.año)) ? pub.subidaEn.slice(0, 10) : `${pub.año}-07-01`) : (pub.subidaEn ?? pub.encontradaEn).slice(0, 10);

export const fechaNumero = (pub: Publicacion) => (pub.mes ? `${MESES[pub.mes - 1]} de ${pub.año}` : pub.año ? `${pub.año}` : "fecha desconocida");

type Usage = { prompt_tokens?: number; completion_tokens?: number };

/** One block: the model's claims, kept only if their passage is on the page they name. */
export async function extraer(ai: Ai, pub: Publicacion, bloque: Bloque, paginas: string[]): Promise<{ afirmaciones: Afirmacion[]; descartadas: number; usage?: Usage }> {
  const response = (await ai.run(AFIRMACIONES_MODEL, {
    messages: [
      { role: "system", content: PROMPT },
      { role: "user", content: `${pub.tipo}, número de ${fechaNumero(pub)}.\n\n${bloque.texto}` }
    ],
    // No json_schema: with it, this model answered every block of the prompt with an empty list
    // (tried on the October 2026 issue); asked in the prompt, it answers as asked.
    max_tokens: 2200,
    temperature: 0
  } as Parameters<Ai["run"]>[1])) as { response?: unknown; usage?: Usage };
  const raw = jsonDe(response.response);
  const list = ((raw as { afirmaciones?: Record<string, unknown>[] })?.afirmaciones ?? []).slice(0, 12);
  const out: Afirmacion[] = [];
  let descartadas = 0;
  for (const a of list) {
    const que = str(a.que, 220);
    const cita = str(a.cita, 400);
    const tema = (TEMAS_AFIRMACION as string[]).includes(String(a.tema)) ? (String(a.tema) as Tema) : "funcionamiento";
    const tipo = String(a.tipo) as TipoAfirmacion;
    // The page the model names, or else the page of the block where the passage is.
    const named = Number(a.pagina);
    const pages = bloque.paginas.includes(named) ? [named, ...bloque.paginas.filter((p) => p !== named)] : bloque.paginas;
    const pagina = cita ? pages.find((p) => enPagina(cita, paginas[p - 1] ?? "") >= MIN_EN_PAGINA) : undefined;
    if (!que || !cita || !pagina || !["hecho", "en_curso", "anuncio"].includes(tipo)) {
      descartadas++;
      continue;
    }
    const importe = typeof a.importe === "number" && Number.isFinite(a.importe) && a.importe >= 100 ? Math.round(a.importe * 100) / 100 : null;
    const texto = paginas[pagina - 1] ?? "";
    const id = `${pub.id}#${await shortHash(cita)}`;
    if (out.some((x) => x.id === id)) continue;
    out.push({
      id, pub: pub.id, pagina, tipo, que, cita, tema, importe,
      iva: importe !== null ? ivaDe(`${cita} ${texto}`, importe) : null,
      financiacion: str(a.financiacion, 140),
      plazo: str(a.plazo, 120),
      lugar: str(a.lugar, 120)
    });
  }
  return { afirmaciones: out, descartadas, usage: response.usage };
}

// Worst case for one call: a 14,000-character block (~4,500 tokens) and 2,200 tokens of answer.
export const AFIRMACIONES_MAX_NEURONS = Math.ceil(4500 * (26668 / 1e6) + 2200 * (204805 / 1e6));
const CALLS_PER_RUN = 6; // daily; the AI budget usually stops it first

export async function loadAfirmaciones(kv: KVNamespace): Promise<EstadoAfirmaciones> {
  return (await kv.get<EstadoAfirmaciones>("afirmaciones", "json")) ?? { modelo: AFIRMACIONES_MODEL, publicaciones: {} };
}

/**
 * Hourly: the next blocks of the newest issue not fully read with this version, a few calls per
 * run and within the AI budget. An issue read with an older version is read again from the start.
 */
export async function runAfirmaciones(
  kv: KVNamespace,
  pubs: Publicacion[],
  deps: {
    ai: Ai;
    texto: (id: string) => Promise<string[] | null>;
    budgetAllows: (need: number) => Promise<boolean>;
    record: (usage: Usage | undefined) => Promise<void>;
    calls?: number;
  }
) {
  const state = await loadAfirmaciones(kv);
  const order = [...pubs].filter((p) => p.copia).sort((a, b) => (b.año ?? 0) - (a.año ?? 0) || (b.mes ?? 0) - (a.mes ?? 0) || a.tipo.localeCompare(b.tipo));
  const result = { calls: 0, claims: 0, dropped: 0, issues: [] as string[], pending: 0, lastError: null as string | null };
  let calls = deps.calls ?? CALLS_PER_RUN;
  let changed = false;
  for (const pub of order) {
    const done = state.publicaciones[pub.id];
    if (done?.version === AFIRMACIONES_VERSION && done.bloques === done.hechos) continue;
    if (calls <= 0) {
      result.pending++;
      continue;
    }
    const paginas = await deps.texto(pub.id);
    if (!paginas) continue; // no text yet: the OCR workflow reads it first
    const blocks = bloquesDe(paginas);
    const lectura: LecturaPublicacion =
      done?.version === AFIRMACIONES_VERSION && done.bloques === blocks.length ? done : { version: AFIRMACIONES_VERSION, bloques: blocks.length, hechos: 0, leidoEn: "", afirmaciones: [] };
    while (lectura.hechos < blocks.length && calls > 0) {
      if (!(await deps.budgetAllows(AFIRMACIONES_MAX_NEURONS))) {
        calls = 0;
        break;
      }
      calls--;
      try {
        const r = await extraer(deps.ai, pub, blocks[lectura.hechos], paginas);
        await deps.record(r.usage);
        result.calls++;
        result.claims += r.afirmaciones.length;
        result.dropped += r.descartadas;
        const known = new Set(lectura.afirmaciones.map((a) => a.id));
        lectura.afirmaciones.push(...r.afirmaciones.filter((a) => !known.has(a.id)));
        lectura.hechos++;
        lectura.leidoEn = new Date().toISOString();
        changed = true;
      } catch (error) {
        await deps.record(undefined); // a failed call may still have been billed
        result.lastError = `${pub.id}: ${error instanceof Error ? error.message : String(error)}`.slice(0, 200);
        calls = 0;
      }
    }
    state.publicaciones[pub.id] = lectura;
    if (!result.issues.includes(pub.id)) result.issues.push(pub.id);
    if (lectura.hechos < blocks.length) result.pending++;
  }
  if (changed) await kv.put("afirmaciones", JSON.stringify({ ...state, modelo: AFIRMACIONES_MODEL, actualizado: new Date().toISOString() }));
  return result;
}
