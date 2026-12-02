// What the Pleno talks about: each agenda item and each turn of "ruegos y preguntas" gets one or
// two topics from a fixed list, chosen by Workers AI from its text. A turn in the debate on an
// item takes the item's topics; a turn in "ruegos y preguntas" has its own (one turn may raise
// several matters). Results are kept in KV by the text's hash, so each text is classified once
// and a new session only adds what is new.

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
// Bump when the list or the prompt changes: everything is classified again.
export const TEMAS_VERSION = 1;

const PROMPT = `Clasificas textos de los plenos del Ayuntamiento de Gines (Sevilla): títulos de puntos del orden del día y ruegos y preguntas de los concejales.
Para cada texto elige 1 o 2 temas de esta lista, por su clave. El segundo solo si el texto trata claramente de los dos.
${TEMA_KEYS.map((k) => `- ${k}: ${TEMAS[k]}`).join("\n")}
Criterios:
- "tramite": aprobar actas, sorteos de mesas electorales, tomas de posesión, nombramientos de jueces de paz, dar cuenta de decretos o resoluciones sin más, declaraciones de urgencia, y los comentarios sobre la propia sesión (sonido, turnos de palabra, agradecimientos, cierre).
- "hacienda": presupuestos, modificaciones de crédito, cuenta general, ordenanzas fiscales, tasas e impuestos, facturas, deudas, subvenciones como gasto.
- "funcionamiento": cómo funciona el Pleno, acceso a documentación, respuestas pendientes, transparencia, organización del gobierno municipal, contratos y servicios municipales en general.
- "politica": asuntos de la Junta de Andalucía, del Gobierno de España o internacionales (Ceuta, inmigración como política nacional, memoria democrática, financiación autonómica). No la añadas como segundo tema solo porque lo propone un partido o porque pide algo a la Junta o al Gobierno: una moción contra el acoso escolar es "educacion"; una de autónomos, "empleo"; un minuto de silencio por la violencia doméstica, "igualdad".
- Un ruego con varios asuntos: los dos más importantes.
Responde solo con el JSON pedido: para cada texto, su número n y sus temas.`;

// One answer per text: without minItems the model may return an empty list, which is valid.
const schema = (n: number) => ({
  type: "object",
  properties: {
    r: {
      type: "array",
      minItems: n,
      maxItems: n,
      items: {
        type: "object",
        properties: { n: { type: "integer" }, temas: { type: "array", items: { type: "string", enum: TEMA_KEYS }, minItems: 1, maxItems: 2 } },
        required: ["n", "temas"]
      }
    }
  },
  required: ["r"]
});

export type Unidad = { key: string; texto: string };
export type TemasGuardados = { version: number; modelo: string; temas: Record<string, Tema[]> };

async function hash(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text.replace(/\s+/g, " ").trim().toLowerCase()));
  return [...new Uint8Array(digest)].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("");
}

const itemText = (p: Punto) => `${p.titulo.replace(/^(?:Expediente|Expte\.?)\s*\d+\/\d{4}\.\s*/i, "")}${p.proponente ? ` (propuesta de ${p.proponente})` : ""}`;
export const itemKey = async (p: Punto) => `p:${await hash(p.titulo)}`;
export const turnKey = async (t: Turno) => `r:${await hash(t.texto)}`;

// Everything in these sessions that has a topic to find: items (not the questions item) and
// turns of "ruegos y preguntas" by councillors and the mayor.
export async function unidades(sessions: SesionPublicada[]): Promise<Unidad[]> {
  const out = new Map<string, string>();
  for (const s of sessions) {
    for (const p of s.puntos) if (p.tipo !== "ruegos") out.set(await itemKey(p), itemText(p));
    for (const t of s.turnos ?? []) if (t.punto === "ruegos" && t.rol !== "secretaría") out.set(await turnKey(t), t.texto);
  }
  return [...out].map(([key, texto]) => ({ key, texto }));
}

// One call for a batch of texts. Topics outside the list are dropped; a text the model skipped
// gets none and is asked again next time.
type Usage = { prompt_tokens?: number; completion_tokens?: number };

export async function classify(ai: Ai, batch: Unidad[]): Promise<{ temas: Record<string, Tema[]>; usage?: Usage }> {
  const list = batch.map((u, i) => `${i + 1}. ${u.texto.replace(/\s+/g, " ").slice(0, 700)}`).join("\n");
  const response = (await ai.run(TEMAS_MODEL, {
    messages: [
      { role: "system", content: PROMPT },
      { role: "user", content: list }
    ],
    max_tokens: 40 * batch.length + 100,
    temperature: 0,
    response_format: { type: "json_schema", json_schema: schema(batch.length) }
  } as Parameters<Ai["run"]>[1])) as { response?: unknown; usage?: { prompt_tokens?: number; completion_tokens?: number } };
  const raw = typeof response.response === "string" ? JSON.parse(response.response) : response.response;
  const temas: Record<string, Tema[]> = {};
  for (const r of (raw as { r?: { n: number; temas: string[] }[] })?.r ?? []) {
    const u = batch[r.n - 1];
    const valid = [...new Set(r.temas)].filter((t): t is Tema => t in TEMAS).slice(0, 2);
    if (u && valid.length) temas[u.key] = valid;
  }
  return { temas, usage: response.usage };
}

export async function loadTemas(kv: KVNamespace): Promise<TemasGuardados> {
  const stored = JSON.parse((await kv.get("plenosTemas")) ?? "null") as TemasGuardados | null;
  return stored?.version === TEMAS_VERSION ? stored : { version: TEMAS_VERSION, modelo: TEMAS_MODEL, temas: {} };
}

export const BATCH = 25;
const BATCHES_PER_RUN = 4;
// Worst case for one batch: the prompt, 25 texts of up to 700 characters and max_tokens out.
export const TEMAS_MAX_NEURONS = 400;

// Hourly: classify what has no topic yet, a few batches at a time and within the AI budget.
// Keys no longer in any session (a text changed when the minutes were read again) are dropped.
export async function runTemas(
  kv: KVNamespace,
  sessions: SesionPublicada[],
  deps: { ai: Ai; budgetAllows: (need: number) => Promise<boolean>; record: (usage: Usage | undefined) => Promise<void> }
) {
  const stored = await loadTemas(kv);
  const all = await unidades(sessions);
  const live = new Set(all.map((u) => u.key));
  let dropped = 0;
  for (const k of Object.keys(stored.temas)) if (!live.has(k)) { delete stored.temas[k]; dropped++; }
  const pending = all.filter((u) => !stored.temas[u.key]);
  let done = 0;
  for (let i = 0; i < Math.min(pending.length, BATCH * BATCHES_PER_RUN); i += BATCH) {
    if (!(await deps.budgetAllows(TEMAS_MAX_NEURONS))) break;
    try {
      const r = await classify(deps.ai, pending.slice(i, i + BATCH));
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

// The topics of each turn of a session: its own (ruegos) or its item's (debate).
export async function turnTopics(s: SesionPublicada, stored: Record<string, Tema[]>): Promise<Map<Turno, Tema[]>> {
  const byLabel = new Map<string, Punto>(s.puntos.map((p) => [puntoLabel(p), p]));
  const out = new Map<Turno, Tema[]>();
  for (const t of s.turnos ?? []) {
    if (t.rol === "secretaría") continue;
    const p = t.punto === "ruegos" ? null : byLabel.get(t.punto);
    const key = p ? await itemKey(p) : t.punto === "ruegos" ? await turnKey(t) : null;
    const temas = key ? stored[key] : undefined;
    if (temas?.length) out.set(t, temas);
  }
  return out;
}
