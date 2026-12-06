import { test } from "node:test";
import assert from "node:assert/strict";
import { aprobacionesPresupuesto, cadenas, cercaDelLimite, contadores, cuentaGeneral, emergencias, pagoProveedores, plenoOrdinario, presupuesto, renderContadores, type ContadoresInput } from "../src/contadores";
import type { CuentasData, HaciendaData } from "../src/hacienda";
import type { MinorContract } from "../src/fiestas";
import type { BoardEntry } from "../src/worker";
import cuentasJson from "../instancias/gines/cuentas.json";
import haciendaJson from "../instancias/gines/hacienda.json";
import menoresJson from "../instancias/gines/contratos-menores.json";
import plenosJson from "../instancias/gines/plenos.json";

const minor = (o: Partial<MinorContract>): MinorContract => ({ id: "x", expediente: null, titulo: "Contrato", unidad: null, adjudicatario: null, importe: null, fecha: "2026-01-01", url: "https://sede/x", ...o });
const cuentas = cuentasJson as unknown as CuentasData;
const hacienda = haciendaJson as unknown as HaciendaData;
const punto = (titulo: string, resultado: "aprobado" | null = "aprobado") => ({ numero: 1, titulo, tipo: "propuesta" as const, proponente: null, resultado, unanimidad: false, aFavor: [], enContra: [], abstencion: [], expedientes: [] });
const sesion = (fecha: string, tipo: "ordinaria" | "extraordinaria", puntos = [punto("Aprobación del acta anterior")]) => ({ fecha, tipo, puntos });
const base: ContadoresInput = { contratos: [], sesiones: [], anuncios: [], cuentas: { generado: "", enlace: "", años: [] }, hacienda: { ...hacienda, pmp: [] }, poblacion: 13500, hoy: "2026-12-06" };
const call = (id: string, fecha: string, texto: string): BoardEntry => ({ id, fechaPublicacion: "01/11/2026", categoria: "Anuncios", procedimiento: "Convocatoria de Pleno", link: "", resumen: texto, titulo: texto, creadoEn: "" });

test("emergency contracts: days since the last one, the year's count and the record", () => {
  const c = emergencias([minor({ fecha: "2026-01-10", tramitacion: "Emergencia" }), minor({ fecha: "2026-11-03", tramitacion: "Emergencia", titulo: "Fontanería", url: "https://sede/f" }), minor({ fecha: "2026-11-20", tramitacion: "Ordinaria" })], "2026-12-06");
  assert.equal(c.numero, 33);
  assert.equal(c.enlace?.href, "https://sede/f");
  assert.match(c.detalle, /2 en 2026 y 2 desde enero de 2026/);
  assert.match(c.detalle, /Récord sin ninguno: 297 días/);
});

test("near the limit: no amounts for a year is no count, not a large number", () => {
  const c = cercaDelLimite([minor({ fecha: "2020-06-28", importe: 17000 }), minor({ fecha: "2026-11-01" })], "2026-12-06");
  assert.equal(c.numero, null);
  assert.equal(c.estado, "sin-datos");
  assert.match(c.detalle, /No se puede contar/);
  assert.equal(cercaDelLimite([minor({ fecha: "2026-10-01", importe: 17000 }), minor({ fecha: "2026-11-01", importe: 500 })], "2026-12-06").numero, 66);
});

test("three contracts to one company within 30 days resets the count on the third", () => {
  const co = (fecha: string) => minor({ id: fecha, fecha, adjudicatario: "SONIDO SUR SL" });
  const c = cadenas([co("2026-09-01"), co("2026-09-10"), co("2026-09-25"), co("2026-10-30"), minor({ id: "o", fecha: "2026-11-01", adjudicatario: "OTRA SL" })], "2026-12-06");
  assert.equal(c.numero, daysFrom("2026-09-25"));
  assert.match(c.detalle, /SONIDO SUR SL, 3 contratos entre el 01\/09\/2026 y el 25\/09\/2026/);
  assert.equal(cadenas([co("2026-09-01"), co("2026-10-10"), co("2026-11-25")], "2026-12-06").numero, null);
});
const daysFrom = (iso: string) => Math.round((Date.parse("2026-12-06") - Date.parse(iso)) / 86400000);

test("budget: the Pleno's initial approval, then the Ministry's definitive date wins", () => {
  const sesiones = [sesion("2026-04-22", "extraordinaria", [punto("Expediente 9672/2025. Aprobación inicial del Presupuesto General ejercicio 2026"), punto("Aprobación inicial de la modificación del Presupuesto General 2026")])];
  const a = aprobacionesPresupuesto({ sesiones, anuncios: [], cuentas: base.cuentas }).get(2026);
  assert.deepEqual(a, { año: 2026, fecha: "2026-04-22", tipo: "inicial", fuente: "el Pleno" });
  const c = presupuesto({ ...base, sesiones });
  assert.equal(c.numero, 228);
  assert.equal(c.estado, "tarde");
  assert.match(c.detalle, /4 meses después del plazo/);
  assert.match(c.detalle, /El de 2027 debe aprobarse antes del 31\/12\/2026: quedan 25 días/);
  const withMinistry = { ...base.cuentas, años: [{ año: 2026, estado: "rendida", fechas: { presupuesto: "2026-05-30" }, dependientes: [], cifras: {}, fuenteCifras: null }] };
  assert.equal(aprobacionesPresupuesto({ sesiones, anuncios: [], cuentas: withMinistry }).get(2026)?.tipo, "definitiva");
});

test("budget: none for this year counts the days late", () => {
  const c = presupuesto({ ...base, hoy: "2027-01-20" });
  assert.equal(c.numero, 20);
  assert.equal(c.estado, "tarde");
  assert.match(c.antes, /lleva/);
});

test("ordinary Pleno: late after the end of the second month, unless one is called", () => {
  const sesiones = [sesion("2026-09-28", "ordinaria"), sesion("2026-11-03", "extraordinaria")];
  const late = plenoOrdinario({ ...base, sesiones });
  assert.equal(late.estado, "tarde");
  assert.equal(late.numero, 6); // due 30/11
  const called = plenoOrdinario({ ...base, sesiones, anuncios: [call("c1", "2026-12-15", "Convocatoria de sesión ordinaria del Pleno el 15 de diciembre de 2026 a las 19:00")] });
  assert.equal(called.estado, "ok");
  assert.match(called.detalle, /convocado para el 15\/12\/2026/);
  const extra = plenoOrdinario({ ...base, sesiones, anuncios: [call("c2", "2026-12-15", "Convocatoria de sesión extraordinaria del Pleno el 15 de diciembre de 2026")] });
  assert.equal(extra.estado, "tarde");
  // Under 5.000 inhabitants, every three months.
  assert.equal(plenoOrdinario({ ...base, sesiones, poblacion: 4000 }).estado, "ok");
});

test("annual accounts and payment times, from the instance's files", () => {
  const c = cuentaGeneral({ ...base, cuentas });
  assert.equal(c.numero, 46);
  assert.match(c.detalle, /La de 2025 se envió el 21\/10\/2026, <strong>6 días tarde/);
  assert.match(c.detalle, /2022: no enviada/);
  assert.match(c.detalle, /2023: 1 año tarde/);
  // Before the 15 October deadline, the year before is the one that counts.
  assert.match(cuentaGeneral({ ...base, cuentas, hoy: "2026-10-01" }).detalle, /La de 2024/);
  const p = pagoProveedores(hacienda);
  assert.ok(p.numero! >= 1);
  assert.match(p.detalle, /3\.º trimestre de 2026 tardó de media 7,3 días/);
  const late = pagoProveedores({ ...hacienda, pmp: [{ trimestre: "2026-T1", dias: 20, comunicado: true, mediana: null, municipios: 0, metodo: "" }, { trimestre: "2026-T2", dias: 41, comunicado: true, mediana: null, municipios: 0, metodo: "" }] });
  assert.equal(late.numero, 0);
  assert.equal(late.estado, "tarde");
});

test("every board renders from the real data", () => {
  const list = contadores({ ...base, contratos: menoresJson as unknown as MinorContract[], sesiones: plenosJson as unknown as ContadoresInput["sesiones"], cuentas, hacienda });
  assert.deepEqual(list.map((c) => c.id), ["emergencia", "presupuesto", "pleno", "cuentas", "pmp", "cadena", "limite"]);
  const html = renderContadores(list, base.hoy);
  for (const c of list) assert.ok(html.includes(`id="contador-${c.id}"`));
  if (process.env.SHOW) for (const c of list) console.log(c.id, c.estado, c.antes, c.numero, c.despues, "\n  ", c.detalle.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").slice(0, 400));
});

test("near the limit: a notice with only the year still dates the last published amount", () => {
  const c = cercaDelLimite([minor({ fecha: "2020-06-28", importe: 17000 }), minor({ fecha: null, año: "2024", importe: 300 })], "2026-12-06");
  assert.equal(c.estado, "sin-datos");
  assert.match(c.detalle, /El último contrato menor con importe publicado es de 2024; desde entonces/);
});
