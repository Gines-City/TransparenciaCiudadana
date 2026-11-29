// Festive events, recognised from minor-contract titles (used by src/fiestas.ts).

// Event rules, checked in order against the contract title. The first match wins.
// Words that are also place or school names (Rocío, Belén, Reyes) need their festive context.
// JavaScript's \b doesn't treat accented letters as word characters, hence the lookarounds.
const END = "(?![\\wáéíóúñ])";
export const EVENTS: { name: string; pattern: RegExp }[] = [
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
];
