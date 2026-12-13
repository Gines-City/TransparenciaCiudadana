// Who runs the site (/quienes-somos) and how to reach them (/contacto). Contact messages are
// kept in KV until the operator deletes them (GET /admin/mensajes), and each one is also sent to
// the operator by email and, if linked, to their Telegram chat. No public email address.

import I from "@instancia/instancia";
import { esc, layout, SITE_NAME } from "./pages";

export type Mensaje = {
  id: string;
  fecha: string;
  motivo: string;
  mensaje: string;
  pagina: string;
  contacto: string; // optional: empty if they don't want a reply
};

const MESSAGES_KEY = "mensajesContacto";
const MAX_MESSAGES = 500;
export const MOTIVOS = ["Un error en la web", "Prensa o colaboración", "Una sugerencia", "Otro"];

export async function loadMessages(kv: KVNamespace): Promise<Mensaje[]> {
  try {
    return JSON.parse((await kv.get(MESSAGES_KEY)) ?? "[]") as Mensaje[];
  } catch {
    return [];
  }
}

export async function saveMessages(kv: KVNamespace, list: Mensaje[]): Promise<void> {
  await kv.put(MESSAGES_KEY, JSON.stringify(list.slice(0, MAX_MESSAGES)));
}

// The form carries a stamp: when it was served, signed with the site's secret. A post without a
// valid one never loaded the form (bots post straight to /contacto); one sent within seconds was
// not typed by a person. Expired ones (a tab left open for days) ask to send again.
const STAMP_MIN_MS = 3_000;
const STAMP_MAX_MS = 24 * 3600_000;

async function stampMac(secret: string, t: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`contacto:${t}`)));
  return [...mac.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function contactStamp(secret: string, now = Date.now()): Promise<string> {
  const t = String(now);
  return `${t}.${await stampMac(secret, t)}`;
}

export async function checkStamp(secret: string, stamp: string, now = Date.now()): Promise<"ok" | "spam" | "expired"> {
  const [t, mac] = stamp.split(".");
  if (!/^\d{13}$/.test(t ?? "") || !mac || mac !== (await stampMac(secret, t))) return "spam";
  const age = now - Number(t);
  if (age < STAMP_MIN_MS) return "spam";
  return age > STAMP_MAX_MS ? "expired" : "ok";
}

// Reads a submitted form: the message, or what is missing. `web` is a honeypot. `pagina` is an
// address on this site or nothing; spam bots fill it with a town name and get the error.
export function parseContact(form: FormData | null, origin: string): { mensaje: Omit<Mensaje, "id" | "fecha"> } | { error: string } | { spam: true } {
  const field = (name: string, max: number) => String(form?.get(name) ?? "").trim().slice(0, max);
  if (field("web", 200)) return { spam: true };
  const pagina = field("pagina", 300);
  const motivo = MOTIVOS.includes(field("motivo", 80)) ? field("motivo", 80) : "Otro";
  const mensaje = field("mensaje", 4000);
  const contacto = field("contacto", 200);
  if (!mensaje) return { error: "Escribe tu mensaje." };
  if (pagina && pagina !== origin && !pagina.startsWith(`${origin}/`)) return { error: `La página tiene que ser una dirección de esta web (empieza por ${origin}/). Déjala vacía si no hace falta.` };
  if (contacto && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contacto)) return { error: "El correo no parece válido. Déjalo vacío si no quieres respuesta." };
  return { mensaje: { motivo, mensaje, pagina, contacto } };
}

export function contactNotice(origin: string, m: Mensaje): { subject: string; text: string } {
  return {
    subject: `Contacto: ${m.motivo}`,
    text: `Nuevo mensaje en ${origin}/contacto

Motivo:    ${m.motivo}
Página:    ${m.pagina || "—"}
Contacto:  ${m.contacto ? `${m.contacto} (responder a este correo le escribe directamente)` : "no quiere respuesta"}
Recibido:  ${m.fecha}

${m.mensaje}

---
Todos: GET ${origin}/admin/mensajes · borrar: POST ${origin}/admin/mensajes/borrar {"id":"${m.id}"}
`
  };
}

export function renderAboutPage(origin: string): string {
  const who = I.responsable ? `${esc(I.responsable)}, vecino de ${esc(I.municipio)},` : `un vecino de ${esc(I.municipio)}`;
  const body = `
      <section class="intro">
        <p class="eyebrow">Sobre esta web</p>
        <h1>Quiénes somos</h1>
        <p class="lede">${SITE_NAME} ${esc(I.municipio)} la mantiene ${who} a título personal. No es una web del ${esc(I.ayuntamiento)}.</p>
      </section>
      <section class="panel" aria-labelledby="qs-por-que">
        <h2 id="qs-por-que">Por qué existe</h2>
        <p>El Ayuntamiento publica cada semana anuncios, contratos y actas, pero en documentos largos, en lenguaje administrativo y repartidos por varias webs; muchos desaparecen del tablón a las pocas semanas. Esta web los lee cada día, los explica en lenguaje claro y guarda una copia, para que cualquier vecino pueda saber qué se decide y comprobarlo en el documento original.</p>
      </section>
      <section class="panel" aria-labelledby="qs-criterio">
        <h2 id="qs-criterio">Con qué criterio</h2>
        <p>Aquí no se publican opiniones: solo lo que dicen los documentos oficiales, cada uno con su enlace. Todos los grupos municipales se tratan con las mismas reglas, y las cifras salen de procesos automáticos que cualquiera puede repetir. Los resúmenes los escribe una IA y pueden tener errores; el documento original es siempre la referencia.</p>
        <p><a href="/metodo">Cómo se hace y cómo comprobarlo</a> · <a href="https://github.com/Gines-City/TransparenciaCiudadana" rel="noopener">código abierto</a></p>
      </section>
      <section class="panel" aria-labelledby="qs-contacto">
        <h2 id="qs-contacto">Errores, sugerencias y prensa</h2>
        <p>Si ves un error, echas algo en falta o quieres usar estos datos, <a href="/contacto">escríbenos</a>. Los errores se corrigen en cuanto se comprueban. Para retirar datos personales hay un <a href="/retirada">procedimiento propio</a>.</p>
      </section>
      <section class="panel" aria-labelledby="qs-privacidad">
        <h2 id="qs-privacidad">Tu privacidad aquí</h2>
        <p>Esta web no usa cookies ni pide registrarse. ${I.analitica ? "Para saber cuántas personas la visitan y qué páginas leen se usa Cloudflare Web Analytics, que no usa cookies ni identifica a nadie. " : ""}Lo que escribes en el formulario de contacto solo se usa para responderte y se borra cuando ya no hace falta.</p>
      </section>`;
  return layout({
    title: "Quiénes somos",
    description: `Quién mantiene ${SITE_NAME} ${I.municipio}, por qué y con qué criterio.`,
    canonical: `${origin}/quienes-somos`,
    origin,
    active: "quienes",
    body
  });
}

export function renderContactPage(origin: string, o: { pagina?: string; mensaje?: string; error?: string; stamp?: string } = {}): string {
  const form = `
        <form class="removal-form" method="post" action="/contacto">
          <label for="c-motivo">Sobre qué</label>
          <select id="c-motivo" name="motivo">${MOTIVOS.map((m) => `<option>${esc(m)}</option>`).join("")}</select>
          <label for="c-mensaje">Tu mensaje</label>
          <textarea id="c-mensaje" name="mensaje" rows="6" maxlength="4000" required></textarea>
          <label for="c-pagina">Página a la que te refieres (si es el caso)</label>
          <input id="c-pagina" name="pagina" type="url" maxlength="300" value="${esc(o.pagina ?? "")}" placeholder="${origin}/p/…" />
          <label for="c-contacto">Tu correo, si quieres respuesta</label>
          <input id="c-contacto" name="contacto" type="email" maxlength="200" autocomplete="email" />
          ${o.stamp ? `<input type="hidden" name="sello" value="${esc(o.stamp)}" />` : ""}
          <div class="hp" aria-hidden="true"><label for="c-web">No rellenes este campo</label><input id="c-web" name="web" tabindex="-1" autocomplete="off" /></div>
          <button class="button" type="submit">Enviar</button>
        </form>`;
  const body = `
      <section class="intro">
        <p class="eyebrow"><a href="/quienes-somos">Quiénes somos</a> · contacto</p>
        <h1>Escríbenos</h1>
        <p class="lede">Un error en un resumen o una cifra, algo que echas en falta, una pregunta de un medio: todo llega a quien mantiene la web.</p>
      </section>
      ${o.mensaje ? `<p class="notice-ok" role="status">${esc(o.mensaje)}</p>` : ""}
      ${o.error ? `<p class="notice-error" role="alert">${esc(o.error)}</p>` : ""}
      <section class="panel" aria-labelledby="c-form">
        <h2 id="c-form">Mensaje</h2>
        ${form}
        <p class="note">Solo guardamos lo que escribes aquí para leerlo y responderte, y se borra cuando ya no hace falta. Para pedir que se retire un documento con datos personales usa el <a href="/retirada">formulario de retirada</a>. Esta web no es del Ayuntamiento: para un trámite municipal, dirígete a su <a href="${esc(I.sede)}" rel="noopener noreferrer">sede electrónica</a>.</p>
      </section>`;
  return layout({
    title: "Contacto",
    description: `Escribe a quien mantiene ${SITE_NAME} ${I.municipio}: errores, sugerencias y prensa.`,
    canonical: `${origin}/contacto`,
    origin,
    active: "quienes",
    body
  });
}
