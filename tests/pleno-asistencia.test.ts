// Pleno minutes: who presided, who attended by group, and the hours of the session, in each of
// the templates the minutes have used since 2019. The texts are the minutes' own header lines;
// councillors are named as elected officials, staff by placeholder.
//
//   npm test

import { strict as assert } from "node:assert";
import { test } from "node:test";
import { completeGroups, hoursInWords, parseAttendance, parseSession, type Sesion } from "../src/pleno";

const lines = (s: string) => s.split("\n");

test("2019–2026 template: 'Sr. Alcalde-Presidente, D. …' under 'Presidente:' is the chair", () => {
  const a = parseAttendance(lines(`Presidente:
Sr. Alcalde-Presidente, D. Romualdo Garrido Sánchez,
Concejales/as asistentes del GRUPO PSOE
D. Miguel Ángel Antúnez Moreno.
Concejales/as asistentes del GRUPO POPULAR
D. Manuel Casero Jiménez.
A) PARTE RESOLUTIVA`));
  assert.equal(a.presidente, "Romualdo Garrido Sánchez");
  assert.deepEqual(a.grupos, { PSOE: ["Miguel Ángel Antúnez Moreno"], PP: ["Manuel Casero Jiménez"] });
});

test("a name listed twice in a group (2024-06-28) is one councillor", () => {
  const a = parseAttendance(lines(`Concejales/as asistentes del GRUPO PSOE:
D. Manuel Camino Garrido.
Dª. María Jesús de Los Santos Alonso
Dª. Manuel Camino Garrido
A) PARTE RESOLUTIVA`));
  assert.deepEqual(a.grupos.PSOE, ["Manuel Camino Garrido", "María Jesús de Los Santos Alonso"]);
});

// 2024-11-08: the table without groups; labels and names on separate lines; remarks after names.
const TABLE = `DATOS DE CELEBRACIÓN DE LA SESIÓN
Tipo Convocatoria:
Extraordinaria urgente
Fecha:
8 de noviembre de 2024
Presidida por:
ROMUALDO GARRIDO SÁNCHEZ
Secretaria:
NOMBRE APELLIDO APELLIDO
ASISTENCIA A LA SESIÓN
Nombre y Apellidos Asiste
ALEJANDRO BAEZA SERRANO SÍ
Alejandra Gálvez Rodríguez SÍ
Antonio Lara Falcón. No se incorpora hasta las 9,13 h. SÍ
David Ostos Ruiz NO
NOMBRE APELLIDO APELLIDO SÍ
OTRO NOMBRE APELLIDO SÍ
RAFAEL GONZÁLEZ VELA. Se pierde su imagen en ocasiones y finalmente abandona SÍ
el pleno a las 9,58.
ROMUALDO GARRIDO SÁNCHEZ SÍ
Una vez verificada por la Secretaria la válida constitución del órgano, el Presidente abre sesión,
A) PARTE RESOLUTIVA`;

test("2024 table without groups: chair and secretary left out, remarks cut, absences kept", () => {
  const a = parseAttendance(lines(TABLE));
  assert.equal(a.presidente, "Romualdo Garrido Sánchez");
  assert.deepEqual(a.grupos, {});
  assert.deepEqual(a.sinGrupo, ["Alejandro Baeza Serrano", "Alejandra Gálvez Rodríguez", "Antonio Lara Falcón", "Otro Nombre Apellido", "Rafael González Vela"]);
  assert.deepEqual(a.ausentes, [{ concejal: "David Ostos Ruiz", grupo: null }]);
});

test("completeGroups: groups from the nearest minutes of the same term; staff dropped; nothing guessed", () => {
  const base = (id: string, fecha: string, tipo: Sesion["tipo"], grupos: Record<string, string[]>): Sesion => ({
    id, fecha, tipo, grupos, numero: null, horario: null, asistencia: null, ausentes: [], presidente: null, puntos: [], intervenciones: []
  });
  const constitution = base("c", "2023-06-17", "constitutiva", {});
  // Another term: a namesake there must not count.
  const before = base("b", "2023-03-27", "ordinaria", { Cs: ["Alejandro Baeza Serrano"] });
  const near = base("n", "2024-09-27", "ordinaria", {
    Vox: ["Alejandro Baeza Serrano"],
    IU: ["Alejandra Gálvez Rodríguez"],
    PSOE: ["Antonio Lara Falcón", "David Ostos Ruiz", "María Mercedes Camino Villadiego"],
    PP: ["Rafael González Vela"]
  });
  const table = { ...base("t", "2024-11-08", "urgente", {}), ...parseAttendance(lines(TABLE)) };
  table.sinGrupo!.push("María de las Mercedes Camino Villadiego");
  completeGroups([constitution, before, near, table]);
  assert.deepEqual(table.grupos, {
    Vox: ["Alejandro Baeza Serrano"],
    IU: ["Alejandra Gálvez Rodríguez"],
    PSOE: ["Antonio Lara Falcón", "María de las Mercedes Camino Villadiego"],
    PP: ["Rafael González Vela"]
  });
  assert.equal(table.gruposDeducidos, true);
  assert.equal(table.sinGrupo, undefined, "'Otro Nombre Apellido' is in no other minutes: staff, not a councillor");
  assert.deepEqual(table.ausentes, [{ concejal: "David Ostos Ruiz", grupo: "PSOE" }]);
});

test("hours written in words, at the opening and at the close", () => {
  const cases: [string, { inicio: string; fin: string } | null][] = [
    ["siendo las doce horas y cuarenta minutos, del día cinco de febrero … levantó la sesión siendo las quince horas y ocho minutos, extendiéndose", { inicio: "12:40", fin: "15:08" }],
    ["siendo las trece horas, del día uno de julio … se levanta la sesión por la Presidencia siendo las 13:2 1 horas, redactándose", { inicio: "13:00", fin: "13:21" }],
    ["siendo las nueve horas y tre s minutos, … se levanta la sesión por la Presidencia siendo las 9 : 16 horas, redactándose", { inicio: "9:03", fin: "9:16" }],
    ["siendo las o nce horas, … se levanta la sesión por la Presidencia siendo las 1 2 : 22 horas, redactándose", { inicio: "11:00", fin: "12:22" }],
    ["siendo las 9 horas y 39 minutos del día quince … levanta la sesión a las nueve horas y cincuenta minutos, de lo que doy fe", { inicio: "9:39", fin: "9:50" }],
    ["siendo las trece horas y cinco minutos, … levantó la sesión siendo las catorce horas cincuenta y siete , extendiéndose", { inicio: "13:05", fin: "14:57" }],
    ["siendo las trece horas y diez minutos, … levantó la sesión siendo las quince horas y cuarenta y séis minutos, extendiéndose", { inicio: "13:10", fin: "15:46" }],
    ["siendo las doce horas y treinta y cinco minutos, … levantó la sesión siendo las trece horas cincuenta y cinco minutos, extendiéndose", { inicio: "12:35", fin: "13:55" }],
    ["siendo las doce horas y cuarenta y siete minutos, … levantó la sesión siendo las catorce horas y cincuenta y un minuto, extendiéndose", { inicio: "12:47", fin: "14:51" }],
    // Typos that are not numbers: no hours rather than wrong ones.
    ["siendo las nueve horas y quince minutos, … levantó la sesión siendo las nueve horas cincuenta y cincuenta minutos , extendiéndose", null],
    ["siendo las trece horas y treinta y nueve minutos , … levantó la sesión siendo las catorce horas cuarentaenta y nueve , extendiéndose", null],
    // A close before the opening is a misreading.
    ["siendo las doce horas, … levantó la sesión siendo las once horas, extendiéndose", null]
  ];
  for (const [text, want] of cases) assert.deepEqual(hoursInWords(text), want, text);
});

test("a whole session: the chair, the hours and the attendance count from the header", () => {
  const s = parseSession(
    `ACTA DE LA SESIÓN ORDINARIA DEL AYUNTAMIENTO PLENO, CELEBRADA EL DÍA 5 DE FEBRERO DE 2021
En la sala virtual de la sede electrónica del Ayuntamiento de Gines, siendo las
doce horas y cuarenta minutos, del día cinco de febrero de dos mil veintiuno, previa citación, se
reunió el Pleno del Ayuntamiento, en sesión ordinaria en primera convocatoria.
Presidente:
Sr. Alcalde-Presidente, D. Romualdo Garrido Sánchez,
Concejales/as asistentes del GRUPO PSOE
D. Miguel Ángel Antúnez Moreno.
A) PARTE RESOLUTIVA
1.- APROBACIÓN DEL ACTA.
Y no habiendo más asuntos de que tratar, el Sr. Alcalde levantó la sesión siendo las quince horas y
ocho minutos, extendiéndose la presente acta que como Secretario certifico.`,
    "test",
    "ACTA PLENO 5 DE FEBRERO DE 2021"
  );
  assert.equal(s.presidente, "Romualdo Garrido Sánchez");
  assert.deepEqual(s.horario, { inicio: "12:40", fin: "15:08" });
  assert.equal(s.fecha, "2021-02-05");
});
