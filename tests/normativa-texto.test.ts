import assert from "node:assert/strict";
import test from "node:test";
import { parseRegulation } from "../src/lawText";

const titles = (text: string) => parseRegulation(text).bloques.map((b) => [b.etiqueta, b.titulo]);

test("a Base heading in capitals that wraps onto a second line keeps both lines (Junta de Compensación, El Cortijuelo)", () => {
  const text = [
    "BASES DE ACTUACIÓN DE LA JUNTA DE COMPENSACIÓN",
    "BASE X. AFECCIÓN REAL DE LOS TERRENOS.",
    "La aprobación definitiva del proyecto de reparcelación producirá la afección real de las fincas.",
    "BASE XI. VALORACIÓN Y ADJUDICACIÓN DE LAS FINCAS",
    "RESULTANTES.",
    "• La valoración de las parcelas resultantes se efectuará con criterios objetivos y generales.",
    "Base 12. Plazos.",
    "Las derramas se pagarán en el plazo de un mes."
  ].join("\n");
  assert.deepEqual(titles(text).filter(([e]) => e.startsWith("Base")), [
    ["Base X", "Afección real de los terrenos"],
    ["Base XI", "Valoración y adjudicación de las fincas resultantes"],
    ["Base 12", "Plazos"]
  ]);
  const xi = parseRegulation(text).bloques.find((b) => b.etiqueta === "Base XI")!;
  assert.match(xi.parrafos.join(" "), /^• La valoración/);
});
