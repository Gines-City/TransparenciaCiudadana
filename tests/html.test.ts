import { test } from "node:test";
import assert from "node:assert/strict";
import { SEDE } from "./apoyo/falsos";
import { atributo, buscar, leerHtml, texto } from "../src/html";
import { parseBoard, parsePreview } from "../src/worker";

const row = (id: string, cells = "") => `<tr><td class="class_name"><a name="x"></a><a href=" /preview-document/${id}/ "><span>Ver</span></a></td>${cells}</tr>`;

test("tablón: cada fila con enlace es un anuncio, con sus campos", () => {
  // No <tbody>, as a browser would accept it; the header row and the one without a link don't count.
  const html = `<table><thead><tr><th>Documento</th></tr></thead>${row(
    "abc-1",
    `<td class="col class_folderName"><span>Bases &amp; <b>convocatoria</b></span></td><td class="class_boardCategory"><span>Empleo</span></td>
     <td class="class_dateFrom"><span>Desde</span><span> 01/12/2026 </span></td><td class="class_description"><span>Uno</span> no <span> dos</span></td>`
  )}<tr><td class="class_name">Sin enlace</td></tr></table>`;
  assert.deepEqual(parseBoard(html), [
    { id: "abc-1", fechaPublicacion: "01/12/2026", categoria: "Empleo", procedimiento: "Bases & convocatoria", link: `${SEDE}/preview-document/abc-1/`, descripcion: "Uno dos" }
  ]);
  assert.deepEqual(parseBoard("<p>En mantenimiento</p>"), []);
});

test("anuncio: título y PDF, del enlace de descarga o del visor", () => {
  const link = `${SEDE}/preview-document/abc-1`;
  const visor = `<iframe src="/otro"></iframe><iframe src="/preview/pdf/9"></iframe>`;
  assert.deepEqual(parsePreview(`<h1> Un <i>aviso</i></h1><h1>Otro</h1><a href="/no">Volver</a><a href="/doc/1"><span>Descargar una</span> copia</a>${visor}`, link), { title: "Un aviso", pdfUrl: `${SEDE}/doc/1` });
  assert.equal(parsePreview(visor, link).pdfUrl, `${SEDE}/preview/pdf/9`);
  assert.deepEqual(parsePreview("<h1>Página deshabilitada</h1>", link), { title: "Página deshabilitada", pdfUrl: null });
});

// What the domutils advisories of December 2026 were about.
test("una página con miles de niveles se lee sin desbordar la pila", () => {
  const page = leerHtml("<div>".repeat(20_000) + "<a href='/x'>fin</a>");
  assert.equal(atributo(buscar(page, "div", "a")[0], "href"), "/x");
  assert.equal(texto(buscar(page, "div").slice(0, 1)), "fin");
});
