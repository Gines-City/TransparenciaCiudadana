// The value over each column (src/charts.ts): on its own bar, unless it would touch the next one.
import assert from "node:assert/strict";
import { test } from "node:test";
import { vcolumns } from "../src/charts";

const draw = (values: number[], format: (v: number) => string) =>
  vcolumns("t", values.map((v, i) => ({ label: String(2018 + i), values: [v] })), {
    names: ["n"], format, axisFormat: String, niceMax: () => 100, labelIndexes: values.map((_, i) => i), table: ""
  });
const heights = (html: string, prefix: string) => [...html.matchAll(new RegExp(`class="vbar${prefix}-(\\d+)`, "g"))].map((m) => Number(m[1]));

test("nueve notas cortas: cada número va sobre su barra", () => {
  const html = draw([19, 82, 92, 42, 55, 52, 72, 73, 67], String);
  assert.equal(heights(html, " h").length, 9);
  assert.deepEqual(heights(html, "-value b"), heights(html, " h"));
});

test("un texto largo con muchas columnas sube por encima de la barra vecina", () => {
  const html = draw([19, 82, 92, 42, 55, 52, 72, 73, 67, 20, 90, 30], () => "12,9 M€ más");
  assert.ok(heights(html, "-value b")[0] > heights(html, " h")[0]);
});
