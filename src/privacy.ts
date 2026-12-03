// Personal data in archived documents (see README, "Personal data").
//
// Rule: a copy that names private individuals is public only as long as the official source
// publishes it. Board notices with personal data are detected when their text is read; once
// the council withdraws the notice from its e-office, the copy stops being served after
// GRACE_DAYS. It is kept privately and its SHA-256 stays public, so it can still be checked.
// BOP notices are not locked automatically: the bulletin keeps them online permanently.
// Anyone can ask for a removal (/retirada); removals are listed publicly at /retiradas.

export const GRACE_DAYS = 30;
export const WITHDRAWAL_CHECKS_PER_RUN = 10;
// A flagged notice still on the e-office is checked again after this many days.
export const RECHECK_DAYS = 3;

export type Privacidad = {
  datosPersonales: boolean;
  motivos: string[];
  revisadoEn: string;
  // When the e-office first showed the notice as withdrawn ("deshabilitada").
  retiradoEnSede?: string;
  comprobadoEn?: string;
};

export type Bloqueo = {
  tipo: "tablon" | "bop" | "contrato";
  id: string;
  motivo: "datos personales" | "a petición";
  // "copia": only the archived file stops being served; "todo": the page, summary and data too.
  alcance: "copia" | "todo";
  fecha: string;
  titulo: string;
  nota?: string;
};

// In the document text: only identity numbers, which lists of people always carry (masked, as
// the law requires for public notices). Bases describe future lists ("lista provisional de
// admitidos") and application forms have "Nombre y apellidos / DNI" fields, without naming anyone.
const TEXT_SIGNALS: [RegExp, string][] = [
  [/(?:\*{2,3}|X{3})\s?\d{3,5}\s?(?:\*{1,3}|X{2})/i, "DNI enmascarados"],
  [/\b\d{8}\s?-?[A-HJ-NP-TV-Z]\b|\b[XYZ]-?\d{7}-?[A-Z]\b/, "DNI o NIE"],
];
// In the procedure, category or title: kinds of notice that always identify people.
const CONTEXT_SIGNALS: [RegExp, string][] = [
  [/cementerio|\belecciones\b|mesas?\s+electoral|juzgado\s+de\s+paz|nombramiento|toma\s+de\s+posesi[oó]n|notificaci[oó]n|bajas?\s+de\s+oficio/i, "tipo de anuncio con personas identificadas"]
];

export function detectPersonalData(text: string, context: string): Privacidad {
  const motivos = [
    ...TEXT_SIGNALS.filter(([pattern]) => pattern.test(text)).map(([, name]) => name),
    ...CONTEXT_SIGNALS.filter(([pattern]) => pattern.test(context)).map(([, name]) => name)
  ];
  return { datosPersonales: motivos.length > 0, motivos, revisadoEn: new Date().toISOString() };
}

export function graceOver(privacidad: Privacidad | undefined, now = Date.now()): boolean {
  if (!privacidad?.datosPersonales || !privacidad.retiradoEnSede) return false;
  return now - Date.parse(privacidad.retiradoEnSede) >= GRACE_DAYS * 86400000;
}

export function lockDate(privacidad: Privacidad): string | null {
  if (!privacidad.retiradoEnSede) return null;
  return new Date(Date.parse(privacidad.retiradoEnSede) + GRACE_DAYS * 86400000).toISOString();
}

// KV "bloqueos": every lock (automatic and on request) with a version stamp. Archive requests
// check it before the edge cache, and the version is part of every page's cache key, so a
// change applies within about a minute everywhere (KV propagation, plus the short in-memory copy).
const LOCKS_KEY = "bloqueos";
const MEMORY_MS = 20000;
type LockState = { v: string; locks: Bloqueo[] };
let cached: { at: number; state: LockState } | null = null;

export async function loadLockState(kv: KVNamespace, fresh = false): Promise<LockState> {
  if (!fresh && cached && Date.now() - cached.at < MEMORY_MS) return cached.state;
  const raw = await kv.get(LOCKS_KEY);
  let state: LockState = { v: "0", locks: [] };
  try {
    const parsed = raw ? JSON.parse(raw) : null;
    if (Array.isArray(parsed)) state = { v: "0", locks: parsed as Bloqueo[] };
    else if (parsed && Array.isArray(parsed.locks)) state = parsed as LockState;
  } catch {
    // keep the empty state
  }
  cached = { at: Date.now(), state };
  return state;
}

export async function loadLocks(kv: KVNamespace, fresh = false): Promise<Bloqueo[]> {
  return (await loadLockState(kv, fresh)).locks;
}

export async function saveLocks(kv: KVNamespace, locks: Bloqueo[]): Promise<void> {
  locks.sort((a, b) => b.fecha.localeCompare(a.fecha));
  const state: LockState = { v: Date.now().toString(36), locks };
  await kv.put(LOCKS_KEY, JSON.stringify(state));
  cached = { at: Date.now(), state };
}

export function findLock(locks: Bloqueo[], tipo: Bloqueo["tipo"], id: string): Bloqueo | undefined {
  return locks.find((l) => l.tipo === tipo && l.id.toLowerCase() === id.toLowerCase());
}

// Removal requests sent through /retirada, read by the operator at GET /admin/solicitudes.
export type Solicitud = {
  id: string;
  fecha: string;
  pagina: string;
  motivo: string;
  explicacion: string;
  contacto: string;
  estado: "pendiente" | "resuelta";
  recordado?: boolean; // a reminder email was sent
};

const REQUESTS_KEY = "solicitudesRetirada";
const MAX_REQUESTS = 500;
const REQUESTS_PER_DAY_PER_CLIENT = 5;

export async function loadRequests(kv: KVNamespace): Promise<Solicitud[]> {
  const raw = await kv.get(REQUESTS_KEY);
  try {
    return raw ? (JSON.parse(raw) as Solicitud[]) : [];
  } catch {
    return [];
  }
}

export async function saveRequests(kv: KVNamespace, list: Solicitud[]): Promise<void> {
  await kv.put(REQUESTS_KEY, JSON.stringify(list.slice(0, MAX_REQUESTS)));
}

// At most a few requests per client and day; the client is a hash of its IP, never stored as is.
// `kind` keeps separate counts per form (removal requests, contact messages).
export async function allowRequest(kv: KVNamespace, ip: string, kind = "Retirada"): Promise<boolean> {
  const day = new Date().toISOString().slice(0, 10);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${day}:${ip}`));
  const key = `rl${kind}:${day}:${[...new Uint8Array(digest)].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("")}`;
  const count = Number((await kv.get(key)) ?? 0);
  if (count >= REQUESTS_PER_DAY_PER_CLIENT) return false;
  await kv.put(key, String(count + 1), { expirationTtl: 2 * 86400 });
  return true;
}
