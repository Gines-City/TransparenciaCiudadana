// Is the public site working? Used after each deploy (tools/deploy.mjs), and once a day from
// GitHub (.github/workflows/vigilancia.yml), which notices even if every job of the Worker stops:
// its own health check could not say so.
//
//   node tools/humo.mjs https://transparencia.gines.city [hours since the last board run, e.g. 30]

import { pathToFileURL } from "node:url";

export const PAGINAS = ["/", "/normativa", "/pleno", "/junta-de-gobierno", "/empresas", "/presupuesto", "/feeds/todo.json", "/api/entries", "/api/bop", "/api/contratos"];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// What is wrong with one address, or null. `sinRespuesta`: it could not be reached at all, which
// says nothing about the code running there.
export async function comprobarPagina(site, path, { intentos = 3, pausa = 5000 } = {}) {
  let problem = null;
  for (let n = 0; n < intentos; n += 1) {
    if (n) await wait(pausa * n);
    try {
      const r = await fetch(site + path, { headers: { "user-agent": "TransparenciaCiudadana-vigilancia" }, signal: AbortSignal.timeout(30000) });
      const body = await r.text();
      if (r.status !== 200) problem = { path, detalle: `HTTP ${r.status}` };
      else if (path.startsWith("/api/") || path.endsWith(".json")) {
        const data = JSON.parse(body);
        const list = Array.isArray(data) ? data : Object.values(data).find(Array.isArray);
        problem = list?.length ? null : { path, detalle: "responde sin ningún dato" };
      } else problem = body.includes("</html>") ? null : { path, detalle: "la página llega incompleta" };
    } catch (error) {
      problem = error instanceof SyntaxError ? { path, detalle: "no es JSON válido" } : { path, detalle: String(error?.message ?? error), sinRespuesta: true };
    }
    if (!problem) return null;
  }
  return problem;
}

export async function comprobarSitio(site, options) {
  return (await Promise.all(PAGINAS.map((path) => comprobarPagina(site, path, options)))).filter(Boolean);
}

export async function estado(site) {
  const r = await fetch(`${site}/api/status`, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`/api/status: HTTP ${r.status}`);
  return r.json();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const site = (process.argv[2] ?? "").replace(/\/$/, "");
  const maxHours = Number(process.argv[3] ?? 0);
  if (!/^https:\/\//.test(site)) {
    console.error("uso: node tools/humo.mjs https://<sitio> [horas]");
    process.exit(2);
  }
  const problems = (await comprobarSitio(site)).map((p) => `${p.path}: ${p.detalle}`);
  try {
    const s = await estado(site);
    const hours = s.lastRun ? (Date.now() - Date.parse(s.lastRun)) / 3600000 : Infinity;
    if (maxHours && hours > maxHours) problems.push(`el tablón no se lee desde hace ${Math.round(hours)} h: ¿se han parado las tareas programadas?`);
  } catch (error) {
    problems.push(String(error?.message ?? error));
  }
  for (const p of problems) console.error(`::error::${p}`);
  if (!problems.length) console.log("El sitio funciona.");
  process.exitCode = problems.length ? 1 : 0;
}
