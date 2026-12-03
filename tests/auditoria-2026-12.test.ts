// Regression tests for the problems found by the external data audit of December 2026. The
// fixtures are the documents it named: texts of archived notices (tests/fixtures, read with the
// Worker's own extractPdfText; natural persons' names and NIF replaced by placeholders) and
// OCR'd Junta minutes (trimmed, ID-number fragments removed).
//
//   npm test

import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkContracts, tipoInferido, vatOf } from "../src/contractChecks";
import { companyCif, parseNotice, withoutMarginNoise } from "../src/contracts";
import type { MinorContract } from "../src/fiestas";
import { parseJunta, sessionDateIssues } from "../src/junta";
import { limitFlag } from "../src/limits";
import { sameMatterElsewhere } from "../src/plenoPages";
import type { SesionPublicada } from "../src/plenoSync";
import { licitaciones, unitPrices, type Licitacion } from "../src/tenders";

// Run from the repository root (npm test bundles this file into .replicar/).
const fixture = (name: string) => readFileSync(`tests/fixtures/${name}.txt`, "utf8");
const URL_OF = (id: string) => `https://ayuntamientodegines.sedelectronica.es/preview-document/${id}`;

// --- 1. VAT -----------------------------------------------------------------------------

test("1. 2018–2020 notice: one IMPORTE, VAT not stated → ivaIncluido unknown, figure kept", () => {
  const c = parseNotice(fixture("contrato-anuncio-416-19"), URL_OF("4c5b5650-5834-47fd-88f9-d01a716fb340"))!;
  assert.equal(c.expediente, "416/19");
  assert.equal(c.importe, 18150);
  assert.equal(c.ivaIncluido, undefined);
  const v = vatOf(c);
  assert.deepEqual(v, { ivaIncluido: null, importeSinIva: null, importeConIva: null, importeOrigen: "anuncio: «IMPORTE», sin decir si incluye el IVA" });
  // 18.150 € = 15.000 € + 21 %. With VAT included its price is exactly 15.000 €, which is not
  // "inferior" to the services limit (Ley 9/2017, art. 118): over it in any reading of the VAT
  // (revised in the second review of December 2026; it was shown as within the limit if VAT was
  // included). The notice doesn't give its type, so it is only fine if it were works.
  assert.match(limitFlag(c), /si es un servicio o un suministro, lo supera/);
});

test("1. works notice 92/2020 (48.395 €): within the works limit only if VAT is included", () => {
  const c = parseNotice(fixture("contrato-anuncio-92-2020"), URL_OF("327fbc7d-22cc-47af-9e1b-246089e1cdd2"))!;
  assert.equal(c.importe, 48395);
  assert.equal(c.adjudicatario, "FPB 2015 S.L");
  assert.equal(tipoInferido(c), "Obras");
  assert.match(limitFlag(c), /dentro del límite de un contrato menor de obras/);
});

test("1. decree: price, VAT and total kept apart; the correction ('debe decir') wins", () => {
  const c = parseNotice(fixture("contrato-decreto-5520-2024"), URL_OF("0f938be1-61b4-4652-a09c-ba596dd1b76e"))!;
  assert.equal(c.plantilla, "decreto");
  assert.equal(c.importe, 3348);
  assert.equal(c.importeConIva, 3348);
  assert.equal(c.importeSinIva, 2766.94);
  assert.equal(c.ivaIncluido, true);
  assert.equal(c.cifrasNoCuadran, undefined);
  assert.equal(c.cif, null); // a natural person: their NIF is never kept
});

test("1. decree whose own figures don't add up (3125/2023: 2.900 + 609,01 ≠ 2.421,51) is flagged, total kept", () => {
  const c = parseNotice(fixture("contrato-decreto-3125-2023"), URL_OF("58f955c9-97c6-45c0-ab7f-dcb2714938a7"))!;
  assert.equal(c.importe, 2421.51);
  assert.equal(c.importeSinIva, 2900);
  assert.equal(c.cifrasNoCuadran, true);
  assert.equal(c.cif, "B42845172");
  assert.ok(checkContracts([c])[0].avisos?.includes("cifras-no-cuadran"));
});

test("1. VAT-exempt decree (3023/2021): price = total", () => {
  const c = parseNotice(fixture("contrato-resolucion-3023-2021"), URL_OF("a1305f34-6a1a-4dd9-b50c-fd8930f45c44"))!;
  assert.equal(c.importe, 320);
  assert.equal(c.importeSinIva, 320);
  assert.equal(c.cifrasNoCuadran, undefined);
});

// --- 2–4. Junta de Gobierno ---------------------------------------------------------------

test("2. JGL/2021/29 (OCR): the session date is the header's, not a date the minutes cite", () => {
  const s = parseJunta(fixture("junta-ocr-JGL-2021-29"), "f9246e5e-ab8e-4c03-9a42-4556322612b9", "ACTA DE JUNTA DE GOBIERNO LOCAL 2 DE JULIO DE 2021. PORTAL DE TRANSPARENCIA.");
  assert.equal(s.fecha, "2021-07-02"); // was 2020-02-26
  assert.equal(s.numero, "JGL/2021/29");
  assert.notEqual(s.presidente, "Secretario"); // the next label, read as the chair
  assert.deepEqual(sessionDateIssues({ ...s, titulo: "ACTA DE JUNTA DE GOBIERNO LOCAL 2 DE JULIO DE 2021" }), []);
});

test("2. JGL/2021/52 (OCR): 'celebrada el día 26 de noviembre' is the previous session", () => {
  const s = parseJunta(fixture("junta-ocr-cabecera-929e1dbc"), "929e1dbc", "[ACTA JUNTA GOBIERNO LOCAL DIA 03-12-2021]_C");
  assert.equal(s.fecha, "2021-12-03"); // was 2021-11-26
});

test("2. the date check flags number/date/title disagreements, and not a January session of the old series", () => {
  const base = { puntos: [] };
  assert.deepEqual(sessionDateIssues({ ...base, fecha: "2020-02-26", numero: "JGL/2021/29", titulo: "ACTA … 2 DE JULIO DE 2021" }), [
    "el título de la sede dice 2021-07-02 y la fecha leída es 2020-02-26",
    "el número JGL/2021/29 es de 2021 y la fecha es 2020-02-26"
  ]);
  assert.deepEqual(sessionDateIssues({ ...base, fecha: "2026-01-02", numero: "JGL/2025/58", titulo: "ACTA DE JUNTA DE GOBIERNO 2 DE ENERO DE 2026_C" }), []);
});

test("3. JGL/2021/29: 3978/2021 belongs to 6.2 (lease), not to 6.1 (debt recognition)", () => {
  const s = parseJunta(fixture("junta-ocr-JGL-2021-29"), "f9246e5e-ab8e-4c03-9a42-4556322612b9", "ACTA DE JUNTA DE GOBIERNO LOCAL 2 DE JULIO DE 2021.");
  const item = (n: string) => s.puntos.find((p) => p.numero === n)!;
  assert.deepEqual(item("6.1").expedientes, []); // was ["3978/2021"]
  assert.deepEqual(item("6.2").expedientes, ["3978/2021"]);
  assert.equal(item("6.2").importe, 58080);
});

// --- 5. Duplicates and file numbers -------------------------------------------------------

const row = (o: Partial<MinorContract> & { id: string }): MinorContract => ({ expediente: null, titulo: "x", unidad: null, adjudicatario: null, importe: null, fecha: null, url: URL_OF(o.id), ...o });

test("5. a notice published twice (1534/2019) is marked and the copy kept is stable", () => {
  const a = row({ id: "65264f09", expediente: "1534/2019", titulo: "contrato menor de suministro", adjudicatario: "EMPRESA, S.L", importe: 21175, fecha: "2019-03-28", plantilla: "2018" });
  const b = { ...a, id: "5b8d61ee" };
  const out = checkContracts([a, b]);
  assert.equal(out.find((c) => c.id === "65264f09")!.duplicadoDe, "5b8d61ee");
  assert.equal(out.find((c) => c.id === "5b8d61ee")!.duplicadoDe, undefined);
  assert.equal(checkContracts([b, a]).find((c) => c.id === "65264f09")!.duplicadoDe, "5b8d61ee");
});

test("5. an award notice and its decree (5520/2024, 1547/2019) are one contract", () => {
  const notice = row({ id: "d547314a", expediente: "5520/2024", titulo: "Contrato menor de suministro para equipar", adjudicatario: "Adjudicatario EE0ES", fecha: "2024-09-18", plantilla: "2020" });
  const decree = row({ id: "0f938be1", expediente: "5520/2024", titulo: "Suministro para equipar el nuevoedificio", adjudicatario: "Adjudicatario EE0ES", importe: 3348, plantilla: "decreto" });
  const out = checkContracts([notice, decree]);
  assert.equal(out.find((c) => c.id === "d547314a")!.duplicadoDe, "0f938be1");
  assert.ok(!out.some((c) => c.avisos?.includes("expediente-repetido")));
});

test("5. one file number on two different contracts (4527/2019) is marked on both, not merged", () => {
  const a = row({ id: "fa4be250", expediente: "4527/2019", titulo: "mobiliario urbano Plaza de España", adjudicatario: "PROMACON 2017, S.L", importe: 18105.23, fecha: "2019-10-31", plantilla: "2018" });
  const b = row({ id: "6b7eeb1e", expediente: "4527/2019", titulo: "repuestos de vehículos", adjudicatario: "Adjudicatario 2FCB7", importe: 8000, fecha: "2019-10-14", plantilla: "2018" });
  const out = checkContracts([a, b]);
  assert.ok(out.every((c) => c.avisos?.includes("expediente-repetido") && !c.duplicadoDe));
});

test("5. two monthly services of one file and awardee stay two contracts", () => {
  const a = row({ id: "a", expediente: "1258/2020", titulo: "baldeo mes de abril", adjudicatario: "CONLIMA S.L", importe: 10587.5, plantilla: "2018" });
  const b = row({ id: "b", expediente: "1258/2020", titulo: "baldeo mes de mayo", adjudicatario: "CONLIMA S.L", importe: 10587.5, plantilla: "2018" });
  assert.ok(checkContracts([a, b]).every((c) => !c.duplicadoDe));
});

test("5. a file number later than the award date (1884/2019 on 2018-10-26) is marked, not changed", () => {
  const [c] = checkContracts([row({ id: "x", expediente: "1884/2019", fecha: "2018-10-26", titulo: "gestor documental", importe: 16293.36 })]);
  assert.ok(c.avisos?.includes("expediente-posterior"));
  assert.equal(c.fecha, "2018-10-26");
  assert.ok(!checkContracts([row({ id: "y", expediente: "836/19", fecha: "2019-03-07", titulo: "plantas" })])[0].avisos);
});

// --- 7. Company tax ids --------------------------------------------------------------------

test("7. a company's CIF is kept; a natural person's NIF or NIE never is", () => {
  assert.equal(companyCif("ESPUBLICO SERVICIOS PARA LA ADMINISTRACIÓN S.A., con CIF A50878842"), "A50878842");
  assert.equal(companyCif("CIF: B-41666462"), "B41666462");
  assert.equal(companyCif("NIF 12345678Z"), null);
  assert.equal(companyCif("NIE X1234567L"), null);
});

// --- 8. OCR margin noise -------------------------------------------------------------------

test("8. the stray 'tica' from the margin is removed, real words are not", () => {
  assert.equal(withoutMarginNoise("ASFALTADO EN ZONAS DE APARCAMIENTOS Y tica CALLES"), "ASFALTADO EN ZONAS DE APARCAMIENTOS Y CALLES");
  assert.equal(withoutMarginNoise("CONTRATO MENOR AMBULANCIAS tica"), "CONTRATO MENOR AMBULANCIAS");
  assert.equal(withoutMarginNoise("Ética y Política informática"), "Ética y Política informática");
  const [c] = checkContracts([row({ id: "z", titulo: "Contrato menor tica" })]);
  assert.equal(c.titulo, "Contrato menor");
  assert.ok(c.avisos?.includes("titulo-incompleto"));
});

// --- 9. Contract type ----------------------------------------------------------------------

test("9. the type is inferred from the title only when the notice has none, and only if unambiguous", () => {
  assert.equal(tipoInferido(row({ id: "a", titulo: "SUMINISTRO Y SERVICIO DE MANTENIMIENTO DE FOTOCOPIADORAS" })), null); // two kinds: not guessed
  assert.equal(tipoInferido(row({ id: "b", titulo: "OBRAS DE PAVIMENTACIÓN EN CALLE REAL" })), "Obras");
  assert.equal(tipoInferido(row({ id: "c", titulo: "SUMINISTRO DE PRODUCTOS DE LIMPIEZA" })), "Suministros");
  assert.equal(tipoInferido(row({ id: "d", titulo: "Servicio ambulancia para determinados eventos deportivos" })), "Servicios");
  assert.equal(tipoInferido(row({ id: "e", titulo: "x", tipoContrato: "Servicios" })), null);
});

// --- 11. Pleno -----------------------------------------------------------------------------

test("11. the same numbered matter in two sessions is pointed out on both", () => {
  const p = (numero: string, titulo: string) => ({ numero, titulo }) as unknown as SesionPublicada["puntos"][number];
  const feb = { id: "f1a8976a", fecha: "2021-02-05", puntos: [p("7", "RECONOCIMIENTO EXTRAJUDICIAL DE CRÉDITO N.º 1/2021.")] } as unknown as SesionPublicada;
  const mar = { id: "0fce3365", fecha: "2021-03-31", puntos: [p("8", "APROBACIÓN, SI PROCEDE, DEL RECONOCIMIENTO EXTRAJUDICIAL DE CRÉDITO 1/2021."), p("9", "MOCIÓN 1/2021")] } as unknown as SesionPublicada;
  assert.deepEqual(sameMatterElsewhere(feb, feb.puntos[0], [feb, mar]).map((x) => x.s.id), ["0fce3365"]);
  assert.deepEqual(sameMatterElsewhere(mar, mar.puntos[0], [feb, mar]).map((x) => x.s.id), ["f1a8976a"]);
  assert.deepEqual(sameMatterElsewhere(mar, mar.puntos[1], [feb, mar]), []);
});

// --- 12. Tenders ---------------------------------------------------------------------------

test("12. 6485/2024: lot awards of 31,80 € and 23,30 € are unit prices, out of totals", () => {
  const l = licitaciones.find((x) => x.expediente === "6485/2024")!;
  const byLot = Object.fromEntries(l.resultados.map((r) => [r.lote, r.tipoImporte]));
  assert.equal(byLot["2"], "precio unitario");
  assert.equal(byLot["3"], "precio unitario");
  const big = unitPrices([{ ...l, resultados: [{ ...l.resultados[1], importe: 30000 }] } as Licitacion])[0];
  assert.equal(big.resultados[0].tipoImporte, "total");
});
