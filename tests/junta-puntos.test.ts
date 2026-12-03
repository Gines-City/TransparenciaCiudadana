// Junta de Gobierno Local: items, votes and results, from passages of real minutes (private
// persons replaced by NOMBRE APELLIDO APELLIDO; members of the Junta named, as elected officials).
//
//   npm test

import { strict as assert } from "node:assert";
import { test } from "node:test";
import { parseJunta, voteOf } from "../src/junta";

const session = (body: string) => parseJunta(`ACTA\nExpediente nº Órgano Colegiado\nJGL/2026/50 La Junta de Gobierno Local\nTipo Convocatoria: Ordinaria\nFecha: 26 de noviembre de 2026\nA) PARTE RESOLUTIVA\n${body}`, "x", "ACTA JUNTA DE GOBIERNO LOCAL 26-11-2026");

test("vote: «Favorable Tipo de votación: Unanimidad» and «Unanimidad/Asentimiento»", () => {
  assert.deepEqual(voteOf("Favorable Tipo de votación: Unanimidad El Sr. Secretario da cuenta"), { resultado: "favorable", votacion: "Unanimidad" });
  assert.deepEqual(voteOf("Favorable Tipo de votación: Unanimidad/Asentimiento| La urgencia se motiva"), { resultado: "favorable", votacion: "Unanimidad" });
  assert.deepEqual(voteOf("Desfavorable Tipo de votación: Unanimidad “Resolución…"), { resultado: "desfavorable", votacion: "Unanimidad" });
});

test("vote (2026): «Tipo de votación: Ordinaria» is how it was voted; «Tipo de mayoría» is the outcome", () => {
  assert.deepEqual(voteOf("Favorable Tipo de votación: Ordinaria Tipo de mayoría: Unanimidad El Sr. Secretario da cuenta"), { resultado: "favorable", votacion: "Unanimidad" });
  assert.deepEqual(voteOf("Favorable Tipo de votación: Ordinaria Tipo de mayoría: Absoluta El Sr. Secretario"), { resultado: "favorable", votacion: "Mayoría absoluta" });
});

test("vote (2026): the same block with its columns apart, and the counts", () => {
  assert.deepEqual(voteOf("Tipo de votación: Favorable Tipo de mayoría: Unanimidad Ordinaria A favor: 5, En contra: 0, Abstenciones: 0, Ausentes: 0 El Sr. Secretario"), {
    resultado: "favorable",
    votacion: "Unanimidad",
    votos: { aFavor: 5, enContra: 0, abstenciones: 0, ausentes: 0 }
  });
});

test("an item's vote in the 2026 layout: no «Ordinaria» as the vote", () => {
  const s = session(
    "2.- Expediente 9907/2026. APROBACIÓN BASES Y PREMIOS DEL I CONCURSO\nFOTOGRÁFICO DEL MERCADO MEDIEVAL Y NAVIDEÑO DE GINES, 2026\nFavorable Tipo de votación: Ordinaria Tipo de mayoría: Unanimidad\nEl Sr. Secretario da cuenta de la siguiente propuesta:\n“APROBACIÓN BASES”\nPRIMERO.- Aprobar las bases.\n3.- Expediente 5328/2026. Licencia urbanística para dos viviendas unifamiliares en la c/ La\nHuerta n.º 10\nFavorable Tipo de votación: Ordinaria Tipo de mayoría: Absoluta\nEl Sr. Secretario da cuenta de la siguiente propuesta:\nPRIMERO.- Conceder la licencia.\n"
  );
  const [a, b] = s.puntos.filter((p) => p.numero !== "1");
  assert.equal(a.resultado, "favorable");
  assert.equal(a.votacion, "Unanimidad");
  assert.equal(b.votacion, "Mayoría absoluta");
});

const urgent = (n: number, exp: string, title: string) =>
  `${n}.- Expediente ${exp}. ${title}\nFavorable Tipo de votación: Unanimidad/Asentimiento\nVista la propuesta por la Junta de Gobierno Local, se somete a votación, siendo aprobada por\nunanimidad de sus miembros presentes.\n`;

test("10-10-2025: «**11.- Expediente 7536/2025. … 2025.**Por el Sr. Alcalde…» in bold is item 11", () => {
  const s = session(
    `${urgent(10, "8370/2025", "Aprobación de las Bases Concurso de Disfraces Halloween\nSolidario 2025.")}**11.- Expediente 7536/2025. Aprobación de las Bases del Concurso de Fachadas Halloween\nSolidario 2025.**Por el Sr. Alcalde se somete directamente a la consideración de la Junta de\nGobierno el asunto, justificando la urgencia en la necesidad de dar agilidad al expediente.\nFavorable Tipo de votación: Unanimidad/Asentimiento|\nVista la propuesta por la Junta de Gobierno Local, se somete a votación, siendo aprobada por\nunanimidad de sus miembros presentes.\n12.- Expediente 925/2024. Rectificación error acuerdo Junta de Gobierno Local de adjudicación\ndel contrato de servicios energéticos para el Ayuntamiento de Gines.\nFavorable Tipo de votación: Unanimidad\n`.replace(/^10\.-/, "1.- Aprobación del acta de la sesión anterior\nFavorable Tipo de votación: Unanimidad\n2.- Expediente 1/2025. Asunto.\nFavorable Tipo de votación: Unanimidad\n3.- Expediente 2/2025. Asunto.\nFavorable Tipo de votación: Unanimidad\n4.- Expediente 3/2025. Asunto.\nFavorable Tipo de votación: Unanimidad\n5.- Expediente 4/2025. Asunto.\nFavorable Tipo de votación: Unanimidad\n6.- Expediente 5/2025. Asunto.\nFavorable Tipo de votación: Unanimidad\n7.- Expediente 6/2025. Asunto.\nFavorable Tipo de votación: Unanimidad\n8.- Expediente 7/2025. Asunto.\nFavorable Tipo de votación: Unanimidad\n9.- Expediente 8/2025. Asunto.\nFavorable Tipo de votación: Unanimidad\n10.-")
  );
  const p = s.puntos.find((x) => x.numero === "11")!;
  assert.ok(p, "item 11");
  assert.equal(p.titulo, "Expediente 7536/2025. Aprobación de las Bases del Concurso de Fachadas Halloween Solidario 2025.");
  assert.deepEqual(p.expedientes, ["7536/2025"]);
  assert.equal(p.categoria, "premios");
  assert.equal(p.resultado, "favorable");
  assert.deepEqual(s.puntos.map((x) => x.numero).slice(-3), ["10", "11", "12"]);
});

const numbered = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, k) => urgent(from + k, `${from + k}/2026`, "Aprobación ayuda económica.")).join("");

test("24-09-2026: «6.- Expediente 7944/2026» between items 15 and 17 is item 16", () => {
  const s = session(`${numbered(1, 15)}${urgent(6, "7944/2026", "Aprobación ayuda económica del Programa de Gestión Municipal")}${numbered(17, 18)}`);
  assert.deepEqual(s.puntos.map((x) => x.numero), Array.from({ length: 18 }, (_, k) => String(k + 1)));
  assert.deepEqual(s.puntos[15].expedientes, ["7944/2026"]);
});

test("a summary that lists the agreements again as «1. Expediente …» adds no items", () => {
  const s = session(`${numbered(1, 10)}\nRELACIÓN DE ACUERDOS\n1. Expediente 1/2026. Aprobación ayuda económica.\n2. Expediente 2/2026. Aprobación ayuda económica.\n`);
  assert.equal(s.puntos.length, 10);
});

test("a number the minutes skip stays skipped («4.-» then «6 -»)", () => {
  const s = session(`${numbered(1, 4)}${urgent(6, "736/2024", "REQUERIMIENTO PREVIO ADJUDICACIÓN CONTRATO")}`);
  assert.deepEqual(s.puntos.map((x) => x.numero), ["1", "2", "3", "4", "6"]);
});

test("27-01-2023: «´1.- Ratificación del carácter telemático…» with a stray accent is item 1", () => {
  const s = session(
    "´1.- Ratificación del carácter telemático de la sesión.\nVisto el Capítulo V del Reglamento Orgánico del Ayuntamiento de Gines.\nA la vista de lo anterior, se somete a votación la ratificación del carácter telemático de la\nsesión en los términos expuestos, se aprueba por unanimidad de los miembros presentes.\n2.- Aprobación del acta de la sesión anterior\nNo se incorpora acta.\n3.- Expediente 5556/2022. Licencia de Obras Mayor construcción garaje aparcamiento\nFavorable Tipo de votación: Unanimidad\n"
  );
  assert.deepEqual(s.puntos.map((p) => [p.numero, p.titulo, p.categoria]), [
    ["1", "Ratificación del carácter telemático de la sesión.", "tramite"],
    ["2", "Aprobación del acta de la sesión anterior", "tramite"],
    ["3", "Expediente 5556/2022. Licencia de Obras Mayor construcción garaje aparcamiento", "licencias"]
  ]);
});
