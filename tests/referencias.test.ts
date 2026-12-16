// What the deterministic parsers take from a document's text (src/extract.ts): case-file and
// resolution numbers, agenda lists, and the checks on the AI's output; plus the award decree and
// the scanned Junta header that had a fixture but no test. Wording from archived documents.
//
//   npm test

import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { companyCif, parseNotice } from "../src/contracts";
import { findReferences, normalizeExpediente, normalizeExtraction, ORDINAL_PREFIX, parseNumberedList, tidyLabel } from "../src/extract";
import { parseJunta } from "../src/junta";

const fixture = (name: string) => readFileSync(`tests/fixtures/${name}.txt`, "utf8");
// As stored (JSON): an item outside any section has no "apartado".
const list = (text: string) => JSON.parse(JSON.stringify([...parseNumberedList(text)]));

// ---------------------------------------------------------------------------
// Resolutions and case files

test("resolutions: every way the e-office and the decrees write their number, as year-number", () => {
  assert.deepEqual(findReferences("Resolución de Alcaldía n.º 3499 /2026, de 3 de diciembre").resoluciones, ["2026-3499"]);
  assert.deepEqual(findReferences("Resolución n.º 2026-3423 y Decreto n.º 3484-2026").resoluciones, ["2026-3423", "2026-3484"]);
  assert.deepEqual(findReferences("Resolución de la Alcaldía-Presidencia núm. 12/2025").resoluciones, ["2025-12"]);
  assert.deepEqual(findReferences("Decreto de Alcaldía número: 0045/2024").resoluciones, ["2024-45"]);
  assert.deepEqual(findReferences("RESOLUCIÓN DE ALCALDÍA Nº 2317/2026").resoluciones, ["2026-2317"]);
});

test("resolutions: a number without its year takes the year of the date that follows it (BOP notices)", () => {
  assert.deepEqual(findReferences("Resolución de Alcaldía n.º 849 de fecha 19 de abril de 2024 del Ayuntamiento de Gines").resoluciones, ["2024-849"]);
  assert.deepEqual(findReferences("Decreto n.º 849, de 19/04/2024, por el que").resoluciones, ["2024-849"]);
  assert.deepEqual(findReferences("por Resolución nº 12 de 2 de enero del 2025").resoluciones, ["2025-12"]);
  // Already written with its year: once, not twice.
  assert.deepEqual(findReferences("Resolución n.º 3499/2026, de 3 de diciembre de 2026").resoluciones, ["2026-3499"]);
  // A number with no date after it is not completed with a guess.
  assert.deepEqual(findReferences("la Resolución n.º 849 del Alcalde").resoluciones, []);
  assert.deepEqual(findReferences("el Real Decreto n.º 1098, de 12 de octubre de 2001").resoluciones, []);
});

test("resolutions: laws and royal decrees cited in the text are not resolutions of the council", () => {
  assert.deepEqual(findReferences("la Ley 7/2021, de 1 de diciembre, y el Real Decreto 550/2022, de 29 de noviembre").resoluciones, []);
  // A decree number with no "n.º" or "número" in front is a citation, not a reference.
  assert.deepEqual(findReferences("según el Decreto 308/2018 de delegación").resoluciones, []);
});

test("case files: «Expediente», «Expte. nº», leading zeros and spaces, each one once", () => {
  assert.deepEqual(findReferences("Expediente 5189/2024. Expte. nº 0045 / 2025 y expediente n.º 5189/2024").expedientes, ["5189/2024", "45/2025"]);
  assert.deepEqual(findReferences("EXPEDIENTE: 8629/2024").expedientes, ["8629/2024"]);
  // Only this century: "12/1999" is a date or a law, not a case file of the e-office.
  assert.deepEqual(findReferences("expediente: 12/1999").expedientes, []);
  assert.equal(normalizeExpediente("EXPTE 0045 / 2025"), "45/2025");
  assert.equal(normalizeExpediente("sin número"), null);
});

// ---------------------------------------------------------------------------
// Agenda lists

const AGENDA = [
  "Ayuntamiento de Gines",
  "ORDEN DEL DÍA",
  "A) PARTE RESOLUTIVA",
  "1. Aprobación del acta de la sesión anterior.",
  "2. Expediente 4521/2026. Modificación de crédito",
  "n.º 12 del presupuesto.",
  "Ayuntamiento de Gines",
  "Calle Conde de Ofalia, 2, Gines. 41960 (Sevilla).",
  "B) ACTIVIDAD DE CONTROL",
  "3. Dar cuenta de decretos.",
  "4. Ruegos y preguntas.",
  "TERCERO.- Que se lleve a cabo la notificación."
].join("\n");

test("agenda: items with their continuation lines and section, past the page footer", () => {
  assert.deepEqual(list(AGENDA), [
    [1, { texto: "Aprobación del acta de la sesión anterior.", apartado: "Parte resolutiva" }],
    [2, { texto: "Expediente 4521/2026. Modificación de crédito n.º 12 del presupuesto.", apartado: "Parte resolutiva" }],
    [3, { texto: "Dar cuenta de decretos.", apartado: "Actividad de control" }],
    [4, { texto: "Ruegos y preguntas.", apartado: "Actividad de control" }]
  ]);
});

test("agenda: the longest numbered run wins, a lone item is no list, a decree clause ends an item", () => {
  assert.deepEqual(list("1. Primero suelto\nTexto\n1. Uno\n2. Dos\n3. Tres"), [
    [1, { texto: "Uno" }],
    [2, { texto: "Dos" }],
    [3, { texto: "Tres" }]
  ]);
  assert.deepEqual(list("1. Solo uno"), []);
  assert.deepEqual(list("1. Aprobar el gasto. TERCERO.- Notificar.\n2. Otro"), [
    [1, { texto: "Aprobar el gasto." }],
    [2, { texto: "Otro" }]
  ]);
});

test("ordinal prefixes come off whole, compounds included", () => {
  const strip = (s: string) => s.replace(ORDINAL_PREFIX, "");
  assert.equal(strip("PRIMERO.- Aprobar el gasto"), "Aprobar el gasto");
  assert.equal(strip("Segundo: Notificar"), "Notificar");
  assert.equal(strip("SÉPTIMO. Dar cuenta"), "Dar cuenta");
  assert.equal(strip("Décimo tercero: Dar traslado"), "Dar traslado"); // was "ercero: Dar traslado"
  assert.equal(strip("DECIMOCUARTO.- Publicar"), "Publicar");
  assert.equal(strip("Undécimo.- Archivar"), "Archivar");
  assert.equal(strip("Aprobar el gasto"), "Aprobar el gasto");
});

// ---------------------------------------------------------------------------
// The AI's output, checked against the source text

test("AI output: data labels tidied, empty values dropped, repeated labels and values merged", () => {
  const out = normalizeExtraction(
    {
      titulo: "convocatoria del pleno.",
      resumen: " Pleno ordinario de diciembre. ",
      datos: [
        { etiqueta: "fechaYHora", valor: "5 de diciembre, 19:00" },
        { etiqueta: "Primera convocatoria", valor: "5 de diciembre, 19:00" },
        { etiqueta: "Lugar", valor: "Salón de plenos" },
        { etiqueta: "lugar", valor: "Casa Consistorial" },
        { etiqueta: "Plazo", valor: "No consta" },
        { etiqueta: "Requisitos", valor: "n/a" }
      ],
      puntos: []
    },
    "texto"
  );
  assert.equal(out?.resumen, "Pleno ordinario de diciembre.");
  assert.equal(out?.titulo, "Convocatoria del pleno");
  assert.deepEqual(out?.detalles.datos, [
    { etiqueta: "Primera convocatoria", valor: "5 de diciembre, 19:00" },
    { etiqueta: "Lugar", valor: "Salón de plenos; Casa Consistorial" }
  ]);
  assert.equal(tidyLabel("FechaYHora_2"), "fecha y hora");
  assert.equal(tidyLabel("plazo_solicitudes"), "plazo solicitudes");
});

test("AI output: items keep the document's own wording and sections; invented case files are dropped", () => {
  const out = normalizeExtraction(
    {
      resumen: "Orden del día del Pleno.",
      datos: [],
      puntos: [
        { numero: 2, texto: "MODIFICACIÓN de credito", expediente: "4521/2026" },
        { numero: 1, texto: "aprobación acta", expediente: "9999/2026" },
        { numero: 1, texto: "repetido" },
        { numero: -1, texto: "negativo" },
        { numero: 3, texto: "" },
        { numero: 4, texto: "Ruegos" }
      ]
    },
    AGENDA
  );
  assert.deepEqual(out?.detalles.puntos, [
    { numero: 1, texto: "Aprobación del acta de la sesión anterior.", apartado: "Parte resolutiva" },
    { numero: 2, texto: "Modificación de crédito n.º 12 del presupuesto.", apartado: "Parte resolutiva", expediente: "4521/2026" },
    { numero: 4, texto: "Ruegos y preguntas.", apartado: "Actividad de control" }
  ]);
});

test("AI output: with no list in the text, the model's items keep their text minus ordinals and case file", () => {
  const out = normalizeExtraction(
    { resumen: "R", datos: [], puntos: [{ numero: 1, texto: "PRIMERO.- aprobar algo", apartado: "Parte resolutiva" }, { numero: 2, texto: "Expediente 12/2026. otra cosa" }] },
    "Expediente 12/2026"
  );
  assert.deepEqual(out?.detalles.puntos, [
    { numero: 1, texto: "Aprobar algo", apartado: "Parte resolutiva" },
    { numero: 2, texto: "Otra cosa", apartado: "Parte resolutiva" }
  ]);
});

test("AI output: no summary, no entry", () => {
  assert.equal(normalizeExtraction({ resumen: "", datos: [], puntos: [] }, ""), null);
  assert.equal(normalizeExtraction({ resumen: "   " }, ""), null);
});

// ---------------------------------------------------------------------------
// Fixtures that had no test

test("award decree 1547/2019: title, company, VAT-exempt total, and the CIF however it is spaced", () => {
  const c = parseNotice(fixture("contrato-decreto-1547-2019"), "https://ayuntamientodegines.sedelectronica.es/preview-document/1547")!;
  assert.equal(c.plantilla, "decreto");
  assert.equal(c.expediente, "1547/2019");
  assert.equal(c.titulo, "Servicio ambulancia para determinados eventos deportivos");
  assert.equal(c.adjudicatario, "Ambulancias Pajares S.L");
  assert.equal(c.importe, 945);
  assert.equal(c.ivaIncluido, true);
  assert.equal(c.año, "2019");
  // "C IF: B - 41666462": the spaced dash used to hide it.
  assert.equal(c.cif, "B41666462");
});

test("CIF: separators as PDFs space them; a person's NIF or NIE is never taken", () => {
  assert.equal(companyCif("B-41666462"), "B41666462");
  assert.equal(companyCif(": B - 41666462 "), "B41666462");
  assert.equal(companyCif("CIF A50878842"), "A50878842");
  assert.equal(companyCif("B.91552471"), "B91552471");
  assert.equal(companyCif("DNI 12345678Z"), null);
  assert.equal(companyCif("NIE X1234567L"), null);
});

test("scanned Junta header (OCR, 30-04-2021): session number and date from its data table", () => {
  const s = parseJunta(fixture("junta-ocr-cabecera-88bb18f7"), "88bb18f7", "ACTA JUNTA GOBIERNO LOCAL 30-04-2021");
  assert.equal(s.numero, "JGL/2021/19");
  assert.equal(s.fecha, "2021-04-30");
});
