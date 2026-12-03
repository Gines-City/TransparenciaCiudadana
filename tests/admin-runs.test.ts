import { test } from "node:test";
import assert from "node:assert/strict";
import { etaHours, loadBacklog, loadPauses, recordBacklog, setPause } from "../src/runs";

// A Map behind the two KV methods these helpers use.
function memoryKv() {
  const m = new Map<string, string>();
  return { get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => void m.set(k, v) } as unknown as KVNamespace;
}
const at = (h: number) => new Date(Date.UTC(2026, 11, 3, h)).toISOString();

test("the ETA divides what is left by the pace of the last 24 hours", () => {
  // 100 → 60 in 4 hours: 10 an hour, 60 left → 6 hours.
  assert.equal(etaHours([{ t: at(0), n: 100 }, { t: at(2), n: 80 }, { t: at(4), n: 60 }]), 6);
});

test("no ETA when the backlog is not shrinking, zero when it is empty", () => {
  assert.equal(etaHours([{ t: at(0), n: 50 }, { t: at(3), n: 50 }]), null);
  assert.equal(etaHours([{ t: at(0), n: 50 }, { t: at(3), n: 70 }]), null);
  assert.equal(etaHours([{ t: at(0), n: 50 }, { t: at(3), n: 0 }]), 0);
  assert.equal(etaHours([{ t: at(0), n: 50 }]), null);
});

test("a pause lasts its hours, null pauses until resumed, 0 resumes", async () => {
  const kv = memoryKv();
  const now = new Date(at(10));
  await setPause(kv, "7 * * * *", 2, "prueba", now);
  await setPause(kv, "15 * * * *", null, undefined, now);
  assert.deepEqual(Object.keys(await loadPauses(kv, new Date(at(11)))).sort(), ["15 * * * *", "7 * * * *"]);
  // Two hours later the first one has expired; the open-ended one has not.
  assert.deepEqual(Object.keys(await loadPauses(kv, new Date(at(12)))), ["15 * * * *"]);
  await setPause(kv, "15 * * * *", 0, undefined, new Date(at(12)));
  assert.deepEqual(await loadPauses(kv, new Date(at(12))), {});
});

test("the backlog keeps one point per hour (a second sample in the same hour replaces it)", async () => {
  const kv = memoryKv();
  await recordBacklog(kv, 10, 1, { "bop-copiar": 10 }, new Date(Date.UTC(2026, 11, 3, 9, 7)));
  await recordBacklog(kv, 8, 1, { "bop-copiar": 8 }, new Date(Date.UTC(2026, 11, 3, 9, 40)));
  await recordBacklog(kv, 5, 1, { "bop-copiar": 5 }, new Date(Date.UTC(2026, 11, 3, 10, 7)));
  const list = await loadBacklog(kv);
  assert.deepEqual(list.map((p) => [p[0], p[1]]), [[at(9), 8], [at(10), 5]]);
});
