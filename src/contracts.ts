// Weekly update of the minor contracts (contratos menores) that the council publishes in its
// e-office transparency section 6.3.1 (one award notice per contract). The initial 1,438
// were loaded with tools/contratos (including OCR for old scanned notices); this keeps the
// list current. Notices are archived in R2 under contratos/<id>.
//
// The section is an Apache Wicket page: links are session-bound "?x=" tokens, so one cookie
// jar is kept for the whole walk. The list is ordered oldest first and shows ten at a time.

import I from "@instancia/instancia";
import type { MinorContract } from "./fiestas";
import { Cortacircuitos, mensajeDe } from "./fallos";

const SEDE = I.sede;
const PATH = I.contratosMenores ?? [];
const MAX_PAGES = 400;
// New notices processed per run (2 requests each); the rest wait for the next run.
const MAX_NEW_PER_RUN = 80;

export type ContractsStatus = {
  lastRun: string;
  listed: number;
  known: number;
  added: number;
  withoutText: number;
  pending: number;
  lastError: string | null;
};

type Deps = {
  userAgent: string;
  fetchDocumentDetails: (link: string) => Promise<{ title: string; html: string; pdfUrl: string | null; cookie: string | null; problem?: string }>;
  downloadDocument: (url: string, referer: string, cookie: string | null) => Promise<
    { ok: false; problem: string } | { ok: true; isPdf: boolean; buffer: ArrayBuffer | null; type: string; filename: string | null; size: number; stream: ReadableStream | null }
  >;
  archive: (base: string, source: string, html: string, download: any, fields: Record<string, unknown>) => Promise<unknown>;
  extractPdfText: (buffer: ArrayBuffer) => Promise<string>;
};

// ---------------------------------------------------------------------------
// Listing

// A browsing session on the e-office (Wicket keeps the navigation state in cookies).
export class Session {
  private cookies = new Map<string, string>();
  private userAgent: string;
  constructor(userAgent: string) {
    this.userAgent = userAgent;
  }

  async get(url: string, ajax = false): Promise<{ url: string; text: string }> {
    let current = url;
    for (let hop = 0; hop < 5; hop += 1) {
      const headers: Record<string, string> = { "User-Agent": this.userAgent };
      if (this.cookies.size) headers.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
      if (ajax) Object.assign(headers, { "Wicket-Ajax": "true", Accept: "text/xml" });
      const response = await fetch(current, { headers, redirect: "manual" });
      const setCookies = (response.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie?.() ?? [response.headers.get("set-cookie") ?? ""];
      for (const cookie of setCookies) {
        const pair = cookie.split(";")[0];
        const eq = pair.indexOf("=");
        if (eq > 0) this.cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
      }
      const location = response.headers.get("location");
      if (response.status >= 300 && response.status < 400 && location) {
        current = new URL(location, current).toString();
        continue;
      }
      if (!response.ok) throw new Error(`sede HTTP ${response.status} for ${current}`);
      return { url: current, text: await response.text() };
    }
    throw new Error("sede: too many redirects");
  }
}

function decode(value: string): string {
  return value.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

function linkFor(page: string, label: string): string | null {
  for (const m of page.matchAll(/wicketAjaxGet\('((?:\.\.\/)*\?x=[^']+)'[^>]*>([^<]*)/g)) {
    if (decode(m[2]).trim().startsWith(label)) return decode(m[1]);
  }
  return null;
}

function countFor(page: string, label: string): number | null {
  for (const m of page.matchAll(/>([^<>]{3,200})<span class="linkExtraInfo">\s*\(\s*(\d+)\s*\)/g)) {
    if (decode(m[1]).trim().startsWith(label)) return Number(m[2]);
  }
  return null;
}

// Every preview-document link in the category, oldest first.
// Every preview-document link of one transparency category (path of labels, by prefix).
// With lastCount, the walk is skipped when the category still holds that many documents.
export async function listCategory(session: Session, path: string[], expected: { lastCount?: number }): Promise<{ links: string[]; count: number | null; skipped: boolean }> {
  const PATH = path;
  let { url, text } = await session.get(`${SEDE}/transparency/`);
  for (const [i, label] of PATH.entries()) {
    const href = linkFor(text, label);
    if (!href) throw new Error(`sede: section "${label}" not found`);
    if (i === PATH.length - 1) {
      // The parent page shows how many documents the category holds: skip the walk if unchanged.
      const count = countFor(text, label);
      if (count !== null && count === expected.lastCount) return { links: [], count, skipped: true };
      ({ url, text } = await session.get(new URL(href, url).toString()));
      const links = await pageThrough(session, url, text);
      return { links, count, skipped: false };
    }
    ({ url, text } = await session.get(new URL(href, url).toString()));
  }
  return { links: [], count: null, skipped: true };
}

// The count check misses a document replaced by another (same count), so the category is
// listed in full when asked (force), when copies are pending, and at least once a day.
// `completo` in the sync state is when it was last listed in full.
export type ListingState = { count?: number; completo?: string };
const FULL_LISTING_MS = 20 * 3600 * 1000; // under a day: a daily run is not always 24 h after the last
export function expectedCount(state: ListingState, opts: { force?: boolean; pending?: boolean }): { lastCount?: number } {
  const stale = !state.completo || Date.now() - Date.parse(state.completo) > FULL_LISTING_MS;
  return { lastCount: opts.force || opts.pending || stale ? undefined : state.count };
}
// left: a document could not be read this time, so the next run lists the section again.
export const listedAt = (state: ListingState, listing: { skipped: boolean }, now: string, left = false) => (left ? undefined : listing.skipped ? state.completo : now);

async function pageThrough(session: Session, url: string, first: string): Promise<string[]> {
  const links: string[] = [];
  let page = first;
  for (let n = 0; n < MAX_PAGES; n += 1) {
    for (const m of page.matchAll(/href="(https:\/\/[^"]+\/preview-document\/[0-9a-f-]{36})"/g)) {
      if (!links.includes(m[1])) links.push(m[1]);
    }
    const more = page.match(/<button[^>]*onclick="var wcall=wicketAjaxGet\('((?:\.\.\/)*\?x=[^']+)'[^>]*>\s*(?:<[^>]+>\s*)*Mostrar m/);
    if (!more) break;
    const next = new URL(decode(more[1]), url).toString();
    let chunk = (await session.get(next)).text;
    if (chunk.length < 100) chunk = (await session.get(next, true)).text;
    page = chunk;
  }
  return links;
}

// ---------------------------------------------------------------------------
// Parsing (TypeScript port of tools/contratos/parse.py)

const NOISE = I.ruidoContratos;

const OLD_LABELS: [string, RegExp][] = [
  ["expediente", /REFERENCIA\s*\/?\s*N[ÚU]MERO\s+DE(?:\s+EXPEDIENTE)?/],
  ["titulo", /T[ÍI]TULO\s+DEL\s+PROCEDIMIEN?T?O/],
  ["tipo", /TIPO\s+DE\s+PROCEDIMIENTO/],
  ["unidad", /UNIDAD\s+PROMOTORA/],
  ["ofertas", /OFERTAS\s+PEDIDAS\s*\/\s*RECIBIDAS/],
  ["adjudicatario", /ADJUDICATARIO/],
  ["importe", /IMPORTE/],
  ["duracion", /DURACI[ÓO]N?/],
  ["fecha", /FECHA\s+DE\s+ADJUDICACI[ÓO]N/]
];

const NEW_LABELS: [string, RegExp][] = [
  ["expediente", /N[ºo°]\s*de\s+expediente:/i],
  ["titulo", /OBJETO\s+DEL\s+CONTRATO:/i],
  ["tramitacion", /TIPO\s+DE\s+TRAMITACI[ÓO]N:/i],
  ["tipoContrato", /TIPO\s+DE\s+CONTRATO:/i],
  ["duracion", /PLAZO\s+DE\s+EJECUCI[ÓO]N:/i],
  // Some notices say "Códigos CPVs:" (several codes, each with its name).
  ["cpv", /C[óo]digos?\s+CPVs?:/i],
  ["fecha", /FECHA\s+DE\s+ADJUDICACI[ÓO]N:/i],
  ["organo", /[ÓO]RGANO\s+DE\s+CONTRATACI[ÓO]N:/i],
  // Some 2024 notices say "Datos personales interesado:" and "Datos del representante:".
  ["adjudicatario", /Datos\s+(?:de\s+Adjudicatario\/?a?|personales\s+interesado):\s*(?:Nombre\s+y\s+Apellidos|Raz[óo]n\s+Social):/i],
  ["cif", /CIF:/i],
  ["representante", /Datos\s+del?\s+representante:/i]
];

function byLabels(text: string, labels: [string, RegExp][]): Record<string, string> {
  const flat = text.replace(NOISE, " ").replace(/\s+/g, " ");
  const spans: [number, number, string][] = [];
  for (const [key, pattern] of labels) {
    const m = pattern.exec(flat);
    if (m) spans.push([m.index, m.index + m[0].length, key]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  const out: Record<string, string> = {};
  spans.forEach(([, end, key], i) => {
    const stop = i + 1 < spans.length ? spans[i + 1][0] : flat.length;
    let value = flat.slice(end, stop).replace(/^[\s:.-]+|[\s:.-]+$/g, "");
    value = key === "expediente" ? value.replace(/\s*EXPEDIENTE\s*/, " ").trim() : value.replace(/^EXPEDIENTE\s*/, "");
    out[key] = value;
  });
  return out;
}

// "18.150,00 €", "605,54€", "15 000 €", and also "1500.50 €" (a dot before one or two final
// digits is a decimal point: thousands always have three). A number is read whole: never from
// its middle ("1500.50" was read as 50).
export function amount(value: string | undefined): number | null {
  if (!value) return null;
  const m =
    value.match(/(?<![\d.,])(\d{1,3}(?:[.\s]\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?![\d.,]\d)\s*(?:€|euros?|EUR)/i) ??
    value.match(/(?<![\d.,])(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?![\d.,]\d)/);
  if (!m) return null;
  const digits = m[1].replace(/\s/g, "");
  const n = Number(/^\d+\.\d{1,2}$/.test(digits) ? digits : digits.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function isoDate(value: string | undefined): string | null {
  const m = value?.match(/(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{2,4})/);
  if (!m) return null;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  const y = Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]);
  if (!(d >= 1 && d <= 31 && mo >= 1 && mo <= 12 && y >= 2015 && y <= 2035)) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

// The scanned 2018–2020 notices carry the council's address down the left margin ("… Fax:
// 954 715 402 – informatica@aytogines.es"); OCR reads a piece of it into the table as a stray
// "tica" ("ASFALTADO EN ZONAS DE APARCAMIENTOS Y tica CALLES"). It is never a word of its own.
export const MARGIN_NOISE = /(?<![\p{L}\d])tica(?![\p{L}\d@])/gu;
export const withoutMarginNoise = (s: string) => s.replace(MARGIN_NOISE, " ").replace(/\s{2,}/g, " ").trim();

// A field longer than its limit is cut at the last whole word and ends in "…", so a reader can
// tell it is not the whole text (the full text is in the archived document). The CPV field
// (mark = false) is only read for its code (contractFacets.ts, cpvDivision), so it is cut as is.
export function clean(value: string | undefined, limit = 300, mark = true): string | null {
  const v = value && withoutMarginNoise(value).replace(/\s+/g, " ").replace(/^[\s.:-]+|[\s.:-]+$/g, "");
  if (!v) return null;
  if (v.length <= limit) return v;
  if (!mark) return v.slice(0, limit);
  const cut = v.slice(0, limit - 1);
  const word = cut.lastIndexOf(" ");
  return `${(word > limit / 2 ? cut.slice(0, word) : cut).replace(/[\s,;:.-]+$/, "")}…`;
}

// A legal entity's CIF (letter for the kind of entity, 7 digits, control). A natural person's
// NIF (8 digits and a letter) or NIE (X/Y/Z) never matches, so it is never kept.
// Separators as PDFs space them: "B-41666462", "B 41666462", "B - 41666462" (1547/2019).
const CIF = /\b([ABCDEFGHJNPQRSUVW])\s*[.-]?\s*(\d{7})\s*[.-]?\s*([0-9A-J])\b/;
export function companyCif(text: string | null | undefined): string | null {
  const m = text?.toUpperCase().match(CIF);
  return m ? `${m[1]}${m[2]}${m[3]}` : null;
}
// "ESPUBLICO SERVICIOS PARA LA ADMINISTRACIÓN S.A., con CIF A50878842" → the name alone.
// Also "VIVENSUR S.L con CIF/DNI B91552471" (2373/2019).
export const withoutTaxId = (name: string | null) =>
  name ? name.replace(/[,\s]*(?:con\s+)?(?:CIF|NIF)(?:\s*\/\s*(?:DNI|NIF|CIF))?(?:\s+con)?\s*(?:n[º°.o]*\s*)?:?\s*[A-Z]?[\s.-]?\d{7,8}[\s.-]?[0-9A-Z]?\b.*$/i, "").trim() || null : null;

// What the notice says about VAT next to its amount, if anything.
export function vatStated(text: string | undefined): boolean | null {
  if (!text) return null;
  if (/(?:\+|m[áa]s)\s*(?:el\s+)?I\.?V\.?A|I\.?V\.?A\.?\s+(?:excluido|no\s+incluido)|sin\s+I\.?V\.?A/i.test(text)) return false;
  if (/I\.?V\.?A\.?\s+incluido|incluido\s+(?:el\s+)?I\.?V\.?A/i.test(text)) return true;
  return null;
}

// Award decrees ("Resolución … PRIMERO. Adjudicar el contrato menor de X a favor de Y con NIF/CIF …
// totalizándose el precio de adjudicación del contrato en Z €"), published in the same section
// instead of the usual notice. A correction decree quotes the wrong and the right wording
// ("donde dice … debe decir"): the last award clause is the one in force. Tax ids are never kept.
const DECREE_AWARD =
  /Adjudicar\s+(?:el\s+)?(?:contrato\s+menor\s+(?:de\s+)?(?!(?:con|para|por|en)\s))?([\s\S]{5,600}?)\s*\.?\s+a\s+favor\s+de\s+(?:la\s+(?:entidad|empresa)\s+|D(?:o[nñ]a?|\.ª|ª|\.)?\s+)?([\s\S]{2,200}?)\s*,?\s+(?:con\s+)?(?:N\s?\.?\s?I\s?\.?\s?F|C\s?\.?\s?I\s?\.?\s?F|D\s?\.?\s?N\s?\.?\s?I)\b([^,]{0,30})/gi;

export function parseDecree(text: string, url: string): MinorContract | null {
  const flat = text.replace(NOISE, " ").replace(/\s+/g, " ");
  const awards = [...flat.matchAll(DECREE_AWARD)];
  const award = awards.at(-1);
  if (!award) return null;
  const tail = flat.slice(award.index!);
  // "por un precio de 2.633,07 € al que le corresponde por IVA la cantidad de 552,94 €
  // totalizándose el precio de adjudicación del contrato en 3.186,01 €" (or "siendo el precio
  // total de …"). The total is the published amount; the price before VAT is kept apart.
  const total =
    tail.match(/totaliz[aá]ndose\s+el\s+precio\s+de\s+adjudicaci[óo]n\s+del\s+contrato\s+en\s+(\d[\d.,\s]*€)/i)?.[1] ??
    tail.match(/siendo\s+el\s+precio\s+total\s+de\s+(\d[\d.,\s]*€)/i)?.[1] ??
    tail.match(/gasto\s+por\s+(?:un\s+)?importe\s+de\s+(\d[\d.,\s]*€)/i)?.[1] ??
    tail.match(/por\s+un\s+(?:precio|importe)\s+de\s+(\d[\d.,\s]*€)/i)?.[1];
  const price = tail.match(/por\s+un\s+(?:precio|importe)\s+de\s+(\d[\d.,\s]*€)/i)?.[1];
  const vatPart = tail.match(/corresponde\s+por\s+I\.?V\.?A\.?\s+la\s+cantidad\s+de\s+(\d[\d.,]*)\s*(€|%)?/i);
  const exempt = /exento\s+de\s+I\.?V\.?A|no\s+(?:le\s+)?corresponde\s+I\.?V\.?A|no\s+contiene\s+I\.?V\.?A/i.test(tail);
  const importeConIva = amount(total);
  const importeSinIva = amount(price);
  const vat = vatPart && vatPart[2] !== "%" ? amount(`${vatPart[1]} €`) : exempt || (vatPart && /^0+(?:[.,]0+)?$/.test(vatPart[1])) ? 0 : null;
  const addsUp = importeConIva === null || importeSinIva === null || vat === null || Math.abs(importeSinIva + vat - importeConIva) <= 1;
  const expediente = flat.match(/Expediente\s*n?[º°o]?\s*:?\s*(\d{1,6}\s*\/\s*20\d{2})/i)?.[1].replace(/\s/g, "") ?? null;
  // The decree's own number and date ("Número: 2023-0395 Fecha: 23/02/2023"); a resolution it
  // cites reads "Número: … y Fecha: …".
  const fecha = isoDate(
    flat.match(/N[úu]mero\s*:\s*20\d{2}-\d+\s+Fecha\s*:\s*(\d{1,2}\/\d{1,2}\/\d{4})/i)?.[1] ?? flat.match(/Fecha\s+(?:de\s+)?Firma\s*:\s*(\d{1,2}\/\d{1,2}\/\d{4})/i)?.[1]
  );
  // "Contrato menor de servicios de ambulancia" is "Servicios de ambulancia", but "Contrato menor
  // con Ambulancias Pajares" or "Contrato menor para sustitución de electrodos" is kept whole: what
  // follows is not the object on its own.
  const titulo = clean(award[1].replace(/^contrato\s+menor\s+(?:de\s+)?(?!(?:con|para|por|en)\s)/i, "").replace(/[”"“]+/g, ""));
  if (!titulo) return null;
  return {
    id: url.slice(url.lastIndexOf("/") + 1),
    expediente,
    titulo: titulo[0].toUpperCase() + titulo.slice(1),
    unidad: clean(flat.match(/departamento\s+de\s+(.{3,60}?)\s+(?:con|de\s+fecha|en\s+el\s+que|,)/i)?.[1], 80),
    adjudicatario: clean(award[2].replace(/\s+con$/i, "").replace(/^[”"“]+|[”"“]+$/g, ""), 160),
    importe: importeConIva,
    fecha,
    año: fecha?.slice(0, 4) ?? expediente?.match(/\/(20\d{2})/)?.[1] ?? null,
    plantilla: "decreto",
    url,
    // "Autorizar y disponer el gasto por importe de X €, IVA incluido": the total includes VAT.
    ivaIncluido: importeConIva === null ? null : true,
    importeConIva,
    importeSinIva,
    ...(addsUp ? {} : { cifrasNoCuadran: true }),
    cif: companyCif(award[3] ?? null)
  };
}

// The e-office's own title often names the file ("Contrato menor servicios ambulancia para
// eventos deportivos- EXPTE. 2053-2019"): it fills the number and year a notice leaves out (a
// scanned decree whose date is only in the signature stamp, which neither pdf.js nor OCR reads).
export function fillFromTitle(contract: MinorContract, title: string | null | undefined): MinorContract {
  const m = title?.match(/EXPTE?\.?\s*(?:n[º°o]\.?\s*)?(\d{1,6})\s*[-/]\s*(20\d{2})\b/i);
  if (!m) return contract;
  if (!contract.expediente) contract.expediente = `${m[1]}/${m[2]}`;
  if (!contract.año && !contract.fecha) contract.año = m[2];
  return contract;
}

export function parseNotice(text: string, url: string): MinorContract | null {
  const isNew = /^\s*ANUNCIO DE ADJUDICACI/i.test(text);
  const f = isNew ? byLabels(text, NEW_LABELS) : byLabels(text, OLD_LABELS);
  if (!f.titulo) return parseDecree(text, url);
  const fecha = isoDate(f.fecha);
  const id = url.slice(url.lastIndexOf("/") + 1);
  const iva = isNew ? null : vatStated(f.importe);
  return {
    id,
    expediente: clean(f.expediente, 40),
    titulo: clean(f.titulo)!,
    unidad: clean(f.unidad, 80),
    adjudicatario: withoutTaxId(clean(f.adjudicatario, 160)),
    importe: amount(f.importe),
    ...(iva === null ? {} : { ivaIncluido: iva }),
    cif: companyCif(isNew ? f.cif : f.adjudicatario),
    fecha,
    año: fecha?.slice(0, 4) ?? f.expediente?.match(/\/\s*(20\d{2})/)?.[1] ?? null,
    plantilla: isNew ? "2020" : "2018",
    url,
    ...(isNew
      ? { tramitacion: clean(f.tramitacion, 40), tipoContrato: clean(f.tipoContrato, 40), duracion: clean(f.duracion, 80), organo: clean(f.organo, 80), cpv: clean(f.cpv, 20, false) }
      : { duracion: clean(f.duracion, 80) })
  };
}

// ---------------------------------------------------------------------------
// Sync

export async function loadContracts(kv: KVNamespace): Promise<MinorContract[]> {
  const raw = await kv.get("contratos");
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function syncContracts(kv: KVNamespace, deps: Deps, options: { force?: boolean } = {}): Promise<ContractsStatus> {
  const startedAt = new Date().toISOString();
  const contracts = await loadContracts(kv);
  const state = (JSON.parse((await kv.get("contratosSync")) ?? "{}") as ListingState & { pending?: string[]; noText?: string[] }) ?? {};
  const known = new Set(contracts.map((c) => c.id));
  const noText = new Set(state.noText ?? []);
  let lastError: string | null = null;
  let added = 0;
  let listed = 0;
  let pending: string[] = state.pending ?? [];

  try {
    // The portal sometimes answers a section click with the wrong page: retry with a fresh session.
    let listing: Awaited<ReturnType<typeof listCategory>> | null = null;
    for (let attempt = 1; !listing; attempt += 1) {
      try {
        listing = await listCategory(new Session(deps.userAgent), PATH, expectedCount(state, { force: options.force, pending: pending.length > 0 }));
      } catch (error) {
        if (attempt >= 3) throw error;
        await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
      }
    }
    listed = listing.links.length;
    if (!listing.skipped) {
      pending = listing.links.filter((link) => {
        const id = link.slice(link.lastIndexOf("/") + 1);
        return !known.has(id) && !noText.has(id);
      });
    }
    // Newest first: the list is oldest first.
    const batch = pending.slice(-MAX_NEW_PER_RUN).reverse();
    const sede = new Cortacircuitos();
    for (const link of batch) {
      if (sede.abierto) break;
      const id = link.slice(link.lastIndexOf("/") + 1);
      try {
        const details = await deps.fetchDocumentDetails(link);
        if (!details.pdfUrl) {
          sede.anota(details.problem);
          lastError = `contrato ${id}: ${details.problem ?? "sin enlace"}`;
          continue;
        }
        const download = await deps.downloadDocument(details.pdfUrl, link, details.cookie);
        if (!download.ok || !download.buffer || !download.isPdf) {
          lastError = `contrato ${id}: ${download.ok ? "no es un PDF" : download.problem}`;
          if (!download.ok) sede.anota(download.problem);
          continue;
        }
        sede.anota(null);
        const buffer = download.buffer.slice(0);
        const text = await deps.extractPdfText(download.buffer);
        const contract = text ? parseNotice(text, link) : null;
        if (contract) fillFromTitle(contract, details.title);
        await deps.archive(`contratos/${id}`, link, details.html, { ...download, buffer }, {
          id,
          titulo: contract?.titulo ?? details.title,
          fechaPublicacion: contract?.fecha ?? null,
          enlace: link
        });
        pending = pending.filter((p) => p !== link);
        if (!contract) {
          // A scan or an unexpected layout: kept out of the list, linked for manual review.
          noText.add(id);
          continue;
        }
        contracts.push(contract);
        known.add(id);
        added += 1;
      } catch (error) {
        // This one waits (it is still pending); the rest go on.
        lastError = `contrato ${id}: ${mensajeDe(error)}`;
        console.error("contract failed", id, error);
      }
    }
    if (!listing.skipped || added) {
      contracts.sort((a, b) => (b.fecha ?? b.año ?? "").localeCompare(a.fecha ?? a.año ?? ""));
      await kv.put("contratos", JSON.stringify(contracts));
    }
    await kv.put("contratosSync", JSON.stringify({ count: listing.count ?? state.count, completo: listedAt(state, listing, startedAt), pending, noText: [...noText] }));
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error);
    console.error("syncContracts failed", error);
  }

  const status: ContractsStatus = { lastRun: startedAt, listed, known: known.size, added, withoutText: noText.size, pending: pending.length, lastError };
  await kv.put("contratosStatus", JSON.stringify(status));
  console.log("syncContracts done", JSON.stringify(status));
  return status;
}
