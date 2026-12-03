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
import { debtGap } from "../src/annexes";
import { amount, clean, fillFromTitle, parseNotice, withoutTaxId } from "../src/contracts";
import { limitFlag } from "../src/limits";
import { plainOcrText } from "../src/ocr";
import { publicContracts } from "../src/people";
import { awardsOf } from "../src/subvenciones";
import { unitPrices, type Licitacion } from "../src/tenders";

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

test("1806/2019 (scan, OCR): 'IMPORTE 2057.-€' is 2.057 €, not 205 €", () => {
  const c = parseNotice(fixture("contrato-anuncio-1806-2019-ocr"), URL_OF("8fe801d6-33e2-48d7-add8-94260fc3b55e"))!;
  assert.equal(c.expediente, "1806/2019");
  assert.equal(c.importe, 2057); // was published as 205
  assert.equal(c.titulo, "Contrato menor de mantenimiento de persianas mecánicas y eléctricas en diferentes instalaciones municipales");
  assert.equal(c.fecha, "2019-05-22");
  assert.equal(c.cif, null); // a natural person
});

test("2047/2019 (scan, OCR): 'IMPORTE 2528.90 euros' is 2.528,90 €, not 90 €", () => {
  const c = parseNotice(fixture("contrato-anuncio-2047-2019-ocr"), URL_OF("ffa768d2-4b20-418b-8dd8-6a3e344ff298"))!;
  assert.equal(c.expediente, "2047/2019");
  assert.equal(c.importe, 2528.9); // was published as 90
  // The date is on the line after its label.
  assert.equal(c.fecha, "2019-07-29");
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

// --- Companies and natural persons ---------------------------------------------------------

test("an awardee whose notice gives a company's CIF is not hidden as a natural person", async () => {
  // 7181/2024: "Razón Social: MAPFRE VIDA / CIF: A28229599" (no legal form in the name).
  const mapfre = parseNotice(fixture("contrato-anuncio-7181-2024"), URL_OF("f26ab4f3-36d2-43d6-affa-924c94069f90"))!;
  assert.equal(mapfre.adjudicatario, "MAPFRE VIDA");
  assert.equal(mapfre.cif, "A28229599");
  // 2373/2019 (scan, OCR): "VIVENSUR S.L con CIF/DNI B91552471", 17.968,50 €.
  const vivensur = parseNotice(fixture("contrato-anuncio-2373-2019-ocr"), URL_OF("063174ff-ad41-4b83-ae4f-d7ca50382340"))!;
  assert.equal(vivensur.cif, "B91552471");
  assert.equal(vivensur.importe, 17968.5);
  // A self-employed person (no CIF; a NIF is never kept) is still replaced by a code.
  const person = { ...mapfre, id: "p", adjudicatario: "NOMBRE APELLIDO APELLIDO", cif: null };
  const [a, b, c] = await publicContracts([mapfre, vivensur, person], "clave-de-prueba");
  assert.equal(a.adjudicatario, "MAPFRE VIDA");
  assert.ok(!a.personaFisica);
  assert.match(b.adjudicatario!, /^VIVENSUR S\.L/);
  assert.ok(!b.personaFisica);
  assert.match(c.adjudicatario!, /^Adjudicatario [0-9A-Z]{5}$/);
  assert.equal(c.personaFisica, true);
});

test("2373/2019: the name is kept without 'con CIF/DNI B91552471'; the CIF is kept apart", () => {
  const c = parseNotice(fixture("contrato-anuncio-2373-2019-ocr"), URL_OF("063174ff-ad41-4b83-ae4f-d7ca50382340"))!;
  assert.equal(c.adjudicatario, "VIVENSUR S.L");
  assert.equal(c.cif, "B91552471");
  assert.equal(withoutTaxId("ESPUBLICO SERVICIOS PARA LA ADMINISTRACIÓN S.A., con CIF A50878842"), "ESPUBLICO SERVICIOS PARA LA ADMINISTRACIÓN S.A.");
  assert.equal(withoutTaxId("VIVENSUR S.L con CIF/DNI B91552471"), "VIVENSUR S.L");
});

// --- Tenders -------------------------------------------------------------------------------

test("a lot's award is a unit price only against the lot's own budget, when the feed gives it", () => {
  const result = (lote: string, importe: number, presupuestoLote?: number) =>
    ({ lote, loteNombre: null, resultado: "Adjudicado", fecha: null, ofertas: 1, ofertaMenor: null, ofertaMayor: null, adjudicatario: "X, S.L.", nif: null, personaFisica: null, pyme: null, importe, importeConIva: null, ...(presupuestoLote === undefined ? {} : { presupuestoLote }) }) as Licitacion["resultados"][number];
  const tender = (resultados: Licitacion["resultados"]) => ({ id: "t", expediente: "1/2026", titulo: "t", estado: null, codigoEstado: null, tipo: null, procedimiento: null, presupuesto: 606761, presupuestoConIva: null, valorEstimado: null, plazo: null, enlace: null, resultados, actualizado: null }) as Licitacion;
  // 950 € is 0,16 % of the whole tender but 17 % of its 5.500 € lot: a total.
  const [withLot] = unitPrices([tender([result("1", 950, 5500)])]);
  assert.equal(withLot.resultados[0].tipoImporte, "total");
  // Without the lot's budget (read before December 2026), the tender's is used, as before.
  const [withoutLot] = unitPrices([tender([result("1", 950)])]);
  assert.equal(withoutLot.resultados[0].tipoImporte, "precio unitario");
  // 31,80 € against a 9.000 € lot is still a unit price.
  const [unit] = unitPrices([tender([result("2", 31.8, 9000)])]);
  assert.equal(unit.resultados[0].tipoImporte, "precio unitario");
});

// --- Award decrees -------------------------------------------------------------------------

test("4071/2021 (decree): 'Contrato Menor con Ambulancias Pajares' keeps its words, not 'Con Ambulancias…'", () => {
  const c = parseNotice(fixture("contrato-resolucion-4071-2021"), URL_OF("009342c0-cb9f-4894-a5c5-c7657420320c"))!;
  assert.equal(c.titulo, "Contrato Menor con Ambulancias Pajares. Carrera Nocturna");
  assert.equal(c.adjudicatario, "AMBULANCIAS PAJARES, S.L");
  assert.equal(c.cif, "B41666462");
  assert.equal(c.importe, 150);
  assert.equal(c.expediente, "4071/2021");
  // "Adjudicar el contrato menor para sustitución de …" (99a8f7b6): the same.
  const decree = (object: string) =>
    parseNotice(`HA RESUELTO: Primero . Adjudicar el contrato menor ${object} a favor de la entidad Ambulancias Pajares S.L con CIF: B-41666462, por un precio de 290 € al que le corresponde por IVA la cantidad de 0,00 totalizándose el precio de adjudicación del contrato en 290 €.`, URL_OF("x"))!.titulo;
  assert.equal(decree("para sustitución de Electrodos DESA"), "Contrato menor para sustitución de Electrodos DESA");
  // The usual wording still loses the prefix.
  assert.equal(decree("de servicios ambulancia Cabalgata de Reyes 2023"), "Servicios ambulancia Cabalgata de Reyes 2023");
  assert.equal(decree("de Contrato Menor de servicios ambulancia para XV Mercado Medieval"), "Servicios ambulancia para XV Mercado Medieval");
});

// --- Limits --------------------------------------------------------------------------------

test("the limit is 'inferior a': a value equal to it is not a minor contract in any reading", () => {
  const base = parseNotice(fixture("contrato-anuncio-399-19"), URL_OF("7f1e5abd-c0c5-4204-b763-1d4c21ff65d9"))!;
  const at = (importe: number, extra: Partial<typeof base> = {}) => limitFlag({ ...base, importe, ...extra });
  // Services (the notice's own type), amount of unknown VAT.
  assert.match(at(18150, { tipoContrato: "Servicios" }), /is-over/);
  assert.match(at(18149.99, { tipoContrato: "Servicios" }), /is-near/);
  assert.match(at(48400, { tipoContrato: "Obras" }), /is-over/);
  assert.match(at(48399.99, { tipoContrato: "Obras" }), /is-near/);
  // A decree gives the price without VAT: exactly 15.000 € is over; 14.999,99 € is near.
  const decree = { tipoContrato: "Servicios", plantilla: "decreto", ivaIncluido: true, importeConIva: 18150, importeSinIva: 15000 } as const;
  assert.match(at(18150, decree), /is-over/);
  assert.match(at(18150, decree), /igual al límite/);
  assert.match(at(18149.99, { ...decree, importeConIva: 18149.99, importeSinIva: 14999.99 }), /is-near/);
});

// --- Grants --------------------------------------------------------------------------------

test("a call whose awards the BDNS withdrew (after four years) keeps the awards read before", () => {
  const prev = { numero: "123456", fecha: "2021-03-01", titulo: "Ayudas", presupuesto: 30000, tipo: null, concesiones: 12, importeConcedido: 28750.5 };
  // Nothing withdrawn: what the BDNS shows now.
  assert.deepEqual(awardsOf(prev, 13, 29950.5, "2026-12-03"), { concesiones: 13, importeConcedido: 29950.5 });
  assert.deepEqual(awardsOf(undefined, 2, 1000.004, "2026-12-03"), { concesiones: 2, importeConcedido: 1000 });
  // All or some withdrawn: the call is not shown as "ninguna", and the date it happened is kept.
  assert.deepEqual(awardsOf(prev, 0, 0, "2026-12-03"), { concesiones: 12, importeConcedido: 28750.5, concesionesRetiradasEn: "2026-12-03" });
  const later = awardsOf({ ...prev, concesionesRetiradasEn: "2025-04-01" }, 5, 9000, "2026-12-03");
  assert.equal(later.concesionesRetiradasEn, "2025-04-01");
  assert.equal(later.concesiones, 12);
});

// --- Budget annexes ------------------------------------------------------------------------

test("a debt balance at 1 January that doesn't follow the previous annex's 31 December is pointed out", () => {
  // The council's own annexes (instancias/gines/anexos.json, checked against the documents).
  assert.deepEqual(debtGap("2020"), { anterior: "2019", previsto: 1886605.39, inicio: 1881905.72, diferencia: -4699.67 });
  assert.deepEqual(debtGap("2022"), { anterior: "2021", previsto: 2257157.99, inicio: 3140687.98, diferencia: 883529.99 });
  assert.equal(debtGap("2021"), null); // 2.766.037,39 € in both
  assert.equal(debtGap("2019"), null); // no annex for 2018
});

// --- Scanned decree, its date only in the signature stamp ------------------------------------

test("855e69a4: a scanned 2019 decree read by OCR, its file and year from the e-office title", () => {
  // The page is one JPEG; the stamp with "Número: 2019-0614 Fecha: 03/05/2019" sits in form
  // annotations that neither pdf.js nor the OCR of the image reads.
  const c = parseNotice(fixture("contrato-855e69a4-ocr"), URL_OF("855e69a4-77c0-4ff4-8b80-1b7cbae45b56"))!;
  assert.equal(c.titulo, "Ambulancias Pajares para eventos deportivos");
  assert.equal(c.adjudicatario, "Ambulancias Pajares");
  assert.equal(c.cif, "B4104700B");
  assert.equal(c.importe, 742.5);
  assert.equal(c.cifrasNoCuadran, true); // the decree itself gives 742,5 € of VAT on 742,5 €
  assert.equal(c.fecha, null);
  fillFromTitle(c, "Contrato menor servicios ambulancia para eventos deportivos- EXPTE. 2053-2019");
  assert.equal(c.expediente, "2053/2019");
  assert.equal(c.año, "2019");
  // What the notice gives is kept.
  const dated = fillFromTitle({ ...c, expediente: "10/2020", año: "2020" }, "… EXPTE. 2053-2019");
  assert.deepEqual([dated.expediente, dated.año], ["10/2020", "2020"]);
});

test("855e69a4: the OCR's Markdown (bold, headings, fence) is dropped before parsing", () => {
  const md = "```markdown\n# DECRETO\n" + fixture("contrato-855e69a4-ocr")
    .replace("Ambulancias Pajares para eventos deportivos", "**Ambulancias Pajares para eventos deportivos**")
    .replace('"Ambulancias Pajares" con', '**"Ambulancias Pajares"** con')
    .replace("precio de 742,5 €", "precio de **742,5 €**") + "\n```";
  const c = parseNotice(plainOcrText(md), URL_OF("855e69a4-77c0-4ff4-8b80-1b7cbae45b56"))!;
  assert.equal(c.titulo, "Ambulancias Pajares para eventos deportivos");
  assert.equal(c.adjudicatario, "Ambulancias Pajares");
  assert.equal(c.importe, 742.5);
});
