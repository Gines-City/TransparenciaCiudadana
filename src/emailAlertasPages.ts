// The pages of the email alerts (src/emailAlertas.ts): the form (/avisos), the confirmation
// (/avisos/confirmar/<id>), the page to change what one follows (/avisos/gestionar/<id>) and the
// one to unsubscribe (/avisos/baja/<id>). The links in emails open a page with a button (POST):
// mail scanners that open every link must not confirm or unsubscribe anyone.

import I from "@instancia/instancia";
import type { Suscripcion } from "./emailAlertas";
import { esc, layout } from "./pages";
import { MAX_TERMS } from "./telegramAlertas";

const EXAMPLES = ["Calle Real", "piscina", "empleo", "licencia de obra", "feria"];

const notices = (o: { mensaje?: string; error?: string }) =>
  `${o.mensaje ? `<p class="notice-ok" role="status">${esc(o.mensaje)}</p>` : ""}${o.error ? `<p class="notice-error" role="alert">${esc(o.error)}</p>` : ""}`;

const PRIVACY = `Solo guardamos tu correo y las palabras que sigues, para enviarte estos avisos: no se usan para nada más ni se ceden a nadie. Los correos salen a través de Resend, el servicio de envío que usamos. Cada correo trae un enlace para darte de baja, y al darte de baja se borra todo.`;

function page(origin: string, path: string, title: string, body: string, noindex = true) {
  return layout({ title, description: `Recibe un correo cuando el ${I.ayuntamiento} publique algo nuevo sobre lo que te interesa.`, canonical: `${origin}${path}`, origin, active: "avisos", noindex, body });
}

export function renderAvisosPage(
  origin: string,
  o: { termino?: string; correo?: string; mensaje?: string; error?: string; enviado?: boolean; bot?: string | null; telegramError?: string } = {}
): string {
  const examples = `<p class="avisos-examples">Por ejemplo: ${EXAMPLES.map((e) => `<a href="/avisos?termino=${encodeURIComponent(e)}">${esc(e)}</a>`).join(" · ")}</p>`;
  // Telegram first: no address to give, and the alert arrives on the phone at once.
  const telegram = I.telegram
    ? `<section class="avisos-tg" aria-labelledby="a-tg">
        <div class="avisos-tg-head">
          <span class="avisos-tg-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26"><path fill="currentColor" d="M21.9 4.3 18.7 19.4c-.2 1.1-.9 1.3-1.8.8l-4.9-3.6-2.4 2.3c-.3.3-.5.5-1 .5l.3-5 9.1-8.2c.4-.4-.1-.6-.6-.2L6.2 13 1.4 11.5c-1-.3-1.1-1 .2-1.5L20.5 2.8c.9-.3 1.7.2 1.4 1.5z"/></svg></span>
          <div><p class="avisos-tg-kicker">Recomendado</p><h2 id="a-tg">En Telegram</h2></div>
        </div>
        <p>Un mensaje en el móvil en cuanto se publique algo nuevo. No hace falta darnos el correo ni el teléfono: solo guardamos el número del chat y lo que sigues.</p>
        ${o.telegramError ? `<p class="notice-error" role="alert">${esc(o.telegramError)}</p>` : ""}
        <form class="avisos-tg-form" method="get" action="/avisos/telegram">
          <label for="t-termino">¿Qué quieres seguir?</label>
          <div class="avisos-tg-row">
            <input id="t-termino" name="termino" type="text" minlength="3" maxlength="60" value="${esc(o.termino ?? "")}" placeholder="Una calle, una empresa, un tema…" autocomplete="off" />
            <button class="button avisos-tg-button" type="submit">Seguir en Telegram</button>
          </div>
          ${examples}
        </form>
        <p class="avisos-tg-how">Se abre ${o.bot ? `<a href="https://t.me/${esc(o.bot)}">el bot</a>` : "el bot"}: pulsa <strong>Iniciar</strong> y listo. Desde el chat también puedes escribir <code>/seguir</code> con otra cosa, <code>/siguiendo</code> para ver lo que sigues o <code>/dejar</code> para dejarlo. Y en el <a href="https://t.me/${esc(I.telegram)}">canal</a>, cada mañana, el resumen de todo lo publicado.</p>
      </section>`
    : "";
  const form = o.enviado
    ? `<div class="avisos-sent"><p class="avisos-sent-title">Revisa tu correo</p><p>Te hemos enviado un enlace. Ábrelo para confirmar la dirección y empezar a recibir avisos. Si no llega en unos minutos, mira en la carpeta de correo no deseado.</p></div>`
    : `<form class="avisos-form" method="post" action="/avisos">
          <label for="a-termino">¿Qué quieres seguir?</label>
          <input id="a-termino" name="termino" type="text" required minlength="3" maxlength="60" value="${esc(o.termino ?? "")}" placeholder="Una calle, una empresa, un tema…" autocomplete="off" />
          ${telegram ? "" : examples}
          <label for="a-correo">Tu correo electrónico</label>
          <input id="a-correo" name="correo" type="email" required maxlength="200" autocomplete="email" value="${esc(o.correo ?? "")}" placeholder="nombre@ejemplo.com" />
          <div class="hp" aria-hidden="true"><label for="a-web">No rellenes este campo</label><input id="a-web" name="web" tabindex="-1" autocomplete="off" /></div>
          <button class="button${telegram ? " secondary" : ""}" type="submit">Avisarme por correo</button>
        </form>`;
  const body = `
      <section class="intro">
        <p class="eyebrow">Avisos</p>
        <h1>Te avisamos cuando salga algo nuevo</h1>
        <p class="lede">Elige una calle, una empresa o un tema. Cuando el ${esc(I.ayuntamiento)} publique algo que lo mencione en el tablón de anuncios, el ${esc(I.boletin.nombre)} o sus contratos, te llega un aviso con el resumen y el enlace.</p>
      </section>
      ${notices(o)}
      ${telegram}
      <section class="panel" aria-labelledby="a-form">
        <h2 id="a-form">${telegram ? "¿Sin Telegram? Por correo" : "Crear un aviso"}</h2>
        ${form}
        <p class="note">${PRIVACY} Puedes seguir hasta ${MAX_TERMS} cosas con el mismo correo.</p>
      </section>`;
  return page(origin, "/avisos", "Avisos en Telegram o por correo", body, false);
}

// A page with one button that does the action by POST.
function actionPage(origin: string, path: string, title: string, text: string, label: string, action: string, secondary?: string) {
  const body = `
      <section class="intro">
        <p class="eyebrow">Avisos</p>
        <h1>${esc(title)}</h1>
        <p class="lede">${text}</p>
      </section>
      <section class="panel">
        <form method="post" action="${esc(action)}"><button class="button" type="submit">${esc(label)}</button></form>
        ${secondary ?? ""}
      </section>`;
  return page(origin, path, title, body);
}

export function renderConfirmPage(origin: string, sub: Suscripcion): string {
  const terms = sub.terminos.map((t) => `«${esc(t)}»`).join(", ");
  return actionPage(origin, `/avisos/confirmar/${sub.id}`, "Confirma tus avisos", `Te escribiremos cuando se publique algo nuevo sobre ${terms}.`, "Confirmar y empezar a recibir avisos", `/avisos/confirmar/${sub.id}`);
}

export function renderUnsubscribePage(origin: string, sub: Suscripcion): string {
  return actionPage(
    origin,
    `/avisos/baja/${sub.id}`,
    "Darte de baja",
    "Dejarás de recibir avisos y borraremos tu correo y lo que sigues.",
    "Darme de baja",
    `/avisos/baja/${sub.id}`,
    `<p class="note"><a href="/avisos/gestionar/${sub.id}">Prefiero cambiar lo que sigo</a></p>`
  );
}

export function renderGonePage(origin: string, done: "baja" | "invalido"): string {
  const body = `
      <section class="intro">
        <p class="eyebrow">Avisos</p>
        <h1>${done === "baja" ? "Te has dado de baja" : "Este enlace ya no vale"}</h1>
        <p class="lede">${
          done === "baja"
            ? "No recibirás más avisos. Hemos borrado tu correo y lo que seguías."
            : "Puede que te dieras de baja, o que el enlace de confirmación caducara (dura una semana)."
        }</p>
      </section>
      <section class="panel"><p><a class="button secondary" href="/avisos">Crear un aviso nuevo</a></p></section>`;
  return page(origin, "/avisos", done === "baja" ? "Te has dado de baja" : "Enlace no válido", body);
}

export function renderManagePage(origin: string, sub: Suscripcion, o: { termino?: string; mensaje?: string; error?: string } = {}): string {
  const base = `/avisos/gestionar/${sub.id}`;
  const list = sub.terminos.length
    ? `<ul class="avisos-terms">${sub.terminos
        .map(
          (t) => `<li><span>${esc(t)}</span><form method="post" action="${base}"><input type="hidden" name="accion" value="quitar" /><input type="hidden" name="termino" value="${esc(t)}" /><button class="button secondary small" type="submit" aria-label="Dejar de seguir ${esc(t)}">Quitar</button></form></li>`
        )
        .join("")}</ul>`
    : `<p class="muted">No sigues nada ahora mismo: no te llegará ningún aviso hasta que añadas algo.</p>`;
  const add =
    sub.terminos.length < MAX_TERMS
      ? `<form class="avisos-add" method="post" action="${base}"><input type="hidden" name="accion" value="anadir" /><label for="m-termino">Seguir algo más</label><div class="avisos-add-row"><input id="m-termino" name="termino" type="text" required minlength="3" maxlength="60" value="${esc(o.termino ?? "")}" placeholder="Una calle, una empresa, un tema…" autocomplete="off" /><button class="button" type="submit">Añadir</button></div></form>`
      : `<p class="note">Ya sigues ${MAX_TERMS} cosas, el máximo. Quita alguna para añadir otra.</p>`;
  const body = `
      <section class="intro">
        <p class="eyebrow">Avisos</p>
        <h1>Tus avisos</h1>
        <p class="lede">Llegan a <strong>${esc(sub.correo)}</strong>${sub.confirmado ? "" : " (todavía sin confirmar: confirma desde el correo que te enviamos)"}.</p>
      </section>
      ${notices(o)}
      <section class="panel" aria-labelledby="m-list">
        <h2 id="m-list">Lo que sigues</h2>
        ${list}
        ${add}
      </section>
      <section class="panel" aria-labelledby="m-baja">
        <h2 id="m-baja">Darte de baja</h2>
        <p>Borra tu correo y todo lo que sigues.</p>
        <form method="post" action="/avisos/baja/${sub.id}"><button class="button secondary" type="submit">Darme de baja</button></form>
        <p class="note">${PRIVACY}</p>
      </section>`;
  return page(origin, base, "Tus avisos", body);
}
