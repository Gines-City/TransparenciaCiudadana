// Matching what the newspaper says (src/afirmaciones.ts) with what the council did: contracts,
// tenders, Junta and Pleno agreements, board and BOP notices ("hechos").
//
// Candidates are found without AI: the claim's distinctive words (weighted by how rare they are
// among all the records), in a window of dates that depends on whether the claim is something
// done, under way or announced, with a bonus when the amounts agree. The model then says which
// candidates are the record of that same work (verificar), and the verdict follows from that.

import type { Afirmacion, TipoAfirmacion } from "./afirmaciones";
import { jsonDe } from "./afirmaciones";
import { tokens } from "./search";

export type FuenteHecho = "contrato menor" | "contrato" | "licitación" | "Junta de Gobierno" | "Pleno" | "tablón" | "BOP";

export type Hecho = {
  id: string; // unique across sources: "<fuente>:<id>"
  fuente: FuenteHecho;
  titulo: string;
  texto: string; // what else is known: agreement, summary, company
  fecha: string | null; // ISO date
  importe: number | null;
  url: string;
};

export type Candidato = { id: string; puntos: number; importe: "igual" | "distinto" | null };

export type Veredicto =
  | "con_rastro" // a record of this work was found
  | "cifra_distinta" // found, but the amount is not the one the newspaper gave
  | "en_plazo" // announced recently: too early to look for its record
  | "sin_rastro" // nothing found in the records we have
  | "sin_datos"; // the records we have don't reach those years

export const VEREDICTOS: Record<Veredicto, { nombre: string; info: string }> = {
  con_rastro: { nombre: "Hay rastro", info: "Hay contratos, acuerdos o anuncios oficiales de esta misma actuación." },
  cifra_distinta: { nombre: "Cifra distinta", info: "Hay documentos oficiales de esta actuación, pero su importe no es el que dio el periódico." },
  en_plazo: { nombre: "Todavía en plazo", info: "Se anunció hace poco: aún es pronto para buscar su rastro." },
  sin_rastro: { nombre: "Sin rastro todavía", info: "No hemos encontrado documentos oficiales de esta actuación. No quiere decir que no se hiciera: puede estar en documentos que esta web no lee." },
  sin_datos: { nombre: "Sin datos de esos años", info: "Los documentos que lee esta web no llegan a esa fecha, así que no se puede comprobar." }
};

// Words that appear in almost every claim and record, and say nothing about which work it is.
const GENERIC = new Set(
  tokens(
    "ayuntamiento gines municipal municipio localidad pueblo vecino vecina obra obras mejora mejoras nuevo nueva nuevos nuevas proyecto trabajo trabajos actuacion actuaciones servicio servicios delegacion concejalia realizacion ejecucion contrato contratacion suministro adjudicacion aprobacion expediente terminado terminada finalizado finalizada importante importantes completa total general diversos varios distintos zona espacio instalacion instalaciones reforma reformas calle calles año"
  )
);

const DAY = 86400_000;
const at = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);

/** Days before and after the issue in which a record of each kind of claim is looked for. */
export const VENTANA: Record<TipoAfirmacion, [number, number]> = {
  hecho: [-3 * 365, 120],
  en_curso: [-2 * 365, 365],
  anuncio: [-365, 3 * 365]
};

/** Whether two amounts are the same, allowing for one of them including VAT and rounding. */
export function mismoImporte(a: number, b: number): boolean {
  const near = (x: number, y: number) => Math.abs(x - y) <= Math.max(0.12 * Math.max(x, y), 50);
  return near(a, b) || near(a * 1.21, b) || near(a, b * 1.21);
}

export type Indice = { hechos: Hecho[]; tokens: Set<string>[]; idf: Map<string, number>; porToken: Map<string, number[]> };

export function indexar(hechos: Hecho[]): Indice {
  const toks = hechos.map((h) => new Set(tokens(`${h.titulo} ${h.texto}`).filter((t) => !GENERIC.has(t) && !/^\d+$/.test(t))));
  const df = new Map<string, number>();
  const porToken = new Map<string, number[]>();
  toks.forEach((set, i) => {
    for (const t of set) {
      df.set(t, (df.get(t) ?? 0) + 1);
      const list = porToken.get(t);
      if (list) list.push(i);
      else porToken.set(t, [i]);
    }
  });
  const n = Math.max(1, hechos.length);
  const idf = new Map([...df].map(([t, d]) => [t, Math.log(1 + n / d)]));
  return { hechos, tokens: toks, idf, porToken };
}

const MIN_PUNTOS = 6;
const MAX_CANDIDATOS = 6;

/** The claim's distinctive words: what is done and where count twice. */
function palabras(a: Afirmacion): Map<string, number> {
  const out = new Map<string, number>();
  const add = (text: string | null, weight: number) => {
    for (const t of tokens(text ?? "")) if (!GENERIC.has(t) && !/^\d+$/.test(t) && t.length > 2) out.set(t, Math.max(out.get(t) ?? 0, weight));
  };
  add(a.cita, 1);
  add(a.que, 2);
  add(a.lugar, 2);
  return out;
}

/**
 * The records most like the claim, in its window of dates. The score is the sum of the rarity of
 * the words they share (twice for what and where), plus a bonus when the amounts agree.
 */
export function candidatos(a: Afirmacion, fechaNumero: string, indice: Indice): Candidato[] {
  const [before, after] = VENTANA[a.tipo];
  const t0 = at(fechaNumero);
  const from = t0 + before * DAY;
  const to = t0 + after * DAY;
  const words = palabras(a);
  const scores = new Map<number, number>();
  for (const [w, weight] of words) {
    const idf = indice.idf.get(w);
    if (!idf) continue;
    for (const i of indice.porToken.get(w) ?? []) scores.set(i, (scores.get(i) ?? 0) + idf * weight);
  }
  const out: Candidato[] = [];
  for (const [i, base] of scores) {
    const h = indice.hechos[i];
    if (h.fecha) {
      const t = at(h.fecha);
      if (t < from || t > to) continue;
    }
    // At least two distinctive words in common: one shared word ("comedor") is not a match.
    let shared = 0;
    for (const w of words.keys()) if (indice.tokens[i].has(w)) shared++;
    if (shared < 2) continue;
    const importe = a.importe !== null && h.importe !== null ? (mismoImporte(a.importe, h.importe) ? "igual" : "distinto") : null;
    const puntos = base + (importe === "igual" ? 4 : 0);
    if (puntos >= MIN_PUNTOS) out.push({ id: h.id, puntos: Math.round(puntos * 10) / 10, importe });
  }
  return out.sort((x, y) => y.puntos - x.puntos).slice(0, MAX_CANDIDATOS);
}

/** First day the records cover: the first year with Junta de Gobierno minutes all year round. */
export function coberturaDesde(hechos: Hecho[]): string | null {
  const perYear = new Map<string, number>();
  for (const h of hechos) if (h.fuente === "Junta de Gobierno" && h.fecha) perYear.set(h.fecha.slice(0, 4), (perYear.get(h.fecha.slice(0, 4)) ?? 0) + 1);
  const years = [...perYear].filter(([, n]) => n >= 50).map(([y]) => y).sort();
  return years.length ? `${years[0]}-01-01` : null;
}

/**
 * The verdict from the records the model (or the operator) confirmed as this work's own.
 * `hoy` and `cobertura` are ISO dates.
 */
export function veredicto(a: Afirmacion, fechaNumero: string, confirmados: Hecho[], cobertura: string | null, hoy: string): Veredicto {
  if (confirmados.length) {
    if (a.importe === null) return "con_rastro";
    const amounts = confirmados.map((h) => h.importe).filter((x): x is number => x !== null);
    if (!amounts.length || amounts.some((x) => mismoImporte(a.importe!, x))) return "con_rastro";
    // Several contracts may add up to the work's total.
    const sum = amounts.reduce((s, x) => s + x, 0);
    return mismoImporte(a.importe, sum) ? "con_rastro" : "cifra_distinta";
  }
  const [before, after] = VENTANA[a.tipo];
  const t0 = at(fechaNumero);
  if (!cobertura || t0 + after * DAY < at(cobertura) || t0 + before * DAY < at(cobertura) - 365 * DAY) return "sin_datos";
  if (a.tipo === "anuncio" && at(hoy) - t0 < 365 * DAY) return "en_plazo";
  if (a.tipo === "en_curso" && at(hoy) - t0 < 180 * DAY) return "en_plazo";
  return "sin_rastro";
}

// ---------------------------------------------------------------------------------------------
// Verification: which candidates are the record of the same work.

export const CRUCE_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
export const CRUCE_VERSION = 1;
const PROMPT = `Comparas lo que dice el periódico del Ayuntamiento de Gines (Sevilla) con documentos oficiales del propio Ayuntamiento. Para cada afirmación del periódico tienes varios documentos candidatos, numerados. Di cuáles son de esa misma actuación: la misma obra, compra, servicio o proyecto, en el mismo lugar. Un documento que solo trata del mismo tema, del mismo edificio por otro motivo o de otra obra parecida no vale. Un contrato, una licitación, un proyecto, una subvención o un pago de esa misma actuación sí valen, aunque sean solo una parte.
Responde solo con JSON, así: {"r":[{"n":1,"docs":[2]},{"n":2,"docs":[]}]}`;

type Usage = { prompt_tokens?: number; completion_tokens?: number };
const eur = (n: number) => `${n.toLocaleString("es-ES", { maximumFractionDigits: 2 })} €`;

export type Pregunta = { afirmacion: Afirmacion; fechaNumero: string; candidatos: Hecho[] };

export async function verificar(ai: Ai, preguntas: Pregunta[]): Promise<{ confirmados: Map<string, string[]>; usage?: Usage }> {
  const text = preguntas
    .map((p, i) => {
      const a = p.afirmacion;
      const head = `Afirmación ${i + 1} (periódico de ${p.fechaNumero.slice(0, 7)}): ${a.que}.${a.importe !== null ? ` Importe: ${eur(a.importe)}.` : ""}${a.lugar ? ` Lugar: ${a.lugar}.` : ""} Texto: «${a.cita}»`;
      const docs = p.candidatos.map((h, j) => `  ${j + 1}. [${h.fuente}${h.fecha ? `, ${h.fecha}` : ""}${h.importe !== null ? `, ${eur(h.importe)}` : ""}] ${h.titulo}${h.texto ? `. ${h.texto.slice(0, 280)}` : ""}`);
      return `${head}\n${docs.join("\n")}`;
    })
    .join("\n\n");
  const response = (await ai.run(CRUCE_MODEL, {
    messages: [
      { role: "system", content: PROMPT },
      { role: "user", content: text }
    ],
    max_tokens: 40 * preguntas.length + 60,
    temperature: 0
  } as Parameters<Ai["run"]>[1])) as { response?: unknown; usage?: Usage };
  const raw = jsonDe(response.response) as { r?: { n?: number; docs?: number[] }[] } | null;
  const confirmados = new Map<string, string[]>();
  for (const r of raw?.r ?? []) {
    const p = preguntas[(r.n ?? 0) - 1];
    if (!p) continue;
    const ids = (Array.isArray(r.docs) ? r.docs : []).map((d) => p.candidatos[Number(d) - 1]?.id).filter((x): x is string => Boolean(x));
    confirmados.set(p.afirmacion.id, [...new Set(ids)]);
  }
  return { confirmados, usage: response.usage };
}

// Worst case for one call: 5 claims with 6 candidates of ~350 characters (~3,500 tokens) and a short answer.
export const CRUCE_POR_LLAMADA = 5;
export const CRUCE_MAX_NEURONS = Math.ceil(3500 * (26668 / 1e6) + 260 * (204805 / 1e6));

// ---------------------------------------------------------------------------------------------
// The job: candidates for every claim on each run (cheap), the model only for claims whose
// candidates changed since it was last asked.

export type CruceAfirmacion = {
  candidatos: Candidato[];
  confirmados: string[] | null; // null: the model has not been asked about these candidates yet
  calculado: string;
  verificado?: string;
};
export type CruceGuardado = { version: number; modelo: string; cobertura: string | null; actualizado?: string; afirmaciones: Record<string, CruceAfirmacion> };

export async function loadCruce(kv: KVNamespace): Promise<CruceGuardado> {
  const stored = await kv.get<CruceGuardado>("afirmaciones-cruce", "json");
  return stored?.version === CRUCE_VERSION ? stored : { version: CRUCE_VERSION, modelo: CRUCE_MODEL, cobertura: null, afirmaciones: {} };
}

const sameIds = (a: Candidato[], b: Candidato[]) => a.length === b.length && a.every((c, i) => c.id === b[i].id);
const CALLS_PER_RUN = 9; // daily; the AI budget usually stops it first

export async function runCruce(
  kv: KVNamespace,
  claims: { afirmacion: Afirmacion; fechaNumero: string }[],
  hechos: Hecho[],
  deps: { ai: Ai; budgetAllows: (need: number) => Promise<boolean>; record: (usage: Usage | undefined) => Promise<void>; calls?: number }
) {
  const state = await loadCruce(kv);
  const now = new Date().toISOString();
  const indice = indexar(hechos);
  const byId = new Map(hechos.map((h) => [h.id, h]));
  const result = { claims: claims.length, records: hechos.length, changed: 0, asked: 0, calls: 0, pending: 0, lastError: null as string | null };
  const live = new Set(claims.map((c) => c.afirmacion.id));
  for (const id of Object.keys(state.afirmaciones)) if (!live.has(id)) delete state.afirmaciones[id];
  state.cobertura = coberturaDesde(hechos);

  for (const { afirmacion, fechaNumero } of claims) {
    const found = candidatos(afirmacion, fechaNumero, indice);
    const known = state.afirmaciones[afirmacion.id];
    if (known && sameIds(known.candidatos, found)) {
      known.candidatos = found; // scores may move with new records; the set is the same
      continue;
    }
    result.changed++;
    // No candidates: nothing to ask.
    state.afirmaciones[afirmacion.id] = { candidatos: found, confirmados: found.length ? null : [], calculado: now };
  }

  const toAsk = claims.filter((c) => state.afirmaciones[c.afirmacion.id]?.confirmados === null);
  let calls = deps.calls ?? CALLS_PER_RUN;
  for (let i = 0; i < toAsk.length && calls > 0; i += CRUCE_POR_LLAMADA) {
    if (!(await deps.budgetAllows(CRUCE_MAX_NEURONS))) break;
    calls--;
    const batch = toAsk.slice(i, i + CRUCE_POR_LLAMADA).map((c) => ({
      ...c,
      candidatos: state.afirmaciones[c.afirmacion.id].candidatos.map((x) => byId.get(x.id)).filter((h): h is Hecho => Boolean(h))
    }));
    try {
      const r = await verificar(deps.ai, batch);
      await deps.record(r.usage);
      result.calls++;
      for (const q of batch) {
        const confirmed = r.confirmados.get(q.afirmacion.id);
        if (!confirmed) continue; // skipped by the model: asked again next time
        state.afirmaciones[q.afirmacion.id].confirmados = confirmed;
        state.afirmaciones[q.afirmacion.id].verificado = now;
        result.asked++;
      }
    } catch (error) {
      await deps.record(undefined);
      result.lastError = (error instanceof Error ? error.message : String(error)).slice(0, 200);
      break;
    }
  }
  result.pending = claims.filter((c) => state.afirmaciones[c.afirmacion.id]?.confirmados === null).length;
  await kv.put("afirmaciones-cruce", JSON.stringify({ ...state, actualizado: now }));
  return result;
}
