import { test } from "node:test";
import assert from "node:assert/strict";
import { locator, registryKey, type DomiciliosData } from "../src/domicilios";
import type { MinorContract } from "../src/fiestas";

test("el nombre de una empresa, sin forma jurídica, tildes ni signos", () => {
  assert.equal(registryKey("RENTA DE MAQUINARIA,  S.L."), "rentademaquinaria");
  assert.equal(registryKey("Renta de Maquinaria SL"), "rentademaquinaria");
  assert.equal(registryKey("CRANON INVERSORA SOCIEDAD DE RESPONSABILIDAD LIMITADA"), "cranoninversora");
  assert.equal(registryKey("ESCUELA DE EQUITACIÓN EL CENTAURO, S.L."), "escueladeequitacionelcentauro");
  assert.equal(registryKey("X SOCIEDAD LIMITADA UNIPERSONAL"), "x");
  assert.equal(registryKey("X S.A.U."), "x");
  // The last letter of a name is not a legal form.
  assert.equal(registryKey("DAVINCIS DREAM CIRCUS l.l"), "davincisdreamcircusll");
  assert.equal(registryKey("LOS SAUCES SL"), "lossauces");
});

const entry = (fecha: string, municipio: string) => ({ fecha, municipio, fuente: `https://www.boe.es/diario_borme/txt.php?id=${fecha}`, entrada: "1" });
const data: DomiciliosData = {
  generado: "2026-12-14",
  fuente: "BORME",
  provincia: "SEVILLA",
  desde: "2009-01-01",
  hasta: "2026-12-11",
  municipio: "GINES",
  sociedades: {
    "SE 1": { nombres: ["MUDANZA SL"], domicilios: [entry("2015-03-02", "SEVILLA"), entry("2022-06-10", "GINES")] },
    "SE 2": { nombres: ["REPETIDA SL"], domicilios: [entry("2012-01-01", "GINES")] },
    "SE 3": { nombres: ["REPETIDA, S.L."], domicilios: [entry("2019-01-01", "BORMUJOS")] },
    "SE 5": { nombres: ["CORTADA SL"], domicilios: [entry("2012-01-01", "GINES"), { fecha: "2020-01-01", ilegible: true, fuente: "x", entrada: "3" }] },
    "SE 4": { nombres: ["VIEJO NOMBRE SL", "NUEVO NOMBRE SL"], domicilios: [entry("2010-05-05", "RINCONADA (LA)"), { fecha: "2020-02-02", provincia: "GRANADA", fuente: "x", entrada: "2" }] }
  }
};
const where = locator(data);
let n = 0;
const c = (adjudicatario: string, fecha: string | null, extra: Partial<MinorContract> = {}): MinorContract => ({ id: String(++n), expediente: null, titulo: "t", unidad: null, adjudicatario, importe: null, fecha, url: "", ...extra });

test("el domicilio vigente el día del contrato", () => {
  const list = [c("Mudanza, S.L.", "2014-01-01"), c("MUDANZA SL", "2020-01-01"), c("MUDANZA SL", "2022-06-10"), c("MUDANZA SL", null, { año: "2022" }), c("MUDANZA SL", null, { año: "2023" })];
  const s = where(list);
  assert.equal(s.get(list[0].id)?.tipo, "sinDato"); // before any office was published
  assert.deepEqual([s.get(list[1].id)?.tipo, (s.get(list[1].id) as { lugar: string }).lugar], ["fuera", "Sevilla"]);
  assert.equal(s.get(list[2].id)?.tipo, "aqui");
  assert.equal(s.get(list[3].id)?.tipo, "sinDato"); // moved during that year
  assert.equal(s.get(list[4].id)?.tipo, "aqui");
});

test("un domicilio que el BORME publicó cortado deja de saberse desde entonces", () => {
  const list = [c("CORTADA SL", "2015-01-01"), c("CORTADA SL", "2021-01-01")];
  const s = where(list);
  assert.equal(s.get(list[0].id)?.tipo, "aqui");
  assert.equal(s.get(list[1].id)?.tipo, "sinDato");
});

test("cambios de nombre, traslados a otra provincia, nombres repetidos, CIF y autónomos", () => {
  const list = [
    c("NUEVO NOMBRE SL", "2015-01-01"),
    c("NUEVO NOMBRE SL", "2021-01-01"),
    c("REPETIDA SL", "2020-01-01"),
    c("OTRA FORMA DE ESCRIBIRLA SL", "2023-01-01", { cif: "B00000000" }),
    c("MUDANZA SL", "2023-01-01", { cif: "B00000000" }),
    c("Adjudicatario 08PDD", "2023-01-01", { personaFisica: true }),
    c("ASOCIACION CULTURAL KM 28", "2023-01-01")
  ];
  assert.equal(where([c("MUDANZA SL", "2016-01-01")]).size, 1);
  const s = where(list);
  assert.equal((s.get(list[0].id) as { lugar: string }).lugar, "La Rinconada");
  assert.deepEqual([s.get(list[1].id)?.tipo, (s.get(list[1].id) as { lugar: string }).lugar], ["fuera", "provincia de Granada"]);
  assert.equal(s.get(list[2].id)?.tipo, "sinDato"); // two companies have had that name
  assert.equal(s.get(list[3].id)?.tipo, "aqui"); // the same CIF as MUDANZA SL
  assert.equal(s.get(list[5].id)?.tipo, "persona");
  assert.equal(s.get(list[6].id)?.tipo, "sinDato");
});
