// Text of every PDF downloaded by tools/sede/descargar.py, in reading order, with the same
// code the Worker uses (src/extract.ts), all pages. Writes <dir>/textos.jsonl.
//   npm run textos -- <dir>
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { extractPdfText } from "../../src/extract";

const dir = process.argv[2];
const list = JSON.parse(readFileSync(join(dir, "lista.json"), "utf8")) as { id: string; enlace: string; titulo: string }[];
const lines: string[] = [];
let empty = 0;
for (const doc of list) {
  const file = join(dir, `${doc.id}.pdf`);
  if (!existsSync(file)) continue;
  const bytes = readFileSync(file);
  let texto = "";
  try {
    texto = await extractPdfText(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), { pages: 400, chars: 2_000_000 });
  } catch (error) {
    console.error("failed", doc.id, error instanceof Error ? error.message : error);
  }
  if (!texto) empty += 1;
  lines.push(JSON.stringify({ ...doc, texto }));
}
writeFileSync(join(dir, "textos.jsonl"), lines.join("\n") + "\n");
console.log(`${lines.length} documents, ${empty} without text`);
