// Reproduce what the site shows for one document, from its archived copy and with the
// same code the Worker runs (src/extract.ts).
//
//   npm run replicar -- <id>                 a board notice (its id, as in /p/<id>)
//   npm run replicar -- BOP-SE-2026-229011   a BOP notice
//   npm run replicar -- contratos/<id>       a minor-contract notice
//   options: --base <url>   another instance (default https://transparencia.gines.city)
//            --texto        also save the extracted text to replicar-<id>.txt
//            --ia           also save the exact AI request to replicar-<id>.ia.json; with
//                           CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN set, send it to
//                           Workers AI and show the new summary next to the published one
//
// Steps: 1) download the copy and its record, check the SHA-256; 2) extract the text in
// reading order; 3) recompute the case-file and resolution numbers and the agenda items
// and compare them with what the site publishes. The summary itself is written by a
// language model, so a new run gives an equivalent text, not an identical one.

import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import {
  EXTRACTION_PROMPT,
  EXTRACTION_SCHEMA,
  extractPdfText,
  findReferences,
  normalizeExtraction,
  promptVersion,
  SUMMARY_MODEL
} from "../src/extract";
import { parseNotice } from "../src/contracts";

type Published = {
  resumen?: string;
  procedimiento?: string;
  expedientes?: string[];
  resoluciones?: string[];
  detalles?: { datos: unknown[]; puntos: { numero: number; texto: string; apartado?: string; expediente?: string }[] };
  ia?: { modelo: string; prompt: string; generadoEn: string };
};

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const option = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const base = (option("--base") ?? "https://transparencia.gines.city").replace(/\/$/, "");
const id = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--base");
if (!id) {
  console.error("Uso: npm run replicar -- <id del anuncio | CVE del BOP> [--texto] [--ia] [--base URL]");
  process.exit(2);
}
const isBop = /^BOP-/i.test(id);
const contractId = id.match(/^contratos?\/([0-9a-f-]{36})$/)?.[1];

let failures = 0;
const ok = (message: string) => console.log(`  ✓ ${message}`);
const bad = (message: string) => {
  failures += 1;
  console.log(`  ✗ ${message}`);
};

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return (await response.json()) as T;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const sorted = (list: string[] | undefined) => [...(list ?? [])].sort();

console.log(`Replicando ${id} desde ${base}\n`);

// 1. The archived copy and its record.
console.log("1. Copia archivada");
const recordPath = isBop ? `/archivo/bop/${id.toUpperCase()}.json` : contractId ? `/archivo/contratos/${contractId}.json` : `/archivo/${id}.json`;
const record = await getJson<{ archivo: string; sha256: string; bytes: number; enlace?: string; guardadoEn: string }>(base + recordPath);
const copyUrl = `${base}/archivo/${record.archivo.replace(/^documentos\//, "")}`;
const file = Buffer.from(await (await fetch(copyUrl)).arrayBuffer());
const hash = createHash("sha256").update(file).digest("hex");
console.log(`  copia:     ${copyUrl}`);
console.log(`  guardada:  ${record.guardadoEn}${record.enlace ? `, desde ${record.enlace}` : ""}`);
if (hash === record.sha256) ok(`SHA-256 coincide con el registro: ${hash}`);
else bad(`SHA-256 distinto: registro ${record.sha256}, archivo ${hash}`);
if (file.length !== record.bytes) bad(`tamaño distinto: registro ${record.bytes}, archivo ${file.length}`);

// 2. Text in reading order.
console.log("\n2. Texto del PDF");
const text = await extractPdfText(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
console.log(`  ${text.length} caracteres${text ? "" : " (sin capa de texto: es un escaneo)"}`);
if (flag("--texto")) {
  writeFileSync(`replicar-${id}.txt`, text);
  console.log(`  guardado en replicar-${id}.txt`);
}

// 3. Deterministic outputs, compared with what the site publishes.
console.log("\n3. Datos que no escribe la IA");
if (contractId) {
  // Minor contracts: no AI at all; the fields are parsed from the notice text.
  const published = (await getJson<Record<string, unknown>[]>(`${base}/api/contratos`)).find((c) => c.id === contractId);
  const parsed = parseNotice(text, String(published?.url ?? record.enlace ?? "")) as Record<string, unknown> | null;
  if (!published && !parsed) ok(`sin datos en ninguno de los dos: ${text ? "formato de anuncio desconocido" : "es un escaneo sin texto"}, pendiente de revisión manual (el sitio no lo publica)`);
  else if (!published) bad("este programa extrae datos, pero el contrato no está en /api/contratos");
  else if (!parsed) bad("el texto no tiene un formato de anuncio conocido");
  else
    for (const field of ["expediente", "titulo", "unidad", "adjudicatario", "importe", "fecha"]) {
      if (same(parsed[field], published[field])) ok(`${field}: ${parsed[field] ?? "—"}`);
      else bad(`${field}: calculado ${JSON.stringify(parsed[field])}, publicado ${JSON.stringify(published[field])}`);
    }
  console.log(failures ? `\n${failures} diferencia(s).` : "\nTodo coincide.");
  process.exit(failures ? 1 : 0);
}
const published: Published | undefined = isBop
  ? (await getJson<({ cve: string } & Published)[]>(`${base}/api/bop`)).find((n) => n.cve === id.toUpperCase())
  : (await getJson<({ id: string } & Published)[]>(`${base}/api/entries`)).find((e) => e.id === id);
if (!published) {
  bad("la publicación ya no está en la API (solo se publican las más recientes)");
} else {
  const refs = findReferences(text);
  if (same(sorted(refs.expedientes), sorted(published.expedientes))) ok(`expedientes: ${refs.expedientes.join(", ") || "ninguno"}`);
  else bad(`expedientes: calculados ${refs.expedientes.join(", ") || "—"}; publicados ${(published.expedientes ?? []).join(", ") || "—"}`);
  if (same(sorted(refs.resoluciones), sorted(published.resoluciones))) ok(`resoluciones: ${refs.resoluciones.join(", ") || "ninguna"}`);
  else bad(`resoluciones: calculadas ${refs.resoluciones.join(", ") || "—"}; publicadas ${(published.resoluciones ?? []).join(", ") || "—"}`);

  // The model only says which items exist; their wording comes from the PDF. Feeding the
  // published item numbers back through the same code must give the same items.
  const puntos = published.detalles?.puntos ?? [];
  if (puntos.length) {
    const rebuilt = normalizeExtraction({ resumen: "-", datos: [], puntos }, text)?.detalles.puntos ?? [];
    const differing = puntos.filter((p, i) => !same(p, rebuilt[i]));
    if (!differing.length) ok(`orden del día: ${puntos.length} puntos, texto idéntico al del PDF`);
    else for (const p of differing.slice(0, 5)) bad(`punto ${p.numero}: publicado «${p.texto.slice(0, 80)}», calculado «${rebuilt.find((r) => r.numero === p.numero)?.texto.slice(0, 80) ?? "—"}»`);
  } else if (!isBop) {
    console.log("  orden del día: el documento no tiene lista numerada");
  }

  // 4. AI-written parts: show what produced them, optionally run them again.
  if (!isBop) {
    console.log("\n4. Resumen (IA)");
    const version = await promptVersion();
    if (published.ia) {
      console.log(`  publicado con ${published.ia.modelo}, instrucciones ${published.ia.prompt}, el ${published.ia.generadoEn}`);
      if (published.ia.prompt !== version) console.log(`  (las instrucciones actuales son la versión ${version}; las anteriores están en el historial de src/extract.ts)`);
    } else {
      console.log("  publicado antes de que se registrara el modelo y la versión de las instrucciones");
    }
    console.log(`  publicado: ${published.resumen ?? "—"}`);
    if (flag("--ia")) {
      const request = {
        model: SUMMARY_MODEL,
        messages: [
          { role: "system", content: EXTRACTION_PROMPT },
          { role: "user", content: `Título en el tablón: ${published.procedimiento ?? ""}\n\n${text}` }
        ],
        max_tokens: 2500,
        response_format: { type: "json_schema", json_schema: EXTRACTION_SCHEMA }
      };
      writeFileSync(`replicar-${id}.ia.json`, JSON.stringify(request, null, 2));
      console.log(`  petición exacta guardada en replicar-${id}.ia.json (versión de instrucciones ${version})`);
      const account = process.env.CLOUDFLARE_ACCOUNT_ID;
      const token = process.env.CLOUDFLARE_API_TOKEN;
      if (account && token) {
        const { model, ...input } = request;
        const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`, {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: JSON.stringify(input)
        });
        const body = (await response.json()) as { result?: { response?: unknown } };
        const raw = body.result?.response;
        const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
        const redo = parsed ? normalizeExtraction(parsed, text) : null;
        console.log(`  nuevo:     ${redo?.resumen ?? `(respuesta no válida: HTTP ${response.status})`}`);
      } else {
        console.log("  para repetirlo con Workers AI, define CLOUDFLARE_ACCOUNT_ID y CLOUDFLARE_API_TOKEN");
      }
    }
  }
}

console.log(failures ? `\n${failures} diferencia(s).` : "\nTodo coincide.");
process.exit(failures ? 1 : 0);
