// Party logos next to group names (Pleno pages, mayors). The logos are the public-domain files
// on Wikimedia Commons (trademarks of their parties, shown only to identify them), copied to
// public/partidos/ so no visitor request goes to a third party. Groups without a free logo
// (local coalitions, independents) get a neutral badge with their initials.

import { esc } from "./pages";

// Badge colours are classes in styles.css (.party-badge.p-<key>): the CSP blocks inline styles.
type Party = { logo?: string; initials: string; key: string; title: string };

const PARTIES: Record<string, Party> = {
  PSOE: { logo: "/partidos/psoe.svg", initials: "PSOE", key: "psoe", title: "Partido Socialista Obrero Español" },
  PP: { logo: "/partidos/pp.svg", initials: "PP", key: "pp", title: "Partido Popular" },
  Vox: { logo: "/partidos/vox.svg", initials: "Vox", key: "vox", title: "Vox" },
  Cs: { logo: "/partidos/cs.svg", initials: "Cs", key: "cs", title: "Ciudadanos" },
  IU: { logo: "/partidos/iu.svg", initials: "IU", key: "iu", title: "Izquierda Unida" },
  Adelante: { initials: "AG", key: "adelante", title: "Adelante Gines (Podemos e Izquierda Unida)" },
  Podemos: { initials: "P", key: "podemos", title: "Podemos" },
  Independiente: { initials: "Ind", key: "ind", title: "Independiente" }
};

// The class key of a party ("psoe", "pp"…), for colours set in styles.css; undefined if unknown.
export function partyKey(name: string | null | undefined): string | undefined {
  return name ? PARTIES[name]?.key : undefined;
}

// The mark alone (decorative: the name is always written next to it).
export function partyMark(name: string | null | undefined): string {
  const p = name ? PARTIES[name] : undefined;
  if (!p) return "";
  return p.logo
    ? `<img class="party-logo" src="${p.logo}" alt="" width="40" height="18" loading="lazy" decoding="async" />`
    : `<span class="party-badge p-${p.key}" aria-hidden="true">${esc(p.initials)}</span>`;
}

// Mark and name, with the full party name as a tooltip.
export function partyLabel(name: string | null | undefined): string {
  if (!name) return "";
  const p = PARTIES[name];
  return `<span class="party"${p ? ` title="${esc(p.title)}"` : ""}>${partyMark(name)}${esc(name)}</span>`;
}
