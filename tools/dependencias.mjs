// Known vulnerabilities in the packages: fixed without anybody asking, and only if all still works.
// Run every day by .github/workflows/dependencias.yml.
//
//   node tools/dependencias.mjs <folder>              look, fix, test; leaves in <folder> informe.md
//                                                     (what could not be fixed; empty if nothing) and,
//                                                     if something changed, package.json and its lock
//   node tools/dependencias.mjs --comprobar <folder>  is that result safe to publish? (runs no package)
//
// Two tries, best first: (1) npm's own fix plus, for a package that another one holds back, an
// "override" to the first patched version; (2) npm's own fix alone. One is kept only if it leaves
// fewer vulnerabilities and passes the signatures, types, tests and trial build. A package we use
// directly is never moved to another major version: that is for a person to read.
//
// Nothing published less than three days ago is installed: hijacked versions are usually found
// and withdrawn within hours. A patch younger than that is taken when it is old enough.

import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const DIAS_ESPERA = 3;
const FILES = ["package.json", "package-lock.json"];
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

export function compara(a, b) {
  const [x, y] = [a, b].map((v) => v.split(/[-+]/)[0].split(".").map(Number));
  for (let i = 0; i < 3; i += 1) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}

// Every installed version of a package, from the lock.
export const instaladas = (lock, name) =>
  [...new Set(Object.entries(lock.packages ?? {}).filter(([path]) => path.endsWith(`node_modules/${name}`)).map(([, p]) => p.version))].sort(compara);

// The advisories of `npm audit --json`, one per package and advisory.
export function avisos(audit) {
  const found = new Map();
  for (const v of Object.values(audit.vulnerabilities ?? {}))
    for (const via of v.via) if (typeof via === "object") found.set(`${via.name} ${via.url}`, { paquete: via.name, gravedad: via.severity, titulo: via.title, url: via.url });
  return [...found.values()].sort((a, b) => a.paquete.localeCompare(b.paquete) || a.url.localeCompare(b.url));
}

// The version to force for a package that another one holds back, or why it can't be.
export function forzar(pkg, lock, name, patched) {
  if (pkg.dependencies?.[name] || pkg.devDependencies?.[name]) return { motivo: "se usa directamente: el arreglo pide cambiar de versión mayor o aún es muy reciente" };
  const versions = instaladas(lock, name);
  if (new Set(versions.map((v) => v.split(".")[0])).size > 1) return { motivo: `hay varias versiones instaladas (${versions.join(", ")})` };
  const target = patched.filter((v) => v && compara(v, versions.at(-1) ?? "0") > 0).sort(compara)[0];
  return target ? { version: `^${target}` } : { motivo: "aún no hay versión corregida" };
}

// What the write job accepts: only versions may change, and only from the npm registry. The
// packages' own code ran where these files were made, so they are not trusted.
export function sospechas(before, after, lock) {
  const problems = [];
  const versions = ["dependencies", "devDependencies", "overrides"];
  const rest = (p) => JSON.stringify(Object.fromEntries(Object.entries(p).filter(([k]) => !versions.includes(k))));
  if (rest(before) !== rest(after)) problems.push("package.json cambia algo más que versiones");
  for (const key of versions) {
    for (const [name, v] of Object.entries(after[key] ?? {})) if (typeof v !== "string" || !/^[\^~]?\d+(\.\d+){0,2}$/.test(v)) problems.push(`${key}.${name}: versión no válida`);
    if (key !== "overrides" && Object.keys(before[key] ?? {}).sort().join() !== Object.keys(after[key] ?? {}).sort().join()) problems.push(`${key}: aparecen o desaparecen paquetes`);
  }
  for (const [path, p] of Object.entries(lock.packages ?? {}))
    if (path && !p.inBundle && !(p.resolved?.startsWith("https://registry.npmjs.org/") && p.integrity?.startsWith("sha512-"))) problems.push(`${path}: no viene del registro de npm`);
  return problems;
}

export const requisitos = (text) => [...text.matchAll(/^([\w.-]+)==([\w.]+)/gm)].map((m) => ({ paquete: m[1], version: m[2] }));

export function informe(pending) {
  if (!pending.length) return "";
  return [
    "La revisión diaria (`tools/dependencias.mjs`) no ha podido arreglar esto por sí sola. Lo vuelve a intentar cada día, y esta incidencia se cierra sola cuando no quede nada.",
    "",
    ...pending.map((p) => `- **${p.paquete}** (${p.gravedad}): [${p.titulo}](${p.url}). ${p.motivo[0].toUpperCase()}${p.motivo.slice(1)}.`),
    ""
  ].join("\n");
}

const npm = (...a) => spawnSync("npm", a, { encoding: "utf8", maxBuffer: 64 << 20 });

function audit() {
  const r = npm("audit", "--json", "--package-lock-only");
  const data = JSON.parse(r.stdout || "{}");
  // Without this a registry that is down would read as "no vulnerabilities".
  if (!data.vulnerabilities) throw new Error(`npm audit: ${data.message ?? data.error?.summary ?? r.stderr?.slice(0, 300) ?? "sin respuesta"}`);
  return avisos(data);
}

async function getJson(url, init = {}) {
  const r = await fetch(url, { ...init, headers: { "user-agent": "dependencias", ...init.headers }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json();
}

async function corregidas({ paquete, url }) {
  const id = url.match(/GHSA-[\w-]+/)?.[0];
  if (!id) return [];
  const token = process.env.GH_TOKEN;
  const data = await getJson(`https://api.github.com/advisories/${id}`, token ? { headers: { authorization: `Bearer ${token}` } } : {});
  return data.vulnerabilities.filter((v) => v.package.name === paquete).map((v) => v.first_patched_version);
}

async function python() {
  const pins = readdirSync("tools/requisitos").flatMap((f) => requisitos(readFileSync(join("tools/requisitos", f), "utf8")));
  const queries = pins.map((p) => ({ package: { ecosystem: "PyPI", name: p.paquete }, version: p.version }));
  const { results } = await getJson("https://api.osv.dev/v1/querybatch", { method: "POST", body: JSON.stringify({ queries }) });
  return results.flatMap((r, i) => (r.vulns ?? []).map((v) => ({ paquete: `${pins[i].paquete} ${pins[i].version}`, gravedad: "Python", titulo: v.id, url: `https://osv.dev/vulnerability/${v.id}`, motivo: "hay que cambiar a mano la versión y su hash en tools/requisitos" })));
}

const CHECKS = [
  ["npm", "ci", "--no-audit", "--no-fund"],
  ["npm", "audit", "signatures"],
  ["npm", "run", "--silent", "typecheck"],
  ["npm", "run", "--silent", "test:ts"],
  ["npx", "wrangler", "deploy", "--dry-run", "--outdir", join(process.env.RUNNER_TEMP ?? process.env.TMPDIR ?? "/tmp", "dependencias-salida")]
];
function funciona() {
  for (const [command, ...a] of CHECKS) {
    const r = spawnSync(command, a, { encoding: "utf8", maxBuffer: 64 << 20 });
    if (r.status !== 0) {
      console.log(`Falla «${[command, ...a.slice(0, 3)].join(" ")}»:\n${(r.stdout + r.stderr).slice(-2500)}`);
      return false;
    }
  }
  return true;
}

async function revisar(out) {
  mkdirSync(out, { recursive: true });
  const original = FILES.map((f) => readFileSync(f, "utf8"));
  const restore = () => FILES.forEach((f, i) => writeFileSync(f, original[i]));
  const cutoff = new Date(Date.now() - DIAS_ESPERA * 86400_000).toISOString();
  const start = audit();
  console.log(`Vulnerabilidades conocidas: ${start.length}`);
  let pending = start.map((v) => ({ ...v, motivo: "el arreglo no pasa las comprobaciones" }));
  let changed = false;
  for (const withOverrides of start.length ? [true, false] : []) {
    restore();
    npm("audit", "fix", "--package-lock-only", `--before=${cutoff}`);
    let left = audit();
    const reasons = new Map();
    if (withOverrides && left.length) {
      const pkg = readJson("package.json");
      const lock = readJson("package-lock.json");
      const wanted = {};
      for (const name of new Set(left.map((v) => v.paquete))) {
        // Several advisories: the version that fixes them all.
        const each = [];
        for (const v of left.filter((v) => v.paquete === name)) each.push(forzar(pkg, lock, name, await corregidas(v)));
        const no = each.find((e) => e.motivo);
        if (no) reasons.set(name, no.motivo);
        else wanted[name] = each.map((e) => e.version).sort((a, b) => compara(a.slice(1), b.slice(1))).at(-1);
      }
      if (Object.keys(wanted).length) {
        const beforeOverride = FILES.map((f) => readFileSync(f, "utf8"));
        writeFileSync("package.json", JSON.stringify({ ...pkg, overrides: { ...pkg.overrides, ...wanted } }, null, 2) + "\n");
        const r = npm("install", "--package-lock-only", "--no-audit", "--no-fund", `--before=${cutoff}`);
        if (r.status !== 0) {
          console.log(`npm no acepta ${JSON.stringify(wanted)}: ${r.stderr.slice(0, 500)}`);
          FILES.forEach((f, i) => writeFileSync(f, beforeOverride[i]));
          for (const name of Object.keys(wanted)) reasons.set(name, `la versión corregida (${wanted[name]}) no se puede instalar todavía`);
        }
        left = audit();
      }
    }
    if (left.length >= start.length) {
      pending = left.map((v) => ({ ...v, motivo: reasons.get(v.paquete) ?? pending.find((p) => p.url === v.url)?.motivo ?? "sin arreglo automático" }));
      if (withOverrides) break; // the plain fix cannot do better
      continue;
    }
    if (funciona()) {
      pending = left.map((v) => ({ ...v, motivo: reasons.get(v.paquete) ?? "el arreglo no pasa las comprobaciones" }));
      changed = true;
      break;
    }
  }
  if (changed) FILES.forEach((f) => copyFileSync(f, join(out, f)));
  else restore();
  pending.push(...(await python()));
  writeFileSync(join(out, "informe.md"), informe(pending));
  console.log(changed ? `Arregladas: ${start.length - pending.filter((p) => p.gravedad !== "Python").length}` : "Sin cambios en los paquetes");
  if (pending.length) console.log(informe(pending));
}

// By name: bundled into a test, import.meta.url is the test itself.
if (process.argv[1]?.endsWith("tools/dependencias.mjs")) {
  const [mode, folder] = process.argv.slice(2);
  if (mode === "--comprobar" && folder) {
    const problems = sospechas(readJson("package.json"), readJson(join(folder, "package.json")), readJson(join(folder, "package-lock.json")));
    for (const p of problems) console.error(`::error::${p}`);
    process.exit(problems.length ? 1 : 0);
  }
  if (!mode || mode.startsWith("-")) {
    console.error("uso: node tools/dependencias.mjs [--comprobar] <carpeta>");
    process.exit(2);
  }
  await revisar(mode);
}
