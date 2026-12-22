// Personal alerts in the Telegram bot: anyone can follow a word or phrase (a street, a company,
// a topic) with /seguir, and gets a private message when something new that mentions it is
// published (board notices, the provincial bulletin, minor contracts). /siguiendo lists what a
// chat follows and /dejar stops it.
//
// Stored in KV "telegramSeguir" as { chatId: [term, …] }: only the chat number and the words,
// nothing else about the person. A chat that blocks the bot is forgotten on the next alert.
// New items are those runTelegram sees for the first time, so an alert goes out with the run
// that finds the item (each source once a day), not only in the digest.

import { safeJson } from "./extract";
import type { FeedItem } from "./feeds";
import { api, clip, esc, lines, type TelegramEnv } from "./telegram";

const KEY = "telegramSeguir";
export const MAX_TERMS = 10;
export const MIN_LENGTH = 3;
export const MAX_LENGTH = 60;
const MAX_MESSAGE = 3700;

export type Follows = Record<string, string[]>;

export const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9ñ]+/g, " ")
    .trim();

// The term as a phrase that starts at a word boundary; a plural ending is allowed ("obra"
// finds "obras", "calle real" finds "Calle Real", "bar" does not find "barrio").
function pattern(term: string): RegExp {
  const words = normalize(term).split(" ").map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`(?:^| )${words.join(" ")}(?:s|es)?(?= |$)`);
}

function haystack(item: FeedItem): string {
  return normalize(
    [
      item.title,
      item.summary,
      item.categoria,
      item.procedimiento,
      ...(item.datos ?? []).map((d) => d.valor),
      ...(item.puntos ?? []).map((p) => p.texto),
      ...(item.expedientes ?? [])
    ]
      .filter(Boolean)
      .join(" ")
  );
}

export function matches(term: string, item: FeedItem): boolean {
  return pattern(term).test(haystack(item));
}

export async function loadFollows(kv: KVNamespace): Promise<Follows> {
  try {
    return JSON.parse((await kv.get(KEY)) ?? "{}") as Follows;
  } catch {
    return {};
  }
}

// Alerts Telegram did not take (it was down), by chat: sent with the next run's.
const WAITING_KEY = "telegramSeguirPendientes";
const MAX_WAITING = 40;

const save = (kv: KVNamespace, follows: Follows) => kv.put(KEY, JSON.stringify(follows));

// ---------------------------------------------------------------------------------------
// Commands. Each returns the HTML answer for the chat.

const EXAMPLES = "Por ejemplo:\n/seguir Calle Real\n/seguir piscina\n/seguir empleo";
const PRIVACY = "<i>Solo guardamos el número de este chat y las palabras que sigues. /dejar todo lo borra.</i>";

function list(terms: string[]): string {
  return terms.map((t, i) => `${i + 1}. ${esc(t)}`).join("\n");
}

export async function follow(kv: KVNamespace, chat: number, term: string): Promise<string> {
  const follows = await loadFollows(kv);
  const mine = follows[chat] ?? [];
  const clean = term.replace(/\s+/g, " ").trim();
  if (!clean) {
    const now = mine.length ? `\n\n<b>Ahora sigues:</b>\n${list(mine)}` : "";
    return `🔔 Escribe después de /seguir una calle, una empresa o un tema, y te enviaré un mensaje cuando el Ayuntamiento publique algo nuevo que lo mencione.\n\n${EXAMPLES}${now}`;
  }
  if (normalize(clean).length < MIN_LENGTH) return `Escribe al menos ${MIN_LENGTH} letras: con menos saldrían avisos de casi todo.`;
  if (clean.length > MAX_LENGTH) return `Es demasiado largo: escribe unas pocas palabras (como mucho ${MAX_LENGTH} letras).`;
  if (mine.some((t) => normalize(t) === normalize(clean))) return `Ya sigues «${esc(clean)}».\n\n<b>Sigues:</b>\n${list(mine)}`;
  if (mine.length >= MAX_TERMS) return `Puedes seguir hasta ${MAX_TERMS} cosas. Deja alguna con /dejar y vuelve a probar.\n\n<b>Sigues:</b>\n${list(mine)}`;
  follows[chat] = [...mine, clean];
  await save(kv, follows);
  return `🔔 Hecho. Te escribiré cuando se publique algo nuevo que mencione «${esc(clean)}» en el tablón de anuncios, el boletín o los contratos.\n\n<b>Sigues:</b>\n${list(follows[chat])}\n\n${PRIVACY}`;
}

export async function unfollow(kv: KVNamespace, chat: number, argument: string): Promise<string> {
  const follows = await loadFollows(kv);
  const mine = follows[chat] ?? [];
  if (!mine.length) return `No sigues nada todavía.\n\n${EXAMPLES}`;
  const arg = argument.trim();
  if (!arg) return `Escribe el número o las palabras que quieres dejar de seguir (por ejemplo, /dejar 1), o /dejar todo.\n\n<b>Sigues:</b>\n${list(mine)}`;
  let remaining: string[];
  if (/^todo$/i.test(arg)) remaining = [];
  else if (/^\d+$/.test(arg) && Number(arg) >= 1 && Number(arg) <= mine.length) remaining = mine.filter((_, i) => i !== Number(arg) - 1);
  else remaining = mine.filter((t) => normalize(t) !== normalize(arg));
  if (remaining.length === mine.length) return `No sigues «${esc(arg)}».\n\n<b>Sigues:</b>\n${list(mine)}`;
  if (remaining.length) follows[chat] = remaining;
  else {
    delete follows[chat];
    const waiting = (safeJson((await kv.get(WAITING_KEY)) ?? "{}") ?? {}) as Record<string, FeedItem[]>;
    if (waiting[chat]) {
      delete waiting[chat];
      await kv.put(WAITING_KEY, JSON.stringify(waiting));
    }
  }
  await save(kv, follows);
  return remaining.length ? `Hecho.\n\n<b>Sigues:</b>\n${list(remaining)}` : "Hecho: ya no sigues nada y hemos borrado este chat de la lista de avisos.";
}

export async function following(kv: KVNamespace, chat: number): Promise<string> {
  const mine = (await loadFollows(kv))[chat] ?? [];
  if (!mine.length) return `No sigues nada todavía. Con /seguir te aviso cuando se publique algo sobre lo que te interesa.\n\n${EXAMPLES}`;
  return `<b>🔔 Sigues:</b>\n${list(mine)}\n\nPara dejar de seguir algo: /dejar y su número.`;
}

// ---------------------------------------------------------------------------------------
// Sending. One message per chat with every new item that matches any of its terms.

export function alertMessage(terms: string[], items: FeedItem[]): string | null {
  const hits = items.filter((item) => terms.some((t) => matches(t, item)));
  if (!hits.length) return null;
  const found = terms.filter((t) => hits.some((item) => matches(t, item)));
  let text = `<b>🔔 Nuevo sobre ${found.map((t) => `«${esc(t)}»`).join(", ")}</b>`;
  const rows = lines(hits.map((i) => ({ id: i.id, url: i.url, title: i.title, summary: i.summary, source: i.source })));
  for (const [n, row] of rows.entries()) {
    if (text.length + row.length > MAX_MESSAGE) {
      text += `\n… y ${rows.length - n} más.`;
      break;
    }
    text += `\n${row}`;
  }
  return `${text}\n\n<i>/siguiendo para ver lo que sigues · /dejar para dejarlo</i>`;
}

export async function sendAlerts(env: TelegramEnv, items: FeedItem[]): Promise<{ chats: number; enviados: number; olvidados: number }> {
  const result = { chats: 0, enviados: 0, olvidados: 0 };
  if (!env.TELEGRAM_BOT_TOKEN) return result;
  const kv = env.TRANSPARENCIA_KV;
  const waiting = (safeJson((await kv.get(WAITING_KEY)) ?? "{}") ?? {}) as Record<string, FeedItem[]>;
  if (!items.length && !Object.keys(waiting).length) return result;
  const follows = await loadFollows(kv);
  // Written again from scratch: a chat that follows nothing any more leaves no trace here.
  const left: Record<string, FeedItem[]> = {};
  const gone: string[] = [];
  for (const [chat, terms] of Object.entries(follows)) {
    result.chats++;
    const late = (waiting[chat] ?? []).filter((w) => !items.some((i) => i.id === w.id));
    const own = [...late, ...items];
    const text = alertMessage(terms, own);
    if (!text) continue;
    try {
      await api(env, "sendMessage", { chat_id: Number(chat), text, parse_mode: "HTML", link_preview_options: { is_disabled: true } });
      result.enviados++;
    } catch (error) {
      // Blocked the bot, deleted the account or the chat: stop writing to it.
      if (/blocked|deactivated|chat not found|kicked/i.test(String(error))) gone.push(chat);
      else {
        console.error("telegram alert", error);
        left[chat] = own.filter((item) => terms.some((t) => matches(t, item))).slice(-MAX_WAITING);
      }
    }
  }
  if (Object.keys(left).length || Object.keys(waiting).length) await kv.put(WAITING_KEY, JSON.stringify(left));
  if (gone.length) {
    const fresh = await loadFollows(env.TRANSPARENCIA_KV);
    for (const chat of gone) delete fresh[chat];
    await save(env.TRANSPARENCIA_KV, fresh);
    result.olvidados = gone.length;
  }
  return result;
}

export const followHint = (query: string) => `\n\n🔔 Para que te avise cuando salga algo nuevo: /seguir ${esc(clip(query, MAX_LENGTH))}`;

// For the admin page: each followed term, how many Telegram chats and email subscriptions
// follow it, and how many of the given publications (the last 30 days) it matched. Chat
// numbers and addresses are not given out, only counts.
export function followSummary(
  follows: Follows,
  recent: FeedItem[],
  email: Follows = {}
): { chats: number; correos: number; seguimientos: number; terminos: { termino: string; chats: number; correos: number; coincidencias: number }[] } {
  const byTerm = new Map<string, { termino: string; chats: number; correos: number }>();
  let seguimientos = 0;
  const add = (source: Follows, field: "chats" | "correos") => {
    for (const terms of Object.values(source)) {
      for (const term of terms) {
        seguimientos++;
        const key = normalize(term);
        const t = byTerm.get(key) ?? { termino: term, chats: 0, correos: 0 };
        t[field]++;
        byTerm.set(key, t);
      }
    }
  };
  add(follows, "chats");
  add(email, "correos");
  const terminos = [...byTerm.values()]
    .map((t) => ({ ...t, coincidencias: recent.filter((item) => matches(t.termino, item)).length }))
    .sort((a, b) => b.chats + b.correos - (a.chats + a.correos) || b.coincidencias - a.coincidencias || a.termino.localeCompare(b.termino, "es"));
  return {
    chats: Object.values(follows).filter((t) => t.length).length,
    correos: Object.values(email).filter((t) => t.length).length,
    seguimientos,
    terminos
  };
}

// "Seguir en Telegram" on the web (/avisos): a link t.me/<bot>?start=s_<term> opens the bot,
// and pressing Start follows the term. The start parameter allows only A-Z a-z 0-9 _ - and 64
// characters, so the term goes as base64url; a term too long for that gets null (the link then
// opens the bot without it).
export function startPayload(term: string): string | null {
  const bytes = new TextEncoder().encode(term);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  const payload = `s_${btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
  return payload.length <= 64 ? payload : null;
}

export function termFromStart(argument: string): string | null {
  const m = argument.match(/^s_([A-Za-z0-9_-]{1,62})$/);
  if (!m) return null;
  try {
    const binary = atob(m[1].replace(/-/g, "+").replace(/_/g, "/"));
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
}
