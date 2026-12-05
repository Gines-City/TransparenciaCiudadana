// Changes to a document after it was copied: the council can replace a file at the same address
// (a corrected notice, a re-uploaded newspaper issue). Originals are checked again now and then;
// when the bytes differ, the new file is kept next to the first copy (<base>.v2.<ext>, …) and
// the change is recorded: when it was seen, both fingerprints and, when both texts can be read,
// whether the text changed and which passages. The first copy is never replaced: its address
// and fingerprint stay what they were, so links and checks made earlier still hold.

export type Cambio = {
  detectadoEn: string;
  version: number; // 2 for the first change: version 1 is the original copy
  clave: string; // R2 key of the new file
  bytes: number;
  sha256: string;
  anterior: string; // fingerprint of the version it replaced
  // igual: the file changed but not its text (re-signed, re-saved); distinto: the text changed;
  // sin comparar: one of the two has no readable text, or is too large to read here.
  texto: "igual" | "distinto" | "sin comparar";
  añadido?: string[];
  quitado?: string[];
};

export type Vigilado = { revisadoEn?: string; cambios?: Cambio[] };

/** Fingerprint of the latest version known: the first copy's unless it has changed since. */
export function ultimaHuella(original: string, item: Vigilado): string {
  return item.cambios?.at(-1)?.sha256 ?? original;
}

export function siguienteVersion(item: Vigilado): number {
  return (item.cambios?.at(-1)?.version ?? 1) + 1;
}

/** R2 key of version n: documentos/<id>.pdf → documentos/<id>.v2.pdf. */
export function claveVersion(original: string, n: number): string {
  const dot = original.lastIndexOf(".");
  return dot > original.lastIndexOf("/") ? `${original.slice(0, dot)}.v${n}${original.slice(dot)}` : `${original}.v${n}`;
}

/**
 * The next ones to check: never checked first, then the longest unchecked, skipping those checked
 * within `gapHours`.
 */
export function porRevisar<T extends Vigilado>(items: T[], limit: number, now: number, gapHours: number): T[] {
  return items
    .filter((i) => !i.revisadoEn || now - Date.parse(i.revisadoEn) >= gapHours * 3600_000)
    .sort((a, b) => (a.revisadoEn ?? "").localeCompare(b.revisadoEn ?? ""))
    .slice(0, limit);
}

const MAX_PASAJES = 8;
const MAX_PASAJE = 300;

// Passages: sentences (or lines) with spacing normalised, so a re-flowed layout is not a change.
function pasajes(text: string): string[] {
  return text
    .replace(/-\n(?=\p{Ll})/gu, "")
    .split(/(?<=[.;:!?])\s+|\n{2,}|\n(?=\s*(?:\d+[.)º]|[-•·]|[A-ZÁÉÍÓÚÑ]{2,}))/u)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter((p) => /\p{L}/u.test(p));
}

const comparable = (p: string) => p.toLowerCase();

/**
 * Whether two texts say the same, and if not, the passages only in the new one (añadido) and only
 * in the old one (quitado), in document order, at most MAX_PASAJES each.
 */
export function compararTextos(antes: string, despues: string): { igual: boolean; añadido: string[]; quitado: string[] } {
  const a = pasajes(antes);
  const b = pasajes(despues);
  const diff = (from: string[], other: string[]) => {
    const left = new Map<string, number>();
    for (const p of other) left.set(comparable(p), (left.get(comparable(p)) ?? 0) + 1);
    const out: string[] = [];
    for (const p of from) {
      const k = comparable(p);
      const n = left.get(k) ?? 0;
      if (n > 0) left.set(k, n - 1);
      else out.push(p.length > MAX_PASAJE ? `${p.slice(0, MAX_PASAJE - 1)}…` : p);
    }
    return out;
  };
  const añadido = diff(b, a);
  const quitado = diff(a, b);
  return { igual: añadido.length === 0 && quitado.length === 0, añadido: añadido.slice(0, MAX_PASAJES), quitado: quitado.slice(0, MAX_PASAJES) };
}

/** One line per change for the operator's email. */
export function lineaAviso(titulo: string, pagina: string, c: Cambio): string {
  const what = c.texto === "distinto" ? "cambió el texto" : c.texto === "igual" ? "cambió el archivo, no el texto" : "cambió el archivo (texto sin comparar)";
  return `- ${titulo}: ${what} (versión ${c.version}). ${pagina}`;
}
