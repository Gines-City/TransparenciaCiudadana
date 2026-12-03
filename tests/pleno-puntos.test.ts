// Pleno agenda items: where each item starts and ends, its title and who brings it. Fixture:
// tests/fixtures/pleno-puntos.txt, passages of real minutes (councillors named, as elected
// officials; staff replaced by NOMBRE APELLIDO APELLIDO).
//
//   npm test

import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseSession, puntoLabel, respaceTitle, splitItems, type Punto, type Voto } from "../src/pleno";
import { renderSessionPage } from "../src/plenoPages";
import type { SesionPublicada } from "../src/plenoSync";

const sections = new Map<string, string>();
for (const part of readFileSync("tests/fixtures/pleno-puntos.txt", "utf8").split(/^### /m).slice(1)) {
  const [head, ...body] = part.split("\n");
  sections.set(head.split(" | ")[0], body.join("\n"));
}
const text = (key: string) => {
  const t = sections.get(key);
  assert.ok(t, `fixture section ${key}`);
  return t;
};
const session = (key: string) => parseSession(text(key), key, "ACTA PLENO");
const seats = (list: Voto[]) => Object.fromEntries(list.map((v) => [v.grupo, v.concejales]));
// The items before a passage that starts mid-session, as closed items 1 to n-1.
const before = (n: number) => Array.from({ length: n - 1 }, (_, k) => `${k + 1}.- Expediente ${k + 1}/2023. Aprobación del asunto ${k + 1}.\nSe aprueba por unanimidad.`).join("\n");
const byLabel = (puntos: Punto[], label: string) => {
  const p = puntos.find((x) => puntoLabel(x) === label);
  assert.ok(p, `item ${label}`);
  return p;
};

test("31-01-2024: the unnumbered items of parts B) and C) are items of their own, in order", () => {
  const { puntos } = session("2adba205");
  assert.deepEqual(puntos.map(puntoLabel), ["1", "2", "3", "3.1", "3.2", "4", "5", "6", "7"]);
  assert.deepEqual(
    puntos.map((p) => p.titulo.slice(0, 30)),
    [
      "Aprobación de las actas de las",
      "Expediente 3800/2022. Aprobaci",
      "Inclusión por la vía de urgenc",
      "Expediente 630/2024. Modificac",
      "Expediente 629/2024. Modificac",
      "Dar cuenta de Decretos de Alca",
      "MOCIÓN POR LA MEJORA DE LAS PO",
      "MOCIÓN POR LA REALIZACIÓN DE U",
      "Ruegos y preguntas"
    ]
  );
  // The minutes number items 1 to 3.2; the rest are numbered here by their place.
  assert.deepEqual(puntos.filter((p) => p.sinNumero).map(puntoLabel), ["4", "5", "6", "7"]);
});

test("31-01-2024: a motion's title wrapped over two lines, and repeated in its text, is one item", () => {
  const p = byLabel(session("2adba205").puntos, "6");
  assert.equal(p.titulo, "MOCIÓN POR LA REALIZACIÓN DE UN MAPEO PROVINCIAL SOBRE LA SITUACIÓN DE LOS SERVICIOS PÚBLICOS EN LA PROVINCIA DE SEVILLA");
});

test("31-01-2024: item 3.2 keeps its own vote, not the motions' that followed it", () => {
  const p = byLabel(session("2adba205").puntos, "3.2");
  assert.equal(p.resultado, "aprobado");
  assert.deepEqual(seats(p.aFavor), { PSOE: 12 });
  assert.deepEqual(seats(p.abstencion), { IU: 1, PP: 1, Vox: 1 });
  assert.deepEqual(p.enContra, []);
});

test("31-01-2024: the dación de cuenta and both IU motions, with their votes", () => {
  const { puntos } = session("2adba205");
  const dacion = byLabel(puntos, "4");
  assert.equal(dacion.tipo, "dacion");
  assert.equal(dacion.resultado, "enterado");

  const first = byLabel(puntos, "5");
  assert.equal(first.tipo, "mocion");
  assert.equal(first.proponente, "IU", "la portavoz del Grupo Izquierda Unida Gines Dª. … lee y expone esta moción");
  assert.equal(first.resultado, "aprobado");
  assert.deepEqual(seats(first.aFavor), { PSOE: 12, IU: 1, Vox: 1 });
  assert.deepEqual(seats(first.enContra), { PP: 2 });

  // A tie (IU 1, PP 1) settled by the mayor's casting vote.
  const second = byLabel(puntos, "6");
  assert.equal(second.proponente, "IU", "el Grupo Municipal de Izquierda Unida, eleva a Pleno");
  assert.equal(second.resultado, "aprobado");
  assert.deepEqual(seats(second.aFavor), { IU: 1 });
  assert.deepEqual(seats(second.enContra), { PP: 1 });
  assert.deepEqual(seats(second.abstencion), { PSOE: 12, Vox: 1 });

  assert.equal(byLabel(puntos, "7").tipo, "ruegos");
});

test("31-01-2024: the lines that open the motions part go with the first motion, not with item 3.2", () => {
  const items = splitItems(text("2adba205").split("\n").slice(2));
  const item32 = items.find((i) => i.numero === 3 && i.apartado === 2)!;
  const motion = items.find((i) => i.numero === 5)!;
  assert.ok(!item32.body.join(" ").includes("alterándose el Orden del Día"));
  assert.ok(!item32.body.some((l) => /ACTIVIDAD DE CONTROL|^C\) MOCIONES/.test(l)), "the part headings are no one's text");
  assert.ok(motion.body.join(" ").includes("alterándose el Orden del Día"));
  // A motion's own numbered points ("5. Trasladar…") open no item.
  assert.ok(items.find((i) => i.numero === 5)!.body.some((l) => l.startsWith("5. T ra s l")));
});

test("23-02-2023: the list of excused absences before the agenda heading is not item 1", () => {
  const { puntos } = session("4fba8005");
  assert.deepEqual(puntos.map(puntoLabel), ["1", "2"]);
  assert.equal(puntos[0].titulo, "Ratificación del carácter telemático de la sesión.");
  assert.equal(puntos[0].resultado, "aprobado");
  assert.deepEqual(seats(puntos[0].aFavor), { PSOE: 10, Adelante: 1, Cs: 1 });
  assert.deepEqual(seats(puntos[0].enContra), { PP: 3 });
  assert.ok(puntos[1].titulo.startsWith("Expediente 1121/2023. Reconocimiento de Honores"));
});

test("31-07-2025: item 1 comes before 'A) PARTE RESOLUTIVA', and a title wrapped onto 'ORDEN DEL DÍA.' later is not the agenda's start", () => {
  const { puntos } = session("a891a9b2");
  assert.equal(puntos[0].numero, 1);
  assert.equal(puntos[0].titulo, "RATIFICACIÓN DEL CARÁCTER TELEMÁTICO DE LA SESIÓN.");
  assert.equal(puntos[0].unanimidad, true);
  assert.equal(puntos[1].numero, 2);
  assert.ok(puntos[1].titulo.startsWith("Aprobación del acta de la sesión ordinaria de 30 de mayo de 2025"));
  assert.ok(!puntos.some((p) => /Concejal del Grupo|VACACIONES/.test(p.titulo)));
  assert.ok(!puntos.some((p) => p.sinNumero));
});

test("29-11-2023: the group named after the title proposes the motion; withdrawn", () => {
  const { puntos } = parseSession(`ORDEN DEL DÍA\n${before(8)}\n${text("bb187da5")}`, "bb187da5", "ACTA PLENO");
  const p = puntos.find((x) => x.numero === 8)!;
  assert.equal(p.titulo, "MOCIÓN PATRICA. PSOE", "the title as the minutes write it");
  assert.equal(p.proponente, "PSOE");
  assert.equal(p.resultado, "retirado");
});

test("a title with its letters spaced apart by the PDF is joined again, and a joint motion is 'Varios grupos'", () => {
  const { puntos } = parseSession(`ORDEN DEL DÍA\n${before(7)}\n7.- INCLUSIÓN POR LA VÍA DE URGENCIA DE ASUNTOS NO INCLUIDOS EN EL ORDEN DEL DÍA\nSe incluyen los siguientes asuntos.\n7.1.- Expediente 1/2022. Asunto urgente.\nSe aprueba por unanimidad.\n${text("2b802237")}`, "2b802237", "ACTA PLENO");
  const p = puntos.find((x) => puntoLabel(x) === "7.2")!;
  assert.equal(p.titulo, "MOCIÓN CONJUNTA DE LOS GRUPOS PSOE Y ADELANTE GINES EN DEFENSA DE LA SANIDAD PÚBLICA");
  assert.equal(p.proponente, "Varios grupos");
});

test("respaceTitle: only runs the lexicon cuts whole; punctuation and quotes in place", () => {
  assert.equal(
    respaceTitle("MANIFIESTO C O N J U N T O D E L O S G R U P O S P S O E , A D E L A N T E G I N E S : P O D E M O S , I Z Q U I E R D A U N I D A A N D A L U C Í A , P O P U L A R Y C I U D A D A N O S , “ NO A LA GUERRA”"),
    "MANIFIESTO CONJUNTO DE LOS GRUPOS PSOE, ADELANTE GINES: PODEMOS, IZQUIERDA UNIDA ANDALUCÍA, POPULAR Y CIUDADANOS, “NO A LA GUERRA”"
  );
  // Words the lexicon does not know: left as the PDF has them.
  assert.equal(respaceTitle("MOCIÓN S O B R E L A S A N I D A D"), "MOCIÓN S O B R E L A S A N I D A D");
  // Fewer than four single letters, or ordinary words: untouched.
  assert.equal(respaceTitle("APROBACIÓN DE LA CUENTA GENERAL Y E L"), "APROBACIÓN DE LA CUENTA GENERAL Y E L");
  assert.equal(respaceTitle("Moción del grupo PP sobre la A-49"), "Moción del grupo PP sobre la A-49");
});

test("2019: a 'PUNTO URGENTE:' heading between 7º and 9º is item 8, with its own vote; 7º keeps its own", () => {
  const { puntos } = parseSession(`ORDEN DEL DÍA\n${before(7)}\n${text("3fca6b32")}`, "3fca6b32", "ACTA PLENO");
  assert.deepEqual(puntos.slice(6).map(puntoLabel), ["7", "8", "9"]);
  const [budget, urgent, motion] = puntos.slice(6);
  assert.equal(budget.unanimidad, false, "the budget was voted against by the opposition");
  assert.deepEqual(seats(budget.aFavor), { PSOE: 9 });
  assert.deepEqual(seats(budget.enContra), { PP: 3, Adelante: 1, Cs: 1 });
  assert.equal(urgent.titulo, "NUEVOS MIEMBROS DE REPRESENTANTES EN MANCOMUNIDAD DE DESARROLLO Y FOMENTO DEL ALJARAFE Y MANCOMUNIDAD DE RESIDUOS URBANOS DEL GUADALQUIVIR.");
  assert.equal(urgent.sinNumero, true);
  assert.equal(urgent.unanimidad, true);
  assert.equal(urgent.resultado, "aprobado");
  assert.deepEqual(seats(urgent.aFavor), { PSOE: 9, PP: 3, Cs: 1, Adelante: 1 });
  assert.equal(motion.numero, 9);
  assert.equal(motion.sinNumero, undefined);
});

test("the approval of minutes is an 'acta' item however the title words it", () => {
  for (const title of [
    "APROBACIÓN, SI PROCEDE, DEL BORRADOR DEL ACTA DE LA SESIÓN CELEBRADA EL DÍA 15 DE JULIO DE 2019.",
    "Aprobación borrador del acta de la sesión celebrada el día 31-07-24",
    "Aprobación borrador del acta de la sesión anterior",
    "Aprobación de las actas de las sesiones ordinaria de 30 de noviembre y extraordinaria y urgente de 26 de diciembre de 2023.",
    "Aprobación del acta de la sesión ordinaria de 30 de mayo de 2025."
  ]) {
    const { puntos } = parseSession(`ORDEN DEL DÍA\n1.- ${title}\nSe aprueba por unanimidad.`, "x", "ACTA PLENO");
    assert.equal(puntos[0]?.tipo, "acta", title);
  }
  const { puntos } = parseSession(`ORDEN DEL DÍA\n1.- APROBACIÓN INICIAL, SI PROCEDE, DEL PRESUPUESTO GENERAL DEL EJERCICIO DE 2019.\nSe aprueba por unanimidad.`, "x", "ACTA PLENO");
  assert.equal(puntos[0].tipo, "propuesta");
});

test("2020: bases pasted after the vote number their sections and documents; only the next agenda heading opens an item", () => {
  const { puntos } = parseSession(`ORDEN DEL DÍA\n${before(4)}\n${text("ebeef02c")}`, "ebeef02c", "ACTA PLENO");
  assert.deepEqual(
    puntos.slice(3).map((p) => `${puntoLabel(p)} ${p.titulo.slice(0, 40)}`),
    ["4 DAR CUENTA Y RATIFICACIÓN DE DECRETO DE ", "5 DAR CUENTA Y RATIFICACIÓN DE DECRETO DE ", "6 APROBACIÓN, SI PROCEDE, DEL RECONOCIMIEN"],
    "no item from '5.- PERSONAS BENEFICIARIAS', '7.- PROCEDIMIENTO' or '6.- Informe de Vida Laboral'"
  );
});

test("2020: a dación that is also ratified by vote takes the vote's result", () => {
  const { puntos } = parseSession(`ORDEN DEL DÍA\n${before(4)}\n${text("ebeef02c")}`, "ebeef02c", "ACTA PLENO");
  const p = byLabel(puntos, "4");
  assert.equal(p.tipo, "dacion");
  assert.equal(p.resultado, "aprobado");
  assert.deepEqual(seats(p.aFavor), { PSOE: 11, PP: 3, Adelante: 1 });
  assert.deepEqual(seats(p.abstencion), { Cs: 1 });
  // A dación without a vote is still "enterado".
  const d = parseSession(`ORDEN DEL DÍA\n1.- DAR CUENTA DE DECRETOS DE ALCALDÍA.\nLos Sres. Concejales se dan por enterados.`, "x", "ACTA PLENO").puntos[0];
  assert.equal(d.resultado, "enterado");
});

test("2020: a skipped number heads an item when worded as one, even if the adopted regulation has a '4.'", () => {
  const { puntos } = parseSession(`ORDEN DEL DÍA\n${before(3)}\n${text("e750ff83")}`, "e750ff83", "ACTA PLENO");
  assert.deepEqual(puntos.slice(2).map(puntoLabel), ["3", "5"]);
  assert.equal(byLabel(puntos, "5").tipo, "mocion");
  assert.equal(byLabel(puntos, "5").proponente, "Cs");
});

test("26-06-2023: headings in sentence case after an item read without a vote and after lists of members", () => {
  const { puntos } = parseSession(`ORDEN DEL DÍA\n${text("d10d2021")}`, "d10d2021", "ACTA PLENO");
  assert.deepEqual(
    puntos.map((p) => `${puntoLabel(p)} ${p.titulo.slice(0, 40)}`),
    [
      "1 Aprobación del acta de la sesión de fech",
      "2 Composición de los Grupos Políticos y su",
      "3 Periodicidad de sesiones del Ayuntamient",
      "4 Creación y composición de las Comisiones",
      "5 Nombramiento de representantes de la Cor",
      "6 Régimen de Retribuciones y asignaciones ",
      "7 Delegación de competencias en la Junta d",
      "8 DAR CONOCIMIENTO DECRETOS DE ALCALDÍA EN"
    ]
  );
  // The groups' composition is read out, not voted.
  assert.equal(puntos[1].resultado, null);
  assert.deepEqual(puntos[1].aFavor, []);
  const p7 = byLabel(puntos, "7");
  assert.deepEqual(seats(p7.aFavor), { PSOE: 13, PP: 2 });
  assert.deepEqual(seats(p7.abstencion), { Vox: 1 });
  assert.equal(byLabel(puntos, "8").tipo, "dacion");
  assert.equal(byLabel(puntos, "8").resultado, "enterado");
});

test("2020: a motion withdrawn by the mayor; an urgent motion whose urgency was not accepted", () => {
  const { puntos } = parseSession(`ORDEN DEL DÍA\n${before(11)}\n${text("ebeef02c-fin")}`, "ebeef02c", "ACTA PLENO");
  const withdrawn = byLabel(puntos, "12");
  assert.equal(withdrawn.resultado, "retirado", "El Sr. Alcalde retira este punto del orden del día.");
  assert.equal(withdrawn.proponente, "PSOE");
  const joint = byLabel(puntos, "13.1");
  assert.equal(joint.proponente, "Varios grupos");
  assert.equal(joint.resultado, "aprobado");
  assert.equal(joint.urgenciaRechazada, undefined);
  assert.deepEqual(seats(joint.aFavor), { PSOE: 11, Adelante: 1 });
  const refused = byLabel(puntos, "13.2");
  assert.equal(refused.resultado, "rechazado");
  assert.equal(refused.urgenciaRechazada, true);
  assert.deepEqual(seats(refused.enContra), { PSOE: 11 });
  assert.deepEqual(seats(refused.aFavor), { PP: 3, Adelante: 1 });
  assert.deepEqual(seats(refused.abstencion), { Cs: 1 });
  const third = byLabel(puntos, "13.3");
  assert.ok(third.titulo.startsWith("MOCIÓN CONJUNTA URGENTE"), "MOCI ÓN, cut by the PDF, is joined");
  assert.equal(third.tipo, "mocion");
});

test("2022: '10º:- APROBACIÓN…' written with a colon is item 10, not part of the dación before it", () => {
  const { puntos } = parseSession(`ORDEN DEL DÍA\n${before(9)}\n${text("d32d9e94")}`, "d32d9e94", "ACTA PLENO");
  assert.deepEqual(puntos.slice(8).map(puntoLabel), ["9", "10", "11"]);
  const [dacion, budget] = puntos.slice(8);
  assert.equal(dacion.resultado, "enterado");
  assert.deepEqual(dacion.aFavor, []);
  assert.equal(budget.titulo, "APROBACIÓN, SI PROCEDE, DEL PRESUPUESTO GENERAL DE 2022.");
  assert.deepEqual(seats(budget.aFavor), { PSOE: 12 });
  assert.deepEqual(seats(budget.enContra), { Cs: 1, PP: 3, Adelante: 1 });
});

test("2023: numbers with spaced digits ('1 2 .-') head items; questions listed under each group's name", () => {
  const s = parseSession(`ORDEN DEL DÍA\n${before(12)}\n${text("8707d20e")}`, "8707d20e", "ACTA PLENO");
  assert.deepEqual(s.puntos.slice(10).map(puntoLabel), ["11", "12", "13"]);
  const motion = byLabel(s.puntos, "12");
  assert.equal(motion.titulo, "Moción Política Grupo PP Contra la tramitación de una ley de amnistía");
  assert.equal(motion.resultado, "rechazado");
  assert.deepEqual(seats(motion.aFavor), { PP: 2, Vox: 1 });
  assert.deepEqual(seats(motion.enContra), { PSOE: 13, IU: 1 });
  assert.equal(byLabel(s.puntos, "13").tipo, "ruegos", "RUEGOS PREGUNTAS, without the 'y'");
  assert.deepEqual(
    s.intervenciones.map((q) => `${q.concejal}|${q.tipo}${q.reiterada ? "|reiterada" : ""}`),
    ["Grupo IU|pregunta|reiterada", "Grupo IU|pregunta", "Grupo IU|ruego", "Grupo IU|ruego", "Grupo Vox|pregunta", "Grupo Vox|pregunta", "Grupo Vox|pregunta", "Grupo Vox|ruego"]
  );
  assert.ok(s.intervenciones[1].texto.includes("del parque “Manolo Pérez” y el coste"), "a question goes on after the page footer");
});

test("27-03-2023, item 1: two minutes voted apart keep each vote; the item claims only what both share", () => {
  const p = byLabel(session("5859c8fe").puntos, "1");
  assert.equal(p.tipo, "acta");
  assert.equal(p.resultado, "aprobado");
  // Adelante voted against the first minutes and for the second: no unanimity, no single seat count.
  assert.equal(p.unanimidad, false);
  assert.deepEqual([p.aFavor, p.enContra, p.abstencion], [[], [], []]);
  assert.equal(p.presentes, 17);
  const [a, b] = p.votaciones!;
  assert.equal(p.votaciones!.length, 2);
  assert.equal(a.asunto, "Acta de la sesión ordinaria del 31 de enero de 2023");
  assert.equal(a.resultado, "aprobado");
  assert.equal(a.unanimidad, false);
  assert.deepEqual(seats(a.aFavor), { PSOE: 12, PP: 3, Cs: 1 });
  assert.deepEqual(seats(a.enContra), { Adelante: 1 });
  // The agreement says "ordinaria"; the minutes put to the vote and the agenda say "extraordinaria y urgente".
  assert.equal(b.asunto, "Acta de la sesión extraordinaria y urgente del 23 de febrero de 2023");
  assert.equal(b.unanimidad, true);
  assert.deepEqual(seats(b.aFavor), { PSOE: 12, PP: 3, Cs: 1, Adelante: 1 });
  // The next item is not part of it.
  assert.equal(byLabel(session("5859c8fe").puntos, "2").votaciones, undefined);
});

test("one vote per item: no votaciones list", () => {
  for (const p of session("2adba205").puntos.filter((x) => x.tipo !== "acta")) assert.equal(p.votaciones, undefined, puntoLabel(p));
});

test("27-03-2023: the session page shows each separate vote under the item", () => {
  const s = { ...session("5859c8fe"), fecha: "2023-03-27", enlace: "https://example.org/acta", titulo: "ACTA PLENO" } as unknown as SesionPublicada;
  const html = renderSessionPage("https://example.org", s, "/pleno/2023-03-27");
  assert.match(html, /\(2 votaciones\)/);
  const row = html.match(/<tr class="voto-separado">.*?<\/tr>/g)!;
  assert.equal(row.length, 2);
  const cells = row[0].replace(/<span[^>]*>|<\/span>|<img[^>]*>/g, "");
  assert.match(cells, /Votación 1: Acta de la sesión ordinaria del 31 de enero de 2023<\/th><td>Aprobado<\/td><td>PSOE \(12\), [^<]*<\/td><td>—<\/td><td>[^<]*Adelante \(1\)<\/td>/);
  assert.match(html, /Votación 2: Acta de la sesión extraordinaria y urgente del 23 de febrero de 2023<\/th><td>Aprobado \(unanimidad\)<\/td><td>Todos<\/td>/);
});

test("20-09-2021, item 2: a 438-character agenda title is kept whole", () => {
  const title =
    "APROBACIÓN INICIAL DE LAS BASES REGULADORAS PARA LA CONVOCATORIA DE AYUDAS DEL AYUNTAMIENTO DE GINES, DESTINADAS A PERSONAS TRABAJADORAS POR CUENTA PROPIA O AUTÓNOMAS PARA EL MANTENIMIENTO DE LA ACTIVIDAD ECONÓMICA EN EL MARCO DEL PLAN DE REACTIVACIÓN ECONÓMICA Y SOCIAL (PLAN CONTIGO) FINANCIADO 100% POR LA DIPUTACIÓN DE SEVILLA, PROGRAMA DE EMPLEO Y APOYO EMPRESARIAL. LÍNEA 7 “AYUDAS A AUTÓNOMOS/AS PARA MANTENIMIENTO DE LA ACTIVIDAD.";
  const lines = title.match(/.{1,95}(?:\s|$)/g)!.map((l) => l.trim());
  const text = `ORDEN DEL DÍA\n1.- Aprobación del acta de la sesión anterior.\nSe aprueba por unanimidad.\n2.- ${lines.join("\n")}\nSe somete a votación la propuesta, aprobándose por unanimidad.\n`;
  const p = byLabel(parseSession(text, "x", "ACTA PLENO").puntos, "2");
  assert.equal(p.titulo, title);
});

test("17-06-2023, constitutive session: «PUNTO PRIMERO.-» and «PUNTO SEGUNDO.-» are items 1 and 2, after the listed agenda", () => {
  const { puntos } = session("9e080fce");
  assert.deepEqual(
    puntos.map((p) => [puntoLabel(p), p.titulo]),
    [
      ["1", "CONSTITUCIÓN DEL AYUNTAMIENTO"],
      ["2", "ELECCIÓN DE ALCALDE-PRESIDENTE."]
    ]
  );
  // The law the secretary reads ("1. Las Corporaciones municipales se constituyen…") is not an item.
  assert.ok(!puntos.some((p) => /Corporaciones municipales se constituyen/.test(p.titulo)));
});

test("an agreement's «PRIMERO: Aprobar…» is not an item; only «PUNTO PRIMERO.-» is", () => {
  const text = "ORDEN DEL DÍA\n1.- Expediente 1/2024. Aprobación del asunto.\nSe somete a votación, aprobándose por unanimidad, adoptándose el siguiente acuerdo:\nPRIMERO.- Aprobar el asunto.\nSEGUNDO.- Notificar.\n2.- Expediente 2/2024. Aprobación del otro asunto.\nSe aprueba por unanimidad.\n";
  assert.deepEqual(parseSession(text, "x", "ACTA PLENO").puntos.map(puntoLabel), ["1", "2"]);
});

test("a listed agenda is dropped only when 1 comes again with nothing listed having text", () => {
  // "1.- … DEL A.P.I.-\n01-EC- …": a wrapped title starting with "01-" is not the start of the items.
  const text = "ORDEN DEL DÍA\n1.- APROBACIÓN DEFINITIVA, SI PROCEDE, DEL ESTUDIO DE DETALLE DEL A.P.I.-\n01-EC- “EL CORTIJUELO. EXPTE. 4304/2019.\nSe somete a votación, aprobándose por mayoría.\n";
  const { puntos } = parseSession(text, "x", "ACTA PLENO");
  assert.deepEqual(puntos.map(puntoLabel), ["1"]);
  assert.match(puntos[0].titulo, /^APROBACIÓN DEFINITIVA/);
});

test("31-03-2022, 9.2/9.3: a motion headed without its number after the item before closed is the next sub-item, with its votes", () => {
  const { puntos } = parseSession(`ORDEN DEL DÍA\n${before(9)}\n9.- INCLUSIÓN POR RAZONES DE URGENCIA DE PUNTOS NO INCLUIDOS EN EL\nORDEN DEL DÍA.\n9.1.- MANIFIESTO CONJUNTO DE LOS GRUPOS.\nSe aprueba por unanimidad.\n${text("6245d96a")}`, "6245d96a", "ACTA PLENO");
  assert.deepEqual(puntos.filter((p) => p.numero === 9).map(puntoLabel), ["9", "9.1", "9.2", "9.3"]);
  // The report: taken as read, without the motion's vote.
  const report = byLabel(puntos, "9.2");
  assert.equal(report.tipo, "dacion");
  assert.equal(report.resultado, "enterado");
  assert.equal(report.unanimidad, false);
  assert.deepEqual(report.aFavor, []);
  // The motion: its title from the numbered heading, without the opening quote; its group, urgency and vote.
  const motion = byLabel(puntos, "9.3");
  assert.equal(motion.titulo, "MOCIÓN RELATIVA AL PROCESO DE DESCONOLONIZACIÓN DEL SÁHARA OCCIDENTAL Y DE APOYO AL PUEBLO SAHARAUI");
  assert.equal(motion.tipo, "mocion");
  assert.equal(motion.proponente, "Adelante");
  assert.equal(motion.resultado, "aprobado");
  assert.equal(motion.unanimidad, true);
  assert.deepEqual(seats(motion.aFavor), { PSOE: 12, PP: 3, Cs: 1, Adelante: 1 });
});

const urgentBefore = (n: number, subs: number) =>
  `ORDEN DEL DÍA\n${before(n)}\n${n}.- INCLUSIÓN POR RAZONES DE URGENCIA DE ASUNTOS NO COMPRENDIDOS EN EL ORDEN DEL DÍA.\n${Array.from({ length: subs }, (_, k) => `${n}.${k + 1}.- EXPEDIENTE ${k + 1}/2021. ASUNTO URGENTE.\nSe aprueba por unanimidad.`).join("\n")}`;

test("30-07-2021, 9.4: «La Moción la retira el portavoz…» is withdrawn; «12. RUEGOS Y PREGUNTAS.» out of step is still the questions", () => {
  const { puntos } = parseSession(`${urgentBefore(9, 3)}\n${text("e602e402")}`, "e602e402", "ACTA PLENO");
  assert.deepEqual(puntos.slice(-2).map(puntoLabel), ["9.4", "12"]);
  const motion = byLabel(puntos, "9.4");
  assert.equal(motion.resultado, "retirado");
  assert.equal(motion.proponente, "Cs");
  const q = byLabel(puntos, "12");
  assert.equal(q.tipo, "ruegos");
  assert.equal(q.sinNumero, undefined);
});

test("26-11-2020, 13.4: the proponent prefers to leave the motion for the next Pleno: withdrawn from this one", () => {
  const body = "13.4.- MOCIÓN GRUPO PP PRESENCIA DE LOS GRUPOS POLÍTICOS DE LA\nOPOSICIÓN EN LOS MEDIOS DE COMUNICACIÓN MUNICIPALES.\nPropuesta la inclusión de la moción por el Grupo PP, el Sr. Alcalde da la palabra al\nproponente, D. Domingo Camino Vega, para que justifique la urgencia de la moción.\nAnte esta circunstancia, el proponente manifiesta que prefiere que el asunto se deje para\nel próximo pleno.\n14.- RUEGOS Y PREGUNTAS.\n";
  const { puntos } = parseSession(`${urgentBefore(13, 3)}\n${body}`, "e750ff83", "ACTA PLENO");
  const motion = byLabel(puntos, "13.4");
  assert.equal(motion.resultado, "retirado");
  assert.equal(motion.proponente, "PP");
  assert.equal(byLabel(puntos, "14").tipo, "ruegos");
});

test("a listed agenda ending in «12.- Ruegos y preguntas» does not open the questions before the items", () => {
  const text = "ORDEN DEL DÍA\n1.- Aprobación del acta anterior.\n2.- Expediente 2/2021. Ordenanza.\n12.- Ruegos y preguntas.\n1.- Aprobación del acta anterior.\nSe aprueba por unanimidad.\n2.- Expediente 2/2021. Ordenanza.\nSe aprueba por unanimidad.\n3.- Ruegos y preguntas.\nNo se formulan.\n";
  assert.deepEqual(parseSession(text, "x", "ACTA PLENO").puntos.map(puntoLabel), ["1", "2", "3"]);
});
