// Regression tests for the second external review of December 2026 (parsing of the economic
// data). Each fixture is the text of an archived document (/archivo/contratos/<id>.pdf) as the
// Worker's own extractPdfText reads it, or as OCR reads a scan; natural persons' names are
// replaced by placeholders, companies and their CIF are kept.
//
//   npm test

import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { vatOf } from "../src/contractChecks";
import { amount, clean, parseNotice } from "../src/contracts";
import { limitFlag } from "../src/limits";

// Run from the repository root (npm test bundles this file into .replicar/).
const fixture = (name: string) => readFileSync(`tests/fixtures/${name}.txt`, "utf8");
const URL_OF = (id: string) => `https://ayuntamientodegines.sedelectronica.es/preview-document/${id}`;

// --- Footer noise ------------------------------------------------------------------------

test("10055/2026: 'Ayuntamiento de Gines' inside the object is kept; the footer line is not", () => {
  const c = parseNotice(fixture("contrato-anuncio-10055-2026"), URL_OF("c78a1e95-a1fc-43e3-a843-0aeba373da43"))!;
  assert.equal(
    c.titulo,
    "prestación de los servicios artísticos y musicales del grupo BENDITA, mediante la realización de una actuación musical en directo, organizada por la Delegación de Cultura del Ayuntamiento de Gines, con motivo de la conmemoración del Día de la Constitución Española"
  );
  // The footer ("Ayuntamiento de Gines" and the address, after the representative) is not read
  // into the last field.
  assert.equal(c.adjudicatario, "RIVERA & GARCÍA MULTIGESTIÓN, S.L");
  assert.equal(c.cif, "B21601430");
  // The 2020 template has no amount: none is invented.
  assert.equal(c.importe, null);
  assert.equal(c.expediente, "10055/2026");
  assert.equal(c.fecha, "2026-12-01");
  assert.equal(c.plantilla, "2020");
  assert.equal(c.tipoContrato, "Servicios");
  assert.equal(c.cpv, "92312100-2");
});

// --- Long fields ---------------------------------------------------------------------------

test("a field cut at its limit ends at a whole word with '…'; one within the limit is untouched", () => {
  const long = "El presente contrato tiene por objeto el suministro de material de fontanería ".repeat(5).trim();
  const cut = clean(long)!;
  assert.ok(cut.length <= 300);
  assert.ok(cut.endsWith("…"));
  assert.ok(long.startsWith(cut.slice(0, -1)));
  assert.match(cut, /\p{L}…$/u); // not "fontanería …" nor "fon…"
  const exact = "x".repeat(300);
  assert.equal(clean(exact), exact);
  // The CPV is only read for its code: cut as is, without a mark.
  assert.equal(clean("92300000-4 Servicios de entretenimiento", 20, false), "92300000-4 Servicios");
});

// --- Amounts -------------------------------------------------------------------------------

test("399/19: 'IMPORTE 17521,85' (no thousands dot, no €) is 17.521,85 €, not 175 €", () => {
  const c = parseNotice(fixture("contrato-anuncio-399-19"), URL_OF("7f1e5abd-c0c5-4204-b763-1d4c21ff65d9"))!;
  assert.equal(c.expediente, "399/19");
  assert.equal(c.importe, 17521.85); // was published as 175
  assert.equal(c.adjudicatario, "JARDINES DE ICARIA, CULTURA INTEGRAL DEL JARDIN, S.L");
  assert.equal(c.fecha, "2019-02-08");
  assert.equal(vatOf(c).ivaIncluido, null); // the notice doesn't say
  // A service between 15.000 € and 18.150 €: within the limit only if VAT is included.
  assert.match(limitFlag(c), /Si el importe incluye el IVA, está dentro del límite/);
});

test("417/19: 'IMPORTE 5017,02' is 5.017,02 €, not 501 €", () => {
  const c = parseNotice(fixture("contrato-anuncio-417-19"), URL_OF("9cd700b5-10ab-4639-8d48-2aa42ad54f23"))!;
  assert.equal(c.importe, 5017.02); // was published as 501
  assert.equal(c.adjudicatario, "FURGONETAS DEMETRIO, S.L");
});

test("amount(): numbers are read whole, in the Spanish and the dot-decimal forms", () => {
  const cases: [string, number | null][] = [
    ["18.150,00 €", 18150],
    ["605,54€", 605.54],
    ["17521,85", 17521.85],
    ["15 000 €", 15000],
    ["1.234 €", 1234],
    ["1.234.567,89 €", 1234567.89],
    ["1500.50 €", 1500.5], // was 50
    ["1.50 €", 1.5],
    ["3.348 euros", 3348],
    ["12,5 EUR", 12.5],
    ["sin importe", null]
  ];
  for (const [text, expected] of cases) assert.equal(amount(text), expected, text);
});
