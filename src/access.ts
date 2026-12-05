// Cloudflare Access in front of /admin: the same login as callejero.gines.city/admin (one Access
// application with both paths). The Worker checks Access's signed token itself too, so /admin stays
// closed if Access is ever misconfigured or missing. The machine paths (OCR posts, callejero's
// press search) are bypassed in Access and keep their bearer tokens.

export type EnvAccess = {
  /** The Zero Trust team domain, e.g. "ginescity.cloudflareaccess.com". */
  ACCESS_TEAM_DOMAIN?: string;
  /** The Application Audience (AUD) tag of the Access application for /admin. */
  ACCESS_AUD?: string;
};

function b64url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

/** The email of the person Access logged in, from its signed token, or null. */
export async function accessEmail(request: Request, env: EnvAccess): Promise<string | null> {
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return null;
  const jwt = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!jwt) return null;
  const [h, p, s] = jwt.split(".");
  if (!h || !p || !s) return null;
  try {
    const head = JSON.parse(new TextDecoder().decode(b64url(h))) as { kid: string; alg: string };
    const body = JSON.parse(new TextDecoder().decode(b64url(p))) as { aud: string | string[]; exp: number; iss: string; email?: string };
    const auds = Array.isArray(body.aud) ? body.aud : [body.aud];
    if (head.alg !== "RS256" || !auds.includes(env.ACCESS_AUD) || body.exp * 1000 < Date.now()
      || body.iss !== `https://${env.ACCESS_TEAM_DOMAIN}`) return null;
    const certs = await fetch(`https://${env.ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`, { cf: { cacheTtl: 3600 } });
    const { keys } = (await certs.json()) as { keys: (JsonWebKey & { kid: string })[] };
    const jwk = keys.find((k) => k.kid === head.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64url(s), new TextEncoder().encode(`${h}.${p}`));
    return ok ? (body.email ?? "access") : null;
  } catch {
    return null;
  }
}
