// /junta-de-gobierno: the decisions of the Junta de Gobierno Local (src/junta.ts), by year and
// category, with the totals that can be trusted (emergency aid, grants by stage), the warning
// signs (contract modifications, extrajudicial credit, validations) and a page per session.

import I from "@instancia/instancia";
import { CATEGORIAS, isAgreement, SENALES, type Categoria, type PuntoJunta, type Senal } from "./junta";
import { isRoutine, type OrdenJunta } from "./juntaOrdenes";
import type { SesionJuntaPublicada } from "./juntaSync";
import { esc, fmt, layout, tile, truncate } from "./pages";
import { day } from "./plenoPages";

const euros = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const eur = (n: number | null | undefined) => (n ? euros.format(n) : "—");
const shortDay = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "—");
const yearOf = (s: SesionJuntaPublicada) => s.fecha?.slice(0, 4) ?? null;
const ORDER = Object.keys(CATEGORIAS) as Categoria[];

// Individual emergency aid: not the programme rules or the grant behind it (they carry the
// whole programme's budget).
export const isIndividualAid = (p: PuntoJunta) => p.categoria === "ayudas" && !/bases|instrucciones|convocatoria|memoria|justificaci|reformulaci|solicitud de (la )?subvenci/i.test(p.titulo);

export const sessionPath = (s: SesionJuntaPublicada) => `/junta-de-gobierno/${s.id}`;
export const copyPath = (s: SesionJuntaPublicada) => (s.copia && !s.dniVisibles ? `/archivo/junta/${s.id}.pdf` : null);

export type JuntaStats = ReturnType<typeof juntaStats>;

export function juntaStats(sessions: SesionJuntaPublicada[]) {
  const years = [...new Set(sessions.map(yearOf).filter((y): y is string => Boolean(y)))].sort();
  const byYear: Record<string, { sesiones: number; escaneadas: number; puntos: Record<Categoria, number>; ayudas: number; ayudasN: number; solicitadas: number; aceptadas: number }> = {};
  for (const y of years) byYear[y] = { sesiones: 0, escaneadas: 0, puntos: Object.fromEntries(ORDER.map((c) => [c, 0])) as Record<Categoria, number>, ayudas: 0, ayudasN: 0, solicitadas: 0, aceptadas: 0 };
  const flagged: { s: SesionJuntaPublicada; p: PuntoJunta }[] = [];
  for (const s of sessions) {
    const y = yearOf(s);
    if (!y) continue;
    const b = byYear[y];
    b.sesiones += 1;
    if (s.escaneada) b.escaneadas += 1;
    for (const p of s.puntos) {
      // Headings over sub-items and empty standing items are not agreements of their own.
      if (p.encabezado || p.vacio) continue;
      b.puntos[p.categoria] += 1;
      if (isIndividualAid(p) && p.importe) { b.ayudas += p.importe; b.ayudasN += 1; }
      if (p.categoria === "subvenciones" && p.importe && p.fase === "solicitada") b.solicitadas += p.importe;
      if (p.categoria === "subvenciones" && p.importe && p.fase === "aceptada") b.aceptadas += p.importe;
      if (p.senales.length) flagged.push({ s, p });
    }
  }
  flagged.sort((a, b) => (b.s.fecha ?? "").localeCompare(a.s.fecha ?? ""));
  const puntos = sessions.reduce((n, s) => n + s.puntos.filter(isAgreement).length, 0);
  return { years, byYear, flagged, puntos, escaneadas: sessions.filter((s) => s.escaneada).length };
}

const RESULT: Record<string, string> = { favorable: "Aprobado", desfavorable: "Rechazado", retirado: "Retirado" };

function companyLinks(names: string[], known: (name: string) => string | null): string {
  return names
    .map((n) => {
      const slug = known(n);
      return slug ? `<a href="/empresas/${esc(slug)}">${esc(n)}</a>` : esc(n);
    })
    .join(", ");
}

function itemCell(p: PuntoJunta, known: (name: string) => string | null): string {
  const refs = p.expedientes.length ? `<span class="ref">exp. ${p.expedientes.map(esc).join(", ")}</span>` : "";
  const firms = p.empresas.length ? `<p class="search-meta">Empresas: ${companyLinks(p.empresas, known)}</p>` : "";
  const agreed = p.acuerdo ? `<p class="junta-acuerdo">${esc(truncate(p.acuerdo, 420))}</p>` : "";
  const details = p.detalles?.length
    ? `<ul class="junta-detalles">${p.detalles.slice(0, 20).map((d) => `<li>${d.expediente ? `<span class="ref">exp. ${esc(d.expediente)}</span> ` : ""}${esc(d.texto)}${d.importe ? ` · ${eur(d.importe)}` : ""}</li>`).join("")}${p.detalles.length > 20 ? `<li>y ${p.detalles.length - 20} más</li>` : ""}</ul>`
    : "";
  const signs = p.senales.map((x) => `<span class="tag tag-pending" title="${esc(SENALES[x].info)}">${esc(SENALES[x].nombre)}</span>`).join(" ");
  return `${esc(p.titulo)} ${refs}${signs ? `<br />${signs}` : ""}${agreed}${details}${firms}`;
}

// Sessions whose minutes are not out yet, from their agendas (src/juntaOrdenes.ts): what the Junta
// is about to decide, or decided and has not published. Standing items left out.
function agendaSection(pending: OrdenJunta[], today: string): string {
  if (!pending.length) return "";
  const items = pending
    .map((o) => {
      const matters = o.puntos.filter((p) => !isRoutine(p));
      const when = o.fecha && o.fecha >= today ? "Convocada" : "Celebrada, acta sin publicar";
      return `<li><a href="${esc(o.enlace)}" rel="noopener noreferrer">${esc(day(o.fecha))}${o.hora ? `, ${esc(o.hora)}` : ""}</a>
          <p class="search-meta">${when}${o.tipo ? ` · sesión ${esc(o.tipo)}` : ""}${o.numero ? ` · ${esc(o.numero)}` : ""}</p>
          ${matters.length ? `<ul class="junta-detalles">${matters.map((p) => `<li>${esc(p.titulo)}${p.expediente ? ` <span class="ref">exp. ${esc(p.expediente)}</span>` : ""}</li>`).join("")}</ul>` : `<p class="muted">Sin asuntos en el orden del día, aparte de aprobar el acta anterior.</p>`}</li>`;
    })
    .join("");
  return `
      <section class="panel" aria-labelledby="jg-orden">
        <h2 id="jg-orden">Orden del día: sesiones sin acta todavía</h2>
        <p>El alcalde convoca cada sesión uno o dos días antes con su orden del día; el acta, con lo que se acordó, llega semanas después. Estos son los asuntos de las sesiones cuya acta aún no se ha publicado.</p>
        <ul class="norm-list">${items}</ul>
        <p class="note">Del orden del día oficial (sección 1.5.2.1 de la sede). Que un asunto esté en el orden del día no quiere decir que se aprobara: eso lo dirá el acta. Los nombres de particulares se sustituyen por [nombre].</p>
      </section>`;
}

export function renderJuntaIndex(origin: string, sessions: SesionJuntaPublicada[], known: (name: string) => string | null, pending: OrdenJunta[] = [], today = new Date().toISOString().slice(0, 10)): string {
  const st = juntaStats(sessions);
  const recent = sessions.filter((s) => s.fecha).slice(0, 12);
  const yearRows = st.years
    .slice()
    .reverse()
    .map((y) => {
      const b = st.byYear[y];
      return `<tr><th scope="row"><a href="/junta-de-gobierno/${y}">${y}</a></th><td>${fmt(b.sesiones)}${b.escaneadas ? ` <span class="muted">(${fmt(b.escaneadas)} sin leer)</span>` : ""}</td>${ORDER.filter((c) => c !== "tramite").map((c) => `<td>${b.puntos[c] ? fmt(b.puntos[c]) : "—"}</td>`).join("")}</tr>`;
    })
    .join("");
  const moneyRows = st.years
    .slice()
    .reverse()
    .map((y) => {
      const b = st.byYear[y];
      return `<tr><th scope="row">${y}</th><td>${eur(b.ayudas)}${b.ayudasN ? ` <span class="muted">(${fmt(b.ayudasN)} acuerdos)</span>` : ""}</td><td>${eur(b.solicitadas)}</td><td>${eur(b.aceptadas)}</td></tr>`;
    })
    .join("");
  const flaggedRows = st.flagged
    .slice(0, 60)
    .map(({ s, p }) => `<tr><td><a href="${sessionPath(s)}#${anchor(s, p)}">${shortDay(s.fecha)}</a></td><td>${p.senales.map((x) => esc(SENALES[x].nombre)).join(", ")}</td><td>${esc(truncate(p.titulo, 150))}${p.expedientes.length ? ` <span class="ref">exp. ${p.expedientes.map(esc).join(", ")}</span>` : ""}</td><td>${eur(p.importe)}</td></tr>`)
    .join("");
  const counts = Object.fromEntries((Object.keys(SENALES) as Senal[]).map((k) => [k, st.flagged.filter((f) => f.p.senales.includes(k)).length]));
  const body = `
      <section class="intro">
        <p class="eyebrow">Gobierno municipal</p>
        <h1>Junta de Gobierno Local</h1>
        <p class="lede">La Junta de Gobierno es el alcalde con sus tenientes de alcalde. Se reúne casi cada semana y decide buena parte del día a día: pide y acepta subvenciones, adjudica, prorroga y modifica contratos, vende o cede terrenos, aprueba las bases y premios de concursos, concede licencias y ayudas sociales. Aquí están sus acuerdos, leídos de las actas que publica el Ayuntamiento.</p>
        <div class="tiles">
          ${tile(fmt(sessions.length - st.escaneadas), "sesiones leídas", undefined, st.escaneadas ? `${fmt(st.escaneadas)} actas escaneadas, pendientes de lectura` : undefined)}
          ${tile(fmt(st.puntos), "acuerdos")}
          ${tile(fmt(st.flagged.length), "acuerdos con alguna señal", undefined, "modificaciones, prórrogas, convalidaciones…")}
        </div>
      </section>

${agendaSection(pending, today)}
      <section class="panel" aria-labelledby="jg-recientes">
        <h2 id="jg-recientes">Últimas sesiones</h2>
        <ul class="norm-list">${recent.map((s) => `<li><a href="${sessionPath(s)}">${esc(day(s.fecha))}</a><p class="search-meta">${s.escaneada ? "Acta escaneada, pendiente de lectura" : `${fmt(s.puntos.length)} puntos${s.tipo ? ` · sesión ${esc(s.tipo)}` : ""}`}</p></li>`).join("")}</ul>
      </section>

      <section class="panel" aria-labelledby="jg-anos">
        <h2 id="jg-anos">Acuerdos por año y tema</h2>
        <p>Número de acuerdos de cada tipo. Pulsa un año para ver todos sus acuerdos.</p>
        <div class="table-scroll" tabindex="0" role="region" aria-label="Acuerdos por año y tema"><table class="budget-table data-table">
          <thead><tr><th scope="col">Año</th><th scope="col">Sesiones</th>${ORDER.filter((c) => c !== "tramite").map((c) => `<th scope="col" title="${esc(CATEGORIAS[c].info)}">${esc(CATEGORIAS[c].nombre)}</th>`).join("")}</tr></thead>
          <tbody>${yearRows}</tbody>
        </table></div>
        <p class="note">Las licencias que concede el alcalde por decreto no pasan por la Junta y no aparecen aquí.</p>
      </section>

      <section class="panel" aria-labelledby="jg-dinero">
        <h2 id="jg-dinero">Ayudas sociales y subvenciones</h2>
        <p>Las ayudas de emergencia social son pagos a vecinos en situación de necesidad (alquiler, luz, agua, alimentos); aquí solo se suman sus importes, sin datos de nadie. Las subvenciones son el dinero que el Ayuntamiento pide y recibe de otras administraciones, sobre todo la Diputación y la Junta.</p>
        <div class="table-scroll" tabindex="0" role="region" aria-label="Ayudas y subvenciones por año"><table class="budget-table data-table">
          <thead><tr><th scope="col">Año</th><th scope="col">Ayudas de emergencia social</th><th scope="col">Subvenciones solicitadas</th><th scope="col">Subvenciones aceptadas</th></tr></thead>
          <tbody>${moneyRows}</tbody>
        </table></div>
        <p class="note">Sumas de los importes que citan los acuerdos. Muchas subvenciones se conceden por resolución de la otra administración y no vuelven a pasar por la Junta, así que «aceptadas» se queda corto. Los años con actas escaneadas sin leer están incompletos.</p>
      </section>

      <section class="panel" aria-labelledby="jg-senales">
        <h2 id="jg-senales">Señales</h2>
        <p>Acuerdos que merecen una segunda mirada. Ninguno es una irregularidad por sí mismo: son trámites legales que cambian un contrato o un gasto ya hecho, o en los que Intervención puso objeciones, y conviene leerlos con su expediente.</p>
        <dl class="method-list">${(Object.keys(SENALES) as Senal[]).filter((k) => counts[k]).map((k) => `<div><dt>${esc(SENALES[k].nombre)} · ${fmt(counts[k])}</dt><dd>${esc(SENALES[k].info)}</dd></div>`).join("")}</dl>
        ${flaggedRows ? `<div class="table-scroll" tabindex="0" role="region" aria-label="Acuerdos con señales"><table class="budget-table data-table">
          <thead><tr><th scope="col">Sesión</th><th scope="col">Señal</th><th scope="col">Acuerdo</th><th scope="col">Cifra mayor</th></tr></thead>
          <tbody>${flaggedRows}</tbody>
        </table></div>` : ""}
      </section>

      <p class="note">Leído automáticamente de las <a href="https://ayuntamientodegines.sedelectronica.es/transparency" rel="noopener">actas oficiales</a> (sección 1.5.2.2 de la sede). La «cifra mayor» es el importe más alto que cita el acuerdo: puede ser el precio, un presupuesto o una garantía, así que compruébalo en el acta. Los nombres de particulares no se muestran. <a href="/metodo#junta">Cómo se hace</a>.</p>`;
  return layout({
    title: "Junta de Gobierno Local",
    description: `Acuerdos de la Junta de Gobierno Local del ${I.ayuntamiento}: subvenciones, contratos, terrenos, premios, licencias y ayudas, con señales de alerta.`,
    canonical: `${origin}/junta-de-gobierno`,
    origin,
    active: "junta",
    ogImage: "pleno",
    body
  });
}

export function renderJuntaYear(origin: string, sessions: SesionJuntaPublicada[], year: string, known: (name: string) => string | null): string | null {
  const list = sessions.filter((s) => yearOf(s) === year).sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? ""));
  if (!list.length) return null;
  const rows = list
    .flatMap((s) =>
      s.puntos
        .filter(isAgreement)
        .map((p) => `<tr><td><a href="${sessionPath(s)}#${anchor(s, p)}">${shortDay(s.fecha)}</a></td><td>${esc(CATEGORIAS[p.categoria].nombre)}</td><td>${itemCell(p, known)}</td><td>${eur(p.importe)}</td></tr>`)
    )
    .join("");
  const scans = list.filter((s) => s.escaneada);
  const body = `
      <nav class="crumbs" aria-label="Ruta"><a href="/junta-de-gobierno">Junta de Gobierno</a> <span aria-hidden="true">›</span> ${year}</nav>
      <section class="intro">
        <h1>Junta de Gobierno en ${year}</h1>
        <p class="lede">${fmt(list.length)} sesiones${scans.length ? `, ${fmt(scans.length)} de ellas con el acta escaneada y todavía sin leer` : ""}. Pulsa en una cabecera para ordenar.</p>
      </section>
      <section class="panel">
        <div class="table-scroll" tabindex="0" role="region" aria-label="Acuerdos de ${year}"><table class="budget-table data-table junta-table">
          <thead><tr><th scope="col">Sesión</th><th scope="col">Tema</th><th scope="col">Acuerdo</th><th scope="col">Cifra mayor</th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>
        ${scans.length ? `<p class="note">Actas escaneadas: ${scans.map((s) => `<a href="${esc(s.enlace)}" rel="noopener noreferrer">${esc(day(s.fecha))}</a>`).join(", ")}.</p>` : ""}
      </section>`;
  return layout({
    title: `Junta de Gobierno en ${year}`,
    description: `Todos los acuerdos de la Junta de Gobierno Local del ${I.ayuntamiento} en ${year}.`,
    canonical: `${origin}/junta-de-gobierno/${year}`,
    origin,
    active: "junta",
    ogImage: "pleno",
    body
  });
}

// What was agreed, for search results: how many agreements and of what kind (by topic, never by
// name: the agreements may name private people).
function juntaDescription(s: SesionJuntaPublicada): string {
  const items = s.puntos.filter(isAgreement);
  const counts = new Map<string, number>();
  for (const p of items) counts.set(CATEGORIAS[p.categoria].nombre, (counts.get(CATEGORIAS[p.categoria].nombre) ?? 0) + 1);
  const kinds = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([name, n]) => `${name.toLowerCase()} (${n})`).join(", ");
  if (s.escaneada || !items.length) return `Acuerdos de la Junta de Gobierno Local del ${I.ayuntamiento} del ${day(s.fecha)}.`;
  return `Junta de Gobierno Local del ${I.ayuntamiento} del ${day(s.fecha)}: ${items.length} ${items.length === 1 ? "acuerdo" : "acuerdos"}${kinds ? `, entre ellos ${kinds}` : ""}.`;
}

// An item's anchor in its session page. The minutes can number two items alike ("2.-", "2.-",
// "3.-"): the second one is "p-2-2".
export function anchor(s: { puntos: { numero: string }[] }, p: { numero: string }): string {
  const same = s.puntos.filter((x) => x.numero === p.numero);
  const k = same.indexOf(p);
  return `p-${esc(p.numero)}${k > 0 ? `-${k + 1}` : ""}`;
}

export function renderJuntaSession(origin: string, s: SesionJuntaPublicada, known: (name: string) => string | null, agenda: OrdenJunta | null = null): string {
  const rows = s.puntos
    .map((p) =>
      // A heading over its sub-items: a row that names the group. An empty standing item: its
      // title and "nothing was brought".
      p.encabezado
        ? `<tr id="${anchor(s, p)}" class="junta-heading"><td>${esc(p.numero)}</td><td colspan="4"><strong>${esc(p.titulo)}</strong></td></tr>`
        : p.vacio
          ? `<tr id="${anchor(s, p)}" class="junta-empty"><td>${esc(p.numero)}</td><td colspan="4">${esc(p.titulo)} <span class="muted">· no se presentó ningún asunto</span></td></tr>`
          : `<tr id="${anchor(s, p)}"><td>${esc(p.numero)}</td><td>${itemCell(p, known)}</td><td>${esc(CATEGORIAS[p.categoria].nombre)}</td><td>${p.resultado ? RESULT[p.resultado] : "—"}${p.votacion ? `<br /><span class="muted">${esc(p.votacion.toLowerCase())}</span>` : ""}</td><td>${eur(p.importe)}</td></tr>`)
    .join("");
  const copy = copyPath(s);
  const present = s.asistentes.filter((a) => a.asiste).map((a) => a.nombre);
  const absent = s.asistentes.filter((a) => !a.asiste).map((a) => `${a.nombre}${a.motivo ? ` (${a.motivo})` : ""}`);
  const body = `
      <nav class="crumbs" aria-label="Ruta"><a href="/junta-de-gobierno">Junta de Gobierno</a> <span aria-hidden="true">›</span> ${s.fecha ? `<a href="/junta-de-gobierno/${s.fecha.slice(0, 4)}">${s.fecha.slice(0, 4)}</a> <span aria-hidden="true">›</span> ` : ""}${esc(day(s.fecha))}</nav>
      <section class="intro">
        <p class="eyebrow">Sesión ${esc(s.tipo ?? "")}${s.numero ? ` · ${esc(s.numero)}` : ""}</p>
        <h1>Junta de Gobierno del ${esc(day(s.fecha))}</h1>
        <p class="lede">${s.horario ? `De ${esc(s.horario.inicio)} a ${esc(s.horario.fin)}. ` : ""}${s.presidente ? `Presidida por ${esc(s.presidente)}. ` : ""}${present.length ? `Asistieron: ${esc(present.join(", "))}. ` : ""}${absent.length ? `No asistieron: ${esc(absent.join(", "))}.` : ""}</p>
        <div class="actions">
          <a class="button" href="${esc(s.enlace)}" rel="noopener noreferrer">Acta oficial</a>
          ${copy ? `<a class="button secondary" href="${esc(copy)}">Copia archivada</a>` : ""}
          ${agenda ? `<a class="button secondary" href="${esc(agenda.enlace)}" rel="noopener noreferrer">Orden del día</a>` : ""}
        </div>
        ${s.dniVisibles ? `<p class="note">El acta oficial muestra números de DNI completos, así que su copia no se sirve desde este sitio.</p>` : ""}
      </section>
      <section class="panel" aria-labelledby="js-puntos">
        <h2 id="js-puntos">Acuerdos</h2>
        ${s.escaneada ? "<p>El acta está escaneada (es una imagen) y todavía no se ha leído. Mientras tanto, consulta el acta oficial.</p>" : `<div class="table-scroll" tabindex="0" role="region" aria-label="Acuerdos"><table class="budget-table data-table junta-table">
          <thead><tr><th scope="col">Nº</th><th scope="col">Asunto</th><th scope="col">Tema</th><th scope="col">Resultado</th><th scope="col">Cifra mayor</th></tr></thead>
          <tbody>${rows}</tbody></table></div>`}
        <p class="note">Leído automáticamente del acta${s.ocr ? " (escaneada, leída con reconocimiento de texto)" : ""}; si algo no cuadra, el acta oficial es la referencia. Los nombres de particulares se sustituyen por [nombre].</p>
      </section>`;
  return layout({
    title: `Junta de Gobierno del ${day(s.fecha)}`,
    description: juntaDescription(s),
    canonical: `${origin}${sessionPath(s)}`,
    origin,
    active: "junta",
    ogImage: "pleno",
    ogType: "article",
    publishedIso: s.fecha,
    body
  });
}
