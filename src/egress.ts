// Since 13 December 2026 the e-office drops about half the connections from Cloudflare (HTTP 522)
// and from GitHub's machines, while it answers home connections. To see whether that follows the
// address Cloudflare connects from, each scheduled job that reaches the e-office records how its
// requests went, with the egress address and data centre of the job's Worker (Cloudflare's trace
// page, /cdn-cgi/trace). KV "sedeSalida": the last ENTRIES jobs, newest last.
//
// The trace is taken once per job, after it: a job's requests may not all leave from that same
// address, so a single entry proves little, but many of them show a pattern if there is one.

import { AsyncLocalStorage } from "node:async_hooks";

export type SalidaSede = { at: string; cron: string; tarea: string; ok: number; fallos: number; codigos: Record<string, number>; ip: string | null; colo: string | null; ms: number };

const KEY = "sedeSalida";
const ENTRIES = 600; // about two weeks of the hourly jobs that reach the e-office
const HOST = /(^|\.)sedelectronica\.es$/i;

type Probe = { ok: number; fallos: number; codigos: Record<string, number> };
const probes = new AsyncLocalStorage<Probe>();
let original: typeof fetch | null = null;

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
    if (!probe || !HOST.test(host)) return base(input, init);
    try {
      const response = await base(input, init);
      if (response.status >= 520 && response.status <= 527) {
        probe.fallos += 1;
        probe.codigos[response.status] = (probe.codigos[response.status] ?? 0) + 1;
      } else probe.ok += 1;
      return response;
    } catch (error) {
      probe.fallos += 1;
      probe.codigos.error = (probe.codigos.error ?? 0) + 1;
      throw error;
    }
  }) as typeof fetch;
}

export function parseTrace(text: string): { ip: string | null; colo: string | null } {
  const field = (k: string) => text.match(new RegExp(`^${k}=(.+)$`, "m"))?.[1].trim() ?? null;
  return { ip: field("ip"), colo: field("colo") };
}

export async function withSedeProbe<T>(kv: KVNamespace, cron: string, tarea: string, job: () => Promise<T>): Promise<T> {
  install();
  const probe: Probe = { ok: 0, fallos: 0, codigos: {} };
  const started = Date.now();
  try {
    return await probes.run(probe, job);
  } finally {
    if (probe.ok + probe.fallos) {
      try {
        let trace = { ip: null as string | null, colo: null as string | null };
        try {
          const r = await original!("https://cloudflare.com/cdn-cgi/trace", { signal: AbortSignal.timeout(5000) });
          if (r.ok) trace = parseTrace(await r.text());
        } catch {
          // no trace: the counts are still worth keeping
        }
        const entry: SalidaSede = { at: new Date(started).toISOString(), cron, tarea, ok: probe.ok, fallos: probe.fallos, codigos: probe.codigos, ...trace, ms: Date.now() - started };
        const list = (JSON.parse((await kv.get(KEY)) ?? "[]") as SalidaSede[]).slice(-(ENTRIES - 1));
        list.push(entry);
        await kv.put(KEY, JSON.stringify(list));
      } catch (error) {
        console.error("sedeSalida", error);
      }
    }
  }
}
