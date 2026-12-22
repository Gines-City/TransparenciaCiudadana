// Recovery passes: every job runs once a day (some once a week), so a source down at that minute
// used to cost a whole day or week, and the council withdraws notices for good meanwhile. A few
// times a day this looks at the run log and runs again only the jobs whose last run failed, was
// cut off or never happened. With everything well it does nothing.

import { esTransitorio } from "./fallos";
import { EN_CURSO_MS, INTERRUMPIDA, nextRun, type Ejecucion } from "./runs";

// hechas: the jobs of the cron that need no other go. The rest run: those that failed, and those
// behind one that was cut off, which never started and left no trace in the log.
export type Repaso = { cron: string; hechas: string[] };

// The daily AI allowance is used up: only tomorrow helps.
const SIN_PRESUPUESTO = /neuron budget|presupuesto diario/i;
// A job cut off (out of CPU, most likely) costs up to five CPU minutes each time.
const MAX_INTERRUMPIDAS = 3;

// The last time a cron should have run before `now` (looking back eight days at most).
export function ultimaCita(cron: string, now: Date): Date | null {
  for (const days of [1, 8]) {
    let last: Date | null = null;
    for (let t = nextRun(cron, new Date(now.getTime() - days * 86400_000)); t && t <= now; t = nextRun(cron, t)) last = t;
    if (last) return last;
  }
  return null;
}

// `runs`: the log, newest first (src/runs.ts). `paused`: crons on hold from /admin.
export function porRepasar(crons: string[], runs: Ejecucion[], paused: string[], now: Date): Repaso[] {
  const out: Repaso[] = [];
  for (const cron of crons) {
    if (paused.includes(cron)) continue;
    const cita = ultimaCita(cron, now);
    if (!cita || now.getTime() - cita.getTime() < EN_CURSO_MS) continue;
    const since = runs.filter((e) => e.cron === cron && Date.parse(e.inicio) >= cita.getTime() - 60_000);
    if (!since.length) {
      // A cron with no log at all is new (or the log was lost): it starts at its own time.
      if (runs.some((e) => e.cron === cron)) out.push({ cron, hechas: [] });
      continue;
    }
    const pendiente = (tarea: string) => {
      const own = since.filter((e) => e.tarea === tarea);
      const last = own[0];
      if (last.ok !== false || SIN_PRESUPUESTO.test(last.error ?? "")) return false;
      if (last.error === INTERRUMPIDA) return own.length < MAX_INTERRUMPIDAS;
      // An error that waiting does not fix is tried once more, not all day.
      return esTransitorio(last.error) || own.length < 2;
    };
    const tareas = [...new Set(since.map((e) => e.tarea))];
    if (tareas.some(pendiente)) out.push({ cron, hechas: tareas.filter((t) => !pendiente(t)) });
  }
  return out;
}
