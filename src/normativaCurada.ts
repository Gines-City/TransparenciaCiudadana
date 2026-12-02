// What a person adds to each regulation (instancias/<slug>/normativa.json): a clear title, the
// number of the tax ordinance, what it is about in plain words, topics to find it by and, when
// the e-office or the bulletin say less than the truth, its real status and other publications.
// Copies of the same regulation listed twice are joined: the extra one disappears from the list
// and its address redirects. Applied when reading, so it never needs the documents read again.

import data from "@instancia/normativa.json";
import { loadNormativa, type Norma, type Pregunta, type Publicacion } from "./normativa";

type Curada = {
  titulo?: string;
  tipo?: Norma["tipo"];
  numero?: number;
  slug?: string;
  resumen?: string;
  temas?: string[];
  estado?: Norma["estado"];
  situacion?: string;
  publicaciones?: Publicacion[];
  unir?: string[];
  preguntas?: Pregunta[];
  claves?: string[];
};

const CURADAS: Record<string, Curada> = (data as { normas?: Record<string, Curada> }).normas ?? {};
// The topics shown first on /normativa: what people look for most.
export const DESTACADOS: string[] = (data as { destacados?: string[] }).destacados ?? [];

export function curate(normas: Norma[]): { normas: Norma[]; alias: Map<string, string> } {
  const byId = new Map(normas.map((n) => [n.id, n]));
  const joined = new Set(Object.values(CURADAS).flatMap((c) => c.unir ?? []).filter((id) => byId.has(id)));
  const alias = new Map<string, string>();
  const out: Norma[] = [];
  for (const n of normas) {
    // A copy joined to another is left out only when that other one is listed.
    if (joined.has(n.id) && Object.entries(CURADAS).some(([id, c]) => byId.has(id) && c.unir?.includes(n.id))) continue;
    const c = CURADAS[n.id];
    if (!c) {
      out.push(n);
      continue;
    }
    const others = (c.unir ?? []).map((id) => byId.get(id)).filter((x): x is Norma => Boolean(x));
    const seen = new Set<string>();
    const publicaciones = [...(n.publicaciones ?? []), ...others.flatMap((o) => o.publicaciones ?? []), ...(c.publicaciones ?? [])].filter((p) => !seen.has(p.enlace) && Boolean(seen.add(p.enlace)));
    const m: Norma = {
      ...n,
      titulo: c.titulo ?? n.titulo,
      tipo: c.tipo ?? n.tipo,
      slug: c.slug ?? n.slug,
      estado: c.estado ?? n.estado,
      publicaciones,
      ...(c.numero !== undefined ? { numero: c.numero } : {}),
      ...(c.resumen ? { resumen: c.resumen } : {}),
      ...(c.temas?.length ? { temas: c.temas } : {}),
      ...(c.situacion ? { situacion: c.situacion } : {}),
      ...(c.preguntas?.length ? { preguntas: c.preguntas } : {}),
      ...(c.claves?.length ? { claves: c.claves } : {})
    };
    if (m.slug !== n.slug) alias.set(n.slug, m.slug);
    for (const o of others) if (o.slug !== m.slug) alias.set(o.slug, m.slug);
    out.push(m);
  }
  return { normas: out, alias };
}

// The regulations as the public site shows them.
export async function loadPublicNormativa(kv: KVNamespace) {
  return curate(await loadNormativa(kv));
}
