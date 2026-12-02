// Regression tests for the second external review of December 2026 (parsing of the economic
// data). Each fixture is the text of an archived document (/archivo/contratos/<id>.pdf) as the
// Worker's own extractPdfText reads it, or as OCR reads a scan; natural persons' names are
// replaced by placeholders, companies and their CIF are kept.
//
//   npm test

import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseNotice } from "../src/contracts";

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
