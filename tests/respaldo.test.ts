import { test } from "node:test";
import assert from "node:assert/strict";
import { elementos, enCuarentena, guardKv, hacerCopias } from "../src/respaldo";
import { kvFalso, r2Falso } from "./apoyo/falsos";

console.error = () => {};
const list = (n: number) => JSON.stringify(Array.from({ length: n }, (_, id) => ({ id })));

test("a list never loses half of what it holds in one write; growing, small changes and small lists are fine", async () => {
  const { kv, data } = kvFalso({ junta: list(100) });
  const guarded = guardKv(kv);
  await assert.rejects(guarded.put("junta", "[]"), /pasaría de 100 a 0/);
  await assert.rejects(guarded.put("junta", list(50)), /pasaría de 100 a 50/);
  assert.equal(data.get("junta"), list(100));
  await guarded.put("junta", list(99));
  await guarded.put("junta", list(200));
  await guarded.put("bop", list(5));
  await guarded.put("bop", "[]");
});

test("nothing that is not valid JSON is stored as a list", async () => {
  const { kv, data } = kvFalso({ bop: list(3) });
  await assert.rejects(guardKv(kv).put("bop", '[{"id":'), /no válido/);
  assert.equal(data.get("bop"), list(3));
});

test("lists inside an object count (the newspaper, the grants)", () => {
  assert.equal(elementos({ publicaciones: Array(40).fill(0), sondeado: { a: 1 }, ultima: "x" }), 41);
  assert.equal(elementos(null), 0);
});

test("a list that is missing is put back from the newest copy that can be read; a new instance starts empty", async () => {
  const { kv, data } = kvFalso();
  const { bucket } = r2Falso();
  await bucket.put("respaldo/plenos/2026-12-20.json", list(3));
  await bucket.put("respaldo/plenos/2026-12-21.json", "[{cortada");
  const guarded = guardKv(kv, bucket);
  assert.equal(await guarded.get("plenos"), list(3));
  assert.equal(data.get("plenos"), list(3));
  assert.equal(await guarded.get("contratos"), null);
});

test("a damaged list of subscribers is set aside, never copied to R2", async () => {
  const { kv, data } = kvFalso({ correoSeguir: "{roto", bloqueos: { v: "1", locks: [{ id: "a" }] } });
  const r2 = r2Falso();
  const guarded = guardKv(kv, r2.bucket);
  assert.equal(await guarded.get("correoSeguir"), null);
  assert.equal(data.get("cuarentena:correoSeguir"), "{roto");
  assert.deepEqual(await enCuarentena(kv), ["correoSeguir"]);
  await hacerCopias(guarded, r2.bucket);
  assert.deepEqual([...r2.data.keys()].map((k) => k.split("/")[1]), ["bloqueos"]);
});

test("a lock is copied at once, and lifting locks is not refused", async () => {
  const locks = { v: "1", locks: Array.from({ length: 30 }, (_, id) => ({ id })) };
  const { kv } = kvFalso({ bloqueos: locks });
  const r2 = r2Falso();
  await guardKv(kv, r2.bucket).put("bloqueos", JSON.stringify({ v: "2", locks: [] }));
  assert.equal(r2.data.size, 1);
});

test("two weeks of copies are kept", async () => {
  const { kv } = kvFalso({ entries: list(3) });
  const r2 = r2Falso();
  for (let d = 1; d <= 20; d++) await r2.bucket.put(`respaldo/entries/2026-11-${String(d).padStart(2, "0")}.json`, list(1));
  assert.deepEqual(await hacerCopias(kv, r2.bucket), { copiadas: 1, borradas: 7, lastError: null });
  assert.equal(r2.data.size, 14);
  assert.ok(!r2.data.has("respaldo/entries/2026-11-07.json"));
});

test("everything else goes through untouched", async () => {
  const { kv } = kvFalso({ status: "no es json" });
  assert.equal(await guardKv(kv).get("status"), "no es json");
});
