// Deploy the Worker stamped with the git commit it was built from, so the site's footer
// and /api/status link to the exact source code that is running (AGPL-3.0 section 13).
//
//   npm run deploy                     deploy the current commit
//   npm run deploy -- --allow-unpushed deploy a commit that is not on GitHub yet
//
// It refuses to deploy uncommitted changes: the code running must be the code published.
// In Cloudflare Workers Builds (every push to main) the commit comes from the build itself.
//
// Before: the types and the tests. A commit that fails them (also one made by a workflow, whose
// data the pages are built from) is not deployed, and the site stays as it was.
// After: the public pages are asked for (tools/humo.mjs). If one that worked before now fails,
// the previous version is put back and the build fails.

import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { comprobarSitio, estado } from "./humo.mjs";

const args = process.argv.slice(2);
const allowUnpushed = args.includes("--allow-unpushed");
const passThrough = args.filter((a) => a !== "--allow-unpushed");
const git = (...a) => execFileSync("git", a, { encoding: "utf8" }).trim();

let commit = process.env.WORKERS_CI_COMMIT_SHA;
if (commit) {
  console.log("Workers Builds: el commit lo da la propia compilación desde GitHub.");
} else {
  const dirty = git("status", "--porcelain");
  if (dirty) {
    console.error("Hay cambios sin confirmar; haz commit antes de desplegar:\n" + dirty);
    process.exit(1);
  }
  commit = git("rev-parse", "HEAD");
  git("fetch", "--quiet", "origin");
  const published = git("branch", "-r", "--contains", commit);
  if (!published && !allowUnpushed) {
    console.error(`El commit ${commit.slice(0, 7)} no está en GitHub. Haz push primero (o usa --allow-unpushed).`);
    process.exit(1);
  }
}
if (!/^[0-9a-f]{40}$/.test(commit)) {
  console.error(`Commit no válido: ${commit}`);
  process.exit(1);
}

const run = (command, ...a) => spawnSync(command, a, { stdio: "inherit" }).status ?? 1;
for (const script of ["typecheck", "test:ts"]) {
  if (run("npm", "run", "--silent", script) !== 0) {
    console.error(`No se despliega: falla «npm run ${script}».`);
    process.exit(1);
  }
}

// Only the main instance is checked: another one's config (--config) has its own address.
const site = passThrough.some((a) => a.startsWith("--config") || a === "-c" || a === "--dry-run") ? null : (readFileSync("wrangler.toml", "utf8").match(/^SITE_URL\s*=\s*"([^"]+)"/m)?.[1] ?? null);
const before = site ? new Set((await comprobarSitio(site, { intentos: 2 })).map((p) => p.path)) : new Set();

console.log(`Desplegando ${commit.slice(0, 7)}…`);
const deployed = run("npx", "wrangler", "deploy", "--define", `GIT_COMMIT:"${commit}"`, ...passThrough);
if (deployed !== 0 || !site) process.exit(deployed);

// The new version takes a few seconds to answer everywhere.
let live = false;
for (let n = 0; n < 12 && !live; n += 1) {
  await new Promise((resolve) => setTimeout(resolve, 5000));
  live = await estado(site).then((s) => s.codigo?.commit === commit, () => false);
}
const problems = await comprobarSitio(site);
// Not a reason to go back: what already failed before, and what could not be reached from here.
const broken = problems.filter((p) => !before.has(p.path) && !p.sinRespuesta);
for (const p of problems) console.error(`${p.path}: ${p.detalle}`);
if (!broken.length) {
  console.log(live ? `En marcha: ${site} sirve ${commit.slice(0, 7)}.` : `Desplegado; ${site}/api/status aún no muestra el commit.`);
  process.exit(0);
}
console.error("La versión nueva falla: se vuelve a la anterior.");
if (run("npx", "wrangler", "rollback", "--yes", "--message", `Vuelta atrás automática: ${commit.slice(0, 7)} falla en ${broken.map((p) => p.path).join(", ")}`.slice(0, 100)) !== 0)
  console.error("No se pudo volver atrás: hazlo desde el panel de Cloudflare (Workers › Deployments) o con «npx wrangler rollback».");
process.exit(1);
