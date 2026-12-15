// Notifications: email to the operator (removal requests) and webhooks for programs (new
// publications). Neither address nor secrets are in the code: the operator's email is the
// NOTIFY_EMAIL secret, webhook subscribers are registered with POST /admin/webhooks.

import { EmailMessage } from "cloudflare:email";
import type { FeedItem } from "./feeds";
import { TOPICS } from "./feeds";

// ---------------------------------------------------------------------------------------
// Email: through Resend when RESEND_API_KEY is set (the sender's domain verified in Resend),
// otherwise through Cloudflare Email Routing (the recipient a verified destination address of
// the account, the sender an address on a domain with Email Routing on).

export type MailEnv = { EMAIL?: SendEmail; NOTIFY_EMAIL?: string; NOTIFY_FROM?: string; RESEND_API_KEY?: string };

export const mailVia = (env: MailEnv): "resend" | "cloudflare" | null =>
  !env.NOTIFY_EMAIL ? null : env.RESEND_API_KEY ? "resend" : env.EMAIL ? "cloudflare" : null;

async function sendWithResend(env: MailEnv, from: string, subject: string, text: string, replyTo?: string): Promise<string | null> {
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: `Transparencia Ciudadana <${from}>`,
        to: [env.NOTIFY_EMAIL],
        subject: header(subject),
        text,
        ...(replyTo && /^[^\s@<>]+@[^\s@<>]+$/.test(replyTo) ? { reply_to: replyTo } : {})
      }),
      signal: AbortSignal.timeout(15000)
    });
    if (response.ok) return null;
    const detail = (await response.text().catch(() => "")).slice(0, 300);
    console.error("Resend failed", response.status, detail);
    return `Resend HTTP ${response.status}: ${detail}`;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("Resend failed", message);
    return `Resend: ${message}`;
  }
}

const b64 = (text: string) => {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
};
const header = (value: string) => value.replace(/[\r\n]+/g, " ").trim();
const encodedWord = (value: string) => (/^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${b64(value)}?=`);

export async function sendOperatorEmail(env: MailEnv, subject: string, text: string, replyTo?: string): Promise<string | null> {
  const via = mailVia(env);
  if (!via) return "email not configured (NOTIFY_EMAIL secret, and RESEND_API_KEY or the EMAIL binding)";
  const from = env.NOTIFY_FROM ?? "avisos@gines.city";
  if (via === "resend") return sendWithResend(env, from, subject, text, replyTo);
  if (!env.EMAIL || !env.NOTIFY_EMAIL) return "email not configured";
  const domain = from.split("@")[1] ?? "localhost";
  const lines = [
    `From: ${encodedWord("Transparencia Ciudadana")} <${from}>`,
    `To: <${header(env.NOTIFY_EMAIL)}>`,
    ...(replyTo && /^[^\s@<>]+@[^\s@<>]+$/.test(replyTo) ? [`Reply-To: <${header(replyTo)}>`] : []),
    `Subject: ${encodedWord(header(subject))}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@${domain}>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    (b64(text).match(/.{1,76}/g) ?? []).join("\r\n")
  ];
  try {
    await env.EMAIL.send(new EmailMessage(from, env.NOTIFY_EMAIL, lines.join("\r\n")));
    return null;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("sendOperatorEmail failed", message);
    return message;
  }
}

// ---------------------------------------------------------------------------------------
// Webhooks: after each scheduled run, new publications are POSTed as JSON to every
// subscriber whose topics match. Body: { evento, generado, items: [...] }, items in the same
// shape as the JSON Feed (/feeds/<topic>.json). Header X-Transparencia-Firma:
// sha256=<HMAC-SHA256 of the body with the subscriber's secret>.

export type Webhook = {
  id: string;
  url: string;
  temas: string[]; // topic slugs; ["todo"] for everything
  secreto: string;
  creadoEn: string;
  ultimoEnvio?: string;
  ultimoEstado?: string;
  fallos: number; // consecutive failures; delivery stops at MAX_FAILURES
};

export const MAX_FAILURES = 20;
const HOOKS_KEY = "webhooks";
const SEEN_KEY = "webhooksVistos";
const MAX_ITEMS_PER_DELIVERY = 50;

export async function loadWebhooks(kv: KVNamespace): Promise<Webhook[]> {
  const raw = await kv.get(HOOKS_KEY);
  try {
    return raw ? (JSON.parse(raw) as Webhook[]) : [];
  } catch {
    return [];
  }
}

export async function saveWebhooks(kv: KVNamespace, hooks: Webhook[]): Promise<void> {
  await kv.put(HOOKS_KEY, JSON.stringify(hooks));
}

export function newSecret(): string {
  return [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function sign(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Items not delivered before go to the matching subscribers. The first run only records
// what exists, so subscribers never get the whole archive at once.
export async function deliverNew(kv: KVNamespace, items: FeedItem[], toJson: (item: FeedItem) => unknown): Promise<{ nuevos: number; envios: number }> {
  const hooks = await loadWebhooks(kv);
  const rawSeen = await kv.get(SEEN_KEY);
  const seen = new Set<string>(rawSeen ? (JSON.parse(rawSeen) as string[]) : []);
  const fresh = rawSeen ? items.filter((item) => !seen.has(item.id)) : [];
  let envios = 0;
  if (fresh.length && hooks.length) {
    for (const hook of hooks) {
      if (hook.fallos >= MAX_FAILURES) continue;
      const topics = TOPICS.filter((t) => hook.temas.includes(t.slug));
      const matching = fresh.filter((item) => topics.some((t) => t.match(item))).slice(0, MAX_ITEMS_PER_DELIVERY);
      if (!matching.length) continue;
      const body = JSON.stringify({ evento: "nuevas-publicaciones", generado: new Date().toISOString(), temas: hook.temas, items: matching.map(toJson) });
      try {
        const response = await fetch(hook.url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "user-agent": "TransparenciaCiudadana-webhook/1",
            "x-transparencia-evento": "nuevas-publicaciones",
            "x-transparencia-firma": `sha256=${await sign(hook.secreto, body)}`
          },
          body,
          signal: AbortSignal.timeout(10000)
        });
        hook.ultimoEstado = `HTTP ${response.status}`;
        hook.fallos = response.ok ? 0 : hook.fallos + 1;
      } catch (error) {
        hook.ultimoEstado = error instanceof Error ? error.message.slice(0, 120) : "error";
        hook.fallos += 1;
      }
      hook.ultimoEnvio = new Date().toISOString();
      envios += 1;
    }
    await saveWebhooks(kv, hooks);
  }
  // Remember the current items (and the ones already seen, bounded) for next time.
  const next = [...new Set([...items.map((i) => i.id), ...seen])].slice(0, 5000);
  await kv.put(SEEN_KEY, JSON.stringify(next));
  return { nuevos: fresh.length, envios };
}
