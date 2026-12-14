// What makes one instance different from another: the town, its e-office, its provincial
// bulletin, its local festivities. Each instance has a folder instancias/<slug>/ with an
// instancia.ts exporting an Instancia and its budget data (presupuesto.json); wrangler.toml
// points the "@instancia" alias at that folder for each environment.

export type Evento = {
  name: string;
  pattern: RegExp;
  // Also the contracts awarded between these days of any year ("MM-DD", both included) whose
  // title matches pattern and not salvo: for an event whose contracts often do not name it.
  fechas?: { desde: string; hasta: string; pattern: RegExp; salvo?: RegExp };
};

// One delegation as the decree words it. "genérica": the whole area, including its minor
// contracts; "específica": limited to studying, proposing and carrying out the service.
export type Delegacion = {
  nombre: string; // as in the decree, without "Delegación de"
  concejal: string;
  tipo: "genérica" | "específica";
  desde: string; // ISO date of the decree
  hasta?: string; // ISO date of the decree that revoked or replaced it
  decreto: string; // "Resolución de Alcaldía 2023-1159, de 21 de junio de 2023"
  bop: string; // CVE of the bulletin notice that published it
  fin?: { decreto: string; bop: string }; // the one that ended it
  // Budget policies (two-digit functional codes, Orden EHA/3565/2008) that match the area by
  // its name: an approximation, shown as such, to put the area's spending next to its contracts.
  politicas?: string[];
};

export type Instancia = {
  slug: string;
  municipio: string; // "Gines"
  ayuntamiento: string; // "Ayuntamiento de Gines"
  provincia: string; // "Sevilla"
  // Public address of the site (also the default for links built outside a request).
  sitio: string;
  // Gestiona e-office of the council, without a trailing slash.
  sede: string;
  // Provincial bulletin. Only the Sevilla reader exists so far (src/worker.ts, syncBop).
  boletin: {
    lector: "sevilla";
    nombre: string; // "BOP de Sevilla"
    nombreLargo: string; // "Boletín Oficial de la Provincia de Sevilla"
    url: string;
    municipio: string; // the town as the bulletin lists it, lowercase
    desde: string; // first day to read (ISO date)
    // Earliest day of the archive to read backwards from "desde", with the leftover requests of
    // each run (the BOP de Sevilla's current site starts on 2022-12-01).
    historico?: string;
  };
  // Path to the minor-contracts category in the e-office transparency section (labels as
  // shown, matched by prefix), or null when the council publishes none there.
  contratosMenores: string[] | null;
  // Path to the Pleno minutes (actas) category, or null. Read by src/plenoSync.ts.
  actasPleno: string[] | null;
  // E-office path to the Junta de Gobierno Local minutes (src/juntaSync.ts), or null.
  actasJunta?: string[] | null;
  // E-office path to the Junta's agendas (órdenes del día, src/juntaOrdenes.ts), or null.
  ordenesJunta?: string[] | null;
  // E-office path to the signed (major) contracts: new ones are detected and archived weekly.
  contratosMayores?: string[] | null;
  // Public Telegram channel (@handle without the @) for the daily digest (src/telegram.ts); the
  // bot token is the TELEGRAM_BOT_TOKEN secret. Omit it for no channel.
  telegram?: string;
  // Public WhatsApp group or channel (its invite link). WhatsApp has no API to post to either,
  // so the operator pastes the daily digest by hand: the Telegram run keeps it ready
  // (GET /admin/whatsapp) and sends it to the operator's linked Telegram chat. Omit for none.
  whatsapp?: string;
  // Cloudflare Web Analytics site token (public: it is in every page). No cookies, no personal data.
  analitica?: string;
  // Who runs this instance, shown on /quienes-somos.
  responsable?: string;
  // Sections of the e-office transparency portal with regulations (src/normativa.ts): name, path
  // of labels (matched by prefix) and whether they hold drafts still in progress.
  normativa?: { nombre: string; ruta: string[]; estado?: "Publicada" | "En tramitación" }[];
  // The council's own newspaper and magazines (src/prensa.ts), copied to have on record what
  // it said: the page that lists them, which publications to keep (by label or file name; the
  // rest, such as maps, are left out) and, for issues the list stopped linking, file-name
  // templates tried month by month ({mes}: "abril", {aaaa}: 2023, {aa}: 23) from a month on.
  // Its records in the national grants database (src/subvenciones.ts): its id as an awarding
  // body (from /bdnstrans/api/organos) and its tax id as a beneficiary.
  bdns?: { organo: number; nif: string };
  prensa?: {
    listado: string;
    tipos: { nombre: string; patron: RegExp }[];
    sondeos?: { tipo: string; desde: string; plantillas: string[] }[];
  };
  // The council's postal address as it appears in PDF footers, to drop footer lines.
  direccion: RegExp;
  // Other footer and letterhead lines of minor-contract notices.
  ruidoContratos: RegExp;
  // Festivities, recognised from contract titles; checked in order, the first match wins.
  eventos: Evento[];
  // Council members' delegated areas, from the mayor's decrees published in the provincial
  // bulletin: which concejal answers for a delegación that appears as "órgano de contratación"
  // in a minor contract (src/contractFacets.ts). Optional: without it, the órgano is shown alone.
  delegaciones?: Delegacion[];
  // Known gaps of this instance's data, shown on /metodo.
  limites: string[];
  // Branch of the repository that receives the weekly copy of the open data
  // (.github/workflows/datos.yml), or null if this instance is not mirrored.
  espejo: string | null;
  // false for test instances: every response says noindex, and pages show a banner.
  indexable: boolean;
  // Compares the council with the towns listed in instancias/<slug>/vecinos/municipios.json
  // (/vecinos, src/vecinos.ts): puts the page in the menu once their data is in that folder.
  vecinos?: boolean;
  aviso?: string;
};
