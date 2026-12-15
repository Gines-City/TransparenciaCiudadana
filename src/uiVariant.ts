// The site's two designs. v2 (src/layoutV2.ts, public/v2.css) is the one everybody sees since
// 2026-12-15; the earlier one (v1) is kept for whoever asks for it with ?ui=v1 (a cookie remembers
// it) and left again with ?ui=v2.
// The request's design is kept in AsyncLocalStorage (compatibility flag nodejs_als), so layout()
// can ask for it without passing it through every page renderer.

import { AsyncLocalStorage } from "node:async_hooks";

export type UiVariant = "v1" | "v2";

const store = new AsyncLocalStorage<UiVariant>();
const COOKIE = "ui";

export const isV2 = (): boolean => store.getStore() !== "v1";

export function withUi<T>(variant: UiVariant, run: () => T): T {
  return store.run(variant, run);
}

export function requestedUi(request: Request): UiVariant {
  const cookie = request.headers.get("cookie") ?? "";
  return /(?:^|;\s*)ui=v1(?:;|$)/.test(cookie) ? "v1" : "v2";
}

// "?ui=v2" or "?ui=v1": remember the choice and go back to the same address without it.
export function uiSwitch(request: Request): Response | null {
  if (request.method !== "GET") return null;
  const url = new URL(request.url);
  const wanted = url.searchParams.get(COOKIE);
  if (wanted !== "v1" && wanted !== "v2") return null;
  url.searchParams.delete(COOKIE);
  const cookie = wanted === "v1"
    ? `${COOKIE}=v1; Path=/; Max-Age=31536000; Secure; HttpOnly; SameSite=Lax`
    : `${COOKIE}=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax`;
  return new Response(null, {
    status: 302,
    headers: { location: url.pathname + url.search, "set-cookie": cookie, "cache-control": "no-store" }
  });
}

// Pages differ by design: browsers must not reuse one design's copy for the other.
export function varyByUi(response: Response): Response {
  if (!(response.headers.get("content-type") ?? "").startsWith("text/html")) return response;
  const out = new Response(response.body, response);
  out.headers.append("vary", "Cookie");
  return out;
}
