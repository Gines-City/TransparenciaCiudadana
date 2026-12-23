// Documents the council handed over in December 2026: the 2021 accounts the Ministry does not
// have, the 2023-2026 annexes, and the list of documents of each year.
import assert from "node:assert/strict";
import { test } from "node:test";
import budget from "../instancias/gines/presupuesto.json";
import { annexDocuments, renderDocuments } from "../src/annexes";
import { renderBudgetPage, type BudgetData } from "../src/budget";
import { renderYearPage } from "../src/yearPage";

const data = budget as unknown as BudgetData;
const O = "https://t.example";
const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100;

test("las cuentas de 2021 suman lo que dicen los documentos del Ayuntamiento", () => {
  const l = data.años["2021"].liquidacion!;
  assert.equal(sum(Object.values(l.gastos).map((c) => c.obligaciones)), 10824549.76);
  assert.equal(sum(Object.values(l.ingresos).map((c) => c.derechos)), 12930775.34);
  assert.equal(sum(Object.values(l.politicas)), l.total);
  assert.equal(sum(Object.values(l.grupos)), l.total);
  assert.deepEqual(data.faltan!.liquidaciones, [2018]);
});

test("la página de 2021 dice de dónde salen sus cuentas; las demás no", () => {
  const html = renderBudgetPage(O, data, "2021")!;
  assert.match(html, /Cuentas entregadas por el Ayuntamiento/);
  for (const d of data.años["2021"].liquidacion!.origen!.documentos) assert.ok(html.includes(`/archivo/presupuestos/${d.id}.pdf`));
  assert.doesNotMatch(renderBudgetPage(O, data, "2022")!, /Cuentas entregadas por el Ayuntamiento/);
});

test("cada año lista sus documentos y ninguno enlaza a una dirección vacía", () => {
  for (const [year, cve] of [["2023", "BOP-SE-2023-201007"], ["2024", "BOP-SE-2024-145021"], ["2025", "BOP-SE-2025-102015"], ["2026", "BOP-SE-2026-100013"]]) {
    const html = renderYearPage(O, year, { budget: data, sessions: [], contracts: [], docs: [] })!;
    assert.ok(html.includes(`/archivo/bop/${cve}.pdf`), year);
    assert.match(html, /id="documentos"/);
    assert.match(html, /Estado de la deuda/);
    assert.doesNotMatch(html, /href="(null|undefined|)"/);
  }
  assert.equal(renderDocuments("2022"), "");
});

test("los documentos entregados no se piden a la sede electrónica", () => {
  const docs = annexDocuments();
  assert.ok(docs.length >= 11);
  for (const d of docs) assert.match(d.enlace, /sedelectronica\.es\/preview-document\//);
});
