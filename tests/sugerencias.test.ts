import { test } from "node:test";
import assert from "node:assert/strict";
import { suggestions, type Hit, type Kind, type Results } from "../src/search";

const hit = (kind: Kind, title: string, n: number, extra: Partial<Hit> = {}): Hit => ({ kind, title, url: `https://example.org/${kind}/${n}`, date: null, text: "", meta: "", score: 100 - n, ...extra });
const results = (hits: Hit[]): Results => {
  const counts = { norma: 0, anuncio: 0, pleno: 0, junta: 0, contrato: 0, empresa: 0 } as Record<Kind, number>;
  for (const h of hits) counts[h.kind]++;
  return { query: "piscina", total: hits.length, hits, counts };
};

test("suggestions keep the best 3 of each kind, 9 in all, kinds in the order of their best hit", () => {
  const hits = [
    ...Array.from({ length: 5 }, (_, i) => hit("contrato", `Piscina ${i}`, i)),
    hit("empresa", "Mundo Piscinas", 5),
    ...Array.from({ length: 6 }, (_, i) => hit("junta", `Acuerdo piscina ${i}`, 6 + i)),
    ...Array.from({ length: 4 }, (_, i) => hit("anuncio", `Anuncio piscina ${i}`, 12 + i))
  ];
  const s = suggestions("piscina", results(hits), "https://example.org");
  assert.deepEqual(s.grupos.map((g) => g.tipo), ["contrato", "empresa", "junta", "anuncio"]);
  assert.deepEqual(s.grupos.map((g) => g.resultados.length), [3, 1, 3, 2]);
  assert.deepEqual(s.grupos.map((g) => g.total), [5, 1, 6, 4]);
  assert.equal(s.total, 16);
  assert.equal(s.grupos[0].resultados[0].url, "/contrato/0");
});

test("suggestions mark the query words in the title and give the date once", () => {
  const s = suggestions("piscina", results([
    hit("junta", "Licencia de obra para piscina", 1, { meta: "Junta de Gobierno del 07/03/2025", date: "2025-03-07" }),
    hit("anuncio", "Obras en la piscina", 2, { meta: "Anuncios", date: "2026-11-27" })
  ]));
  const [junta, anuncio] = s.grupos.map((g) => g.resultados[0]);
  assert.deepEqual(junta.marcas, [[22, 29]]); // "piscina"
  assert.equal(junta.detalle, "Junta de Gobierno del 07/03/2025");
  assert.equal(anuncio.detalle, "Anuncios · 27/11/2026");
  assert.equal(anuncio.url, "https://example.org/anuncio/2");
});

test("no results, no groups", () => {
  assert.deepEqual(suggestions("zzz", null), { q: "zzz", total: 0, grupos: [] });
});
