import { test } from "node:test";
import assert from "node:assert/strict";
import { keepItems } from "../src/juntaSync";
import type { SesionJunta } from "../src/junta";

const base: SesionJunta = { id: "x", version: 6, fecha: "2022-09-19", numero: null, tipo: "ordinaria", horario: null, presidente: "Romualdo Garrido Sánchez", asistentes: [], puntos: [], escaneada: false, dniVisibles: false };
const item = { numero: "1", titulo: "Aprobación del acta de la sesión anterior" } as SesionJunta["puntos"][number];

test("a new reading with no items keeps the old items, but never the old attendance: names once read with identity numbers are not published again", () => {
  const old = { ...base, version: 5, puntos: [item], asistentes: [{ nombre: "868c Ramón Peralías García", asiste: true }], dniVisibles: true };
  const fresh = { ...base, version: 7, asistentes: [{ nombre: "Ramón Peralías García", asiste: true }] };
  const kept = keepItems(old, fresh);
  assert.deepEqual(kept.puntos, [item]);
  assert.equal(kept.version, 7);
  assert.deepEqual(kept.asistentes, [{ nombre: "Ramón Peralías García", asiste: true }]);
  assert.equal(kept.dniVisibles, true);
});
