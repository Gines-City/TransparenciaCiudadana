import type { Instancia } from "../../src/instance";

// JavaScript's \b doesn't treat accented letters as word characters, hence the lookarounds.
const END = "(?![\\wáéíóúñ])";

const instancia: Instancia = {
  slug: "gines",
  municipio: "Gines",
  ayuntamiento: "Ayuntamiento de Gines",
  provincia: "Sevilla",
  sitio: "https://transparencia.gines.city",
  sede: "https://ayuntamientodegines.sedelectronica.es",
  boletin: {
    lector: "sevilla",
    nombre: "BOP de Sevilla",
    nombreLargo: "Boletín Oficial de la Provincia de Sevilla",
    url: "https://bopsevilla.dipusevilla.es",
    municipio: "gines",
    desde: "2026-06-01",
    historico: "2022-12-01"
  },
  contratosMenores: ["6. INFORMACI", "6.3.", "6.3.1."],
  contratosMayores: ["6. INFORMACI", "6.3.", "6.3.2."],
  actasPleno: ["1. INSTITUCIONAL", "1.5.", "1.5.1.", "1.5.1.2."],
  actasJunta: ["1. INSTITUCIONAL", "1.5.", "1.5.2.", "1.5.2.2."],
  telegram: "TransparenciaGines",
  normativa: [
    { nombre: "Ordenanzas y reglamentos", ruta: ["2. NORMATIVA", "2.2."] },
    { nombre: "Proyectos en tramitación", ruta: ["2. NORMATIVA", "2.1."], estado: "En tramitación" },
    { nombre: "Otras disposiciones", ruta: ["2. NORMATIVA", "2.3."] },
    { nombre: "Normativa urbanística", ruta: ["7. URBANISMO", "7.3."] }
  ],
  direccion: /^calle conde de ofalia/i,
  ruidoContratos: /(Excmo\.?\s*Ayto\.?.*|www\.gines\.es|AYUNTAMIENTO DE GINES|Cód\. Validación.*|Verificación:.*|Documento firmado.*|Página \d+ de \d+|Calle Conde de Ofalia.*)/gi,
  // Words that are also place or school names (Rocío, Belén, Reyes) need their festive context.
  eventos: [
    { name: "Carnaval", pattern: /carnaval|chirigota|comparsa|murga|\bcoac?\b|agrupaci[oó]n carnavalesca/i },
    { name: "La Pará", pattern: new RegExp(`\\bpar[áÁ]${END}|una para en gines|romer[ií]a|hermandad del roc[ií]o`, "i") },
    { name: "Feria", pattern: /\bferia de gines|\bferia \d{4}|\bla feria\b|caseta municipal|recinto ferial/i },
    {
      name: "Navidad y Reyes",
      pattern: /navidad|navide|reyes magos|cabalgata|bel[eé]n viviente|concurso de belenes|nochevieja|campanadas|mercado medieval|zambomba|pap[aá] noel/i
    },
    { name: "Semana Santa", pattern: /semana santa|cofrade|saeta/i },
    { name: "Cruces de Mayo", pattern: /cruz(?:es)? de mayo/i },
    { name: "Santa Rosalía", pattern: /fiestas? (?:de |en honor a )?santa rosal[ií]a|patronal/i },
    { name: "Festivales y verano", pattern: /festival|cine de verano|noches? de (?:flamenco|verano|jazz)|velada/i },
    { name: "Halloween", pattern: /halloween|t[uú]nel del terror/i },
    {
      name: "Otros espectáculos y celebraciones",
      pattern: /fiesta|festej|verbena|orquesta|charanga|fuegos artificiales|pirotecn|actuaci[oó]n (?:art[ií]stica|musical)|concierto|espect[aá]culo/i
    }
  ],
  limites: [
    "Hasta noviembre de 2026 el sitio solo conservaba las 200 publicaciones más recientes del tablón; las anteriores no tienen copia.",
    "Los anuncios de contratos menores de 2024 a 2026 no publican el importe, y en la sede apenas hay anuncios de 2021 a 2023."
  ],
  espejo: "datos",
  indexable: true
};

export default instancia;
