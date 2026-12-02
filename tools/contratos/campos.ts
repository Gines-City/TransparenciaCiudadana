// Read every archived minor-contract notice again with the Worker's own code (extractPdfText,
// parseNotice) and compare the result with what /api/contratos publishes. Used to fill in the
// fields added after the notices were first read (tramitación, tipo, plazo, órgano, CPV) and to
// check that a parser change alters nothing else.
//
//   npm run campos -- <pdf dir> <out dir> [--base URL | --api contratos.json]
//
// <pdf dir> holds <id>.pdf copies (from /archivo/contratos/<id>.pdf). Writes to <out dir>:
//   parsed.jsonl   one line per notice: {id, text?, parsed}
//   campos.json    {id: {tramitacion, tipoContrato, duracion, organo, cpv}} for the notices that
//                  parse as the 2020 template (plus adjudicatario where none is published),
//                  ready for POST /admin/contratos/campos
//   informe.txt    per-field differences with the published data, and the values found
// Scans (no text layer) are skipped: their fields stay as they are.

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { extractPdfText } from "../../src/extract";
import { parseNotice } from "../../src/contracts";

const args = process.argv.slice(2);
const option = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const base = (option("--base") ?? "https://transparencia.gines.city").replace(/\/$/, "");
const apiFile = option("--api"); // a saved copy of /api/contratos, instead of fetching it
const [dir, out] = args.filter((a, i) => !a.startsWith("--") && !["--base", "--api"].includes(args[i - 1]));
if (!dir || !out || !existsSync(dir) || !existsSync(out)) {
  console.error("Uso: npm run campos -- <carpeta con los PDF> <carpeta de salida> [--base URL | --api contratos.json]");
  process.exit(2);
}

const FIELDS = ["tramitacion", "tipoContrato", "duracion", "organo", "cpv"] as const;
// Fields that existed before: a parser change must leave them as they are, or explain why.
const CHECKED = ["expediente", "titulo", "adjudicatario", "importe", "fecha", "año", "plantilla", "tipoContrato", "duracion", "organo", "cpv"] as const;

type Row = Record<string, unknown> & { id: string; personaFisica?: boolean };
const apiRows = (apiFile ? JSON.parse(readFileSync(apiFile, "utf8")) : await (await fetch(`${base}/api/contratos`)).json()) as Row[];
const published = new Map(apiRows.map((c) => [c.id, c]));

const parsedLines: string[] = [];
const campos: Record<string, Record<string, string | null>> = {};
const diffs = new Map<string, string[]>();
const values = new Map<string, Map<string, number>>();
let read = 0;
let scans = 0;
let unparsed = 0;

for (const file of readdirSync(dir).filter((f) => f.endsWith(".pdf")).sort()) {
  const id = file.slice(0, -4);
  const bytes = readFileSync(join(dir, file));
  const text = await extractPdfText(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  read += 1;
  if (!text.trim()) {
    scans += 1;
    parsedLines.push(JSON.stringify({ id, scan: true }));
    continue;
  }
  const url = String(published.get(id)?.url ?? `https://ayuntamientodegines.sedelectronica.es/preview-document/${id}`);
  const parsed = parseNotice(text, url) as Row | null;
  parsedLines.push(JSON.stringify({ id, text, parsed }));
  if (!parsed) {
    unparsed += 1;
    continue;
  }
  if (parsed.plantilla === "2020") {
    campos[id] = Object.fromEntries(FIELDS.map((f) => [f, (parsed[f] as string | null | undefined) ?? null]));
    // The awardee only where none is published (the server fills it only where it is empty).
    if (parsed.adjudicatario && published.has(id) && !published.get(id)!.adjudicatario && !published.get(id)!.personaFisica) campos[id].adjudicatario = parsed.adjudicatario as string;
  }
  for (const f of FIELDS) {
    const v = String(parsed[f] ?? "—");
    const counts = values.get(f) ?? new Map<string, number>();
    counts.set(v, (counts.get(v) ?? 0) + 1);
    values.set(f, counts);
  }
  const pub = published.get(id);
  if (!pub) {
    diffs.set("(no publicado)", [...(diffs.get("(no publicado)") ?? []), id]);
    continue;
  }
  for (const f of CHECKED) {
    // Public copies show natural persons by code: their name can't be compared.
    if (f === "adjudicatario" && pub.personaFisica) continue;
    // A field the published record never had (synced before it was kept) is new, not changed.
    if (!(f in pub) && FIELDS.includes(f as (typeof FIELDS)[number])) continue;
    const a = JSON.stringify(pub[f] ?? null);
    const b = JSON.stringify(parsed[f] ?? null);
    if (a !== b) diffs.set(f, [...(diffs.get(f) ?? []), `${id}\n    publicado: ${a}\n    calculado: ${b}`]);
  }
}

writeFileSync(join(out, "parsed.jsonl"), parsedLines.join("\n") + "\n");
writeFileSync(join(out, "campos.json"), JSON.stringify(campos));
const report = [
  `Leídos ${read} PDF: ${scans} escaneados (sin capa de texto, se dejan como están), ${unparsed} sin formato conocido, ${Object.keys(campos).length} con la plantilla de 2020.`,
  `Publicados en ${apiFile ?? `${base}/api/contratos`}: ${published.size}; sin copia en la carpeta: ${[...published.keys()].filter((id) => !existsSync(join(dir, `${id}.pdf`))).length}.`,
  "",
  "== Diferencias con lo publicado ==",
  ...[...diffs].flatMap(([f, list]) => [`-- ${f}: ${list.length}`, ...list.map((l) => `  ${l}`)]),
  "",
  "== Valores encontrados ==",
  ...[...values].flatMap(([f, counts]) => [`-- ${f}: ${counts.size} distintos`, ...[...counts].sort((a, b) => b[1] - a[1]).map(([v, n]) => `  ${String(n).padStart(5)}  ${v}`)])
].join("\n");
writeFileSync(join(out, "informe.txt"), report + "\n");
console.log(report.split("\n").slice(0, 3).join("\n"));
console.log(`Informe completo en ${join(out, "informe.txt")}`);
