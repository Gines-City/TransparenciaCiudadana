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

// 21-02-2020 (JGL/2020/7), as typed: a comma after the first number, then plain "N." headings.
const FEB2020 =
  "1,- APROBACIÓN DEL ACTA DE LA SESIÓN ANTERIOR\nSe aprueba por unanimidad el acta de la sesión anterior.\n2. LICENCIAS DE OBRAS\nNo se presentaron.\n3. DECLARACIÓN DE EFICACIA DE ACTIVIDADES NO SUJETAS A CALIFICACIÓN AMBIENTAL\nNo se presentaron.\n4. DECLARACIÓN DE EFICACIA DE ACTIVIDADES SUJETAS A CALIFICACIÓN AMBIENTAL\nNo se presentaron.\n5. AUTORIZACIÓN DE GASTOS Y APROBACIÓN DE FACTURAS\nAyuntamiento de Gines\n\n5.1. AYUDAS ECONÓMICAS DE EMERGENCIA SOCIAL PARA EL\nALQUILER DE VIVIENDA HABITUAL\nSe presenta a la Junta de Gobierno Local, informe de la trabajadora social.\nPERCEPTORES CONCEPTO IMPORTE SOL. SUBV.\nZ,K, ALQUILER DE LA 250,00 € 250,00 €\nVisto el informe, la Junta de Gobierno Local acuerda por unanimidad de sus\nmiembros conceder las ayudas referidas.\n5.2.- APROBACIÓN DE BASES DEL CONCURSO DE RELATO “LA MAGIA\nDE LAS PALABRAS”.\nVistas las Bases presentadas por la Delegación de Cultura, la Junta de Gobierno Local\nacuerda, por unanimidad, aprobar las citadas Bases, por importe de 150,00 €.\n5.3.- APROBACIÓN DE DIETAS DE LOS MIEMBROS DEL JURADO DEL\nDESFILE DE DISFRACES Y CARRUAJES DEL CARNAVAL 2020.\nla Junta de Gobierno Local acuerda, por unanimidad, aprobar el citado gasto, por importe de 128,49 €.\n6. ASUNTOS VARIOS\nNo se presentaron ninguno.\n";

test("21-02-2020: «1,- APROBACIÓN DEL ACTA…» with a comma is item 1, and the session has its items", () => {
  const s = session(FEB2020);
  assert.deepEqual(s.puntos.map((p) => p.numero).filter((n) => !n.includes(".")), ["1", "2", "3", "4", "5", "6"]);
  assert.equal(s.puntos[0].titulo, "APROBACIÓN DEL ACTA DE LA SESIÓN ANTERIOR");
  assert.equal(s.puntos[0].categoria, "tramite");
});

test("21-02-2020: «5.1. AYUDAS…» (dot, no dash) is sub-item 5.1, before «5.2.-» and «5.3.-»", () => {
  const s = session(FEB2020);
  const subs = s.puntos.filter((p) => p.numero.startsWith("5."));
  assert.deepEqual(subs.map((p) => [p.numero, p.titulo, p.categoria, p.resultado, p.importe]), [
    ["5.1", "AYUDAS ECONÓMICAS DE EMERGENCIA SOCIAL PARA EL ALQUILER DE VIVIENDA HABITUAL", "ayudas", "favorable", 250],
    ["5.2", "APROBACIÓN DE BASES DEL CONCURSO DE RELATO “LA MAGIA DE LAS PALABRAS”.", "premios", "favorable", 150],
    ["5.3", "APROBACIÓN DE DIETAS DE LOS MIEMBROS DEL JURADO DEL DESFILE DE DISFRACES Y CARRUAJES DEL CARNAVAL 2020.", "premios", "favorable", 128.49]
  ]);
  // The heading itself agrees nothing: its sub-items do.
  assert.equal(s.puntos.find((p) => p.numero === "5")?.resultado, null);
});

test("«1.1 LÍNEA GENERAL…» in a document quoted under «1. Expediente …» is not a sub-item", () => {
  const s = session("1. Expediente 3313/2026. Aprobación de Memoria y Solicitud PPCOS 2026\nFavorable Tipo de votación: Ordinaria Tipo de mayoría: Unanimidad\nMEMORIA\n1.1. LÍNEA GENERAL DE INVERSIONES EN EL MUNICIPIO\n1. Denominación\n1.2. LÍNEA ESPECÍFICA DE INVERSIONES ACTUACIÓN 1\n");
  assert.deepEqual(s.puntos.map((p) => p.numero), ["1"]);
});

test("the title ends before «Se justifica la urgencia…» and «Se somete el borrador…»", () => {
  const s = session(
    "1.- Ratificación del carácter urgente de la sesión\nSe justifica la urgencia de la sesión debido a la necesidad de adoptar el acuerdo antes de la finalización\ndel plazo, se somete a votación, siendo aprobada por unanimidad.\n2.- Aprobación del acta de la sesión anterior\nSe somete el borrador del acta de la sesión anterior, que es aprobada por unanimidad.\n3.- Expediente 2704/2024. Solicitud subvención convocada por el IAJ para la realización de\nactuaciones en materia de juventud\nSe justifica la urgencia en la necesidad de solicitar en plazo la subvención.\nFavorable Tipo de votación: Unanimidad/Asentimiento\n"
  );
  assert.deepEqual(s.puntos.map((p) => p.titulo), [
    "Ratificación del carácter urgente de la sesión",
    "Aprobación del acta de la sesión anterior",
    "Expediente 2704/2024. Solicitud subvención convocada por el IAJ para la realización de actuaciones en materia de juventud"
  ]);
});

test("19-12-2023: «1.- Ratificar el carácter urgente de la sesión» (a verb, not «Ratificación») is item 1", () => {
  const s = session(
    "Ausencias:\n1. NOMBRE APELLIDO APELLIDO: «Atención de ciertas tareas de su cargo.»\nUna vez verificada por el Secretario la válida constitución del órgano, el Presidente abre sesión.\n1.- Ratificar el carácter urgente de la sesión\nSe justifica la urgencia de la sesión debido a la necesidad de adoptar el acuerdo antes de la finalización\ndel plazo. Planteada la justificación del carácter urgente de la sesión, se\nsomete a votación, siendo aprobada por la unanimidad de sus miembros presentes\nACUERDOS A ADOPTAR\n2.- Expediente 7083/2023. Solicitud Subvención Programa para el impulso a la Transformación\nDigital de Municipio y Entidades Locales Autónomas de la provincia de Sevilla.\nFavorable Tipo de votación: Unanimidad/Asentimiento\n"
  );
  assert.deepEqual(s.puntos.map((p) => [p.numero, p.titulo, p.categoria, p.resultado]), [
    ["1", "Ratificar el carácter urgente de la sesión", "tramite", "favorable"],
    ["2", "Expediente 7083/2023. Solicitud Subvención Programa para el impulso a la Transformación Digital de Municipio y Entidades Locales Autónomas de la provincia de Sevilla.", "subvenciones", "favorable"]
  ]);
});

test("the «ÍNDICE DE ANEXOS» at the end adds no items, and its documents are not the last item's text", () => {
  const s = session(
    "1.- Aprobación del acta de la sesión anterior\nFavorable Tipo de votación: Unanimidad/Asentimiento\nSe aprueba.\n2.- Expediente 3480/2026. Aprobación de las Bases de la “IX NOCHE DEL DEPORTE 2026”\nFavorable Tipo de votación: Unanimidad/Asentimiento\nEl Sr. Secretario da cuenta de la siguiente propuesta:\nPRIMERO. Aprobar las bases.\nÍNDICE DE ANEXOS ACTA JGL/2026/30\nA) APROBACIÓN ACTA SESION ANTERIOR\nB) ACUERDOS A ADOPTAR\n1. Expediente 3480/2026. Aprobación de las Bases de la “IX NOCHE DEL DEPORTE 2026”\n- Anexo 1. Declaración responsable\n3. Expediente 9999/2026. APROBACIÓN DE OTRA COSA DISTINTA\nAnexo 1\nQue la asociación CLUB DEPORTIVO es una entidad privada sin ánimo de lucro.\nPresupuesto total 3.306 €\n"
  );
  assert.deepEqual(s.puntos.map((p) => p.numero), ["1", "2"]);
  assert.equal(s.puntos[1].acuerdo, "Aprobar las bases.");
  assert.equal(s.puntos[1].importe, null);
});

test("31-10-2024: budget lines «3.-Concierto……………20.022,11 €» in an item are not items", () => {
  const s = session(
    "1.- Aprobación del acta de la sesión anterior\nFavorable Tipo de votación: Unanimidad\n2.- Expediente 8318/2024. SOLICITUD SUBVENCIONES DEL ÁREA DE CULTURA Y\nCIUDADANÍA PARA LA REALIZACIÓN DE LAS ACTIVIDADES CULTURALES\nMUNICIPALES\nFavorable Tipo de votación: Unanimidad\nSEGUNDO: Aprobar las memorias de las actividades que se pretenden ejecutar:\n1.-Certamen de Bandas “Villa de Gines”………………………………………..…….8.900,00 €\n2.-Gran Gala Lírica………………………………………..…….10.100,00 €\n3.- Contratación artística para “Una Pará en Gines 2025”………………………………..20.022,11 €\n4.- Contratación artística “Gines a la Luz de la Navidad”………………………………..20.000,00 €\nVista la propuesta por la Junta de Gobierno Local, se somete a votación, siendo aprobada por\nunanimidad de sus miembros presentes\n3.- Expediente 7513/2024. Ampliación del horario de cierre del establecimiento sito en la calle\nFray Ramón de Gines, nº 42, día 31 de octubre de 2024.\nFavorable Tipo de votación: Unanimidad\n4.- Expediente 8205/2024. Aprobación PROYECTO DE REFORMA DEL PATIO DE LA\nHACIENDA EL SANTO ÁNGEL\nFavorable Tipo de votación: Unanimidad\n"
  );
  assert.deepEqual(s.puntos.map((p) => [p.numero, p.titulo.split(".")[0]]), [
    ["1", "Aprobación del acta de la sesión anterior"],
    ["2", "Expediente 8318/2024"],
    ["3", "Expediente 7513/2024"],
    ["4", "Expediente 8205/2024"]
  ]);
});
