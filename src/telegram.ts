// Telegram channel: one digest a day with what was published since the last one, plus a
// reminder for deadlines that close within REMINDER_DAYS. It posts exactly what the feeds
// publish (itemsFrom), so withdrawn notices are never sent.
//
// Setup: the channel's @handle is `telegram` in the instance config, the bot token is the
// TELEGRAM_BOT_TOKEN secret, and the bot is an administrator of the channel that can post.

import I from "@instancia/instancia";
import { madridToday } from "./deadlines";
import type { FeedItem } from "./feeds";
import { sendAlerts } from "./telegramAlertas";

export type TelegramEnv = { TELEGRAM_BOT_TOKEN?: string; TRANSPARENCIA_KV: KVNamespace };

type State = {
  vistos?: string[]; // item ids already queued or sent
  cola?: QueuedItem[]; // published since the last digest
  recordados?: string[]; // ids whose closing deadline was already announced
  ultimoResumen?: string; // Madrid date of the last digest (YYYY-MM-DD)
  ultimoError?: string | null;
};
export type QueuedItem = { id: string; url: string; title: string; summary: string; source: FeedItem["source"] };

const KEY = "telegram";
const DIGEST_HOUR = 8; // Madrid time
const REMINDER_DAYS = 3;
const MAX_MESSAGE = 3900; // Telegram allows 4096 characters
const MAX_SEEN = 5000;

export const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
export const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const firstSentence = (s: string) => clip(s.replace(/\s+/g, " ").trim().match(/^.*?[.!?](\s|$)/)?.[0].trim() ?? s.trim(), 220);

export async function api(env: TelegramEnv, method: string, body: unknown): Promise<any> {
  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000)
  });
  const data = (await response.json().catch(() => ({}))) as { ok?: boolean; description?: string; result?: unknown };
  if (!data.ok) throw new Error(`Telegram ${method}: ${data.description ?? `HTTP ${response.status}`}`);
  return data.result;
}

async function loadState(kv: KVNamespace): Promise<State> {
  try {
    return JSON.parse((await kv.get(KEY)) ?? "{}") as State;
  } catch {
    return {};
  }
}

// One line per item: the title and its first sentence. BOP summaries are all the same
// boilerplate and failed summaries say nothing, so those get the title only; a contract shows
// its whole short summary (company and amount).
function line(item: QueuedItem, count = 1): string {
  const text = item.summary.replace(/\s+/g, " ").trim();
  const useful = text && item.source !== "bop" && !/^Resumen no disponible/i.test(text);
  const summary = !useful ? "" : item.source === "contrato" ? clip(text, 220) : firstSentence(text);
  const times = count > 1 ? ` (${count} anuncios)` : "";
  return `• <a href="${esc(item.url)}">${esc(clip(item.title, 160))}</a>${times}${summary && count === 1 ? ` ${esc(summary)}` : ""}`;
}

// Items with the same title (e.g. seven "Elecciones" notices) become one line.
export function lines(items: QueuedItem[]): string[] {
  const groups = new Map<string, QueuedItem[]>();
  for (const item of items) groups.set(item.title, [...(groups.get(item.title) ?? []), item]);
  return [...groups.values()].map((g) => line(g[0], g.length));
}

const SECTIONS: { source: FeedItem["source"]; title: string }[] = [
  { source: "tablon", title: "📋 Tablón de anuncios" },
  { source: "bop", title: `📰 ${I.boletin.nombre}` },
  { source: "contrato", title: "💶 Contratos menores" }
];

// The digest as one or more messages, each under Telegram's length limit.
export function digestMessages(origin: string, date: string, queued: QueuedItem[], closing: { item: FeedItem; fin: string }[]): string[] {
  const [y, m, d] = date.split("-");
  const blocks: string[] = [`<b>Hoy en ${esc(I.municipio)}</b> · ${d}/${m}/${y}`];
  if (closing.length) {
    blocks.push(
      `<b>⏰ Plazos que terminan pronto</b>\n${closing
        .map(({ item, fin }) => `• <a href="${esc(item.url)}">${esc(clip(item.title, 160))}</a> — hasta el ${fin.slice(8, 10)}/${fin.slice(5, 7)}`)
        .join("\n")}`
    );
  }
  for (const s of SECTIONS) {
    const items = queued.filter((i) => i.source === s.source);
    if (items.length) blocks.push(`<b>${s.title}</b> (${items.length})\n${lines(items).join("\n")}`);
  }
  blocks.push(`Más en ${esc(origin.replace(/^https?:\/\//, ""))} · Iniciativa ciudadana, no es una web oficial.`);

  // Pack blocks (and, for long sections, lines) into messages.
  const messages: string[] = [];
  let current = "";
  const push = (piece: string, sep: string) => {
    if (current && current.length + sep.length + piece.length > MAX_MESSAGE) {
      messages.push(current);
      current = piece;
    } else current = current ? `${current}${sep}${piece}` : piece;
  };
  for (const block of blocks) {
    if (block.length <= MAX_MESSAGE) push(block, "\n\n");
    else block.split("\n").forEach((l, i) => push(l, i === 0 ? "\n\n" : "\n"));
  }
  if (current) messages.push(current);
  return messages;
}

// The same digest for WhatsApp, which has no API to post: plain text with WhatsApp's *bold*
// and bare links, kept at GET /admin/whatsapp and sent to the operator's Telegram chat to paste.
export const WHATSAPP_KEY = "whatsappResumen";
const MAX_WHATSAPP = 3500;

export function whatsappDigest(origin: string, date: string, queued: QueuedItem[], closing: { item: FeedItem; fin: string }[]): string[] {
  const [y, m, d] = date.split("-");
  const plain = (s: string) => s.replace(/[*_~`]/g, "");
  const blocks: string[] = [`*Hoy en ${I.municipio}* · ${d}/${m}/${y}`];
  if (closing.length) {
    blocks.push(`*⏰ Plazos que terminan pronto*\n${closing.map(({ item, fin }) => `• ${plain(clip(item.title, 160))}, hasta el ${fin.slice(8, 10)}/${fin.slice(5, 7)}\n${item.url}`).join("\n")}`);
  }
  for (const s of SECTIONS) {
    const items = queued.filter((i) => i.source === s.source);
    if (!items.length) continue;
    const groups = new Map<string, QueuedItem[]>();
    for (const item of items) groups.set(item.title, [...(groups.get(item.title) ?? []), item]);
    const rows = [...groups.values()].map((g) => {
      const item = g[0];
      const text = item.summary.replace(/\s+/g, " ").trim();
      const useful = g.length === 1 && text && item.source !== "bop" && !/^Resumen no disponible/i.test(text);
      const summary = !useful ? "" : item.source === "contrato" ? clip(text, 220) : firstSentence(text);
      return `• ${plain(clip(item.title, 160))}${g.length > 1 ? ` (${g.length} anuncios)` : ""}${summary ? `. ${plain(summary)}` : ""}\n${item.url}`;
    });
    blocks.push(`*${s.title}* (${items.length})\n${rows.join("\n")}`);
  }
  blocks.push(`Más en ${origin.replace(/^https?:\/\//, "")} · Iniciativa ciudadana, no es una web oficial.`);
  const parts: string[] = [];
  let current = "";
  for (const piece of blocks.flatMap((b) => (b.length <= MAX_WHATSAPP ? [b] : b.split("\n")))) {
    if (current && current.length + 2 + piece.length > MAX_WHATSAPP) {
      parts.push(current);
      current = piece;
    } else current = current ? `${current}\n\n${piece}` : piece;
  }
  if (current) parts.push(current);
  return parts;
}

// Keeps the WhatsApp version and, if the instance has a WhatsApp channel and the operator linked their
// Telegram chat, sends it there as plain text to copy. Never fails the Telegram run.
async function keepWhatsapp(env: TelegramEnv, parts: string[], date: string): Promise<void> {
  try {
    await env.TRANSPARENCIA_KV.put(WHATSAPP_KEY, JSON.stringify({ fecha: date, partes: parts }));
    const chat = I.whatsapp ? await env.TRANSPARENCIA_KV.get("telegramAdmin") : null;
    if (!chat) return;
    await api(env, "sendMessage", { chat_id: Number(chat), text: "📲 Resumen para WhatsApp: copia el mensaje siguiente y pégalo en el canal.", link_preview_options: { is_disabled: true } });
    for (const text of parts) await api(env, "sendMessage", { chat_id: Number(chat), text, link_preview_options: { is_disabled: true } });
  } catch (error) {
    console.error("whatsapp digest", error);
  }
}

function closingSoon(items: FeedItem[], today: string, reminded: Set<string>): { item: FeedItem; fin: string }[] {
  const limit = new Date(`${today}T00:00:00Z`);
  limit.setUTCDate(limit.getUTCDate() + REMINDER_DAYS);
  const last = limit.toISOString().slice(0, 10);
  const out: { item: FeedItem; fin: string }[] = [];
  for (const item of items) {
    if (reminded.has(item.id)) continue;
    const fin = item.plazos?.map((p) => p.fin).filter((f): f is string => Boolean(f && f >= today && f <= last)).sort()[0];
    if (fin) out.push({ item, fin });
  }
  return out.sort((a, b) => a.fin.localeCompare(b.fin));
}

function madridHour(): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", hour: "numeric", hourCycle: "h23" }).format(new Date()));
}

// Whether today's digest should be out and is not. In winter the last job of the morning ends
// before DIGEST_HOUR (06:00 UTC is 07:00 in Madrid), so the first recovery pass sends it.
export async function resumenPendiente(env: TelegramEnv): Promise<boolean> {
  if (!I.telegram || !env.TELEGRAM_BOT_TOKEN) return false;
  return madridHour() >= DIGEST_HOUR && (await loadState(env.TRANSPARENCIA_KV)).ultimoResumen !== madridToday();
}

// The day of the last digest, for the health check (null: none, or no channel).
export async function ultimoResumen(env: TelegramEnv): Promise<string | null> {
  return I.telegram && env.TELEGRAM_BOT_TOKEN ? (await loadState(env.TRANSPARENCIA_KV)).ultimoResumen ?? null : null;
}

// Called after every scheduled run: queues what is new, and once a day from DIGEST_HOUR posts
// the digest. A failed post keeps the queue, so the next run tries again and nothing is lost.
export async function runTelegram(env: TelegramEnv, origin: string, items: FeedItem[], options: { force?: boolean } = {}) {
  if (!I.telegram || !env.TELEGRAM_BOT_TOKEN) return { estado: "sin configurar (telegram en la instancia, secreto TELEGRAM_BOT_TOKEN)" };
  const state = await loadState(env.TRANSPARENCIA_KV);
  const firstRun = !state.vistos;
  const seen = new Set(state.vistos ?? []);
  const queue = state.cola ?? [];
  const fresh: FeedItem[] = [];
  // The first run only records what exists, so the channel doesn't start with the whole archive.
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    if (firstRun) continue;
    queue.push({ id: item.id, url: item.url, title: item.title, summary: item.summary, source: item.source });
    fresh.push(item);
  }
  const today = madridToday();
  const reminded = new Set(state.recordados ?? []);
  let result: Record<string, unknown> = { estado: "en cola", cola: queue.length };

  const due = options.force || (state.ultimoResumen !== today && madridHour() >= DIGEST_HOUR);
  if (due) {
    try {
      const chat = `@${I.telegram}`;
      const closing = closingSoon(items, today, reminded);
      if (queue.length || closing.length) {
        for (const text of digestMessages(origin, today, queue, closing)) {
          await api(env, "sendMessage", { chat_id: chat, text, parse_mode: "HTML", link_preview_options: { is_disabled: true } });
        }
        await keepWhatsapp(env, whatsappDigest(origin, today, queue, closing), today);
        for (const c of closing) reminded.add(c.item.id);
        result = { estado: "enviado", canal: chat, publicaciones: queue.length, plazos: closing.length };
        queue.length = 0;
      } else result = { estado: "nada nuevo", canal: chat };
      state.ultimoResumen = today;
      state.ultimoError = null;
    } catch (error) {
      state.ultimoError = error instanceof Error ? error.message : String(error);
      result = { estado: "error", error: state.ultimoError, cola: queue.length };
      console.error("runTelegram failed", state.ultimoError);
    }
  }
  state.vistos = [...seen].slice(-MAX_SEEN);
  state.cola = queue;
  state.recordados = [...reminded].slice(-MAX_SEEN);
  await env.TRANSPARENCIA_KV.put(KEY, JSON.stringify(state));
  // Personal alerts (/seguir) go out as soon as an item is seen, not with the digest.
  try {
    const alertas = await sendAlerts(env, fresh);
    if (alertas.enviados || alertas.olvidados) result = { ...result, alertas };
  } catch (error) {
    console.error("telegram alerts", error);
  }
  return result;
}

// POST /admin/telegram/probar: checks the token and posts a test message to the channel.
export async function testTelegram(env: TelegramEnv) {
  if (!I.telegram) return { error: "falta telegram en la configuración de la instancia" };
  if (!env.TELEGRAM_BOT_TOKEN) return { error: "falta el secreto TELEGRAM_BOT_TOKEN" };
  try {
    const bot = await api(env, "getMe", {});
    const text = `✅ Prueba: ${esc(bot.first_name ?? bot.username)} está conectado. El resumen diario se publicará a partir de las ${DIGEST_HOUR}:00.`;
    await api(env, "sendMessage", { chat_id: `@${I.telegram}`, text, parse_mode: "HTML" });
    return { bot: `@${bot.username}`, canal: `@${I.telegram}` };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

