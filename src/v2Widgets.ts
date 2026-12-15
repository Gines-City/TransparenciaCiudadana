// Building blocks of the v2 design's dashboards (public/v2.css): headline cards with an icon and a
// small column chart, and cards that lead to the pages of a section.

import { icon } from "./layoutV2";

const escape = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export type Tone = "cobalt" | "albero" | "teal" | "terracota";

// Small columns, the last one highlighted; each column has its value as a tooltip.
export function sparkBars(values: number[], labels: string[], ariaLabel: string): string {
  if (!values.length) return "";
  const max = Math.max(1, ...values);
  const W = 12, GAP = 5, H = 56;
  const cols = values
    .map((n, i) => {
      const h = Math.max(2, Math.round((n / max) * H));
      return `<rect class="${i === values.length - 1 ? "is-now" : ""}" x="${i * (W + GAP)}" y="${H - h}" width="${W}" height="${h}" rx="3"><title>${escape(labels[i] ?? "")}</title></rect>`;
    })
    .join("");
  return `<svg class="v2-spark" viewBox="0 0 ${values.length * (W + GAP) - GAP} ${H}" preserveAspectRatio="none" role="img" aria-label="${escape(ariaLabel)}">${cols}</svg>`;
}

export function kpiCard(o: { tone: Tone; icon: string; href: string; label: string; value: string; detail: string; extra?: string }): string {
  return `<a class="v2-kpi v2-tone-${o.tone}" href="${o.href}"><span class="v2-kpi-icon">${icon(o.icon, 20)}</span><span class="v2-kpi-label">${escape(o.label)}</span><span class="tile-value v2-kpi-value">${escape(o.value)}</span><span class="v2-kpi-detail">${escape(o.detail)}</span>${o.extra ?? ""}</a>`;
}

export function kpiRow(cards: string[], label: string): string {
  return `<section class="v2-kpis" aria-label="${escape(label)}">${cards.filter(Boolean).join("")}</section>`;
}

// The pages of a section, as cards: icon, name, what is there.
export function sectionCards(items: { icon: string; href: string; title: string; text: string; tone?: Tone }[]): string {
  return `<ul class="v2-cards">${items
    .map((it) => `<li><a class="v2-card v2-tone-${it.tone ?? "cobalt"}" href="${it.href}"><span class="v2-kpi-icon">${icon(it.icon, 20)}</span><span class="v2-card-title">${escape(it.title)}</span><span class="v2-card-text">${escape(it.text)}</span></a></li>`)
    .join("")}</ul>`;
}
