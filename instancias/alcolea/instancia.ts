import type { Instancia } from "../../src/instance";

// Test instance for Alcolea del Río (Sevilla), 3,279 residents. Its e-office transparency
// section had no documents when this instance was created (November 2026), so there are
// no minor contracts to read.
const instancia: Instancia = {
  slug: "alcolea",
  municipio: "Alcolea del Río",
  ayuntamiento: "Ayuntamiento de Alcolea del Río",
  provincia: "Sevilla",
  sitio: "https://transparencia-alcolea.flama.workers.dev",
  sede: "https://alcoleadelrio.sedelectronica.es",
  boletin: {
    lector: "sevilla",
    nombre: "BOP de Sevilla",
    nombreLargo: "Boletín Oficial de la Provincia de Sevilla",
    url: "https://bopsevilla.dipusevilla.es",
    municipio: "alcolea del rio", // as the bulletin lists it, without the accent
    desde: "2026-01-01"
  },
  contratosMenores: null,
  // Footer lines carry the postal code; refine once text PDFs show the full address.
  direccion: /\b41449\b/,
  ruidoContratos: /(Ayuntamiento de Alcolea del R[ií]o|Cód\. Validación.*|Verificación:.*|Documento firmado.*|Página \d+ de \d+)/gi,
  eventos: [
    { name: "Carnaval", pattern: /carnaval|chirigota|comparsa|murga/i },
    { name: "Feria", pattern: /\bferia\b|caseta municipal|recinto ferial/i },
    { name: "Navidad y Reyes", pattern: /navidad|navide|reyes magos|cabalgata|nochevieja|campanadas|zambomba/i },
    { name: "Semana Santa", pattern: /semana santa|cofrade|saeta/i },
    { name: "Festivales y verano", pattern: /festival|cine de verano|noches? de verano|velada/i },
    {
      name: "Otros espectáculos y celebraciones",
      pattern: /fiesta|festej|verbena|orquesta|charanga|fuegos artificiales|pirotecn|actuaci[oó]n (?:art[ií]stica|musical)|concierto|espect[aá]culo|romer[ií]a/i
    }
  ],
  limites: [
    "El portal de transparencia de la sede electrónica no tenía ningún documento publicado cuando se creó este sitio (noviembre de 2026).",
    "El tablón de anuncios muestra pocos anuncios a la vez y el sitio empezó a guardarlos en noviembre de 2026: no hay copias de los anteriores."
  ],
  espejo: null,
  indexable: false,
  aviso: "Sitio de prueba para Alcolea del Río. Es una iniciativa ciudadana independiente, no una web oficial del Ayuntamiento."
};

export default instancia;
