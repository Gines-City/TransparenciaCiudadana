import { test } from "node:test";
import assert from "node:assert/strict";
import { qrMatrix, qrSvg } from "../src/qr";
import cases from "./fixtures/qr-qrencode.json";

// Reference codes from `qrencode -l M -8 -m 0` (libqrencode): byte mode, level M. qrencode picks
// its mask by its own reckoning of the penalty, so each is compared with every mask forced: one
// of the eight must give exactly its code.
const rows = (m: boolean[][] | null) => (m ?? []).map((r) => r.map((d) => (d ? "1" : "0")).join("")).join("\n");

for (const c of cases as { text: string; rows: string[] }[]) {
  test(`QR of a ${c.text.length}-character address matches qrencode`, () => {
    const same = [0, 1, 2, 3, 4, 5, 6, 7].filter((mask) => rows(qrMatrix(c.text, mask)) === c.rows.join("\n"));
    assert.equal(same.length, 1);
    assert.equal(qrMatrix(c.text)!.length, c.rows.length);
  });
}

test("too long for version 10: no QR, and no SVG", () => {
  assert.equal(qrMatrix("x".repeat(214)), null);
  assert.ok(qrMatrix("x".repeat(213)));
  assert.equal(qrSvg("x".repeat(300), "QR"), "");
});

test("the SVG has a quiet zone of four modules", () => {
  assert.match(qrSvg("https://transparencia.gines.city/", "Enlace"), /^<svg class="qr" viewBox="0 0 37 37"/);
});
