// Junta de Gobierno Local: items, votes and results, from passages of real minutes (private
// persons replaced by NOMBRE APELLIDO APELLIDO; members of the Junta named, as elected officials).
//
//   npm test

import { strict as assert } from "node:assert";
import { test } from "node:test";
import { CATEGORIAS, parseJunta, voteOf } from "../src/junta";
import { renderJuntaSession } from "../src/juntaPages";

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

const numberedUpTo = (n: number) => Array.from({ length: n }, (_, k) => `${k + 1}.- Expediente ${k + 1}/2023. Aprobación ayuda económica.\nFavorable Tipo de votación: Unanimidad\n`).join("");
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

// 20-04-2026 (JGL/2026/19): no item has a number; each is a title, then its vote block.
test("20-04-2026: items without numbers are read from their vote blocks", () => {
  const s = session(
    "Una vez verificada por el Secretario la válida constitución del órgano, el Presidente abre sesión,\nprocediendo a la deliberación sobre los asuntos incluidos en el Orden del Día.\nA) APROBACIÓN ACTA SESION ANTERIOR\nNo hay asuntos\nB) ACUERDOS A ADOPTAR\nRatificación del carácter urgente de la sesión\nFavorable Tipo de votación: Unanimidad/Asentimiento\nResolución:\nSe justifica la urgencia de la presente sesión en la circunstancia de que la documentación necesaria\nhace imprescindible la adopción inmediata del acuerdo para no\ncausar perjuicio a los intereses municipales.\nRatificación del carácter telemátivo de la sesión\nFavorable Tipo de votación: Unanimidad/Asentimiento\nResolución:\nLa presente sesión se celebra mediante medios electrónicos y telemáticos.\nExpediente 3313/2026. Aprobación de Memoria y Solicitud PPCOS 2026\nFavorable Tipo de votación: Unanimidad/Asentimiento\nHechos y fundamentos de derecho:\nResolución:\nPRIMERO. Solicitar subvención para el Programa de Cooperación Municipal del Plan Provincial de\nCooperación en Obras y Servicios 2026 (PPOS), por importe total de 249.222,11 €.\nSEGUNDO. Aprobar la relación de actuaciones incluidas en la Memoria adjunta.\nDocumentos anexos:\nAnexo 1. MEMORIA DESCRIPTIVA Programa de Cooperación Municipal 2026\nC) ASUNTOS URGENTES\nNo hay asuntos\nÍNDICE DE ANEXOS ACTA JGL/2026/19\nB) ACUERDOS A ADOPTAR\n1. Expediente 3313/2026. Aprobación de Memoria y Solicitud PPCOS 2026\n"
  );
  assert.deepEqual(s.puntos.map((p) => [p.numero, p.titulo, p.resultado, p.votacion]), [
    ["1", "Ratificación del carácter urgente de la sesión", "favorable", "Unanimidad"],
    ["2", "Ratificación del carácter telemátivo de la sesión", "favorable", "Unanimidad"],
    ["3", "Expediente 3313/2026. Aprobación de Memoria y Solicitud PPCOS 2026", "favorable", "Unanimidad"]
  ]);
  assert.equal(s.puntos[2].importe, 249222.11);
});

test("30-04-2026: a two-line title without a number ends at the previous item's last sentence", () => {
  const s = session(
    "B) ACUERDOS A ADOPTAR\nExpediente 4047/2026. Aprobación de bases y solicitud de subvención del servicio de cultura\npara el fomento de recursos culturales.\nFavorable Tipo de votación: Unanimidad/Asentimiento\nPRIMERO. Aprobar las bases.\nVista la propuesta por la Junta de Gobierno Local, se somete a votación, siendo aprobada por\nunanimidad de sus miembros presentes.\nExpediente 3630/2026. Concesión de licencia de uso especial para la realización de la actividad\n“II Aniversario Motoclub” y para un servicio de ambigú en el Parque Municipal Concejala\nDolores Camino\nAyuntamiento de Gines\n\nFavorable Tipo de votación: Unanimidad/Asentimiento\nPRIMERO. Conceder la licencia.\n"
  );
  assert.deepEqual(s.puntos.map((p) => [p.numero, p.titulo]), [
    ["1", "Expediente 4047/2026. Aprobación de bases y solicitud de subvención del servicio de cultura para el fomento de recursos culturales."],
    ["2", "Expediente 3630/2026. Concesión de licencia de uso especial para la realización de la actividad “II Aniversario Motoclub” y para un servicio de ambigú en el Parque Municipal Concejala Dolores Camino"]
  ]);
  assert.equal(s.puntos[0].acuerdo, "Aprobar las bases.");
});

test("27-02-2026: an urgent matter without a number after «4.-» is item 5", () => {
  const s = session(
    "1.- Aprobación del acta de la sesión anterior\nFavorable Tipo de votación: Unanimidad\n2.- Expediente 6197/2023. APROBACIÓN PRÓRROGA CONTRATO DE SERVICIO\nFavorable Tipo de votación: Unanimidad\n3.- Expediente 455/2026. Licencia urbanística para legalización y ampliación\nFavorable Tipo de votación: Unanimidad\n4.- Expediente 3174/2021. Autorización cesión del contrato de concesión de servicio\nFavorable Tipo de votación: Unanimidad\nVista la propuesta por la Junta de Gobierno Local, se somete a votación, siendo aprobada por\nunanimidad de sus miembros presentes.\nC) ASUNTOS URGENTES\nExpediente 10254/2025. APROBACIÓN CONTRATO DE SUMINISTRO DE MATERIAL DE\nPINTURA PARA EL AYUNTAMIENTO DE GINES\nFavorable Tipo de votación: Unanimidad\nPRIMERO. Adjudicar el contrato.\n"
  );
  assert.deepEqual(s.puntos.map((p) => p.numero), ["1", "2", "3", "4", "5"]);
  assert.equal(s.puntos[4].titulo, "Expediente 10254/2025. APROBACIÓN CONTRATO DE SUMINISTRO DE MATERIAL DE PINTURA PARA EL AYUNTAMIENTO DE GINES");
  assert.equal(s.puntos[4].categoria, "contratacion");
});

test("18-11-2022: «Asunto Urgente 3: …» under «Inclusión por razones de urgencia…» is sub-item 3.3 (7.3 in those minutes)", () => {
  const s = session(
    "Aprobación del acta de la sesión anterior\nFavorable Tipo de votación: Unanimidad/Asentimiento\nSometido el borrador, se aprueba por unanimidad de los miembros asistentes.\nExpediente 6479/2022. Solicitud de Prestación de Servicios Sociales\nFavorable Tipo de votación: Unanimidad/Asentimiento\nLa junta de Gobierno Local por unanimidad de sus miembros aprueba la referida propuesta.\nInclusión por razones de urgencia de asuntos no comprendidos en el orden del día\nFavorable Tipo de votación: Unanimidad/Asentimiento\nEl Presidente introduce los siguientes asuntos para su consideración por la\nJunta de Gobierno:\nAsunto Urgente 1: Aprobación la certificación n.º 5 y 6 de “PAVIMENTACIÓN DE ACERADOS, REORDENACIÓN DE\nLA ZONA PARA APARCAMIENTOS E ILUMINACIÓN DE LA AVDA DE EUROPA EN GINES” , ejecutada por la\nempresa PENINSULAR DE OBRA CIVIL Y EDIFICACIÓN S.L, así como las facturas correspondientes\nFavorable Tipo de votación: Unanimidad/Asentimiento\nPor el Sr. Alcalde se somete directamente a la consideración de la Junta de Gobierno el asunto.\nAsunto Urgente 3: RESOLUCIÓN CONTRATO DE OBRA DE ADECUACIÓN DEL ESPACIO PÚBLICO UBICADO\nEN LA CALLE HAZA DE LIENDO, EN GINES (SEVILLA), EXPTE. 3568/2022.\nFavorable Tipo de votación: Unanimidad/Asentimiento\nPRIMERO. Resolver el contrato.\n"
  );
  assert.deepEqual(s.puntos.map((p) => [p.numero, p.titulo.slice(0, 40)]), [
    ["1", "Aprobación del acta de la sesión anterio"],
    ["2", "Expediente 6479/2022. Solicitud de Prest"],
    ["3", "Inclusión por razones de urgencia de asu"],
    ["3.1", "Aprobación la certificación n.º 5 y 6 de"],
    ["3.3", "RESOLUCIÓN CONTRATO DE OBRA DE ADECUACIÓ"]
  ]);
  assert.deepEqual(s.puntos[4].expedientes, ["3568/2022"]);
});

test("21-04-2023: matters without numbers under «3.- Inclusión por la vía de urgencia…» are 3.1, 3.2", () => {
  const s = session(
    "1.- Aprobación del acta de la sesión anterior\nSometido el borrador del acta, se aprueba por unanimidad.\n2.- Expediente 1/2023. Licencia de obras\nFavorable Tipo de votación: Unanimidad/Asentimiento\n3.- Inclusión por la vía de urgencia de asuntos no incluidos en el orden del día.\nAbierto el punto TERCERO del orden del día, de conformidad con el art. 113 ROF, el\nPresidente en uso de las atribuciones contenidas en el art. 82.3 ROF, toma la palabra para\nintroducir los siguientes asuntos\nExpediente 4261/2023. Inicio expediente contratación redacción PGOM.\nFavorable Tipo de votación: Unanimidad/Asentimiento\nVista la propuesta por la Junta de Gobierno Local, se somete a votación, siendo aprobada\npor unanimidad de sus miembros presentes.\nExpediente 5817/2022. Inicio expediente expropiación forzosa c/ Fray Ramón.\nFavorable Tipo de votación: Unanimidad/Asentimiento\nPRIMERO. Iniciar el expediente.\n"
  );
  assert.deepEqual(s.puntos.map((p) => [p.numero, p.titulo]), [
    ["1", "Aprobación del acta de la sesión anterior"],
    ["2", "Expediente 1/2023. Licencia de obras"],
    ["3", "Inclusión por la vía de urgencia de asuntos no incluidos en el orden del día."],
    ["3.1", "Expediente 4261/2023. Inicio expediente contratación redacción PGOM."],
    ["3.2", "Expediente 5817/2022. Inicio expediente expropiación forzosa c/ Fray Ramón."]
  ]);
});

test("a number the minutes repeat («2.-», «2.-», «3.-») is kept on both items, and each has its own anchor", () => {
  const s = session(
    "1.- Aprobación del acta de la sesión anterior\nFavorable Tipo de votación: Unanimidad\n2.- Expediente 584/2026. Ayuda Servicios Sociales.\nFavorable Tipo de votación: Unanimidad\nPRIMERO. Conceder la ayuda.\nVista la propuesta, se somete a votación, siendo aprobada por unanimidad de sus miembros presentes.\n2.- Expediente 220/2026. Ayuda Servicios Sociales\nFavorable Tipo de votación: Unanimidad\nPRIMERO. Conceder la ayuda.\nVista la propuesta, se somete a votación, siendo aprobada por unanimidad de sus miembros presentes.\n3.- Expediente 8888/2025. Aprobación del Plan de Seguridad y Salud del PROYECTO\nFavorable Tipo de votación: Unanimidad\n4. . Expediente 3784/2024. PRÓRROGA CONTRATO DE SERVICIO DE ASISTENCIA\nFavorable Tipo de votación: Unanimidad\n"
  );
  assert.deepEqual(s.puntos.map((p) => [p.numero, p.expedientes[0] ?? null]), [
    ["1", null],
    ["2", "584/2026"],
    ["2", "220/2026"],
    ["3", "8888/2025"],
    ["4", "3784/2024"]
  ]);
  const html = renderJuntaSession("https://example.org", { ...s, enlace: "", titulo: "" }, () => null);
  assert.match(html, /id="p-2"/);
  assert.match(html, /id="p-2-2"/);
});

test("a numbered title that a page break cuts in two is not two items", () => {
  const s = session(
    "10.- Inclusión por razones de urgencia de asuntos no comprendidos en el orden del día\n10.1.- Expediente 4878/2023. Prestaciones Económicas de Servicios Sociales\nFavorable Tipo de votación: Unanimidad\nVista la propuesta, se somete a votación, siendo aprobada por unanimidad de sus miembros presentes.\n10.2.- Expediente 3567/2022. Aprobar certificaciones obra de ADECUACIÓN DEL ESPACIO\nAyuntamiento de Gines\n\nPÚBLICO “PARQUE GUILLERMO ANTÚNEZ”, EN GINES (SEVILLA)\nFavorable Tipo de votación: Unanimidad\nPRIMERO. Aprobar las certificaciones.\n".replace(/^/, numberedUpTo(9))
  );
  assert.deepEqual(s.puntos.slice(9).map((p) => [p.numero, p.resultado]), [
    ["10", null],
    ["10.1", "favorable"],
    ["10.2", "favorable"]
  ]);
});

test("«Lo que es aceptado por la unanimidad…» and «por unaminidad» (sic): favourable, by unanimity", () => {
  const s = session(
    "1.- Ratificación del carácter telemático de la sesión.\nVisto el Capítulo V del Reglamento Orgánico del Ayuntamiento de Gines.\nLo que es aceptado por la unanimidad de los concejales presentes.\n2.- Expediente 4149/2024. Subvenciones Solicitadas a Otra Administración. Convocatoria PFEA\n2024.\nPlanteada la justificación del carácter urgente, se somete a votación, siendo aprobada por la unanimidad de sus miembros presentes\n3.- APROBACIÓN DE BASES DEL CONCURSO DE RELATO “LA MAGIA DE LAS PALABRAS”.\nVistas las Bases presentadas por la Delegación de Cultura, la Junta de Gobierno Local\nacuerda, por unaminidad, aprobar las citadas Bases.\n"
  );
  assert.deepEqual(s.puntos.map((p) => [p.numero, p.resultado, p.votacion]), [
    ["1", "favorable", "Unanimidad"],
    ["2", "favorable", "Unanimidad"],
    ["3", "favorable", "Unanimidad"]
  ]);
});

// 2020–2022: each urgent matter is announced before its number, and the announcement used to
// end the previous item.
const URGENT_2020 =
  "7.- INCLUSIÓN POR ORDEN DE URGENCIA DE ALGUN PUNTO NO INCLUIDO EN\nEL ORDEN DEL DIA\nAbierto el punto SÉPTIMO para la inclusión de asuntos que por razones de urgencia no hubieran\nsido comprendidos en el orden del día, de conformidad con el art. 113 ROF, el Presidente en uso\nde las atribuciones contenidas en el art. 82.3 ROF, toma la palabra para introducir los siguientes\nasuntos:\n" +
  "LICENCIA DE OBRAS EXPEDIENTE 3119/2021\nPor la Alcaldía se somete directamente a la consideración de la Junta de Gobierno el asunto,\njustificando la urgencia del mismo por la necesidad de concluir la tramitación del expediente.\nPuesta de manifiesto por la Secretaría la obligación de proceder a la votación de la urgencia en\nprimer lugar, se plantea la especial y previa declaración de urgencia del asunto, sometiéndose a votación y siendo aceptada\npor unanimidad de los presentes en la sesión, tras lo cual, aceptada la urgencia, por el Sr. Alcalde\nse da cuenta directamente de la propuesta, en los términos contenidos en el expediente, del que se\nda conocimiento, siendo aceptada por unanimidad:\n" +
  "7.1.- LICENCIA DE OBRAS EXPEDIENTE 3119/2021.\nPRIMERO .- Conceder licencia urbanística para Vivienda unifamiliar aislada.\nSEGUNDO.- Dar traslado de este acuerdo al interesado.\n" +
  "- APROBACIÓN DEL EXPEDIENTE DEL CONTRATO DE OBRA DE CONSTRUCCIÓN\nDE NUEVO GRADERÍO, Expte. 3954/2020 .\nLa urgencia para la tramitación de este punto en el orden del día de la Junta de Gobierno\nLocal, se basa en la necesidad de iniciar la tramitación de la contratación.\nVisto lo anterior, se plantea la\nespecial y previa declaración de urgencia del asunto, sometiéndose a votación y siendo aceptada\npor unanimidad de los presentes en la sesión.\n" +
  "7.2.- APROBACIÓN DEL EXPEDIENTE DEL CONTRATO DE OBRA DE\nCONSTRUCCIÓN DE NUEVO GRADERÍO\nPRIMERO.- Aprobar el expediente de contratación.\n";

test("2020–2022: an urgent matter's announcement before «7.2.-» is 7.2's, not 7.1's", () => {
  const s = session(`${numberedUpTo(6)}${URGENT_2020}`);
  const seven = s.puntos.filter((p) => p.numero.startsWith("7"));
  assert.deepEqual(seven.map((p) => [p.numero, p.resultado, p.votacion, p.expedientes]), [
    // The heading votes nothing: "siendo aceptada…" in it was the first matter's.
    ["7", null, null, []],
    ["7.1", "favorable", "Unanimidad", ["3119/2021"]],
    // Only the urgency was put to the vote: the minutes say nothing of the matter's vote.
    ["7.2", null, null, ["3954/2020"]]
  ]);
});

test("10-07-2020: «3. DECLARACIÓN DE EFICACIA…» with a plain dot, among «N.-» items, is item 3", () => {
  const s = session(
    "1.- APROBACIÓN DEL ACTA DE LA SESIÓN ANTERIOR\nSometido el borrador del acta, se aprueba por unanimidad.\n2.- LICENCIAS DE OBRAS\nNo se presentaron ninguna.\n3. DECLARACIÓN DE EFICACIA DE ACTIVIDADES NO SUJETAS A\nCALIFICACIÓN AMBIENTAL\nNo se presentaron ninguna.\n4. DECLARACIÓN DE EFICACIA DE ACTIVIDADES SUJETAS A CALIFICACIÓN\n4.1.- CAMBIO DE TITULARIDAD EN LA ACTIVIDAD DE TINTORERÍA\nVisto el informe, la Junta de Gobierno Local acuerda por unanimidad declarar la eficacia.\n5.- AUTORIZACIÓN DE GASTOS Y APROBACIÓN DE FACTURAS\n5.1.- FESTIVAL INTERNACIONAL DE CORTOMETRAJES GINES EN CORTO\nLa Junta de Gobierno Local acuerda por unanimidad aprobar el gasto.\n"
  );
  assert.deepEqual(s.puntos.map((p) => p.numero), ["1", "2", "3", "4", "4.1", "5", "5.1"]);
  assert.equal(s.puntos[2].titulo, "DECLARACIÓN DE EFICACIA DE ACTIVIDADES NO SUJETAS A CALIFICACIÓN AMBIENTAL");
});

test("17-09-2021: «1.- Sometido el borrador del acta…, se aprueba…» (no title) is item 1, and the items after it are read", () => {
  const s = session(
    "1.- Sometido el borrador del acta de la sesión celebrada el 10 de septiembre de 2021, se aprueba\npor unanimidad de los señores miembros asistentes.\n2.- LICENCIAS DE OBRAS\nNo se presentaron ninguna.\n3.- DECLARACIÓN DE EFICACIA DE ACTIVIDADES SUJETAS A CALIFICACIÓN.\nNo se presentaron ninguna.\n4.- AUTORIZACIÓN DE GASTOS Y APROBACIÓN DE FACTURAS..\n4.1.- APROBACIÓN PAGO FACTURA CENTRO ESPECIAL DE EMPLEO GINES\nLa Junta de Gobierno Local acuerda por unanimidad aprobar la factura.\n5.- ASUNTOS VARIOS.\nNo se presentaron.\n"
  );
  assert.deepEqual(s.puntos.map((p) => p.numero), ["1", "2", "3", "4", "4.1", "5"]);
  assert.deepEqual([s.puntos[0].categoria, s.puntos[0].resultado, s.puntos[0].votacion], ["tramite", "favorable", "Unanimidad"]);
});

test("09-09-2022: the one-word heading «3.- URGENCIA.» is item 3, over 3.1", () => {
  const s = session(
    "1.- Aprobación del acta de la sesión anterior\nSometido el borrador, se aprueba por unanimidad.\n2.- Expediente 4317/2022. Solicitud de Licencia de Obras Mayor\nPRIMERO. Conceder licencia urbanística.\n3.- URGENCIA.\nAbierto el punto SEXTO para la inclusión de asuntos que por razones de urgencia no hubieran\nsido comprendidos en el orden del día, toma la palabra para introducir los siguientes asuntos:\n3.1.- DESISTIMIENTO DEL PROCEDIMIENTO DE ADJUDICACIÓN DEL\nCONTRATO DE OBRA\nLa Junta de Gobierno Local acuerda por unanimidad desistir del procedimiento.\n"
  );
  assert.deepEqual(s.puntos.map((p) => [p.numero, p.titulo]), [
    ["1", "Aprobación del acta de la sesión anterior"],
    ["2", "Expediente 4317/2022. Solicitud de Licencia de Obras Mayor"],
    ["3", "URGENCIA."],
    ["3.1", "DESISTIMIENTO DEL PROCEDIMIENTO DE ADJUDICACIÓN DEL CONTRATO DE OBRA"]
  ]);
});

test("30-12-2020: «7.- INCLUSIÓN POR ORDEN DE URGENCIA…» after «5.- ASUNTOS VARIOS» (no 6) is item 7", () => {
  const s = session(
    "1.- Aprobación del acta de la sesión anterior\nSe aprueba por unanimidad.\n2.- LICENCIAS DE OBRAS\nNo se presentaron.\n3.- DECLARACIÓN DE EFICACIA DE ACTIVIDADES SUJETAS A CALIFICACIÓN\nNo se presentaron.\n4.- AUTORIZACIÓN DE GASTOS Y APROBACIÓN DE FACTURAS.\nNo se presentaron.\n5.- ASUNTOS VARIOS\nNo se presentaron.\n7.- INCLUSIÓN POR ORDEN DE URGENCIA DE ALGÚN PUNTO NO INCLUIDO EN\nEL ORDEN DEL DÍA\n7.1.- LICENCIA DE OBRASS. EXPTE. 5733/2020.\nLa Junta de Gobierno Local acuerda por unanimidad conceder la licencia.\n7. 2.- APROBACIÓN DE EMERGENCIA SOCIAL MUNICIPAL\nLa Junta de Gobierno Local acuerda por unanimidad conceder la ayuda.\n"
  );
  assert.deepEqual(s.puntos.map((p) => p.numero), ["1", "2", "3", "4", "5", "7", "7.1", "7.2"]);
});

test("29-11-2019: standing headings without numbers are items 1–6, over «5.1.-»", () => {
  const s = session(
    "A) PARTE RESOLUTIVA\nAprobación del acta de la sesión anterior\nSometido el borrador del acta de la sesión de fecha 22 de noviembre de 2019, se aprueba por\nunanimidad de los señores miembros asistentes.\nLICENCIAS DE OBRAS\nNo se presentaron ninguna\nDECLARACIÓN DE EFICACIA DE ACTIVIDADES NO SUJETAS A CALIFICACIÓN\nNo se presentaron ninguna\nDECLARACIÓN DE EFICACIA DE ACTIVIDADES SUJETAS A CALIFICACIÓN\nNo se presentaron ninguna\nAUTORIZACIÓN DE GASTOS Y APROBACIÓN DE FACTURAS\n5.1.-AYUDAS ECONÓMICAS DE EMERGENCIA SOCIAL PARA SUMINISTROS\nBÁSICOS DE LA VIVIENDA HABITUAL.\nLa Junta de Gobierno Local acuerda por unanimidad conceder las ayudas.\nASUNTOS VARIOS\nNo se presentaron.\n"
  );
  assert.deepEqual(s.puntos.map((p) => [p.numero, p.titulo]), [
    ["1", "Aprobación del acta de la sesión anterior"],
    ["2", "LICENCIAS DE OBRAS"],
    ["3", "DECLARACIÓN DE EFICACIA DE ACTIVIDADES NO SUJETAS A CALIFICACIÓN"],
    ["4", "DECLARACIÓN DE EFICACIA DE ACTIVIDADES SUJETAS A CALIFICACIÓN"],
    ["5", "AUTORIZACIÓN DE GASTOS Y APROBACIÓN DE FACTURAS"],
    ["5.1", "AYUDAS ECONÓMICAS DE EMERGENCIA SOCIAL PARA SUMINISTROS BÁSICOS DE LA VIVIENDA HABITUAL."],
    ["6", "ASUNTOS VARIOS"]
  ]);
  assert.equal(s.puntos[0].resultado, "favorable");
});

test("30-04-2026: the minutes' approval (no vote block) is item 1, and the next item is still read from its vote", () => {
  const s = session(
    "A) APROBACIÓN ACTA SESION ANTERIOR\nAprobación del acta de la sesión anterior\nSometido a votación el borrador del acta de la Junta de Gobierno Local de fecha 23 de abril de 2026,\nse aprueba por unanimidad de los miembros presentes.\nB) ACUERDOS A ADOPTAR\nExpediente 4047/2026. Aprobación de bases y solicitud de subvención del servicio de cultura\npara el fomento de recursos culturales.\nFavorable Tipo de votación: Unanimidad/Asentimiento\nPRIMERO. Aprobar las bases.\n"
  );
  assert.deepEqual(s.puntos.map((p) => [p.numero, p.titulo.slice(0, 41).trim()]), [
    ["1", "Aprobación del acta de la sesión anterior"],
    ["2", "Expediente 4047/2026. Aprobación de bases"]
  ]);
});

test("10-10-2025: an urgent item that repeats its title above its vote block stays one item", () => {
  const s = session(
    `${numberedUpTo(10)}**11.- Expediente 7536/2025. Aprobación de las Bases del Concurso de Fachadas Halloween\nSolidario 2025.**Por el Sr. Alcalde se somete directamente a la consideración de la Junta de\nGobierno el asunto, justificando la urgencia, siendo aceptada por unanimidad de los\npresentes en la sesión, tras lo cual, aceptada la urgencia, por el Sr. Alcalde se da cuenta directamente\nde la propuesta siguiente:\nExpediente 7536/2025. Aprobación de las Bases del Concurso de Fachadas Halloween Solidario\n2025. |\nFavorable Tipo de votación: Unanimidad/Asentimiento|\nPRIMERO. Aprobar las bases.\n`
  );
  assert.deepEqual(s.puntos.slice(10).map((p) => [p.numero, p.resultado]), [["11", "favorable"]]);
});

test("14-02-2019: «5º.-AUTORIZACIÓN DE GASTOS…» right after «3º.-» (the minutes skip 4) is item 5", () => {
  const s = session(
    "1º.- LECTURA Y APROBACIÓN, SI PROCEDE, DEL ACTA DE\nLA SESIÓN ANTERIOR.\nSe aprueba por unanimidad.\n2º.- LICENCIAS DE OBRAS.\nNo se presentaron.\n3º.- DECLARACIÓN DE EFICACIA DE ACTIVIDADES NO SUJETAS A\nCALIFICACIÓN AMBIENTAL.\n3.1.- PARA OFICINA EN EL POLÍGONO INDUSTRIAL SERVIALSA\nla Junta de Gobierno Local, por unanimidad de sus miembros acuerda:\nPRIMERO.- Declarar la eficacia.\n5º.-AUTORIZACIÓN DE GASTOS Y APROBACIÓN DE\nFACTURAS.\n5.1.- AYUDAS ECONÓMICAS DE EMERGENCIA SOCIAL\nLa Junta de Gobierno Local acuerda por unanimidad conceder las ayudas.\n"
  );
  assert.deepEqual(s.puntos.map((p) => p.numero), ["1", "2", "3", "3.1", "5", "5.1"]);
  assert.equal(s.puntos[4].titulo, "AUTORIZACIÓN DE GASTOS Y APROBACIÓN DE FACTURAS.");
});

test("19-08-2022: an application form's «4. AUTORIZACIÓN PADRÓN…» inside 3.1 is not item 4: 3.2 and 3.3 follow", () => {
  const s = session(
    "1. Ratificación del carácter telemático de la sesión\nSe aprueba por unanimidad de los miembros presentes.\n2. Aprobación del acta de la sesión anterior\nSometido el borrador, se aprueba por unanimidad.\n3.-INCLUSIÓN POR RAZONES DE URGENCIA DE ASUNTOS NO INCLUIDOS EN EL\nORDEN DEL DÍA.\n3.1-APROBACIÓN INSTRUCCIONES PROGRAMA DE EMERGENCIA SOCIAL\n(P.A.E.S) INCLUIDO EN EL PLAN PROVINCIAL DE REACTIVACIÓN ECONÓMICA Y\nSOCIAL 2022- PLAN ACTÚA\nANEXO I. SOLICITUD\n3. DATOS ECONÓMICOS DE LA UNIDAD FAMILIAR\nNOMBRE Y APELLIDOS\n4. AUTORIZACIÓN PADRÓN MUNICIPAL Y OTROS DOCUMENTOS OBRANTES\n SI  NO AUTORIZO a este Ayuntamiento a verificar las circunstancias.\n5. DATOS BANCARIOS\nENTIDAD BANCARIA: ____________________________________\n6. DECLARACIÓN, LUGAR, FECHA Y FIRMA\nLa Junta de Gobierno Local acuerda por unanimidad aprobar las instrucciones.\n3.2- REQUERIMIENTO PREVIO ADJUDICACIÓN CONTRATO DE OBRA DE\nADECUACIÓN DEL ESPACIO PÚBLICO\nLa Junta de Gobierno Local acuerda por unanimidad requerir la documentación.\n3.3- REQUERIMIENTO PREVIO ADJUDICACIÓN CONTRATO DE SUMINISTRO DE\nUNA PLATAFORMA\nLa Junta de Gobierno Local acuerda por unanimidad requerir la documentación.\n"
  );
  assert.deepEqual(s.puntos.map((p) => p.numero), ["1", "2", "3", "3.1", "3.2", "3.3"]);
});

test("20-12-2019: «2.1.- De conformidad con los informes…, se acuerda aprobar por unanimidad las siguientes licencias» (no title) has its result", () => {
  const s = session(
    "1.- Aprobación del acta de la sesión anterior\nSometido el borrador, se aprueba por unanimidad.\n2. LICENCIAS DE OBRAS\n2.1.- De conformidad con los informes del Sr. Arquitecto Municipal y Sra. Secretaria\nque obran en los respectivos expedientes, se acuerda aprobar por unanimidad las\nsiguientes licencias de obras:\n- Expte. 3825/2019 . NOMBRE APELLIDO APELLIDO para legalización de instalación de cubierta ligera,\nsegún proyecto técnico.\nLas obras presentan un presupuesto de 3.429,55 euros, aprobándose la\nsiguiente liquidación provisional.\n2.2.- De conformidad con los informes del Sr. Arquitecto Municipal y Sra. Secretaria\nque obran en los respectivos expedientes, se acuerda denegar por unanimidad las\nsiguientes licencias de obras:\n- Expte. 4013/2019 . NOMBRE APELLIDO APELLIDO para construcción de piscina, según proyecto.\n"
  );
  const [a, b] = s.puntos.filter((p) => p.numero.startsWith("2."));
  assert.deepEqual([a.resultado, a.votacion, a.categoria, a.expedientes], ["favorable", "Unanimidad", "licencias", ["3825/2019"]]);
  // A licence refused is an agreement adopted: to refuse it.
  assert.deepEqual([b.resultado, b.votacion], ["favorable", "Unanimidad"]);
  assert.match(b.acuerdo ?? "", /^denegar por unanimidad las siguientes licencias de obras/);
});

test("a list of licences adds up its budgets in cents: 3.429,55 + 9.019,08 = 12.448,63", () => {
  const s = session(
    "1.- Aprobación del acta de la sesión anterior\nSe aprueba.\n2.- LICENCIAS DE OBRAS\n2.1.- De conformidad con los informes del Sr. Arquitecto Municipal, se acuerda aprobar por unanimidad las\nsiguientes licencias de obras:\n- Expte. 3825/2019 . NOMBRE APELLIDO APELLIDO para legalización de cubierta, según proyecto técnico.\nLas obras presentan un presupuesto de 3.429,55 euros.\n- Expte. 5373/2019 . NOMBRE APELLIDO APELLIDO para ampliación de vivienda, según proyecto básico.\nLas obras presentan un presupuesto de 9.019,08 euros.\n"
  );
  assert.equal(s.puntos.find((p) => p.numero === "2.1")?.importe, 12448.63);
});

test("23-09-2022: «…por unanimidad de sus miembros adopta del siguiente acuerdo:» (sic) and «adopta los siguiente acuerdos» are agreements adopted", () => {
  const s = session(
    "1.- Aprobación del acta de la sesión anterior\nSometido el borrador, se aprueba por unanimidad.\n2.- Expediente 4590/2022. Licencia de Obras Mayor.\nDe conformidad con los informes del Sr. Arquitecto Municipal y la Sra. Secretaria que obran\nen los respectivos expedientes, la Junta de Gobierno Local por unanimidad de sus miembros\nadopta del siguiente acuerdo:\nPRIMERO .- Conceder licencia urbanística a la mercantil ZARCO 2000, S.L.U. para construcción de vivienda\nunifamiliar aislada.\n3.- Expediente 4600/2019. Memoria Justificativa\nVistos los antecedentes, la Junta de gobierno Local, por unanimidad de sus miembros asistentes, adopta los siguiente acuerdos:\nPRIMERO.- Aprobar la Memoria Justificativa.\n"
  );
  assert.deepEqual(s.puntos.slice(1).map((p) => [p.resultado, p.votacion, p.acuerdo]), [
    ["favorable", "Unanimidad", "Conceder licencia urbanística a la mercantil ZARCO 2000, S.L.U. para construcción de vivienda unifamiliar aislada."],
    ["favorable", "Unanimidad", "Aprobar la Memoria Justificativa."]
  ]);
});

test("«Ratificación del catácter telemático», «…carácter telepático», «…telemátivo» (sic) are procedural", () => {
  const s = session(
    "1.- Ratificación del catácter telemático de la sesión.\nVisto el Capítulo V del Reglamento Orgánico.\n2.- Ratificación del carácter telepático de la sesión.\nVisto el Capítulo V del Reglamento Orgánico.\n3.- Ratificación del carácter telemátivo de la sesión\nVisto el Capítulo V del Reglamento Orgánico.\n4.- Expediente 4470/2026. Ratificación del “CONVENIO DE COLABORACIÓN ENTRE LA UNIVERSIDAD Y EL AYUNTAMIENTO”\nPRIMERO. Ratificar el convenio.\n"
  );
  assert.deepEqual(s.puntos.map((p) => p.categoria), ["tramite", "tramite", "tramite", "convenios"]);
});

test("13-01-2024: the index of an instruction read in an item («1.-CONTENIDO… 2.- FORMA… 5.- TRAMITACIÓN…») and its sections are not items", () => {
  const s = session(
    "1.- Aprobación del acta de la sesión anterior\nSometido el borrador, se aprueba por unanimidad.\n2.- Dación de cuenta de la Instrucción de Secretaría sobre presentación de expedientes.\nPor la Sra. Secretaria se da cuenta de la Instrucción, el tenor literal siguiente:\nCon tal objeto se dicta la presente Instrucción en la que se abordan los aspectos que se reseñan en el\nsiguiente:\nINDICE\n1.-CONTENIDO MÍNIMO DEL EXPEDIENTE ADMINISTRATIVO .\n2.- FORMA DE REMISIÓN ELECTRÓNICA.(GESTIONA)\n3.-.EMISIÓN DE INFORMES PRECEPTIVOS POR LA SECRETARÍA GENERAL .\n4.-PLAZOS MÁXIMOS PARA LA REMISIÓN DE EXPEDIENTES.\n5.- TRAMITACIÓN DE ASUNTOS FUERA DEL ORDEN DEL DÍA.\n1.-CONTENIDO MÍNIMO DEL EXPEDIENTE ADMINISTRATIVO .\nSe entiende por expediente administrativo el conjunto ordenado de documentos.\n2.- FORMA DE REMISIÓN ELECTRÓNICA.(GESTIONA)\nLos expedientes se remitirán por Gestiona.\n3.-.EMISIÓN DE INFORMES PRECEPTIVOS POR LA SECRETARÍA GENERAL\nLos informes se emitirán en diez días.\n4.-PLAZOS MÁXIMOS PARA LA REMISIÓN DE EXPEDIENTES\nCinco días antes de la sesión.\n5.- TRAMITACIÓN DE ASUNTOS FUERA DEL ORDEN DEL DÍA.\nSolo por urgencia motivada.\nLos miembros de la Junta de Gobierno Local toman conocimiento de la citada instrucción.\n3.- Expediente 100/2024. Aprobación de facturas.\nSe aprueba por unanimidad.\n"
  );
  assert.deepEqual(s.puntos.map((p) => [p.numero, p.titulo.slice(0, 20)]), [
    ["1", "Aprobación del acta "],
    ["2", "Dación de cuenta de "],
    ["3", "Expediente 100/2024."]
  ]);
});

test("17-11-2023: a plan's table of contents («3.- FINALIDAD 9», «4. OBJETIVOS 9») is not an item", () => {
  const s = session(
    "1.- Aprobación del acta de la sesión anterior\nSe aprueba por unanimidad.\n2.- Expediente 4020/2023. Aprobación del PLAN PARA LA MEJORA DE LA CONTRATACIÓN\nFavorable Tipo de votación: Unanimidad\nPRIMERO. Aprobar el documento denominado PLAN PARA LA MEJORA DE LA CONTRATACIÓN, que dice:\n1.- INTRODUCCIÓN: LA CONTRATACIÓN PÚBLICA. 3\n2.- GINES, SU AYUNTAMIENTO Y LA CONTRATACIÓN 5\n3.- FINALIDAD 9\n4. OBJETIVOS 9\n5. MEDIDAS 9\n6.- INDICADORES 18\n1.- INTRODUCCIÓN: LA CONTRATACIÓN PÚBLICA .\nLa contratación pública es un instrumento.\n"
  );
  assert.deepEqual(s.puntos.map((p) => p.numero), ["1", "2"]);
});

test("06-03-2025: the sections of a report quoted from «“ 1.- ANTECEDENTES» to its closing ” are not items; «3.- Expediente…» after it is", () => {
  const s = session(
    "1.- Aprobación del acta de la sesión anterior\nSe aprueba por unanimidad.\n2.- Expediente 6179/2024. CALIFICACIÓN AMBIENTAL DESFAVORABLE DE LA\nAMPLIACIÓN DE LA ACTIVIDAD\nFavorable Tipo de votación: Unanimidad\nVisto el informe del técnico:\n“ 1.- ANTECEDENTES Y OBJETO\nSe solicita calificación ambiental.\n2. NORMATIVA DE APLICACIÓN.\nLey 7/2007.\n3.- DOCUMENTACIÓN APORTADA\nProyecto técnico.\n4. SUFICIENCIA DE LA DOCUMENTACIÓN.\n5.- ANÁLISIS DE LA DOCUMENTACIÓN PRESENTADA.\nNo se justifica.\n6.- CONCLUSIÓN\nSe informa DESFAVORABLE hasta la subsanación de las deficiencias detectadas.”\nPRIMERO. Calificar desfavorablemente la actividad.\n3.- Expediente 9865/2024. REQUERIMIENTO PREVIO ADJUDICACIÓN DEL CONTRATO\nFavorable Tipo de votación: Unanimidad\nPRIMERO. Requerir la documentación.\n"
  );
  assert.deepEqual(s.puntos.map((p) => [p.numero, p.titulo.slice(0, 24)]), [
    ["1", "Aprobación del acta de l"],
    ["2", "Expediente 6179/2024. CA"],
    ["3", "Expediente 9865/2024. RE"]
  ]);
});

test("«Sometidos los borradores de las actas…, se aprueban por unanimidad» (plural) is a favourable result", () => {
  const s = session(
    "1.- Aprobación del acta de la sesión anterior\nSometidos los borradores de las actas de las sesiones de la Junta de Gobierno Local de fechas 22 y 26 de octubre de 2026, se aprueban por unanimidad de los miembros presentes.\n2.- Expediente 100/2026. Aprobación de facturas.\nQuedan aprobadas por unanimidad las facturas.\n"
  );
  assert.deepEqual(s.puntos.map((p) => [p.resultado, p.votacion]), [["favorable", "Unanimidad"], ["favorable", "Unanimidad"]]);
});

test("2019: «la Junta de Gobierno Local adopta por unanimidad [de sus miembros] el siguiente acuerdo» is an agreement adopted", () => {
  const s = session(
    "1.- Aprobación del acta de la sesión anterior\nSe aprueba por unanimidad.\n2.- ADJUDICACIÓN DEL CONTRATO DE SERVICIO DE LIMPIEZA.\nEn uso de las competencias delegadas por Resolución de Alcaldía 2019-0834, la Junta de Gobierno Local adopta por unanimidad el siguiente acuerdo:\nPRIMERO . - Adjudicar el contrato a la mercantil LIMPIEZAS GINES, S.L.\n3.- APROBACIÓN DEL EXPEDIENTE DE CONTRATACIÓN.\nVisto que en 2019 se acordó delegar esta competencia en la Junta de Gobierno Local, adopta por unanimidad de sus miembros el siguiente acuerdo :\nPrimero. Aprobar el expediente de contratación.\n"
  );
  assert.deepEqual(s.puntos.slice(1).map((p) => [p.resultado, p.votacion]), [
    ["favorable", "Unanimidad"],
    ["favorable", "Unanimidad"]
  ]);
});

test("«Sometida la urgencia a votación, se aprueb a por unanimidad» (a word split in the PDF) is a favourable result", () => {
  const s = session("1.- RATIFICACIÓN DE LA URGENCIA.\nLa urgencia viene determinada por la necesidad de acelerar la tramitación.\nSometida la urgencia a votación, se aprueb a por unanimidad de los señores miembros asistentas.\n2.- Expediente 100/2021. Solicitud de subvención.\nSe aprueba por unanimidad.\n");
  assert.deepEqual(s.puntos[0].resultado, "favorable");
});

test("15-12-2020: «L a urgencia para la tramitación de este punto…» (split in the PDF) is the next item's preamble, not the open item's result", () => {
  const s = session(
    "1.- Aprobación del acta de la sesión anterior\nSe aprueba por unanimidad.\n2.- INCLUSIÓN POR RAZONES DE URGENCIA DE ASUNTOS NO COMPRENDIDOS EN EL ORDEN DEL DÍA.\n2.1.- LICENCIA DE OBRAS. EXPTE. 4817/2020.\nDe conformidad con los informes, esta Alcaldía propone a la Junta de Gobierno Local la\nadopción del siguiente acuerdo:\nPRIMERO .- Conceder licencia urbanística.\nSEGUNDO. - Dar traslado de este acuerdo al interesado.\nAPROBACIÓN DE LAS INSTRUCCIONES DE USO DE LAS INSTALACIONES DEPORTIVAS.\nL a urgencia para la tramitación de este punto en el orden del día de la Junta de Gobierno Local,\nla justifica el Sr. Concejal-Delegado de Deportes.\nVisto lo anterior, se plantea la especial y previa declaración de urgencia del asunto, sometiéndose a votación y siendo aceptada\npor unanimidad de los presentes en la sesión, tras lo cual, aceptada la urgencia, por el Sr.\nConcejal se da cuenta directamente de la propuesta formulada desde su Concejalía, en los\ntérminos contenidos en el expediente, del que se da conocimiento, siendo aceptada por\nunanimidad:\n2.2.- APROBACIÓN DE LAS INSTRUCCIONES DE USO DE LAS INSTALACIONES DEPORTIVAS.\nPROPUESTA. PRIMERO. Aprobación de Instrucciones.\n"
  );
  const [a, b] = s.puntos.slice(2);
  assert.deepEqual([a.numero, a.resultado, a.votacion], ["2.1", null, null]);
  assert.doesNotMatch(a.texto ?? "", /urgencia/);
  assert.deepEqual([b.numero, b.resultado, b.votacion], ["2.2", "favorable", "Unanimidad"]);
});

test("a law cited in the text («…por el que se aprueba el Reglamento…», «aprobado por el Real Decreto…») is not the board's decision", () => {
  const s = session(
    "1.- Aprobación del acta de la sesión anterior\nSe aprueba por unanimidad.\n2.- ACTIVIDAD DE TALLER DE CARROCERÍA EN LA CALLE TECNOLOGÍA.\nDe conformidad con el Real Decreto 2568/1986, de 28 de noviembre, por el que se aprueba el Reglamento de Organización,\nFuncionamiento y Régimen Jurídico de las Entidades Locales, y el Reglamento de Bienes, aprobado por el Decreto 18/2006,\nla Alcaldía pone en conocimiento de la Junta de Gobierno Local la declaración responsable presentada.\nLa Junta de Gobierno Local queda enterada.\n"
  );
  assert.equal(s.puntos[1].resultado, null);
});

test("13-01-2024: «C.1.- Expediente…», «C.2.- Expediente…» and «D) …» «1.- Instrucción…» are the session's next items", () => {
  const s = session(
    "1. Aprobación de las actas de las sesiones de 21 y 28 de Diciembre de 2023.\nSometidos los borradores de las actas, se aprueban por unanimidad.\nB) ACUERDOS A ADOPTAR\nNo hay asuntos\nC) ASUNTOS URGENTES\nDe conformidad con el art. 113 ROF, el Presidente toma la palabra para introducir los siguientes asuntos:\nC.1.- Expediente 7245/2023. Prestaciones Económicas de Servicios Sociales\nFavorable Tipo de votación: Unanimidad/Asentimiento\nPRIMERO.- Aprobar la Ayuda Económica de Emergencia Social Municipal.\nVista la propuesta, se somete a votación, siendo aprobada por unanimidad de sus miembros presentes.\nC.2.- Expediente 7322/2023. Prestaciones Económicas de Servicios Sociales\nFavorable Tipo de votación: Unanimidad/Asentimiento\nPRIMERO.- Aprobar la Ayuda Económica de Emergencia Social Municipal.\nD) DAR CONOCIMIENTO ASUNTOS SECRETARIA\n1.- Instrucción de Secretaria: Confección, contenido, tramitación y presentación de expedientes\nadministrativos que deban someterse a Pleno y Junta de Gobierno Local.\nPor la Sra. Secretaria se da cuenta de la Instrucción de Secretaría.\nLos miembros de la Junta de Gobierno Local toman conocimiento de la citada instrucción.\n"
  );
  assert.deepEqual(s.puntos.map((p) => [p.numero, p.titulo.slice(0, 29), p.resultado]), [
    ["1", "Aprobación de las actas de la", "favorable"],
    ["2", "Expediente 7245/2023. Prestac", "favorable"],
    ["3", "Expediente 7322/2023. Prestac", "favorable"],
    ["4", "Instrucción de Secretaria: Co", null]
  ]);
});

test("«A) … 1.- Expediente X» then «B) … 1.- Expediente X» (the agenda repeated) stays one item", () => {
  const s = session("1.- Expediente 6505/2023. APROBACIÓN MEMORIA DESCRIPTIVA\nB) ACUERDOS A ADOPTAR\n1.- Expediente 6505/2023. APROBACIÓN MEMORIA DESCRIPTIVA\nFavorable Tipo de votación: Unanimidad\nPRIMERO. Aprobar la memoria.\n");
  assert.deepEqual(s.puntos.map((p) => p.numero), ["1"]);
});

test("the agreement starts at «PRIMERO . -» or «Primero.» (2019, 2023), not at a «se acordó…» before it", () => {
  const s = session(
    "1.- Aprobación del acta de la sesión anterior\nSe aprueba por unanimidad.\n2.- ADJUDICACIÓN DEL CONTRATO DE SERVICIO DE LIMPIEZA.\nLa Junta de Gobierno Local adopta por unanimidad el siguiente acuerdo:\nPRIMERO . - Adjudicar el contrato a la mercantil LIMPIEZAS GINES, S.L.\nSEGUNDO . - Notificar.\n3.- APROBACIÓN DEL EXPEDIENTE DE CONTRATACIÓN.\nVisto que en 2019 se acordó delegar esta competencia en la Junta de Gobierno Local, adopta por unanimidad de sus miembros el siguiente acuerdo :\nPrimero. Aprobar el expediente de contratación.\nSegundo. Publicar en el perfil del contratante.\n"
  );
  assert.deepEqual(s.puntos.slice(1).map((p) => p.acuerdo), ["Adjudicar el contrato a la mercantil LIMPIEZAS GINES, S.L.", "Aprobar el expediente de contratación."]);
});

test("16-12-2022: «10. Inclusión por razones de urgencia…» (a dot among «N.-») and «10.1. Asunto Urgente . Expediente…» are items", () => {
  const s = session(
    `${numberedUpTo(9)}10. Inclusión por razones de urgencia de asuntos no incluidos en el orden del día\n10.1. Asunto Urgente . Expediente 3043/2022. MODIFICACIÓN DEL CONTRATO DE\nSERVICIO DE AYUDA A DOMICILIO\nFavorable Tipo de votación: Unanimidad\nPRIMERO. Aprobar el expediente 3043/2022.\n10.2.- Asunto urgente: APROBACIÓN DEL EXPEDIENTE DEL CONTRATO DE SERVICIO DE\nELABORACIÓN DE COMIDAS\nFavorable Tipo de votación: Unanimidad\nPRIMERO. Aprobar el expediente de contratación.\n`
  );
  assert.deepEqual(s.puntos.map((p) => p.numero).slice(-4), ["9", "10", "10.1", "10.2"]);
  assert.equal(s.puntos.find((p) => p.numero === "10.1")?.titulo, "Asunto Urgente. Expediente 3043/2022. MODIFICACIÓN DEL CONTRATO DE SERVICIO DE AYUDA A DOMICILIO");
});

test("2019–2022: a sub-item in capitals with no dot or dash after its number («5.1 AYUDAS…», «12.1 ACEPTACIÓN…») is an item, not part of the heading", () => {
  const s = session(
    "1.- APROBACIÓN DEL ACTA DE LA SESIÓN ANTERIOR.\nSe aprueba por unanimidad.\n2.- AUTORIZACIÓN DE GASTOS Y APROBACIÓN DE FACTURAS\n2.1 AYUDAS ECONÓMICAS DE EMERGENCIA SOCIAL PARA EL ALQUILER DE VIVIENDA HABITUAL\nLa Junta de Gobierno Local acuerda por unanimidad conceder las ayudas.\n2.2 AYUDAS ECONÓMICAS DE EMERGENCIA SOCIAL PARA SUMINISTROS\nLa Junta de Gobierno Local acuerda por unanimidad conceder las ayudas.\n3.- INCLUSIÓN POR LA VIA DE URGENCIA DE ASUNTOS NO INCLUIDOS EN EL\nORDEN DEL DÍA.\n3.1 ACEPTACIÓN DE CONCESIÓN PROVISIONAL DE SUBVENCIÓN LINEA 5:\nVista la propuesta por Junta de Gobierno Local, se somete a votación, siendo aprobada por unanimidad.\n3.2.- APROBACIÓN DEL EXPEDIENTE DEL CONTRATO DE SERVICIOS PARA LA\nINSTALACIÓN DE ALARMAS\nVista la propuesta por Junta de Gobierno Local, se somete a votación, siendo aprobada por unanimidad.\n3.2 Por medio de cerramientos de estética acorde con el lugar.\n"
  );
  assert.deepEqual(s.puntos.map((p) => [p.numero, p.titulo.slice(0, 24)]), [
    ["1", "APROBACIÓN DEL ACTA DE L"],
    ["2", "AUTORIZACIÓN DE GASTOS Y"],
    ["2.1", "AYUDAS ECONÓMICAS DE EME"],
    ["2.2", "AYUDAS ECONÓMICAS DE EME"],
    ["3", "INCLUSIÓN POR LA VIA DE "],
    ["3.1", "ACEPTACIÓN DE CONCESIÓN "],
    ["3.2", "APROBACIÓN DEL EXPEDIENT"]
  ]);
});

test("13-10-2023: the Mayor's motion on paper after the last urgent matter («Toma la palabra el Sr. Alcalde… propuesta… referida a…») is its own item", () => {
  const s = session(
    "1.- Aprobación del acta de la sesión anterior\nSe aprueba por unanimidad.\n2.- Inclusión por la vía de urgencia de asuntos nos incluidos en el orden del día.\n2.1.- Expediente 4932/2023. INICIO EXPEDIENTE DE CONTRATACIÓN CONCESIÓN\nFavorable Tipo de votación: Unanimidad/Asentimiento\nPrimero.- Aprobar el expediente de contratación.\nVista la propuesta por la Junta de Gobierno Local, s e somete a votación, siendo\naprobada por unanimidad de sus miembros presentes.\nToma la palabra el Sr. Alcalde presidente que presenta a la secretaria una propuesta en soporte\npapel a la que se acompaña un plano, referida a la asignación de nombres a las calles en el\nsitio “El Cortijuelo” manifestando la urgencia en adoptar ese acuerdo por el compromiso con\nlos vecinos del lugar.\n“ El Ayuntamiento de Gines, como administración local con competencias en la nomenclatura…\nACUERDO\nPRIMERO. Aprobar inicialmente la propuesta de designación de la Calle Hermanos\nVega Olivares.\nSEGUNDO. Abrir un periodo de información pública.”\nVista la propuesta por la Junta de Gobierno Local, s e somete a votación, siendo\naprobada por unanimidad de sus miembros presentes.\n"
  );
  assert.deepEqual(s.puntos.slice(2).map((p) => [p.numero, p.titulo, p.resultado, p.votacion, p.acuerdo]), [
    ["2.1", "Expediente 4932/2023. INICIO EXPEDIENTE DE CONTRATACIÓN CONCESIÓN", "favorable", "Unanimidad", "Aprobar el expediente de contratación."],
    ["2.2", "Asignación de nombres a las calles en el sitio “El Cortijuelo”", "favorable", "Unanimidad", "Aprobar inicialmente la propuesta de designación de la Calle Hermanos Vega Olivares."]
  ]);
});

test("an aid named in the proposal and again in the agreement («por un importe total de 235,20 €») counts once; an aid denied has no amount", () => {
  const s = session(
    "1.- Aprobación del acta de la sesión anterior\nSe aprueba por unanimidad.\n2.- Expediente 7245/2023. Prestaciones Económicas de Servicios Sociales\nFavorable Tipo de votación: Unanimidad/Asentimiento\nSe realiza Propuesta de Gasto a Dª. I T N en concepto de Ayuda para desplazamiento por un importe total de 235,20 €.\nPRIMERO.- Aprobar la Ayuda Económica de Emergencia Social Municipal a Dª I T N por un importe total de\n235,20 €.\nSEGUNDO.-Dar traslado de este acuerdo a Intervención.\n3.- Expediente 6496/2024. Prestaciones Económicas de Servicios Sociales\nFavorable Tipo de votación: Unanimidad/Asentimiento\nVista la solicitud de ayuda de D. R , por un importe de 187,77 €.\nPRIMERO .- DENEGAR la Ayuda Económica de Emergencia Social Municipal solicitada por D. R por superar los ingresos\nde la unidad familiar el límite (1,5 veces el IPREM en el momento de solicitud): 1.519,68 € \".\nSEGUNDO .-Dar traslado para su conocimiento y efectos a la persona interesada.\n"
  );
  assert.deepEqual(s.puntos.slice(1).map((p) => [p.categoria, p.importe]), [["ayudas", 235.2], ["ayudas", null]]);
});

test("«URGENCIA.», «INCLUSIÓN POR RAZÓN DE URGENCIA…» and «CONSIDERACIÓN POR RAZÓN DE URGENCIA…» are procedural; «Aprobación del acta de designación del coordinador de seguridad y salud» is a contract's", () => {
  const s = session(
    "1.- Aprobación del acta de la sesión anterior\nSe aprueba por unanimidad.\n2.- Expediente 1735/2022. APROBACIÓN DEL ACTA DE DESIGNACIÓN DEL COORDINADOR DE SEGURIDAD Y SALUD DE LAS OBRAS DEL PLAN PROVINCIAL\nFavorable Tipo de votación: Unanimidad\nPRIMERO. Aprobar el acta.\n3.- CONSIDERACIÓN POR RAZÓN DE URGENCIA DE ALGÚN ASUNTO NO COMPRENDIDO EN EL ORDEN DEL DÍA.\nNo hay.\n4.- URGENCIA.\nSe declara la urgencia por unanimidad.\n5.- INCLUSIÓN POR RAZÓN DE URGENCIA DE ALGÚN PUNTO NO INCLUIDO EN EL ORDEN DEL DÍA\nNo hay.\n"
  );
  assert.deepEqual(s.puntos.map((p) => p.categoria), ["tramite", "contratacion", "tramite", "tramite", "tramite"]);
});

test("works certifications, contract changes, framework agreements, safety plans, appeals and service concessions are contracts", () => {
  const titles = [
    "Expediente 3537/2025. Aprobación Certificación 8va Obra de la Casa de la Juventud",
    "Expediente 3537/2025. Modificación Contrato Obra Casa de la Juventud",
    "Expediente 4990/2024. ACUERDO MARCO SUMINISTRO CARPAS",
    "Expediente 6685/2022. Contrataciones APROBACIÓN DE PLANES DE SEGURIDAD Y SALUD EN EL TRABAJO",
    "Expediente 3229/2025. Aprobación informe recurso especial en materia de contratación",
    "Expediente 1113/2023. Contrato ayuda a domicilio a personas dependientes en el municipio de Gines.",
    "Expediente 2658/2025. Aprobación de la actuación proyectada en el Centro de Servicios Sociales Comunitarios",
    "Expediente 2541/2021. Adquisición vehículo emergencias para Protección Civil",
    "Expediente 2020/2019. CONCESIÓN DE SERVICIO PARA LA GESTIÓN DE LA ESCUELA INFANTIL MUNICIPAL"
  ];
  const s = session(titles.map((t, k) => `${k + 1}.- ${t}\nFavorable Tipo de votación: Unanimidad\nPRIMERO. Aprobar.\n`).join(""));
  assert.deepEqual(s.puntos.map((p) => p.categoria), titles.map(() => "contratacion"));
});

test("PPCOS, «Subevnción» (sic), the provincial calls for local entities and the FEAR fund are grants; «emergencias sociales» and Covid food aid are social aid", () => {
  const titles = [
    ["Expediente 3313/2026. APROBACIÓN DE MEMORIA Y SOLICITUD PPCOS 2026", "subvenciones"],
    ["Expediente 4862/2026. Subevnción para la modernización y sostenibilidad de las Bibliotecas Públicas Municipales", "subvenciones"],
    ["Expediente 5497/2026. Convocatoria destinada a Entidades Locales de la provincia de Sevilla en el año 2026", "subvenciones"],
    ["Expediente 6104/2026. PROGRAMA PARA LA PREVENCIÓN DE LA EXCLUSIÓN SOCIAL 2026", "subvenciones"],
    ["Expediente 6505/2023. APROBACIÓN MEMORIA DESCRIPTIVA FINAL PROGRAMA MUNICIPAL MAS SEVILLA", "subvenciones"],
    ["Expediente 8954/2024. REQUERIMIENTO PREVIO ADJUDICACIÓN DEL CONTRATO DE OBRA DEL PLAN MÁS SEVILLA", "contratacion"],
    ["Expediente 7796/2026. Programa Extraordinario de gestión municipal de emergencias sociales (denegación ayuda)", "ayudas"],
    ["Expediente 1307/2020. APROBACIÓN AYUDAS ALIMENTARIAS EMERGENCIA COVID 19", "ayudas"]
  ];
  const s = session(titles.map(([t], k) => `${k + 1}.- ${t}\nFavorable Tipo de votación: Unanimidad\nPRIMERO. Aprobar.\n`).join(""));
  assert.deepEqual(s.puntos.map((p) => p.categoria), titles.map(([, c]) => c));
});

test("legalising works, events and small concerts, public space use are licences; allotments, cemetery plots and lending premises are municipal property; works at the cemetery stay contracts", () => {
  const titles = [
    ["Expediente 3753/2024. Legalización obras en calle Amigos de Gines nº 16", "licencias"],
    ["Expediente 3293/2025. CALIFICACIÓN AMBIENTA FAVORABLE ACTIVIDAD: BAR", "licencias"],
    ["Expediente 1772/2026. OCUPACIÓN ESPACIO PÚBLICO EN EL PARQUE MUNICIPAL DOLORES CAMINO", "licencias"],
    ["Expediente 798/2026. Autorizaciones Especiales para la Celebración de Espectáculos y Evento. DENEGACIIÓN", "licencias"],
    ["Expediente 8476/2024. DENEGACIÓN ACTUACIÓN EVENTO PEQUEÑO FORMATO.", "licencias"],
    ["Expediente 975/2024. AUTORIZACIÓN ACTIVIDAD OCASIONAL ESPECTÁCULO PÚBLICO CIRCO.", "licencias"],
    ["Expediente 5283/2023. CONCESIÓN DIRECTA APROVECHAMIENTO ESPECIAL DOMINIO PÚBLICO. AMBIGÚ", "licencias"],
    ["Expediente 5967/2022. APROBACIÓN DEFINITIVA DE SOLICITUDES ADMITIDAS PARA LA AUTORIZACIÓN DE USO Y DISFRUTE DE HUERTOS", "patrimonio"],
    ["Expediente 5725/2022. Regularizaciones de Cementerio", "patrimonio"],
    ["Expediente 2695/2025. Aprobación de la actuación proyectada en el Cementerio Municipal San José", "contratacion"]
  ];
  const s = session(titles.map(([t], k) => `${k + 1}.- ${t}\nFavorable Tipo de votación: Unanimidad\nPRIMERO. Aprobar.\n`).join(""));
  assert.deepEqual(s.puntos.map((p) => p.categoria), titles.map(([, c]) => c));
});

test("«Imposición y Ordenación de Tributos» is taxes; «APROBACIÓN INICIAL CONTRATO OBRA…» and the home-help service's price per hour are contracts", () => {
  const titles = [
    ["Expediente 4327/2024. Imposición y Ordenación de Tributos", "tributos"],
    ["Expediente 3307/2025. APROBACIÓN INICIAL CONTRATO OBRA REURBANIZACIÓN VIALES", "contratacion"],
    ["Expediente 4329/2023. MODIFICACIÓN PRECIO HORA SERVICIO AYUDA A DOMICILIO.", "contratacion"]
  ];
  const s = session(titles.map(([t], k) => `${k + 1}.- ${t}\nFavorable Tipo de votación: Unanimidad\nPRIMERO. Aprobar.\n`).join(""));
  assert.deepEqual(s.puntos.map((p) => p.categoria), titles.map(([, c]) => c));
});

test("planning (estudios de detalle, sistema de compensación, expropiación, the PGOM's participation plan) is «Urbanismo»; the contract to draft the PGOM stays a contract", () => {
  const titles = [
    ["Expediente 5978/2025. Aprobación inicial Estudio de Detalle en la calle del Aire n.º 15.", "urbanismo"],
    ["Expediente 14/2023. Aprobación de establecimiento del sistema de compensación de propietario único, U.E. 3", "urbanismo"],
    ["Expediente 5817/2022. Inicio expediente expropiación forzosa c/ Fray Ramón.", "urbanismo"],
    ["Expediente 4261/2023. Aprobación del Programa de Trabajo y el Plan de Participación Ciudadana presentados por la redactora", "urbanismo"],
    ["Expediente 4261/2023. Inicio expediente contratación redacción PGOM.", "contratacion"]
  ];
  const s = session(titles.map(([t], k) => `${k + 1}.- ${t}\nFavorable Tipo de votación: Unanimidad\nPRIMERO. Aprobar.\n`).join(""));
  assert.deepEqual(s.puntos.map((p) => p.categoria), titles.map(([, c]) => c));
  assert.equal(CATEGORIAS.urbanismo.nombre, "Urbanismo");
});

test("events the council organises are «Fiestas y eventos»; their public prices, agreements and private permits keep their category; «FIESTAS LOCALES» (public holidays) is not an event", () => {
  const titles = [
    ["Expediente 4376/2026. Aprobación “VIII OPEN TENIS GINES”", "eventos"],
    ["Expediente 4298/2024. NOCHE DEL DEPORTE.", "eventos"],
    ["Expediente 3103/2024. Fiestas (Planificación, Organización o Celebración)", "eventos"],
    ["Expediente 1879/2023. Aprobar el proyecto \"XXII Festival Flamenco “Nuestras Raíces Flamencas”.", "eventos"],
    ["Expediente 6355/2025. Aprobación el establecimiento de precios públicos para el evento", "tributos"],
    ["Expediente 7039/2024. Aprobación convenio de colaboración organización evento ENCUENTRO", "convenios"],
    ["Expediente 1833/2025. Autorización celebración de la III Edición del Festival de Música", "licencias"],
    ["Expediente 3424/2023. FIESTAS LOCALES 2024.", "otros"]
  ];
  const s = session(titles.map(([t], k) => `${k + 1}.- ${t}\nFavorable Tipo de votación: Unanimidad\nPRIMERO. Aprobar.\n`).join(""));
  assert.deepEqual(s.puntos.map((p) => p.categoria), titles.map(([, c]) => c));
});

test("«Sometida el borrador…» / «Sometidas las actas…» start the item's text, not its title; «se apruebas» (sic) is favourable", () => {
  const s = session(
    "1.- Aprobación del acta de la sesión anterior\nSometida el borrador del acta de la sesión del día 28 de agosto de 2020, se aprueba por\nunanimidad de los señores miembros asistentes.\n2.- Aprobación del acta de la sesión anterior\nSometidas las actas de las sesiones de los días 1 y 3, se aprueban por unanimidad.\n3.- Aprobación del acta de la sesión anterior\nSometido el borrador del acta de la sesión celebrada el día 6 de octubre de 2020, se apruebas por unanimidad de los sres. asistentes.\n"
  );
  assert.deepEqual(s.puntos.map((p) => [p.titulo, p.resultado, p.votacion]), [
    ["Aprobación del acta de la sesión anterior", "favorable", "Unanimidad"],
    ["Aprobación del acta de la sesión anterior", "favorable", "Unanimidad"],
    ["Aprobación del acta de la sesión anterior", "favorable", "Unanimidad"]
  ]);
});

test("the minutes' approval: «Se aprueba por unanimidad…», «S ometido…», «El acta de la sesión…» are its text; «aprobándose ambas por unanimidad» is favourable, «aprobándose la siguiente liquidación» is not", () => {
  const s = session(
    "1.- Aprobación del acta de la sesión anterior\nSe aprueba por unanimidad de los miembros asistentes el acta de la sesión celebrada el día 20 de\ndiciembre de 2024.\n2.- Aprobación del acta de la sesión anterior\nS ometido el borrador de la sesión celebrada el día 20 de enero de 2023, se aprueba por\nunanimidad de los miembros asistentes.\n3.- Aprobación del acta de la sesión anterior\nEl acta de la sesión celebrada el día 15 de octubre de 2024, se aprueba por unanimidad de los señores\nmiembros asistentes en lo que respecta a los asuntos resolutorios.\n4.- Aprobación del acta de la sesión anterior\nSe someten los borradores de las actas de 16 y 30 de agosto de 2024, aprobándose ambas por unanimidad de los señores miembros asistentes.\n5.- LICENCIAS DE OBRAS\nEsta Alcaldía propone a la Junta de Gobierno Local la adopción del siguiente acuerdo:\nPRIMERO .- Conceder licencia urbanística. Las obras presentan un presupuesto de 243.185,20 euros, aprobándose la siguiente liquidación provisional.\n"
  );
  assert.deepEqual(s.puntos.map((p) => [p.titulo, p.resultado]), [
    ["Aprobación del acta de la sesión anterior", "favorable"],
    ["Aprobación del acta de la sesión anterior", "favorable"],
    ["Aprobación del acta de la sesión anterior", "favorable"],
    ["Aprobación del acta de la sesión anterior", "favorable"],
    ["LICENCIAS DE OBRAS", null]
  ]);
});

test("2020: «La Junta de Gobierno, por unanimidad, adoptó el siguiente acuerdo» and «…adoptó, por unanimidad, el siguiente acuerdo: - Aprobación…» are agreements adopted; an earlier session's agreement is not", () => {
  const s = session(
    "1.- Aprobación del acta de la sesión anterior\nSe aprueba por unanimidad.\n2.- APROBACIÓN AYUDA EMERGENCIA MUNICIPAL POR COVID.\nInforme Social de la Trabajadora Social de los Servicios Sociales Comunitarios.\nLa Junta de Gobierno, por unanimidad, adoptó el siguiente acuerdo:\nPRIMERO .- Aprobar la Ayuda Económica de Emergencia Social del Covid-19.\n3.- BASES DEL MERCADILLO DE SEGUNDA MANO\nVista la propuesta de la Concejala-Delegada, la Junta de\nGobierno Local adoptó, por unanimidad, el siguiente acuerdo:\n- Aprobación de las Bases para el Mercadillo de Segunda Mano que se celebrará el próximo 8 de Noviembre de 2020.\n4.- EXTINCIÓN DE LICENCIAS DE ECOHUERTOS.\nLa Junta de Gobierno Local, en sesión celebrada el día 14 de febrero de 2020, adoptó el siguiente acuerdo: iniciar expediente.\nLa Alcaldía propone la adopción del siguiente acuerdo: PRIMERO.- Desestimar las alegaciones.\n"
  );
  assert.deepEqual(s.puntos.slice(1).map((p) => [p.resultado, p.votacion, p.acuerdo?.slice(0, 40) ?? null]), [
    ["favorable", "Unanimidad", null],
    ["favorable", "Unanimidad", "- Aprobación de las Bases para el Mercad"],
    [null, null, "Desestimar las alegaciones."]
  ]);
});

test("31/07/2020, 6.1: the amount is in the third clause («Tercero. Aprobar el gasto siguiente… VALOR ESTIMADO… 1.028.925,63 €») and the suppliers in the background; the agreement shown is still the first clause", () => {
  const s = session(
    "1.- Aprobación del acta de la sesión anterior\nSe aprueba por unanimidad.\n2.- APROBACIÓN E INICIO DE EXPEDIENTE DE CONTRATACIÓN DEL SUMINISTRO DE ELECTRICIDAD\nNúmero de expediente: 2671/2020\nTipo de Contrato: Contrato basado en el Acuerdo Marco para la contratación del suministro de\nelectricidad de la Central de Contratación de la FEMP.\nDicho Acuerdo marco se adjudicó para los Lotes 1, 2, 3, 4, 5, 6 y 7 a IBERDROLA CLIENTES,\nS.A.U, ENDESA ENERGÍA, S.A.U. y GAS NATURAL COMERCIALIZADORA, S.A. con\nfecha de 21 de mayo de 2019.\nLa Junta de Gobierno Local, por unanimidad, adopta los siguientes acuerdos:\nPrimero . Aprobar el presente expediente de contratación de Contrato Basado en el\nAcuerdo Marco para la contratación del suministro de electricidad en alta y baja tensión de la\nCentral de Contratación de la FEMP.\nSegundo. Aprobar que la tramitación la adjudicación y ejecución del contrato basado se\nregirán por los Pliegos que rigen el Acuerdo Marco.\nTercero. Aprobar el gasto siguiente con cargo a las partidas presupuestarias 165 22100\ny 933 22100 del presupuesto municipal vigente:\n- PRESUPUESTO ANUAL DE LICITACIÓN (SIN IVA): 342.975,21 EUROS\n- IMPORTE DEL IVA ANUAL: 72.024,79 €\n- PRESUPUESTO BASE DE LICITACIÓN: 415.000 €\n- VALOR ESTIMADO DE LICITACIÓN (INCLUYENDO PRÓRROGAS) (SIN IVA):\n1.028.925,63 €\nCuarto .- Aprobar el documento de invitación para la contratación.\n"
  );
  const p = s.puntos[1];
  assert.equal(p.importe, 1028925.63);
  assert.deepEqual(p.empresas, ["IBERDROLA CLIENTES, S.A.U", "ENDESA ENERGÍA, S.A.U.", "GAS NATURAL COMERCIALIZADORA, S.A."]);
  assert.match(p.acuerdo!, /^Aprobar el presente expediente de contratación .* FEMP\.$/);
});

test("the first clause's amount wins when it names one: a later clause's larger figure, or a second agreement in the same item, does not replace it", () => {
  const s = session(
    "1.- Aprobación del acta de la sesión anterior\nSe aprueba por unanimidad.\n2.- APROBAR CERTIFICACIONES OBRA PARQUE\nLa Junta de Gobierno Local por unanimidad adopta el siguiente acuerdo:\nPRIMERO .- Aprobar la certificación n.º 5 de ADECUACIÓN DEL ESPACIO PÚBLICO, ejecutada por la\nempresa FPB 2015 SLU por importe de 9.335,83 €.\nSEGUNDO .- Dar cuenta de las certificaciones anteriores, por importes de 21.870,27€, 33.924,48 € y 45.686,51 €, que ya han sido abonadas.\n"
  );
  assert.equal(s.puntos[1].importe, 9335.83);
});

test("an insurance's cover or limit is not an amount of the item: «cobertura … 600.000€ por siniestro», «Límite de indemnización: 10.000.000 €», «cubre un máximo de 1202,24 €»", () => {
  const s = session(
    "1.- Aprobación del acta de la sesión anterior\nSe aprueba por unanimidad.\n2.- REQUERIMIENTO ADJUDICACIÓN DEL CONTRATO DE BARRA\nLa Junta de Gobierno Local por unanimidad adopta el siguiente acuerdo:\nPRIMERO.- Clasificar las ofertas presentadas por el orden decreciente.\nSEGUNDO.- Requerir al licitador un seguro de responsabilidad civil de Actividades Recreativas con una cobertura igual o superior a 600.000€ por siniestro y año, con un sublímite por victima de 150.000€. Canon ofertado: 3.600,00 euros.\n3.- ADJUDICACIÓN DEL CONTRATO DE SEGUROS\nLa Junta de Gobierno Local por unanimidad adopta el siguiente acuerdo:\nPRIMERO.- Adjudicar el contrato.\nSEGUNDO.- VALOR ESTIMADO : Noventa y seis mil euros ( 96.000,00 € ). Mejoras: 2.- Límite de indemnización: 10.000.000 € (Diez millones de euros).\n4.- AUTORIZACIÓN ACTIVIDAD OCASIONAL\nLa Junta de Gobierno Local por unanimidad adopta el siguiente acuerdo:\nPRIMERO.- Autorizar la actividad ocasional.\nSEGUNDO.- La póliza de seguro cubre un máximo de 1202,24 € para un aforo máximo de 800 personas. Consta el pago de la tasa por ocupación de la vía pública por importe de 1.124,40 euros.\n"
  );
  assert.deepEqual(s.puntos.slice(1).map((p) => p.importe), [3600, 96000, 1124.4]);
});

test("an impossible year in the title takes the session number's year (JGL/2021/33, '28 JULIO 2921')", async () => {
  const { dateFromTitle, fechaConNumero } = await import("../src/junta");
  const hoy = new Date("2026-12-05T00:00:00Z");
  const titled = dateFromTitle("ACTA DE JUNTA DE GOBIERNO 28 JULIO 2921. PORTAL DE TRANSPARENCIA.");
  assert.equal(titled, "2921-07-28");
  assert.equal(fechaConNumero(titled, "JGL/2021/33", hoy), "2021-07-28");
  assert.equal(fechaConNumero(titled, null, hoy), null);
  assert.equal(fechaConNumero("2026-12-30", "JGL/2026/50", hoy), "2026-12-30");
  assert.equal(fechaConNumero("2027-01-02", "JGL/2026/58", hoy), "2027-01-02");
});
