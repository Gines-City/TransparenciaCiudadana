// Read archived regulations again with the Worker's own code (extractPdfPages, readRegulation)
// and write what /normativa/<slug> would show, to read it and to check it letter by letter
// against the PDF (tools/normativa/fidelidad.py).
//
//   npm run normativa -- <pdf dir> <out dir> [--api normativa.json]
//
// <pdf dir> holds <id>.pdf copies (from /archivo/normativa/<id>.pdf); normativa.json is a saved
// copy of /api/normativa, for the slugs. Writes to <out dir>, per regulation:
//   <slug>.md     the structure and text as the page shows it
//   <slug>.json   {raw, text, regulation}: the PDF text, the text after cleaning, the parse
// Scans (no text layer) are skipped: their text comes from OCR.

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { extractPdfPages } from "../../src/extract";
import { readRegulation, type Norma } from "../../src/normativa";

const args = process.argv.slice(2);
const option = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const [dir, out] = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--api");
if (!dir || !out || !existsSync(dir) || !existsSync(out)) {
  console.error("Uso: npm run normativa -- <carpeta con los PDF> <carpeta de salida> [--api normativa.json]");
  process.exit(2);
}
const api = option("--api");
const normas = new Map(((api ? JSON.parse(readFileSync(api, "utf8")) : []) as Norma[]).map((n) => [n.id, n]));
const only = option("--solo");

for (const file of readdirSync(dir).filter((f) => f.endsWith(".pdf")).sort()) {
  const id = file.slice(0, -4);
  const norma = normas.get(id);
  const name = norma?.slug ?? id;
  if (only && !name.includes(only)) continue;
  const buffer = readFileSync(join(dir, file));
  const pages = await extractPdfPages(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength), { pages: 400, tight: true });
  if (pages.join("").replace(/\s+/g, "").length < 200) {
    console.log(`${name}: escaneado, sin texto`);
    continue;
  }
  const r = await readRegulation(pages);
  const md = [
    `# ${r.regulation.titulo ?? "(sin título)"}`,
    "",
    ...r.regulation.bloques.flatMap((b) => [`## ${b.etiqueta}${b.titulo ? `. ${b.titulo}` : ""}  {#${b.ancla}}`, "", ...b.parrafos.flatMap((p) => [p, ""])]),
    ...(r.regulation.anuncio.length ? ["---", "ANUNCIO:", "", ...r.regulation.anuncio.flatMap((p) => [p, ""])] : [])
  ].join("\n");
  writeFileSync(join(out, `${name}.md`), md);
  writeFileSync(join(out, `${name}.json`), JSON.stringify({ id, raw: r.raw, text: r.text, shifted: r.shifted, regulation: r.regulation }));
  const arts = r.regulation.bloques.filter((b) => b.tipo === "articulo").length;
  console.log(`${name}: ${r.regulation.bloques.length} bloques, ${arts} artículos${r.shifted ? ", texto desplazado" : ""}`);
}
