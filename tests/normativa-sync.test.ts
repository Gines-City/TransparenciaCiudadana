import { test } from "node:test";
import assert from "node:assert/strict";
import { isJoined, syncNormativa, type Norma, type NormativaDeps } from "../src/normativa";

const SEDE = "https://ayuntamientodegines.sedelectronica.es/preview-document/";
const A = "19a1dc72-0000-4000-8000-000000000001"; // kept: the regulation's page
const B = "b9da4979-0000-4000-8000-000000000002"; // a scan of the same regulation, joined to A
const C = "c36e1ec6-0000-4000-8000-000000000003"; // not seen before

const norma = {
  id: A,
  titulo: "Ordenanza reguladora del uso de los medios electrónicos",
  enlace: SEDE + A,
  copia: `normativa/${A}.pdf`,
  publicaciones: [
    { titulo: "Ordenanza medio electronicos", enlace: SEDE + A, fuente: "Ordenanzas", estado: "Publicada" },
    { titulo: "Ordenanza reguladora del uso de los medios electrónicos", enlace: SEDE + B, fuente: "Ordenanzas", estado: "Publicada" }
  ],
  version: 99,
  articulos: 30,
  lectura: { paginas: 21, ocr: true }
} as unknown as Norma;

function memoryKv(init: Record<string, unknown>) {
  const store = new Map(Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]));
  return { store, kv: { get: async (k: string) => store.get(k) ?? null, put: async (k: string, v: string) => void store.set(k, v), delete: async (k: string) => void store.delete(k) } as unknown as KVNamespace };
}

test("isJoined: a document listed among another regulation's publications, not the regulation itself", () => {
  assert.equal(isJoined([norma], B), true);
  assert.equal(isJoined([norma], A), false);
  assert.equal(isJoined([norma], C), false);
});

test("a scan joined to another publication of its regulation is not downloaded and queued for OCR again", async () => {
  const listado = [A, B, C].map((id) => ({ id, link: SEDE + id, seccion: "Ordenanzas", estado: "Publicada" }));
  const { kv, store } = memoryKv({ normativa: [norma], normativaSync: { version: 6, listado, listadoEn: new Date().toISOString(), ocr: {}, fallos: {} } });
  const fetched: string[] = [];
  const deps = {
    userAgent: "test",
    fetchDocumentDetails: async (link: string) => (fetched.push(link.slice(-36)), { title: "x", html: "", pdfUrl: null, cookie: null, problem: "test" }),
    downloadDocument: async () => ({ ok: false, problem: "test" }),
    archive: async () => ({ estado: "guardado" }),
    readArchive: async () => null,
    loadBop: async () => [],
    extractPdfPages: async () => [],
    ai: {} as Ai,
    aiBudgetAllows: async () => false,
    recordAiUsage: async () => undefined,
    respaceModel: "test"
  } as unknown as NormativaDeps;
  await syncNormativa(kv, deps);
  assert.deepEqual(fetched, [C]);
  const state = JSON.parse(store.get("normativaSync")!);
  assert.deepEqual(state.ocr, {});
});
