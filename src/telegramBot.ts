// The Telegram bot and channel presentation, set up by the Worker itself so nothing is done by
// hand: channel photo, description and a pinned welcome post; the bot's description, command
// menu and answers in private chats (/hoy, /plazos). Applied once per SETUP_VERSION, retried on
// each hourly run until every step succeeds (the bot needs the channel permissions "Change
// channel info", "Post messages", "Edit messages" and "Pin messages").
//
// Pictures: public/telegram/canal.jpg (channel) and bot.jpg (bot; setMyProfilePhoto takes JPG
// only), 640×640, bundled into the Worker. Replace a file and bump SETUP_VERSION to change them.

import I from "@instancia/instancia";
import { madridToday } from "./deadlines";
import type { FeedItem } from "./feeds";
import { api, clip, esc, lines, type TelegramEnv } from "./telegram";
import type { Results } from "./search";
import { follow, followHint, following, termFromStart, unfollow } from "./telegramAlertas";
import channelPhoto from "../public/telegram/canal.jpg";
import botPhoto from "../public/telegram/bot.jpg";

// Bump to apply changes to the texts or the picture.
const SETUP_VERSION = 4;
const CONFIG_KEY = "telegramConfig";
type Config = { version?: number; bienvenida?: number; errores?: string[]; actualizado?: string };

const channel = () => `@${I.telegram}`;
const site = (origin: string) => origin.replace(/^https?:\/\//, "");
const buttons = (origin: string) => ({
  inline_keyboard: [[{ text: "📢 Canal", url: `https://t.me/${I.telegram}` }, { text: "🌐 Web", url: origin }]]
});

function welcomePost(origin: string, bot: string): string {
  return [
    `👋 <b>Bienvenida, bienvenido a Transparencia Ciudadana · ${esc(I.municipio)}</b>`,
    `Lo que publica el ${esc(I.ayuntamiento)}, explicado en lenguaje claro y guardado.`,
    `📋 <b>Cada mañana</b>, un resumen de lo publicado: tablón de anuncios, ${esc(I.boletin.nombre)} y contratos.`,
    `⏰ <b>Avisos de plazos</b> que están a punto de cerrar: ayudas, empleo, alegaciones, inscripciones.`,
    `🔗 Cada aviso enlaza a su explicación y al documento oficial, del que guardamos una copia.`,
    `🤖 Pregunta a @${esc(bot)}: /hoy para lo último, /plazos para los plazos abiertos, /buscar para buscar (por ejemplo, <code>/buscar piscina</code>).`,
    `🔔 <b>Avisos a tu medida</b>: escribe a @${esc(bot)} <code>/seguir Calle Real</code> (o una empresa, o un tema) y te enviará un mensaje cuando se publique algo nuevo que lo mencione.`,
    `<i>Iniciativa ciudadana independiente: no es una web oficial del ${esc(I.ayuntamiento)}. Código abierto.</i>`,
    `🌐 ${esc(site(origin))}`
  ].join("\n\n");
}

const CHANNEL_DESCRIPTION = () =>
  `Lo que publica el ${I.ayuntamiento}, explicado y guardado. Resumen cada mañana y avisos de plazos. Iniciativa ciudadana independiente, no oficial. ${site(I.sitio)}`;
const BOT_SHORT = () => `Lo que publica el ${I.ayuntamiento}, explicado. Iniciativa ciudadana, no oficial.`;
const BOT_DESCRIPTION = () =>
  `Te cuento lo que publica el ${I.ayuntamiento} en lenguaje claro: lo último del tablón de anuncios, del ${I.boletin.nombre} y los contratos, y los plazos abiertos para pedir ayudas, presentarte a un empleo o alegar. Con /seguir te aviso cuando salga algo sobre tu calle o lo que te interese.\n\nIniciativa ciudadana independiente, no es una web oficial.`;
const COMMANDS = [
  { command: "hoy", description: "Lo último que se ha publicado" },
  { command: "plazos", description: "Plazos abiertos (ayudas, empleo, alegaciones…)" },
  { command: "buscar", description: "Buscar: /buscar piscina, /buscar 938/2026" },
  { command: "seguir", description: "Avisos de lo nuevo: /seguir Calle Real" },
  { command: "siguiendo", description: "Lo que sigues" },
  { command: "dejar", description: "Dejar de seguir algo" },
  { command: "canal", description: "Únete al canal con el resumen diario" },
  { command: "ayuda", description: "Qué puedo hacer" }
];

// The webhook's secret header, derived from the bot token so it needs no secret of its own.
async function webhookSecret(token: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(token), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("telegram-webhook"));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// File uploads go as multipart/form-data.
async function upload(env: TelegramEnv, method: string, fields: Record<string, string>, file: { field: string; data: ArrayBuffer; name: string }) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  form.set(file.field, new Blob([file.data], { type: "image/jpeg" }), file.name);
  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, { method: "POST", body: form, signal: AbortSignal.timeout(20000) });
  const data = (await response.json().catch(() => ({}))) as { ok?: boolean; description?: string };
  if (!data.ok) throw new Error(`Telegram ${method}: ${data.description ?? `HTTP ${response.status}`}`);
}

// Applies the presentation if this version wasn't applied yet (or force). Each step is
// independent; failed ones are retried on the next run.
export async function setupTelegram(env: TelegramEnv, origin: string, force = false) {
  if (!I.telegram || !env.TELEGRAM_BOT_TOKEN) return { estado: "sin configurar" };
  const config = JSON.parse((await env.TRANSPARENCIA_KV.get(CONFIG_KEY)) ?? "{}") as Config;
  if (!force && config.version === SETUP_VERSION) return { estado: "ya aplicado", version: SETUP_VERSION };
  const errors: string[] = [];
  const step = async (name: string, run: () => Promise<unknown>) => {
    try {
      await run();
    } catch (error) {
      errors.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const bot = (await api(env, "getMe", {})) as { username: string };

  await step("comandos", () => api(env, "setMyCommands", { commands: COMMANDS }));
  await step("descripción corta del bot", () => api(env, "setMyShortDescription", { short_description: clip(BOT_SHORT(), 120) }));
  await step("descripción del bot", () => api(env, "setMyDescription", { description: clip(BOT_DESCRIPTION(), 512) }));
  await step("webhook", async () =>
    api(env, "setWebhook", {
      url: `${origin}/telegram/webhook`,
      secret_token: await webhookSecret(env.TELEGRAM_BOT_TOKEN!),
      allowed_updates: ["message"],
      drop_pending_updates: true
    })
  );
  await step("descripción del canal", () =>
    api(env, "setChatDescription", { chat_id: channel(), description: clip(CHANNEL_DESCRIPTION(), 255) }).catch((error) => {
      if (!String(error).includes("not modified")) throw error;
    })
  );
  await step("foto del canal", async () => {
    await upload(env, "setChatPhoto", { chat_id: channel() }, { field: "photo", data: channelPhoto, name: "canal.jpg" });
  });
  await step("foto del bot", () =>
    upload(env, "setMyProfilePhoto", { photo: JSON.stringify({ type: "static", photo: "attach://foto" }) }, { field: "foto", data: botPhoto, name: "bot.jpg" })
  );
  // The welcome post is sent and pinned once; later versions edit it in place.
  await step("mensaje de bienvenida", async () => {
    const text = welcomePost(origin, bot.username);
    const options = { parse_mode: "HTML", link_preview_options: { is_disabled: true }, reply_markup: buttons(origin) };
    if (config.bienvenida) {
      await api(env, "editMessageText", { chat_id: channel(), message_id: config.bienvenida, text, ...options }).catch((error) => {
        if (!String(error).includes("not modified")) throw error;
      });
    } else {
      const sent = (await api(env, "sendMessage", { chat_id: channel(), text, ...options })) as { message_id: number };
      config.bienvenida = sent.message_id;
      await env.TRANSPARENCIA_KV.put(CONFIG_KEY, JSON.stringify(config));
    }
    await api(env, "pinChatMessage", { chat_id: channel(), message_id: config.bienvenida, disable_notification: true });
  });

  const next: Config = { ...config, errores: errors, actualizado: new Date().toISOString(), version: errors.length ? config.version : SETUP_VERSION };
  await env.TRANSPARENCIA_KV.put(CONFIG_KEY, JSON.stringify(next));
  if (errors.length) console.error("setupTelegram", JSON.stringify(errors));
  return { estado: errors.length ? "con errores" : "aplicado", version: SETUP_VERSION, bot: `@${bot.username}`, errores: errors };
}

// ---------------------------------------------------------------------------------------
// Private chats with the bot. The answer goes back in the webhook response itself, so it
// costs no extra request.

// Whole lines only, so the HTML is never cut; the rest is on the site.
function fit(header: string, body: string[], origin: string): string {
  let text = header;
  for (const [i, l] of body.entries()) {
    if (text.length + l.length > 3700) return `${text}\n… y ${body.length - i} más en ${esc(site(origin))}`;
    text += `\n${l}`;
  }
  return text;
}

function whatsNew(items: FeedItem[], origin: string): string {
  const notices = items.filter((i) => i.source !== "contrato");
  const day = notices[0]?.date.slice(0, 10);
  if (!day) return "Todavía no hay publicaciones.";
  const shown = notices.filter((i) => i.date.startsWith(day));
  const [y, m, d] = day.split("-");
  const header = day === madridToday() ? "<b>Publicado hoy</b>" : `<b>Lo último</b> (${d}/${m}/${y})`;
  return fit(header, lines(shown.map((i) => ({ id: i.id, url: i.url, title: i.title, summary: i.summary, source: i.source }))), origin);
}

function openDeadlines(items: FeedItem[], origin: string): string {
  const today = madridToday();
  const open = items
    .flatMap((item) => (item.plazos ?? []).filter((p) => p.fin && p.fin >= today).map((p) => ({ item, fin: p.fin!, etiqueta: p.etiqueta })))
    .sort((a, b) => a.fin.localeCompare(b.fin));
  const unique = open.filter((o, i) => open.findIndex((x) => x.item.id === o.item.id) === i);
  if (!unique.length) return `Ahora mismo no hay plazos abiertos con fecha. Todos los plazos: ${esc(site(origin))}/plazos`;
  return fit(
    "<b>⏰ Plazos abiertos</b>",
    unique.map(({ item, fin, etiqueta }) => `• <a href="${esc(item.url)}">${esc(clip(item.title, 140))}</a> — ${esc(etiqueta.toLowerCase())} hasta el ${fin.slice(8, 10)}/${fin.slice(5, 7)}`),
    origin
  );
}

function help(origin: string): string {
  return [
    `👋 Hola. Te cuento lo que publica el ${esc(I.ayuntamiento)}, en lenguaje claro.`,
    "/hoy — lo último que se ha publicado\n/plazos — plazos abiertos para pedir ayudas, presentarte a un empleo o alegar\n/buscar <i>palabras</i> — busca anuncios, asuntos del Pleno, contratos y empresas (por ejemplo, /buscar piscina)\n/seguir <i>palabras</i> — te aviso cuando se publique algo nuevo que las mencione (una calle, una empresa, un tema)\n/siguiendo — lo que sigues; /dejar para dejarlo\n/canal — el resumen de cada mañana",
    `Todo está también en ${esc(site(origin))}. <i>Iniciativa ciudadana independiente, no es una web oficial.</i>`
  ].join("\n\n");
}

const KIND_ICON = { norma: "📜", anuncio: "📋", pleno: "🏛", junta: "🗂", contrato: "💶", empresa: "🏢" } as const;

function searchReply(query: string, results: Results | null, origin: string): string {
  if (!query) return "Escribe lo que buscas después del comando, por ejemplo:\n/buscar piscina\n/buscar Calle Real\n/buscar 938/2026";
  const more = `${origin}/buscar?q=${encodeURIComponent(query)}`;
  if (!results?.total) return `No hay resultados para «${esc(query)}». Prueba con menos palabras o con otra forma de decirlo.`;
  const body = results.hits.map((h) => {
    const url = new URL(h.url, origin).toString();
    const meta = h.kind === "anuncio" ? h.meta : h.kind === "contrato" ? h.text.split(" · ").slice(0, 2).join(" · ") : h.meta;
    return `${KIND_ICON[h.kind]} <a href="${esc(url)}">${esc(clip(h.title, 140))}</a>${meta ? ` — ${esc(clip(meta, 90))}` : ""}`;
  });
  return fit(`<b>🔎 ${results.total} resultado${results.total === 1 ? "" : "s"} para «${esc(clip(query, 60))}»</b>`, body, origin) + `\n\n<a href="${esc(more)}">Ver todos en la web</a>` + followHint(query);
}

export async function handleTelegramWebhook(
  request: Request,
  env: TelegramEnv,
  origin: string,
  loadItems: () => Promise<FeedItem[]>,
  find: (query: string) => Promise<Results>
): Promise<Response> {
  if (!env.TELEGRAM_BOT_TOKEN || request.headers.get("x-telegram-bot-api-secret-token") !== (await webhookSecret(env.TELEGRAM_BOT_TOKEN))) {
    return new Response("Forbidden", { status: 403 });
  }
  const update = (await request.json().catch(() => null)) as { message?: { chat: { id: number; type: string }; text?: string } } | null;
  const message = update?.message;
  if (!message || message.chat.type !== "private") return new Response("ok");
  const match = message.text?.trim().match(/^\/([a-z]+)(?:@\w+)?\s*([\s\S]*)$/i);
  const command = match?.[1].toLowerCase();
  const argument = (match?.[2] ?? "").trim().slice(0, 200);
  const nothingFound = (query: string) => `No he encontrado nada para «${esc(clip(query, 60))}».${followHint(query)}`;
  let text: string;
  // "/start adm_CODE" from the link on /admin: this chat receives the operator's alerts.
  const adminCode = command === "start" ? argument.match(/^adm_([A-Za-z0-9]{8,40})$/)?.[1] : undefined;
  if (adminCode) {
    const expected = await env.TRANSPARENCIA_KV.get("telegramAdminCode");
    if (expected && expected === adminCode) {
      await env.TRANSPARENCIA_KV.put("telegramAdmin", String(message.chat.id));
      await env.TRANSPARENCIA_KV.delete("telegramAdminCode");
      text = "🔔 Hecho: este chat recibirá las alertas de funcionamiento del sitio (fuentes que dejan de leerse, errores, contratos mayores nuevos).";
    } else text = "Ese enlace ha caducado. Genera otro desde la página de administración.";
  } else if (command === "start" && termFromStart(argument)) {
    // From "Seguir en Telegram" on the web (/avisos): Start follows the term.
    text = await follow(env.TRANSPARENCIA_KV, message.chat.id, termFromStart(argument)!);
  } else if (command === "hoy") text = whatsNew(await loadItems(), origin);
  else if (command === "plazos") text = openDeadlines(await loadItems(), origin);
  else if (command === "seguir") text = await follow(env.TRANSPARENCIA_KV, message.chat.id, argument);
  else if (command === "dejar") text = await unfollow(env.TRANSPARENCIA_KV, message.chat.id, argument);
  else if (command === "siguiendo") text = await following(env.TRANSPARENCIA_KV, message.chat.id);
  else if (command === "buscar") text = searchReply(argument, argument ? await find(argument) : null, origin);
  // Plain text without a command is taken as a search: it's what people will try first.
  else if (!command && message.text?.trim()) {
    const query = message.text.trim().slice(0, 200);
    const results = await find(query);
    text = results.total ? searchReply(query, results, origin) : `${nothingFound(query)}\n\n${help(origin)}`;
  }
  else if (command === "canal") text = `📢 Cada mañana, el resumen de lo publicado y los plazos que terminan pronto: https://t.me/${I.telegram}`;
  else text = help(origin);
  const reply = {
    method: "sendMessage",
    chat_id: message.chat.id,
    text,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    reply_markup: buttons(origin)
  };
  return new Response(JSON.stringify(reply), { headers: { "content-type": "application/json" } });
}
