// PDF text in reading order (src/extract.ts, pageToText): the text runs pdf.js returns, rebuilt
// into lines. Each case is a run layout found in an archived document; the numbers are from
// pdf.js (transform = [a, b, c, d, x, y], width in points).
//
//   npm test

import { strict as assert } from "node:assert";
import { test } from "node:test";
import { normalizeText, pageToText, type TextItem } from "../src/extract";
import { parseJunta } from "../src/junta";

const run = (str: string, x: number, y: number, width: number, extra: Partial<TextItem> = {}): TextItem => ({
  str,
  transform: [11, 0, 0, 11, x, y],
  width,
  fontName: "f1",
  ...extra
});

test("justified text split mid-word is joined: «a bste nción d e» (Pleno 2021, a vote misread as in favour)", () => {
  const items = [run("(1) y la a", 70, 700, 47.6), run("bste", 117.6, 700, 20.2), run("nción d", 137.8, 700, 34.1), run("e Adelante Gines", 171.9, 700, 80)];
  assert.equal(pageToText(items), "(1) y la abstención de Adelante Gines");
});

test("runs apart are joined with a space", () => {
  assert.equal(pageToText([run("Resolución de", 70, 700, 66), run("Alcaldía n.º 2317/2026", 139, 700, 110)]), "Resolución de Alcaldía n.º 2317/2026");
});

test("a list number set flush against its heading keeps its space: «1.» + «CRÉDITOS…» (bases, 2026)", () => {
  // "1." ends at 65.05 and the heading starts at 65.1.
  const items = [run("1.", 56.8, 651.89, 8.25), run("CRÉDITOS PRESUPUESTARIOS Y CUANTÍA MÁXIMA DE LA SUBVENCIÓN.", 65.1, 651.89, 393.83)];
  assert.equal(pageToText(items), "1. CRÉDITOS PRESUPUESTARIOS Y CUANTÍA MÁXIMA DE LA SUBVENCIÓN.");
  assert.equal(pageToText([run("5.1.", 56.8, 600, 16), run("REQUISITOS", 72.8, 600, 60)]), "5.1. REQUISITOS");
  assert.equal(pageToText([run("S.L.,", 70, 600, 20), run("licencia urbanística", 90, 600, 90)]), "S.L., licencia urbanística");
  // Not between digits: amounts stay whole.
  assert.equal(pageToText([run("39.", 70, 600, 14), run("500 euros", 84, 600, 45)]), "39.500 euros");
});

test("slanted (synthetic italic) runs are kept: quoted reports in Junta minutes printed from Firefox (cairo)", () => {
  const items = [
    run("-El proyecto presentado no contempla la dotación de aparcamientos", 70.9, 520, 400, { transform: [10.955, 0, 2.328, 10.954, 70.9, 520] }),
    run("SEGUNDO.- Dar traslado de este acuerdo al interesado.", 70.9, 284, 300)
  ];
  assert.equal(pageToText(items), "-El proyecto presentado no contempla la dotación de aparcamientos\nSEGUNDO.- Dar traslado de este acuerdo al interesado.");
});

test("rotated runs (the validation stamp in the margin) are dropped, unless a page has nothing else", () => {
  const stamp = run("Cód. Validación: 3FA2PKCY Verificación: https://…", 20, 100, 300, { transform: [0, 8, -8, 0, 20, 100] });
  assert.equal(pageToText([run("Orden del día", 70, 700, 70), stamp]), "Orden del día");
  assert.equal(pageToText([stamp]), "Cód. Validación: 3FA2PKCY Verificación: https://…");
});

test("runs in a font without a Unicode map (Type 3, BOP 2023) are dropped, not passed on as glyph codes", () => {
  const garbage = "\x00\x05\x18\x19\x01\x01\x03\x1a\x1b\x07\x02\x02\x1c\x03\x01\x13\x0e\x1d\x1e\x02\x04\x08\x1f";
  const items = [run("Página 1 de 15", 70, 800, 60, { fontName: "Helvetica" }), run(garbage, 70, 700, 300, { fontName: "T3_1" }), run(garbage, 70, 680, 300, { fontName: "T3_1" })];
  assert.equal(pageToText(items), "Página 1 de 15");
});

test("text is normalized for the parsers: composed accents, ligatures, soft hyphens, symbol bullets", () => {
  assert.equal(normalizeText("Resolucio\u0301n"), "Resolución"); // decomposed in a 2022 Pleno minutes
  assert.match(normalizeText("Resolucio\u0301n n.º 12/2022"), /resoluci[oó]n/i);
  assert.equal(normalizeText("\ufb01nanciaci\u00f3n e\ufb01caz o\ufb00ice"), "financiación eficaz office");
  assert.equal(normalizeText("subven\u00adci\u00f3n\u200b"), "subvención");
  assert.equal(normalizeText("\uf0b7 Respuestas incorrectas"), "• Respuestas incorrectas");
});

test("Junta: the agreement is the proposal's PRIMERO, not the sections of a report quoted before it", () => {
  const s = parseJunta(
    [
      "ACTA",
      "Expediente nº Órgano Colegiado",
      "JGL/2024/64 La Junta de Gobierno Local",
      "Fecha: 16 de diciembre de 2024",
      "A) PARTE RESOLUTIVA",
      "5.- Expediente 8629/2024. Concesión licencia de obras c/ Asturias, nº 14.",
      "Favorable Tipo de votación: Unanimidad",
      "La Sra. Secretaria da cuenta del informe técnico:",
      "“PRIMERO. LEGISLACIÓN APLICABLE. Ley 7/2021, de 1 de diciembre, de impulso para la Sostenibilidad del Territorio de Andalucía.",
      "SEGUNDO. ANTECEDENTES. Se presenta proyecto básico.”",
      "Por todo ello se propone a la Junta de Gobierno Local la adopción del siguiente acuerdo:",
      "PRIMERO.- Conceder licencia urbanística para vivienda unifamiliar adosada sita en C/ Asturias n.º 14.",
      "SEGUNDO.- Dar traslado de este acuerdo al interesado.",
      "Vista la propuesta por la Junta de Gobierno Local, se somete a votación, siendo aprobada por unanimidad de sus miembros presentes."
    ].join("\n"),
    "x",
    "ACTA JUNTA DE GOBIERNO LOCAL 16-12-2024"
  );
  assert.equal(s.puntos[0]?.acuerdo, "Conceder licencia urbanística para vivienda unifamiliar adosada sita en C/ Asturias n.º 14.");
});
