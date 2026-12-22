// The run watcher for /admin: every scheduled job records when it started, how long it took,
// what it answered, its error and the Workers AI neurons it used. Each cron has its own KV key
// ("ejecuciones:<cron>"), so two crons running at once never overwrite each other's log; the
// entry is written when the run starts (en curso) and replaced when it ends.
// Neurons are counted per job with AsyncLocalStorage (compatibility flag nodejs_als):
// recordAiUsage adds to the store of the job that is running.

import { AsyncLocalStorage } from "node:async_hooks";

export type Ejecucion = {
  tarea: string;
  cron: string;
  inicio: string;
  ms: number | null; // null while running
  ok: boolean | null;
  error?: string;
  resultado?: Record<string, number | string | boolean>;
  neuronas: number;
  repaso?: boolean; // run again by a recovery pass (src/repaso.ts)
};

export const jobUsage = new AsyncLocalStorage<{ neurons: number }>();

// Called by recordAiUsage: the neurons go to the job running now, if any.
export function countNeurons(n: number): void {
  const store = jobUsage.getStore();
  if (store) store.neurons += n;
}

// A cron run may last 15 minutes: an entry still "en curso" after this was cut off (CPU limit, a
// deploy). It stays in the log as a failure, so the recovery pass (src/repaso.ts) sees it.
export const EN_CURSO_MS = 20 * 60_000;
export const INTERRUMPIDA = "interrumpida: no llegó a terminar";
export const cierraInterrumpidas = (list: Ejecucion[], now = Date.now()): Ejecucion[] =>
  list.map((e) => (e.ms === null && now - Date.parse(e.inicio) > EN_CURSO_MS ? { ...e, ms: 0, ok: false, error: INTERRUMPIDA } : e));

// The log is a record, not a source: a damaged one starts again.
function parseLog(raw: string | null): Ejecucion[] {
  try {
    const list = JSON.parse(raw ?? "[]");
    return Array.isArray(list) ? cierraInterrumpidas(list) : [];
  } catch {
    return [];
  }
}

const KEEP = 200; // per cron: over six months of a daily job
const key = (cron: string) => `ejecuciones:${cron}`;

// The answer of a job, in a few fields: numbers, flags and short texts at the top level.
function brief(result: unknown): Record<string, number | string | boolean> | undefined {
  if (!result || typeof result !== "object" || Array.isArray(result)) return undefined;
  const out: Record<string, number | string | boolean> = {};
  for (const [k, v] of Object.entries(result)) {
    if (typeof v === "number" || typeof v === "boolean") out[k] = v;
    else if (typeof v === "string" && v.length <= 160 && !/^\d{4}-\d{2}-\d{2}T/.test(v)) out[k] = v;
    else if (Array.isArray(v)) out[k] = v.length;
    if (Object.keys(out).length >= 12) break;
  }
  return Object.keys(out).length ? out : undefined;
}

// The jobs of one cron invocation: each run is timed and its neurons counted; the log is read
// once at the start and written at the start and at the end.
export class RunLog {
  private entries: Ejecucion[] = [];
  private previous: Ejecucion[] = [];
  private ready: Promise<void>;

  constructor(private kv: KVNamespace, private cron: string, private repaso = false) {
    this.ready = kv
      .get(key(cron))
      .then((raw) => {
        this.previous = parseLog(raw);
      })
      .catch(() => undefined);
  }

  async run<T>(tarea: string, job: () => Promise<T>): Promise<T | undefined> {
    const entry: Ejecucion = { tarea, cron: this.cron, inicio: new Date().toISOString(), ms: null, ok: null, neuronas: 0, ...(this.repaso ? { repaso: true } : {}) };
    this.entries.push(entry);
    await this.save();
    const store = { neurons: 0 };
    const started = Date.now();
    try {
      const result = await jobUsage.run(store, job);
      const r = brief(result);
      // From the answer itself: brief() leaves long texts out, and a long error is still one.
      const { lastError, error } = (result && typeof result === "object" ? result : {}) as { lastError?: unknown; error?: unknown };
      const problem = lastError ?? error;
      Object.assign(entry, { ok: !problem, resultado: r, ...(problem ? { error: String(problem).slice(0, 300) } : {}) });
      return result;
    } catch (error) {
      entry.ok = false;
      entry.error = (error instanceof Error ? error.message : String(error)).slice(0, 300);
      console.error(`${tarea} failed`, error);
      return undefined;
    } finally {
      entry.ms = Date.now() - started;
      entry.neuronas = Math.round(store.neurons);
      await this.save();
    }
  }

  private async save(): Promise<void> {
    await this.ready;
    // Newest first; a run of this invocation replaces its own earlier "en curso" entry.
    const all = [...[...this.entries].reverse(), ...this.previous].slice(0, KEEP);
    await this.kv.put(key(this.cron), JSON.stringify(all)).catch((error) => console.error("run log not saved", error));
  }
}

export async function loadRuns(kv: KVNamespace, crons: string[]): Promise<Ejecucion[]> {
  const lists = await Promise.all(crons.map(async (c) => parseLog(await kv.get(key(c)))));
  return lists.flat().sort((a, b) => b.inicio.localeCompare(a.inicio));
}

// --- Next run of a cron expression (UTC, as Cloudflare runs them) ---------------------------
// Supports what wrangler.toml uses: numbers, "*", lists, ranges, steps and weekday names.
const DAYS: Record<string, number> = { SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6 };

function field(spec: string, min: number, max: number): Set<number> {
  const out = new Set<number>();
  for (const part of spec.toUpperCase().split(",")) {
    const [range, stepRaw] = part.split("/");
    const step = Number(stepRaw ?? 1);
    const value = (v: string) => (v in DAYS ? DAYS[v] : Number(v));
    const [lo, hi] = range === "*" ? [min, max] : range.includes("-") ? range.split("-").map(value) : [value(range), stepRaw ? max : value(range)];
    for (let v = lo; v <= hi; v += step) out.add(v === 7 && max === 6 ? 0 : v);
  }
  return out;
}

export function nextRun(cron: string, from: Date = new Date()): Date | null {
  const [m, h, dom, mon, dow] = cron.trim().split(/\s+/);
  const [mins, hours, days, months, weekdays] = [field(m, 0, 59), field(h, 0, 23), field(dom, 1, 31), field(mon, 1, 12), field(dow, 0, 6)];
  const t = new Date(from);
  t.setUTCSeconds(0, 0);
  t.setUTCMinutes(t.getUTCMinutes() + 1);
  for (let i = 0; i < 8 * 24 * 60; i++) {
    if (mins.has(t.getUTCMinutes()) && hours.has(t.getUTCHours()) && days.has(t.getUTCDate()) && months.has(t.getUTCMonth() + 1) && weekdays.has(t.getUTCDay())) return t;
    t.setUTCMinutes(t.getUTCMinutes() + 1);
  }
  return null;
}

// How many times a cron still runs before the next 00:00 UTC (when the AI allowance resets).
export function runsLeftToday(cron: string, from: Date = new Date()): number {
  const end = new Date(from);
  end.setUTCHours(24, 0, 0, 0);
  let n = 0;
  for (let t = nextRun(cron, from); t && t < end; t = nextRun(cron, t)) n++;
  return n;
}

// --- Pauses: the operator can hold a cron from /admin ----------------------------------------
// KV "pausas": { [cron]: { desde, hasta (null: until resumed), motivo? } }. A paused cron's
// invocation is logged as skipped and does nothing; an expired pause is ignored (and dropped
// the next time pauses are written).
export type Pausa = { desde: string; hasta: string | null; motivo?: string };
const PAUSES = "pausas";

export async function loadPauses(kv: KVNamespace, now: Date = new Date()): Promise<Record<string, Pausa>> {
  let all: Record<string, Pausa> = {};
  try {
    all = JSON.parse((await kv.get(PAUSES)) ?? "{}") ?? {};
  } catch {
    all = {};
  }
  return Object.fromEntries(Object.entries(all).filter(([, p]) => !p.hasta || Date.parse(p.hasta) > now.getTime()));
}

// hours: null pauses until resumed; 0 resumes.
export async function setPause(kv: KVNamespace, cron: string, hours: number | null, motivo?: string, now: Date = new Date()): Promise<Record<string, Pausa>> {
  const pauses = await loadPauses(kv, now);
  if (hours === 0) delete pauses[cron];
  else pauses[cron] = { desde: now.toISOString(), hasta: hours === null ? null : new Date(now.getTime() + hours * 3600_000).toISOString(), ...(motivo ? { motivo: motivo.slice(0, 200) } : {}) };
  await kv.put(PAUSES, JSON.stringify(pauses));
  return pauses;
}

// A skipped invocation, so the log shows the gap was on purpose.
export async function logSkipped(kv: KVNamespace, cron: string, pausa: Pausa): Promise<void> {
  const previous = parseLog(await kv.get(key(cron)));
  const entry: Ejecucion = { tarea: "en pausa", cron, inicio: new Date().toISOString(), ms: 0, ok: null, resultado: { hasta: pausa.hasta ?? "hasta reanudarla" }, neuronas: 0 };
  await kv.put(key(cron), JSON.stringify([entry, ...previous].slice(0, KEEP)));
}

// The last days of finished runs, compact for the charts: [tarea, inicio, ms, ok, neuronas, cron].
export function compactRuns(runs: Ejecucion[], since: string): [string, string, number, 0 | 1 | null, number, string][] {
  return runs.filter((e) => e.ms !== null && e.inicio >= since).map((e) => [e.tarea, e.inicio, e.ms ?? 0, e.ok === null ? null : e.ok ? 1 : 0, e.neuronas, e.cron]);
}

// --- Backlog history: what is pending, sampled once a day ----------------------------------
// KV "historialPendiente": newest last, [hora ISO, pendiente, fallido, {clave: n}], 90 days.
export type BacklogPoint = [string, number, number, Record<string, number>];
const BACKLOG = "historialPendiente";
const BACKLOG_KEEP = 90; // one point a day (once an hour until 2026-12-17)

export async function loadBacklog(kv: KVNamespace): Promise<BacklogPoint[]> {
  try {
    const list = JSON.parse((await kv.get(BACKLOG)) ?? "[]");
    return Array.isArray(list) ? (list as BacklogPoint[]) : [];
  } catch {
    return [];
  }
}

export async function recordBacklog(kv: KVNamespace, pendiente: number, fallido: number, porClave: Record<string, number>, now: Date = new Date()): Promise<void> {
  const hour = new Date(now);
  hour.setUTCMinutes(0, 0, 0);
  const at = hour.toISOString();
  const list = (await loadBacklog(kv)).filter((p) => p[0] !== at);
  list.push([at, pendiente, fallido, porClave]);
  await kv.put(BACKLOG, JSON.stringify(list.slice(-BACKLOG_KEEP)));
}

// Hours until a backlog is empty at the pace of the last `window` hours (null: not shrinking).
export function etaHours(points: { t: string; n: number }[], window = 24): number | null {
  if (points.length < 2) return null;
  const last = points[points.length - 1];
  const from = Date.parse(last.t) - window * 3600_000;
  const first = points.find((p) => Date.parse(p.t) >= from) ?? points[0];
  const hours = (Date.parse(last.t) - Date.parse(first.t)) / 3600_000;
  const done = first.n - last.n;
  if (last.n === 0) return 0;
  if (hours <= 0 || done <= 0) return null;
  return last.n / (done / hours);
}
