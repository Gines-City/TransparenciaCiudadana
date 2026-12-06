import { test } from "node:test";
import assert from "node:assert/strict";
import { renderBudgetPage, type BudgetData } from "../src/budget";
import budgetJson from "../instancias/gines/presupuesto.json";

const data = budgetJson as unknown as BudgetData;

test("/presupuesto says who the comparison towns are, why and how their average is made", () => {
  const html = renderBudgetPage("https://t.example", data, "2024")!;
  assert.match(html, /<h2 id="comparacion">Con quién se compara<\/h2>/);
  // The intro links to it, so the averages are never a figure out of nowhere.
  assert.match(html, /la media de <a href="\/presupuesto#comparacion">\d+ municipios parecidos de la provincia<\/a>/);
  // Why: the law sets the services by population; how: weighted by residents; where from: CONPREL.
  assert.match(html, /Ley 7\/1985, art\. 26/);
  assert.match(html, /se divide entre la suma de sus habitantes/);
  assert.match(html, /tools\/conprel\/extract\.py/);
  // That year's towns, councils only: Espartinas is one (it has an autonomous body), and no
  // municipal body stands in for its council.
  assert.match(html, /Espartinas/);
  assert.doesNotMatch(html, /P\. M\. (?:Radio|Deportes)|Arahal Activa/);
});
