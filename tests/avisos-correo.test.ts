// Email alerts (src/emailAlertas.ts): sign-up with confirmation, changes only from the emailed
// link, alerts after each run, the daily limit and unsubscribing. Resend is faked.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { alertEmail, changeTerms, confirm, getSubscription, loadSubscriptions, runEmailAlerts, subscribe, unsubscribe, type EmailEnv } from "../src/emailAlertas";
import type { FeedItem } from "../src/feeds";

const ORIGIN = "https://example.org";
let sent: { to: string[]; subject: string; text: string; html?: string; headers?: Record<string, string> }[] = [];

function fakeKv() {
  const data = new Map<string, string>();
  return { data, kv: { get: async (k: string) => data.get(k) ?? null, put: async (k: string, v: string) => void data.set(k, v) } as unknown as KVNamespace };
}
let store = fakeKv();
const env = (extra: Partial<EmailEnv> = {}): EmailEnv => ({ TRANSPARENCIA_KV: store.kv, RESEND_API_KEY: "re_test", ...extra });

beforeEach(() => {
  store = fakeKv();
  sent = [];
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return new Response("{}", { status: 200 });
  }) as typeof fetch;
});

const item = (id: string, title: string, summary = ""): FeedItem => ({ id, url: `${ORIGIN}/p/${id}`, title, summary, date: "2026-12-15T09:00:00Z", source: "tablon", original: "" });
const only = async () => Object.values(await loadSubscriptions(store.kv))[0];

test("signing up sends one confirmation; asking again within minutes sends nothing more", async () => {
  assert.deepEqual(await subscribe(env(), ORIGIN, " Vecina@Example.com ", "piscina"), { ok: true });
  const sub = await only();
  assert.equal(sub.correo, "vecina@example.com");
  assert.equal(sub.confirmado, false);
  assert.deepEqual(sub.terminos, ["piscina"]);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].to, ["vecina@example.com"]);
  assert.match(sent[0].text, new RegExp(`${ORIGIN}/avisos/confirmar/${sub.id}`));
  await subscribe(env(), ORIGIN, "vecina@example.com", "feria");
  assert.equal(sent.length, 1);
  assert.deepEqual((await only()).terminos, ["piscina", "feria"]);
});

test("an address already confirmed gets a link, and nothing changes until it is used", async () => {
  await subscribe(env(), ORIGIN, "vecina@example.com", "piscina");
  const sub = await only();
  await confirm(store.kv, sub.id);
  sub.avisadoEn = undefined;
  store.data.set("correoSeguir", JSON.stringify({ [sub.id]: { ...(await only()), avisadoEn: undefined } }));
  sent = [];
  assert.deepEqual(await subscribe(env(), ORIGIN, "vecina@example.com", "Calle Real"), { ok: true });
  assert.deepEqual((await only()).terminos, ["piscina"]);
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /\/avisos\/gestionar\/[0-9a-f]{32}\?termino=Calle%20Real/);
});

test("bad input and a missing key are refused without sending", async () => {
  assert.equal((await subscribe(env(), ORIGIN, "no-es-un-correo", "piscina")).ok, false);
  assert.equal((await subscribe(env(), ORIGIN, "a@b.es", "ab")).ok, false);
  assert.equal((await subscribe(env({ RESEND_API_KEY: undefined }), ORIGIN, "a@b.es", "piscina")).ok, false);
  assert.equal(sent.length, 0);
});

test("from the link: add and drop words, then unsubscribe deletes everything", async () => {
  await subscribe(env(), ORIGIN, "vecina@example.com", "piscina");
  const { id } = await only();
  assert.equal(await changeTerms(store.kv, id, "anadir", "  Calle   Real "), null);
  assert.equal((await only()).confirmado, true);
  assert.match((await changeTerms(store.kv, id, "anadir", "calle real")) ?? "", /Ya sigues/);
  assert.equal(await changeTerms(store.kv, id, "quitar", "piscina"), null);
  assert.deepEqual((await only()).terminos, ["Calle Real"]);
  assert.equal(await unsubscribe(store.kv, id), true);
  assert.equal(await getSubscription(store.kv, id), null);
  assert.equal(await getSubscription(store.kv, "../../etc"), null);
});

test("alerts: the first run only records; then confirmed subscribers get what matches", async () => {
  await subscribe(env(), ORIGIN, "una@example.com", "piscina");
  await subscribe(env(), ORIGIN, "otra@example.com", "piscina");
  const subs = Object.values(await loadSubscriptions(store.kv));
  await confirm(store.kv, subs[0].id);
  sent = [];
  await runEmailAlerts(env(), ORIGIN, [item("a", "Obras en la piscina")]);
  assert.equal(sent.length, 0);
  const state = await runEmailAlerts(env(), ORIGIN, [item("a", "Obras en la piscina"), item("b", "Horario de la <piscina> de verano", "Abre en junio."), item("c", "Feria")]);
  assert.equal(state?.enviados, 1);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].to, ["una@example.com"]);
  assert.match(sent[0].subject, /piscina/);
  assert.match(sent[0].html ?? "", /Horario de la &lt;piscina&gt;/);
  assert.doesNotMatch(sent[0].html ?? "", /Feria|Obras en la piscina/);
  assert.equal(sent[0].headers?.["List-Unsubscribe"], `<${ORIGIN}/avisos/baja/${subs[0].id}>`);
  assert.equal(sent[0].headers?.["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
});

test("past the daily limit, alerts wait in the subscription and go out in a later run", async () => {
  await subscribe(env(), ORIGIN, "una@example.com", "piscina");
  await confirm(store.kv, (await only()).id);
  await runEmailAlerts(env(), ORIGIN, []);
  sent = [];
  const full = await runEmailAlerts(env({ EMAIL_DAILY_LIMIT: "1" }), ORIGIN, [item("b", "Piscina cubierta")]);
  assert.equal(full?.enCola, 1);
  assert.equal(sent.length, 0);
  assert.equal((await only()).pendientes?.length, 1);
  const later = await runEmailAlerts(env({ EMAIL_DAILY_LIMIT: "10" }), ORIGIN, [item("b", "Piscina cubierta")]);
  assert.equal(later?.enviados, 1);
  assert.equal((await only()).pendientes?.length, 0);
});

test("unconfirmed sign-ups older than a week are deleted by the run", async () => {
  await subscribe(env(), ORIGIN, "una@example.com", "piscina");
  const sub = await only();
  store.data.set("correoSeguir", JSON.stringify({ [sub.id]: { ...sub, creadoEn: "2026-01-01T00:00:00Z" } }));
  await runEmailAlerts(env(), ORIGIN, []);
  assert.deepEqual(await loadSubscriptions(store.kv), {});
});

test("the alert email names the words found and has the links to manage and to unsubscribe", () => {
  const mail = alertEmail(ORIGIN, { id: "f".repeat(32), correo: "x@y.es", terminos: ["piscina", "feria"], confirmado: true, creadoEn: "" }, [
    { id: "b", url: `${ORIGIN}/p/b`, title: "Piscina de verano", summary: "Abre en junio.", date: "2026-12-15T09:00:00Z", source: "tablon" }
  ]);
  assert.match(mail.subject, /^Nuevo sobre «piscina»: Piscina de verano$/);
  assert.match(mail.text, /\/avisos\/gestionar\/f{32}/);
  assert.match(mail.text, /\/avisos\/baja\/f{32}/);
  assert.match(mail.text, /15\/12\/2026/);
});
