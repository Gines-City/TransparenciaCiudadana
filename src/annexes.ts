// Staff positions, planned investments and debt from the documents filed with each year's
// budget (instancias/<slug>/anexos.json, built by tools/sede/anexos.py). Shown on
// /presupuesto/<year>: the year's detail when its documents exist, and the series for all years.

import anexos from "@instancia/anexos.json";
import { esc, layout } from "./pages";

type Fuente = { id: string; titulo: string; enlace: string };
type Seccion = { plazas: number; vacantes: number | null };
type Plantilla = Partial<Record<"funcionarios" | "laboralesFijos" | "laboralesTemporales" | "eventuales", Seccion>> & { documento: Fuente };
type Linea = { programa: string; economica: string; descripcion: string; importe: number; gestor: string | null };
type Inversiones = { lineas: Linea[]; total: number; documento: Fuente };
type Movimiento = { inicio: number; altas: number; cancelaciones: number; fin: number };
type Deuda = Record<"prestamos" | "tesoreria" | "fianzas" | "otros" | "total", Movimiento> & { nota?: string; documento: Fuente };
type Anexos = { fuente: string; años: Record<string, { plantilla?: Plantilla; inversiones?: Inversiones; deuda?: Deuda }> };

const data = anexos as Anexos;
export const annexYears = Object.keys(data?.años ?? {}).sort();

const euros = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const eur = (n: number) => euros.format(n);

const SECTIONS: [keyof Omit<Plantilla, "documento">, string][] = [
  ["funcionarios", "Funcionarios de carrera"],
  ["laboralesFijos", "Personal laboral fijo"],
  ["laboralesTemporales", "Personal laboral temporal"],
  ["eventuales", "Personal eventual"]
];
const DEBT: [keyof Omit<Deuda, "documento" | "nota" | "total">, string][] = [
  ["prestamos", "Préstamos y créditos"],
  ["tesoreria", "Operaciones de tesorería"],
  ["fianzas", "Fianzas y depósitos"],
  ["otros", "Otros pasivos"]
];

const positions = (p: Plantilla) => SECTIONS.reduce((n, [k]) => n + (p[k]?.plazas ?? 0), 0);
const sourceLinks = (d: Fuente) =>
  `<p class="note">Fuente: <a href="${esc(d.enlace)}" rel="noopener noreferrer">${esc(d.titulo)}</a> (sede electrónica) · <a href="/archivo/presupuestos/${esc(d.id)}.pdf">copia archivada</a></p>`;
const scroll = (label: string, table: string) => `<div class="table-scroll" tabindex="0" role="region" aria-label="${esc(label)}">${table}</div>`;

// Every document cited, for the archive.
export function annexDocuments(): Fuente[] {
  const docs = annexYears.flatMap((y) => Object.values(data.años[y]).map((v) => v?.documento));
  return docs.filter((d): d is Fuente => Boolean(d));
}

function yearDetail(year: string, programas: Record<string, string>): string {
  const y = data.años[year];
  const parts: string[] = [];

  if (y?.plantilla) {
    const p = y.plantilla;
    const rows = SECTIONS.filter(([k]) => p[k])
      .map(([k, label]) => `<tr><th scope="row">${label}</th><td>${p[k]!.plazas}</td><td>${k === "laboralesTemporales" ? "" : p[k]!.vacantes ?? "—"}</td></tr>`)
      .join("");
    // Temporary staff have no vacancies; the total counts the permanent posts.
    const permanent = [p.funcionarios, p.laboralesFijos].filter(Boolean) as Seccion[];
    const allVac = permanent.every((x) => x.vacantes !== null) ? permanent.reduce((n, x) => n + (x.vacantes ?? 0), 0) : null;
    parts.push(`<h3>Plantilla de personal</h3>
      ${scroll(`Plantilla ${year}`, `<table class="budget-table"><thead><tr><th scope="col">Tipo de personal</th><th scope="col">Plazas</th><th scope="col">Vacantes</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><th scope="row">Total</th><td>${positions(p)}</td><td>${allVac ?? "—"}</td></tr></tfoot></table>`)}
      ${allVac === null ? `<p class="note">«—»: el documento no da el número de vacantes de ese grupo.</p>` : ""}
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
      ${sourceLinks(d.documento)}`);
  }

  return `<section class="panel" aria-labelledby="a-${year}">
        <h2 id="a-${year}">Presupuesto ${year}</h2>
        ${parts.join("\n")}
      </section>`;
}

function seriesTable(current?: string): string {
  const rows = annexYears
    .map((yy) => {
      const e = data.años[yy];
      const link = yy === current ? `<strong>${yy}</strong>` : `<a href="/presupuesto/anexos#a-${yy}">${yy}</a>`;
      return `<tr><th scope="row">${link}</th><td>${e.plantilla ? positions(e.plantilla) : "—"}</td><td>${e.inversiones ? eur(e.inversiones.total) : "—"}</td><td>${e.deuda ? eur(e.deuda.total.fin) : "—"}</td></tr>`;
    })
    .join("");
  return scroll("Plantilla, inversiones y deuda por año", `<table class="budget-table"><thead><tr><th scope="col">Presupuesto</th><th scope="col">Plazas en plantilla</th><th scope="col">Inversiones del anexo</th><th scope="col">Deuda prevista a 31 de diciembre</th></tr></thead><tbody>${rows}</tbody></table>`);
}

const range = () => `${annexYears[0]} a ${annexYears[annexYears.length - 1]}`;

// On /presupuesto/<year>: the series and a link to the detail.
export function renderAnnexSection(year: string): string {
  if (!annexYears.length) return "";
  return `<section class="panel" aria-labelledby="b-annex">
        <h2 id="b-annex">Plantilla, inversiones y deuda</h2>
        <p>Del expediente que el Ayuntamiento aprueba con cada presupuesto. Su sede electrónica solo los publica de ${range()}.</p>
        ${seriesTable()}
        <p><a class="button secondary" href="/presupuesto/anexos${data.años[year] ? `#a-${year}` : ""}">Ver el detalle${data.años[year] ? ` de ${year}` : ""}</a></p>
      </section>`;
}

// /presupuesto/anexos: every year in detail.
export function renderAnnexPage(origin: string, programas: Record<string, string>, town: string): string | null {
  if (!annexYears.length) return null;
  const body = `
      <section class="intro">
        <p class="eyebrow">Ayuntamiento de ${esc(town)} · presupuestos de ${range()}</p>
        <h1>Plantilla, inversiones y deuda</h1>
        <p class="lede">Con cada presupuesto, el Ayuntamiento aprueba también su plantilla de personal, la lista de inversiones previstas y el estado de su deuda. Estas son las cifras de los documentos que publica en su sede electrónica, de ${range()}; cada tabla enlaza al documento original y a una copia archivada.</p>
        <nav class="year-nav" aria-label="Año">${annexYears.map((y) => `<a href="#a-${y}">${y}</a>`).join("")}</nav>
      </section>
      <section class="panel" aria-labelledby="a-series">
        <h2 id="a-series">Año a año</h2>
        ${seriesTable()}
        <ul class="method">
          <li><strong>Plantilla:</strong> los puestos de trabajo aprobados con el presupuesto, ocupados o no. Una plaza vacante es un puesto previsto sin titular.</li>
          <li><strong>Inversiones:</strong> las obras y compras previstas en el presupuesto inicial. No incluye las que se añadieron durante el año ni dice si se hicieron.</li>
          <li><strong>Deuda:</strong> lo que el Ayuntamiento debía a 1 de enero, lo que pensaba pedir y devolver durante el año y lo que quedaría a 31 de diciembre. «Otros pasivos» son deudas que no son préstamos bancarios; el documento no las detalla.</li>
        </ul>
        <p class="note">Son previsiones aprobadas con el presupuesto: plazas (ocupadas o no), inversiones del presupuesto inicial y deuda prevista al cierre. Lo que se gastó de verdad cada año está en <a href="/presupuesto">Presupuesto y gasto</a>.</p>
      </section>
      ${annexYears.map((y) => yearDetail(y, programas)).join("\n")}`;
  return layout({
    title: "Plantilla, inversiones y deuda",
    description: `Plazas de la plantilla municipal, inversiones previstas y deuda del Ayuntamiento de ${town}, de los presupuestos de ${range()}.`,
    canonical: `${origin}/presupuesto/anexos`,
    origin,
    active: "presupuesto",
    body
  });
}
