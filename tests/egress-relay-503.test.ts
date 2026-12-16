import { test } from "node:test";
import assert from "node:assert/strict";
import { configureSedeRelay } from "../src/egress";

// Its own file: the relay goes first for a while after a failure, and that state is per module.
const calls: string[] = [];
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const req = new Request(input, init);
  calls.push(req.url.startsWith("https://relay.example/") ? "relay" : "direct");
  if (req.url.startsWith("https://relay.example/")) return new Response("from home", { headers: { "x-relay-url": req.headers.get("x-relay-target")! } });
  return new Response("Service Unavailable", { status: 503 });
}) as typeof fetch;

test("a 503 from the e-office (16 December 2026, Junta and agendas) is made again through the relay", async () => {
  configureSedeRelay({ SEDE_RELAY_URL: "https://relay.example/", SEDE_RELAY_TOKEN: "s".repeat(40) });
  const r = await fetch("https://ayuntamientodegines.sedelectronica.es/transparency/");
  assert.equal(await r.text(), "from home");
  assert.deepEqual(calls, ["direct", "relay"]);
});
