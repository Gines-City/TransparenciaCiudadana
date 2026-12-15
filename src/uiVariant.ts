// The site's two designs. v1 is the one everybody sees; v2 (src/layoutV2.ts, public/v2.css) is
// a preview: a reader opts in with ?ui=v2 (a cookie remembers it) and goes back with ?ui=v1.
// The request's design is kept in AsyncLocalStorage (compatibility flag nodejs_als), so layout()
// can ask for it without passing it through every page renderer.

import { AsyncLocalStorage } from "node:async_hooks";

export type UiVariant = "v1" | "v2";

const store = new AsyncLocalStorage<UiVariant>();
const COOKIE = "ui";

export const isV2 = (): boolean => store.getStore() === "v2";

export function withUi<T>(variant: UiVariant, run: () => T): T {
  return store.run(variant, run);
}

export function requestedUi(request: Request): UiVariant {
  const cookie = request.headers.get("cookie") ?? "";
  return /(?:^|;\s*)ui=v2(?:;|$)/.test(cookie) ? "v2" : "v1";
}

// "?ui=v2" or "?ui=v1": remember the choice and go back to the same address without it.
export function uiSwitch(request: Request): Response | null {
  if (request.method !== "GET") return null;
  const url = new URL(request.url);
  const wanted = url.searchParams.get(COOKIE);
  if (wanted !== "v1" && wanted !== "v2") return null;
  url.searchParams.delete(COOKIE);
  const cookie = wanted === "v2"
    ? `${COOKIE}=v2; Path=/; Max-Age=31536000; Secure; HttpOnly; SameSite=Lax`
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
