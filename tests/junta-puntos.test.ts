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
