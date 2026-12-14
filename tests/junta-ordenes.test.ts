import { test } from "node:test";
import assert from "node:assert/strict";
import { agendaOf, isJuntaAgenda, isRoutine, parseOrden, pendingAgendas } from "../src/juntaOrdenes";

// As the PDF text extraction gives it (JGL/2025/42, shortened; the private name is made up).
const AGENDA = `ANUNCIO
Expediente nº Órgano Colegiado
JGL/2025/42 La Junta de Gobierno Local
DATOS DE LA CONVOCATORIA
Tipo Convocatoria: Ordinaria
Fecha y hora:
1ª convocatoria: 19 de septiembre de 2025 a las 14:00
2ª convocatoria: 19 de septiembre de 2025 a las 15:00
Lugar: CALLE CONDE DE OFALIA 2
ASUNTOS DE LA CONVOCATORIA
A) APROBACIÓN ACTA SESION ANTERIOR
1. Aprobación del acta de la sesión anterior
B) ACUERDOS A ADOPTAR
2. Expediente 1871/2025. Aprobación inicial de Estudio de Detalle en la calle La Era n.º 20.
3. Expediente 8954/2024. Aprobación certificación nº 6 de Reforma del patio de la Hacienda El
Santo Ángel.
4. Expediente 7285/2021. Licencia obra mayor en la avda de Europa nº 55, a D. Pedro
Ejemplo Inventado
Ayuntamiento de Gines
Calle Conde de Ofalia, 2, Gines. 41960 (Sevilla). Tfno. 954717216. Fax: 954715402

5. Expediente 1351/2026. Licencia urbanística para adecuación de local a vivienda en c/ La Era, n.º
4.
6. Expediente 2541/2021. Adquisición vehículo emergencias para Protección Civil del
Ayuntamiento de Gines
C) ASUNTOS URGENTES
DOCUMENTO FIRMADO ELECTRÓNICAMENTE
Ayuntamiento de Gines
Calle Conde de Ofalia, 2, Gines. 41960 (Sevilla). Tfno. 954717216. Fax: 954715402`;

// The 2023 layout: "Tipo Ordinaria Convocatoria", no "No hay asuntos" sections.
const OLD = `ANUNCIO
Expediente nº: Órgano Colegiado:
JGL/2023/19 La Junta de Gobierno Local
DATOS DE LA CONVOCATORIA
Tipo Extraordinaria urgente
Convocatoria
Fecha y hora 1ª convocatoria: 4 de abril de 2023 a las 9:30
ASUNTOS DE LA CONVOCATORIA
A) Parte resolutiva
1. Ratificación del carácter urgente de la sesión.
2. Expediente 918/2023. Programa de ayudas de emergencia social (P.A.E.S) PLAN
ACTUA 2022/2023
3. Inclusión por razones de urgencia de asuntos no comprendidos en el orden del día`;

test("an agenda: number, date and time of the first call, type, and its items with their case file", () => {
  assert.ok(isJuntaAgenda(AGENDA));
  const o = parseOrden(AGENDA, "id", "https://sede/preview-document/id");
  assert.equal(o.numero, "JGL/2025/42");
  assert.equal(o.fecha, "2025-09-19");
  assert.equal(o.hora, "14:00");
  assert.equal(o.tipo, "ordinaria");
  assert.deepEqual(o.puntos.map((p) => p.numero), ["1", "2", "3", "4", "5", "6"]);
  assert.deepEqual(o.puntos[2], { numero: "3", titulo: "Aprobación certificación nº 6 de Reforma del patio de la Hacienda El Santo Ángel.", seccion: "Acuerdos a adoptar", expediente: "8954/2024" });
  assert.equal(o.puntos[0].seccion, "Aprobación acta sesion anterior");
});

test("private names are masked, and page furniture is dropped but not the item text that looks like it", () => {
  const o = parseOrden(AGENDA, "id", "x");
  assert.equal(o.puntos[3].titulo, "Licencia obra mayor en la avda de Europa nº 55, a [nombre]");
  assert.ok(!JSON.stringify(o).includes("Inventado"));
  // A bare number on its own line ends the item before ("n.º / 4.").
  assert.equal(o.puntos[4].titulo, "Licencia urbanística para adecuación de local a vivienda en c/ La Era, n.º 4.");
  assert.equal(o.puntos[5].titulo, "Adquisición vehículo emergencias para Protección Civil del Ayuntamiento de Gines");
});

test("the 2023 layout, and standing items", () => {
  const o = parseOrden(OLD, "id", "x");
  assert.equal(o.tipo, "extraordinaria urgente");
  assert.equal(o.fecha, "2023-04-04");
  assert.equal(o.hora, "09:30");
  assert.equal(o.puntos[1].titulo, "Programa de ayudas de emergencia social (P.A.E.S) PLAN ACTUA 2022/2023");
  assert.deepEqual(o.puntos.map(isRoutine), [true, false, true]);
});

test("pending agendas: those without minutes yet, matched by number or date, newest first and not too old", () => {
  const a = (numero: string | null, fecha: string) => ({ id: fecha, version: 1, enlace: "", numero, fecha, hora: null, tipo: null, puntos: [] });
  const ordenes = [a("JGL/2026/50", "2026-10-30"), a("JGL/2026/57", "2026-12-04"), a("JGL/2026/58", "2026-12-10"), a(null, "2026-11-20"), a("JGL/2026/1", "2026-01-09")];
  const sessions = [{ numero: "JGL/2026/50", fecha: "2026-10-30" }, { numero: null, fecha: "2026-11-20" }, { numero: "JGL/2026/57", fecha: "2026-12-05" }];
  assert.deepEqual(pendingAgendas(ordenes, sessions, "2026-12-14").map((o) => o.numero), ["JGL/2026/58"]);
  assert.equal(agendaOf(ordenes, sessions[2])?.fecha, "2026-12-04");
});
