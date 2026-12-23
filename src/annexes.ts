// Staff positions, planned investments and debt from the documents filed with each year's
// budget (instancias/<slug>/anexos.json, built by tools/sede/anexos.py). Shown on
// /presupuesto/<year>: the year's detail when its documents exist, and the series for all years.

import anexos from "@instancia/anexos.json";
import I from "@instancia/instancia";
import { esc } from "./pages";

// enlace: null for a document the council handed over (entrega: the case file of the access
// request) and never published. copia: where the copy is, when it is not under presupuestos/.
type Fuente = { id: string; titulo: string; enlace: string | null; copia?: string; entrega?: string };
type Documento = Fuente & { grupo: string; fecha: string; nota?: string };
type Seccion = { plazas: number; vacantes: number | null };
type Plantilla = Partial<Record<"funcionarios" | "laboralesFijos" | "laboralesTemporales" | "laborales" | "eventuales", Seccion>> & { documento: Fuente };
type Linea = { programa: string; economica: string; descripcion: string; importe: number; gestor: string | null };
type Inversiones = { lineas: Linea[]; total: number; documento: Fuente };
type Movimiento = { inicio: number; altas: number; cancelaciones: number; fin: number };
type Deuda = Record<"prestamos" | "tesoreria" | "fianzas" | "otros" | "total", Movimiento> & { nota?: string; documento: Fuente };
type Anexos = { fuente: string; años: Record<string, { plantilla?: Plantilla; inversiones?: Inversiones; deuda?: Deuda; documentos?: Documento[] }> };

const data = anexos as Anexos;
export const annexYears = Object.keys(data?.años ?? {}).sort();

const euros = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const eur = (n: number) => euros.format(n);

const SECTIONS: [keyof Omit<Plantilla, "documento">, string][] = [
  ["funcionarios", "Funcionarios de carrera"],
  ["laboralesFijos", "Personal laboral fijo"],
  ["laboralesTemporales", "Personal laboral temporal"],
  ["laborales", "Personal laboral"],
  ["eventuales", "Personal eventual"]
];
const DEBT: [keyof Omit<Deuda, "documento" | "nota" | "total">, string][] = [
  ["prestamos", "Préstamos y créditos"],
  ["tesoreria", "Operaciones de tesorería"],
  ["fianzas", "Fianzas y depósitos"],
  ["otros", "Otros pasivos"]
];

// The balance at 1 January of a year's annex against the one the previous year's annex expected
// at 31 December. Each annex is drafted with its budget, before the year it describes closes, so
// they may differ (a loan signed late in the year, a forecast that changed); the page says so
// instead of letting the series jump unexplained. Null when they match or a year is missing.
export function debtGap(year: string): { anterior: string; previsto: number; inicio: number; diferencia: number } | null {
  const now = data?.años?.[year]?.deuda;
  const anterior = String(Number(year) - 1);
  const before = data?.años?.[anterior]?.deuda;
  if (!now || !before) return null;
  const diferencia = Math.round((now.total.inicio - before.total.fin) * 100) / 100;
  return Math.abs(diferencia) < 1 ? null : { anterior, previsto: before.total.fin, inicio: now.total.inicio, diferencia };
}

const positions = (p: Plantilla) => SECTIONS.reduce((n, [k]) => n + (p[k]?.plazas ?? 0), 0);
const copyHref = (d: Fuente) => d.copia ?? `/archivo/presupuestos/${d.id}.pdf`;
const sourceLinks = (d: Fuente) =>
  d.enlace
    ? `<p class="note">Fuente: <a href="${esc(d.enlace)}" rel="noopener noreferrer">${esc(d.titulo)}</a> (${d.copia ? esc(I.boletin.nombre) : "sede electrónica"}) · <a href="${esc(copyHref(d))}">copia archivada</a></p>`
    : `<p class="note">Fuente: <a href="${esc(copyHref(d))}">${esc(d.titulo)}</a>, entregado por el Ayuntamiento (expediente ${esc(d.entrega ?? "")})</p>`;
const scroll = (label: string, table: string) => `<div class="table-scroll" tabindex="0" role="region" aria-label="${esc(label)}">${table}</div>`;

// Every document cited that is on the e-office, for the archive. Those handed over by the council
// were uploaded by hand, and bulletin notices have their own copies.
export function annexDocuments(): (Fuente & { enlace: string })[] {
  const docs = annexYears.flatMap((y) => [data.años[y].plantilla, data.años[y].inversiones, data.años[y].deuda].map((v) => v?.documento));
  return docs.filter((d): d is Fuente & { enlace: string } => Boolean(d?.enlace && !d.copia && !d.entrega));
}

// The year's documents: the bulletin notice and what the council handed over, by group.
export function renderDocuments(year: string): string {
  const docs = data?.años?.[year]?.documentos ?? [];
  if (!docs.length) return "";
  const date = (iso: string) => iso.split("-").reverse().join("/");
  const item = (d: Documento) =>
    `<li><a href="${esc(copyHref(d))}">${esc(d.titulo)}</a> <span class="muted">${date(d.fecha)}</span>${d.enlace ? ` · <a href="${esc(d.enlace)}" rel="noopener noreferrer">ver en el ${esc(I.boletin.nombre)}</a>` : ""}${d.nota ? `<br /><span class="note">${esc(d.nota)}</span>` : ""}</li>`;
  const groups = [...new Set(docs.map((d) => d.grupo))]
    .map((g) => `<h3>${esc(g)}</h3><ul class="method">${docs.filter((d) => d.grupo === g).map(item).join("")}</ul>`)
    .join("");
  const files = [...new Set(docs.flatMap((d) => (d.entrega ? [d.entrega] : [])))];
  return `<section class="panel" aria-labelledby="documentos">
        <h2 id="documentos">Documentos de ${year}</h2>
        ${files.length ? `<p>El Ayuntamiento los entregó en diciembre de 2026, al responder a una solicitud ciudadana de acceso a la información pública (expediente ${esc(files.join(", "))}). Aquí están tal como llegaron${docs.some((d) => d.enlace) ? `, junto al anuncio del ${esc(I.boletin.nombre)}` : ""}.</p>` : ""}
        ${groups}
      </section>`;
}

// The year's staff, investments and debt (for the year page), or "" without documents.
export function annexBlocks(year: string, programas: Record<string, string>): string {
  const y = data.años[year];
  if (!y) return "";
  const parts: string[] = [];

  if (y?.plantilla) {
    const p = y.plantilla;
    const rows = SECTIONS.filter(([k]) => p[k])
      .map(([k, label]) => `<tr><th scope="row">${label}</th><td>${p[k]!.plazas}</td><td>${k === "laboralesTemporales" || k === "eventuales" ? "" : p[k]!.vacantes ?? "—"}</td></tr>`)
      .join("");
    // Temporary staff have no vacancies; the total counts the permanent posts.
    const permanent = [p.funcionarios, p.laboralesFijos, p.laborales].filter(Boolean) as Seccion[];
    const allVac = permanent.every((x) => x.vacantes !== null) ? permanent.reduce((n, x) => n + (x.vacantes ?? 0), 0) : null;
    parts.push(`<h3>Plantilla de personal</h3>
      ${scroll(`Plantilla ${year}`, `<table class="budget-table"><thead><tr><th scope="col">Tipo de personal</th><th scope="col">Plazas</th><th scope="col">Vacantes</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><th scope="row">Total</th><td>${positions(p)}</td><td>${allVac ?? "—"}</td></tr></tfoot></table>`)}
      ${p.laborales ? `<p class="note">Desde 2023 el documento no separa el personal laboral fijo del temporal.</p>` : ""}
      ${allVac === null ? `<p class="note">«—»: el documento no da el total de vacantes de ese grupo.</p>` : ""}
      ${p.laboralesFijos && !p.laboralesTemporales ? `<p class="note">Este año el documento no tiene un apartado de personal laboral temporal.</p>` : ""}
      ${sourceLinks(p.documento)}`);
  }

  if (y?.inversiones) {
    const inv = y.inversiones;
    const rows = inv.lineas
      .map((l) => `<tr><td>${esc(programas[l.programa]?.replace(/\.$/, "") ?? l.programa)}</td><td>${esc(l.descripcion)}</td><td>${eur(l.importe)}</td></tr>`)
      .join("");
    parts.push(`<h3>Anexo de inversiones</h3>
      ${scroll(`Inversiones ${year}`, `<table class="budget-table data-table pleno-table"><thead><tr><th scope="col">Área</th><th scope="col">Inversión</th><th scope="col">Importe</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><th scope="row" colspan="2">Total</th><td>${eur(inv.total)}</td></tr></tfoot></table>`)}
      ${sourceLinks(inv.documento)}`);
  } else if (y) {
    parts.push(`<h3>Anexo de inversiones</h3><p>No hay anexo de inversiones entre los documentos publicados del presupuesto de ${year}.</p>`);
  }

  if (y?.deuda) {
    const d = y.deuda;
    const row = (label: string, m: Movimiento, tag = "td") =>
      `<tr><th scope="row">${label}</th><${tag}>${eur(m.inicio)}</${tag}><${tag}>${eur(m.altas)}</${tag}><${tag}>${eur(m.cancelaciones)}</${tag}><${tag}>${eur(m.fin)}</${tag}></tr>`;
    const rows = DEBT.filter(([k]) => d[k].inicio || d[k].fin || d[k].altas).map(([k, label]) => row(label, d[k])).join("");
    parts.push(`<h3>Estado de la deuda</h3>
      ${scroll(`Deuda ${year}`, `<table class="budget-table"><thead><tr><th scope="col">Tipo</th><th scope="col">1 de enero</th><th scope="col">Nueva</th><th scope="col">Devuelta</th><th scope="col">31 de diciembre</th></tr></thead><tbody>${rows}</tbody><tfoot>${row("Total", d.total)}</tfoot></table>`)}
      ${d.nota ? `<p class="note">${esc(d.nota)}</p>` : ""}
      ${gapNote(year)}
      ${sourceLinks(d.documento)}`);
  }

  return parts.join("\n");
}

function gapNote(year: string): string {
  const g = debtGap(year);
  if (!g) return "";
  const cents = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
  return `<p class="note">El saldo a 1 de enero (${cents.format(g.inicio)}) no coincide con el previsto a 31 de diciembre en el anexo de ${g.anterior} (${cents.format(g.previsto)}): ${cents.format(Math.abs(g.diferencia))} ${g.diferencia > 0 ? "más" : "menos"}. Así lo dicen los dos documentos; cada anexo se redacta con su presupuesto, antes de que se cierre el año.</p>`;
}

function seriesTable(current?: string): string {
  const rows = annexYears
    .map((yy) => {
      const e = data.años[yy];
      const link = yy === current ? `<strong>${yy}</strong>` : `<a href="/${yy}#personal">${yy}</a>`;
      return `<tr><th scope="row">${link}</th><td>${e.plantilla ? positions(e.plantilla) : "—"}</td><td>${e.inversiones ? eur(e.inversiones.total) : "—"}</td><td>${e.deuda ? eur(e.deuda.total.fin) : "—"}</td></tr>`;
    })
    .join("");
  return scroll("Plantilla, inversiones y deuda por año", `<table class="budget-table"><thead><tr><th scope="col">Presupuesto</th><th scope="col">Plazas en plantilla</th><th scope="col">Inversiones del anexo</th><th scope="col">Deuda prevista a 31 de diciembre</th></tr></thead><tbody>${rows}</tbody></table>`);
}

// Which years are on the council's portal and which had to be asked for.
export function publishedNote(): string {
  const handed = annexYears.filter((y) => data.años[y].deuda?.documento.entrega);
  const published = annexYears.filter((y) => !handed.includes(y));
  const span = (ys: string[]) => (ys.length > 1 ? `de ${ys[0]} a ${ys[ys.length - 1]}` : `de ${ys[0]}`);
  return `${published.length ? `Los ${span(published)} están publicados en su sede electrónica.` : ""}${handed.length ? ` Los ${span(handed)} los entregó en respuesta a una solicitud de acceso a la información.` : ""}`.trim();
}

// On /presupuesto/<year>: the series and a link to the detail.
export function renderAnnexSection(year: string): string {
  if (!annexYears.length) return "";
  return `<section class="panel" aria-labelledby="b-annex">
        <h2 id="b-annex">Plantilla, inversiones y deuda</h2>
        <p>Del expediente que el Ayuntamiento aprueba con cada presupuesto. ${publishedNote()}</p>
        ${seriesTable()}
        <p class="note">Plantilla: plazas aprobadas, ocupadas o no. Inversiones: las del presupuesto inicial. Deuda: la prevista al cierre del año. El detalle de cada año está en su página.</p>
        ${data.años[year] ? `<p><a class="button secondary" href="/${year}#personal">Ver la plantilla, las inversiones y la deuda de ${year}</a></p>` : ""}
      </section>`;
}

export const lastAnnexYear = () => annexYears[annexYears.length - 1];

// Debt planned at 31 December in that year's budget file, when its annex was read.
export const plannedDebt = (year: string): number | null => data?.años?.[year]?.deuda?.total.fin ?? null;
