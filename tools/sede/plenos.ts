// Parse every Pleno minutes text (tools/sede/textos.ts output) with src/pleno.ts.
//   npm run plenos -- <dir> [out.json]        prints one line per session
//   npm run plenos -- <dir> --detalle <numero> prints one session in full
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { completeGroups, isMinutes, parseSession, type Sesion } from "../../src/pleno";

const [dir, ...rest] = process.argv.slice(2);
const docs = readFileSync(join(dir, "textos.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { id: string; titulo: string; enlace: string; texto: string });
const sessions: (Sesion & { enlace: string; titulo: string })[] = [];
for (const d of docs) {
  if (!d.texto || !isMinutes(d.texto)) continue;
  sessions.push({ ...parseSession(d.texto, d.id, d.titulo), enlace: d.enlace, titulo: d.titulo });
}
// The same minutes are sometimes published twice (and censored versions): keep one per date+number.
const seen = new Map<string, (typeof sessions)[number]>();
for (const s of sessions) {
  const key = `${s.fecha}|${s.numero}`;
  const prev = seen.get(key);
  if (!prev || (/censurad/i.test(prev.titulo) && !/censurad/i.test(s.titulo))) seen.set(key, s);
}
const unique = completeGroups([...seen.values()]).sort((a, b) => (a.fecha ?? "").localeCompare(b.fecha ?? ""));
const detail = rest.indexOf("--detalle");
if (detail >= 0) {
  const s = unique.find((x) => x.numero === rest[detail + 1] || x.fecha === rest[detail + 1]);
  console.log(JSON.stringify(s, null, 1));
} else {
  for (const s of unique) {
    const voted = s.puntos.filter((p) => p.aFavor.length || p.unanimidad).length;
    const byGroup: Record<string, number> = {};
    for (const q of s.intervenciones) byGroup[q.grupo ?? "?"] = (byGroup[q.grupo ?? "?"] ?? 0) + 1;
    const seats = Object.entries(s.grupos).map(([g, l]) => `${g}:${l.length}`).join(" ");
    console.log(`${s.fecha ?? "????-??-??"} ${(s.numero ?? "-").padEnd(9)} ${(s.tipo ?? "?").padEnd(14)} [${seats}] aus:${s.ausentes.length} items:${s.puntos.length} voted:${voted} mociones:${s.puntos.filter((p) => p.tipo === "mocion").length} q:${JSON.stringify(byGroup)}`);
  }
  console.log(`${unique.length} sessions (${sessions.length} documents with text)`);
  const out = rest.find((r) => r.endsWith(".json"));
  if (out) writeFileSync(out, JSON.stringify(unique, null, 1));
}
