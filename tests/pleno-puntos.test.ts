// Pleno agenda items: where each item starts and ends, its title and who brings it. Fixture:
// tests/fixtures/pleno-puntos.txt, passages of real minutes (councillors named, as elected
// officials; staff replaced by NOMBRE APELLIDO APELLIDO).
//
//   npm test

import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseSession, puntoLabel, respaceTitle, splitItems, type Punto, type Voto } from "../src/pleno";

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
