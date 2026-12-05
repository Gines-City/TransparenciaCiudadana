import { test } from "node:test";
import assert from "node:assert/strict";
import { checkHealth } from "../src/health";

const now = Date.UTC(2026, 11, 5, 8);
const ago = (h: number) => new Date(now - h * 3600000).toISOString();
const transient = { pattern: /HTTP 52[0-4]\b/, hours: 6 };
const bop = (status: object) => checkHealth({ now, statuses: { bop: { status, maxHours: 3, label: "BOP", transient } }, newest: [], extra: [] });

test("a source out of reach for an hour is not a problem yet", () => {
  assert.deepEqual(bop({ lastRun: ago(0.5), lastError: "BOP 2026-12-05: HTTP 522", failingSince: ago(0.5) }), []);
  assert.deepEqual(bop({ lastRun: ago(0.5), lastError: "BOP 2026-12-05: HTTP 522", failingSince: ago(5) }), []);
});

test("it is reported once it has failed for the hours given, with how long", () => {
  const p = bop({ lastRun: ago(0.5), lastError: "BOP 2026-12-05: HTTP 522", failingSince: ago(7) });
  assert.equal(p.length, 1);
  assert.match(p[0].detalle, /^falla desde hace 7 h: BOP 2026-12-05: HTTP 522/);
});

test("other errors are reported at once", () => {
  const p = bop({ lastRun: ago(0.5), lastError: "BOP-SE-2026-001234: no PDF link", failingSince: ago(0.5) });
  assert.equal(p[0]?.detalle, "último error: BOP-SE-2026-001234: no PDF link");
});

test("a status from before failingSince existed counts from its last run", () => {
  assert.deepEqual(bop({ lastRun: ago(0.5), lastError: "BOP 2026-12-05: HTTP 522" }), []);
});

test("weekends, when the BOP does not publish", async () => {
  const { isWeekend } = await import("../src/deadlines");
  assert.deepEqual(["2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07"].map(isWeekend), [false, true, true, false]);
});
