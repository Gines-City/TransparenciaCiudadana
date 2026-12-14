// /fiestas: how much the town spends on festivities. Totals come from the budget data
// (programme 338 "Fiestas populares y festejos", instancias/<slug>/presupuesto.json); the
// breakdown by event comes from the minor contracts the council publishes on its e-office
// (src/contracts.ts; the instance's festivities are in its instancia.ts).

import { type BudgetData, budgetYears, comparisonLink, compareBars, eur, eurShort, pairedColumnsNamed, pct, sum } from "./budget";
import { esc, fmt, layout, tile } from "./pages";
import I from "@instancia/instancia";
import { governmentOf } from "./government";
import { hbars } from "./charts";
import { limitFlag } from "./limits";
import { bormeLinks, domicilios, sedes, type Sede } from "./domicilios";

export const EVENTS = I.eventos;

export type MinorContract = {
  id: string;
  expediente: string | null;
  titulo: string;
  unidad: string | null;
  adjudicatario: string | null;
  importe: number | null;
  fecha: string | null; // ISO date of award
  año?: string | null; // award year, or the file number's year when the date is unreadable
  plantilla?: string;
  url: string;
  // As printed in the notice (2020 template; the 2018 one only has duracion). Grouped and
  // converted at render time (src/contractFacets.ts), so a better rule needs no new read.
  tramitacion?: string | null; // TIPO DE TRAMITACIÓN: Ordinario, Emergencia…
  tipoContrato?: string | null; // TIPO DE CONTRATO: Servicios, Suministros, Obras…
  duracion?: string | null; // PLAZO DE EJECUCIÓN (2018: DURACIÓN): free text
  organo?: string | null; // ÓRGANO DE CONTRATACIÓN: Alcalde or a delegación
  cpv?: string | null;
  // Set on public copies (src/people.ts): the awardee is a natural person, shown by code.
  personaFisica?: boolean;
  // VAT, only as the document states it (src/contracts.ts): the award decrees give the price,
  // its VAT and the total; the 2018–2020 notices print one "IMPORTE" without saying whether it
  // includes VAT, so ivaIncluido stays absent (unknown) there. importe is always the published
  // figure (for a decree, the total).
  ivaIncluido?: boolean | null;
  importeSinIva?: number | null;
  importeConIva?: number | null;
  cifrasNoCuadran?: boolean; // the decree's price + VAT does not add up to its total
  // The company's tax id (CIF) when the notice prints it: legal entities only, never a
  // natural person's NIF. Used to join spellings of one company.
  cif?: string | null;
  campos?: number; // version of the fields read from the archived copy (src/worker.ts)
};

export function eventOf(contract: MinorContract): string | null {
  const day = contract.fecha?.slice(5, 10);
  for (const rule of EVENTS) {
    if (rule.pattern.test(contract.titulo)) return rule.name;
    const f = rule.fechas;
    if (f && day && day >= f.desde && day <= f.hasta && f.pattern.test(contract.titulo) && !f.salvo?.test(contract.titulo)) return rule.name;
  }
  if (contract.unidad && /festej|fiesta/i.test(contract.unidad)) return "Otros espectáculos y celebraciones";
  return null;
}

// A contractor links to its page in /empresas, with every contract it has from the council
// (companies, and natural persons under their code "Adjudicatario 08PDD"), when it has one.
type CompanyOf = (name: string) => string | null;
const supplier = (name: string | null, companyOf: CompanyOf) => {
  if (!name) return "—";
  const slug = companyOf(name);
  return slug ? `<a href="/empresas/${esc(slug)}">${esc(name)}</a>` : esc(name);
};

export function renderFiestasPage(origin: string, data: BudgetData, contracts: MinorContract[], companyOf: CompanyOf = () => null): string {
  const years = budgetYears(data);
  const latest = years[years.length - 1];
  const y = data.años[latest];
  const f = y.liquidacion!.fiestas!;
  const pop = y.poblacion;
  const initial = y.presupuesto?.fiestas?.total;
  const culture = y.liquidacion!.politicas["33"] ?? 0;
  const over = initial ? f.total / initial - 1 : null;
  const goods = f.capitulos["2"] ?? 0;
  const grants = f.capitulos["4"] ?? 0;

  // All years from the first to next year's budget; missing accounts stay as gaps.
  const allYears = Object.keys(data.años).sort();
  const series = allYears.map((y2) => {
    const yy = data.años[y2];
    const label = yy.liquidacion
      ? y2 + (yy.liquidacion.estado === "avance" ? "*" : "")
      : Number(y2) > Number(latest)
        ? `${y2} (previsto)`
        : `${y2} (sin cuentas)`;
    return { label, planned: yy.presupuesto?.fiestas?.total ?? 0, actual: yy.liquidacion?.fiestas?.total ?? 0 };
  });
  const perResident = years
    .filter((y2) => data.años[y2].liquidacion?.fiestas)
    .map((y2) => {
      const yy = data.años[y2];
      const ff = yy.liquidacion!.fiestas!;
      const mayor = governmentOf(Number(y2));
      return { label: y2, value: ff.total / yy.poblacion, peer: ff.comparacionPorHabitante, detail: `${eur(ff.total)} en total${mayor ? `; alcaldía: ${mayor}` : ""}` };
    });

  const shares = shareOfSpending(data, years);
  const latestShare = shares[shares.length - 1];
  const firstShare = shares[0];

  const body = `
      <section class="intro">
        <p class="eyebrow">Ayuntamiento de ${esc(data.entidad.nombre)} · fiestas populares y festejos</p>
        <h1>Fiestas</h1>
        <p class="lede">Cuánto cuestan las fiestas y festejos municipales: el total según las cuentas que el Ayuntamiento envía al Ministerio de Hacienda${I.contratosMenores ? " y, fiesta a fiesta, según los contratos que publica" : ""}.</p>
        <div class="tiles">
          ${tile(eurShort(f.total), `gastado en fiestas en ${latest}`, undefined, `${eur(f.total / pop)} por habitante; media de municipios similares: ${eur(f.comparacionPorHabitante)}`)}
          ${over !== null ? tile(`${over >= 0 ? "+" : ""}${pct(over)}`, over >= 0 ? "por encima del presupuesto inicial" : "por debajo del presupuesto inicial", undefined, `Presupuestado: ${eur(initial!)}`) : ""}
          ${culture ? tile(pct(f.total / culture), "de todo el gasto en cultura", undefined, `Cultura: ${eur(culture)}`) : ""}
          ${tile(pct(f.total ? goods / f.total : 0), "en contrataciones y servicios", undefined, `${eur(goods)} en bienes y servicios; ${eur(grants)} en subvenciones a entidades`)}
          ${latestShare && firstShare && latestShare !== firstShare ? tile(share1(latestShare.share), `de todo el gasto municipal en ${latestShare.year}`, "#f-share", `En ${firstShare.year}: ${share1(firstShare.share)}${latestShare.peer ? `. Municipios similares: ${share1(latestShare.peer)}` : ""}`) : ""}
        </div>
        ${y.liquidacion!.estado === "avance" ? `<p class="note">Las cuentas de ${latest} son provisionales (avance del Ministerio).</p>` : ""}
      </section>

      <section class="panel" aria-labelledby="f-trend">
        <h2 id="f-trend">Lo presupuestado y lo gastado</h2>
        ${pairedColumnsNamed("Fiestas: presupuesto inicial frente a gasto real", series, ["Presupuesto inicial", "Gastado"])}
        ${series.some((s) => s.label.endsWith("*")) ? `<p class="note">* Datos provisionales.</p>` : ""}
      </section>

      <section class="panel" aria-labelledby="f-peers">
        <h2 id="f-peers">Comparado con municipios similares</h2>
        <p>Gasto en fiestas por habitante cada año. La marca negra es la media de los ${comparisonLink(esc(peerGroup(data)))}.</p>
        ${compareBars("Gasto en fiestas por habitante", perResident, data.entidad.nombre, "Media de municipios similares")}
      </section>

      ${shares.length > 1 ? renderShares(shares, data) : ""}

      ${renderEvents(contracts, companyOf)}

      <section class="panel" aria-labelledby="f-method">
        <h2 id="f-method">Qué incluyen estas cifras</h2>
        <ul class="method">
          <li>El total es el programa <em>338 Fiestas populares y festejos</em> de las cuentas que el Ayuntamiento remite al Ministerio de Hacienda (gasto comprometido, obligaciones reconocidas). Ver <a href="/presupuesto">Presupuesto</a>.</li>
          <li>No incluye el personal municipal, la Policía Local ni la limpieza durante los festejos, que se contabilizan en sus propios programas, así que el coste real es mayor.</li>
          <li>${
            I.contratosMenores
              ? "El Ministerio no desglosa por fiesta. El detalle por evento sale de los contratos menores que el Ayuntamiento publica en su sede electrónica, clasificados por el título de cada contrato. Los contratos grandes (licitaciones, en la Plataforma de Contratación del Sector Público) y las subvenciones a entidades no están ahí."
              : "El Ministerio no desglosa por fiesta, y el portal de transparencia de la sede electrónica no tiene contratos menores publicados, así que este sitio no puede saber cuánto cuesta cada fiesta."
          }</li>
        </ul>
      </section>`;

  return layout({
    title: "Fiestas",
    description: `Cuánto gasta el Ayuntamiento de ${data.entidad.nombre} en fiestas: ${eur(f.total)} en ${latest} (${eur(f.total / pop)} por habitante), y el detalle por evento.`,
    canonical: `${origin}/fiestas`,
    origin,
    active: "fiestas",
    body
  });
}

// Festivities as a share of everything the council spent that year (and of the income it
// recognised), next to the same share for similar municipalities: a bigger budget alone does
// not raise the share.
type Share = { year: string; share: number; income: number | null; peer: number | null; total: number; spent: number };

const share1 = (rate: number) => `${(rate * 100).toLocaleString("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;

function shareOfSpending(data: BudgetData, years: string[]): Share[] {
  return years.flatMap((year) => {
    const l = data.años[year].liquidacion;
    if (!l?.fiestas || !l.total) return [];
    const income = Object.values(l.ingresos ?? {}).reduce((n, i) => n + (i.derechos ?? 0), 0);
    const peerTotal = Object.values(l.comparacion?.gastosPorHabitante ?? {}).reduce((n, v) => n + v, 0);
    return [{
      year,
      share: l.fiestas.total / l.total,
      income: income > 0 ? l.fiestas.total / income : null,
      peer: peerTotal > 0 && l.fiestas.comparacionPorHabitante ? l.fiestas.comparacionPorHabitante / peerTotal : null,
      total: l.total,
      spent: l.fiestas.total
    }];
  });
}

function renderShares(shares: Share[], data: BudgetData): string {
  const first = shares[0];
  const last = shares[shares.length - 1];
  const times = first.share ? last.share / first.share : 0;
  const peerTimes = first.peer && last.peer ? last.peer / first.peer : null;
  const table = `<details class="chart-table"><summary>Ver datos</summary><div class="table-scroll" tabindex="0" role="region" aria-label="Fiestas sobre el gasto total: datos"><table><caption class="sr-only">Fiestas sobre el gasto total</caption><thead><tr><th scope="col">Año</th><th scope="col">Fiestas</th><th scope="col">Gasto total</th><th scope="col">% del gasto</th><th scope="col">% de los ingresos</th><th scope="col">Municipios similares (% del gasto)</th></tr></thead><tbody>${shares
    .map((s) => `<tr><td>${esc(s.year)}</td><td>${eur(s.spent)}</td><td>${eur(s.total)}</td><td>${share1(s.share)}</td><td>${s.income !== null ? share1(s.income) : "—"}</td><td>${s.peer !== null ? share1(s.peer) : "—"}</td></tr>`)
    .join("")}</tbody></table></div></details>`;
  const chart = hbars(
    "Fiestas: porcentaje del gasto total del Ayuntamiento",
    shares.map((s) => ({
      label: s.year + (data.años[s.year].liquidacion?.estado === "avance" ? "*" : ""),
      value: s.share * 100,
      peer: s.peer !== null ? s.peer * 100 : undefined,
      tip: `${s.year}: ${share1(s.share)} del gasto (${eur(s.spent)} de ${eur(s.total)})${s.income !== null ? `; ${share1(s.income)} de los ingresos` : ""}${s.peer !== null ? `. Municipios similares: ${share1(s.peer)}` : ""}`
    })),
    { format: (v) => share1(v / 100), seriesName: data.entidad.nombre, peerName: "Media de municipios similares", peerShort: "Media", table }
  );
  return `<section class="panel" aria-labelledby="f-share-h" id="f-share">
        <h2 id="f-share-h">En proporción a todo el gasto</h2>
        <p>Si el presupuesto crece, el gasto en fiestas puede crecer sin pesar más. Por eso aquí se mide qué parte de todo lo que gastó el Ayuntamiento cada año fue a fiestas. En ${esc(first.year)} fue el ${share1(first.share)}; en ${esc(last.year)}, el ${share1(last.share)}${times >= 1.5 ? `, ${times.toLocaleString("es-ES", { maximumFractionDigits: 1 })} veces más` : ""}.${peerTimes !== null ? ` En los municipios similares pasó del ${share1(first.peer!)} al ${share1(last.peer!)}.` : ""}</p>
        ${chart}
        <p class="note">Gasto total: obligaciones reconocidas de todo el presupuesto (cuentas enviadas al Ministerio de Hacienda). La tabla también da el porcentaje sobre los ingresos del año (derechos reconocidos). La marca negra es la media de los ${comparisonLink(esc(peerGroup(data)))}.${shares.some((s) => data.años[s.year].liquidacion?.estado === "avance") ? " * Datos provisionales." : ""}</p>
      </section>`;
}

function yearOf(c: MinorContract): string | null {
  return c.año ?? c.fecha?.slice(0, 4) ?? null;
}

// "Municipios de la provincia de Sevilla de 10.000 a 20.000 habitantes con datos ese año" → lowercase phrase.
function peerGroup(data: BudgetData): string {
  const definition = (data.comparacion as { definicion?: string } | null)?.definicion ?? "municipios similares";
  return definition.charAt(0).toLowerCase() + definition.slice(1).replace(/ con datos ese año$/, "");
}

function renderEvents(contracts: MinorContract[], companyOf: CompanyOf): string {
  if (!I.contratosMenores) {
    return `<section class="panel" aria-labelledby="f-events"><h2 id="f-events">Fiesta a fiesta</h2><p>El portal de transparencia de la sede electrónica del Ayuntamiento no tiene contratos menores publicados, así que este sitio no puede desglosar el gasto por fiesta. (Pueden estar en su perfil del contratante, en la Plataforma de Contratación del Sector Público, que este sitio aún no lee.)</p></section>`;
  }
  const dated = contracts.filter((c) => yearOf(c));
  const festive = dated
    .map((c) => ({ ...c, evento: eventOf(c) }))
    .filter((c): c is MinorContract & { evento: string } => Boolean(c.evento));
  if (!festive.length) {
    return `<section class="panel" aria-labelledby="f-events"><h2 id="f-events">Fiesta a fiesta</h2><p class="empty">Estamos incorporando los contratos menores que publica el Ayuntamiento para desglosar el gasto por fiesta.</p></section>`;
  }

  const allYears = [...new Set(dated.map((c) => yearOf(c)!))].sort();
  const first = Number(allYears[0]);
  const last = Number(allYears[allYears.length - 1]);
  const years = Array.from({ length: last - first + 1 }, (_, i) => String(first + i));
  const names = EVENTS.map((e) => e.name).filter((name) => festive.some((c) => c.evento === name));
  const pick = (name: string | null, year: string | null) =>
    festive.filter((c) => (!name || c.evento === name) && (!year || yearOf(c) === year));
  const cellFor = (list: MinorContract[]) => {
    if (!list.length) return "—";
    const known = list.filter((c) => c.importe !== null);
    const amount = known.length ? `<br /><span class="muted">${eur(sum(known.map((c) => c.importe!)))}${known.length < list.length ? "*" : ""}</span>` : "";
    return `${fmt(list.length)}${amount}`;
  };

  // How complete the council's publication is, year by year.
  const publication = years.map((yy) => {
    const all = dated.filter((c) => yearOf(c) === yy);
    return { year: yy, total: all.length, withAmount: all.filter((c) => c.importe !== null).length };
  });
  const noAmountYears = publication.filter((p) => p.total > 0 && p.withAmount === 0).map((p) => p.year);
  // The first year is partial (publication started part-way through it).
  const emptyYears = publication.slice(1).filter((p) => p.total < 20).map((p) => p.year);

  const head = `<tr><th scope="col">Fiesta</th>${years.map((yy) => `<th scope="col">${yy}</th>`).join("")}</tr>`;
  const rows = names.map((name) => `<tr><th scope="row">${esc(name)}</th>${years.map((yy) => `<td>${cellFor(pick(name, yy))}</td>`).join("")}</tr>`).join("");
  const foot = `<tr><th scope="row">Total fiestas</th>${years.map((yy) => `<td>${cellFor(pick(null, yy))}</td>`).join("")}</tr>`;
  const pubRow = `<tr><th scope="row">Contratos menores publicados (todos)</th>${publication
    .map((p) => `<td>${p.total ? `${fmt(p.total)}<br /><span class="muted">${p.withAmount ? `${fmt(p.withAmount)} con importe` : "sin importe"}</span>` : "—"}</td>`)
    .join("")}</tr>`;

  const sede = sedes(contracts);
  const details = names
    .map((name, i) => {
      const list = festive.filter((c) => c.evento === name).sort((a, b) => (yearOf(b) ?? "").localeCompare(yearOf(a) ?? "") || (b.fecha ?? "").localeCompare(a.fecha ?? ""));
      const suppliers = topSuppliers(list, companyOf);
      return `<details class="event"${i === 0 ? " open" : ""}>
        <summary><strong>${esc(name)}</strong> <span class="muted">${fmt(list.length)} contratos desde ${esc(yearOf(list[list.length - 1]) ?? "")}</span></summary>
        ${suppliers ? `<p class="note">Adjudicatarios con más contratos: ${suppliers}</p>` : ""}
        <div class="table-scroll" tabindex="0" role="region" aria-label="Contratos de ${esc(name)}"><table class="budget-table contracts">
          <thead><tr><th scope="col">Fecha</th><th scope="col">Contrato</th><th scope="col">Adjudicatario</th><th scope="col">Importe</th></tr></thead>
          <tbody>${list
            .slice(0, 80)
            .map(
              (c) => `<tr><td>${esc(c.fecha ? formatDate(c.fecha) : (yearOf(c) ?? ""))}</td><th scope="row"><a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">${esc(c.titulo)}</a></th><td>${supplier(c.adjudicatario, companyOf)}${sedeNote(sede.get(c.id))}</td><td>${c.importe !== null ? `${eur(c.importe)}${limitFlag(c)}` : '<span class="muted">no publicado</span>'}</td></tr>`
            )
            .join("")}</tbody>
        </table></div>
        ${list.length > 80 ? `<p class="note">Se muestran los 80 más recientes de ${fmt(list.length)}.</p>` : ""}
      </details>`;
    })
    .join("");

  return `<section class="panel" aria-labelledby="f-events">
        <h2 id="f-events">Fiesta a fiesta</h2>
        <p>Contratos menores de cada fiesta por año de adjudicación, según los anuncios que el Ayuntamiento publica en su sede electrónica (sección de transparencia 6.3.1). Cada contrato enlaza a su anuncio oficial.</p>
        ${
          noAmountYears.length
            ? `<div class="finding"><strong>Los anuncios de ${listYears(noAmountYears)} no dicen cuánto cuesta cada contrato.</strong> Recogen el objeto, la duración, la fecha y el adjudicatario, pero no el importe, que el <a href="https://www.boe.es/buscar/act.php?id=BOE-A-2017-12902#a6-5" target="_blank" rel="noopener noreferrer">artículo 63.4 de la Ley de Contratos del Sector Público</a> (Ley 9/2017) obliga a publicar junto a los demás datos. Por eso, para esos años solo se puede contar cuántos contratos tuvo cada fiesta y quién los hizo.${
              emptyYears.length ? ` Además, en esa sección apenas hay anuncios de ${listYears(emptyYears)}.` : ""
            }</div>`
            : ""
        }
        <div class="table-scroll" tabindex="0" role="region" aria-label="Contratos por fiesta y año"><table class="budget-table events-table">
          <thead>${head}</thead><tbody>${rows}</tbody><tfoot>${foot}${pubRow}</tfoot>
        </table></div>
        <p class="note">Cada celda: número de contratos y, debajo, la suma de los importes publicados (* si falta el de alguno). Clasificación automática por el título del contrato.</p>
        ${details}
      </section>
      ${renderSedes(dated, festive, names, sede, companyOf)}`;
}

// Under a contractor: the town of its registered office on the award day, linked to the BORME
// entry that says so.
function sedeNote(s: Sede | undefined): string {
  if (!s || (s.tipo !== "aqui" && s.tipo !== "fuera")) return "";
  const b = bormeLinks(s.desde, s.fuente, s.entrada);
  return `<br /><span class="muted">Sede: ${esc(s.lugar)} (<a href="${esc(b.html)}" target="_blank" rel="noopener noreferrer">${esc(b.label)}</a>${b.pdf ? `, <a href="${esc(b.pdf)}" target="_blank" rel="noopener noreferrer">PDF</a>` : ""})</span>`;
}

type Bucket = "aqui" | "fuera" | "persona" | "sinDato";
const BUCKETS: Bucket[] = ["aqui", "fuera", "persona", "sinDato"];

// Who the money goes to: companies with their registered office in the town on the award day,
// elsewhere, self-employed people, and the rest (src/domicilios.ts says how each is known).
function renderSedes(all: MinorContract[], festive: (MinorContract & { evento: string })[], names: string[], sede: Map<string, Sede>, companyOf: CompanyOf): string {
  if (!domicilios) return "";
  const town = domicilios.municipio.charAt(0) + domicilios.municipio.slice(1).toLowerCase();
  const bucket = (c: MinorContract): Bucket => sede.get(c.id)?.tipo ?? "sinDato";
  const cellOf = (list: MinorContract[], b: Bucket) => {
    const mine = list.filter((c) => bucket(c) === b);
    if (!mine.length) return "<td>—</td>";
    const known = mine.filter((c) => c.importe !== null);
    const amount = known.length ? `<br /><span class="muted">${eur(sum(known.map((c) => c.importe!)))}${known.length < mine.length ? "*" : ""}</span>` : "";
    return `<td>${fmt(mine.length)} <span class="muted">(${pct(mine.length / list.length)})</span>${amount}</td>`;
  };
  const row = (label: string, list: MinorContract[], tag: "th" | "td" = "th") =>
    list.length ? `<tr><${tag} scope="row">${esc(label)}</${tag}>${BUCKETS.map((b) => cellOf(list, b)).join("")}</tr>` : "";
  const rows = names.map((name) => row(name, festive.filter((c) => c.evento === name))).join("");

  // The companies behind the festive contracts, by town; one company (register sheet) once,
  // under its most used spelling.
  const places = new Map<string, Map<string, string[]>>(); // town → sheet → spellings, one per contract
  for (const c of festive) {
    const s = sede.get(c.id);
    if (!s || (s.tipo !== "aqui" && s.tipo !== "fuera") || !c.adjudicatario) continue;
    const bySheet = places.get(s.lugar) ?? new Map<string, string[]>();
    bySheet.set(s.hoja, [...(bySheet.get(s.hoja) ?? []), c.adjudicatario]);
    places.set(s.lugar, bySheet);
  }
  const mostUsed = (names: string[]) => {
    const n = new Map<string, number>();
    for (const x of names) n.set(x, (n.get(x) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1])[0][0];
  };
  const placeList = [...places]
    .map(([place, bySheet]) => ({ place, companies: [...bySheet.values()].map((names) => ({ name: mostUsed(names), n: names.length })), n: [...bySheet.values()].reduce((a, b) => a + b.length, 0) }))
    .sort((a, b) => b.n - a.n || a.place.localeCompare(b.place));
  const local = placeList.find((p) => p.place === town);
  const away = placeList.filter((p) => p.place !== town);

  const festiveKnown = festive.filter((c) => bucket(c) === "aqui" || bucket(c) === "fuera");
  const festiveHere = festive.filter((c) => bucket(c) === "aqui");
  return `<section class="panel" aria-labelledby="f-sedes">
        <h2 id="f-sedes">Empresas de ${esc(town)} y de fuera</h2>
        <p>Dónde tenía su domicilio social cada empresa el día en que se le adjudicó el contrato, según el <a href="https://www.boe.es/diario_borme/" target="_blank" rel="noopener noreferrer">Boletín Oficial del Registro Mercantil</a> (BORME). De los ${fmt(festiveKnown.length)} contratos de fiestas cuya empresa tiene domicilio publicado, ${fmt(festiveHere.length)} fueron a empresas de ${esc(town)}.</p>
        <div class="table-scroll" tabindex="0" role="region" aria-label="Contratos por domicilio del adjudicatario"><table class="budget-table events-table">
          <thead><tr><th scope="col">Fiesta</th><th scope="col">Empresas de ${esc(town)}</th><th scope="col">Empresas de fuera</th><th scope="col">Autónomos</th><th scope="col">Sin dato</th></tr></thead>
          <tbody>${rows}</tbody>
          <tfoot>${row("Total fiestas", festive)}${row("Todos los contratos menores", all)}</tfoot>
        </table></div>
        <p class="note">Cada celda: número de contratos, su parte del total de la fila y, debajo, la suma de los importes publicados (* si falta el de alguno).</p>
        ${local ? `<p>Empresas de ${esc(town)} con contratos de fiestas: ${local.companies.sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).map((x) => `${supplier(x.name, companyOf)} (${fmt(x.n)})`).join(", ")}.</p>` : ""}
        ${away.length ? `<p>Las de fuera tienen su domicilio en ${away.map((p) => `${esc(p.place)} (${fmt(p.n)})`).join(", ")} (número de contratos).</p>` : ""}
        <ul class="method">
          <li>El domicilio sale de las inscripciones que publica el <a href="https://www.boe.es/diario_borme/" target="_blank" rel="noopener noreferrer">BORME</a> de ${esc(domicilios.provincia.charAt(0) + domicilios.provincia.slice(1).toLowerCase())} desde ${esc(domicilios.desde.slice(0, 4))}, leído con los <a href="https://www.boe.es/datosabiertos/" target="_blank" rel="noopener noreferrer">datos abiertos del BOE</a>: la constitución de la empresa o su último cambio de domicilio antes del contrato. Cada contrato de la lista de arriba enlaza a la inscripción de la que sale (la página del BOE tiene todas las del día: el número de inscripción la localiza) y al PDF oficial. La página de cada empresa recoge todas sus inscripciones.</li>
          <li>Solo cuenta como municipio uno de los de la provincia en la <a href="https://www.ine.es/dyngs/INEbase/es/operacion.htm?c=Estadistica_C&amp;cid=1254736177031&amp;menu=ultiDatos&amp;idp=1254734710990" target="_blank" rel="noopener noreferrer">relación de municipios del INE</a> (con sus códigos INE, tomados de Wikidata). Si el BORME publicó el domicilio cortado y no se lee el municipio, ese domicilio es «sin dato».</li>
          <li>Una empresa se identifica solo por su nombre exacto (sin contar la forma jurídica, tildes ni signos) o por otro nombre con el mismo CIF en los anuncios. No se usan códigos postales, el CIF ni nombres parecidos para adivinar el municipio.</li>
          <li><strong>Autónomos</strong>: el anuncio no da su domicilio y este sitio no los identifica.</li>
          <li><strong>Sin dato</strong>: asociaciones, cooperativas y fundaciones (no están en el Registro Mercantil); empresas inscritas en otra provincia, o constituidas antes de ${esc(domicilios.desde.slice(0, 4))} que no han cambiado de domicilio desde entonces; y nombres que el anuncio escribe distinto que el Registro.</li>
          <li>El domicilio social es donde la empresa está registrada. No dice dónde trabaja su personal ni dónde gasta lo que cobra.</li>
        </ul>
      </section>`;
}

function listYears(years: string[]): string {
  // "2021, 2022 y 2023" or a range when consecutive
  const nums = years.map(Number);
  const consecutive = nums.every((n, i) => i === 0 || n === nums[i - 1] + 1);
  if (consecutive && nums.length > 2) return `${nums[0]} a ${nums[nums.length - 1]}`;
  return years.length > 1 ? `${years.slice(0, -1).join(", ")} y ${years[years.length - 1]}` : years[0];
}

function topSuppliers(list: MinorContract[], companyOf: CompanyOf): string {
  const counts = new Map<string, number>();
  for (const c of list) if (c.adjudicatario) counts.set(c.adjudicatario, (counts.get(c.adjudicatario) ?? 0) + 1);
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name]) => `${supplier(name, companyOf)} (${fmt(counts.get(name) ?? 0)})`)
    .join(", ");
}

function cell(value: number): string {
  return value > 0 ? eur(value) : "—";
}

function formatDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}
