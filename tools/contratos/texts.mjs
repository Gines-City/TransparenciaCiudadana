// Extract reading-order text of every PDF in a directory to JSON lines: {id, pages, text}.
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import fs from "node:fs";
import path from "node:path";
const [dir, out] = process.argv.slice(2);
const done = new Set(fs.existsSync(out) ? fs.readFileSync(out, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).id) : []);
const sink = fs.createWriteStream(out, { flags: "a" });
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".pdf"))) {
  const id = file.slice(0, -4);
  if (done.has(id)) continue;
  try {
    const pdf = await getDocument({ data: new Uint8Array(fs.readFileSync(path.join(dir, file))), useSystemFonts: false, isEvalSupported: false, verbosity: 0 }).promise;
    const pages = [];
    for (let p = 1; p <= Math.min(pdf.numPages, 4); p++) {
      const { items } = await (await pdf.getPage(p)).getTextContent();
      const runs = items.filter((i) => i.str && i.str.trim() && Math.abs(i.transform[1]) < 1e-3 && Math.abs(i.transform[2]) < 1e-3)
        .map((i) => ({ s: i.str, x: i.transform[4], y: i.transform[5], h: Math.abs(i.transform[3]) || 10 }));
      runs.sort((a, b) => b.y - a.y || a.x - b.x);
      const lines = [];
      for (const r of runs) {
        const l = lines[lines.length - 1];
        if (l && Math.abs(l.y - r.y) <= Math.max(2, r.h * 0.4)) l.runs.push(r); else lines.push({ y: r.y, runs: [r] });
      }
      pages.push(lines.map((l) => l.runs.sort((a, b) => a.x - b.x).map((r) => r.s).join(" ").replace(/\s+/g, " ").trim()).join("\n"));
    }
    sink.write(JSON.stringify({ id, pages: pdf.numPages, text: pages.join("\n\n") }) + "\n");
  } catch (e) {
    sink.write(JSON.stringify({ id, error: String(e) }) + "\n");
  }
}
sink.end();
