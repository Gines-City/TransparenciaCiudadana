// /cambios: documents the council changed after publishing them (src/cambios.ts), board notices
// and newspaper issues, newest change first, with what is known of each change.

import I from "@instancia/instancia";
import type { Cambio } from "./cambios";
import type { Publicacion } from "./prensa";
import { esc, layout, tile } from "./pages";
import type { BoardEntry } from "./worker";

type Fila = { fecha: string; titulo: string; pagina: string; copia: string | null; fuente: string; cambio: Cambio };

const dmy = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const withVersion = (copy: string, n: number) => copy.replace(/(\.[a-z0-9]+)$/i, `.v${n}$1`);

const QUE: Record<Cambio["texto"], string> = {
  distinto: "Cambió el texto",
  igual: "Cambió el archivo, no el texto",
  "sin comparar": "Cambió el archivo"
};

export function renderCambiosPage(origin: string, entries: BoardEntry[], prensa: Publicacion[]): string {
  const filas: Fila[] = [
    ...entries.flatMap((e) =>
      (e.cambios ?? []).map((c) => ({
        fecha: c.detectadoEn,
        titulo: e.titulo ?? e.procedimiento,
        pagina: `/p/${encodeURIComponent(e.id)}`,
        copia: e.bloqueo || e.archivo?.estado !== "guardado" ? null : `/archivo/${e.archivo.clave.replace(/^documentos\//, "")}`,
        fuente: "Tablón",
        cambio: c
      }))
    ),
    ...prensa.flatMap((p) =>
      (p.cambios ?? []).map((c) => ({ fecha: c.detectadoEn, titulo: p.titulo, pagina: "/prensa", copia: `/archivo/prensa/${p.id}.pdf`, fuente: "Periódico", cambio: c }))
    )
  ].sort((a, b) => b.fecha.localeCompare(a.fecha));
  const retiradas = prensa.filter((p) => p.retiradaEn);
  const checked = entries.filter((e) => e.revisadoEn).length + prensa.filter((p) => p.revisadoEn).length;
  const textChanged = filas.filter((f) => f.cambio.texto === "distinto").length;

  const rows = filas
    .map((f) => {
      const c = f.cambio;
      const pasajes = (title: string, items?: string[]) => (items?.length ? `<p class="note">${title}:</p><ul class="cambio-pasajes">${items.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : "");
      const detail = c.texto === "distinto" && (c.añadido?.length || c.quitado?.length) ? `<details><summary>Qué cambió</summary>${pasajes("Texto nuevo", c.añadido)}${pasajes("Texto que ya no está", c.quitado)}</details>` : "";
      const versions = f.copia ? `<a href="${esc(f.copia)}">primera copia</a> · <a href="${esc(withVersion(f.copia, c.version))}">versión ${c.version}</a>` : `versión ${c.version} <span class="muted">(copia no publicada)</span>`;
      return `<tr>
          <td data-sort="${esc(f.fecha)}">${dmy(f.fecha)}</td>
          <td>${esc(f.fuente)}</td>
          <td class="text"><a href="${esc(f.pagina)}">${esc(f.titulo)}</a>${detail}</td>
          <td class="text">${QUE[c.texto]}</td>
          <td class="text">${versions}</td>
        </tr>`;
    })
    .join("");

  const body = `
      <section class="intro">
        <p class="eyebrow">${esc(I.ayuntamiento)} · documentos</p>
        <h1>Documentos cambiados después de publicarse</h1>
        <p class="lede">Un documento publicado puede sustituirse más tarde en la misma dirección. Esta web vuelve a descargar de vez en cuando los que ya copió y, si el archivo ya no es el mismo, guarda la versión nueva junto a la primera y lo anota aquí.</p>
        <p>Corregir un error es normal y no indica nada malo. Esta página sirve para que cualquier cambio quede a la vista, con las dos versiones.</p>
        <div class="tiles">
          ${tile(String(filas.length), filas.length === 1 ? "cambio detectado" : "cambios detectados")}
          ${tile(String(textChanged), "con el texto cambiado")}
          ${tile(String(checked), "documentos comprobados")}
        </div>
      </section>
      <section class="panel" aria-labelledby="cb-list">
        <h2 id="cb-list">Cambios</h2>
        ${
          filas.length
            ? `<div class="table-scroll" tabindex="0" role="region" aria-label="Cambios detectados"><table class="budget-table">
          <thead><tr><th scope="col">Detectado</th><th scope="col">Dónde</th><th scope="col">Documento</th><th scope="col">Qué</th><th scope="col">Copias</th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>`
            : `<p>Ninguno por ahora: todos los documentos comprobados siguen siendo iguales a su copia.</p>`
        }
      </section>
      ${
        retiradas.length
          ? `<section class="panel" aria-labelledby="cb-gone">
        <h2 id="cb-gone">Números del periódico que ya no están en la web del Ayuntamiento</h2>
        <ul>${retiradas.map((p) => `<li>${esc(p.titulo)}: desde el ${dmy(p.retiradaEn!)} · <a href="/archivo/prensa/${esc(p.id)}.pdf">copia guardada</a></li>`).join("")}</ul>
      </section>`
          : ""
      }
      <section class="panel" aria-labelledby="cb-method">
        <h2 id="cb-method">Cómo se comprueba</h2>
        <ul class="method">
          <li><strong>Tablón:</strong> mientras un anuncio sigue en el tablón, su documento se descarga de nuevo más o menos una vez al día y se compara su huella SHA-256 con la de la copia.</li>
          <li><strong>Periódico y revistas:</strong> cada número se consulta más o menos una vez por semana. Solo se descarga de nuevo si el servidor dice que la fecha, el tamaño o la etiqueta del archivo han cambiado.</li>
          <li>Si la huella es distinta, se guarda la versión nueva sin tocar la primera. Cuando se puede leer el texto de las dos, se dice si cambió el texto o solo el archivo (por ejemplo, al volver a firmarlo), y qué frases se añadieron o se quitaron. Los PDF del periódico son demasiado grandes para compararlos aquí.</li>
          <li>Las comprobaciones empezaron en diciembre de 2026. Los anuncios que ya habían salido del tablón no se pueden volver a descargar, así que no se comprueban.</li>
        </ul>
      </section>`;

  return layout({
    title: "Documentos cambiados después de publicarse",
    description: `Documentos del ${I.ayuntamiento} que se sustituyeron después de publicarse, con la primera versión y la nueva.`,
    canonical: `${origin}/cambios`,
    origin,
    active: "cambios",
    body
  });
}
