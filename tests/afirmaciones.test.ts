import assert from "node:assert/strict";
import { test } from "node:test";
import { type Afirmacion, bloquesDe, enPagina, extraer, ivaDe, jsonDe, loadAfirmaciones, runAfirmaciones } from "../src/afirmaciones";
import { candidatos, coberturaDesde, type Hecho, indexar, mismoImporte, runCruce, veredicto } from "../src/afirmacionesCruce";
import { vistas } from "../src/dijeron";
import type { Publicacion } from "../src/prensa";

const PAGE6 =
  "Finalizan las obras del nuevo comedor del CEIP Ntra. Sra. de Belén. Desde el Ayuntamiento de Gines se mantiene una fuerte apuesta por la mejora de los centros educativos, finalizando los trabajos de construcción del nuevo comedor del CEIP Nuestra Señora de Belén. El nuevo comedor, de 57 m² útiles, suponiendo una inversión superior a los 40.000€ + IVA sufragada con cargo íntegro al Remanente de Tesorería del Ayuntamiento de Gines.";
const HISTORY = "EL PERIÓDICO DE LA HISTORIA 1907. El actual cementerio, una espléndida donación de cuatro vecinos de Gines.";

const pub = (extra: Partial<Publicacion> = {}): Publicacion => ({
  id: "el-periodico-de-gines-2026-10", titulo: "El Periódico de Gines · Octubre 2026", tipo: "El Periódico de Gines", año: 2026, mes: 10,
  origen: "https://example.invalid/p.pdf", fuente: "sondeo", encontradaEn: "2026-10-30",
  copia: { clave: "prensa/x.pdf", bytes: 1, sha256: "a", guardadoEn: "2026-10-30" },
  ...extra
});

class MemoryKV {
  data = new Map<string, string>();
  async get(key: string, type?: string) {
    const v = this.data.get(key);
    return v === undefined ? null : type === "json" ? JSON.parse(v) : v;
  }
  async put(key: string, value: string) {
    this.data.set(key, value);
  }
}

test("bloquesDe keeps pages about the council doing something, numbered as in the PDF", () => {
  const blocks = bloquesDe([HISTORY, PAGE6, "Agenda cultural: cine de verano."]);
  assert.equal(blocks.length, 1);
  assert.deepEqual(blocks[0].paginas, [2]);
  assert.match(blocks[0].texto, /^=== Página 2 ===/);
});

test("bloquesDe splits long issues into blocks under the size limit", () => {
  const long = `${PAGE6} `.repeat(20); // ~8,000 characters a page
  const blocks = bloquesDe([long, long, long, long]);
  assert.ok(blocks.length >= 2);
  assert.deepEqual(blocks.flatMap((b) => b.paginas), [1, 2, 3, 4]);
  assert.ok(blocks.every((b) => b.texto.length <= 14_000 + 9_100));
});

test("enPagina: a passage from the page, reflowed, is found; an invented one is not", () => {
  assert.ok(enPagina("finalizando los trabajos de construcción del nuevo comedor del CEIP Nuestra Señora de Belén", PAGE6) > 0.9);
  assert.ok(enPagina("Finalizando   los trabajos de\nconstrucción del NUEVO comedor", PAGE6) > 0.9);
  assert.ok(enPagina("se construirá una piscina cubierta en el parque municipal", PAGE6) < 0.3);
});

test("ivaDe reads VAT next to the amount, not from the model", () => {
  assert.equal(ivaDe(PAGE6, 40000), "sin");
  assert.equal(ivaDe("un presupuesto de 125.000 euros, IVA incluido", 125000), "con");
  assert.equal(ivaDe("con una inversión de 2 millones (IVA incluido)", 2_000_000), "con");
  assert.equal(ivaDe("una inversión de 15.000 euros", 15000), null);
});

test("jsonDe takes the object or the first {...} of the text", () => {
  assert.deepEqual(jsonDe({ a: 1 }), { a: 1 });
  assert.deepEqual(jsonDe('Aquí está:\n```json\n{"a":[1]}\n```'), { a: [1] });
  assert.equal(jsonDe("nada"), null);
});

const fakeAi = (answer: unknown) => ({ run: async () => ({ response: answer, usage: { prompt_tokens: 100, completion_tokens: 50 } }) }) as unknown as Ai;

test("extraer keeps claims whose passage is on a page of the block, and fixes the page", async () => {
  const paginas = [HISTORY, PAGE6];
  const [block] = bloquesDe(paginas);
  const r = await extraer(
    fakeAi({
      afirmaciones: [
        { pagina: 1, tipo: "hecho", que: "Nuevo comedor del CEIP Nuestra Señora de Belén, terminado", cita: "finalizando los trabajos de construcción del nuevo comedor del CEIP Nuestra Señora de Belén", importe: 40000, financiacion: "Remanente de Tesorería", plazo: "", lugar: "CEIP Nuestra Señora de Belén", tema: "educacion" },
        { pagina: 2, tipo: "anuncio", que: "Piscina cubierta", cita: "se construirá una piscina cubierta en el parque municipal de Gines", importe: 0, tema: "deportes" },
        { pagina: 2, tipo: "hecho", que: "Algo", cita: "", tema: "educacion" }
      ]
    }),
    pub(),
    block,
    paginas
  );
  assert.equal(r.afirmaciones.length, 1);
  assert.equal(r.descartadas, 2);
  const a = r.afirmaciones[0];
  assert.equal(a.pagina, 2);
  assert.equal(a.importe, 40000);
  assert.equal(a.iva, "sin");
  assert.equal(a.plazo, null);
  assert.match(a.id, /^el-periodico-de-gines-2026-10#[0-9a-f]{10}$/);
});

test("runAfirmaciones reads newest first, block by block, and resumes", async () => {
  const kv = new MemoryKV();
  const pubs = [pub({ id: "old", año: 2023, mes: 1 }), pub({ id: "new", año: 2026, mes: 10 })];
  const texts: Record<string, string[]> = { old: [PAGE6], new: [PAGE6, PAGE6.replace("comedor", "gimnasio")] };
  const deps = {
    ai: fakeAi({ afirmaciones: [] }),
    texto: async (id: string) => texts[id] ?? null,
    budgetAllows: async () => true,
    record: async () => {},
    calls: 1
  };
  const first = await runAfirmaciones(kv as unknown as KVNamespace, pubs, deps);
  assert.deepEqual(first.issues, ["new"]);
  const state = await loadAfirmaciones(kv as unknown as KVNamespace);
  assert.equal(state.publicaciones.new.hechos, 1);
  assert.equal(state.publicaciones.old, undefined);
  await runAfirmaciones(kv as unknown as KVNamespace, pubs, { ...deps, calls: 5 });
  const after = await loadAfirmaciones(kv as unknown as KVNamespace);
  assert.equal(after.publicaciones.old.hechos, after.publicaciones.old.bloques);
});

// ---------------------------------------------------------------------------------------------
// Matching

const claim = (extra: Partial<Afirmacion> = {}): Afirmacion => ({
  id: "x#1", pub: "el-periodico-de-gines-2026-10", pagina: 6, tipo: "hecho", tema: "educacion",
  que: "Nuevo comedor del CEIP Nuestra Señora de Belén, terminado",
  cita: "finalizando los trabajos de construcción del nuevo comedor del CEIP Nuestra Señora de Belén",
  importe: 40000, iva: "sin", financiacion: null, plazo: null, lugar: "CEIP Nuestra Señora de Belén",
  ...extra
});

const hechos: Hecho[] = [
  { id: "junta:1", fuente: "Junta de Gobierno", titulo: "APROBACIÓN REFORMADO DE PROYECTO DE ADECUACIÓN DE SERVICIO DE COMEDOR ESCOLAR EN EL CEIP NTRA. SRA. DE BELÉN", texto: "", fecha: "2026-07-23", importe: 48355.74, url: "/junta-de-gobierno/1#p-3" },
  { id: "menor:2", fuente: "contrato menor", titulo: "Arbitraje de fútbol sala para la Noche del Deporte", texto: "", fecha: "2026-07-06", importe: 900, url: "https://example.invalid/2" },
  { id: "menor:3", fuente: "contrato menor", titulo: "Obras del comedor del colegio Nuestra Señora de Belén", texto: "", fecha: "2019-05-01", importe: 30000, url: "https://example.invalid/3" },
  ...Array.from({ length: 60 }, (_, i): Hecho => ({ id: `junta:x${i}`, fuente: "Junta de Gobierno", titulo: `Aprobación de facturas ${i}`, texto: "", fecha: `2020-${String((i % 12) + 1).padStart(2, "0")}-10`, importe: null, url: "/" }))
];

test("mismoImporte allows VAT either way and rounding", () => {
  assert.ok(mismoImporte(40000, 48355.74)); // 40.000 + IVA = 48.400
  assert.ok(mismoImporte(40000, 41000));
  assert.ok(!mismoImporte(40000, 80000));
});

test("candidatos: shared distinctive words, inside the window of dates, amount bonus", () => {
  const found = candidatos(claim(), "2026-10-15", indexar(hechos));
  assert.deepEqual(found.map((c) => c.id), ["junta:1"]); // the 2019 one is outside a "hecho" window
  assert.equal(found[0].importe, "igual");
});

test("veredicto from the records confirmed", () => {
  const cover = coberturaDesde(hechos);
  assert.equal(cover, "2020-01-01");
  const today = "2026-12-05";
  assert.equal(veredicto(claim(), "2026-10-15", [hechos[0]], cover, today), "con_rastro");
  assert.equal(veredicto(claim({ importe: 400000 }), "2026-10-15", [hechos[0]], cover, today), "cifra_distinta");
  assert.equal(veredicto(claim(), "2026-10-15", [], cover, today), "sin_rastro");
  assert.equal(veredicto(claim({ tipo: "anuncio" }), "2026-10-15", [], cover, today), "en_plazo");
  assert.equal(veredicto(claim(), "2014-07-15", [], cover, today), "sin_datos");
});

test("runCruce asks the model only about new candidates, then vistas shows only reviewed claims publicly", async () => {
  const kv = new MemoryKV();
  let asked = 0;
  const ai = { run: async () => (asked++, { response: { r: [{ n: 1, docs: [1] }] } }) } as unknown as Ai;
  const claims = [{ afirmacion: claim(), fechaNumero: "2026-10-15" }];
  const deps = { ai, budgetAllows: async () => true, record: async () => {} };
  const r1 = await runCruce(kv as unknown as KVNamespace, claims, hechos, deps);
  assert.equal(r1.asked, 1);
  await runCruce(kv as unknown as KVNamespace, claims, hechos, deps);
  assert.equal(asked, 1); // same candidates: not asked again
  const cruce = JSON.parse(kv.data.get("afirmaciones-cruce")!);
  const estado = { modelo: "m", publicaciones: { [claim().pub]: { version: 1, bloques: 1, hechos: 1, leidoEn: "", afirmaciones: [claim()] } } };
  const [v] = vistas(estado, cruce, {}, [pub()], hechos, "2026-12-05");
  assert.equal(v.veredicto, "con_rastro");
  assert.deepEqual(v.confirmados.map((h) => h.id), ["junta:1"]);
  // The operator's choice replaces the model's.
  const [w] = vistas(estado, cruce, { [claim().id]: { estado: "publicada", confirmados: [], fecha: "2026-12-05" } }, [pub()], hechos, "2026-12-05");
  assert.equal(w.veredicto, "sin_rastro");
});
