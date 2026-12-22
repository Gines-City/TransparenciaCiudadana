import { test } from "node:test";
import assert from "node:assert/strict";
import I from "@instancia/instancia";
import { Descartados, esTransitorio, MAX_FALLOS_DOC } from "../src/fallos";
import { relayProblem, configureSedeRelay } from "../src/egress";
import { deliverNew, MAX_FAILURES } from "../src/notify";
import { sendAlerts } from "../src/telegramAlertas";
import { syncJunta } from "../src/juntaSync";
import { topicBySlug, type FeedItem } from "../src/feeds";
import { kvFalso, SEDE, sinEsperas, uuid } from "./apoyo/falsos";

sinEsperas();
console.error = () => {};
let answer: (url: string, init?: RequestInit) => Response | Promise<Response> = () => new Response("");
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => answer(new Request(input, init).url, init)) as typeof fetch;

test("what waiting fixes, and what it does not", () => {
  for (const p of ["preview page HTTP 522", "tablón: HTTP 0 (sin respuesta)", "HTTP 429", "sede HTTP 503 for https://x", "fetch failed", "Network connection lost.", "The operation was aborted due to timeout", "timed out after 60 s"]) assert.ok(esTransitorio(p), p);
  for (const p of ["HTTP 404 (text/html)", "no download link; h1=\"x\"", "no es un PDF", "Invalid PDF structure.", null, undefined, ""]) assert.ok(!esTransitorio(p), String(p));
});

test("a document is given up only for its own failures; the old lists are gone through again, ten a run", () => {
  const d = new Descartados({ porRepasar: [] });
  for (let n = 0; n < 50; n++) d.falla("a", "HTTP 522");
  assert.equal(d.has("a"), false);
  for (let n = 0; n < MAX_FALLOS_DOC; n++) d.falla("b", "Invalid PDF structure.");
  assert.equal(d.has("b"), true);
  let state: object = { omitidos: Array.from({ length: 12 }, (_, i) => `v${i}`) };
  const first = new Descartados(state);
  assert.deepEqual([first.has("v0"), first.has("v11")], [false, true]);
  first.descarta("v0");
  state = first.estado();
  const second = new Descartados(state);
  assert.deepEqual([second.has("v0"), second.has("v11")], [true, false]);
  assert.deepEqual(new Descartados(second.estado()).estado().porRepasar, []);
});

test("Junta: minutes that fail to download are read on the next run, and one broken PDF does not stop the rest", async () => {
  // The section's pages: each level links to the next; the last one lists three documents.
  const path = I.actasJunta!;
  const links = [1, 2, 3].map((n) => `<a href="${SEDE}/preview-document/${uuid(n)}">x</a>`).join("");
  answer = (url) => {
    const level = Number(new URL(url).searchParams.get("x") ?? 0);
    return new Response(level === path.length ? links : `<a onclick="wicketAjaxGet('?x=${level + 1}')">${path[level]}</a><span>${path[level]}<span class="linkExtraInfo"> (3)</span></span>`);
  };
  const { kv, json } = kvFalso();
  let down = true;
  const minutes = "JUNTA DE GOBIERNO LOCAL. ACTA DE LA SESIÓN ORDINARIA CELEBRADA POR LA JUNTA DE GOBIERNO LOCAL EL DÍA 9 DE DICIEMBRE DE 2026";
  const deps = {
    userAgent: "t",
    fetchDocumentDetails: async (link: string) => ({ title: "Acta de la Junta de Gobierno", html: "", pdfUrl: link, cookie: null }),
    downloadDocument: async (url: string) => (down && url.endsWith("1") ? { ok: false as const, problem: "HTTP 522 (), cookie=true" } : { ok: true as const, isPdf: true, buffer: new TextEncoder().encode(url).buffer as ArrayBuffer, type: "application/pdf", filename: null, size: 1, stream: null }),
    archive: async (base: string) => ({ estado: "guardado", clave: `${base}.pdf` }),
    extractPdfText: async (b: ArrayBuffer) => {
      if (new TextDecoder().decode(b).endsWith("3")) throw new Error("Invalid PDF structure.");
      return minutes;
    },
    hide: async () => []
  };
  await syncJunta(kv, deps);
  assert.deepEqual(json("junta").map((s: { id: string }) => s.id), [uuid(2)]);
  assert.deepEqual(json("juntaSync").omitidos, []);
  down = false;
  // The same count of documents: the section is listed again all the same.
  const status = await syncJunta(kv, deps);
  assert.deepEqual(json("junta").map((s: { id: string }) => s.id).sort(), [uuid(1), uuid(2)]);
  assert.match((status as { lastError: string }).lastError, /Invalid PDF/);
});

const item = (id: string, title = "Obras en la piscina"): FeedItem => ({ id, url: `https://x/${id}`, title, summary: "", date: "2026-12-20T00:00:00Z", source: "tablon", original: "" });

test("a webhook whose server was down gets what it missed; one given up is tried once a week", async () => {
  assert.ok(topicBySlug("todo"));
  const hook = { id: "h", url: "https://hook.example/", temas: ["todo"], secreto: "s", creadoEn: "", fallos: 0 };
  const { kv, json, data } = kvFalso({ webhooks: [hook], webhooksVistos: ["viejo"] });
  const got: string[][] = [];
  let status = 503;
  answer = (_url, init) => {
    got.push(JSON.parse(String(init?.body)).items.map((i: FeedItem) => i.id));
    return new Response("", { status });
  };
  const send = (...ids: string[]) => deliverNew(kv, ids.map((id) => item(id)), (i) => ({ id: i.id }));
  await send("viejo", "a");
  await send("viejo", "a", "b");
  status = 200;
  await send("viejo", "a", "b");
  assert.deepEqual(got, [["a"], ["a", "b"], ["a", "b"]]);
  assert.equal(json("webhooks")[0].pendientes, undefined);
  await send("viejo", "a", "b");
  assert.equal(got.length, 3);
  for (const [days, calls] of [[1, 3], [8, 4]]) {
    data.set("webhooks", JSON.stringify([{ ...hook, fallos: MAX_FAILURES, pendientes: ["a"], ultimoEnvio: new Date(Date.now() - days * 86400_000).toISOString() }]));
    await send("viejo", "a", "b");
    assert.equal(got.length, calls);
  }
});

test("a personal alert Telegram did not take goes out with the next run, once", async () => {
  const { kv, json } = kvFalso({ telegramSeguir: { "7": ["piscina"] } });
  const env = { TRANSPARENCIA_KV: kv, TELEGRAM_BOT_TOKEN: "t" } as never;
  const sent: string[] = [];
  let up = false;
  answer = (_url, init) => (up ? (sent.push(JSON.parse(String(init?.body)).text), Response.json({ ok: true, result: {} })) : new Response("", { status: 502 }));
  await sendAlerts(env, [item("a")]);
  assert.equal(json("telegramSeguirPendientes")["7"].length, 1);
  up = true;
  assert.equal((await sendAlerts(env, [])).enviados, 1);
  assert.equal((await sendAlerts(env, [])).enviados, 0);
  assert.match(sent[0], /piscina/);
});

test("the relay is up when it refuses a request without its token; anything else is reported", async () => {
  answer = () => new Response("unauthorized", { status: 401 });
  assert.equal(await relayProblem("https://relay.example/"), null);
  assert.equal(await relayProblem(undefined), null);
  answer = () => new Response("", { status: 530 });
  assert.match((await relayProblem("https://relay.example/")) ?? "", /HTTP 530/);
});

test("a server that accepts the connection and never answers does not hold the job up", async () => {
  configureSedeRelay({});
  answer = (_url, init) => new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)));
  await assert.rejects(fetch("https://lento.example/"), /timed out/);
  await assert.rejects(fetch(`${SEDE}/board/`), /timed out/);
});
