// Runs the TypeScript tests (tests/*.test.ts), bundled with the same aliases as the Worker: they
// are read from wrangler.toml, so a new instance file never has to be added in two places.
//
//   npm run test:ts                    all
//   npm run test:ts -- worker salud    only the files whose name contains one of these

import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, rmSync } from "node:fs";

const OUT = ".replicar/tests";
const only = process.argv.slice(2);
const files = readdirSync("tests").filter((f) => f.endsWith(".test.ts") && (!only.length || only.some((o) => f.includes(o))));
if (!files.length) {
  console.error("Ningún test con ese nombre");
  process.exit(1);
}

// The [alias] table of wrangler.toml, without the Node modules the Worker replaces with nothing.
const table = readFileSync("wrangler.toml", "utf8").split(/^\[alias\]$/m)[1]?.split(/^\[/m)[0] ?? "";
const alias = Object.fromEntries([...table.matchAll(/^"([^"]+)"\s*=\s*"([^"]+)"/gm)].map((m) => [m[1], m[2]]).filter(([name]) => name !== "fs" && name !== "path"));

rmSync(OUT, { recursive: true, force: true });
await build({
  entryPoints: files.map((f) => `tests/${f}`),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  outdir: OUT,
  outExtension: { ".js": ".mjs" },
  logLevel: "error",
  // Text shaping for the preview images: its WebAssembly only loads in the Workers runtime.
  alias: { ...alias, harfbuzzjs: "./src/shims/empty.js", "cloudflare:email": "./tests/apoyo/cloudflare-email.ts" },
  loader: { ".ttf": "binary", ".jpg": "binary", ".wasm": "binary" },
  define: { "process.env.SATORI_STANDALONE": '"0"', "process.env.JEST_WORKER_ID": '"build"', GIT_COMMIT: `"${"0".repeat(40)}"` },
  external: ["canvas", "@napi-rs/canvas"],
  banner: { js: "import{createRequire as crearRequire}from'module';const require=crearRequire(import.meta.url);" }
});
const run = spawnSync(process.execPath, ["--test", ...files.map((f) => `${OUT}/${f.replace(/\.ts$/, ".mjs")}`)], { stdio: "inherit" });
process.exit(run.status ?? 1);
