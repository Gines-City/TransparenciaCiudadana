// Home relay for the e-office. Since 13 December 2026 the e-office drops about half the
// connections from Cloudflare's machines (HTTP 522) and answers home connections. The Worker
// (src/egress.ts) goes through this relay when a direct request fails: it reaches it through a
// Cloudflare Tunnel (cloudflared, run next to it) and the relay makes the request from here.
//
//   RELAY_TOKEN=… node tools/relay/relay.mjs            listens on 127.0.0.1:8790 (RELAY_PORT)
//
// A request: GET or HEAD (all the Worker sends through it), any path, with the headers
//   x-relay-token: the shared secret (the Worker's SEDE_RELAY_TOKEN)
//   x-relay-target: the full e-office URL (https://<anything>.sedelectronica.es/…, nothing else)
//   x-relay-redirect: "manual" to get redirects back as they are; otherwise they are followed,
//   but only to the e-office too (an open redirect there must not reach the home network)
// Every other header is passed on (cookies, user agent, Wicket's), and the answer comes back as
// the e-office gave it: status, cookies, Location, type and body. No dependencies.

import { createServer } from "node:http";
import { timingSafeEqual, createHash } from "node:crypto";

const TOKEN = process.env.RELAY_TOKEN ?? "";
const PORT = Number(process.env.RELAY_PORT ?? 8790);
const TARGET = /^https:\/\/[a-z0-9-]+\.sedelectronica\.es\//i;
const MAX_REDIRECTS = 20; // as fetch itself
if (TOKEN.length < 32) {
  console.error("RELAY_TOKEN missing or shorter than 32 characters");
  process.exit(1);
}
const digest = (s) => createHash("sha256").update(s).digest();
const HOP = new Set(["host", "connection", "keep-alive", "transfer-encoding", "upgrade", "proxy-connection", "te", "trailer", "content-length", "cdn-loop", "cf-connecting-ip", "cf-ipcountry", "cf-ray", "cf-visitor", "cf-warp-tag-id", "x-forwarded-for", "x-forwarded-proto", "x-real-ip"]);

createServer(async (req, res) => {
  const started = Date.now();
  const target = String(req.headers["x-relay-target"] ?? "");
  try {
    if (!timingSafeEqual(digest(String(req.headers["x-relay-token"] ?? "")), digest(TOKEN))) {
      res.writeHead(401).end("unauthorized");
      return;
    }
    if (!TARGET.test(target)) {
      res.writeHead(400).end("target not allowed");
      return;
    }
    const method = req.method ?? "GET";
    if (method !== "GET" && method !== "HEAD") {
      res.writeHead(405).end("method not allowed");
      return;
    }
    const headers = {};
    for (const [k, v] of Object.entries(req.headers)) if (!HOP.has(k) && !k.startsWith("x-relay-") && v !== undefined) headers[k] = Array.isArray(v) ? v.join(", ") : v;
    const manual = req.headers["x-relay-redirect"] === "manual";
    const signal = AbortSignal.timeout(90000);
    let url = target;
    let upstream = await fetch(url, { method, headers, redirect: "manual", signal });
    // Redirects followed here, one by one, and only within the e-office.
    for (let hops = 0; !manual && upstream.status >= 300 && upstream.status < 400 && upstream.headers.has("location"); hops++) {
      const next = new URL(upstream.headers.get("location"), url).toString();
      if (hops >= MAX_REDIRECTS || !TARGET.test(next)) throw new Error(`redirect not allowed: ${next.slice(0, 120)}`);
      await upstream.body?.cancel();
      url = next;
      upstream = await fetch(url, { method, headers, redirect: "manual", signal });
    }
    const out = [];
    upstream.headers.forEach((v, k) => {
      // fetch has already decoded the body; set-cookie goes one by one below.
      if (!["content-encoding", "content-length", "transfer-encoding", "connection", "set-cookie"].includes(k)) out.push([k, v]);
    });
    for (const c of upstream.headers.getSetCookie()) out.push(["set-cookie", c]);
    out.push(["x-relay-url", url]);
    res.writeHead(upstream.status, out.flat());
    if (upstream.body && method !== "HEAD") for await (const chunk of upstream.body) res.write(chunk);
    res.end();
    console.log(`${new Date().toISOString()} ${method} ${upstream.status} ${Date.now() - started}ms ${target.slice(0, 120)}`);
  } catch (error) {
    console.error(`${new Date().toISOString()} ${target.slice(0, 120)} failed: ${error?.message ?? error}`);
    if (!res.headersSent) res.writeHead(502).end("relay: upstream failed");
    else res.destroy();
  }
}).listen(PORT, "127.0.0.1", () => console.log(`relay on 127.0.0.1:${PORT}`));
