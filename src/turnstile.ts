// Cloudflare Turnstile on the contact (/contacto) and removal request (/retirada) forms. Active only when both the site key
// (var TURNSTILE_SITE_KEY) and the secret (secret TURNSTILE_SECRET) are set; otherwise the form
// relies on the honeypot and the per-client daily limit alone.

import { esc } from "./pages";

export const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";

export type TurnstileEnv = { TURNSTILE_SITE_KEY?: string; TURNSTILE_SECRET?: string };

export function turnstileSiteKey(env: TurnstileEnv): string | undefined {
  return env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET ? env.TURNSTILE_SITE_KEY : undefined;
}

// True when the token is valid, or when Turnstile is not configured. Fails closed on network errors.
export async function verifyTurnstile(env: TurnstileEnv, token: string, ip: string | null): Promise<boolean> {
  if (!turnstileSiteKey(env)) return true;
  if (!token) return false;
  const body = new FormData();
  body.append("secret", env.TURNSTILE_SECRET!);
  body.append("response", token);
  if (ip) body.append("remoteip", ip);
  try {
    const res = await fetch(`${TURNSTILE_ORIGIN}/turnstile/v0/siteverify`, { method: "POST", body });
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    return false;
  }
}

// The widget and its script, placed just before a form's submit button.
export function turnstileWidget(siteKey: string | undefined): string {
  return siteKey
    ? `<div class="cf-turnstile" data-sitekey="${esc(siteKey)}" data-language="es"></div><script src="${TURNSTILE_ORIGIN}/turnstile/v0/api.js" async defer></script>`
    : "";
}
