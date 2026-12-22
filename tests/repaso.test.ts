import { test } from "node:test";
import assert from "node:assert/strict";
import { porRepasar, ultimaCita } from "../src/repaso";
import { INTERRUMPIDA, loadRuns, RunLog, type Ejecucion } from "../src/runs";
import { kvFalso } from "./apoyo/falsos";

const DAILY = "0 6 * * *";
const WEEKLY = "0 5 * * MON";
const now = new Date("2026-12-22T09:30:00Z"); // a Tuesday
const run = (tarea: string, inicio: string, ok: boolean | null, error?: string, cron = DAILY): Ejecucion => ({ tarea, cron, inicio, ms: 5, ok, neuronas: 0, ...(error ? { error } : {}) });
const due = (runs: Ejecucion[], crons = [DAILY], paused: string[] = []) => porRepasar(crons, runs, paused, now);

test("when a cron should last have run", () => {
  assert.equal(ultimaCita(DAILY, now)?.toISOString(), "2026-12-22T06:00:00.000Z");
  assert.equal(ultimaCita(WEEKLY, now)?.toISOString(), "2026-12-21T05:00:00.000Z");
  assert.equal(ultimaCita(DAILY, new Date("2026-12-22T05:59:00Z"))?.toISOString(), "2026-12-21T06:00:00.000Z");
});

test("a source out of reach is tried on every pass; anything else once more", () => {
  const down = [run("tablón", "2026-12-22T07:30:00Z", false, "tablón: HTTP 522"), run("tablón", "2026-12-22T06:00:10Z", false, "tablón: HTTP 522"), run("avisos", "2026-12-22T06:00:20Z", true)];
  assert.deepEqual(due(down), [{ cron: DAILY, hechas: ["avisos"] }]);
  const bug = [run("tablón", "2026-12-22T06:00:10Z", false, "x is not a function")];
  assert.equal(due(bug).length, 1);
  assert.deepEqual(due([run("tablón", "2026-12-22T07:30:00Z", false, "x is not a function"), ...bug]), []);
});

test("the last run of each job counts: fixed is fixed, and the AI allowance only comes back tomorrow", () => {
  assert.deepEqual(due([run("tablón", "2026-12-22T07:30:00Z", true), run("tablón", "2026-12-22T06:00:10Z", false, "HTTP 522")]), []);
  assert.deepEqual(due([run("tablón", "2026-12-22T06:00:10Z", false, "AI: daily neuron budget reached")]), []);
});

test("a cron that did not run at all is run; one on hold, new, or still going is not", () => {
  const yesterday = [run("tablón", "2026-12-21T06:00:10Z", true)];
  assert.deepEqual(due(yesterday), [{ cron: DAILY, hechas: [] }]);
  assert.deepEqual(due(yesterday, [DAILY], [DAILY]), []);
  assert.deepEqual(due([]), []);
  assert.deepEqual(porRepasar([DAILY], yesterday, [], new Date("2026-12-22T06:10:00Z")), []);
});

test("a weekly job that failed on Monday is not left for the next Monday", () => {
  assert.deepEqual(due([run("contratos menores", "2026-12-21T05:00:10Z", false, "sede HTTP 503 for x", WEEKLY)], [WEEKLY]), [{ cron: WEEKLY, hechas: [] }]);
});

test("a job that keeps being cut off is not tried for ever", () => {
  const cut = ["06:00", "07:30", "08:00"].map((t) => run("tablón", `2026-12-22T${t}:10Z`, false, INTERRUMPIDA)).reverse();
  assert.equal(due(cut.slice(1)).length, 1);
  assert.deepEqual(due(cut), []);
});

test("the log: a cut-off run becomes a failure, a long error is still an error, a damaged log starts again", async () => {
  const { kv, data } = kvFalso({ [`ejecuciones:${DAILY}`]: [{ ...run("tablón", new Date(Date.now() - 3600_000).toISOString(), null), ms: null }] });
  assert.equal((await loadRuns(kv, [DAILY]))[0].error, INTERRUMPIDA);
  await new RunLog(kv, DAILY).run("BOP", async () => ({ lastError: "x".repeat(400) }));
  const [bop] = await loadRuns(kv, [DAILY]);
  assert.deepEqual([bop.ok, bop.error?.length], [false, 300]);
  data.set(`ejecuciones:${DAILY}`, "[{");
  assert.deepEqual(await loadRuns(kv, [DAILY]), []);
});
