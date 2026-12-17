// Since 13 December 2026 the e-office drops about half the connections from Cloudflare (HTTP 522)
// and from GitHub's machines, while it answers home connections. To see whether that follows the
// address Cloudflare connects from, each scheduled job that reaches the e-office records how its
// requests went, with the egress address and data centre of the job's Worker (Cloudflare's trace
// page, /cdn-cgi/trace). KV "sedeSalida": the last ENTRIES jobs, newest last.
//
// The trace is taken once per job, after it: a job's requests may not all leave from that same
// address, so a single entry proves little, but many of them show a pattern if there is one.
//
// Home relay (tools/relay/relay.mjs, reached through a Cloudflare Tunnel at SEDE_RELAY_URL with
// the secret SEDE_RELAY_TOKEN): a GET to the e-office that fails here (52x, 502-504 — since 16
// December it also answers Cloudflare with 503 — or no connection) is
// made again through it, and for the next RELAY_STICKY_MS every GET goes through it first, so a
// run does not wait out a 20-second timeout per request. Without the relay configured, or with
// the relay failing too, the direct answer stands, as before.

import { AsyncLocalStorage } from "node:async_hooks";

export type SalidaSede = { at: string; cron: string; tarea: string; ok: number; fallos: number; codigos: Record<string, number>; relay?: number; relayFallos?: number; ip: string | null; colo: string | null; ms: number };

const KEY = "sedeSalida";
const ENTRIES = 600; // months of the daily jobs that reach the e-office (two weeks when they were hourly)
const HOST = /(^|\.)sedelectronica\.es$/i;

type Probe = { ok: number; fallos: number; codigos: Record<string, number>; relay: number; relayFallos: number };
const probes = new AsyncLocalStorage<Probe>();
let original: typeof fetch | null = null;
let relay: { url: string; token: string } | null = null;
let directDownUntil = 0;
const RELAY_STICKY_MS = 15 * 60000;

// Called by each invocation (fetch and scheduled) with the Worker's settings.
export function configureSedeRelay(env: { SEDE_RELAY_URL?: string; SEDE_RELAY_TOKEN?: string }) {
  relay = env.SEDE_RELAY_URL && env.SEDE_RELAY_TOKEN ? { url: env.SEDE_RELAY_URL, token: env.SEDE_RELAY_TOKEN } : null;
  install();
}

// The same request, made by the relay; the answer looks as if it came from the e-office.
async function viaRelay(base: typeof fetch, request: Request, probe: Probe | undefined): Promise<Response | null> {
  if (!relay) return null;
  try {
    const headers = new Headers(request.headers);
    headers.set("x-relay-token", relay.token);
    headers.set("x-relay-target", request.url);
    headers.set("x-relay-redirect", request.redirect === "manual" ? "manual" : "follow");
    const r = await base(relay.url, { method: request.method, headers, redirect: "manual", signal: AbortSignal.timeout(100000) });
    // The relay's own refusals (bad token, its upstream failing): not an answer from the e-office.
    if (!r.headers.has("x-relay-url")) throw new Error(`relay HTTP ${r.status}`);
    const out = new Response(r.body, r);
    Object.defineProperty(out, "url", { value: r.headers.get("x-relay-url") || request.url });
    if (probe) probe.relay += 1;
    return out;
  } catch (error) {
    if (probe) probe.relayFallos += 1;
    console.error("sede relay", error instanceof Error ? error.message : String(error));
    return null;
  }
}

const urlOf = (input: RequestInfo | URL) => (typeof input === "string" ? input : input instanceof URL ? input.href : input.url);

// Counts the e-office requests of the job running now (nothing else changes).
function install() {
  if (original) return;
  original = globalThis.fetch.bind(globalThis);
  const base = original;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const probe = probes.getStore();
    let host = "";
    try {
      host = new URL(urlOf(input)).hostname;
    } catch {
      // a relative or odd URL: not ours to count
    }
    if (!HOST.test(host)) return base(input, init);
    const request = new Request(input, init);
    const relayable = relay !== null && (request.method === "GET" || request.method === "HEAD");
    if (relayable && Date.now() < directDownUntil) {
      const relayed = await viaRelay(base, request, probe);
      if (relayed) return relayed;
    }
    const failed = async (code: string, direct: Response | null, error?: unknown) => {
      if (probe) {
        probe.fallos += 1;
        probe.codigos[code] = (probe.codigos[code] ?? 0) + 1;
      }
      if (relayable) {
        directDownUntil = Date.now() + RELAY_STICKY_MS;
        const relayed = await viaRelay(base, request, probe);
        if (relayed) return relayed;
      }
      if (direct) return direct;
      throw error;
    };
    let response: Response;
    try {
      response = await base(request);
    } catch (error) {
      return failed("error", null, error);
    }
    if ((response.status >= 520 && response.status <= 527) || (response.status >= 502 && response.status <= 504)) return failed(String(response.status), response);
    if (probe) probe.ok += 1;
    return response;
  }) as typeof fetch;
}

export function parseTrace(text: string): { ip: string | null; colo: string | null } {
  const field = (k: string) => text.match(new RegExp(`^${k}=(.+)$`, "m"))?.[1].trim() ?? null;
  return { ip: field("ip"), colo: field("colo") };
}

export async function withSedeProbe<T>(kv: KVNamespace, cron: string, tarea: string, job: () => Promise<T>): Promise<T> {
  install();
  const probe: Probe = { ok: 0, fallos: 0, codigos: {}, relay: 0, relayFallos: 0 };
  const started = Date.now();
  try {
    return await probes.run(probe, job);
  } finally {
    if (probe.ok + probe.fallos + probe.relay) {
      try {
        let trace = { ip: null as string | null, colo: null as string | null };
        try {
          const r = await original!("https://cloudflare.com/cdn-cgi/trace", { signal: AbortSignal.timeout(5000) });
          if (r.ok) trace = parseTrace(await r.text());
        } catch {
          // no trace: the counts are still worth keeping
        }
        const entry: SalidaSede = { at: new Date(started).toISOString(), cron, tarea, ok: probe.ok, fallos: probe.fallos, codigos: probe.codigos, ...(probe.relay || probe.relayFallos ? { relay: probe.relay, relayFallos: probe.relayFallos } : {}), ...trace, ms: Date.now() - started };
        const list = (JSON.parse((await kv.get(KEY)) ?? "[]") as SalidaSede[]).slice(-(ENTRIES - 1));
        list.push(entry);
        await kv.put(KEY, JSON.stringify(list));
      } catch (error) {
        console.error("sedeSalida", error);
      }
    }
  }
}
