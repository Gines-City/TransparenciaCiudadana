// The review queues (src/reviewShell.ts with src/curiosidades.ts): state tabs, filters, search, pages.
//
//   npm test

import { strict as assert } from "node:assert";
import { test } from "node:test";
import { type Curiosidad, renderCuriosidadesAdmin } from "../src/curiosidades";
import { PAGE_SIZE, readQuery, searchMatch } from "../src/reviewShell";

const cur = (i: number, extra: Partial<Curiosidad> = {}): Curiosidad => ({
  id: `contrato:${i}`, fuente: "Contrato menor", fecha: `2026-${String((i % 12) + 1).padStart(2, "0")}-01`, titulo: `Compra número ${i}`, enlace: "https://x/1",
  importe: i, empresa: null, temas: [i % 2 ? "Dulces" : "Regalos"], palabras: [i % 2 ? "bombones" : "regalo"], cita: null, senales: [], ...extra
});
const q = (s: string) => readQuery(new URLSearchParams(s), ["tema", "fuente", "palabra"]);
const cardCount = (html: string) => (html.match(/class="panel dh-card rv-card"/g) ?? []).length;

test("search ignores accents and case, every word must appear", () => {
  assert.ok(searchMatch("PLAZA espana", "Obras en la plaza de España"));
  assert.ok(!searchMatch("plaza feria", "Obras en la plaza de España"));
});

test("review page: counts per state, a page of cards, filters and the theme script", () => {
  const all = Array.from({ length: 70 }, (_, i) => cur(i));
  const revisiones = { "contrato:0": { estado: "publicada" as const, fecha: "2026-12-01T00:00:00Z" }, "contrato:1": { estado: "descartada" as const, fecha: "2026-12-01T00:00:00Z" } };
  const html = renderCuriosidadesAdmin(all, revisiones, q(""), []);
  assert.match(html, /data-count="pendientes">68</);
  assert.match(html, /data-count="publicadas">1</);
  assert.equal(cardCount(html), PAGE_SIZE);
  assert.match(html, /\/theme\.js/);
  assert.match(html, /\/admin\.css/);
  assert.match(html, /Siguientes →/);
  const dulces = renderCuriosidadesAdmin(all, revisiones, q("tema=Dulces"), []);
  assert.match(dulces, /1–30 de 34 \(filtrado de 68\)/);
  const page3 = renderCuriosidadesAdmin(all, revisiones, q("pagina=3"), []);
  assert.equal(cardCount(page3), 68 - 2 * PAGE_SIZE);
  const found = renderCuriosidadesAdmin(all, revisiones, q("q=numero 42"), []);
  assert.equal(cardCount(found), 1);
  const published = renderCuriosidadesAdmin(all, revisiones, q("ver=publicadas"), []);
  assert.equal(cardCount(published), 1);
  assert.match(published, /A pendiente/);
});

test("review page: nothing left says so; a filter with no results offers to clear it", () => {
  assert.match(renderCuriosidadesAdmin([], {}, q(""), []), /No queda nada por revisar/);
  assert.match(renderCuriosidadesAdmin([cur(1)], {}, q("q=zzz"), []), /Quitar los filtros/);
});
