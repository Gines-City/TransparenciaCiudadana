import { test } from "node:test";
import assert from "node:assert/strict";
import { renderEntryPage } from "../src/pages";
import type { BoardEntry } from "../src/worker";

// The "Procedencia" panel of a notice: what stays in view and what folds away.
const entry = (extra: Partial<BoardEntry> = {}): BoardEntry => ({
  id: "00000000-0000-4000-8000-000000000001",
  fechaPublicacion: "24/11/2026",
  categoria: "Anuncios",
  procedimiento: "Servicios Sociales",
  link: "https://example.org/doc",
  resumen: "El Ayuntamiento convoca un programa de empleo.",
  creadoEn: "2026-11-24T10:00:00Z",
  archivo: { estado: "guardado", clave: "documentos/tablon/2026/doc.pdf", bytes: 2048, sha256: "a".repeat(64), guardadoEn: "2026-11-24T10:00:00Z" },
  ...extra
});
const panel = (e: BoardEntry) => {
  const html = renderEntryPage("https://example.org", e, [e], [], []);
  const start = html.indexOf('class="panel provenance"');
  const section = html.slice(start, html.indexOf("</section>", start));
  const fold = section.indexOf("provenance-more");
  return { shown: section.slice(0, fold), folded: section.slice(fold) };
};

test("Fuente and Copia guardada in view; hash, AI model and how to check it folded", () => {
  const { shown, folded } = panel(entry({ revisadoEn: "2026-12-14T10:00:00Z" }));
  assert.match(shown, /<dt>Fuente<\/dt>/);
  assert.match(shown, /<dt>Copia guardada<\/dt>/);
  for (const dt of ["Cambios en el original", "Huella SHA-256", "Resumen y datos clave", "Compruébalo"]) {
    assert.doesNotMatch(shown, new RegExp(`<dt>${dt}</dt>`));
    assert.match(folded, new RegExp(`<dt>${dt}</dt>`));
  }
});

test("a document the council changed after publishing it says so in view", () => {
  const { shown } = panel(entry({ cambios: [{ detectadoEn: "2026-12-10T10:00:00Z", version: 2, clave: "documentos/tablon/2026/doc.v2.pdf", bytes: 2050, sha256: "b".repeat(64), anterior: "a".repeat(64), texto: "distinto" }] }));
  assert.match(shown, /<dt>Cambios en el original<\/dt><dd><strong>El Ayuntamiento cambió este documento/);
});

test("the personal-data note stays folded", () => {
  const { shown, folded } = panel(entry({ privacidad: { datosPersonales: true } as BoardEntry["privacidad"] }));
  assert.doesNotMatch(shown, /Datos personales/);
  assert.match(folded, /<dt>Datos personales<\/dt>/);
});
