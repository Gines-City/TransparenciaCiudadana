import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// What must agree between files that nothing else compares: a cron with no job, or a workflow
// nobody watches, fails in silence.
const worker = readFileSync("src/worker.ts", "utf8");
const constant = (name: string) => worker.match(new RegExp(`const ${name} = "([^"]+)"`))?.[1];

test("every cron in wrangler.toml has its job, and every job its cron", () => {
  const crons = JSON.parse(readFileSync("wrangler.toml", "utf8").match(/^crons = (\[.*\])$/m)![1]) as string[];
  const schedule = [...worker.match(/const SCHEDULE = [\s\S]*?\n\];/)![0].matchAll(/cron: ([A-Z_]+)/g)].map((m) => constant(m[1]));
  assert.deepEqual([...crons].sort(), [...schedule, constant("REPASO_CRON")].sort());
});

test("the health check watches every scheduled workflow", () => {
  const dir = ".github/workflows";
  const scheduled = readdirSync(dir).filter((f) => /^ {2}schedule:/m.test(readFileSync(join(dir, f), "utf8")));
  const watched = [...worker.matchAll(/\["([\w-]+\.yml)", "/g)].map((m) => m[1]);
  assert.deepEqual(scheduled.filter((f) => !watched.includes(f)), []);
});

test("every data file of the instance parses", () => {
  for (const f of readdirSync("instancias", { recursive: true }) as string[]) if (f.endsWith(".json")) assert.doesNotThrow(() => JSON.parse(readFileSync(join("instancias", f), "utf8")), f);
});

test("tools/publicar.sh: a push that loses the race is rebased and sent again; broken JSON is refused", () => {
  const script = resolve("tools/publicar.sh");
  const root = mkdtempSync(join(tmpdir(), "publicar-"));
  const env = { ...process.env, PUBLICAR_PAUSA: "0", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
  const git = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { cwd, env, encoding: "utf8", stdio: "pipe" });
  git(root, "init", "-q", "--bare", "-b", "main", "origin.git");
  git(root, "clone", "-q", "origin.git", "a");
  const [a, b] = [join(root, "a"), join(root, "b")];
  writeFileSync(join(a, "x.json"), "[1]");
  git(a, "checkout", "-q", "-B", "main");
  git(a, "add", ".");
  git(a, "commit", "-q", "-m", "0");
  git(a, "push", "-q", "-u", "origin", "main");
  git(root, "clone", "-q", "origin.git", "b");
  const publish = (cwd: string, message: string, file: string) => spawnSync("bash", [script, message, file], { cwd, env, encoding: "utf8" });
  writeFileSync(join(a, "a.json"), "[]");
  writeFileSync(join(b, "b.json"), "[]");
  writeFileSync(join(b, "x.json"), "[2]"); // changed and not asked for: must not get in the way
  assert.equal(publish(a, "de a", "a.json").status, 0);
  const second = publish(b, "de b", "b.json");
  assert.equal(second.status, 0, second.stderr);
  assert.deepEqual(git(join(root, "origin.git"), "log", "--format=%s", "main").trim().split("\n"), ["de b", "de a", "0"]);
  assert.match(publish(b, "nada", "b.json").stdout, /Sin cambios/);
  writeFileSync(join(b, "b.json"), "[");
  assert.equal(publish(b, "roto", "b.json").status, 1);
});

test("only GitHub's own actions run in the workflows, and Python packages come with their hash", () => {
  for (const f of readdirSync(".github/workflows")) {
    const text = readFileSync(join(".github/workflows", f), "utf8");
    for (const [, action] of text.matchAll(/uses: (\S+)/g)) assert.match(action, /^actions\//, f);
    for (const [line] of text.matchAll(/pip" install.*/g)) assert.match(line, /--require-hashes/, f);
  }
});
