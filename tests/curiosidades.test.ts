import { test } from "node:test";
import assert from "node:assert/strict";
import { readQuery } from "../src/reviewShell";
import { candidatas, cita, externa, mensajeAviso, novedades, palabras, publicada, renderCuriosidadesAdmin, renderCuriosidadesPage, TEMA_SENALES, type Curiosidad } from "../src/curiosidades";
import type { MajorContract } from "../src/companies";
import type { MinorContract } from "../src/fiestas";
import type { SesionJunta } from "../src/junta";

// Real lines: minor contract d6ef9f72 (the sweets), the annex of major contract fe1c9126 as
// RapidOCR reads it, and notes of the curated major-contracts list.
const minor = (o: Partial<MinorContract>): MinorContract => ({ id: "x", expediente: null, titulo: "", unidad: null, adjudicatario: null, importe: null, fecha: "2026-08-19", url: "https://sede/x", ...o });
const sweets = minor({ id: "d6ef9f72", titulo: "Adquirir golosinas para actividades deportivas organizadas por la de la Delegación de Deportes", adjudicatario: "GOLOSINAS RAMIREZ S.L.U", tramitacion: "Emergencia", duracion: "1 año" });
const none = { contratos: [], junta: [], anuncios: [], mayores: [], externas: [] };

test("the words of the shared list, accents and case aside", () => {
  assert.deepEqual(palabras("Adquirir golosinas").temas, ["Dulces, comida y bebida"]);
  assert.deepEqual(palabras("JAMÓN IBÉRICO").temas, ["Dulces, comida y bebida"]);
  assert.ok(palabras("una mesa antigua de roble, estilo georgiano, tapeta original de cuero con decoración dorada").temas.includes("Lujo, mobiliario y decoración"));
  assert.ok(palabras("Reproducción de chimenea en salón rojo, en mámoles naturales").palabras.includes("chimenea"));
});

test("noise that an earlier, looser list let in", () => {
  for (const s of ["Rehabilitación del antiguo colegio", "Antigüedad del personal: trienios", "FRANCISCO RAMOS GARCÍA", "Ibérica de Mantenimiento, S.L.", "ante notario, n.º protocolo 1083", "los tributos, poniendo a disposición un teléfono móvil", "cargadores del vehículo"])
    assert.deepEqual(palabras(s).temas, [], s);
});

test("the supplier's name is not a detail of what was bought", () => {
  const p = palabras("adjudicado a EL PATIO ANTIGÜEDADES, S.L. una mesa antigua de roble", ["EL PATIO DE ANTIGUEDADES, S.L."]);
  assert.ok(!p.palabras.includes("antiguedades"));
  assert.ok(p.palabras.some((w) => w.includes("antigua")));
});

test("a quote is the original text, ID numbers masked", () => {
  const text = `${"x ".repeat(100)}D. Fulano, DNI 29.478.213-X, una mesa antigua de roble ${"y ".repeat(100)}`;
  const q = cita(text, palabras(text).primera!);
  assert.match(q, /mesa antigua de roble/);
  assert.doesNotMatch(q, /29\.478/);
  assert.ok(q.startsWith("…") && q.endsWith("…"));
});

test("the sweets bought by emergency procedure are one candidate with both reasons", () => {
  const [c] = candidatas({ ...none, contratos: [sweets] });
  assert.equal(c.id, "contrato:d6ef9f72");
  assert.deepEqual(c.temas, ["Dulces, comida y bebida"]);
  assert.deepEqual(c.senales, ["Tramitado por emergencia (plazo: 1 año)"]);
});

test("a natural person is never named, and a duplicate notice is not counted", () => {
  const list = candidatas({ ...none, contratos: [minor({ id: "a", titulo: "Mini clases de equitación con ponis", adjudicatario: "PF-1234", personaFisica: true }), { ...sweets, id: "b", duplicadoDe: "d6ef9f72" } as MinorContract] });
  assert.equal(list.length, 1);
  assert.equal(list[0].empresa, "persona física");
});

test("an emergency with no striking word is still a candidate, under its own heading", () => {
  const [c] = candidatas({ ...none, contratos: [minor({ id: "e", titulo: "Adquisición de luminaria pista de pádel 4", tramitacion: "Emergencia" })] });
  assert.deepEqual(c.temas, [TEMA_SENALES]);
});

test("a modification just under 20 % of the award price", () => {
  const m = { id: "fe1c9126", documento: "MODIFICACIÓN CONTRATO", enlace: "https://sede/fe1c9126", objeto: "Modificación del mobiliario de la Hacienda El Santo Ángel", fecha: "2021-08-12", tipo: "gasto", adjudicatario: "EL PATIO DE ANTIGUEDADES, S.L.", nif: null, personaFisica: false, importe: null, importeConIva: 18980, nota: "Incremento por la modificación, IVA incluido (el 19,998 % del precio de adjudicación).", lectura: "ocr" } as MajorContract;
  const [c] = candidatas({ ...none, mayores: [m, { ...m, id: "other", objeto: "Obra", nota: "el 9,5 % del precio de adjudicación" }] });
  assert.equal(c.id, "mayor:fe1c9126");
  assert.match(c.senales[0], /19,998 %.*20 %/);
});

test("Junta: licences are left out; an agreement links to its row", () => {
  const punto = (numero: string, titulo: string, categoria: string) => ({ numero, titulo, expedientes: [], categoria, resultado: "favorable", votacion: null, importe: null, empresas: [], senales: [], acuerdo: null }) as unknown as SesionJunta["puntos"][number];
  const s = { id: "s1", fecha: "2026-09-24", puntos: [punto("3", "Licencia para venta de alimentos y bebidas", "licencias"), punto("4", "APROBACIÓN BASES DE LA XV GYMKHANA A CABALLO", "premios")] } as unknown as SesionJunta;
  const list = candidatas({ ...none, junta: [s] });
  assert.equal(list.length, 1);
  assert.equal(list[0].enlace, "/junta-de-gobierno/s1#p-4");
});

test("a full text read offline joins its contract's candidate", () => {
  const m = { id: "fe1c9126", documento: "MODIFICACIÓN", enlace: "https://sede/fe1c9126", objeto: "Modificación del mobiliario", fecha: "2021-08-12", tipo: "gasto", adjudicatario: null, nif: null, personaFisica: false, importe: null, importeConIva: 18980, nota: "(el 19,998 % del precio de adjudicación)", lectura: "ocr" } as MajorContract;
  const e = externa({ id: "fe1c9126", titulo: "Modificación del mobiliario", enlace: "https://sede/fe1c9126", cita: "una mesa antigua de roble, estilo georgiano", temas: ["Lujo, mobiliario y decoración"], palabras: ["georgian"] })!;
  const list = candidatas({ ...none, mayores: [m], externas: [e] });
  assert.equal(list.length, 1);
  assert.equal(list[0].id, "mayor:fe1c9126");
  assert.deepEqual(list[0].temas, ["Lujo, mobiliario y decoración"]);
  assert.match(list[0].cita!, /georgiano/);
  assert.equal(list[0].senales.length, 1);
});

test("a candidate sent from the offline tool is checked", () => {
  assert.equal(externa({ id: "fe1c9126", titulo: "Mesa", enlace: "javascript:alert(1)", cita: "mesa antigua" }), null);
  assert.equal(externa({ id: "a b", titulo: "Mesa", enlace: "https://sede/x", cita: "mesa" }), null);
  const c = externa({ id: "fe1c9126", titulo: "Mesa", enlace: "https://sede/x", cita: "DNI 29.478.213-X mesa antigua", temas: ["Lujo, mobiliario y decoración", "inventado"], fecha: "2021-08-12" })!;
  assert.equal(c.id, "externa:fe1c9126");
  assert.deepEqual(c.temas, ["Lujo, mobiliario y decoración"]);
  assert.doesNotMatch(c.cita!, /29\.478/);
});

test("the notice lists what is new, once", () => {
  const all = candidatas({ ...none, contratos: [sweets, minor({ id: "t", titulo: "Alquiler de un toro mecánico" })] });
  const nuevas = novedades(all, { "contrato:t": { estado: "descartada", fecha: "2026-12-01" } }, new Set());
  assert.deepEqual(nuevas.map((c) => c.id), ["contrato:d6ef9f72"]);
  assert.deepEqual(novedades(all, {}, new Set(all.map((c) => c.id))), []);
  const text = mensajeAviso("https://transparencia.gines.city", nuevas, 3);
  assert.match(text, /1 nueva para revisar \(3 pendientes en total\)/);
  assert.match(text, /golosinas/);
  assert.match(text, /\/admin\/curiosidades$/);
});

test("the public page shows only what was published, as it was reviewed", () => {
  const item: Curiosidad = candidatas({ ...none, contratos: [sweets] })[0];
  const html = renderCuriosidadesPage("https://x", { [item.id]: { estado: "publicada", fecha: "2026-12-05T00:00:00Z", item, nota: "Nota del revisor" }, "contrato:z": { estado: "descartada", fecha: "2026-12-05T00:00:00Z" } });
  assert.match(html, /Adquirir golosinas/);
  assert.match(html, /Tramitado por emergencia/);
  assert.match(html, /Nota del revisor/);
  assert.match(html, /no quiere decir que sea irregular/);
});

// The priced rows of the furniture modification fe1c9126, as tools/curiosidades/buscar.py reads them.
const desk = externa({
  id: "fe1c9126",
  titulo: "Modificación del mobiliario de la Hacienda El Santo Ángel",
  enlace: "https://sede/fe1c9126",
  cita: "una mesa antigua de roble, estilo georgiano",
  temas: ["Lujo, mobiliario y decoración"],
  partidas: [
    { texto: "Reproducción de chimenea en 13 salón rojo, inspirada en la que No prevista 1 2.740,00 2.740,00 existía, en mámoles naturales", importe: 2740 },
    { texto: "Tipo 04 prevista por una mesa antigua de roble, estilo 15 Aumento de calidad en mesa de georgiano, con ruedines 1 690,00 690,00", importe: 690 },
    { texto: "Se sustituye el proyectado por un 16 Mejora de calidad sillón dirección sillón de dirección tapizado en piel 1 580,00 580,00", importe: 580 },
    { texto: "sin precio", importe: 0 },
    { texto: "javascript", importe: "1" }
  ]
})!;

test("priced rows from the offline tool: only well-formed ones are kept", () => {
  assert.equal(desk.partidas!.length, 3);
});

test("publishing keeps the rows the reviewer ticked, and the page adds them up", () => {
  const item = publicada(desk, [1, 2, 99, "x"]);
  assert.deepEqual(item.partidas!.map((p) => p.importe), [690, 580]);
  const html = renderCuriosidadesPage("https://x", { [item.id]: { estado: "publicada", fecha: "2026-12-06T00:00:00Z", item } });
  assert.match(html, /690 €/);
  assert.match(html, /Suman 1270 €/); // es-ES: no separator in four digits
  assert.doesNotMatch(html, /2740/);
});

test("the review page shows every priced row, none ticked until the reviewer picks", () => {
  const html = renderCuriosidadesAdmin([desk], {}, readQuery(new URLSearchParams(), []), []);
  assert.equal((html.match(/name="p"/g) ?? []).length, 3);
  assert.doesNotMatch(html, /name="p" value="\d" checked/);
  const after = renderCuriosidadesAdmin([desk], { [desk.id]: { estado: "publicada", fecha: "2026-12-06T00:00:00Z", item: publicada(desk, [1]) } }, readQuery(new URLSearchParams("ver=publicadas"), []), []);
  assert.match(after, /name="p" value="1" checked/);
});

test("a minor contract with no amount says so", () => {
  const item = candidatas({ ...none, contratos: [sweets] })[0];
  assert.match(renderCuriosidadesAdmin([item], {}, readQuery(new URLSearchParams(), []), []), /importe no publicado/);
});
