import assert from "node:assert/strict";
import { test } from "node:test";
import { buscarEn, limpiar, plano, preparar } from "../src/prensaTexto";
import type { Publicacion } from "../src/prensa";

const pub = (id: string, año: number): Publicacion => ({
  id, titulo: `Revista de Feria ${año}`, tipo: "Revista de Feria", año, mes: null,
  origen: `https://ayuntamientodegines.es/${id}.pdf`, fuente: "listado", encontradaEn: "2026-12-04",
});

test("plano keeps positions one to one with the cleaned text", () => {
  for (const s of ["Párroco Cotán González, 1975", "Peña «El Mani» 🎉 y Ñandú"]) {
    const t = limpiar(s);
    assert.equal(plano(t).length, t.length);
  }
  assert.equal(plano("José María CAÑO"), "jose maria caño");
});

test("limpiar joins words split at a line end", () => {
  assert.equal(limpiar("Agustín Ca-\nmino Durán\n jugó"), "Agustín Camino Durán jugó");
});

test("buscarEn finds whole phrases, ignores accents, newest first, links the page", () => {
  const textos = [
    preparar(pub("revista-de-feria-2007", 2007), ["portada", "una entrevista a AGUSTIN CAMINO DURAN, futbolista"]),
    preparar(pub("revista-de-feria-2016", 2016), ["Calle Agustín Camino Durán, 3", "Agustín Caminos"]),
  ];
  const hits = buscarEn(textos, "https://transparencia.gines.city", ["Agustín Camino Durán", "abc"], 10);
  assert.deepEqual(hits.map((h) => [h.id, h.pagina]), [["revista-de-feria-2016", 1], ["revista-de-feria-2007", 2]]);
  assert.equal(hits[1].copia, "https://transparencia.gines.city/archivo/prensa/revista-de-feria-2007.pdf#page=2");
  assert.equal(hits[1].origen, "https://ayuntamientodegines.es/revista-de-feria-2007.pdf#page=2");
  assert.match(hits[1].extracto, /AGUSTIN CAMINO DURAN, futbolista/);
  assert.equal(buscarEn(textos, "https://transparencia.gines.city", ["Camino Dur"], 10).length, 0); // whole words only
});
