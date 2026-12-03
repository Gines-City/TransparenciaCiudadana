import { test } from "node:test";
import assert from "node:assert/strict";
import { parseJunta } from "../src/junta";

// Attendance tables and lists from the head of the Junta minutes. Councillors are named; the
// identity-number column carries fake values.
const who = (head: string) =>
  parseJunta(`ACTA\nExpediente nº Órgano Colegiado\nJGL/2024/50 La Junta de Gobierno Local\nTipo Convocatoria: Ordinaria\n${head}\nUna vez verificada por el Secretario la válida constitución del órgano, el Presidente abre sesión,\nA) PARTE RESOLUTIVA\n1.- Aprobación del acta de la sesión anterior\nSe aprueba por unanimidad.\n`, "x", "ACTA JUNTA DE GOBIERNO LOCAL").asistentes.map((a) => [a.nombre, a.asiste, a.motivo ?? null]);

test("«DNI Nombre y Apellidos Asiste» (2021–2022): a whole or partial identity number is never part of the name", () => {
  assert.deepEqual(who("ASISTENCIA A LA SESIÓN\nDNI Nombre y Apellidos Asiste\n12C EVA MARIA MAGDALENO MAYENCO SÍ\n868c RAMÓN PERALÍAS GARCÍA SÍ\n00000000T MIGUEL ANGEL ANTUNEZ MORENO NO"), [
    ["Eva Maria Magdaleno Mayenco", true, null],
    ["Ramón Peralías García", true, null],
    ["Miguel Angel Antunez Moreno", false, null]
  ]);
});

test("«Nº de identificación Nombre y Apellidos Asiste» (2024): the four digits shown go, a note in brackets is the reason", () => {
  assert.deepEqual(who("ASISTENCIA A LA SESIÓN\nNº de identificación Nombre y Apellidos Asiste\n1234 DAVID OSTOS RUIZ SÍ\n5678 RAMÓN CARLOS PERALÍAS GARCÍA (Sale a las 11:02) SÍ"), [
    ["David Ostos Ruiz", true, null],
    ["Ramón Carlos Peralías García", true, "sale a las 11:02"]
  ]);
});

test("«Nombre y Apellidos Tipo de miembro Asiste Observaciones» (2025–2026): the member type goes, the observation is the reason, wrapped cells and a page break inside a row rejoin the name", () => {
  assert.deepEqual(
    who(
      "ASISTENCIA A LA SESIÓN\nNombre y Apellidos Tipo de miembro Asiste Observaciones\nDAVID OSTOS RUIZ Miembro con derecho a voto SÍ\nMANUEL CAMINO GARRIDO Miembro con derecho a voto NO Vacaciones\nMaría de las Mercedes Camino Miembro con derecho a\nSÍ\nVilladiego voto\nRAMÓN CARLOS Miembro con SÍ\nAyuntamiento de Gines\nPlaza de España, 1, Gines. 41960 (Sevilla). Tfno. 954000000. Fax:\nPERALÍAS GARCÍA derecho a voto\nROMUALDO GARRIDO SÁNCHEZ Miembro con derecho a voto SÍ"
    ),
    [
      ["David Ostos Ruiz", true, null],
      ["Manuel Camino Garrido", false, "vacaciones"],
      ["María de las Mercedes Camino Villadiego", true, null],
      ["Ramón Carlos Peralías García", true, null],
      ["Romualdo Garrido Sánchez", true, null]
    ]
  );
});

test("a list of names with no «SÍ» (2021–2023) is those present; «NO ASISTEN:» and «Excusas de asistencia presentadas:» are the absent, with their reason", () => {
  assert.deepEqual(who("ASISTENCIA A LA SESIÓN\nNombre y Apellidos\nDAVID OSTOS RUIZ\nRamón Carlos Peralías García\nNO ASISTEN:\nPablo Luis Rodríguez Sánchez, Vacaciones.\nPilar Ezcurra Atayde.\nAsiste como Secretaria, Dª. María Dolores Camino Peón que actúa por delegación."), [
    ["David Ostos Ruiz", true, null],
    ["Ramón Carlos Peralías García", true, null],
    ["Pablo Luis Rodríguez Sánchez", false, "vacaciones"],
    ["Pilar Ezcurra Atayde", false, null]
  ]);
  assert.deepEqual(who("ASISTENCIA A LA SESIÓN SRES. CONCEJALES Y CONCEJALAS\nMiguel Angel Antunez Moreno\nRomualdo Garrido Sánchez\nExcusas de asistencia presentadas:\n1. David Ostos Ruiz: «baja»\nAsiste como Secretaria la que lo es de la Corporación."), [
    ["Miguel Angel Antunez Moreno", true, null],
    ["Romualdo Garrido Sánchez", true, null],
    ["David Ostos Ruiz", false, "baja"]
  ]);
});

test("2019 prose: the Mayor presiding and the deputy mayors who meet are present; the Secretary and the Comptroller are staff", () => {
  assert.deepEqual(
    who(
      "Presidiendo la sesión el Sr. Alcalde, D. Romualdo Garrido Sánchez,\nsiendo las catorce horas, se reúnen en la Casa Consistorial los Sres. Ttes. de Alcalde, D.\nPatricio Jiménez Ortiz, Dª Eva María Magdaleno Mayenco, Dª María José Posada Vera,\nD. Jorge Luis Mora Palomo y Dª Rocío Hurtado Pavón, para celebrar sesión ordinaria de\nla Junta de Gobierno Local, en primera convocatoria, a la que asiste la Sra. Secretaria\nGeneral, Dª NOMBRE APELLIDO APELLIDO."
    ),
    [
      ["Romualdo Garrido Sánchez", true, null],
      ["Patricio Jiménez Ortiz", true, null],
      ["Eva María Magdaleno Mayenco", true, null],
      ["María José Posada Vera", true, null],
      ["Jorge Luis Mora Palomo", true, null],
      ["Rocío Hurtado Pavón", true, null]
    ]
  );
});

const hours = (head: string) => parseJunta(`ACTA\nExpediente nº Órgano Colegiado\nJGL/2022/50 La Junta de Gobierno Local\n${head}\nA) PARTE RESOLUTIVA\n1.- Aprobación del acta de la sesión anterior\nSe aprueba por unanimidad.\n`, "x", "ACTA JUNTA DE GOBIERNO LOCAL").horario;

test("the session's hours: «hasta 11:59», «14,16 horas hasta las 15,05», the text layer's «14. 15 … 14.3 8», «13:41hasta», and 2019's hours in words", () => {
  assert.deepEqual(hours("Duración: Desde las 11:40 hasta 11:59 horas."), { inicio: "11:40", fin: "11:59" });
  assert.deepEqual(hours("Duración Desde las 14,16 horas hasta las 15,05 horas"), { inicio: "14:16", fin: "15:05" });
  assert.deepEqual(hours("Duración Desde las 14. 15 hasta las 14.3 8 horas"), { inicio: "14:15", fin: "14:38" });
  assert.deepEqual(hours("Duración Desde las 13:41hasta las 14:16 horas"), { inicio: "13:41", fin: "14:16" });
  assert.deepEqual(
    hours("Presidiendo la sesión el Sr. Alcalde, D. Romualdo Garrido Sánchez,\nsiendo las catorce horas y diez minutos, se reúnen en la Casa Consistorial\nY no habiendo más asuntos de que tratar, el Sr. Alcalde levantó la sesión\na las catorce horas y treinta y cinco minutos, extendiéndose la presente acta"),
    { inicio: "14:10", fin: "14:35" }
  );
});
