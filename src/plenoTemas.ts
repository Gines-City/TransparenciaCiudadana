// What the Pleno talks about, read by Workers AI:
// - each agenda item gets one or two topics from a fixed list and a short label of the matter
//   ("planta de biometano en Benacazón"), from its title and the start of its debate;
// - each turn of "ruegos y preguntas" is split into the matters it raises (a spokesperson often
//   brings five at once), each with its label and one topic.
// A turn in the debate on an item takes the item's topics. Results are kept in KV by the hash of
// the title or the turn, so each is classified once and a new session only adds what is new.

import { puntoLabel, type Punto } from "./pleno";
import type { Turno } from "./plenoDebate";
import type { SesionPublicada } from "./plenoSync";

export const TEMAS = {
  vivienda: "Vivienda",
  urbanismo: "Urbanismo y obras",
  seguridad: "Seguridad y Policía Local",
  trafico: "Tráfico y aparcamiento",
  limpieza: "Limpieza y basura",
  parques: "Parques, medio ambiente y animales",
  social: "Servicios sociales y mayores",
  salud: "Salud",
  educacion: "Educación, infancia y juventud",
  cultura: "Cultura y fiestas",
  deportes: "Deportes",
  empleo: "Empleo, comercio y empresas",
  hacienda: "Impuestos, presupuesto y gasto",
  personal: "Personal del Ayuntamiento",
  funcionamiento: "Funcionamiento del Ayuntamiento y transparencia",
  igualdad: "Igualdad y diversidad",
  politica: "Política andaluza, española e internacional",
  tramite: "Trámites"
} as const;
export type Tema = keyof typeof TEMAS;
export const TEMA_KEYS = Object.keys(TEMAS) as Tema[];

export const TEMAS_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
// Bump when the list or the prompts change: everything is classified again.
export const TEMAS_VERSION = 2;

const LIST = TEMA_KEYS.map((k) => `- ${k}: ${TEMAS[k]}`).join("\n");
const CRITERIA = `Criterios para el tema:
- "tramite": aprobar actas, sorteos de mesas electorales, tomas de posesión, nombramientos de jueces de paz, dar cuenta de decretos o resoluciones sin más, declaraciones de urgencia, y los comentarios sobre la propia sesión (sonido, turnos de palabra, agradecimientos, cierre).
- "hacienda": presupuestos, modificaciones de crédito, cuenta general, ordenanzas fiscales, tasas e impuestos, facturas, deudas, subvenciones como gasto.
- "funcionamiento": cómo funciona el Pleno, acceso a documentación, respuestas pendientes, transparencia, organización del gobierno municipal, contratos y servicios municipales en general.
- "politica": asuntos de la Junta de Andalucía, del Gobierno de España o internacionales (Ceuta, inmigración como política nacional, memoria democrática, financiación autonómica). No la uses solo porque lo propone un partido o porque pide algo a la Junta o al Gobierno: una moción contra el acoso escolar es "educacion"; una de autónomos, "empleo"; un minuto de silencio por la violencia doméstica, "igualdad".
Para el asunto: una frase corta (de 3 a 8 palabras, en minúscula salvo nombres propios) con lo concreto: el lugar, el servicio o el problema, con los nombres de Gines si los hay ("ratas en La Mogaba y Haza de Liendo", "vestuarios de la piscina municipal", "registro de demandantes de vivienda", "soberanía de Ceuta y Melilla"). Sin el nombre del concejal ni palabras como "ruego", "moción" o "propuesta".`;

const ITEM_PROMPT = `Clasificas los puntos del orden del día de los plenos del Ayuntamiento de Gines (Sevilla). De cada punto tienes el título y, a veces, el comienzo de su debate.
Para cada punto: 1 o 2 temas de esta lista, por su clave (el segundo solo si trata claramente de los dos), y su asunto.
${LIST}
${CRITERIA}
Responde solo con el JSON pedido: para cada punto, su número n, sus temas y su asunto.`;

const TURN_PROMPT = `Lees intervenciones de concejales en el turno de ruegos y preguntas de los plenos del Ayuntamiento de Gines (Sevilla). Una intervención puede tratar varios asuntos distintos (un ruego sobre la piscina, una pregunta sobre la vivienda…), o responder a los de otro grupo.
Para cada intervención, lista sus asuntos distintos (de 1 a 6, en el orden en que salen; une los que tratan de lo mismo), cada uno con un tema de esta lista, por su clave:
${LIST}
${CRITERIA}
Responde solo con el JSON pedido: para cada intervención, su número n y sus asuntos.`;

const itemSchema = (n: number) => ({
  type: "object",
  properties: {
    r: {
      type: "array",
      minItems: n,
      maxItems: n,
      items: {
        type: "object",
        properties: { n: { type: "integer" }, temas: { type: "array", items: { type: "string", enum: TEMA_KEYS }, minItems: 1, maxItems: 2 }, asunto: { type: "string" } },
        required: ["n", "temas", "asunto"]
      }
    }
  },
  required: ["r"]
});

const turnSchema = (n: number) => ({
  type: "object",
  properties: {
    r: {
      type: "array",
      minItems: n,
      maxItems: n,
      items: {
        type: "object",
        properties: {
          n: { type: "integer" },
          asuntos: {
            type: "array",
            minItems: 1,
            maxItems: 6,
            items: { type: "object", properties: { asunto: { type: "string" }, tema: { type: "string", enum: TEMA_KEYS } }, required: ["asunto", "tema"] }
          }
        },
        required: ["n", "asuntos"]
      }
    }
  },
  required: ["r"]
});

// What is kept of each item or turn: its topics, and its matters with their topic.
export type Asunto = { a: string; t: Tema };
export type Clasificacion = { temas: Tema[]; asuntos: Asunto[] };
export type Unidad = { key: string; kind: "item" | "turn"; texto: string };
export type TemasGuardados = { version: number; modelo: string; temas: Record<string, Clasificacion> };

async function hash(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text.replace(/\s+/g, " ").trim().toLowerCase()));
  return [...new Uint8Array(digest)].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const itemKey = async (p: Punto) => `p:${await hash(p.titulo)}`;
export const turnKey = async (t: Turno) => `r:${await hash(t.texto)}`;

// The title, who brings it, and the start of its debate (the first turns, which present it).
function itemText(p: Punto, turnos: Turno[]): string {
  const title = `${p.titulo.replace(/^(?:Expediente|Expte\.?)\s*\d+\/\d{4}\.\s*/i, "")}${p.proponente ? ` (propuesta de ${p.proponente})` : ""}`;
  const debate = turnos.filter((t) => t.punto === puntoLabel(p) && t.rol !== "secretaría").map((t) => t.texto).join(" ").replace(/\s+/g, " ").slice(0, 400);
  return debate ? `${title}\n   Debate: ${debate}` : title;
}

// Everything in these sessions that has a topic to find: items (not the questions item) and
// turns of "ruegos y preguntas" by councillors and the mayor.
export async function unidades(sessions: SesionPublicada[]): Promise<Unidad[]> {
  const out = new Map<string, Unidad>();
  for (const s of sessions) {
    for (const p of s.puntos) if (p.tipo !== "ruegos") { const key = await itemKey(p); if (!out.has(key)) out.set(key, { key, kind: "item", texto: itemText(p, s.turnos ?? []) }); }
    for (const t of s.turnos ?? []) if (t.punto === "ruegos" && t.rol !== "secretaría") { const key = await turnKey(t); out.set(key, { key, kind: "turn", texto: t.texto }); }
  }
  return [...out.values()];
}

type Usage = { prompt_tokens?: number; completion_tokens?: number };
const valid = (t: string): t is Tema => t in TEMAS;
const label = (a: unknown) => String(a ?? "").replace(/\s+/g, " ").trim().replace(/[.;,]+$/, "").slice(0, 90);

// One call for a batch of items or of turns (not mixed). Topics outside the list are dropped;
// a unit the model skipped gets nothing and is asked again next time.
export async function classify(ai: Ai, batch: Unidad[]): Promise<{ temas: Record<string, Clasificacion>; usage?: Usage }> {
  const items = batch[0]?.kind === "item";
  const limit = items ? 600 : 2500;
  const list = batch.map((u, i) => `${i + 1}. ${u.texto.slice(0, limit)}`).join("\n");
  const response = (await ai.run(TEMAS_MODEL, {
    messages: [
      { role: "system", content: items ? ITEM_PROMPT : TURN_PROMPT },
      { role: "user", content: list }
    ],
    max_tokens: (items ? 45 : 160) * batch.length + 100,
    temperature: 0,
    response_format: { type: "json_schema", json_schema: items ? itemSchema(batch.length) : turnSchema(batch.length) }
  } as Parameters<Ai["run"]>[1])) as { response?: unknown; usage?: Usage };
  const raw = typeof response.response === "string" ? JSON.parse(response.response) : response.response;
  const temas: Record<string, Clasificacion> = {};
  for (const r of (raw as { r?: { n: number; temas?: string[]; asunto?: string; asuntos?: { asunto: string; tema: string }[] }[] })?.r ?? []) {
    const u = batch[r.n - 1];
    if (!u) continue;
    if (items) {
      const ts = [...new Set(r.temas ?? [])].filter(valid).slice(0, 2);
      if (ts.length) temas[u.key] = { temas: ts, asuntos: label(r.asunto) ? [{ a: label(r.asunto), t: ts[0] }] : [] };
    } else {
      const asuntos = (r.asuntos ?? []).filter((x) => valid(x.tema) && label(x.asunto)).slice(0, 6).map((x) => ({ a: label(x.asunto), t: x.tema as Tema }));
      if (asuntos.length) temas[u.key] = { temas: [...new Set(asuntos.map((x) => x.t))], asuntos };
    }
  }
  return { temas, usage: response.usage };
}

export async function loadTemas(kv: KVNamespace): Promise<TemasGuardados> {
  const stored = JSON.parse((await kv.get("plenosTemas")) ?? "null") as TemasGuardados | null;
  return stored?.version === TEMAS_VERSION ? stored : { version: TEMAS_VERSION, modelo: TEMAS_MODEL, temas: {} };
}

const ITEM_BATCH = 20;
const TURN_BATCH = 8;
const CALLS_PER_RUN = 15; // daily; the AI budget usually stops it first
// Worst case for one call: 8 turns of 2,500 characters and their matters, or 20 items.
export const TEMAS_MAX_NEURONS = 450;

// Daily: classify what has nothing yet, a few calls at a time and within the AI budget.
// Keys no longer in any session (a text changed when the minutes were read again) are dropped.
export async function runTemas(
  kv: KVNamespace,
  sessions: SesionPublicada[],
  deps: { ai: Ai; budgetAllows: (need: number) => Promise<boolean>; record: (usage: Usage | undefined) => Promise<void>; calls?: number }
) {
  const stored = await loadTemas(kv);
  const all = await unidades([...sessions].sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? "")));
  const live = new Set(all.map((u) => u.key));
  let dropped = 0;
  for (const k of Object.keys(stored.temas)) if (!live.has(k)) { delete stored.temas[k]; dropped++; }
  const pending = all.filter((u) => !stored.temas[u.key]);
  // Newest sessions first, items and turns taking turns so that both pages fill in together.
  const split = (kind: Unidad["kind"], size: number) => {
    const own = pending.filter((u) => u.kind === kind);
    return Array.from({ length: Math.ceil(own.length / size) }, (_, i) => own.slice(i * size, (i + 1) * size));
  };
  const [itemBatches, turnBatches] = [split("item", ITEM_BATCH), split("turn", TURN_BATCH)];
  const batches = Array.from({ length: Math.max(itemBatches.length, turnBatches.length) }, (_, i) => [itemBatches[i], turnBatches[i]]).flat().filter((b): b is Unidad[] => Boolean(b));
  let done = 0;
  for (const batch of batches.slice(0, deps.calls ?? CALLS_PER_RUN)) {
    if (!(await deps.budgetAllows(TEMAS_MAX_NEURONS))) break;
    try {
      const r = await classify(deps.ai, batch);
      await deps.record(r.usage);
      Object.assign(stored.temas, r.temas);
      done += Object.keys(r.temas).length;
    } catch (error) {
      // A failed call may still have been billed.
      await deps.record(undefined);
      console.error("plenos temas: batch failed", error instanceof Error ? error.message : error);
      break;
    }
  }
  if (done || dropped) await kv.put("plenosTemas", JSON.stringify({ ...stored, actualizado: new Date().toISOString() }));
  return { classified: done, dropped, pending: pending.length - done, total: all.length };
}
