// /dijeron-hicieron: what the council said in its own newspaper and magazines, next to what the
// records show it did (src/afirmaciones.ts, src/afirmacionesCruce.ts). Only claims the operator
// has reviewed are public; /admin/dijeron is where they are reviewed.

import I from "@instancia/instancia";
import { type Afirmacion, type EstadoAfirmaciones, fechaIso, type TipoAfirmacion } from "./afirmaciones";
import { type Candidato, type CruceGuardado, type Hecho, type Veredicto, VEREDICTOS, veredicto } from "./afirmacionesCruce";
import { esc, layout, tile } from "./pages";
import { actionBar, type Estado, type Filter, PAGE_SIZE, type Query, reviewPage, searchMatch } from "./reviewShell";
import { TEMAS } from "./plenoTemas";
import type { Publicacion } from "./prensa";

export type Revision = {
  estado: "publicada" | "descartada";
  // The records the operator confirmed, replacing the model's choice (absent: the model's stands).
  confirmados?: string[];
  nota?: string;
  fecha: string;
};
export type Revisiones = Record<string, Revision>;

export async function loadRevisiones(kv: KVNamespace): Promise<Revisiones> {
  return (await kv.get<Revisiones>("afirmaciones-revision", "json")) ?? {};
}

export type Vista = {
  afirmacion: Afirmacion;
  pub: Publicacion;
  fecha: string;
  candidatos: (Hecho & { puntos: number; mismoImporte: Candidato["importe"]; confirmado: boolean })[];
  confirmados: Hecho[];
  veredicto: Veredicto;
  verificada: boolean; // the model (or the operator) has looked at the candidates
  revision?: Revision;
};

/** Every claim with its issue, its candidates, the records confirmed and its verdict. */
export function vistas(estado: EstadoAfirmaciones, cruce: CruceGuardado, revisiones: Revisiones, pubs: Publicacion[], hechos: Hecho[], hoy: string): Vista[] {
  const pubById = new Map(pubs.map((p) => [p.id, p]));
  const byId = new Map(hechos.map((h) => [h.id, h]));
  const out: Vista[] = [];
  for (const lectura of Object.values(estado.publicaciones)) {
    for (const a of lectura.afirmaciones) {
      const pub = pubById.get(a.pub);
      if (!pub) continue;
      const c = cruce.afirmaciones[a.id];
      const revision = revisiones[a.id];
      const chosen = new Set(revision?.confirmados ?? c?.confirmados ?? []);
      const candidatos = (c?.candidatos ?? []).flatMap((k) => {
        const h = byId.get(k.id);
        return h ? [{ ...h, puntos: k.puntos, mismoImporte: k.importe, confirmado: chosen.has(k.id) }] : [];
      });
      // A record the operator confirmed that is no longer among the candidates still counts.
      const confirmados = [...chosen].map((id) => byId.get(id)).filter((h): h is Hecho => Boolean(h));
      const fecha = fechaIso(pub);
      out.push({
        afirmacion: a,
        pub,
        fecha,
        candidatos,
        confirmados,
        veredicto: veredicto(a, fecha, confirmados, cruce.cobertura, hoy),
        verificada: Boolean(revision?.confirmados) || (c?.confirmados ?? null) !== null,
        revision
      });
    }
  }
  return out.sort((x, y) => y.fecha.localeCompare(x.fecha) || x.afirmacion.pagina - y.afirmacion.pagina);
}

const TIPOS: Record<TipoAfirmacion, string> = { hecho: "Dice que está hecho", en_curso: "Dice que está en marcha", anuncio: "Anuncia" };
const TONO: Record<Veredicto, string> = { con_rastro: "ok", cifra_distinta: "warn", en_plazo: "neutral", sin_rastro: "danger", sin_datos: "neutral" };
const eur = (n: number) => `${n.toLocaleString("es-ES", { maximumFractionDigits: 0 })} €`;
const dmy = (iso: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const numero = (p: Publicacion) => `${p.tipo}${p.mes ? `, ${MESES[p.mes - 1]} de ${p.año}` : p.año ? ` ${p.año}` : ""}`;

function hechoItem(h: Hecho, extra = ""): string {
  const external = /^https?:/.test(h.url);
  return `<li><a href="${esc(h.url)}"${external ? ' rel="noopener"' : ""}>${esc(h.titulo.length > 180 ? `${h.titulo.slice(0, 179)}…` : h.titulo)}</a> <span class="muted">· ${esc(h.fuente)}${h.fecha ? ` · ${dmy(h.fecha)}` : ""}${h.importe !== null ? ` · ${eur(h.importe)}` : ""}</span>${extra}</li>`;
}

/** One claim: what was said (with the passage and a link to that page of the issue) and what the records show. */
function tarjeta(v: Vista, admin: boolean): string {
  const a = v.afirmacion;
  const facts = [
    a.importe !== null ? `Importe: ${eur(a.importe)}${a.iva === "sin" ? " + IVA" : a.iva === "con" ? " (IVA incluido)" : ""}` : "",
    a.plazo ? `Plazo: ${a.plazo}` : "",
    a.financiacion ? `Lo paga: ${a.financiacion}` : "",
    a.lugar ? `Dónde: ${a.lugar}` : ""
  ].filter(Boolean);
  const v0 = VEREDICTOS[v.veredicto];
  const copy = `/archivo/prensa/${esc(v.pub.id)}.pdf#page=${a.pagina}`;
  const records = v.confirmados.length ? `<ul class="dh-hechos">${v.confirmados.map((h) => hechoItem(h)).join("")}</ul>` : "";
  const candidates = admin
    ? `<fieldset class="dh-candidatos"><legend>Candidatos (marcados: los que son de esta actuación)</legend>${
        v.candidatos.length
          ? v.candidatos.map((c) => `<label><input type="checkbox" name="c" value="${esc(c.id)}"${c.confirmado ? " checked" : ""} /> <span class="muted">${c.puntos}${c.mismoImporte === "igual" ? " · importe igual" : c.mismoImporte === "distinto" ? " · importe distinto" : ""}</span> ${hechoItem(c).replace(/^<li>|<\/li>$/g, "")}</label>`).join("")
          : '<p class="muted">Ninguno.</p>'
      }</fieldset>
      ${actionBar({ estado: v.revision?.estado ?? null, fecha: v.revision?.fecha ?? null, nota: v.revision?.nota ?? "", extra: v.verificada ? "" : ' <span class="tag tag-pending">sin verificar por la IA</span>' })}`
    : "";
  return `<article class="panel dh-card${admin ? " rv-card" : ""}"${admin ? ` data-id="${esc(a.id)}" data-open="${copy}" tabindex="-1"` : ` id="${esc(a.id.replace(/[^a-z0-9-]/gi, "-"))}"`}>
      <p class="dh-meta"><span class="chip chip-tablon">${esc(TIPOS[a.tipo])}</span> <span class="muted">${esc(TEMAS[a.tema])} · <a href="${copy}">${esc(numero(v.pub))}, página ${a.pagina}</a></span></p>
      <h3>${esc(a.que)}</h3>
      <blockquote class="dh-cita">«${esc(a.cita)}»</blockquote>
      ${facts.length ? `<p class="muted">${facts.map(esc).join(" · ")}</p>` : ""}
      <p class="dh-veredicto"><span class="dh-badge is-${TONO[v.veredicto]}">${esc(v0.nombre)}</span> ${esc(v0.info)}</p>
      ${records}
      ${v.revision?.nota ? `<p class="note"><strong>Nota:</strong> ${esc(v.revision.nota)}</p>` : ""}
      ${candidates}
    </article>`;
}

const ORDEN: Veredicto[] = ["con_rastro", "cifra_distinta", "sin_rastro", "en_plazo", "sin_datos"];

export function renderDijeronPage(origin: string, todas: Vista[], cobertura: string | null): string {
  const list = todas.filter((v) => v.revision?.estado === "publicada");
  const count = (k: Veredicto) => list.filter((v) => v.veredicto === k).length;
  const issues = [...new Set(list.map((v) => v.pub.id))];
  const body = `
      <section class="intro">
        <p class="eyebrow">${esc(I.ayuntamiento)} · lo que dijo y lo que hizo</p>
        <h1>Lo que dijeron y lo que hicieron</h1>
        <p class="lede">El Ayuntamiento cuenta en su <a href="/prensa">periódico y su revista</a> las obras, compras y proyectos que hace o que va a hacer. Aquí se pone cada una de esas afirmaciones junto a los documentos oficiales que deja: contratos, licitaciones y acuerdos de la Junta de Gobierno y del Pleno.</p>
        <p>«Sin rastro» no quiere decir que algo no se hiciera: puede estar en documentos que esta web no lee. Las cifras del periódico a veces son aproximadas («más de 40.000 €»).</p>
        <div class="tiles">
          ${tile(String(list.length), list.length === 1 ? "afirmación revisada" : "afirmaciones revisadas", undefined, issues.length ? `de ${issues.length} ${issues.length === 1 ? "número" : "números"}` : undefined)}
          ${ORDEN.filter((k) => k !== "sin_datos").map((k) => tile(String(count(k)), VEREDICTOS[k].nombre.toLowerCase())).join("")}
        </div>
      </section>
      ${
        list.length
          ? issues
              .map((id) => {
                const own = list.filter((v) => v.pub.id === id);
                return `<section class="dh-numero" aria-labelledby="n-${esc(id)}"><h2 id="n-${esc(id)}">${esc(numero(own[0].pub))}</h2>${own.map((v) => tarjeta(v, false)).join("")}</section>`;
              })
              .join("")
          : `<section class="panel"><p>Todavía no hay afirmaciones revisadas. Se leen los números del periódico poco a poco, del más reciente al más antiguo, y cada afirmación se revisa a mano antes de publicarse.</p></section>`
      }
      <section class="panel" aria-labelledby="dh-metodo">
        <h2 id="dh-metodo">Cómo se hace</h2>
        <ul class="method">
          <li><strong>Lo que dijeron.</strong> Un modelo de IA lee el texto de cada número y anota lo que el Ayuntamiento dice que ha hecho, está haciendo o hará y que deja rastro en documentos oficiales. Cada afirmación lleva el fragmento que la dice, con enlace a esa página; si el fragmento no está en la página, se descarta. No se anota nada sobre personas particulares.</li>
          <li><strong>Lo que hicieron.</strong> Se buscan documentos de esa actuación entre los contratos menores y mayores, las licitaciones, los acuerdos de la Junta de Gobierno y del Pleno y los anuncios del tablón y del BOP, por sus palabras, el lugar, las fechas y el importe. El modelo dice cuáles son de esa misma actuación.</li>
          <li><strong>Revisión.</strong> Una persona revisa cada afirmación y sus documentos antes de publicarla, y puede corregir la elección del modelo o añadir una nota.</li>
          <li><strong>Límites.</strong> ${cobertura ? `Los documentos que lee esta web empiezan en ${cobertura.slice(0, 4)}: lo anterior queda «sin datos».` : ""} Los contratos menores de 2021 a 2023 están incompletos. Muchas obras pequeñas se pagan sin contrato publicado. Un anuncio de hace menos de un año está «todavía en plazo».</li>
        </ul>
      </section>`;
  return layout({
    title: "Lo que dijeron y lo que hicieron",
    description: `Lo que el ${I.ayuntamiento} contó en su periódico, junto a los contratos y acuerdos que lo respaldan o no.`,
    canonical: `${origin}/dijeron-hicieron`,
    origin,
    active: "prensa",
    body
  });
}

// ---------------------------------------------------------------------------------------------
// Review (/admin/dijeron): the claims of one state, filtered and paged (src/reviewShell.ts).

export const DIJERON_FILTROS = ["numero", "tema", "veredicto", "tipo"];

export function dijeronPendientes(todas: Vista[]): number {
  return todas.filter((v) => !v.revision).length;
}

export function renderDijeronAdmin(todas: Vista[], q: Query, otherQueues: { href: string; label: string; pending: number | null }[]): string {
  const estadoDe = (v: Vista): Estado => (!v.revision ? "pendientes" : v.revision.estado === "publicada" ? "publicadas" : "descartadas");
  const counts = { pendientes: 0, publicadas: 0, descartadas: 0 } as Record<Estado, number>;
  for (const v of todas) counts[estadoDe(v)]++;
  const inState = todas.filter((v) => estadoDe(v) === q.ver);
  const keyOf: Record<string, (v: Vista) => [string, string]> = {
    numero: (v) => [v.pub.id, numero(v.pub)],
    tema: (v) => [v.afirmacion.tema, TEMAS[v.afirmacion.tema] ?? v.afirmacion.tema],
    veredicto: (v) => [v.veredicto, VEREDICTOS[v.veredicto].nombre],
    tipo: (v) => [v.afirmacion.tipo, TIPOS[v.afirmacion.tipo]]
  };
  const labels: Record<string, string> = { numero: "Número", tema: "Tema", veredicto: "Resultado", tipo: "Tipo" };
  const filters: Filter[] = DIJERON_FILTROS.map((name) => {
    const seen = new Map<string, [string, number]>();
    for (const v of inState) {
      const [k, l] = keyOf[name](v);
      seen.set(k, [l, (seen.get(k)?.[1] ?? 0) + 1]);
    }
    const options = [...seen].map(([k, [l, n]]) => [k, l, n] as [string, string, number]);
    // Issues keep the newest first (the order they come in); the rest go by label.
    if (name !== "numero") options.sort((a, b) => a[1].localeCompare(b[1], "es"));
    return { name, label: labels[name], options };
  });
  let shown = inState.filter(
    (v) =>
      DIJERON_FILTROS.every((f) => !q.filtros[f] || keyOf[f](v)[0] === q.filtros[f]) &&
      (!q.q || searchMatch(q.q, [v.afirmacion.que, v.afirmacion.cita, v.afirmacion.lugar ?? "", v.afirmacion.financiacion ?? "", ...v.candidatos.map((c) => c.titulo)].join(" ")))
  );
  if (q.orden === "antiguas") shown = [...shown].reverse();
  else if (q.orden === "candidatos") shown = [...shown].sort((a, b) => b.candidatos.length - a.candidatos.length);
  else if (q.orden === "sin-candidatos") shown = [...shown].sort((a, b) => a.candidatos.length - b.candidatos.length);
  const page = shown.slice((q.pagina - 1) * PAGE_SIZE, q.pagina * PAGE_SIZE);
  return reviewPage({
    base: "/admin/dijeron",
    title: "Lo que dijeron",
    publicUrl: "/dijeron-hicieron",
    help: "Marca los documentos que son de esa misma actuación y publica la afirmación, o descártala si la IA la entendió mal o no es comprobable. Solo lo publicado aparece en la página pública.",
    counts,
    query: q,
    filters,
    orders: [["", "Más recientes"], ["antiguas", "Más antiguas"], ["candidatos", "Más candidatos"], ["sin-candidatos", "Menos candidatos"]],
    total: shown.length,
    cards: page.map((v) => tarjeta(v, true)),
    otherQueues
  });
}
