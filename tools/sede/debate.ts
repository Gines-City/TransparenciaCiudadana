// Report on the speaking turns of the Pleno minutes (src/plenoDebate.ts): per session and per
// group, overlong turns and lines that look like a speaker but match no councillor.
// Reads the textos.jsonl written by tools/sede/textos.ts.
//   npm run debate -- <dir> [desde=2025-01-01] [out.json]
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isMinutes, parseSession } from "../../src/pleno";
import { parseTurns, type Turno } from "../../src/plenoDebate";

const [dir, ...rest] = process.argv.slice(2);
const since = rest.find((r) => /^\d{4}-\d{2}-\d{2}$/.test(r)) ?? "2025-01-01";
const docs = readFileSync(join(dir, "textos.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { id: string; titulo: string; texto: string });
const all: (Turno & { fecha: string })[] = [];
const unknown: string[] = [];
const perSession: string[] = [];
const key = (t: Turno) => (t.rol === "concejal" ? t.grupo ?? "?" : t.rol);
for (const d of docs) {
  if (!d.texto || !isMinutes(d.texto)) continue;
  const s = parseSession(d.texto, d.id, d.titulo);
  if (!s.fecha || s.fecha < since) continue;
  const { turnos, sinIdentificar } = parseTurns(d.texto);
  all.push(...turnos.map((t) => ({ ...t, fecha: s.fecha! })));
  unknown.push(...sinIdentificar.map((u) => `${s.fecha} ${u}`));
  const by: Record<string, number> = {};
  for (const t of turnos) by[key(t)] = (by[key(t)] ?? 0) + 1;
  perSession.push(`${s.fecha} ${(s.tipo ?? "?").padEnd(14)} puntos:${String(s.puntos.length).padStart(2)} turnos:${String(turnos.length).padStart(3)} ${JSON.stringify(by)}`);
}
console.log(perSession.sort().join("\n"));
const groups: Record<string, { turnos: number; presenta: number; ruegos: number; chars: number }> = {};
for (const t of all) {
  const g = (groups[key(t)] ??= { turnos: 0, presenta: 0, ruegos: 0, chars: 0 });
  g.turnos++;
  g.chars += t.texto.length;
  if (t.presenta) g.presenta++;
  if (t.punto === "ruegos") g.ruegos++;
}
console.log("\nPor grupo:", JSON.stringify(groups));
const long = all.filter((t) => t.texto.length > 3000);
console.log(`\nTurnos de más de 3.000 caracteres: ${long.length}`);
for (const t of long.slice(0, 10)) console.log(`  ${t.fecha} ${t.punto} ${key(t)} ${t.texto.length}: ${t.texto.slice(0, 110)}`);
console.log(`\nLíneas con "D./Dª." sin concejal reconocido: ${unknown.length}`);
for (const u of unknown.slice(0, 40)) console.log("  ?", u);
const out = rest.find((r) => r.endsWith(".json"));
if (out) writeFileSync(out, JSON.stringify(all, null, 1));
