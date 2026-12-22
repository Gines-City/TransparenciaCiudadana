// What a failure means. A source that is out of reach (HTTP 5xx, a timeout, a dropped connection)
// says nothing about the document asked for: it is tried again on a later run, never counted
// against the document nor remembered as "not one of ours". Only an answer about the document
// itself (404, not a PDF, unreadable) counts, and after a few of those it is given up.

export const TRANSITORIO =
  /\bHTTP (?:0|408|425|429|5\d\d)\b|network connection|connection (?:lost|reset|refused|closed)|fetch failed|failed to fetch|internal error|timed? ?out|timeout|abort|socket|ECONN|got HTML instead of a file/i;

export const esTransitorio = (problem: string | null | undefined): boolean => Boolean(problem && TRANSITORIO.test(problem));

export const mensajeDe = (error: unknown): string => (error instanceof Error ? error.message : String(error));

// Transient failures in a row after which a source is taken as down for the rest of the run:
// each request to it can take 20 seconds to fail.
export const FALLOS_SEGUIDOS = 3;

export class Cortacircuitos {
  private seguidos = 0;
  constructor(private limite = FALLOS_SEGUIDOS) {}
  // Called after each request; a definitive answer (even a bad one) means the source is up.
  anota(problem: string | null | undefined): void {
    this.seguidos = esTransitorio(problem) ? this.seguidos + 1 : 0;
  }
  get abierto(): boolean {
    return this.seguidos >= this.limite;
  }
}

// Documents of a section that are not what the reader looks for (a video, a certificate), kept in
// the sync state so they are not downloaded every run. Until 2026-12-22 a failed download put
// them here too, for good: those lists are gone through once more, a few per run (porRepasar).
export type EstadoDescartados = { omitidos?: string[]; porRepasar?: string[]; fallosDoc?: Record<string, number> };
export const MAX_FALLOS_DOC = 5;
const REPASO_POR_PASADA = 10;

export class Descartados {
  private omitidos: Set<string>;
  private porRepasar: string[];
  private fallos: Record<string, number>;
  // Something was left for later: the section must be listed again even if its count is the same.
  pendientes = false;

  constructor(estado: EstadoDescartados) {
    this.omitidos = new Set(estado.omitidos ?? []);
    this.fallos = { ...(estado.fallosDoc ?? {}) };
    const cola = estado.porRepasar ?? [...this.omitidos];
    for (const id of cola.slice(0, REPASO_POR_PASADA)) this.omitidos.delete(id);
    this.porRepasar = cola.slice(REPASO_POR_PASADA);
  }

  has(id: string): boolean {
    return this.omitidos.has(id);
  }

  // The document was read and is not one of ours.
  descarta(id: string): void {
    this.omitidos.add(id);
    delete this.fallos[id];
  }

  leido(id: string): void {
    delete this.fallos[id];
  }

  // The document could not be read: again next run, unless the document itself keeps failing.
  falla(id: string, problem: string): void {
    if (!esTransitorio(problem)) {
      this.fallos[id] = (this.fallos[id] ?? 0) + 1;
      if (this.fallos[id] >= MAX_FALLOS_DOC) return this.descarta(id);
    }
    this.pendientes = true;
  }

  estado(): Required<EstadoDescartados> {
    return { omitidos: [...this.omitidos], porRepasar: this.porRepasar, fallosDoc: this.fallos };
  }
}
