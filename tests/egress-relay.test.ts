import { test } from "node:test";
import assert from "node:assert/strict";
import { configureSedeRelay, withSedeProbe } from "../src/egress";

// One fetch for the whole file: the wrapper binds the fetch it finds the first time.
const calls: string[] = [];
let sedeDown = true;
let relayUp = true;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const req = new Request(input, init);
  calls.push(req.url.startsWith("https://relay.example/") ? `relay ${req.headers.get("x-relay-target")} ${req.headers.get("x-relay-redirect")} ${req.headers.get("cookie") ?? ""}` : `direct ${req.url}`);
  if (req.url.includes("cdn-cgi/trace")) return new Response("ip=192.0.2.1\ncolo=MAD\n");
  if (req.url.startsWith("https://relay.example/")) {
    if (!relayUp) return new Response("relay: upstream failed", { status: 502 });
    assert.equal(req.headers.get("x-relay-token"), "s".repeat(40));
    return new Response("from home", { status: 200, headers: { "x-relay-url": req.headers.get("x-relay-target")!, "set-cookie": "JSESSIONID=abc; Path=/" } });
  }
  if (sedeDown) return new Response("", { status: 522 });
  return new Response("direct");
}) as typeof fetch;

const stored = new Map<string, string>();
const kv = { get: async (k: string) => stored.get(k) ?? null, put: async (k: string, v: string) => void stored.set(k, v) } as unknown as KVNamespace;
const SEDE = "https://ayuntamientodegines.sedelectronica.es";

test("without a relay, a 522 stays a 522", async () => {
  configureSedeRelay({});
  const r = await fetch(`${SEDE}/board/`);
  assert.equal(r.status, 522);
});

test("a 522 is made again through the relay, which then goes first for a while; the answer keeps the e-office URL and cookies", async () => {
  configureSedeRelay({ SEDE_RELAY_URL: "https://relay.example/", SEDE_RELAY_TOKEN: "s".repeat(40) });
  calls.length = 0;
  await withSedeProbe(kv, "50 * * * *", "Junta de Gobierno", async () => {
    const r = await fetch(`${SEDE}/transparency/`, { headers: { cookie: "a=1" }, redirect: "manual" });
    assert.equal(await r.text(), "from home");
    assert.equal(r.url, `${SEDE}/transparency/`);
    assert.equal(r.headers.get("set-cookie"), "JSESSIONID=abc; Path=/");
    await fetch(`${SEDE}/board/`);
  });
  assert.deepEqual(calls.slice(0, 3), [`direct ${SEDE}/transparency/`, `relay ${SEDE}/transparency/ manual a=1`, `relay ${SEDE}/board/ follow `]);
  const entry = JSON.parse(stored.get("sedeSalida")!).at(-1);
  assert.deepEqual([entry.ok, entry.fallos, entry.relay, entry.relayFallos, entry.codigos], [0, 1, 2, 0, { 522: 1 }]);
});

test("with the relay failing too, the direct answer stands", async () => {
  relayUp = false;
  const r = await fetch(`${SEDE}/board/`);
  assert.equal(r.status, 522);
  relayUp = true;
});

test("other hosts and POSTs are never relayed", async () => {
  calls.length = 0;
  await fetch("https://example.org/x");
  const r = await fetch(`${SEDE}/x`, { method: "POST", body: "a" });
  assert.equal(r.status, 522);
  assert.deepEqual(calls, ["direct https://example.org/x", `direct ${SEDE}/x`]);
});
