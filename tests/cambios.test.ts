import assert from "node:assert/strict";
import { test } from "node:test";
import { claveVersion, compararTextos, porRevisar, siguienteVersion, ultimaHuella, type Cambio } from "../src/cambios";
import { parecidoDistinto, type Publicacion } from "../src/prensa";

const cambio = (version: number, sha256: string, bytes = 100): Cambio => ({
  detectadoEn: "2026-12-05T10:00:00Z", version, clave: `documentos/x.v${version}.pdf`, bytes, sha256, anterior: "a", texto: "distinto"
});

test("versions go next to the first copy, numbered from 2", () => {
  assert.equal(claveVersion("documentos/abc.pdf", 2), "documentos/abc.v2.pdf");
  assert.equal(claveVersion("prensa/el-periodico-de-gines-2023-04.pdf", 3), "prensa/el-periodico-de-gines-2023-04.v3.pdf");
  assert.equal(claveVersion("documentos/abc", 2), "documentos/abc.v2");
  assert.equal(siguienteVersion({}), 2);
  assert.equal(siguienteVersion({ cambios: [cambio(2, "b"), cambio(3, "c")] }), 4);
  assert.equal(ultimaHuella("a", {}), "a");
  assert.equal(ultimaHuella("a", { cambios: [cambio(2, "b")] }), "b");
});

test("porRevisar: never checked first, then the oldest check, skipping recent ones", () => {
  const now = Date.parse("2026-12-05T12:00:00Z");
  const items = [
    { id: "recent", revisadoEn: "2026-12-05T08:00:00Z" },
    { id: "old", revisadoEn: "2026-12-01T08:00:00Z" },
    { id: "never" },
    { id: "older", revisadoEn: "2026-11-20T08:00:00Z" }
  ];
  assert.deepEqual(porRevisar(items, 10, now, 20).map((i) => i.id), ["never", "older", "old"]);
  assert.deepEqual(porRevisar(items, 2, now, 20).map((i) => i.id), ["never", "older"]);
});

test("compararTextos ignores layout, finds added and removed passages", () => {
  const antes = "BANDO\n\nSe convoca la sesión ordinaria del Pleno para el día 12 de diciembre a las 19:00 horas.\nOrden del día: aprobación del acta anterior.";
  const reflowed = "BANDO\n\nSe convoca la sesión ordinaria del Pleno\npara el día 12 de diciembre a las 19:00   horas.\nOrden del día: aprobación del acta anterior.";
  assert.equal(compararTextos(antes, reflowed).igual, true);
  const despues = antes.replace("19:00", "20:00");
  const diff = compararTextos(antes, despues);
  assert.equal(diff.igual, false);
  assert.deepEqual(diff.añadido, ["Se convoca la sesión ordinaria del Pleno para el día 12 de diciembre a las 20:00 horas."]);
  assert.deepEqual(diff.quitado, ["Se convoca la sesión ordinaria del Pleno para el día 12 de diciembre a las 19:00 horas."]);
});

test("compararTextos counts repeated passages", () => {
  const diff = compararTextos("Firma. Firma. Texto.", "Firma. Texto.");
  assert.deepEqual(diff.quitado, ["Firma."]);
  assert.deepEqual(diff.añadido, []);
});

const pub = (extra: Partial<Publicacion> = {}): Publicacion => ({
  id: "el-periodico-de-gines-2026-10", titulo: "El Periódico de Gines · Octubre 2026", tipo: "El Periódico de Gines", año: 2026, mes: 10,
  origen: "https://ayuntamientodegines.es/images/pdf/periodicodegines-octubre2026.pdf", fuente: "sondeo", encontradaEn: "2026-10-30",
  subidaEn: "2026-10-30T09:15:08.000Z",
  copia: { clave: "prensa/el-periodico-de-gines-2026-10.pdf", bytes: 38960240, sha256: "a", guardadoEn: "2026-10-30" },
  ...extra
});

test("parecidoDistinto: a download only when the server's headers say the file changed", () => {
  const same = { modificado: "2026-10-30T09:15:08.000Z", etag: '"2527c70-65f0b3b86fa09"', bytes: 38960240 };
  assert.equal(parecidoDistinto(pub(), same), false);
  assert.equal(parecidoDistinto(pub(), { ...same, bytes: 1000 }), true);
  assert.equal(parecidoDistinto(pub(), { ...same, modificado: "2026-11-02T10:00:00.000Z" }), true);
  // Once a HEAD was recorded, its ETag and date are what count.
  assert.equal(parecidoDistinto(pub({ http: same }), same), false);
  assert.equal(parecidoDistinto(pub({ http: same }), { ...same, etag: '"other"' }), true);
  // After a change, the size to compare with is the latest version's.
  assert.equal(parecidoDistinto(pub({ http: { ...same, bytes: 500 }, cambios: [cambio(2, "b", 500)] }), { ...same, bytes: 500 }), false);
  // A server that sends nothing useful is not a change.
  assert.equal(parecidoDistinto(pub(), { modificado: null, etag: null, bytes: null }), false);
});
