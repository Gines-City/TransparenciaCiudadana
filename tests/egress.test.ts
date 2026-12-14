import { test } from "node:test";
import assert from "node:assert/strict";
import { parseTrace, withSedeProbe } from "../src/egress";

test("the trace page gives the egress address and data centre", () => {
  assert.deepEqual(parseTrace("fl=1\nh=cloudflare.com\nip=2a06:98c0:3600::103\nts=1\ncolo=MAD\nloc=ES\n"), { ip: "2a06:98c0:3600::103", colo: "MAD" });
  assert.deepEqual(parseTrace(""), { ip: null, colo: null });
});

test("a job's e-office requests are counted, 52x as failures, other hosts not at all", async () => {
  const stored = new Map<string, string>();
  const kv = { get: async (k: string) => stored.get(k) ?? null, put: async (k: string, v: string) => void stored.set(k, v) } as unknown as KVNamespace;
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("cdn-cgi/trace")) return new Response("ip=192.0.2.1\ncolo=MAD\n");
    if (url.includes("/board/")) return new Response("", { status: 522 });
    return new Response("ok");
  }) as typeof fetch;
  try {
    const out = await withSedeProbe(kv, "7 * * * *", "tablón", async () => {
      await fetch("https://ayuntamientodegines.sedelectronica.es/board/");
      await fetch("https://ayuntamientodegines.sedelectronica.es/transparency/");
      await fetch("https://example.org/");
      return 1;
    });
    assert.equal(out, 1);
    await withSedeProbe(kv, "15 * * * *", "BOP", async () => void (await fetch("https://example.org/")));
    const list = JSON.parse(stored.get("sedeSalida") ?? "[]");
    assert.equal(list.length, 1);
    assert.deepEqual({ ...list[0], at: undefined, ms: undefined }, { at: undefined, ms: undefined, cron: "7 * * * *", tarea: "tablón", ok: 1, fallos: 1, codigos: { 522: 1 }, ip: "192.0.2.1", colo: "MAD" });
  } finally {
    globalThis.fetch = real;
  }
});
