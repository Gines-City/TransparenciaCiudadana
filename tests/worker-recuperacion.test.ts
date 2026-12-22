import { beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { iaFalsa, kvFalso, r2Falso, redFalsa, SEDE, sinEsperas, uuid } from "./apoyo/falsos";

// The real scheduled handler (src/worker.ts), against failures injected in the network and the storage.
sinEsperas();
console.error = () => {};
console.log = () => {};
const red = redFalsa(); // before the Worker: src/egress.ts wraps the fetch it finds
(globalThis as { caches?: unknown }).caches = { default: { match: async () => undefined, put: async () => {} } };
const { default: worker } = await import("../src/worker");

const BOARD = "0 6 * * *";
const BOP = "25 4 * * *";
const REPASO = "50 7,9,12,16,20 * * *";
const at = (iso: string) => mock.timers.setTime(Date.parse(iso));
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-22T06:00:00Z") });

let store: ReturnType<typeof kvFalso>;
let r2: ReturnType<typeof r2Falso>;
let env: any;
const cron = (c: string) => (worker as any).scheduled({ cron: c }, env, {});
const runs = (c = BOARD) => (store.json(`ejecuciones:${c}`) ?? []) as { tarea: string; ok: boolean | null; error?: string; repaso?: boolean }[];
const last = (tarea: string, c = BOARD) => runs(c).find((r) => r.tarea === tarea);
const entry = (n: number, more = {}) => ({ id: uuid(n), fechaPublicacion: "01/12/2026", categoria: "Anuncios", procedimiento: `Aviso ${n}`, link: `${SEDE}/preview-document/${uuid(n)}`, resumen: "Un resumen.", titulo: "T", detalles: { datos: [], puntos: [] }, resoluciones: [], privacidad: { datosPersonales: false }, creadoEn: "2026-12-01T06:00:00Z", revisadoEn: "2026-12-22T05:00:00Z", archivo: { estado: "guardado", clave: `documentos/${uuid(n)}.pdf`, bytes: 1, sha256: "a", guardadoEn: "2026-12-01T06:00:00Z" }, ...more });

beforeEach(() => {
  at("2026-12-22T06:00:00Z");
  store = kvFalso();
  r2 = r2Falso();
  env = { TRANSPARENCIA_KV: store.kv, ARCHIVE: r2.bucket, AI: iaFalsa, ASSETS: { fetch: async () => new Response("") }, AI_DAILY_NEURONS: "10000" };
  Object.assign(red, { avisos: [1, 2], rota: () => undefined, otras: () => undefined });
  red.pedidas.length = 0;
});

test("a good morning: the notices are copied and summed up, the lists backed up, and the recovery pass asks for nothing", async () => {
  await cron(BOARD);
  assert.deepEqual(store.json("entries").map((e: any) => [e.resumen, e.archivo.estado, e.expedientes]), Array(2).fill(["El Ayuntamiento anuncia obras en la piscina municipal.", "guardado", ["938/2026"]]));
  assert.deepEqual(runs().filter((r) => r.ok === false), []);
  assert.ok(r2.data.has("respaldo/entries/2026-12-22.json"));
  red.pedidas.length = 0;
  at("2026-12-22T07:50:00Z");
  await cron(REPASO);
  assert.deepEqual(red.pedidas, []);
});

test("the board down at 06:00 is read by the next recovery pass, which runs only what failed", async () => {
  red.rota = (url) => (url.startsWith(SEDE) ? 522 : undefined);
  await cron(BOARD);
  assert.equal(last("tablón")?.ok, false);
  assert.match(last("tablón")?.error ?? "", /HTTP 522/);
  red.rota = () => undefined;
  at("2026-12-22T07:50:00Z");
  await cron(REPASO);
  assert.equal(store.json("entries").length, 2);
  assert.deepEqual([last("tablón")?.ok, last("tablón")?.repaso], [true, true]);
  assert.equal(runs().filter((r) => r.tarea === "subvenciones").length, 1);
  // The next one has nothing left to do.
  const n = runs().length;
  at("2026-12-22T09:50:00Z");
  await cron(REPASO);
  assert.equal(runs().length, n);
});

test("a notice whose PDF does not download keeps every try, however long the e-office is down, and is summed up after", async () => {
  const pdf1 = `x=${uuid(1)}`;
  red.rota = (url) => (url.includes(pdf1) ? 522 : undefined);
  for (const day of [22, 23, 24, 25]) {
    at(`2026-12-${day}T06:00:00Z`);
    await cron(BOARD);
  }
  const stuck = store.json("entries").find((e: any) => e.id === uuid(1));
  assert.match(stuck.resumen, /por un error/);
  assert.equal(stuck.intentos, undefined);
  red.rota = () => undefined;
  at("2026-12-25T07:50:00Z");
  await cron(REPASO);
  const read = store.json("entries").find((e: any) => e.id === uuid(1));
  assert.match(read.resumen, /piscina/);
  assert.equal(read.archivo.estado, "guardado");
});

test("a connection that drops on one notice does not stop the ones behind it", async () => {
  red.avisos = [1, 2, 3];
  red.rota = (url) => (url.includes(`preview-document/${uuid(1)}`) ? "corte" : undefined);
  await cron(BOARD);
  const done = store.json("entries").filter((e: any) => e.archivo?.estado === "guardado").map((e: any) => e.id);
  assert.deepEqual(done, [uuid(2), uuid(3)]);
});

test("with the e-office down part-way, the run stops asking after three failures in a row", async () => {
  red.avisos = [1, 2, 3, 4, 5, 6, 7, 8];
  red.rota = (url) => (url.includes("preview-document") ? 522 : undefined);
  await cron(BOARD);
  assert.equal(red.pedidas.filter((u) => u.includes("preview-document")).length, 3);
  // Those not asked for are still new, not lost.
  red.rota = () => undefined;
  at("2026-12-22T07:50:00Z");
  await cron(REPASO);
  assert.equal(store.json("entries").filter((e: any) => /piscina/.test(e.resumen)).length, 8);
});

test("an empty board (maintenance, a new design) is an error, not a day without news", async () => {
  store.data.set("entries", JSON.stringify([entry(9)]));
  red.avisos = [];
  await cron(BOARD);
  assert.match(last("tablón")?.error ?? "", /no tiene ningún anuncio/);
  assert.equal(store.json("entries").length, 1);
});

test("a damaged list is put back from its copy, with the new notices on top, and set aside", async () => {
  const good = Array.from({ length: 20 }, (_, i) => entry(100 + i));
  await r2.bucket.put("respaldo/entries/2026-12-21.json", JSON.stringify(good));
  store.data.set("entries", '[{"id":"cortado');
  await cron(BOARD);
  assert.equal(store.json("entries").length, 22);
  assert.equal(store.data.get("cuarentena:entries"), '[{"id":"cortado');
  assert.ok(store.json("salud").problemas.some((p: any) => /entries/.test(p.detalle)));
});

test("a damaged list with no copy is not written over", async () => {
  store.data.set("entries", '[{"id":"cortado');
  await cron(BOARD);
  assert.equal(store.data.get("entries"), '[{"id":"cortado');
  assert.equal(last("tablón")?.ok, false);
});

test("a run cut off half-way: what failed and what never started are run, what was done is not", async () => {
  const start = "2026-12-22T06:00:00.000Z";
  store.data.set(`ejecuciones:${BOARD}`, JSON.stringify([
    { tarea: "tablón", cron: BOARD, inicio: start, ms: null, ok: null, neuronas: 0 },
    { tarea: "copias de contratos", cron: BOARD, inicio: start, ms: 100, ok: true, neuronas: 0 }
  ]));
  at("2026-12-22T07:50:00Z");
  await cron(REPASO);
  assert.equal(store.json("entries").length, 2);
  assert.equal(last("subvenciones")?.ok, true);
  assert.equal(runs().filter((r) => r.tarea === "copias de contratos").length, 1);
  assert.ok(runs().some((r) => /interrumpida/.test(r.error ?? "")));
});

test("the public pages keep answering with the e-office, the AI and Telegram all down", async () => {
  await cron(BOARD);
  red.rota = () => "corte";
  for (const path of ["/", "/api/entries", "/api/status", "/feeds/todo.json", "/normativa", "/pleno"]) {
    const r = await (worker as any).fetch(new Request(`https://transparencia.gines.city${path}`), env, { waitUntil: () => {}, passThroughOnException: () => {} });
    assert.equal(r.status, 200, path);
    assert.ok((await r.text()).length > 50, path);
  }
});

// --- BOP ------------------------------------------------------------------------------------
const BOLETIN = /consulta-de-bops\/buscador\/BOP-(\d\d)-(\d\d)-(\d{4})/;
const bulletin = (cve: string) => `<h2>BOP núm. 295</h2><li class="elementoListado"><p class="campo_1"><div class="container">Gines</div></p><span class="campo_3">${cve}</span><a href="/anuncio/${cve}" class="enlace_elemento"></a><h3 class="titulo_elemento">Ordenanza</h3></li>`;

test("BOP: a server that is down costs a notice no try, and the recovery pass copies it", async () => {
  at("2026-12-22T04:25:00Z");
  store.data.set("bopSync", JSON.stringify({ cursor: "2026-12-22", atras: "1990-01-01" }));
  const cve = "BOP-SE-2026-000001";
  let down = true;
  red.otras = (url) => {
    if (BOLETIN.test(url)) return new Response(bulletin(cve));
    if (url.includes(`/anuncio/${cve}`)) return down ? new Response("", { status: 522 }) : new Response(`<a href="/Documentos-Anuncios-en-PDF/${cve}.pdf">PDF</a>`);
    if (url.endsWith(".pdf")) return new Response("%PDF-1.4 roto", { headers: { "content-type": "application/pdf" } });
  };
  await cron(BOP);
  assert.deepEqual([store.json("bop").length, store.json("bop")[0].intentos, last("BOP", BOP)?.ok], [1, undefined, false]);
  down = false;
  at("2026-12-22T07:50:00Z");
  await cron(REPASO);
  assert.equal(store.json("bop")[0].archivo.estado, "guardado");
});

test("BOP: a bulletin page that can no longer be read holds the day (and says so) instead of skipping it", async () => {
  at("2026-12-22T04:25:00Z");
  store.data.set("bopSync", JSON.stringify({ cursor: "2026-12-22", atras: "1990-01-01" }));
  red.otras = (url) => (BOLETIN.test(url) ? new Response("<h2>BOP núm. 295</h2><div class='nuevo-listado'>Gines</div>") : undefined);
  await cron(BOP);
  assert.equal(store.json("bopSync").cursor, "2026-12-22");
  assert.match(store.json("bopStatus").lastError, /ha cambiado su diseño/);
  // A week later that day is taken as empty, so one odd page never stops the bulletin for good.
  at("2027-01-04T04:25:00Z");
  await cron(BOP);
  assert.ok(store.json("bopSync").cursor > "2026-12-22");
});
