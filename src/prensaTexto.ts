// The text of the council's newspaper and Feria magazines (src/prensa.ts), page by page, for one
// use: finding who a street is named after (callejero.gines.city's review queue). It is read in
// GitHub Actions (tools/ocr/prensa.py: the PDF's own text, Tesseract where a page is a picture)
// and kept in KV ("prensa-texto/<id>"), never published here: the magazines name hundreds of private
// people (children, prize winners, people in memoriam) and, as for the PDFs in src/search.ts, the
// site should not become a way to look people up. Only an authorised caller can search it
// (/admin/prensa/buscar), and what Callejero publishes is the passage its owner approves, cited and
// linked to this site's copy of the issue (/archivo/prensa/<id>.pdf) at that page.

import type { Publicacion, PrensaState } from "./prensa";

export const PRENSA_TEXTO_VERSION = 1;
const CLAVE = "prensa-texto/";

export type PrensaTexto = { id: string; version: number; paginas: string[]; ocr: number; leidoEn: string };

export type HitPrensa = {
  id: string; titulo: string; tipo: string; año: number | null; mes: number | null;
  pagina: number; // 1-based, as in the PDF
  frase: string; // which of the phrases asked for was found
  extracto: string; // the passage around it, as printed
  copia: string; // this site's copy of the issue (/archivo/prensa/<id>.pdf), opened at that page: what to link
  origen: string; // the original on the council's website, opened at that page
};

export async function leidas(kv: KVNamespace): Promise<Set<string>> {
  const ids = new Set<string>();
  let cursor: string | undefined;
  do {
    const r = await kv.list({ prefix: CLAVE, cursor });
    for (const k of r.keys) ids.add(k.name.slice(CLAVE.length));
    cursor = r.list_complete ? undefined : r.cursor;
  } while (cursor);
  return ids;
}

/** Issues with a copy and no text yet: what the OCR workflow reads next. */
export async function sinTexto(kv: KVNamespace, state: PrensaState): Promise<Publicacion[]> {
  const ya = await leidas(kv);
  return state.publicaciones.filter((p) => p.copia && !ya.has(p.id));
}

export async function guardarTexto(kv: KVNamespace, id: string, paginas: string[], ocr: number): Promise<PrensaTexto> {
  const t: PrensaTexto = { id, version: PRENSA_TEXTO_VERSION, paginas: paginas.map((p) => p.slice(0, 60_000)), ocr, leidoEn: new Date().toISOString() };
  await kv.put(CLAVE + id, JSON.stringify(t));
  memo = null;
  return t;
}

let memo: { at: number; textos: { pub: Publicacion; paginas: { plano: string; texto: string }[] }[] } | null = null;

/** Lines joined, words split at a line end ("Cama-\nrero") put back together, spaces collapsed. */
export function limpiar(s: string): string {
  return s.replace(/(\p{L})-\s*\n\s*(\p{Ll})/gu, "$1$2").replace(/[\u{10000}-\u{10FFFF}]/gu, " ").replace(/\s+/g, " ").trim();
}

/** Lower case, no accents, and every other character a space, keeping positions one to one with
 *  the cleaned text so a match maps back to the passage as printed. */
export function plano(s: string): string {
  let out = "";
  for (const c of s) {
    const n = c.charCodeAt(0);
    if (c.length > 1) out += " ".repeat(c.length); // outside the BMP: two code units, two spaces
    else if ((n >= 97 && n <= 122) || (n >= 48 && n <= 57)) out += c;
    else if (n >= 65 && n <= 90) out += String.fromCharCode(n + 32);
    else if (n < 128) out += " ";
    else if (c === "ñ" || c === "Ñ") out += "ñ";
    else {
      const f = c.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
      out += f.length === 1 && /[a-z0-9]/.test(f) ? f : " ";
    }
  }
  return out;
}

export function preparar(pub: Publicacion, paginas: string[]) {
  return { pub, paginas: paginas.map((p) => { const texto = limpiar(p); return { texto, plano: plano(texto) }; }) };
}

async function cargar(kv: KVNamespace, state: PrensaState) {
  if (memo && Date.now() - memo.at < 600_000) return memo.textos;
  const leidos = await Promise.all(state.publicaciones.map(async (pub) => ({ pub, t: await kv.get<PrensaTexto>(CLAVE + pub.id, "json") })));
  const textos = leidos.filter((x) => x.t).map((x) => preparar(x.pub, x.t!.paginas));
  memo = { at: Date.now(), textos };
  return textos;
}

/** Every page where one of `frases` appears as whole words (accents and case ignored), newest
 *  issues first, at most `limite` hits. */
export async function buscarPrensa(kv: KVNamespace, state: PrensaState, sitio: string, frases: string[], limite = 60): Promise<HitPrensa[]> {
  return buscarEn(await cargar(kv, state), sitio, frases, limite);
}

/** Several searches at once (Callejero asks for every street in one request): key → hits. */
export async function buscarVarias(kv: KVNamespace, state: PrensaState, sitio: string, consultas: Record<string, string[]>, limite = 25): Promise<Record<string, HitPrensa[]>> {
  const textos = await cargar(kv, state);
  return Object.fromEntries(Object.entries(consultas).map(([k, frases]) => [k, buscarEn(textos, sitio, frases, limite)]));
}

type Textos = Awaited<ReturnType<typeof cargar>>;

export function buscarEn(todos: Textos, sitio: string, frases: string[], limite: number): HitPrensa[] {
  const buscadas = [...new Set(frases.map((f) => plano(f).replace(/\s+/g, " ").trim()).filter((f) => f.length >= 4))];
  if (!buscadas.length) return [];
  const textos = todos.slice().sort((a, b) => (b.pub.año ?? 0) - (a.pub.año ?? 0) || (b.pub.mes ?? 0) - (a.pub.mes ?? 0));
  const hits: HitPrensa[] = [];
  for (const { pub, paginas } of textos) {
    paginas.forEach((p, i) => {
      for (const f of buscadas) {
        const at = ` ${p.plano} `.indexOf(` ${f} `);
        if (at < 0) continue;
        const desde = Math.max(0, at - 280), hasta = Math.min(p.texto.length, at + f.length + 420);
        hits.push({
          id: pub.id, titulo: pub.titulo, tipo: pub.tipo, año: pub.año, mes: pub.mes, pagina: i + 1, frase: f,
          extracto: (desde ? "…" : "") + p.texto.slice(desde, hasta).trim() + (hasta < p.texto.length ? "…" : ""),
          copia: `${sitio}/archivo/prensa/${pub.id}.pdf#page=${i + 1}`,
          origen: `${pub.origen}#page=${i + 1}`,
        });
        break; // one hit per page is enough
      }
    });
    if (hits.length >= limite) break;
  }
  return hits.slice(0, limite);
}
