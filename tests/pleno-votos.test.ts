// Pleno votes, read from the vote statement of each item ("se pasa al turno de votación, con la
// asistencia de … y con el voto a favor de … PSOE (13) …, la abstención de …, con el quórum de …,
// la propuesta se declara aprobada …"), never from what the item quotes or adopts. Fixture:
// tests/fixtures/pleno-votaciones.txt, the vote passages of real minutes (councillors named, as
// elected officials; private persons replaced by NOMBRE APELLIDO APELLIDO).
//
//   npm test

import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { decidingVote, parseSession, voteStatements, type Voto } from "../src/pleno";

const sections = new Map<string, string>();
for (const part of readFileSync("tests/fixtures/pleno-votaciones.txt", "utf8").split(/^### /m).slice(1)) {
  const [head, ...body] = part.split("\n");
  sections.set(head.split(" | ")[0], body.join("\n"));
}
const body = (key: string) => {
  const b = sections.get(key);
  assert.ok(b, `fixture section ${key}`);
  return b;
};
const decide = (key: string, aboutUrgency = false) => decidingVote(voteStatements(body(key)), aboutUrgency);
const seats = (list: Voto[]) => Object.fromEntries(list.map((v) => [v.grupo, v.concejales]));

test("2026-01-30, item 5: a unanimity quoted from the Mesa de Negociación is not the Pleno's vote", () => {
  const v = decide("7ba4afad 5")!;
  assert.equal(v.unanimidad, false);
  assert.deepEqual(seats(v.aFavor), { PSOE: 13, IU: 1 });
  assert.deepEqual(seats(v.abstencion), { PP: 2 });
  assert.deepEqual(seats(v.enContra), { Vox: 1 });
  assert.equal(v.declarado, "aprobado");
  assert.equal(v.presentes, 17);
});

test("2026-01-30, item 7: votes against are kept, and 'NO APROBADA' is a rejection", () => {
  const v = decide("7ba4afad 7")!;
  assert.equal(v.unanimidad, false, "the debate mentions unanimity; the vote was split");
  assert.deepEqual(seats(v.aFavor), { Vox: 1, PP: 2 });
  assert.deepEqual(seats(v.enContra), { PSOE: 13, IU: 1 });
  assert.equal(v.declarado, "rechazado");
});

test("2026-01-30, item 8: '(1) Concejal del grupo PSOE' abstaining apart from the group", () => {
  const v = decide("7ba4afad 8")!;
  assert.deepEqual(seats(v.enContra), { PSOE: 12 });
  assert.deepEqual(seats(v.abstencion), { IU: 1, PSOE: 1 });
  assert.equal(v.declarado, "rechazado");
});

test("2025-09-30, item 9: 'NO se aprecia la urgencia' rejects the urgency", () => {
  const list = voteStatements(body("53f22488 9"));
  assert.equal(list.length, 1);
  assert.equal(list[0].urgencia, true);
  assert.equal(list[0].declarado, "rechazado");
  // The item is about urgency: its urgency vote decides it; any other item would have no vote.
  assert.equal(decidingVote(list, true)?.declarado, "rechazado");
  assert.equal(decidingVote(list, false), null);
});

test("2021-11-30, item 8.2: an urgency vote that also adopts the agreement decides the item", () => {
  const v = decide("ece836d2 8.2")!;
  assert.equal(v.urgencia, false);
  assert.equal(v.unanimidad, true);
  assert.deepEqual(seats(v.aFavor), { PSOE: 12, PP: 3, Adelante: 1, Cs: 1 });
});

test("2026-07-31, item 2: two minutes voted apart in one sentence are not added up", () => {
  const v = decide("f2e3d2d5 2")!;
  assert.equal(v.varias, true);
  assert.equal(v.declarado, "aprobado");
});

test("2026-07-31, item 8.1: a councillor named without seats counts as one; the urgency vote is not the decision", () => {
  const list = voteStatements(body("f2e3d2d5 8.1"));
  assert.equal(list.length, 2);
  // "…la ratificación de su urgencia. [justification] Esta es sometida a votación…": the urgency.
  assert.deepEqual(list.map((x) => x.urgencia), [true, false]);
  // Even when the item is about urgency, the matter's vote decides once it was voted.
  assert.equal(decidingVote(list, true)!.unanimidad, false);
  const v = decidingVote(list, false)!;
  assert.deepEqual(seats(v.aFavor), { IU: 1, Vox: 1, PSOE: 1 });
  assert.deepEqual(seats(v.abstencion), { PP: 2, PSOE: 10 });
  assert.equal(v.unanimidad, false);
  assert.equal(v.declarado, "aprobado");
});

test("2025-07-31, item 3: the mayor abstaining apart from his group ('exceptuando al Sr. Alcalde, que se abstiene')", () => {
  const v = decide("a891a9b2 3")!;
  assert.deepEqual(seats(v.aFavor), { PSOE: 11 });
  assert.deepEqual(seats(v.abstencion), { IU: 1, Vox: 1, PSOE: 1 }, "'absención' is an abstention too");
  assert.equal(v.presentes, 14);
});

test("2025-07-31, item 6: the groups after an 'exceptuando' clause still vote in favour", () => {
  const v = decide("a891a9b2 6")!;
  assert.deepEqual(seats(v.aFavor), { PSOE: 11, IU: 1, PP: 1, Vox: 1 });
  assert.deepEqual(seats(v.abstencion), { PSOE: 1 });
  assert.equal(v.unanimidad, false, "one abstention: not unanimous, whatever the quorum line says");
});

test("2024-11-29, item 10: a note before the call ('Declarada la urgencia') does not make it an urgency vote", () => {
  const v = decide("8e41d694 10")!;
  assert.equal(v.urgencia, false);
  assert.deepEqual(seats(v.aFavor), { PSOE: 11, IU: 1 });
  assert.deepEqual(seats(v.enContra), { Vox: 1 });
  assert.deepEqual(seats(v.abstencion), { PP: 1 });
  assert.equal(v.declarado, "aprobado");
});

test("2021-07-08, item 3: a group named without seats gets those present less the rest", () => {
  const v = decide("2cef9967 3")!;
  assert.equal(v.presentes, 14);
  assert.deepEqual(seats(v.aFavor), { PSOE: 10 });
  assert.deepEqual(seats(v.enContra), { PP: 2, Cs: 1, Adelante: 1 });
});

test("2020-11-26, item 4: typos 'abstenció0n', 'voto a en contra'", () => {
  const v = decide("e750ff83 4")!;
  assert.deepEqual(seats(v.aFavor), { PSOE: 11 });
  assert.deepEqual(seats(v.abstencion), { Adelante: 1, Cs: 1 });
  assert.deepEqual(seats(v.enContra), { PP: 3 });
});

test("2021-07-30, item 9.3: 'voto a contra' is a vote against", () => {
  const v = decide("e602e402 9.3")!;
  assert.deepEqual(seats(v.enContra), { PSOE: 10 });
  assert.deepEqual(seats(v.aFavor), { PP: 2, Adelante: 1, Cs: 1 });
  assert.equal(v.declarado, "rechazado");
});

test("2023-09-29, item 4: seat counts split by the PDF and a group without seats", () => {
  const v = decide("8707d20e 4")!;
  assert.deepEqual(seats(v.aFavor), { PSOE: 13 });
  assert.deepEqual(seats(v.enContra), { PP: 2 });
  assert.deepEqual(seats(v.abstencion), { IU: 1, Vox: 1 });
});

test("2023-06-26, item 2: 'declarándola … aprobada' before the lists does not cut them", () => {
  const v = decide("d10d2021 2")!;
  assert.deepEqual(seats(v.aFavor), { PSOE: 13, PP: 2, Vox: 1 });
  assert.equal(v.unanimidad, true);
});

test("2026-02-23, item 2: 'la abstención del concejal del grupo PSOE D. …' is one PSOE abstention", () => {
  const v = decide("4445556e 2")!;
  assert.deepEqual(seats(v.aFavor), { PSOE: 12, IU: 1, PP: 2, Vox: 1 });
  assert.deepEqual(seats(v.abstencion), { PSOE: 1 });
});

test("2026-09-28, item 2: a secret ballot counted in words; a procedural unanimity is not the vote", () => {
  const v = decide("e756f676 2")!;
  assert.equal(v.unanimidad, false);
  assert.equal(v.declarado, "aprobado");
  assert.deepEqual(v.aFavor, []);
});

test("2025-05-30, item 11: 'GrupoPP Gines (1)' written together", () => {
  const v = decide("294d78ce 11")!;
  assert.deepEqual(seats(v.aFavor), { PP: 1 });
  assert.deepEqual(seats(v.enContra), { PSOE: 12, IU: 1 });
  assert.deepEqual(seats(v.abstencion), { Vox: 1 });
  assert.equal(v.declarado, "rechazado");
});

test("2020-06-02, item 2: the coalition named by its parties, without seats", () => {
  const v = decide("04bee0c9 2")!;
  assert.deepEqual(seats(v.aFavor), { PP: 3, Cs: 1, Adelante: 1 });
  assert.deepEqual(seats(v.enContra), { PSOE: 11 });
  assert.equal(v.declarado, "rechazado");
});

test("2022-07-29, item 8: approved by a large majority (it was published as rejected)", () => {
  const v = decide("3a1cdae4 8")!;
  assert.deepEqual(seats(v.aFavor), { PSOE: 11, PP: 3, Cs: 1 });
  assert.deepEqual(seats(v.abstencion), { Adelante: 1 });
  assert.equal(v.declarado, "aprobado");
});

test("2021-02-05, item 11: 'el contra en contra del Sr. Concejal del Grupo Popular, D. … (1)'", () => {
  const v = decide("f1a8976a 11", true)!;
  assert.equal(v.urgencia, true);
  assert.deepEqual(seats(v.aFavor), { PSOE: 12, Cs: 1, PP: 2, Adelante: 1 }, "\"Adelante Gines: Podemos Gines Izquierda Unida\" is one group");
  assert.deepEqual(seats(v.enContra), { PP: 1 });
  assert.equal(v.declarado, "aprobado");
});

test("2022-01-31, item 7.1: an urgency vote after the decision does not replace it", () => {
  const v = decide("2b802237 7.1")!;
  assert.equal(v.urgencia, false);
  assert.deepEqual(seats(v.aFavor), { PSOE: 11 });
  assert.deepEqual(seats(v.enContra), { Cs: 1 });
  assert.deepEqual(seats(v.abstencion), { PP: 3, Adelante: 1 });
});

// A whole session, abridged from the template of 2026: the attendance list, then the items.
const MINUTES = `ACTA
Expediente nº Órgano Colegiado
PLN/2026/7 El Pleno
ACTA DE LA SESIÓN ORDINARIA DEL AYUNTAMIENTO PLENO, CELEBRADA
EL DÍA 29 DE MAYO DE 2026
Presidente:
D. Romualdo Garrido Sánchez.
Concejales/as asistentes del GRUPO PSOE
D. Miguel Ángel Antúnez Moreno.
Dª. María Mercedes Camino Villadiego
D. Ramón Carlos Peralías García.
D. Manuel Camino Garrido.
D. Antonio Lara Falcón
Dª. Fátima Martín Vega
Dª. Virginia Montiel Martín
Dª. Maria Dolores de Dios Beltrán.
Dª. Maria Almudena Melo Sánchez
D. Manuel Alfredo González Ayala
D. David Ostos Ruiz
Dª. María Jesús de Los Santos Alonso
Concejales/as asistentes del GRUPO POPULAR
D. Manuel Casero Jiménez.
D. Rafael González Vela.
Concejales/as asistentes del Grupo VOX
D. Alejandro Baeza Serrano
Concejales/as asistentes del Grupo IZQUIERDA UNIDA GINES
Dª. Alejandra Gálvez Rodríguez
Al existir el quórum que exige el artículo 46.2.c) de la Ley 7/1985, la Presidencia declara abierta la sesión.
A) PARTE RESOLUTIVA
1. RATIFICACIÓN DEL CARÁCTER TELEMÁTICO DE LA SESIÓN.
A la vista de lo anterior, se somete a votación la ratificación del carácter telemático de la sesión,
siendo ratificada por unanimidad de los diecisiete miembros que de hecho y derecho integran la Corporación.
2. Expediente 28/2026. Aprobación inicial documento regulador de los Planes de Servicios Especiales.
${body("7ba4afad 5")}
3. GRUPO VOX. PROPUESTA ACUERDO PARA "LLEVAR A CABO MINUTO DE SILENCIO".
${body("7ba4afad 7")}
`;

test("a whole session: votes per item, unanimity without seats filled in with the mayor and marked", () => {
  const s = parseSession(MINUTES, "test", "ACTA PLENO 29 DE MAYO 2026");
  assert.equal(s.puntos.length, 3);
  const [p1, p2, p3] = s.puntos;
  assert.equal(p1.unanimidad, true);
  assert.equal(p1.resultado, "aprobado");
  assert.equal(p1.votosDeducidos, true);
  // The mayor presides and votes with his group: 12 listed + 1.
  assert.deepEqual(seats(p1.aFavor), { PSOE: 13, PP: 2, Vox: 1, IU: 1 });
  assert.equal(p2.unanimidad, false);
  assert.equal(p2.resultado, "aprobado");
  assert.equal(p2.votosDeducidos, undefined);
  assert.equal(p2.presentes, 17);
  assert.deepEqual(seats(p2.enContra), { Vox: 1 });
  assert.equal(p3.resultado, "rechazado");
  assert.deepEqual(seats(p3.enContra), { PSOE: 13, IU: 1 });
});

test("2024-11-08, item 6: the seats in the sentence after «por UNANIMIDAD» are that vote's, not a second one", () => {
  const list = voteStatements(body("ed8b3821 6"));
  assert.equal(list.length, 1);
  const v = decidingVote(list, false)!;
  assert.equal(v.unanimidad, true);
  assert.equal(v.declarado, "aprobado");
  assert.deepEqual(seats(v.aFavor), { PSOE: 13, IU: 1, PP: 1, Vox: 1 });
});

test("2024-03-27, item 3: «se somete a votación la ratificación del presente asunto» is the urgency vote", () => {
  const list = voteStatements(body("3f2038be 3"));
  assert.deepEqual(list.map((v) => v.urgencia), [true, false]);
  assert.deepEqual(seats(list[0].abstencion), { IU: 1 });
  const v = decidingVote(list, false)!;
  assert.deepEqual(seats(v.aFavor), { PSOE: 13 });
  assert.deepEqual(seats(v.abstencion), { IU: 1, PP: 2, Vox: 1 });
});
