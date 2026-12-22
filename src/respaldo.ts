// Keeps the stored lists (KV) from being lost. Every reader treats a value it cannot parse as an
// empty list, and the sync that follows saves that list back: one damaged value would wipe years
// of notices. Each invocation uses the KV through guardKv, which:
//  - on reading a damaged value, sets it aside ("cuarentena:<key>", 30 days) and puts back the
//    last daily copy; without a copy it throws, so nothing is saved over it. A list that is
//    missing altogether is put back from its copy too.
//  - on writing a list, refuses one that would lose half or more of what is stored (a reader
//    broken by a change of the source, a bug): the job fails, the data stays, and health reports it.
// The copies are made by the daily run in R2 (respaldo/<key>/<date>.json, private: no address of
// the site serves them), the last KEEP days of each.

export const LISTAS = [
  "entries", "bop", "contratos", "plenos", "junta", "juntaOrdenes", "normativa", "prensa", "subvenciones",
  "plenosTemas", "afirmaciones", "afirmaciones-cruce", "afirmaciones-revision", "curiosidades-revision", "curiosidades-externas"
];
// Copied and put back like the lists, but they may shrink (a lock lifted).
const SIN_MINIMO = ["bloqueos"];
// With people's addresses or messages: deleted on request, so never copied to R2. A damaged value
// is still set aside instead of being saved over.
const PRIVADAS = ["correoSeguir", "telegramSeguir", "solicitudesRetirada", "mensajesContacto", "webhooks"];

const COPIADAS = new Set([...LISTAS, ...SIN_MINIMO]);
const CON_MINIMO = new Set(LISTAS);
const VIGILADAS = new Set([...COPIADAS, ...PRIVADAS]);

const KEEP = 14;
const MIN_ELEMENTOS = 10;
const CUARENTENA_S = 30 * 86400;
const prefijo = (key: string) => `respaldo/${key}/`;

function parse(raw: string | null): unknown {
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw) ?? undefined;
  } catch {
    return undefined;
  }
}
const sano = (raw: string | null): raw is string => {
  const value = parse(raw);
  return typeof value === "object" && value !== null;
};

// How much a stored value holds: its items, or those of the lists and tables inside it.
export function elementos(value: unknown): number {
  if (Array.isArray(value)) return value.length;
  if (!value || typeof value !== "object") return 0;
  const inner = Object.values(value).map((v) => (Array.isArray(v) ? v.length : v && typeof v === "object" ? Object.keys(v).length : 0));
  return Math.max(Object.keys(value).length, inner.reduce((n, v) => n + v, 0));
}

async function copias(bucket: R2Bucket, key: string): Promise<string[]> {
  const keys: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix: prefijo(key), cursor });
    keys.push(...page.objects.map((o) => o.key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return keys.sort();
}

async function ultimaCopia(bucket: R2Bucket | undefined, key: string): Promise<string | null> {
  if (!bucket) return null;
  for (const name of (await copias(bucket, key)).reverse()) {
    const raw = (await (await bucket.get(name))?.text()) ?? null;
    if (sano(raw)) return raw;
  }
  return null;
}

// Keys with neither a value nor a copy (a new instance): not looked up in R2 on every page.
const sinCopia = new Map<string, number>();
const SIN_COPIA_MS = 10 * 60_000;

async function recupera(kv: KVNamespace, bucket: R2Bucket | undefined, key: string, raw: string | null): Promise<string | null> {
  if (raw === null) {
    if (!COPIADAS.has(key) || Date.now() - (sinCopia.get(key) ?? 0) < SIN_COPIA_MS) return null;
  } else {
    console.error(`dato dañado en KV: ${key} (${raw.length} caracteres)`);
    await kv.put(`cuarentena:${key}`, raw, { expirationTtl: CUARENTENA_S });
  }
  const copia = COPIADAS.has(key) ? await ultimaCopia(bucket, key) : null;
  if (copia) {
    await kv.put(key, copia);
    console.error(`${key}: recuperado de la copia de seguridad`);
    return copia;
  }
  if (raw === null) {
    sinCopia.set(key, Date.now());
    return null;
  }
  // The private ones have no copy: the damaged value is kept aside and they start again.
  if (!COPIADAS.has(key)) return null;
  throw new Error(`«${key}» está dañado y no hay copia de seguridad: no se toca`);
}

async function comprueba(kv: KVNamespace, key: string, next: string): Promise<void> {
  if (!sano(next)) throw new Error(`«${key}»: se iba a guardar un valor no válido`);
  const stored = await kv.get(key);
  if (stored === null) return;
  if (!sano(stored)) throw new Error(`«${key}» está dañado: no se guarda encima`);
  const [antes, ahora] = [elementos(parse(stored)), elementos(parse(next))];
  if (antes >= MIN_ELEMENTOS && ahora <= antes / 2) throw new Error(`«${key}» pasaría de ${antes} a ${ahora} elementos: no se guarda`);
}

export function guardKv(kv: KVNamespace, bucket?: R2Bucket): KVNamespace {
  const get = async (key: string, ...rest: unknown[]) => {
    const raw = await (kv.get as (...a: unknown[]) => Promise<unknown>).call(kv, key, ...rest);
    if (typeof key !== "string" || rest.length || !VIGILADAS.has(key) || sano(raw as string | null)) return raw;
    return recupera(kv, bucket, key, raw as string | null);
  };
  const put = async (key: string, value: unknown, ...rest: unknown[]) => {
    if (CON_MINIMO.has(key) && typeof value === "string") await comprueba(kv, key, value);
    await (kv.put as (...a: unknown[]) => Promise<void>).call(kv, key, value, ...rest);
    // A lock keeps a copy with personal data from being served: yesterday's list is not enough.
    if (key === "bloqueos" && bucket && typeof value === "string") await copia(bucket, key, value).catch((error) => console.error("bloqueos sin copia", error));
  };
  return new Proxy(kv, {
    get(target, property) {
      if (property === "get") return get;
      if (property === "put") return put;
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    }
  });
}

const copia = (bucket: R2Bucket, key: string, raw: string, day = new Date().toISOString().slice(0, 10)) =>
  bucket.put(`${prefijo(key)}${day}.json`, raw, { httpMetadata: { contentType: "application/json; charset=utf-8" } });

// The daily copies, and the old ones removed. One list that fails does not stop the others.
export async function hacerCopias(kv: KVNamespace, bucket: R2Bucket): Promise<{ copiadas: number; borradas: number; lastError: string | null }> {
  const result = { copiadas: 0, borradas: 0, lastError: null as string | null };
  for (const key of COPIADAS) {
    try {
      const raw = await kv.get(key); // the guarded KV: a damaged value is repaired here
      if (!sano(raw)) continue;
      await copia(bucket, key, raw);
      result.copiadas += 1;
      const old = (await copias(bucket, key)).slice(0, -KEEP);
      if (old.length) await bucket.delete(old);
      result.borradas += old.length;
    } catch (error) {
      result.lastError = `${key}: ${error instanceof Error ? error.message : String(error)}`;
      console.error("copia de seguridad", result.lastError);
    }
  }
  return result;
}

// Values set aside in the last 30 days, for the health check.
export async function enCuarentena(kv: KVNamespace): Promise<string[]> {
  return (await kv.list({ prefix: "cuarentena:" })).keys.map((k) => k.name.slice("cuarentena:".length));
}
