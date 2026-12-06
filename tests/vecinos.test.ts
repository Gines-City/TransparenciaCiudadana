import { test } from "node:test";
import assert from "node:assert/strict";
import { limitClass, ownMinorStats, renderVecinosPage, type VecinosContratos, type VecinosHacienda, type VecinosPresupuestos } from "../src/vecinos";
import type { MinorContract } from "../src/fiestas";

const minor = (o: Partial<MinorContract>): MinorContract => ({ id: "x", expediente: null, titulo: "Contrato", unidad: null, adjudicatario: null, importe: null, fecha: "2026-01-01", url: "https://sede/x", ...o });
const town = (poblacion: number, gasto: number, o: { inversion?: number; pol?: Record<string, number>; ibi?: number } = {}) => ({
  poblacion,
  gastos: { "1": gasto / 2, "2": gasto / 2 - (o.inversion ?? 0), "6": o.inversion ?? 0 },
  ingresos: { "1": o.ibi ?? 0 },
  politicas: o.pol ?? { "33": gasto / 4, "92": gasto / 2, "34": gasto / 4 },
  fiestas: 0
});
const presupuestos: VecinosPresupuestos = {
  fuente: "CONPREL",
  enlace: "https://conprel",
  generado: "2026-12-06",
  propio: "41047",
  municipios: { "41017": "Bormujos", "41093": "Tomares" },
  años: {
    "2024": {
      liquidacion: {
        "41047": town(10000, 10_000_000, { inversion: 1_000_000, pol: { "33": 3_000_000, "34": 500_000, "92": 6_500_000 } }),
        "41017": town(20000, 16_000_000, { inversion: 400_000 }),
        "41093": town(25000, 30_000_000, { inversion: 2_000_000 })
      }
    },
    "2026": { presupuesto: { "41047": town(10000, 11_000_000), "41017": town(20000, 18_000_000) } }
  }
};
const hacienda: VecinosHacienda = {
  generado: "2026-12-06",
  enlaces: { deuda: "https://deuda", pmp: "https://pmp" },
  municipios: {
    "41047": { nombre: "Gines", deuda: [{ año: 2025, euros: 300_000 }], pmp: [{ trimestre: "2026-T3", dias: 7.3 }] },
    "41017": { nombre: "Bormujos", deuda: [{ año: 2025, euros: 0 }], pmp: [{ trimestre: "2026-T2", dias: 40 }, { trimestre: "2026-T3", dias: null }] },
    "41093": { nombre: "Tomares", deuda: [{ año: 2025, euros: 0 }], pmp: [{ trimestre: "2026-T3", dias: 81.08 }] }
  }
};
const contrato = (o: Partial<VecinosContratos["menores"][number]>) => ({ id: Math.random().toString(), municipio: "41093", titulo: "Algo", tipo: "Servicios", procedimiento: null, tramitacion: "Ordinaria", fecha: "2026-05-01", importe: 1000, ofertas: null, enlace: "https://placsp/x", ...o });
const contratos: VecinosContratos = {
  generado: "2026-12-06",
  enlaceFuente: "https://placsp",
  desde: 2025,
  propio: "41047",
  municipios: { "41047": { nombre: "Gines", nif: "P4104700B" }, "41017": { nombre: "Bormujos", nif: "P4101700E" }, "41093": { nombre: "Tomares", nif: "P4109300F" } },
  pendientes: { "643": ["2026-12"], "1143": [] },
  licitaciones: [
    contrato({ municipio: "41047", procedimiento: "Abierto", ofertas: 1, importe: 90000 }),
    contrato({ municipio: "41093", procedimiento: "Negociado sin publicidad", tramitacion: "Emergencia", ofertas: 1, importe: 200000 })
  ],
  menores: [contrato({ titulo: "Luces de Navidad", importe: 14000 }), contrato({ titulo: "Acerado", tipo: "Obras", importe: 41000 }), contrato({ importe: 500 })]
};

test("a minor contract against its limit, without VAT: the last 10 % and above", () => {
  assert.equal(limitClass({ tipo: "Servicios", importe: 13499 }), null);
  assert.equal(limitClass({ tipo: "Servicios", importe: 13500 }), "cerca");
  assert.equal(limitClass({ tipo: "Suministros", importe: 15000 }), "encima");
  assert.equal(limitClass({ tipo: "Obras", importe: 15000 }), null);
  assert.equal(limitClass({ tipo: "Obras", importe: 36000 }), "cerca");
  assert.equal(limitClass({ tipo: "Obras", importe: null }), null);
});

test("the council's own minor contracts: per year, with the site's VAT rule", () => {
  const s = ownMinorStats([
    minor({ fecha: "2020-03-01", importe: 17000 }), // no VAT stated: near 18.150 €
    minor({ fecha: "2020-04-01", importe: 18150 }), // at the limit with VAT: above in any reading
    minor({ fecha: "2020-05-01", importe: 14000, plantilla: "decreto", importeSinIva: 14000 }), // decree: near 15.000 €
    minor({ fecha: "2025-02-01", tramitacion: "Emergencia" }),
    minor({ fecha: "2025-03-01" })
  ]);
  assert.deepEqual(s["2020"], { contratos: 3, conImporte: 3, cerca: 2, encima: 1, emergencia: 0 });
  assert.deepEqual(s["2025"], { contratos: 2, conImporte: 0, cerca: 0, encima: 0, emergencia: 1 });
});

test("the page: per resident, the council's place, and its contracts from its sede", () => {
  const html = renderVecinosPage("https://t.example", {
    presupuestos,
    hacienda,
    contratos,
    programas: { "33": "Cultura", "34": "Deporte", "92": "Servicios de carácter general" },
    propiosMenores: { "2026": { contratos: 40, conImporte: 0, cerca: 0, encima: 0, emergencia: 2 } },
    hoy: "2026-12-06"
  });
  // Spending per resident: Tomares 1.200 €, Gines 1.000 €, Bormujos 800 €.
  assert.match(html, /es el 2\.º de 3 en gasto por habitante/);
  assert.match(html, /1\.?000\s€ frente a 1\.?000\s€ de media/);
  // Investment per resident: Gines 100 €, Tomares 80 €, Bormujos 20 €.
  assert.match(html, /1\.º de 3<\/span><span class="tile-label">en inversión por habitante/);
  // Culture: Gines 300 € per resident, the most; sport 50 €, the least.
  assert.match(html, /el que más gasta por habitante en <strong>servicios de carácter general<\/strong>, <strong>cultura<\/strong>/);
  assert.match(html, /el que menos en <strong>deporte<\/strong>/);
  // The budget of a year without final accounts is shown as such.
  assert.match(html, /2026 \(presupuesto\)/);
  // Payment times: two neighbours took longer in their last reported quarter.
  assert.match(html, /2 de 2 vecinos tardan más/);
  assert.match(html, /Sin deuda con bancos: Bormujos, Tomares/);
  // Contracts: the council's minor contracts come from its sede and say it has no amounts.
  assert.match(html, /40<sup><a href="#v-nota-sede"/);
  // Its count is every notice, small ones too: not set against its residents.
  assert.match(html, /todos, también los pequeños/);
  assert.doesNotMatch(html, /4 por 1\.000 hab\./);
  // Its emergencies come from its sede notices: marked, and said.
  assert.match(html, /2<sup><a href="#v-nota-sede"/);
  assert.match(html, /ningún contrato menor de los vecinos está marcado como de emergencia/);
  assert.match(html, /no publica el importe/);
  // Bormujos has none on the Plataforma: said, not counted as zero.
  assert.match(html, /No publica sus contratos menores en la Plataforma/);
  // Tomares: one near the limit and one works contract above it, both listed with their links.
  assert.match(html, /2 <span class="muted">\(1 por encima\)<\/span>/);
  assert.match(html, /Tomares: 2 contratos/);
  assert.match(html, /Acerado<\/a>.*por encima del límite/);
  // Files of the Plataforma not read yet are said, not hidden.
  assert.match(html, /Aún quedan por leer algunos ficheros de la Plataforma \(diciembre de 2026\)/);
});
