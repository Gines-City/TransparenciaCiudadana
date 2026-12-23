// /metodo: how the site gets, processes and checks its data, for any resident. Every claim
// here links to the code that does it, at the commit that is running.

import { annexYears, publishedNote } from "./annexes";
import { esc, layout } from "./pages";
import I from "@instancia/instancia";
import budget from "@instancia/presupuesto.json";
import { governmentSource, hasGovernment } from "./government";
import { COMMIT, REPO_URL } from "./version";
import { OCR_MODEL } from "./ocr";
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
          <div><dt>Tablón de anuncios</dt><dd>La sede electrónica del Ayuntamiento. Se revisa cada mañana a las 7:00; los resúmenes que fallaron se repiten en la misma pasada. ${code("src/worker.ts", "Código")}</dd></div>
          <div><dt>${esc(I.boletin.nombre)}</dt><dd>La página de cada boletín diario de la Diputación; se guardan los anuncios del ${esc(I.ayuntamiento)} con la categoría que les da el propio boletín. Cada mañana${I.boletin.historico ? `; además, cada mañana se leen hacia atrás los boletines anteriores, hasta el ${esc(I.boletin.historico.split("-").reverse().join("/"))}, cuando empieza el archivo en línea del boletín` : ""}. ${code("src/worker.ts", "Código")}</dd></div>
          ${I.normativa?.length ? `<div><dt>Normativa</dt><dd>Las ordenanzas, reglamentos, estatutos y bases de las secciones de normativa del portal de transparencia (${I.normativa.map((s) => esc(s.nombre.toLowerCase())).join(", ")}) y los anuncios de ordenanzas y reglamentos del ${esc(I.boletin.nombre)}, donde están las ordenanzas fiscales. Cada documento se guarda y su texto se divide en artículos con reglas fijas; las publicaciones de una misma norma se juntan en una página. Cada hora, unos pocos documentos. ${code("src/normativa.ts", "Código")}</dd></div>` : ""}
          ${hasGovernment ? `<div><dt>Alcaldes y partidos</dt><dd>${governmentSource()} Se usan para indicar quién gobernaba cada año en las páginas de presupuesto y fiestas, y para las páginas de <a href="/mandatos">cada mandato y cada alcalde</a>. Cada mandato va del día en que toma posesión la corporación (20 días después de las elecciones del cuarto domingo de mayo) al día en que lo hace la siguiente; los cambios de alcalde a mitad de mandato se fechan el 1 de enero, porque Wikipedia solo da el año. Si ves un error, corrígelo en Wikipedia. ${code("tools/gobierno/wikipedia.py", "Código")}</dd></div>` : ""}
          <div><dt>Logotipos de los partidos</dt><dd>Los archivos de dominio público de <a href="https://commons.wikimedia.org/" rel="noopener">Wikimedia Commons</a> (PSOE, PP, Vox, Ciudadanos, Izquierda Unida). Son marcas registradas de sus partidos y se muestran solo para identificarlos, todos igual. Los grupos sin logotipo libre llevan sus iniciales. ${code("src/parties.ts", "Código")}</dd></div>
          ${annexYears.length ? `<div><dt>Plantilla, inversiones y deuda</dt><dd>Los anexos del presupuesto de ${annexYears[0]} a ${annexYears[annexYears.length - 1]} (plantilla de personal, anexo de inversiones y estado de la deuda), leídos con reglas fijas o, si el documento no tiene un texto legible, a mano. ${publishedNote()} En todos, cada cifra enlaza a su documento y a una copia archivada. ${code("tools/sede/anexos.py", "Código")}</dd></div>` : ""}
          ${I.actasPleno ? `<div><dt>Pleno</dt><dd>Las actas del Pleno de la sección de transparencia de la sede electrónica (${esc(I.actasPleno[I.actasPleno.length - 1].replace(/\.$/, ""))}). Se leen con reglas fijas, sin IA: orden del día, resultado y votación de cada grupo, mociones y ruegos y preguntas. Cada lunes. ${code("src/pleno.ts", "Código")}</dd></div>` : ""}
          ${I.actasJunta ? `<div id="junta"><dt>Junta de Gobierno</dt><dd>Las actas de la Junta de Gobierno Local (${esc(I.actasJunta[I.actasJunta.length - 1].replace(/\.$/, ""))}), cada mañana. Se leen con reglas fijas, sin IA: fecha y asistencia, y de cada punto el expediente, un tema (subvenciones, contratos, patrimonio, premios, licencias, ayudas…), el resultado, la cifra más alta que cita el acuerdo, las empresas nombradas y un extracto del acuerdo. Se marcan como señales las modificaciones y prórrogas de contratos, los reconocimientos extrajudiciales de crédito, las convalidaciones, las omisiones de fiscalización y los reparos. Privacidad: en los extractos se sustituyen por [nombre] los particulares («D./Dª/Sr./Sra.» seguido de un nombre, salvo los miembros de la Junta), los DNI, correos y teléfonos, y los nombres de personas físicas que han recibido contratos; de las ayudas de emergencia social solo se guardan los importes. Las primeras actas (2019) muestran los DNI completos de los miembros: se archivan, pero su copia no se sirve. Las actas escaneadas se leen con reconocimiento de texto (Tesseract, en GitHub Actions) cuando hay tiempo. ${code("src/junta.ts", "Código")}</dd></div>` : ""}
          <div><dt>Presupuesto y fiestas</dt><dd>La base de datos CONPREL del Ministerio de Hacienda: presupuestos y liquidaciones que cada ayuntamiento envía al Ministerio. Se actualiza una vez al año.${givenAccounts()} ${code("tools/conprel/build.py", "Código")}</dd></div>
          ${
            I.contratosMenores
              ? `<div><dt>Contratos menores</dt><dd>Los anuncios de adjudicación de la sección de transparencia de la sede electrónica (${esc(I.contratosMenores[I.contratosMenores.length - 1].replace(/\.$/, ""))}), y los decretos de adjudicación que se publican en la misma sección. Cada lunes; los que no se pudieron leer se reintentan cada día. ${code("src/contracts.ts", "Código")}</dd></div>`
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
            <h3>Lee la IA</h3>
            <ul>
              <li>Los documentos escaneados, que no tienen texto: un modelo de visión (<code>${esc(OCR_MODEL.replace(/^@cf\//, ""))}</code>, de pesos abiertos) transcribe las dos primeras páginas de un anuncio, o todas las de una norma. El resumen se hace con lo que lee, y la procedencia de cada documento lo indica. ${code("src/ocr.ts", "Código")}</li>
              <li>Algunas páginas del BOP usan una tipografía defectuosa que pierde los espacios: el texto se descifra con una regla fija y el modelo de texto vuelve a poner los espacios; si cambiara cualquier letra, se descarta su respuesta.</li>
            </ul>
            <p class="note">La IA se limita a un presupuesto diario dentro del uso gratuito de Cloudflare: si se agota, lo pendiente sigue al día siguiente.</p>
          </div>
          <div>
            <h3>No lo escribe la IA</h3>
            <ul>
              <li>El texto de cada punto del orden del día: se copia literalmente del PDF.</li>
              <li>Los números de expediente y de resolución, y los enlaces entre documentos que comparten número (${code("src/pages.ts", "procedimientos")}).</li>
              <li>Las fechas de los plazos: se leen del texto de los datos clave con reglas fijas (${code("src/deadlines.ts", "código")}).</li>
              <li>Todas las cifras del presupuesto, las fiestas y los contratos, y las <a href="/empresas/senales">señales en los contratos menores</a>.</li>
              <li>El texto de cada norma y su división en títulos, capítulos y artículos: se copia del documento oficial. Las leyes que cita enlazan a su texto en el BOE a partir del número y la fecha de la cita.</li>
              <li>Lo que pasa en cada Pleno: votaciones, grupos y preguntas se leen de las actas con reglas fijas.</li>
              <li>La búsqueda: compara palabras, sin IA.</li>
            </ul>
            <p class="note">Estas partes dan siempre el mismo resultado con el mismo documento.</p>
          </div>
        </div>
      </section>

      <section class="panel" aria-labelledby="m-usar">
        <h2 id="m-usar">Búsqueda, avisos y señales</h2>
        <dl class="method-list">
          <div><dt>Búsqueda</dt><dd>Busca en los títulos, resúmenes, datos clave y órdenes del día de los anuncios, en los asuntos y preguntas del Pleno, en los contratos, las empresas y el texto completo de la normativa. No busca en el texto completo de los anuncios: muchos nombran a particulares y el sitio no sirve para buscar personas. Ignora tildes y plurales y entiende algunos sinónimos. ${code("src/search.ts", "Código")}</dd></div>
          ${I.telegram ? `<div><dt>Telegram</dt><dd>El canal <a href="https://t.me/${esc(I.telegram)}" rel="noopener">@${esc(I.telegram)}</a> publica cada mañana un resumen de lo publicado el día anterior y avisa de los plazos que terminan en tres días; el bot responde a <code>/hoy</code>, <code>/plazos</code> y <code>/buscar</code>. Solo publica lo de los últimos 30 días. ${code("src/telegram.ts", "Código")}</dd></div>` : ""}
          <div><dt>Licitaciones</dt><dd>Los contratos que el Ayuntamiento saca a concurso, de la Plataforma de Contratación del Sector Público (datos abiertos del Ministerio de Hacienda), leídos cada día: los abiertos, y de cada adjudicación las ofertas recibidas, el presupuesto, el importe, la empresa, la tramitación (ordinaria, urgente o emergencia) y la duración prevista. <a href="/empresas/licitaciones">Ver las licitaciones</a> · ${code("tools/placsp/extract.py", "código")}</dd></div>
          ${I.vecinos ? `<div><dt>Comparación con los vecinos</dt><dd>Los municipios con los que se compara ${esc(I.municipio)} están en un fichero del código. De ellos solo se leen fuentes nacionales, las mismas para todos y sin IA: CONPREL (gasto por áreas y por capítulos, ingresos y habitantes, cada mes, en la misma lectura que el presupuesto de ${esc(I.municipio)}), la deuda viva y el periodo medio de pago del Ministerio de Hacienda (cada mes) y las licitaciones y contratos menores de la Plataforma de Contratación, buscando cada ayuntamiento por su NIF (cada semana). No se descargan sus actas ni sus anuncios. Un contrato menor está «junto al límite» si su importe sin IVA llega al 90 % de 15.000 € (40.000 € en obras). <a href="/vecinos">Ver la comparación</a> · ${code("tools/vecinos/contratos.py", "código")}</dd></div>` : ""}
          ${I.contratosMenores ? `<div><dt>Personas físicas</dt><dd>Muchos contratos menores se adjudican a autónomos con su nombre. El sitio no publica esos nombres, ni en las páginas ni en los datos abiertos: agrupa los contratos de cada persona bajo un código fijo («Adjudicatario 7K2QX») para que se vea cuántos recibe. El código se calcula con una clave secreta, así que no se puede deducir del nombre; el anuncio oficial de cada contrato, enlazado, sí lo muestra. ${code("src/people.ts", "Código")}</dd></div>` : ""}
          ${I.contratosMenores ? `<div><dt>Señales en los contratos</dt><dd>Contratos junto al límite legal, varios seguidos a la misma empresa, sumas anuales por encima del límite y concentración, calculados con los importes publicados. Son hechos de los datos, no irregularidades, y solo nombran a empresas. <a href="/empresas/senales">Ver las señales</a> · ${code("src/signals.ts", "código")}</dd></div>` : ""}
        </dl>
      </section>

      <section class="panel" aria-labelledby="m-comprobar">
        <h2 id="m-comprobar">Cómo comprobarlo</h2>
        <ol class="method-steps">
          <li><strong>La versión.</strong> El pie de cada página enlaza al código exacto que está funcionando. Cada cambio publicado en GitHub se despliega solo, desde GitHub.</li>
          <li><strong>Una copia.</strong> En la ficha de cada documento, «Procedencia» muestra su huella. Descarga la copia y calcula la suya (<code>sha256sum archivo.pdf</code> en Linux o macOS, <code>Get-FileHash</code> en Windows): deben coincidir.</li>
          <li><strong>Si el original cambia.</strong> Los documentos ya copiados se vuelven a descargar de vez en cuando. Si el Ayuntamiento sustituye uno, la primera copia no se toca: la versión nueva se guarda al lado, la ficha lo dice y aparece en <a href="/cambios">documentos cambiados</a>, con lo que cambió en el texto. ${code("src/cambios.ts", "código")}</li>
          <li><strong>La extracción.</strong> Con el código descargado, <code>npm run replicar -- &lt;id&gt;</code> baja la copia, comprueba la huella y repite con el mismo programa la lectura del texto, el orden del día y los números de expediente, y los compara con lo publicado. Con <code>--ia</code> guarda la petición exacta que se hizo al modelo.</li>
          <li><strong>Los datos.</strong> Todo está en <a href="/datos">datos abiertos</a>, con una lista de cada copia y su huella.${I.espejo ? " Cada semana los datos y las huellas se copian fuera de Cloudflare, en GitHub y en el Internet Archive." : ""}</li>
          <li><strong>El presupuesto y los contratos.</strong> Se pueden reconstruir desde las fuentes oficiales con los pasos de la <a href="${REPO_URL}#replicar" rel="noopener">guía para replicar</a>.</li>
        </ol>
      </section>

      <section class="panel" aria-labelledby="m-limites">
        <h2 id="m-limites">Límites conocidos</h2>
        <ul>
          <li>Los documentos escaneados no tienen texto: un modelo de visión lee sus dos primeras páginas y el resumen se hace con lo que lee, así que puede tener errores de lectura (lo indica la procedencia de cada anuncio). Los escaneados en blanco y negro de fax todavía no se leen.</li>
          <li>Algunos PDF del BOP son imágenes: los de este año se leen con el modelo de visión para sacar sus números de expediente; los anteriores, no, y no se enlazan.</li>
          ${I.normativa?.length ? `<li>La normativa se divide en artículos automáticamente y puede fallar con formatos poco habituales; los anuncios del BOP escaneados aún no se leen, y las normas publicadas antes del ${esc((I.boletin.historico ?? "").split("-").reverse().join("/"))} que no se han modificado desde entonces solo aparecen si están en el portal de transparencia.</li>` : ""}
          ${I.contratosMenores ? `<li>De los decretos de adjudicación solo se lee el año: su fecha está en el margen del documento.</li><li>La fecha de un contrato menor es la «fecha de adjudicación» que imprime su anuncio. Desde 2024 suele coincidir con la de la firma del anuncio, así que varios contratos de un mismo día pueden haberse adjudicado antes y publicado juntos.</li>` : ""}
          ${I.limites.map((l) => `<li>${esc(l)}</li>`).join("")}
          ${budgetGaps()}
          <li>Los temas de los canales${I.contratosMenores ? " y las fiestas de cada contrato" : ""} se asignan por reglas sobre el título y pueden fallar en casos raros.</li>
        </ul>
        <p>¿Has encontrado un error? <a href="${REPO_URL}/issues" rel="noopener">Abre una incidencia</a> con la dirección de la página y lo que esperabas ver.</p>
      </section>

      <section class="panel" aria-labelledby="m-correcciones">
        <h2 id="m-correcciones">Correcciones</h2>
        <p>Cambios en cifras ya publicadas, con su motivo. El documento oficial es siempre la referencia: cuando el error está en él, no se corrige, se señala.</p>
        <h3>Diciembre de 2026: segunda revisión, lectura de los documentos</h3>
        <p>Una segunda revisión volvió a leer los 1.478 anuncios de contratos menores archivados y los anexos del presupuesto, y comparó cada cifra con su documento. Lo que ha cambiado:</p>
        <ul>
          <li><strong>Importes leídos a medias.</strong> Un importe escrito sin punto de miles o con punto decimal se leía solo en parte: 399/19 figuraba con 175 € y son 17.521,85 €; 417/19, con 501 € y son 5.017,02 €; 1806/2019, con 205 € y son 2.057 €; 2047/2019, con 90 € y son 2.528,90 €. El total de 2019 con importe pasa de 1.107.157,46 € a 1.133.311,23 €.</li>
          <li><strong>Empresas tratadas como personas.</strong> 36 contratos de empresas cuyo anuncio da un CIF de persona jurídica, pero sin forma jurídica en el nombre (MAPFRE VIDA, MARKEL, VIVENSUR…), se mostraban con un código como si fueran personas físicas. Ahora aparecen con su nombre.</li>
          <li><strong>Títulos.</strong> 42 títulos perdían las palabras «Ayuntamiento de Gines» («…organizado por el»), y 131 títulos largos se cortaban a mitad de palabra sin avisar; ahora terminan en «…».</li>
          <li><strong>Límite de un contrato menor.</strong> La ley exige un valor <em>inferior</em> a 15.000 € (o a 40.000 € en obras) sin IVA. Un importe de 18.150 € no lo es en ninguna lectura del IVA: ya no se dice que esté «dentro del límite si incluye el IVA».</li>
          <li><strong>Subvenciones.</strong> Cuando la base de datos nacional retira las concesiones de una convocatoria (a los cuatro años), se conservan las que ya se habían leído, en lugar de mostrar «ninguna».</li>
        </ul>
        <h3>Diciembre de 2026: auditoría externa de los datos</h3>
        <p>Una revisión externa comparó lo publicado aquí con los documentos de la sede y con los datos abiertos de la Plataforma de Contratación. Lo que ha cambiado:</p>
        <ul>
          <li><strong>IVA de los contratos menores.</strong> Este sitio decía que los importes de los anuncios de 2018–2020 eran «sin IVA» en un sitio y «con IVA» en otro. Los anuncios solo dicen «IMPORTE», sin aclararlo: ahora se dice así (<code>ivaIncluido: null</code> en <a href="/api/contratos">/api/contratos</a>). Cifras como 18.150 € (15.000 € + 21 %) hacen pensar que lo incluyen, pero no se da por hecho. Los decretos de adjudicación sí dan precio, IVA y total, y se guardan por separado. La señal de límite compara el importe con el límite más el IVA (la lectura más favorable al Ayuntamiento) y avisa cuando la respuesta depende del IVA. Las cifras publicadas no cambian.</li>
          <li><strong>Contratos publicados dos veces.</strong> El Ayuntamiento publicó 13 contratos en dos documentos (el mismo anuncio dos veces, o el anuncio y el decreto que lo corrige). Antes se contaban dos veces; ahora, una. Totales con importe: 2018, de 95.346,99 € a 79.053,63 €; 2019, de 1.184.367,35 € a 1.107.157,46 €. Número de contratos: 2018, de 8 a 7; 2019, de 156 a 147; 2024, de 255 a 253; 2026, de 453 a 452. Los rankings de empresas de esos años cambian en consecuencia. Los dos documentos siguen enlazados.</li>
          <li><strong>Avisos de los propios documentos.</strong> Siete números de expediente aparecen en dos contratos distintos (836/2019 está escrito también como 836/19) y nueve contratos tienen un expediente de un año posterior a su fecha de adjudicación: está así en los anuncios, y se marca sin cambiarlo.</li>
          <li><strong>Empresas escritas de varias formas.</strong> Se unen las grafías de una misma empresa por su CIF cuando el documento lo da, y si no, por el nombre sin palabras menores ni plurales («AD SONIDO AUDIOVISUALES» y «AD SONIDOS Y AUDIOVISUALES»), nunca uniendo una sociedad anónima con una limitada. Las personas físicas nunca se unen por el nombre. La dirección antigua de cada empresa lleva a la nueva.</li>
          <li><strong>2021–2023.</strong> La sección de contratos menores de la sede solo tiene unos pocos decretos de esos años (sobre todo de ambulancias). Ahora se avisa junto a cada total y ranking: que falten no significa que no hubiera contratos.</li>
          <li><strong>Junta de Gobierno.</strong> En actas escaneadas, la fecha de la sesión se tomaba a veces de una fecha citada en el texto (la sesión JGL/2021/29, del 2 de julio de 2021, figuraba el 26 de febrero de 2020). Ahora se toma de la cabecera del acta o del título de la sede. Un número de expediente ya no pasa al punto anterior cuando el acta anuncia el asunto urgente antes de tratarlo. <a href="/api/junta">/api/junta</a> dice si el acta es escaneada y cómo se leyó (<code>lectura</code>), y marca con <code>avisos</code> las sesiones cuyo número, título o fechas citadas no cuadran con su fecha. Las actas se releen poco a poco.</li>
          <li><strong>Licitaciones.</strong> Cuando la Plataforma da como adjudicación de un lote un precio por hora o por unidad (lotes 2 y 3 de la 6485/2024: 31,80 € y 23,30 €), se muestra como «precio unitario» y no entra en sumas ni en bajas.</li>
          <li><strong>Pleno.</strong> Si un punto con el mismo título y número se trata en dos sesiones, se dice en las dos: en 2021, el «reconocimiento extrajudicial de crédito n.º 1/2021» se aprobó el 5 de febrero (16 facturas) y el 31 de marzo (una factura de 2.032,80 €); son dos expedientes distintos con el mismo número.</li>
        </ul>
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
            ${row("Tablón de anuncios", "/api/entries", `${counts.tablon.toLocaleString("es-ES")} anuncios: resumen, datos clave, orden del día, expedientes, enlace al original y a la copia`, "cada día")}
            ${row("BOP de Sevilla", "/api/bop", `${counts.bop.toLocaleString("es-ES")} anuncios del Ayuntamiento en el boletín provincial`, "cada día")}
            ${row("Contratos menores", "/api/contratos", `${counts.contratos.toLocaleString("es-ES")} contratos: objeto, adjudicatario, importe si se publicó, fecha y, desde 2024, tramitación, tipo, plazo, órgano de contratación y código CPV`, "cada lunes")}
            ${I.normativa?.length ? row("Normativa", "/api/normativa", "Ordenanzas, reglamentos y otras normas: tipo, estado, publicaciones, artículos y enlace al documento oficial; el texto de cada una en su página", "cada día") : ""}
            ${I.actasJunta ? row("Junta de Gobierno", "/api/junta", "Sesiones y acuerdos: expediente, tema, resultado, cifra mayor, empresas, señales y extracto (sin datos de particulares)", "cada día") : ""}
            ${I.actasPleno ? row("Pleno", "/api/plenos", "Sesiones: asistencia por grupo, puntos del orden del día con su votación, mociones, ruegos y preguntas", "cada lunes") : ""}
            ${row("Manifiesto de copias", "/datos/manifiesto.json", `${counts.copias.toLocaleString("es-ES")} copias archivadas, cada una con su origen, fecha y huella SHA-256`, "cada día")}
            ${row("Servidor MCP para asistentes de IA", "/mcp", "Para conectar Claude, ChatGPT u otro asistente y preguntarle por estos datos", "al momento")}
            ${row("Canales por tema", "/feeds", "RSS y JSON Feed, con datos estructurados para programas", "cada día")}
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

// Years whose accounts came from the council itself (tools/conprel/liquidacion_pdf.py).
function givenAccounts(): string {
  const years = (budget as unknown as { años: Record<string, { liquidacion?: { origen?: unknown } }> }).años;
  return Object.keys(years)
    .filter((y) => years[y].liquidacion?.origen)
    .map((y) => ` La liquidación de ${y} no está en el Ministerio: se lee de los documentos que <a href="/presupuesto/${y}">entregó el Ayuntamiento</a>, y solo se acepta si todas las sumas cuadran.`)
    .join("");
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
