import type { Instancia } from "../../src/instance";

// Test instance for Valencina de la Concepción (Sevilla, Aljarafe), 8,080 residents, next to
// Gines. Its e-office has minor contracts (7. CONTRATACIÓN → 6.3. → 6.3.1., 262 notices),
// but they are free-text decrees the parser does not read yet, so they are off for now.
const instancia: Instancia = {
  slug: "valencina",
  municipio: "Valencina de la Concepción",
  ayuntamiento: "Ayuntamiento de Valencina de la Concepción",
  provincia: "Sevilla",
  sitio: "https://transparencia-valencina.flama.workers.dev",
  sede: "https://valencinadelaconcepcion.sedelectronica.es",
  boletin: {
    lector: "sevilla",
    nombre: "BOP de Sevilla",
    nombreLargo: "Boletín Oficial de la Provincia de Sevilla",
    url: "https://bopsevilla.dipusevilla.es",
    municipio: "valencina de la concepcion", // as the bulletin lists it, without the accent
    desde: "2026-01-01"
  },
  contratosMenores: null,
  direccion: /^(?:pza\.?|plaza)\s+nuestra\s+se[ñn]ora\s+de\s+la\s+estrella|\b41907\s*\(sevilla\)/i,
  ruidoContratos: /(Ayuntamiento de Valencina de la Concepci[oó]n|Pza Nuestra Señora de la Estrella.*|Cód\. Validación.*|Verificación:.*|Documento firmado.*|Página \d+ de \d+)/gi,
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
    "Los contratos menores de la sede electrónica (262 anuncios) son resoluciones en texto libre que este sitio todavía no sabe leer, así que no se muestran.",
    "El sitio empezó a guardar los anuncios del tablón en noviembre de 2026: no hay copias de los anteriores."
  ],
  espejo: null,
  indexable: false,
  aviso: "Sitio de prueba para Valencina de la Concepción. Es una iniciativa ciudadana independiente, no una web oficial del Ayuntamiento."
};

export default instancia;
