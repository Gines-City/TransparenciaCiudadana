// Reading scanned notices (PDFs whose pages are photos, with no text layer). The page images
// are taken straight out of the PDF (scanners store them as JPEG, /DCTDecode), so nothing has
// to be rendered, and a vision model transcribes them. The transcription then goes through the
// same summary, reference and personal-data steps as any other text; it is never stored or
// shown, and the summary prompt already forbids naming private individuals.
//
// Only the first OCR_PAGES pages are read: enough to say what the notice is, and it keeps both
// the cost and the personal data that passes through the model down. Long lists are cut to
// their first rows for the same reasons.

export const OCR_MODEL = "@cf/qwen/qwen3.8-27b";
// Neurons per token, from the model's published price.
export const OCR_NEURONS = { input: 40909 / 1e6, output: 290909 / 1e6 };
export const OCR_PAGES = 2;
const MAX_OUTPUT_TOKENS = 2000;
// A full A4 page at 300 dpi is ~2500×3500; logos and signatures are much smaller.
const MIN_PAGE_SIDE = 1000;

const OCR_PROMPT = `Estas imágenes son las primeras páginas escaneadas de un documento publicado por un ayuntamiento español.
Transcribe su texto literalmente, en orden de lectura, sin resumir, traducir ni comentar.
- Encabezados, títulos y párrafos: completos.
- Tablas y listas: los encabezados de columna y como máximo las 8 primeras filas, con las columnas separadas por " | "; después escribe "[… y N filas más]" con el número aproximado de filas que faltan.
- Sellos, firmas y códigos de verificación: omítelos.
- Si algo no se lee, escribe [ilegible].
Responde solo con la transcripción.`;

export type ScanPage = { bytes: Uint8Array; width: number; height: number };

const latin1 = new TextDecoder("latin1");

// The JPEG page images of a PDF, in file order (which is page order for scanner output).
export function scanPages(buffer: ArrayBuffer, max = OCR_PAGES, skip = 0): ScanPage[] {
  const bytes = new Uint8Array(buffer);
  const text = latin1.decode(bytes); // one char per byte, so indexes match
  const pages: ScanPage[] = [];
  const dictRe = /<<((?:(?!>>\s*stream)[\s\S]){0,2000}?\/DCTDecode[\s\S]{0,2000}?)>>\s*stream\r?\n/g;
  for (const m of text.matchAll(dictRe)) {
    const dict = m[1];
    if (!/\/Subtype\s*\/Image/.test(dict)) continue;
    const width = Number(dict.match(/\/Width\s+(\d+)/)?.[1] ?? 0);
    const height = Number(dict.match(/\/Height\s+(\d+)/)?.[1] ?? 0);
    if (Math.max(width, height) < MIN_PAGE_SIDE) continue;
    const start = m.index! + m[0].length;
    // "/Length 14 0 R" is a reference to the length, not a length: \b keeps the digits whole, or
    // the regex backtracks to "/Length 1" (a 1-byte "image", 3515ea6a's third page).
    const direct = dict.match(/\/Length\s+(\d+)\b(?!\s+\d+\s+R)/)?.[1];
    let end = direct ? start + Number(direct) : text.indexOf("endstream", start);
    if (end <= start || end > bytes.length) continue;
    if (!direct) while (end > start && (bytes[end - 1] === 0x0a || bytes[end - 1] === 0x0d)) end -= 1;
    const jpeg = bytes.subarray(start, end);
    if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) continue;
    if (skip > 0) {
      skip -= 1;
      continue;
    }
    pages.push({ bytes: jpeg, width, height });
    if (pages.length >= max) break;
  }
  return pages;
}

function dataUri(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:image/jpeg;base64,${btoa(binary)}`;
}

// Regulations are shown in full, so their scanned pages are transcribed whole, one per call.
const FULL_PAGE_PROMPT = `Esta imagen es una página escaneada de una norma municipal (ordenanza, reglamento, estatutos) publicada por un ayuntamiento español.
Transcribe todo su texto literalmente, en orden de lectura, sin resumir, traducir, corregir ni comentar.
Mantén una línea por párrafo, encabezado o elemento de lista, y conserva la numeración ("Artículo 5.", "a)", "1.").
Omite sellos, firmas, números de página, encabezados y pies de página repetidos y códigos de verificación.
Si algo no se lee, escribe [ilegible]. Responde solo con la transcripción.`;
export const FULL_PAGE_MAX_NEURONS = 1400;

export async function transcribePage(ai: Ai, page: ScanPage): Promise<OcrResult> {
  const response = (await ai.run(OCR_MODEL as Parameters<Ai["run"]>[0], {
    messages: [{ role: "user", content: [{ type: "text", text: FULL_PAGE_PROMPT }, { type: "image_url", image_url: { url: dataUri(page.bytes) } }] }],
    max_completion_tokens: 3500,
    reasoning_effort: "low",
    temperature: 0
  } as never)) as { response?: string; choices?: { message?: { content?: string } }[]; usage?: OcrResult["usage"] };
  const text = (response.choices?.[0]?.message?.content ?? response.response ?? "").trim();
  return { text: plainOcrText(text), usage: response.usage };
}

export type OcrResult = { text: string; usage?: { prompt_tokens?: number; completion_tokens?: number } };

export async function transcribe(ai: Ai, pages: ScanPage[]): Promise<OcrResult> {
  const response = (await ai.run(OCR_MODEL as Parameters<Ai["run"]>[0], {
    messages: [
      {
        role: "user",
        content: [{ type: "text", text: OCR_PROMPT }, ...pages.map((p) => ({ type: "image_url", image_url: { url: dataUri(p.bytes) } }))]
      }
    ],
    max_completion_tokens: MAX_OUTPUT_TOKENS,
    reasoning_effort: "low",
    temperature: 0
  } as never)) as {
    response?: string;
    choices?: { message?: { content?: string } }[];
    usage?: OcrResult["usage"];
  };
  const text = (response.choices?.[0]?.message?.content ?? response.response ?? "").trim();
  return { text: plainOcrText(text), usage: response.usage };
}

// The model sometimes answers in Markdown: a code fence around it, the scan's bold as
// "**742,5 €**", headings as "# DECRETO". The parsers expect plain text (the bold broke the
// amount of contract 855e69a4), so the marks are dropped; a lone "*" may be real text.
export function plainOcrText(text: string): string {
  return text
    .replace(/^```\w*\n?|```$/g, "")
    .replace(/\*\*|__/g, "")
    .replace(/^#{1,6}\s+/gm, "")
    .trim();
}
