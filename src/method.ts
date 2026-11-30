// /metodo: how the site gets, processes and checks its data, for any resident. Every claim
// here links to the code that does it, at the commit that is running.

import { annexYears } from "./annexes";
import { esc, layout } from "./pages";
import I from "@instancia/instancia";
import budget from "@instancia/presupuesto.json";
import { governmentSource, hasGovernment } from "./government";
import { COMMIT, REPO_URL } from "./version";
import { SUMMARY_MODEL } from "./extract";

const code = (path: string, label: string) => `<a href="${REPO_URL}/blob/${COMMIT ?? "main"}/${path}" rel="noopener">${esc(label)}</a>`;

export function renderMethodPage(origin: string, prompt: string): string {
  const body = `
      <section class="intro">
        <p class="eyebrow">Cómo se hace</p>
        <h1>Método</h1>
        <p class="lede">De dónde sale cada dato de este sitio, qué hace la inteligencia artificial y qué no, y cómo puedes comprobarlo todo por tu cuenta. El código es abierto: cada paso enlaza al programa que lo hace, en la versión que está funcionando ahora.</p>
      </section>

      <section class="panel" aria-labelledby="m-fuentes">
        <h2 id="m-fuentes">Las fuentes</h2>
        <dl class="method-list">
          <div><dt>Tablón de anuncios</dt><dd>La sede electrónica del Ayuntamiento. Se revisa cada hora (a y media); los resúmenes pendientes se repiten cada día a las 7:00. ${code("src/worker.ts", "Código")}</dd></div>
          <div><dt>${esc(I.boletin.nombre)}</dt><dd>La página de cada boletín diario de la Diputación; se guardan los anuncios del ${esc(I.ayuntamiento)}. Cada hora. ${code("src/worker.ts", "Código")}</dd></div>
          ${hasGovernment ? `<div><dt>Alcaldes y partidos</dt><dd>${governmentSource()} Se usan para indicar quién gobernaba cada año en las páginas de presupuesto y fiestas; si ves un error, corrígelo en Wikipedia. ${code("tools/gobierno/wikipedia.py", "Código")}</dd></div>` : ""}
          <div><dt>Logotipos de los partidos</dt><dd>Los archivos de dominio público de <a href="https://commons.wikimedia.org/" rel="noopener">Wikimedia Commons</a> (PSOE, PP, Vox, Ciudadanos, Izquierda Unida). Son marcas registradas de sus partidos y se muestran solo para identificarlos, todos igual. Los grupos sin logotipo libre llevan sus iniciales. ${code("src/parties.ts", "Código")}</dd></div>
          ${annexYears.length ? `<div><dt>Plantilla, inversiones y deuda</dt><dd>Los anexos del presupuesto de ${annexYears[0]} a ${annexYears[annexYears.length - 1]} publicados en la sede electrónica (plantilla de personal, anexo de inversiones y estado de la deuda), leídos con reglas fijas; cada cifra enlaza a su documento y a una copia archivada. ${code("tools/sede/anexos.py", "Código")}</dd></div>` : ""}
          ${I.actasPleno ? `<div><dt>Pleno</dt><dd>Las actas del Pleno de la sección de transparencia de la sede electrónica (${esc(I.actasPleno[I.actasPleno.length - 1].replace(/\.$/, ""))}). Se leen con reglas fijas, sin IA: orden del día, resultado y votación de cada grupo, mociones y ruegos y preguntas. Cada lunes. ${code("src/pleno.ts", "Código")}</dd></div>` : ""}
          <div><dt>Presupuesto y fiestas</dt><dd>La base de datos CONPREL del Ministerio de Hacienda: presupuestos y liquidaciones que cada ayuntamiento envía al Ministerio. Se actualiza una vez al año. ${code("tools/conprel/build.py", "Código")}</dd></div>
          ${
            I.contratosMenores
              ? `<div><dt>Contratos menores</dt><dd>Los anuncios de adjudicación de la sección de transparencia de la sede electrónica (${esc(I.contratosMenores[I.contratosMenores.length - 1].replace(/\.$/, ""))}). Cada lunes. ${code("src/contracts.ts", "Código")}</dd></div>`
              : `<div><dt>Contratos menores</dt><dd>El portal de transparencia de la sede electrónica no tiene contratos menores publicados, así que este sitio no los muestra.</dd></div>`
          }
        </dl>
        <p class="note">Las horas son de Madrid en invierno. Las peticiones a cada organismo están limitadas para no sobrecargar sus servidores.</p>
      </section>

      <section class="panel" aria-labelledby="m-copia">
        <h2 id="m-copia">La copia de cada documento</h2>
        <p>Cada documento se descarga una vez y se guarda tal cual, sin modificarlo, junto con un registro: de qué dirección se descargó, cuándo, su tamaño y su huella SHA-256. La huella es como una huella dactilar del archivo: si cambiara un solo byte, sería otra. Por eso cualquiera puede comprobar que la copia es la que publicó el organismo, incluso cuando el Ayuntamiento la ha retirado ya de su sede. ${code("src/worker.ts", "Código")}</p>
        <p class="note">Muchos anuncios nombran a personas (listas de admitidos, nombramientos). Sus copias no se indexan en buscadores y solo se publican mientras el Ayuntamiento tenga el anuncio en su sede, más 30 días; después se conservan sin publicar y su huella sigue siendo pública. Los resúmenes no nombran a particulares. <a href="/retirada">Política y solicitudes de retirada</a> · <a href="/retiradas">registro de retiradas</a>.</p>
      </section>

      <section class="panel" aria-labelledby="m-ia">
        <h2 id="m-ia">Qué hace la IA y qué no</h2>
        <div class="method-split">
          <div>
            <h3>Lo escribe la IA</h3>
            <ul>
              <li>El resumen de una o dos frases.</li>
              <li>El título descriptivo.</li>
              <li>Los datos clave (fecha y hora, lugar, plazos, importes, requisitos).</li>
              <li>Si el documento tiene o no un orden del día.</li>
            </ul>
            <p class="note">Modelo <code>${esc(SUMMARY_MODEL.replace(/^@cf\//, ""))}</code> (Meta Llama 3.3, de pesos abiertos) en Cloudflare Workers AI. ${code("src/extract.ts", "Las instrucciones exactas")}, versión <code>${esc(prompt)}</code>. Cada resumen guarda qué modelo y qué versión lo escribió. Puede equivocarse: el documento oficial es siempre la referencia.</p>
          </div>
          <div>
            <h3>No lo escribe la IA</h3>
            <ul>
              <li>El texto de cada punto del orden del día: se copia literalmente del PDF.</li>
              <li>Los números de expediente y de resolución, y los enlaces entre documentos que comparten número (${code("src/pages.ts", "procedimientos")}).</li>
              <li>Las fechas de los plazos: se leen del texto de los datos clave con reglas fijas (${code("src/deadlines.ts", "código")}).</li>
              <li>Todas las cifras del presupuesto, las fiestas y los contratos.</li>
            </ul>
            <p class="note">Estas partes dan siempre el mismo resultado con el mismo documento.</p>
          </div>
        </div>
      </section>

      <section class="panel" aria-labelledby="m-comprobar">
        <h2 id="m-comprobar">Cómo comprobarlo</h2>
        <ol class="method-steps">
          <li><strong>La versión.</strong> El pie de cada página enlaza al código exacto que está funcionando. Cada cambio publicado en GitHub se despliega solo, desde GitHub.</li>
          <li><strong>Una copia.</strong> En la ficha de cada documento, «Procedencia» muestra su huella. Descarga la copia y calcula la suya (<code>sha256sum archivo.pdf</code> en Linux o macOS, <code>Get-FileHash</code> en Windows): deben coincidir.</li>
          <li><strong>La extracción.</strong> Con el código descargado, <code>npm run replicar -- &lt;id&gt;</code> baja la copia, comprueba la huella y repite con el mismo programa la lectura del texto, el orden del día y los números de expediente, y los compara con lo publicado. Con <code>--ia</code> guarda la petición exacta que se hizo al modelo.</li>
          <li><strong>Los datos.</strong> Todo está en <a href="/datos">datos abiertos</a>, con una lista de cada copia y su huella.${I.espejo ? " Cada semana los datos y las huellas se copian fuera de Cloudflare, en GitHub y en el Internet Archive." : ""}</li>
          <li><strong>El presupuesto y los contratos.</strong> Se pueden reconstruir desde las fuentes oficiales con los pasos de la <a href="${REPO_URL}#replicar" rel="noopener">guía para replicar</a>.</li>
        </ol>
      </section>

      <section class="panel" aria-labelledby="m-limites">
        <h2 id="m-limites">Límites conocidos</h2>
        <ul>
          <li>Los documentos escaneados no tienen texto: un modelo de visión lee sus dos primeras páginas y el resumen se hace con lo que lee, así que puede tener errores de lectura (lo indica la procedencia de cada anuncio). Los escaneados en blanco y negro de fax todavía no se leen.</li>
          <li>Los PDF del BOP anteriores al otoño de 2026 son imágenes, así que sus números de expediente no se leen y no se enlazan.</li>
          ${I.limites.map((l) => `<li>${esc(l)}</li>`).join("")}
          ${budgetGaps()}
          <li>Los temas de los canales${I.contratosMenores ? " y las fiestas de cada contrato" : ""} se asignan por reglas sobre el título y pueden fallar en casos raros.</li>
        </ul>
        <p>¿Has encontrado un error? <a href="${REPO_URL}/issues" rel="noopener">Abre una incidencia</a> con la dirección de la página y lo que esperabas ver.</p>
      </section>`;
  return layout({
    title: "Método",
    description: "De dónde sale cada dato, qué hace la IA y qué no, y cómo comprobarlo todo por tu cuenta.",
    canonical: `${origin}/metodo`,
    origin,
    body
  });
}

// /datos: the open datasets, the manifest of archived copies and where they are mirrored.
export function renderDataPage(origin: string, counts: { tablon: number; bop: number; contratos: number; copias: number }): string {
  const row = (name: string, path: string, what: string, freq: string) =>
    `<tr><th scope="row"><a href="${path}">${esc(name)}</a></th><td>${what}</td><td>${freq}</td></tr>`;
  const body = `
      <section class="intro">
        <p class="eyebrow">Datos abiertos</p>
        <h1>Datos</h1>
        <p class="lede">Todo lo que muestra el sitio, en formatos que se pueden descargar y reutilizar, con licencia <a href="https://creativecommons.org/licenses/by/4.0/deed.es" rel="noopener">CC BY 4.0</a>: cita «Transparencia Ciudadana ${esc(I.municipio)}» y el organismo que publicó el documento original.</p>
      </section>
      <section class="panel" aria-labelledby="d-sets">
        <h2 id="d-sets">Conjuntos de datos</h2>
        <div class="table-scroll" tabindex="0" role="region" aria-label="Tabla de conjuntos de datos"><table class="budget-table data-table">
          <thead><tr><th scope="col">Datos</th><th scope="col">Contenido</th><th scope="col">Se actualiza</th></tr></thead>
          <tbody>
            ${row("Tablón de anuncios", "/api/entries", `${counts.tablon.toLocaleString("es-ES")} anuncios: resumen, datos clave, orden del día, expedientes, enlace al original y a la copia`, "cada hora")}
            ${row("BOP de Sevilla", "/api/bop", `${counts.bop.toLocaleString("es-ES")} anuncios del Ayuntamiento en el boletín provincial`, "cada hora")}
            ${row("Contratos menores", "/api/contratos", `${counts.contratos.toLocaleString("es-ES")} contratos: objeto, adjudicatario, importe si se publicó, fecha`, "cada lunes")}
            ${row("Manifiesto de copias", "/datos/manifiesto.json", `${counts.copias.toLocaleString("es-ES")} copias archivadas, cada una con su origen, fecha y huella SHA-256`, "cada hora")}
            ${row("Canales por tema", "/feeds", "RSS y JSON Feed, con datos estructurados para programas", "cada hora")}
          </tbody>
        </table></div>
        ${hasGovernment ? `<p class="note">Quién gobernaba cada año: <a href="${REPO_URL}/blob/${COMMIT ?? "main"}/instancias/${I.slug}/gobierno.json" rel="noopener">instancias/${esc(I.slug)}/gobierno.json</a>. ${governmentSource()}</p>` : ""}
        <p class="note">El presupuesto procede del Ministerio de Hacienda (CONPREL) y está en el código: <a href="${REPO_URL}/blob/${COMMIT ?? "main"}/instancias/${I.slug}/presupuesto.json" rel="noopener">instancias/${esc(I.slug)}/presupuesto.json</a>. Cada copia archivada se descarga en <code>/archivo/&lt;id&gt;.pdf</code> y su registro en <code>/archivo/&lt;id&gt;.json</code>.</p>
      </section>
      <section class="panel" aria-labelledby="d-mirror">
        <h2 id="d-mirror">Copias fuera de este sitio</h2>
        ${
          I.espejo
            ? `<p>Para que los datos no dependan de este sitio ni de un único proveedor, cada semana se copian a dos lugares independientes:</p>
        <ul>
          <li><a href="${REPO_URL}/tree/${I.espejo}" rel="noopener">La rama <code>${esc(I.espejo)}</code> del repositorio en GitHub</a>: una instantánea semanal de todos los conjuntos y del manifiesto. El historial de git permite ver qué cambió y cuándo.</li>
          <li><a href="https://web.archive.org/web/*/${origin}/datos/*" rel="noopener">El Internet Archive</a>: los conjuntos de datos y el manifiesto, guardados cada semana.</li>
        </ul>
        <p class="note">Las copias de los documentos no se replican en público porque muchas nombran a personas, pero sus huellas sí: con el manifiesto de cualquier semana se puede comprobar que una copia no ha cambiado desde entonces.</p>`
            : `<p>Esta instancia todavía no se copia fuera de este sitio. Puedes descargar los conjuntos de datos y el manifiesto y guardarlos tú.</p>`
        }
      </section>`;
  return layout({
    title: "Datos abiertos",
    description: "Los datos del sitio en JSON con licencia CC BY 4.0, el manifiesto de copias archivadas con su huella y dónde se replican.",
    canonical: `${origin}/datos`,
    origin,
    body
  });
}

// Years the Ministry's databases don't include this council, and whether the latest is provisional.
function budgetGaps(): string {
  const data = budget as unknown as { faltan?: { liquidaciones: number[]; presupuestos: number[] }; años: Record<string, { liquidacion?: { estado?: string } }> };
  const list = (years: number[]) => (years.length > 1 ? `${years.slice(0, -1).join(", ")} y ${years[years.length - 1]}` : String(years[0]));
  const missing = [
    data.faltan?.liquidaciones.length ? `la liquidación de ${list(data.faltan.liquidaciones)}` : "",
    data.faltan?.presupuestos.length ? `el presupuesto de ${list(data.faltan.presupuestos)}` : ""
  ].filter(Boolean);
  const latest = Object.keys(data.años).filter((y) => data.años[y].liquidacion).sort().pop();
  const provisional = latest && data.años[latest].liquidacion?.estado === "avance";
  const parts = [
    missing.length ? `El Ayuntamiento no figura en ${missing.join(" ni en ")} publicados por el Ministerio.` : "",
    provisional ? `Las cuentas de ${latest} son provisionales.` : ""
  ].filter(Boolean);
  return parts.length ? `<li>${esc(parts.join(" "))}</li>` : "";
}
