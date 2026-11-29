// Deploy the Worker stamped with the git commit it was built from, so the site's footer
// and /api/status link to the exact source code that is running (AGPL-3.0 section 13).
//
//   npm run deploy                     deploy the current commit
//   npm run deploy -- --allow-unpushed deploy a commit that is not on GitHub yet
//
// It refuses to deploy uncommitted changes: the code running must be the code published.

import { execFileSync, spawnSync } from "node:child_process";

const args = process.argv.slice(2);
const allowUnpushed = args.includes("--allow-unpushed");
const passThrough = args.filter((a) => a !== "--allow-unpushed");
const git = (...a) => execFileSync("git", a, { encoding: "utf8" }).trim();

const dirty = git("status", "--porcelain");
if (dirty) {
  console.error("Hay cambios sin confirmar; haz commit antes de desplegar:\n" + dirty);
  process.exit(1);
}
const commit = git("rev-parse", "HEAD");
git("fetch", "--quiet", "origin");
const published = git("branch", "-r", "--contains", commit);
if (!published && !allowUnpushed) {
  console.error(`El commit ${commit.slice(0, 7)} no está en GitHub. Haz push primero (o usa --allow-unpushed).`);
  process.exit(1);
}

console.log(`Desplegando ${commit.slice(0, 7)}…`);
const result = spawnSync("npx", ["wrangler", "deploy", "--define", `GIT_COMMIT:"${commit}"`, ...passThrough], { stdio: "inherit" });
process.exit(result.status ?? 1);
