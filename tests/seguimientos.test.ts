import { test } from "node:test";
import assert from "node:assert/strict";
import { followSummary } from "../src/telegramAlertas";
import type { FeedItem } from "../src/feeds";

const item = (title: string): FeedItem => ({ id: title, url: "", title, summary: "", date: "2026-12-10T00:00:00Z", source: "tablon", original: "" });

test("the admin summary counts chats per term, never shows who, and counts recent matches", () => {
  const s = followSummary(
    { "111": ["Piscina", "calle Real"], "222": ["piscina"], "333": ["feria"], "444": [] },
    [item("Obras en la piscina municipal"), item("Piscinas de verano"), item("Corte en la Calle Real")],
    { "0": ["PISCINA", "empleo"] }
  );
  assert.equal(s.chats, 3);
  assert.equal(s.correos, 1);
  assert.equal(s.seguimientos, 6);
  assert.deepEqual(s.terminos, [
    { termino: "Piscina", chats: 2, correos: 1, coincidencias: 2 },
    { termino: "calle Real", chats: 1, correos: 0, coincidencias: 1 },
    { termino: "empleo", chats: 0, correos: 1, coincidencias: 0 },
    { termino: "feria", chats: 1, correos: 0, coincidencias: 0 }
  ]);
  assert.doesNotMatch(JSON.stringify(s), /111|222|333/);
});
