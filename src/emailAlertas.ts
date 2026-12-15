// Email alerts (/avisos): like the Telegram bot's /seguir, but by email. Anyone leaves an
// address and a word or phrase (a street, a company, a topic); after confirming the address from
// a link, they get an email when something new that mentions it is published (board notices,
// the provincial bulletin, minor contracts). Every email links to a page to add or drop words
// and to unsubscribe, which deletes everything.
//
// Stored in KV "correoSeguir" as { id: Suscripcion }. The id (128 random bits) is the only key
// to a subscription: it is in the links of the emails and nowhere else. Only the address and
// the words are kept; nothing about the person is shown in the admin page, only counts.
//
// Emails go through Resend (src/resend.ts sendMail). Its free plan sends 100 a day: alerts and
// confirmations stop at EMAIL_DAILY_LIMIT (default 90) and the alerts left wait in the
// subscription for the next run, so none is lost.

import I from "@instancia/instancia";
import type { FeedItem } from "./feeds";
import { sendMail, type ResendEnv } from "./resend";
import { matches, MAX_LENGTH, MAX_TERMS, MIN_LENGTH, normalize } from "./telegramAlertas";

export type Pendiente = { id: string; url: string; title: string; summary: string; date: string; source: FeedItem["source"] };

export type Suscripcion = {
  id: string;
  correo: string;
  terminos: string[];
  confirmado: boolean;
  creadoEn: string;
  confirmadoEn?: string;
  // Last confirmation or management email sent on request, so the form cannot flood an inbox.
  avisadoEn?: string;
  ultimoCorreo?: string;
  // Alerts not sent yet (the daily limit was reached, or Resend failed).
  pendientes?: Pendiente[];
};

export type Store = Record<string, Suscripcion>;
export type EmailEnv = ResendEnv & { TRANSPARENCIA_KV: KVNamespace; EMAIL_DAILY_LIMIT?: string };

const KEY = "correoSeguir";
const SEEN_KEY = "correoVistos";
const STATE_KEY = "correoAvisos";
const MAX_SEEN = 5000;
const MAX_PENDING = 40;
const MAX_UNCONFIRMED = 500;
const UNCONFIRMED_DAYS = 7;
const RESEND_MINUTES = 10;

export const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

export async function loadSubscriptions(kv: KVNamespace): Promise<Store> {
  try {
    return JSON.parse((await kv.get(KEY)) ?? "{}") as Store;
  } catch {
    return {};
  }
}

const save = (kv: KVNamespace, store: Store) => kv.put(KEY, JSON.stringify(store));

export const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
export const validId = (id: string) => /^[0-9a-f]{32}$/.test(id);

// The same rules as /seguir in Telegram. Returns the problem, or null when the term is fine.
export function termProblem(term: string, mine: string[]): string | null {
  if (normalize(term).length < MIN_LENGTH) return `Escribe al menos ${MIN_LENGTH} letras: con menos llegarían avisos de casi todo.`;
  if (term.length > MAX_LENGTH) return `Es demasiado largo: escribe unas pocas palabras (como mucho ${MAX_LENGTH} letras).`;
  if (mine.some((t) => normalize(t) === normalize(term))) return `Ya sigues «${term}».`;
  if (mine.length >= MAX_TERMS) return `Puedes seguir hasta ${MAX_TERMS} cosas. Quita alguna para añadir otra.`;
  return null;
}

export const cleanTerm = (s: string) => s.replace(/\s+/g, " ").trim();

// ---------------------------------------------------------------------------------------
// Daily sending budget (alerts and confirmations), counted per UTC day.

const budgetKey = () => `correoCuenta:${new Date().toISOString().slice(0, 10)}`;
const limitOf = (env: EmailEnv) => Math.max(1, Number(env.EMAIL_DAILY_LIMIT) || 90);

export async function sentToday(kv: KVNamespace): Promise<number> {
  return Number((await kv.get(budgetKey())) ?? 0);
}

async function spend(env: EmailEnv): Promise<boolean> {
  const used = await sentToday(env.TRANSPARENCIA_KV);
  if (used >= limitOf(env)) return false;
  await env.TRANSPARENCIA_KV.put(budgetKey(), String(used + 1), { expirationTtl: 3 * 86400 });
  return true;
}

// ---------------------------------------------------------------------------------------
// Emails. Plain text plus a simple HTML version with inline styles (email clients drop
// stylesheets), both with the links to manage and to unsubscribe.

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function shell(title: string, inner: string, footer: string): string {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width" /><title>${esc(title)}</title></head><body style="margin:0;padding:0;background:#eef1f8;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;color:#111936">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#eef1f8"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border-radius:16px;border:1px solid #e0e5f0">
<tr><td style="padding:20px 24px;background:#1a2f9e;background-image:linear-gradient(135deg,#1a2f9e,#2547d0 60%,#5b3fd0);border-radius:16px 16px 0 0;color:#ffffff;font-weight:700;font-size:15px">Transparencia Ciudadana · ${esc(I.municipio)}</td></tr>
<tr><td style="padding:24px">${inner}</td></tr>
<tr><td style="padding:16px 24px;border-top:1px solid #e0e5f0;color:#586180;font-size:12px;line-height:1.6">${footer}</td></tr>
</table></td></tr></table></body></html>`;
}

const button = (href: string, label: string) =>
  `<a href="${esc(href)}" style="display:inline-block;padding:12px 20px;border-radius:12px;background:#2547d0;color:#ffffff;font-weight:700;text-decoration:none">${esc(label)}</a>`;

const NOT_OFFICIAL = "Iniciativa ciudadana, no es una web oficial del Ayuntamiento.";

export function confirmationEmail(origin: string, sub: Suscripcion) {
  const link = `${origin}/avisos/confirmar/${sub.id}`;
  const terms = sub.terminos.map((t) => `«${t}»`).join(", ");
  const subject = `Confirma tus avisos de ${I.municipio}`;
  const text = `Hola:\n\nAlguien (seguramente tú) ha pedido avisos por correo cuando el ${I.ayuntamiento} publique algo nuevo sobre ${terms}.\n\nPara empezar a recibirlos, confirma tu dirección aquí:\n${link}\n\nSi no lo has pedido tú, no hagas nada: sin confirmar no te escribiremos más y la dirección se borra en ${UNCONFIRMED_DAYS} días.\n\n${origin}\n${NOT_OFFICIAL}`;
  const html = shell(
    subject,
    `<h1 style="margin:0 0 12px;font-size:22px">Confirma tus avisos</h1><p style="margin:0 0 16px;line-height:1.6">Alguien (seguramente tú) ha pedido avisos por correo cuando el ${esc(I.ayuntamiento)} publique algo nuevo sobre <strong>${esc(terms)}</strong>.</p><p style="margin:0 0 20px">${button(link, "Confirmar mi correo")}</p><p style="margin:0;color:#586180;font-size:14px;line-height:1.6">Si no lo has pedido tú, no hagas nada: sin confirmar no te escribiremos más y la dirección se borra en ${UNCONFIRMED_DAYS} días.</p>`,
    `${esc(NOT_OFFICIAL)} <a href="${esc(origin)}" style="color:#2547d0">${esc(origin.replace(/^https?:\/\//, ""))}</a>`
  );
  return { subject, text, html };
}

// Sent when someone asks, from the form, for alerts at an address that is already subscribed:
// the change is made only from the link, so nobody can change someone else's alerts.
export function manageEmail(origin: string, sub: Suscripcion, term: string) {
  const link = `${origin}/avisos/gestionar/${sub.id}${term ? `?termino=${encodeURIComponent(term)}` : ""}`;
  const subject = `Tus avisos de ${I.municipio}`;
  const text = `Hola:\n\nHas pedido${term ? ` seguir «${term}»` : " cambiar tus avisos"}. Este correo ya recibe avisos, así que el cambio se hace desde este enlace:\n${link}\n\nSi no lo has pedido tú, no hagas nada.\n\n${origin}\n${NOT_OFFICIAL}`;
  const html = shell(
    subject,
    `<h1 style="margin:0 0 12px;font-size:22px">Tus avisos</h1><p style="margin:0 0 16px;line-height:1.6">Has pedido ${term ? `seguir <strong>«${esc(term)}»</strong>` : "cambiar tus avisos"}. Este correo ya recibe avisos, así que el cambio se hace desde aquí:</p><p style="margin:0 0 20px">${button(link, term ? `Añadir «${term}»` : "Gestionar mis avisos")}</p><p style="margin:0;color:#586180;font-size:14px">Si no lo has pedido tú, no hagas nada.</p>`,
    esc(NOT_OFFICIAL)
  );
  return { subject, text, html };
}

const SOURCE_LABEL: Record<FeedItem["source"], string> = { tablon: "Tablón de anuncios", bop: "Boletín Oficial de la Provincia", contrato: "Contrato menor" };
const day = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const snippet = (s: string, max = 260) => ([...s].length > max ? `${[...s].slice(0, max - 1).join("").trimEnd()}…` : s);

export function alertEmail(origin: string, sub: Suscripcion, items: Pendiente[]) {
  const manage = `${origin}/avisos/gestionar/${sub.id}`;
  const unsubscribe = `${origin}/avisos/baja/${sub.id}`;
  const found = sub.terminos.filter((t) => items.some((i) => matches(t, i as FeedItem)));
  const about = (found.length ? found : sub.terminos).map((t) => `«${t}»`).join(", ");
  const subject = items.length === 1 ? `Nuevo sobre ${about}: ${snippet(items[0].title, 80)}` : `${items.length} publicaciones nuevas sobre ${about}`;
  const text = `Novedades en ${I.municipio} sobre ${about}:\n\n${items
    .map((i) => `${i.title}\n${SOURCE_LABEL[i.source]} · ${day(i.date)}\n${i.summary ? `${snippet(i.summary)}\n` : ""}${i.url}`)
    .join("\n\n")}\n\n—\nCambiar lo que sigues: ${manage}\nDarte de baja: ${unsubscribe}\n${NOT_OFFICIAL}`;
  const rows = items
    .map(
      (i) => `<tr><td style="padding:14px 0;border-top:1px solid #e0e5f0"><p style="margin:0 0 4px;font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#586180">${esc(SOURCE_LABEL[i.source])} · ${esc(day(i.date))}</p><a href="${esc(i.url)}" style="color:#1a34a3;font-weight:700;font-size:16px;line-height:1.4;text-decoration:none">${esc(i.title)}</a>${
        i.summary ? `<p style="margin:6px 0 0;line-height:1.55;color:#111936">${esc(snippet(i.summary))}</p>` : ""
      }</td></tr>`
    )
    .join("");
  const html = shell(
    subject,
    `<p style="margin:0 0 4px;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#2547d0">Tu aviso</p><h1 style="margin:0 0 8px;font-size:21px;line-height:1.3">Novedades sobre ${esc(about)}</h1><table role="presentation" width="100%" cellspacing="0" cellpadding="0">${rows}</table>`,
    `Recibes este correo porque sigues ${esc(sub.terminos.map((t) => `«${t}»`).join(", "))}. <a href="${esc(manage)}" style="color:#2547d0">Cambiar lo que sigues</a> · <a href="${esc(unsubscribe)}" style="color:#2547d0">Darte de baja</a><br />${esc(NOT_OFFICIAL)} Los resúmenes se escriben con ayuda de IA y pueden tener errores: el documento oficial es la referencia.`
  );
  return { subject, text, html, headers: { "List-Unsubscribe": `<${unsubscribe}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } };
}

// ---------------------------------------------------------------------------------------
// The form and the links.

export type SubscribeResult = { ok: true } | { ok: false; error: string };

// The answer on the page is the same whether the address was new or not, so the form does not
// tell anyone which addresses are subscribed.
export async function subscribe(env: EmailEnv, origin: string, email: string, rawTerm: string): Promise<SubscribeResult> {
  if (!env.RESEND_API_KEY) return { ok: false, error: "Los avisos por correo no están disponibles ahora mismo. Prueba con Telegram." };
  const correo = email.trim().toLowerCase();
  const term = cleanTerm(rawTerm);
  if (!EMAIL_RE.test(correo) || correo.length > 200) return { ok: false, error: "Escribe una dirección de correo válida." };
  const problem = term ? termProblem(term, []) : "Escribe qué quieres seguir: una calle, una empresa, un tema.";
  if (problem) return { ok: false, error: problem };

  const kv = env.TRANSPARENCIA_KV;
  const store = await loadSubscriptions(kv);
  const existing = Object.values(store).find((s) => s.correo === correo);
  const recent = (s: Suscripcion) => s.avisadoEn && Date.now() - Date.parse(s.avisadoEn) < RESEND_MINUTES * 60000;

  if (existing?.confirmado) {
    if (recent(existing)) return { ok: true };
    if (!(await spend(env))) return { ok: false, error: "Hoy ya no podemos enviar más correos. Inténtalo mañana." };
    const error = await sendMail(env, { to: correo, ...manageEmail(origin, existing, term) });
    if (error) return { ok: false, error: "No hemos podido enviar el correo. Inténtalo más tarde." };
    existing.avisadoEn = new Date().toISOString();
    await save(kv, store);
    return { ok: true };
  }

  let sub = existing;
  if (sub) {
    if (!sub.terminos.some((t) => normalize(t) === normalize(term)) && sub.terminos.length < MAX_TERMS) sub.terminos.push(term);
    if (recent(sub)) {
      await save(kv, store);
      return { ok: true };
    }
  } else {
    if (Object.values(store).filter((s) => !s.confirmado).length >= MAX_UNCONFIRMED) return { ok: false, error: "Hay demasiadas altas sin confirmar. Inténtalo mañana." };
    sub = { id: newId(), correo, terminos: [term], confirmado: false, creadoEn: new Date().toISOString() };
    store[sub.id] = sub;
  }
  if (!(await spend(env))) return { ok: false, error: "Hoy ya no podemos enviar más correos. Inténtalo mañana." };
  const error = await sendMail(env, { to: correo, ...confirmationEmail(origin, sub) });
  if (error) {
    if (!existing) delete store[sub.id];
    await save(kv, store);
    return { ok: false, error: "No hemos podido enviar el correo de confirmación. Revisa la dirección o inténtalo más tarde." };
  }
  sub.avisadoEn = new Date().toISOString();
  await save(kv, store);
  return { ok: true };
}

export async function getSubscription(kv: KVNamespace, id: string): Promise<Suscripcion | null> {
  if (!validId(id)) return null;
  return (await loadSubscriptions(kv))[id] ?? null;
}

export async function confirm(kv: KVNamespace, id: string): Promise<Suscripcion | null> {
  const store = await loadSubscriptions(kv);
  const sub = validId(id) ? store[id] : undefined;
  if (!sub) return null;
  if (!sub.confirmado) {
    sub.confirmado = true;
    sub.confirmadoEn = new Date().toISOString();
    await save(kv, store);
  }
  return sub;
}

// Add or drop a term. Returns the problem, or null when done.
export async function changeTerms(kv: KVNamespace, id: string, action: "anadir" | "quitar", rawTerm: string): Promise<string | null> {
  const store = await loadSubscriptions(kv);
  const sub = validId(id) ? store[id] : undefined;
  if (!sub) return "Este enlace ya no vale.";
  const term = cleanTerm(rawTerm);
  if (action === "anadir") {
    const problem = termProblem(term, sub.terminos);
    if (problem) return problem;
    sub.terminos.push(term);
    // Following from the link in an email also confirms the address.
    if (!sub.confirmado) Object.assign(sub, { confirmado: true, confirmadoEn: new Date().toISOString() });
  } else {
    const left = sub.terminos.filter((t) => normalize(t) !== normalize(term));
    if (left.length === sub.terminos.length) return `No sigues «${term}».`;
    sub.terminos = left;
  }
  await save(kv, store);
  return null;
}

// Unsubscribe: everything about the address is deleted.
export async function unsubscribe(kv: KVNamespace, id: string): Promise<boolean> {
  const store = await loadSubscriptions(kv);
  if (!validId(id) || !store[id]) return false;
  delete store[id];
  await save(kv, store);
  return true;
}

// ---------------------------------------------------------------------------------------
// After each run: new items go to the confirmed subscriptions whose terms they match. The
// first run only records what exists. Unconfirmed subscriptions older than a week are deleted.

export type EmailRunState = { ultimaPasada: string; enviados: number; enCola: number; ultimoError: string | null };

export async function runEmailAlerts(env: EmailEnv, origin: string, items: FeedItem[]): Promise<EmailRunState | null> {
  if (!env.RESEND_API_KEY) return null;
  const kv = env.TRANSPARENCIA_KV;
  const rawSeen = await kv.get(SEEN_KEY);
  const seen = new Set<string>(rawSeen ? (JSON.parse(rawSeen) as string[]) : []);
  const fresh = rawSeen ? items.filter((i) => !seen.has(i.id)) : [];
  const store = await loadSubscriptions(kv);

  const state: EmailRunState = { ultimaPasada: new Date().toISOString(), enviados: 0, enCola: 0, ultimoError: null };
  const updates = new Map<string, Partial<Suscripcion>>();
  for (const sub of Object.values(store)) {
    if (!sub.confirmado || !sub.terminos.length) continue;
    const hits = fresh.filter((item) => sub.terminos.some((t) => matches(t, item)));
    const pending = [...(sub.pendientes ?? [])];
    for (const h of hits) if (!pending.some((p) => p.id === h.id)) pending.push({ id: h.id, url: h.url, title: h.title, summary: h.summary, date: h.date, source: h.source });
    if (!pending.length) continue;
    const batch = pending.slice(-MAX_PENDING);
    if (await spend(env)) {
      const error = await sendMail(env, { to: sub.correo, ...alertEmail(origin, sub, batch) });
      if (!error) {
        state.enviados++;
        updates.set(sub.id, { pendientes: [], ultimoCorreo: new Date().toISOString() });
        continue;
      }
      state.ultimoError = error;
    }
    state.enCola++;
    updates.set(sub.id, { pendientes: batch });
  }

  // Saved over a fresh read, so a change made from the form during the run is kept.
  const latest = await loadSubscriptions(kv);
  const cutoff = Date.now() - UNCONFIRMED_DAYS * 86400000;
  for (const [id, sub] of Object.entries(latest)) {
    if (!sub.confirmado && Date.parse(sub.creadoEn) < cutoff) delete latest[id];
    else if (updates.has(id)) Object.assign(sub, updates.get(id));
  }
  await save(kv, latest);
  await kv.put(SEEN_KEY, JSON.stringify([...new Set([...items.map((i) => i.id), ...seen])].slice(0, MAX_SEEN)));
  await kv.put(STATE_KEY, JSON.stringify(state));
  return state;
}

// For the admin page: counts only, never the addresses.
export async function emailAlertsState(env: EmailEnv) {
  const kv = env.TRANSPARENCIA_KV;
  const store = await loadSubscriptions(kv);
  const subs = Object.values(store);
  const last = JSON.parse((await kv.get(STATE_KEY)) ?? "null") as EmailRunState | null;
  return {
    activo: Boolean(env.RESEND_API_KEY),
    confirmadas: subs.filter((s) => s.confirmado).length,
    sinConfirmar: subs.filter((s) => !s.confirmado).length,
    enCola: subs.filter((s) => s.pendientes?.length).length,
    enviadosHoy: await sentToday(kv),
    limiteDiario: limitOf(env),
    ultimaPasada: last?.ultimaPasada ?? null,
    ultimoError: last?.ultimoError ?? null,
    // The terms of confirmed subscriptions, as { chatLikeKey: terms } for followSummary.
    seguimientos: Object.fromEntries(subs.filter((s) => s.confirmado).map((s, i) => [String(i), s.terminos]))
  };
}
