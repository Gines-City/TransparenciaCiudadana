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
  ordenesJunta: ["1. INSTITUCIONAL", "1.5.", "1.5.2.", "1.5.2.1."],
  telegram: "TransparenciaGines",
  whatsapp: "https://whatsapp.com/channel/0029Vb9H62G6hENmQF8zfM1j",
  analitica: "ec5cc0203d634b0fa201d4d1397f4061",
  responsable: "Pedro Laguna",
  normativa: [
    { nombre: "Ordenanzas y reglamentos", ruta: ["2. NORMATIVA", "2.2."] },
    { nombre: "Proyectos en tramitación", ruta: ["2. NORMATIVA", "2.1."], estado: "En tramitación" },
    { nombre: "Otras disposiciones", ruta: ["2. NORMATIVA", "2.3."] },
    { nombre: "Normativa urbanística", ruta: ["7. URBANISMO", "7.3."] }
  ],
  bdns: { organo: 6310, nif: "P4104700B" },
  prensa: {
    listado: "https://ayuntamientodegines.es/publicaciones/",
    tipos: [
      { nombre: "El Periódico de Gines", patron: /peri[oó]dico/i },
      { nombre: "Revista de Feria", patron: /feria|fiestas/i }
    ],
    // From 2016 the newspaper is no longer linked from the list, but its issues are still
    // uploaded (2023, 2025, 2026) under one of these two names.
    sondeos: [
      {
        tipo: "El Periódico de Gines",
        desde: "2014-01",
        plantillas: ["https://ayuntamientodegines.es/images/pdf/periodicodegines-{mes}{aaaa}.pdf", "https://ayuntamientodegines.es/images/pdf/periodico-gines-{mes}-{aa}.pdf"]
      }
    ]
  },
  direccion: /^calle conde de ofalia/i,
  // "Ayuntamiento de Gines" is noise only as a line of its own (the footer, above the address):
  // inside the text it is part of the contract's object ("organizada por la Delegación de
  // Cultura del Ayuntamiento de Gines, con motivo…") and must stay.
  ruidoContratos: /(Excmo\.?\s*Ayto\.?.*|www\.gines\.es|^[ \t]*AYUNTAMIENTO DE GINES[ \t.]*$|Cód\. Validación.*|Verificación:.*|Documento firmado.*|Página \d+ de \d+|Calle Conde de Ofalia.*)/gim,
  // Words that are also place or school names (Rocío, Belén, Reyes) need their festive context.
  eventos: [
    { name: "Carnaval", pattern: /carnaval|chirigota|comparsa|murga|\bcoac?\b|agrupaci[oó]n carnavalesca/i },
    // Una Pará en Gines, the agricultural and livestock fair of early October. Its "noche rociera"
    // stays here: this rule goes before El Rocío's.
    { name: "La Pará", pattern: new RegExp(`\\bpar[áÁ]${END}|una para en gines`, "i") },
    // The pilgrimage to El Rocío (May or June, by Pentecost): the town sees its brotherhood off
    // and back. Rocío alone is also a street, a shop, a monument and a given name: not enough.
    {
      name: "El Rocío",
      pattern: /romer[ií]a|\bromeros\b|(?:camino|hermandad|peregrinaci[oó]n) del roc[ií]o|\brocier[oa]s?\b/i
    },
    { name: "Feria", pattern: /\bferia de gines|\bferia \d{4}|\bla feria\b|caseta municipal|recinto ferial/i },
    // Second weekend of December. Many of its contracts never name it (BUFON ROJO, MALATICH,
    // cetrería…): those are recognised by their date and the kind of service. The same days hold
    // other things (Día de la Constitución, the Trineo de la alegría, youth trips), left out.
    {
      name: "Mercado Medieval y Navideño",
      pattern: /^(?!.*excursi[oó]n)(?:.*mercad(?:o|illo)s? (?:medi?e?val|navide|de navidad)|.*medi?e?val)/i, // not a trip to other towns' markets
      fechas: {
        desde: "12-08",
        hasta: "12-16",
        pattern:
          /servicios? art[ií]stic|espect[aá]cul|animaci[oó]n|malabar|acrobac|teatr|buf[oó]n|zancos|cetrer|aves rapaces|m[uú]sic|concierto|pasacalle|batucada|marioneta|cirquense|gaitas|danza|exposici[oó]n de animales|talleres demostrativos|taller(?:es)? de (?:canter|herrer)|controladores de acceso|seguridad privada|ambulancia|mobiliario|sillas/i,
        salvo: /constituci[oó]n|trineo|soldaditos|concilia|j[oó]venes|navidades/i
      }
    },
    {
      name: "Navidad y Reyes",
      pattern: /navidad|navide|reyes magos|cabalgata|bel[eé]n viviente|concurso de belenes|nochevieja|campanadas|zambomba|pap[aá] noel/i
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
  // Decrees of the 2023–2027 term: Resolución 2023-1159 (BOP-SE-2023-146014), changed by
  // 2025-0270 (BOP-SE-2025-027011: more duties for Bienestar Social, no change of person),
  // 2026-0044 (BOP-SE-2026-012011) and 2026-1017 (BOP-SE-2026-065007). The 2023 and 2025
  // notices are scans; the January 2026 one has no readable text layer: read from the images.
  // politicas: the budget policies whose name matches the area (92 Servicios generales and 93
  // Administración financiera for Economía…Régimen Interno; 16 Bienestar comunitario, which holds
  // street cleaning, for Limpieza Viaria). Policies with no delegation stay with the mayor.
  delegaciones: (() => {
    const d2023 = { desde: "2023-06-21", decreto: "Resolución de Alcaldía 2023-1159, de 21 de junio de 2023", bop: "BOP-SE-2023-146014" };
    const r2026a = { decreto: "Resolución de Alcaldía 2026-0044, de 9 de enero de 2026", bop: "BOP-SE-2026-012011" };
    const r2026b = { decreto: "Resolución de Alcaldía 2026-1017, firmada el 1 de abril de 2026", bop: "BOP-SE-2026-065007" };
    return [
      { ...d2023, tipo: "genérica" as const, nombre: "Economía, Hacienda Pública, Personal y Régimen Interno", concejal: "María Mercedes Camino Villadiego", politicas: ["92", "93"] },
      { ...d2023, tipo: "genérica" as const, nombre: "Sostenibilidad, Urbanismo y Vivienda", concejal: "Ramón Carlos Peralías García", politicas: ["15", "17"] },
      { ...d2023, tipo: "genérica" as const, nombre: "Presidencia, Educación, Integración y Transparencia", concejal: "David Ostos Ruiz", politicas: ["32"] },
      { ...d2023, tipo: "genérica" as const, nombre: "Seguridad Ciudadana, Policía, Tráfico y Movilidad", concejal: "Miguel Ángel Antúnez Moreno", politicas: ["13"], hasta: "2026-01-09", fin: r2026a },
      { ...d2023, tipo: "genérica" as const, nombre: "Impulso al Empleo, Formación, Emprendimiento y Desarrollo Local", concejal: "María Dolores de Dios Beltrán", politicas: ["24"] },
      { ...d2023, tipo: "específica" as const, nombre: "Bienestar Social, Políticas de Igualdad y Salud", concejal: "María Jesús de los Santos Alonso", politicas: ["23", "31"] },
      { ...d2023, tipo: "específica" as const, nombre: "Deportes, Cooperación Internacional y Jóvenes Plus", concejal: "Manuel Camino Garrido", politicas: ["34"] },
      { ...d2023, tipo: "específica" as const, nombre: "Atención a la Ciudadana, Cultura, Bienestar Animal, Agenda Municipal y Mediación Vecinal", concejal: "Virginia Montiel Martín", politicas: ["33"] },
      { ...d2023, tipo: "específica" as const, nombre: "Políticas del Mayor, Participación Ciudadana y Comercio Local", concejal: "Fátima Martín Vega", politicas: ["43"], hasta: "2026-01-09", fin: r2026a },
      { ...r2026a, desde: "2026-01-09", tipo: "específica" as const, nombre: "Políticas del Mayor, Participación Ciudadana y Servicio de Cementerio", concejal: "Fátima Martín Vega" },
      { ...d2023, tipo: "específica" as const, nombre: "Juventud, Voluntariado y Protección Civil", concejal: "Antonio Lara Falcón", hasta: "2026-04-01", fin: r2026b },
      { ...r2026b, desde: "2026-04-01", tipo: "específica" as const, nombre: "Policía, Movilidad, Protección Civil, Juventud y Voluntariado", concejal: "Antonio Lara Falcón", politicas: ["13"] },
      { ...d2023, tipo: "específica" as const, nombre: "Grandes Proyectos, Contratación, Licencias de Actividad y Orden de Ejecución", concejal: "Almudena Melo Sánchez" },
      { ...d2023, tipo: "específica" as const, nombre: "Limpieza Viaria y de Edificios e Instalaciones Municipales, Tradiciones Populares y Promoción Turística", concejal: "Manuel González Ayala", politicas: ["16"] }
    ];
  })(),
  limites: [
    "Hasta noviembre de 2026 el sitio solo conservaba las 200 publicaciones más recientes del tablón; las anteriores no tienen copia.",
    "Los anuncios de contratos menores de 2024 a 2026 no publican el importe, y en la sede apenas hay anuncios de 2021 a 2023."
  ],
  espejo: "datos",
  indexable: true,
  vecinos: true
};

export default instancia;
