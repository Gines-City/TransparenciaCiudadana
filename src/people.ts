// Natural persons who win minor contracts (self-employed people, under their own names). The
// site does not publish their names, but it groups their contracts under a stable code, so a
// person with many contracts is visible: "Adjudicatario 7K2QX". The code is an HMAC of the
// person's normalised name with a secret key (PSEUDONYM_KEY), so it can't be recomputed from
// the names in the council's notices; each contract still links to its official notice.
//
// Only the internal data (KV "contratos", read by the syncs) keeps the names; everything public
// (pages, /api/contratos, feeds, Telegram, search) goes through publicContracts().

import type { MinorContract } from "./fiestas";
import { companyKey } from "./companies";
import { isCompany } from "./yearPage";

export const CODE_LABEL = "Adjudicatario";
export const isCodeName = (name: string | null | undefined) => Boolean(name && new RegExp(`^${CODE_LABEL} [0-9A-Z]{5}$`).test(name));

// The same person written many ways ("Mª Ángeles Garrido Peña", "maria de los angeles garrido
// peña", "MARI ANGELES GARRIDO PEÑA") gets one key: no accents, case, punctuation, titles or
// particles, and the usual given-name abbreviations expanded.
const GIVEN: Record<string, string> = { MA: "MARIA", MARI: "MARIA", FCO: "FRANCISCO", FCA: "FRANCISCA", JOSE: "JOSE", JM: "JOSE MARIA", MJ: "MARIA JOSE" };
const PARTICLES = new Set(["DE", "DEL", "LA", "LAS", "LOS", "Y", "E", "I"]);

export function personKey(name: string): string {
  const s = name
    .replace(/\bM\s*[ªº]\.?|\bM\.\s*[ªº]/gi, " MARIA ")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/^\s*(?:D\s*[ªº]|D\.ª|DNA|DONA|DON|SRA?|DA|D)\.?\s+/, "")
    .replace(/[^A-Z\s]/g, " ");
  return s
    .split(/\s+/)
    .filter((w) => w && !PARTICLES.has(w))
    .map((w) => GIVEN[w] ?? w)
    .join(" ")
    .trim();
}

// Crockford base32 (no I, L, O, U), 5 characters: ~33 million codes.
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const codeCache = new Map<string, string>();
let cachedKey: string | null = null;

async function codeOf(secret: string, key: string): Promise<string> {
  if (cachedKey !== secret) {
    codeCache.clear();
    cachedKey = secret;
  }
  const hit = codeCache.get(key);
  if (hit) return hit;
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(key)));
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of mac) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5 && out.length < 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    if (out.length >= 5) break;
  }
  codeCache.set(key, out);
  return out;
}

// The contracts as published: natural persons' names replaced by their code (or by nothing,
// when no key is configured), marked personaFisica.
export async function publicContracts(all: MinorContract[], secret: string | undefined): Promise<MinorContract[]> {
  // A name is a company if any of its spellings is one (the same rule as /empresas).
  const companies = new Set(all.filter((c) => c.adjudicatario && isCompany(c.adjudicatario)).map((c) => companyKey(c.adjudicatario!)));
  const out: MinorContract[] = [];
  for (const c of all) {
    if (!c.adjudicatario || companies.has(companyKey(c.adjudicatario))) {
      out.push(c);
      continue;
    }
    const key = personKey(c.adjudicatario);
    const code = secret && key ? `${CODE_LABEL} ${await codeOf(secret, key)}` : null;
    out.push({ ...c, adjudicatario: code, personaFisica: true });
  }
  return out;
}
