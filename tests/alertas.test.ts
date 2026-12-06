// Personal alerts in the Telegram bot (src/telegramAlertas.ts): /seguir, /dejar, matching.
//
//   npm test

import { strict as assert } from "node:assert";
import { test } from "node:test";
import type { FeedItem } from "../src/feeds";
import { alertMessage, follow, loadFollows, matches, MAX_TERMS, unfollow } from "../src/telegramAlertas";

const item = (title: string, summary = "", extra: Partial<FeedItem> = {}): FeedItem =>
  ({ id: title, url: `https://x/p/${encodeURIComponent(title)}`, title, summary, date: "2026-12-06T08:00:00Z", source: "tablon", original: "https://x", ...extra }) as FeedItem;

function memoryKv(): KVNamespace {
  const data = new Map<string, string>();
  return { get: async (k: string) => data.get(k) ?? null, put: async (k: string, v: string) => void data.set(k, v) } as unknown as KVNamespace;
}

test("matching: accents and case ignored, plurals allowed, no matches inside words", () => {
  assert.ok(matches("calle real", item("Obras en la CALLE REAL, tramo 2")));
  assert.ok(matches("Plaza de España", item("Corte de tráfico", "Afecta a la plaza de espana")));
  assert.ok(matches("obra", item("Licencia de obras menores")));
  assert.ok(matches("licitación", item("Licitaciones abiertas")));
  assert.ok(!matches("bar", item("Fiesta en el barrio")));
  assert.ok(!matches("obra", item("Maniobras del camión de bomberos")));
  assert.ok(matches("B12345678", item("Contrato menor", "", { datos: [{ etiqueta: "CIF", valor: "B12345678" }] })));
});

test("alert message: only matching items, the terms that matched, nothing when none", () => {
  const items = [item("Piscina municipal: horarios"), item("Presupuesto 2027")];
  assert.equal(alertMessage(["feria"], items), null);
  const text = alertMessage(["piscina", "feria"], items)!;
  assert.match(text, /Nuevo sobre «piscina»<\/b>/);
  assert.match(text, /Piscina municipal/);
  assert.doesNotMatch(text, /Presupuesto|«feria»/);
});

test("follow and unfollow: limits, duplicates, numbers and 'todo'", async () => {
  const kv = memoryKv();
  assert.match(await follow(kv, 1, ""), /Escribe después de \/seguir/);
  assert.match(await follow(kv, 1, "ab"), /al menos/);
  assert.match(await follow(kv, 1, "Calle Real"), /Hecho/);
  assert.match(await follow(kv, 1, "calle  real"), /Ya sigues/);
  await follow(kv, 1, "piscina");
  assert.deepEqual((await loadFollows(kv))[1], ["Calle Real", "piscina"]);
  for (let i = 0; i < MAX_TERMS; i++) await follow(kv, 1, `tema ${i}`);
  assert.equal((await loadFollows(kv))[1].length, MAX_TERMS);
  await unfollow(kv, 1, "1");
  assert.equal((await loadFollows(kv))[1][0], "piscina");
  await unfollow(kv, 1, "PISCINA");
  assert.ok(!(await loadFollows(kv))[1].includes("piscina"));
  assert.match(await unfollow(kv, 1, "todo"), /ya no sigues nada/);
  assert.equal((await loadFollows(kv))[1], undefined);
});
