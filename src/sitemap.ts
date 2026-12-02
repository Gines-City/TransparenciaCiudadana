// Sitemaps (https://www.sitemaps.org/protocol.html): /sitemap.xml is an index of one sitemap per
// part of the site, /sitemaps/<name>.xml. Every URL carries <lastmod> when the date of its content
// is known (the day a notice was published, a session was held, a regulation was last read), and
// <changefreq> and <priority> by kind of page. Pages withdrawn on request are left out, and so are
// the archived copies (/archivo/…), which are never indexed (they may name people).

import I from "@instancia/instancia";
import type { MinorContract } from "./fiestas";
import { isoFromDmy } from "./feeds";

export type SitemapUrl = { loc: string; lastmod?: string | null; changefreq?: "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never"; priority?: number };

const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
// W3C Datetime: the date alone is enough, and it is all most sources give.
const day = (iso: string | null | undefined) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : null);
export const latest = (dates: (string | null | undefined)[]) => dates.map(day).filter((d): d is string => Boolean(d)).sort().at(-1) ?? null;

export function urlset(origin: string, urls: SitemapUrl[]): string {
  const rows = urls.map((u) => {
    const lastmod = day(u.lastmod);
    return `  <url><loc>${xmlEsc(origin + u.loc)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}${u.changefreq ? `<changefreq>${u.changefreq}</changefreq>` : ""}${u.priority !== undefined ? `<priority>${u.priority.toFixed(1)}</priority>` : ""}</url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join("\n")}\n</urlset>\n`;
}

export function sitemapIndex(origin: string, parts: { name: string; lastmod: string | null }[]): string {
  const rows = parts.map((p) => `  <sitemap><loc>${xmlEsc(`${origin}/sitemaps/${p.name}.xml`)}</loc>${day(p.lastmod) ? `<lastmod>${day(p.lastmod)}</lastmod>` : ""}</sitemap>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join("\n")}\n</sitemapindex>\n`;
}

// Notices of the e-office board and of the bulletin, with their publication date.
type Board = { id: string; fechaPublicacion: string; creadoEn: string; bloqueo?: unknown };
type Bulletin = { cve: string; fecha: string; creadoEn: string; bloqueo?: unknown };

export function boardUrls(entries: Board[]): SitemapUrl[] {
  return entries.filter((e) => !e.bloqueo).map((e) => ({ loc: `/p/${encodeURIComponent(e.id)}`, lastmod: isoFromDmy(e.fechaPublicacion) ?? e.creadoEn, changefreq: "yearly", priority: 0.5 }));
}

export function bulletinUrls(notices: Bulletin[]): SitemapUrl[] {
  return notices.filter((n) => !n.bloqueo).map((n) => ({ loc: `/bop/${n.cve}`, lastmod: isoFromDmy(n.fecha) ?? n.creadoEn, changefreq: "yearly", priority: 0.5 }));
}

export function companyUrls(companies: { slug: string; contracts: MinorContract[] }[]): SitemapUrl[] {
  return companies.map((c) => ({ loc: `/empresas/${c.slug}`, lastmod: latest(c.contracts.map((k) => k.fecha)), changefreq: "monthly", priority: 0.4 }));
}

export const SITEMAP_NAMES = ["secciones", "normativa", "pleno", ...(I.actasJunta ? ["junta"] : []), "tablon", "bop", ...(I.contratosMenores ? ["empresas"] : [])];
