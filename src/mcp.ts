// /mcp: a public, read-only Model Context Protocol server (Streamable HTTP, stateless JSON), so
// anyone can connect their own AI assistant (Claude, ChatGPT, Cursor…) and ask questions about
// the council with the site's data. It runs no AI here: the assistant does the reasoning, this
// only answers its tool calls from the same data the pages use. Natural persons come by code,
// never by name (src/people.ts). GET /mcp in a browser shows how to connect (renderMcpPage).

import I from "@instancia/instancia";
import type { BudgetData } from "./budget";
import { buildCompanies, companyKey, majorContracts, majorPaid } from "./companies";
import type { FeedItem } from "./feeds";
import type { MinorContract } from "./fiestas";
import type { Norma, NormaTexto } from "./normativa";
import { esc, layout } from "./pages";
import type { SesionPublicada } from "./plenoSync";
import type { Kind, Results } from "./search";
import { licitaciones } from "./tenders";
import { AVISOS, INCOMPLETE_NOTE, INCOMPLETE_YEARS, tipoInferido, vatOf, type Checked } from "./contractChecks";
import { CATEGORIAS, isAgreement, SENALES, type Categoria, type Senal } from "./junta";
import type { SesionJuntaPublicada } from "./juntaSync";
import { isIndividualAid } from "./juntaPages";

export type McpDeps = {
  origin: string;
  search: (q: string, kind: Kind | undefined, limit: number) => Promise<Results>;
  contracts: () => Promise<MinorContract[]>;
  normas: () => Promise<Norma[]>;
  normaText: (id: string) => Promise<NormaTexto | null>;
  sessions: () => Promise<SesionPublicada[]>;
  feed: () => Promise<FeedItem[]>;
  junta: () => Promise<SesionJuntaPublicada[]>;
  budget: BudgetData;
};

const PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const MAX_TEXT = 90000; // characters per answer: enough for a long ordinance, not a whole year of notices

const INSTRUCTIONS = `Datos públicos del ${I.ayuntamiento} reunidos por un sitio ciudadano de transparencia: anuncios del tablón y del BOP, contratos menores y mayores, licitaciones, plenos (votaciones por grupo), acuerdos de la Junta de Gobierno Local (subvenciones, contratos, terrenos, premios, licencias, ayudas), normativa municipal con su texto por artículos y presupuestos y liquidaciones (2010 en adelante).
Reglas: responde con estos datos y enlaza siempre la fuente (campo url) para que se pueda comprobar. Un importe null significa que el anuncio oficial no lo publica (desde 2024 los anuncios de contratos menores no dicen el importe): no lo supongas ni lo cuentes como cero. Las personas físicas no se nombran: aparecen como «Adjudicatario XXXXX», un código fijo que agrupa todos sus contratos; no intentes averiguar quién es. Importes de contratos menores: importePublicado es la cifra del documento. Los anuncios de 2018–2020 dicen «IMPORTE» sin aclarar si incluye el IVA (ivaIncluido: null; cifras como 18.150 € = 15.000 € + 21 % hacen pensar que sí, pero el anuncio no lo dice): no lo des por hecho en ningún sentido. Los decretos dan precio, IVA y total (ivaIncluido: true, importeSinIva). Los límites legales (15.000 € servicios y suministros, 40.000 € obras) son sin IVA: compáralos solo con importeSinIva cuando se conoce. ${INCOMPLETE_NOTE} Un contrato publicado dos veces se cuenta una sola vez; «avisos» explica lo que los propios documentos contradicen. Empieza por «buscar» si no sabes dónde está algo.`;

type Tool = { name: string; title: string; description: string; inputSchema: Record<string, unknown>; run: (args: Record<string, unknown>, d: McpDeps) => Promise<unknown> };

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
// El año va como «anio»: los clientes MCP rechazan claves con «ñ». Se sigue aceptando «año».
const yearArg = (a: Record<string, unknown>) => str(a.anio) ?? str(a["año"]);
const num = (v: unknown, def: number, max: number) => Math.max(1, Math.min(max, Math.floor(typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : def)));
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const has = (hay: string | null | undefined, needle: string | undefined) => !needle || fold(hay ?? "").includes(fold(needle));
const yearOf = (c: MinorContract) => c.año ?? c.fecha?.slice(0, 4) ?? null;
const abs = (d: McpDeps, path: string) => new URL(path, d.origin).toString();

function contractOut(c: MinorContract, d: McpDeps) {
  const vat = vatOf(c);
  const tipo = c.tipoContrato ?? null;
  const inferido = tipoInferido(c);
  const avisos = (c as Checked).avisos;
  return {
    fechaAdjudicacion: c.fecha,
    año: yearOf(c),
    expediente: c.expediente,
    objeto: c.titulo,
    adjudicatario: c.adjudicatario,
    personaFisica: c.personaFisica ?? false,
    importePublicado: c.importe,
    ivaIncluido: vat.ivaIncluido,
    importeSinIva: vat.importeSinIva,
    importeConIva: vat.importeConIva,
    importeOrigen: vat.importeOrigen,
    tipoContrato: tipo,
    ...(inferido ? { tipoInferido: inferido, tipoInferidoDe: "título" } : {}),
    ...(avisos?.length ? { avisos: avisos.map((x) => AVISOS[x]) } : {}),
    areaQueLoPromueve: c.unidad,
    url: c.url,
    copia: abs(d, `/archivo/contratos/${c.id}.pdf`)
  };
}

const TOOLS: Tool[] = [
  {
    name: "buscar",
    title: "Buscar en todo",
    description: "Búsqueda de texto en anuncios (tablón y BOP), contratos, empresas, plenos y normativa. Úsala primero para localizar algo; devuelve título, fecha, extracto y enlace.",
    inputSchema: {
      type: "object",
      properties: {
        consulta: { type: "string", description: "Palabras a buscar, un n.º de expediente (1234/2024) o un CVE del BOP" },
        tipo: { type: "string", enum: ["anuncio", "contrato", "empresa", "pleno", "junta", "norma"], description: "Limitar a un tipo" },
        limite: { type: "integer", minimum: 1, maximum: 50, default: 15 }
      },
      required: ["consulta"]
    },
    run: async (a, d) => {
      const q = str(a.consulta);
      if (!q) throw new Error("Falta la consulta");
      const kind = (["anuncio", "contrato", "empresa", "pleno", "junta", "norma"] as const).find((k) => k === a.tipo);
      const r = await d.search(q, kind, num(a.limite, 15, 50));
      return { consulta: q, total: r.total, porTipo: r.counts, resultados: r.hits.map(({ score: _s, ...h }) => ({ ...h, url: abs(d, h.url) })) };
    }
  },
  {
    name: "contratos_menores",
    title: "Contratos menores",
    description: "Contratos menores adjudicados (2018 en adelante), filtrados por adjudicatario, año, fechas o texto del objeto. Devuelve el total, la suma de los importes publicados y la lista (más recientes primero).",
    inputSchema: {
      type: "object",
      properties: {
        adjudicatario: { type: "string", description: "Parte del nombre de la empresa, o un código «Adjudicatario XXXXX»" },
        anio: { type: "string", pattern: "^20\\d\\d$" },
        desde: { type: "string", description: "Fecha ISO (AAAA-MM-DD) mínima de adjudicación (la «FECHA DE ADJUDICACIÓN» que imprime el anuncio; los decretos sin fecha legible solo tienen año)" },
        hasta: { type: "string", description: "Fecha ISO máxima" },
        texto: { type: "string", description: "Palabras en el objeto del contrato o el área (p. ej. «feria», «colegio»)" },
        limite: { type: "integer", minimum: 1, maximum: 300, default: 50 }
      }
    },
    run: async (a, d) => {
      const who = str(a.adjudicatario);
      const key = who ? companyKey(who) : "";
      const list = (await d.contracts())
        .filter((c) => !who || (c.adjudicatario && (has(c.adjudicatario, who) || companyKey(c.adjudicatario).includes(key))))
        .filter((c) => !yearArg(a) || yearOf(c) === yearArg(a))
        .filter((c) => !str(a.desde) || (c.fecha ?? "") >= str(a.desde)!)
        .filter((c) => !str(a.hasta) || (c.fecha ?? "9999") <= str(a.hasta)!)
        .filter((c) => !str(a.texto) || has(`${c.titulo} ${c.unidad ?? ""}`, str(a.texto)))
        .sort((x, y) => (y.fecha ?? yearOf(y) ?? "").localeCompare(x.fecha ?? yearOf(x) ?? ""));
      const known = list.filter((c) => c.importe !== null);
      const limit = num(a.limite, 50, 300);
      return {
        total: list.length,
        conImporte: known.length,
        sumaImportesPublicados: Math.round(known.reduce((s, c) => s + c.importe!, 0) * 100) / 100,
        notaImportes: "Suma de las cifras tal como se publican: con IVA en los decretos; sin saber si lo incluyen en los anuncios de 2018–2020; desde 2024 no se publica el importe.",
        ...(!yearArg(a) || INCOMPLETE_YEARS.includes(yearArg(a)!) ? { datosIncompletos: INCOMPLETE_NOTE } : {}),
        mostrados: Math.min(limit, list.length),
        contratos: list.slice(0, limit).map((c) => contractOut(c, d))
      };
    }
  },
  {
    name: "empresas",
    title: "Ranking de empresas",
    description: "Empresas (y personas físicas por código) que más contratos menores reciben, en total o en un año, con número de contratos e importe publicado.",
    inputSchema: {
      type: "object",
      properties: {
        anio: { type: "string", pattern: "^20\\d\\d$" },
        orden: { type: "string", enum: ["importe", "contratos"], default: "importe" },
        limite: { type: "integer", minimum: 1, maximum: 200, default: 25 }
      }
    },
    run: async (a, d) => {
      const year = yearArg(a);
      const rows = buildCompanies(await d.contracts()).companies.map((c) => {
        const b = year ? c.byYear[year] : null;
        return { nombre: c.name, url: abs(d, `/empresas/${c.slug}`), contratos: year ? (b?.n ?? 0) : c.contracts.length, conImporte: year ? (b?.known ?? 0) : c.withAmount, importePublicado: Math.round((year ? (b?.amount ?? 0) : c.amount) * 100) / 100, contratosMayores: c.major.length };
      }).filter((r) => r.contratos > 0 || r.contratosMayores > 0);
      const by = a.orden === "contratos" ? "contratos" : "importePublicado";
      rows.sort((x, y) => y[by] - x[by] || y.contratos - x.contratos);
      return {
        año: year ?? "todos",
        total: rows.length,
        notaImportes: "importePublicado suma las cifras tal como se publican (ver las reglas sobre el IVA); desde 2024 los anuncios no dan importe.",
        ...(!year || INCOMPLETE_YEARS.includes(year) ? { datosIncompletos: INCOMPLETE_NOTE } : {}),
        empresas: rows.slice(0, num(a.limite, 25, 200))
      };
    }
  },
  {
    name: "empresa",
    title: "Ficha de una empresa",
    description: "Todo lo de una empresa o código de persona física: contratos menores por año, contratos mayores y licitaciones ganadas.",
    inputSchema: { type: "object", properties: { nombre: { type: "string", description: "Nombre (o parte) de la empresa, su slug de /empresas/… o un código «Adjudicatario XXXXX»" } }, required: ["nombre"] },
    run: async (a, d) => {
      const q = str(a.nombre);
      if (!q) throw new Error("Falta el nombre");
      const { companies } = buildCompanies(await d.contracts());
      const key = companyKey(q);
      const c = companies.find((x) => x.slug === q.toLowerCase() || companyKey(x.name) === key) ?? companies.find((x) => x.spellings.some((s) => companyKey(s).includes(key)));
      if (!c) {
        const near = companies.filter((x) => fold(x.name).includes(fold(q).split(/\s+/)[0] ?? "")).slice(0, 10).map((x) => x.name);
        return { encontrada: false, parecidas: near };
      }
      const wins = licitaciones.flatMap((l) => l.resultados.filter((r) => r.adjudicatario && companyKey(r.adjudicatario) === companyKey(c.name)).map((r) => ({ titulo: l.titulo, fecha: r.fecha, ofertas: r.ofertas, presupuesto: l.presupuesto, importeSinIva: r.importe, url: l.enlace })));
      return {
        encontrada: true,
        nombre: c.name,
        url: abs(d, `/empresas/${c.slug}`),
        escritaComo: c.name.startsWith("Adjudicatario ") ? undefined : c.spellings,
        contratosMenores: c.contracts.length,
        importePublicadoSinIva: Math.round(c.amount * 100) / 100,
        conImporte: c.withAmount,
        porAño: c.byYear,
        contratos: c.contracts.map((k) => contractOut(k, d)),
        contratosMayores: c.major.map((m) => ({ objeto: m.objeto, fecha: m.fecha, tipo: m.tipo, importeSinIva: m.importe, importeConIva: m.importeConIva, aPagar: majorPaid(m), nota: m.nota, url: m.enlace })),
        licitacionesGanadas: wins
      };
    }
  },
  {
    name: "contratos_mayores",
    title: "Contratos mayores",
    description: "Contratos mayores formalizados que publica la sede (obras, servicios, concesiones), con importe e IVA.",
    inputSchema: { type: "object", properties: { texto: { type: "string" }, anio: { type: "string", pattern: "^20\\d\\d$" } } },
    run: async (a) => ({
      contratos: majorContracts
        .filter((m) => has(`${m.objeto} ${m.adjudicatario ?? ""}`, str(a.texto)) && (!yearArg(a) || m.fecha.startsWith(yearArg(a)!)))
        .map((m) => ({ objeto: m.objeto, fecha: m.fecha, tipo: m.tipo, adjudicatario: m.personaFisica ? "persona física" : m.adjudicatario, importeSinIva: m.importe, importeConIva: m.importeConIva, periodo: m.periodo, nota: m.nota, url: m.enlace }))
    })
  },
  {
    name: "licitaciones",
    title: "Licitaciones",
    description: "Licitaciones del Ayuntamiento en la Plataforma de Contratación del Sector Público: abiertas, adjudicadas (ofertas recibidas, presupuesto, importe y adjudicatario) y otras.",
    inputSchema: { type: "object", properties: { texto: { type: "string" }, soloAbiertas: { type: "boolean", default: false } } },
    run: async (a) => {
      const now = new Date().toISOString().slice(0, 19);
      return {
        fuente: "Plataforma de Contratación del Sector Público",
        licitaciones: licitaciones
          .filter((l) => has(l.titulo, str(a.texto)) && (!a.soloAbiertas || (l.codigoEstado === "PUB" && (l.plazo ?? "") > now)))
          .map((l) => ({ titulo: l.titulo, expediente: l.expediente, estado: l.estado, tipo: l.tipo, procedimiento: l.procedimiento, presupuestoSinIva: l.presupuesto, presupuestoConIva: l.presupuestoConIva, plazo: l.plazo, url: l.enlace, resultados: l.resultados.map((r) => ({ lote: r.loteNombre, resultado: r.resultado, fecha: r.fecha, ofertas: r.ofertas, adjudicatario: r.personaFisica ? "persona física" : r.adjudicatario, importeSinIva: r.importe, importeConIva: r.importeConIva, tipoImporte: r.tipoImporte })) }))
      };
    }
  },
  {
    name: "plenos",
    title: "Plenos y votaciones",
    description: "Sesiones del Pleno con cada punto del orden del día, su resultado y el voto de cada grupo político (a favor, en contra, abstención), además de asistencia y ruegos y preguntas.",
    inputSchema: {
      type: "object",
      properties: {
        desde: { type: "string", description: "Fecha ISO mínima" },
        hasta: { type: "string", description: "Fecha ISO máxima" },
        texto: { type: "string", description: "Palabras en el título de un punto (solo devuelve esos puntos)" },
        grupo: { type: "string", description: "Solo los puntos en que votó este grupo (p. ej. «PSOE», «PP», «Adelante»)" },
        limite: { type: "integer", minimum: 1, maximum: 60, default: 12 }
      }
    },
    run: async (a, d) => {
      const text = str(a.texto);
      const group = str(a.grupo);
      const sessions = (await d.sessions())
        .filter((s) => (!str(a.desde) || (s.fecha ?? "") >= str(a.desde)!) && (!str(a.hasta) || (s.fecha ?? "9999") <= str(a.hasta)!))
        .sort((x, y) => (y.fecha ?? "").localeCompare(x.fecha ?? ""))
        .map((s) => ({
          fecha: s.fecha,
          tipo: s.tipo,
          url: abs(d, `/pleno/${s.id}`),
          acta: s.enlace,
          asistencia: s.asistencia,
          ausentes: s.ausentes,
          puntos: s.puntos
            .filter((p) => has(p.titulo, text) && (!group || [...p.aFavor, ...p.enContra, ...p.abstencion].some((v) => has(v.grupo, group))))
            .map((p) => ({ numero: p.numero, apartado: p.apartado, titulo: p.titulo, tipo: p.tipo, proponente: p.proponente, resultado: p.resultado, unanimidad: p.unanimidad, aFavor: p.aFavor, enContra: p.enContra, abstencion: p.abstencion, ...(p.votaciones ? { votaciones: p.votaciones } : {}) })),
          ruegosYPreguntas: text || group ? undefined : s.intervenciones.map((i) => ({ grupo: i.grupo, tipo: i.tipo, texto: i.texto }))
        }))
        .filter((s) => !(text || group) || s.puntos.length);
      return { total: sessions.length, sesiones: sessions.slice(0, num(a.limite, 12, 60)) };
    }
  },
  {
    name: "junta_de_gobierno",
    title: "Acuerdos de la Junta de Gobierno",
    description: "Acuerdos de la Junta de Gobierno Local (alcalde y tenientes de alcalde), 2019 en adelante: subvenciones pedidas y aceptadas, adjudicaciones, prórrogas y modificaciones de contratos, venta o cesión de terrenos, bases y premios, licencias de obra y actividad y ayudas sociales (solo importes). Filtra por texto, tema, año o señal. Sin filtros devuelve el resumen por año.",
    inputSchema: {
      type: "object",
      properties: {
        texto: { type: "string", description: "Palabras en el asunto, el acuerdo o las empresas, o un n.º de expediente" },
        tema: { type: "string", enum: Object.keys(CATEGORIAS) },
        anio: { type: "string", pattern: "^20\\d\\d$" },
        senal: { type: "string", enum: Object.keys(SENALES), description: "Solo acuerdos con esta señal (modificacion, extrajudicial, convalidacion, omision, reparo, prorroga)" },
        limite: { type: "integer", minimum: 1, maximum: 200, default: 40 }
      }
    },
    run: async (a, d) => {
      const sessions = await d.junta();
      const text = str(a.texto);
      const tema = str(a.tema) as Categoria | undefined;
      const senal = str(a.senal) as Senal | undefined;
      const year = yearArg(a);
      if (!text && !tema && !senal && !year) {
        const years: Record<string, { sesiones: number; escaneadasSinLeer: number; acuerdosPorTema: Record<string, number>; ayudasEmergenciaSocial: number }> = {};
        for (const s of sessions) {
          const y = s.fecha?.slice(0, 4);
          if (!y) continue;
          const b = (years[y] ??= { sesiones: 0, escaneadasSinLeer: 0, acuerdosPorTema: {}, ayudasEmergenciaSocial: 0 });
          b.sesiones += 1;
          if (s.escaneada) b.escaneadasSinLeer += 1;
          for (const p of s.puntos) {
            // Headings over sub-items and empty standing items are not agreements.
            if (p.encabezado || p.vacio) continue;
            b.acuerdosPorTema[p.categoria] = (b.acuerdosPorTema[p.categoria] ?? 0) + 1;
            if (isIndividualAid(p) && p.importe) b.ayudasEmergenciaSocial = Math.round(b.ayudasEmergenciaSocial + p.importe);
          }
        }
        return { url: abs(d, "/junta-de-gobierno"), temas: Object.fromEntries(Object.entries(CATEGORIAS).map(([k, v]) => [k, v.info])), señales: Object.fromEntries(Object.entries(SENALES).map(([k, v]) => [k, v.info])), porAño: years };
      }
      const ref = text?.match(/^(\d{1,6})\s*\/\s*(20\d\d)$/);
      const hits = sessions
        .filter((s) => !year || s.fecha?.startsWith(year))
        .flatMap((s) => s.puntos.map((p) => ({ s, p })))
        .filter(({ p }) => isAgreement(p) || (tema === "tramite" && p.categoria === "tramite"))
        .filter(({ p }) => !tema || p.categoria === tema)
        .filter(({ p }) => !senal || p.senales.includes(senal))
        .filter(({ p }) => !text || (ref ? p.expedientes.includes(`${Number(ref[1])}/${ref[2]}`) : has(`${p.titulo} ${p.acuerdo ?? ""} ${p.empresas.join(" ")} ${(p.detalles ?? []).map((x) => x.texto).join(" ")}`, text)))
        .sort((x, y) => (y.s.fecha ?? "").localeCompare(x.s.fecha ?? ""));
      return {
        total: hits.length,
        nota: "importe = la cifra más alta que cita el acuerdo (precio, presupuesto o garantía): compruébalo en el acta. Las actas escaneadas aún sin leer no aparecen.",
        acuerdos: hits.slice(0, num(a.limite, 40, 200)).map(({ s, p }) => ({
          fecha: s.fecha,
          tema: CATEGORIAS[p.categoria].nombre,
          asunto: p.titulo,
          expedientes: p.expedientes,
          resultado: p.resultado,
          importe: p.importe,
          fase: p.fase,
          empresas: p.empresas,
          señales: p.senales.map((x) => SENALES[x].nombre),
          acuerdo: p.acuerdo,
          detalles: p.detalles,
          url: abs(d, `/junta-de-gobierno/${s.id}#p-${p.numero}`),
          acta: s.enlace
        }))
      };
    }
  },
  {
    name: "normativa",
    title: "Lista de normativa",
    description: "Ordenanzas, reglamentos, bases y estatutos municipales en vigor o en tramitación, con su slug para leer el texto con «norma».",
    inputSchema: { type: "object", properties: { texto: { type: "string", description: "Palabras en el título (p. ej. «IBI», «terrazas», «ruidos»)" } } },
    run: async (a, d) => ({
      normas: (await d.normas()).filter((n) => has(`${n.titulo} ${n.tituloSede}`, str(a.texto))).map((n) => ({ slug: n.slug, titulo: n.titulo, tipo: n.tipo, estado: n.estado, boletin: n.boletin, articulos: n.articulos, url: abs(d, `/normativa/${n.slug}`), oficial: n.enlace }))
    })
  },
  {
    name: "norma",
    title: "Texto de una norma",
    description: "Texto de una ordenanza o reglamento por artículos. Sin «articulo» devuelve el índice y el texto completo (recortado si es muy largo); con él, solo ese artículo o disposición.",
    inputSchema: {
      type: "object",
      properties: { slug: { type: "string", description: "El slug que da «normativa»" }, articulo: { type: "string", description: "«12», «Artículo 12», «disposición final primera»…" } },
      required: ["slug"]
    },
    run: async (a, d) => {
      const slug = str(a.slug)?.replace(/^.*\/normativa\//, "");
      const n = (await d.normas()).find((x) => x.slug === slug || x.id === slug);
      if (!n) throw new Error("No existe esa norma: usa la herramienta «normativa» para ver los slugs");
      const t = await d.normaText(n.id);
      const head = { titulo: n.titulo, tipo: n.tipo, estado: n.estado, boletin: n.boletin, url: abs(d, `/normativa/${n.slug}`), oficial: n.enlace, aviso: n.lectura.aviso };
      if (!t) return { ...head, texto: null, nota: "El texto todavía no se ha leído; consulta el documento oficial." };
      const want = str(a.articulo);
      const blocks = t.bloques.map((b) => ({ etiqueta: b.etiqueta, titulo: b.titulo, url: abs(d, `/normativa/${n.slug}#${b.ancla}`), texto: b.parrafos.join("\n") }));
      if (want) {
        const w = fold(/^\d/.test(want) ? `articulo ${want}` : want).replace(/[.º]/g, "").trim();
        const hit = blocks.filter((b) => fold(b.etiqueta).replace(/[.º]/g, "").trim() === w || fold(`${b.etiqueta} ${b.titulo ?? ""}`).includes(w));
        return { ...head, bloques: hit.length ? hit : [], nota: hit.length ? undefined : "No hay ningún bloque con ese nombre", indice: hit.length ? undefined : blocks.map((b) => b.etiqueta) };
      }
      let size = 0;
      const out = [];
      for (const b of blocks) {
        size += b.texto.length;
        if (size > MAX_TEXT) break;
        out.push(b);
      }
      return { ...head, indice: blocks.map((b) => `${b.etiqueta}${b.titulo ? `. ${b.titulo}` : ""}`), bloques: out, recortado: out.length < blocks.length ? `Faltan ${blocks.length - out.length} bloques: pídelos con «articulo»` : undefined };
    }
  },
  {
    name: "novedades",
    title: "Novedades",
    description: "Lo último publicado: anuncios del tablón, del BOP y contratos menores de los últimos días, más recientes primero.",
    inputSchema: {
      type: "object",
      properties: { dias: { type: "integer", minimum: 1, maximum: 90, default: 7 }, fuente: { type: "string", enum: ["tablon", "bop", "contrato"] }, limite: { type: "integer", minimum: 1, maximum: 200, default: 60 } }
    },
    run: async (a, d) => {
      const since = new Date(Date.now() - num(a.dias, 7, 90) * 86400000).toISOString();
      const items = (await d.feed()).filter((i) => i.date >= since && (!a.fuente || i.source === a.fuente)).sort((x, y) => y.date.localeCompare(x.date));
      return { total: items.length, novedades: items.slice(0, num(a.limite, 60, 200)).map((i) => ({ fecha: i.date, fuente: i.source, titulo: i.title, resumen: i.summary, procedimiento: i.procedimiento, url: i.url, original: i.original })) };
    }
  },
  {
    name: "presupuesto",
    title: "Presupuesto y liquidación",
    description: "Presupuesto aprobado y liquidación (lo gastado de verdad) de un año: totales, gasto por política (deportes, fiestas, seguridad…) y por capítulo, ingresos por capítulo y comparación por habitante con municipios parecidos. Fuente: Ministerio de Hacienda (CONPREL).",
    inputSchema: { type: "object", properties: { anio: { type: "string", pattern: "^20\\d\\d$", description: "Sin año: lista de años disponibles" } } },
    run: async (a, d) => {
      const b = d.budget;
      const year = yearArg(a);
      if (!year || !b.años[year]) return { años: Object.entries(b.años).map(([y, v]) => ({ año: y, presupuesto: v.presupuesto?.total ?? null, liquidacion: v.liquidacion?.total ?? null })), fuente: b.fuente };
      const y = b.años[year];
      const named = (m: Record<string, number> | undefined, names: Record<string, string>) => (m ? Object.fromEntries(Object.entries(m).map(([k, v]) => [`${k} ${names[k] ?? ""}`.trim(), Math.round(v)])) : undefined);
      const part = (s: NonNullable<typeof y.presupuesto> | NonNullable<typeof y.liquidacion>) => ({
        estado: s.estado,
        totalGasto: Math.round(s.total),
        gastoPorPolitica: named(s.politicas, b.programas),
        gastoPorHabitantePorPolitica: s.comparacion?.politicasPorHabitante,
        municipiosComparados: s.comparacion?.municipios,
        fiestas: s.fiestas
      });
      return {
        año: year,
        poblacion: y.poblacion,
        url: abs(d, `/presupuesto/${year}`),
        presupuesto: y.presupuesto ? { ...part(y.presupuesto), gastoPorCapitulo: named(y.presupuesto.gastos, b.capitulosGasto), ingresosPorCapitulo: named(y.presupuesto.ingresos, b.capitulosIngreso) } : null,
        liquidacion: y.liquidacion
          ? {
              ...part(y.liquidacion),
              gastoPorCapitulo: Object.fromEntries(Object.entries(y.liquidacion.gastos).map(([k, v]) => [`${k} ${b.capitulosGasto[k] ?? ""}`.trim(), v])),
              ingresosPorCapitulo: Object.fromEntries(Object.entries(y.liquidacion.ingresos).map(([k, v]) => [`${k} ${b.capitulosIngreso[k] ?? ""}`.trim(), v])),
              remanente: y.liquidacion.remanente,
              ...(y.liquidacion.origen ? { origen: `No está en los datos del Ministerio: cuentas entregadas por el Ayuntamiento (expediente ${y.liquidacion.origen.entrega})` } : {})
            }
          : null,
        fuente: b.fuente
      };
    }
  }
];

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type, accept, mcp-protocol-version, mcp-session-id, authorization",
  "access-control-expose-headers": "mcp-session-id"
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...CORS } });
const rpcError = (id: Rpc["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

async function answer(msg: Rpc, d: McpDeps): Promise<unknown | null> {
  const { id, method, params } = msg;
  if (method === undefined) return null; // a response from the client: nothing to do
  if (id === undefined || id === null) return null; // notifications (initialized, cancelled…)
  switch (method) {
    case "initialize": {
      const asked = typeof params?.protocolVersion === "string" ? params.protocolVersion : PROTOCOLS[0];
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: `transparencia-${I.slug ?? "municipio"}`, title: `Transparencia ${I.municipio}`, version: "1.0.0", websiteUrl: d.origin },
          instructions: INSTRUCTIONS
        }
      };
    }
    case "ping":
      return { jsonrpc: "2.0", id, result: {} };
    case "tools/list":
      return { jsonrpc: "2.0", id, result: { tools: TOOLS.map(({ run: _r, ...t }) => ({ ...t, annotations: { readOnlyHint: true, openWorldHint: false, idempotentHint: true } })) } };
    case "tools/call": {
      const tool = TOOLS.find((t) => t.name === params?.name);
      if (!tool) return rpcError(id, -32602, `Herramienta desconocida: ${String(params?.name)}`);
      try {
        const data = await tool.run((params?.arguments as Record<string, unknown>) ?? {}, d);
        let text = JSON.stringify(data);
        if (text.length > MAX_TEXT * 1.5) text = `${text.slice(0, MAX_TEXT * 1.5)}… [respuesta recortada: usa filtros o un límite menor]`;
        return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text }] } };
      } catch (e) {
        return { jsonrpc: "2.0", id, result: { isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] } };
      }
    }
    case "resources/list":
      return { jsonrpc: "2.0", id, result: { resources: [] } };
    case "prompts/list":
      return { jsonrpc: "2.0", id, result: { prompts: [] } };
    default:
      return rpcError(id, -32601, `Método no disponible: ${method}`);
  }
}

export async function handleMcp(request: Request, d: McpDeps): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method === "DELETE") return new Response(null, { status: 405, headers: CORS });
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { allow: "POST, OPTIONS", ...CORS } });
  let body: Rpc | Rpc[];
  try {
    body = await request.json();
  } catch {
    return json(rpcError(null, -32700, "JSON no válido"), 400);
  }
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => answer(m, d)))).filter(Boolean);
    return out.length ? json(out) : new Response(null, { status: 202, headers: CORS });
  }
  const out = await answer(body, d);
  return out ? json(out) : new Response(null, { status: 202, headers: CORS });
}

export function renderMcpPage(origin: string): string {
  const url = `${origin}/mcp`;
  const code = (s: string) => `<pre class="code"><code>${esc(s)}</code></pre>`;
  const body = `
      <section class="intro">
        <p class="eyebrow">Datos abiertos</p>
        <h1>Pregunta a tu IA por el ${esc(I.ayuntamiento)}</h1>
        <p class="lede">Conecta tu asistente de inteligencia artificial (Claude, ChatGPT, Cursor, VS Code…) a los datos de este sitio y hazle preguntas en lenguaje normal: «¿cuánto se ha gastado en la feria cada año?», «¿qué votó cada grupo sobre la ordenanza de terrazas?», «¿qué empresas han ganado más contratos menores desde 2022?». Tu IA consulta los datos, y te responde con enlaces a los documentos oficiales.</p>
        <p>Es un servidor <a href="https://modelcontextprotocol.io/" rel="noopener">MCP</a> (Model Context Protocol) público, gratuito, de solo lectura y sin registro. La dirección es:</p>
        ${code(url)}
      </section>

      <section class="panel" aria-labelledby="mcp-claude">
        <h2 id="mcp-claude">Claude (claude.ai, escritorio y móvil)</h2>
        <ol>
          <li>Abre <a href="https://claude.ai/settings/connectors" rel="noopener">Ajustes › Conectores</a> y pulsa <strong>Añadir conector personalizado</strong>.</li>
          <li>Nombre: <strong>Transparencia ${esc(I.municipio)}</strong>. URL: <code>${esc(url)}</code>. No hace falta nada más.</li>
          <li>En una conversación, activa el conector en el menú de herramientas y pregunta.</li>
        </ol>
        <p class="note">En los planes de empresa, quien administra la organización tiene que añadirlo antes.</p>
      </section>

      <section class="panel" aria-labelledby="mcp-chatgpt">
        <h2 id="mcp-chatgpt">ChatGPT</h2>
        <ol>
          <li>En <strong>Ajustes › Aplicaciones y conectores › Ajustes avanzados</strong>, activa el <strong>modo desarrollador</strong>.</li>
          <li>Vuelve a <strong>Aplicaciones y conectores</strong>, pulsa <strong>Crear</strong> y pega la URL <code>${esc(url)}</code>, sin autenticación.</li>
          <li>En el chat, elige el conector en el menú «+» y pregunta.</li>
        </ol>
      </section>

      <section class="panel" aria-labelledby="mcp-dev">
        <h2 id="mcp-dev">Claude Code, Cursor, VS Code y otros</h2>
        <p>Claude Code:</p>
        ${code(`claude mcp add --transport http transparencia-${I.slug ?? "municipio"} ${url}`)}
        <p>Cursor (<code>~/.cursor/mcp.json</code>), VS Code (<code>.vscode/mcp.json</code>, con <code>"servers"</code> en lugar de <code>"mcpServers"</code>) y la mayoría de clientes:</p>
        ${code(JSON.stringify({ mcpServers: { [`transparencia-${I.slug ?? "municipio"}`]: { type: "http", url } } }, null, 2))}
        <p>Clientes que solo hablan por stdio (Claude Desktop con un archivo de configuración, por ejemplo) pueden usar <code>npx mcp-remote ${esc(url)}</code>.</p>
      </section>

      <section class="panel" aria-labelledby="mcp-tools">
        <h2 id="mcp-tools">Qué puede consultar</h2>
        <dl class="method-list">
          ${TOOLS.map((t) => `<div><dt><code>${esc(t.name)}</code> · ${esc(t.title)}</dt><dd>${esc(t.description)}</dd></div>`).join("")}
        </dl>
      </section>

      <section class="panel" aria-labelledby="mcp-ojo">
        <h2 id="mcp-ojo">Ten en cuenta</h2>
        <ul>
          <li>La IA puede equivocarse al resumir o al sumar. Comprueba lo importante en el enlace oficial que te dé.</li>
          <li>Los datos son los mismos de este sitio, y tienen sus mismos límites: por ejemplo, desde 2024 los anuncios de contratos menores no publican el importe. Lo explicamos en <a href="/metodo">el método</a>.</li>
          <li>Las personas físicas que reciben contratos no se nombran: aparecen con un código fijo.</li>
          <li>Este servidor no usa inteligencia artificial ni guarda tus preguntas. Tu pregunta la procesa la IA que elijas, con sus propias condiciones.</li>
        </ul>
      </section>`;
  return layout({
    title: "Conecta tu IA (MCP)",
    description: `Conecta Claude, ChatGPT u otro asistente a los datos públicos del ${I.ayuntamiento} con un servidor MCP abierto y gratuito.`,
    canonical: url,
    origin,
    active: "datos",
    body
  });
}
