// PDF text in reading order (src/extract.ts, pageToText): the text runs pdf.js returns, rebuilt
// into lines. Each case is a run layout found in an archived document; the numbers are from
// pdf.js (transform = [a, b, c, d, x, y], width in points).
//
//   npm test

import { strict as assert } from "node:assert";
import { test } from "node:test";
import { extractPdfPages, extractPdfText, normalizeText, pageToText, type TextItem } from "../src/extract";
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

test("letters of a font with no Unicode map are dropped without splitting the word (ordinance, 2019)", () => {
  // Each lost "t" is its own run, in a font of its own: "Ayun" + U+E01B + "amien" + U+E01B + "o".
  const items = [run("El Ayun", 70, 700, 38), run("\ue01b", 108, 700, 3, { fontName: "f2" }), run("amien", 111, 700, 28), run("\ue01b", 139, 700, 3, { fontName: "f2" }), run("o de Gines", 142, 700, 50)];
  assert.equal(pageToText(items), "El Ayunamieno de Gines");
});

test("a bullet drawn twice, in two runs, is one bullet (tax ordinance, «• • Ponys o similar»)", () => {
  assert.equal(pageToText([run("\uf0b7", 70, 700, 4), run("\uf0b7", 80, 700, 4), run("Ponys o similar", 92, 700, 70)]), "• Ponys o similar");
});

test("text is normalized for the parsers: composed accents, ligatures, soft hyphens, symbol bullets", () => {
  assert.equal(normalizeText("Resolucio\u0301n"), "Resolución"); // decomposed in a 2022 Pleno minutes
  assert.match(normalizeText("Resolucio\u0301n n.º 12/2022"), /resoluci[oó]n/i);
  assert.equal(normalizeText("\ufb01nanciaci\u00f3n e\ufb01caz o\ufb00ice"), "financiación eficaz office");
  assert.equal(normalizeText("subven\u00adci\u00f3n\u200b"), "subvención");
  assert.equal(normalizeText("\uf0b7 Respuestas incorrectas"), "• Respuestas incorrectas");
  assert.equal(normalizeText("\uf0d8 Puestos\uf020de venta"), "• Puestos de venta");
  assert.equal(normalizeText("particulares: \uf02d\uf02dPor módulos"), "particulares: • Por módulos");
  // Letters of a font with no Unicode map: dropped, never a bullet inside a word.
  assert.equal(normalizeText("El Ayun\ue01bamien\ue01bo de Gines"), "El Ayunamieno de Gines");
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

// ---------------------------------------------------------------------------
// End to end: real PDF bytes through pdf.js (extractPdfPages), so an upgrade of pdfjs-dist that
// changes what the text runs look like fails here. Each page is a content stream; F1 is
// Helvetica (WinAnsi, no embedding), F3 a Type 3 font with no Unicode map, like the 2023 BOP.

function minimalPdf(pages: string[]): ArrayBuffer {
  const objects: string[] = [];
  const add = (body: string) => objects.push(body);
  add(""); // 1: catalog, filled in below
  add(""); // 2: page tree
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"); // 3
  add("<< /Length 40 >>\nstream\n500 0 0 0 400 700 d1 0 0 400 700 re f\nendstream"); // 4: a box glyph
  add("<< /Type /Font /Subtype /Type3 /FontBBox [0 0 500 700] /FontMatrix [0.001 0 0 0.001 0 0] /CharProcs << /g1 4 0 R /g2 4 0 R /g3 4 0 R >> /Encoding << /Type /Encoding /Differences [1 /g1 /g2 /g3] >> /FirstChar 1 /LastChar 3 /Widths [500 500 500] >>"); // 5
  const kids = pages.map((content) => {
    add(`<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`);
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F3 5 0 R >> >> /Contents ${objects.length} 0 R >>`);
    return objects.length;
  });
  objects[0] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;
  let out = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const at = Buffer.byteLength(out, "latin1");
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = Buffer.from(out, "latin1");
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

// A run of Helvetica 11 at (x, y); a, b, c, d as in a text matrix (skew: c; rotation: b, c).
const tj = (text: string, x: number, y: number, m = "1 0 0 1") => `BT /F1 11 Tf ${m} ${x} ${y} Tm (${text}) Tj ET`;

test("PDF: lines in visual order even when the file draws them out of order", async () => {
  const [page] = await extractPdfPages(minimalPdf([[tj("2. Segundo punto", 70, 680), tj("ORDEN DEL DIA", 70, 720), tj("1. Primer punto", 70, 700)].join("\n")]));
  assert.equal(page, "ORDEN DEL DIA\n1. Primer punto\n2. Segundo punto");
});

test("PDF: two runs that touch are one word; runs apart keep their space", async () => {
  // "apro" in Helvetica 11 is 22.011 pt wide: "badas" starts where it ends.
  const [page] = await extractPdfPages(minimalPdf([[tj("apro", 70, 700), tj("badas", 92.011, 700), tj("por", 130, 700), tj("unanimidad", 150, 700)].join("\n")]));
  assert.equal(page, "aprobadas por unanimidad");
});

test("PDF: italic (skewed) text is kept and the rotated validation stamp is dropped", async () => {
  const content = [tj("Informe citado en cursiva", 70, 700, "1 0 0.21 1"), tj("Texto normal", 70, 680), `BT /F1 8 Tf 0 1 -1 0 20 100 Tm (Cod. Validacion: 3FA2PKCY) Tj ET`].join("\n");
  const [page] = await extractPdfPages(minimalPdf([content]));
  assert.equal(page, "Informe citado en cursiva\nTexto normal");
});

test("PDF: a font with no Unicode map gives no text, not control characters", async () => {
  const content = [tj("Pagina 1 de 15", 70, 800), `BT /F3 11 Tf 1 0 0 1 70 700 Tm (\\001\\002\\003\\001\\002\\003\\001\\002) Tj ET`].join("\n");
  const [page] = await extractPdfPages(minimalPdf([content]));
  assert.equal(page, "Pagina 1 de 15");
  assert.doesNotMatch(page, /[\x00-\x08\x0e-\x1f]/);
});

test("PDF: a page with no text (a scan) is empty, and limits cut pages and characters", async () => {
  const pdf = () => minimalPdf([tj("Primera", 70, 700), "", tj("Tercera", 70, 700)]);
  assert.deepEqual(await extractPdfPages(pdf(), { pages: 400 }), ["Primera", "", "Tercera"]);
  assert.deepEqual(await extractPdfPages(pdf(), { pages: 1 }), ["Primera"]);
  assert.equal(await extractPdfText(pdf(), { pages: 400 }), "Primera\n\n\n\nTercera");
  assert.equal(await extractPdfText(pdf(), { pages: 400, chars: 4 }), "Prim");
  // A document with no text at all is "" (the caller then tries OCR).
  assert.equal(await extractPdfText(minimalPdf(["", ""])), "");
});
