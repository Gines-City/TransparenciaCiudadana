// Removal pages: the request form (/retirada), the public log of removals (/retiradas) and
// the notice shown instead of a copy that is no longer public.

import { turnstileWidget } from "./turnstile";
import { esc, layout } from "./pages";
import { type Bloqueo, GRACE_DAYS } from "./privacy";

const dateFormat = new Intl.DateTimeFormat("es-ES", { dateStyle: "long", timeZone: "Europe/Madrid" });
const day = (iso: string) => (Number.isNaN(Date.parse(iso)) ? iso : dateFormat.format(new Date(iso)));

const policy = `<p>Los anuncios del tablón que nombran a personas (listas de admitidos, nombramientos, notificaciones…) se pueden consultar aquí mientras el Ayuntamiento los publica en su sede. ${GRACE_DAYS} días después de que los retire, su copia deja de estar disponible: se conserva sin publicar y su huella SHA-256 sigue siendo pública, para que se pueda comprobar que no se ha alterado. Los anuncios del BOP siguen publicados porque el boletín los mantiene en línea.</p>`;

export function renderRemovalRequestPage(origin: string, o: { pagina?: string; mensaje?: string; error?: string; turnstileSiteKey?: string } = {}): string {
  const form = `
        <form class="removal-form" method="post" action="/retirada">
          <label for="r-pagina">Dirección de la página o del documento</label>
          <input id="r-pagina" name="pagina" type="url" required maxlength="300" value="${esc(o.pagina ?? "")}" placeholder="${origin}/p/…" />
          <label for="r-motivo">Motivo</label>
          <select id="r-motivo" name="motivo">
            <option>Aparecen mis datos personales</option>
            <option>Aparecen datos personales de otra persona</option>
            <option>Otro motivo</option>
          </select>
          <label for="r-explicacion">Explícalo brevemente</label>
          <textarea id="r-explicacion" name="explicacion" rows="5" maxlength="2000" required></textarea>
          <label for="r-contacto">Correo electrónico para responderte</label>
          <input id="r-contacto" name="contacto" type="email" required maxlength="200" autocomplete="email" />
          <div class="hp" aria-hidden="true"><label for="r-web">No rellenes este campo</label><input id="r-web" name="web" tabindex="-1" autocomplete="off" /></div>
          ${turnstileWidget(o.turnstileSiteKey)}
          <button class="button" type="submit">Enviar solicitud</button>
        </form>`;
  const body = `
      <section class="intro">
        <p class="eyebrow">Datos personales</p>
        <h1>Pedir la retirada de un documento</h1>
        <p class="lede">Si un documento archivado aquí contiene tus datos personales, o los de otra persona, y crees que no debería seguir publicado, cuéntanoslo.</p>
      </section>
      ${o.mensaje ? `<p class="notice-ok" role="status">${esc(o.mensaje)}</p>` : ""}
      ${o.error ? `<p class="notice-error" role="alert">${esc(o.error)}</p>` : ""}
      <section class="panel" aria-labelledby="r-form">
        <h2 id="r-form">Solicitud</h2>
        ${form}
        <p class="note">Solo guardamos lo que escribes aquí para tramitar la solicitud, y se borra en cuanto se resuelve. Respondemos en un plazo máximo de un mes. Las retiradas se anotan en el <a href="/retiradas">registro público</a> sin decir quién las pidió.</p>
      </section>
      <section class="panel" aria-labelledby="r-policy">
        <h2 id="r-policy">Qué se retira sin pedirlo</h2>
        ${policy}
        <p class="note">Para corregir o borrar tus datos en el documento original, dirígete al Ayuntamiento, que es quien lo publicó.</p>
      </section>`;
  return layout({
    title: "Pedir la retirada de un documento",
    description: "Cómo pedir que se retire un documento archivado que contiene datos personales.",
    canonical: `${origin}/retirada`,
    origin,
    body
  });
}

export function renderRemovalLogPage(origin: string, locks: Bloqueo[]): string {
  const kind = { tablon: "Tablón", bop: "BOP", contrato: "Contrato menor" } as const;
  const link = (l: Bloqueo) => (l.tipo === "tablon" ? `/p/${encodeURIComponent(l.id)}` : l.tipo === "bop" ? `/bop/${l.id}` : null);
  const rows = locks
    .map((l) => {
      const title = l.alcance === "todo" ? "Documento retirado a petición" : l.titulo;
      const href = link(l);
      return `<tr><td>${esc(day(l.fecha))}</td><td>${kind[l.tipo]}</td><th scope="row">${href ? `<a href="${href}">${esc(title)}</a>` : esc(title)}</th><td>${l.motivo === "datos personales" ? `Datos personales: el Ayuntamiento lo retiró de su sede hace más de ${GRACE_DAYS} días` : "A petición de una persona afectada"}</td><td>${l.alcance === "todo" ? "Página y copia" : "Copia"}</td></tr>`;
    })
    .join("");
  const body = `
      <section class="intro">
        <p class="eyebrow">Transparencia sobre el propio sitio</p>
        <h1>Registro de retiradas</h1>
        <p class="lede">Cada documento cuya copia o página se ha dejado de publicar, cuándo y por qué. Nunca se indica quién lo pidió.</p>
      </section>
      <section class="panel" aria-labelledby="l-list">
        <h2 id="l-list">${locks.length ? `${locks.length.toLocaleString("es-ES")} ${locks.length === 1 ? "retirada" : "retiradas"}` : "Sin retiradas todavía"}</h2>
        ${
          locks.length
            ? `<div class="table-scroll" tabindex="0" role="region" aria-label="Tabla de retiradas"><table class="budget-table data-table"><thead><tr><th scope="col">Fecha</th><th scope="col">Fuente</th><th scope="col">Documento</th><th scope="col">Motivo</th><th scope="col">Se retira</th></tr></thead><tbody>${rows}</tbody></table></div>`
            : `<p>Ningún documento se ha retirado todavía.</p>`
        }
        <p class="note">La huella SHA-256 de cada copia retirada sigue en el <a href="/datos/manifiesto.json">manifiesto</a>.</p>
      </section>
      <section class="panel" aria-labelledby="l-policy">
        <h2 id="l-policy">Política</h2>
        ${policy}
        <p><a href="/retirada">Pedir la retirada de un documento</a></p>
      </section>`;
  return layout({
    title: "Registro de retiradas",
    description: "Documentos cuya copia ha dejado de publicarse, cuándo y por qué.",
    canonical: `${origin}/retiradas`,
    origin,
    body
  });
}

export function removalTombstone(origin: string, lock: Bloqueo, sha256: string | null, record: string): string {
  const why =
    lock.motivo === "datos personales"
      ? `Contiene datos personales y el Ayuntamiento lo retiró de su sede electrónica hace más de ${GRACE_DAYS} días.`
      : "Se retiró a petición de una persona afectada.";
  const body = `
      <section class="intro">
        <p class="eyebrow">Copia retirada</p>
        <h1>Esta copia ya no se publica</h1>
        <p class="lede">${why} Desde el ${esc(day(lock.fecha))} se conserva sin publicar.</p>
      </section>
      <section class="panel" aria-labelledby="t-hash">
        <h2 id="t-hash">Sigue siendo comprobable</h2>
        ${sha256 ? `<p>Huella SHA-256 del archivo: <code class="hash">${esc(sha256)}</code></p>` : ""}
        <p>Quien tenga una copia puede comprobar que es el mismo documento calculando su huella. El <a href="${esc(record)}">registro de la copia</a> y el <a href="/datos/manifiesto.json">manifiesto</a> la mantienen.</p>
        <p class="note"><a href="/retiradas">Registro de retiradas</a> · <a href="/retirada">Política de datos personales</a></p>
      </section>`;
  return layout({
    title: "Copia retirada",
    description: why,
    canonical: `${origin}/retiradas`,
    origin,
    body
  });
}
