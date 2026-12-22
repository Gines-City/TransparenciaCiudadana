// Stand-ins for what the Worker talks to: KV, R2, the AI and the network, all in memory, so the
// tests can run the real scheduled handler and make any of them fail.

export function kvFalso(initial: Record<string, unknown> = {}) {
  const data = new Map<string, string>(Object.entries(initial).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
  const kv = {
    get: async (k: string) => data.get(k) ?? null,
    put: async (k: string, v: string) => void data.set(k, v),
    delete: async (k: string) => void data.delete(k),
    list: async ({ prefix = "" } = {}) => ({ keys: [...data.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true })
  } as unknown as KVNamespace;
  return { kv, data, json: (k: string) => JSON.parse(data.get(k) ?? "null") };
}

export function r2Falso() {
  const data = new Map<string, Uint8Array>();
  const bytes = async (v: unknown) => new Uint8Array(await new Response(v as BodyInit).arrayBuffer());
  const bucket = {
    get: async (k: string) => {
      const v = data.get(k);
      return v ? { key: k, body: v, arrayBuffer: async () => v.slice().buffer, text: async () => new TextDecoder().decode(v), json: async () => JSON.parse(new TextDecoder().decode(v)) } : null;
    },
    put: async (k: string, v: unknown) => (data.set(k, await bytes(v)), { key: k }),
    delete: async (k: string | string[]) => void [k].flat().forEach((x) => data.delete(x)),
    list: async ({ prefix = "" } = {}) => ({ objects: [...data.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key })), truncated: false })
  } as unknown as R2Bucket;
  return { bucket, data };
}

// A one-page PDF with a text layer.
export function pdf(text: string): Uint8Array {
  const lines = text.match(/.{1,80}/g) ?? [];
  const stream = `BT /F1 11 Tf 50 780 Td 14 TL ${lines.map((l) => `(${l.replace(/[()\\]/g, "\\$&")}) Tj T*`).join(" ")} ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"
  ];
  let out = "%PDF-1.4\n";
  const offsets = objects.map((o, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(out);
}

export const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const SEDE = "https://ayuntamientodegines.sedelectronica.es";

// The e-office's board, with a preview page and a PDF per notice. `rota(url)` decides, for each
// request, what goes wrong: a status, "corte" (the connection drops) or nothing.
export type Red = { avisos: number[]; rota: (url: string) => number | "corte" | undefined; pedidas: string[]; otras: (url: string) => Response | undefined };
export function redFalsa(): Red {
  const red: Red = { avisos: [], rota: () => undefined, pedidas: [], otras: () => undefined };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const { url } = new Request(input, init);
    red.pedidas.push(url);
    const wrong = red.rota(url);
    if (wrong === "corte") throw new TypeError("fetch failed");
    if (wrong) return new Response("", { status: wrong });
    const other = red.otras(url);
    if (other) return other;
    if (url === `${SEDE}/board/`)
      return new Response(
        `<table><tbody>${red.avisos.map((n) => `<tr><td class="class_name"><a href="${SEDE}/preview-document/${uuid(n)}">x</a></td><td class="class_folderName"><span>Convocatoria ${n}</span></td><td class="class_boardCategory"><span>Anuncios</span></td><td class="class_dateFrom"><span>22/12/2026</span></td><td class="class_description"><span>d</span></td></tr>`).join("")}</tbody></table>`
      );
    const preview = url.match(/preview-document\/([0-9a-f-]{36})/);
    if (preview) return new Response(`<h1>Documento</h1><a href="${SEDE}/?x=${preview[1]}">Descargar una copia</a>`, { headers: { "set-cookie": "JSESSIONID=1" } });
    const file = url.match(/\?x=([0-9a-f-]{36})/);
    if (file) return new Response(pdf(`Anuncio del expediente 938/2026 sobre las obras de la piscina municipal, documento ${file[1]}.`), { headers: { "content-type": "application/pdf" } });
    if (url.includes("pap.hacienda.gob.es") || url.includes("infosubvenciones")) return Response.json({ content: [], totalElements: 0, last: true });
    return new Response("", { status: 404 });
  }) as typeof fetch;
  return red;
}

export const iaFalsa = { run: async () => ({ response: { titulo: "Obras de la piscina", resumen: "El Ayuntamiento anuncia obras en la piscina municipal.", datos: [], puntos: [] }, usage: { prompt_tokens: 100, completion_tokens: 50 } }) } as unknown as Ai;

// The waits between tries, a thousand times shorter.
const realTimeout = globalThis.setTimeout;
export const sinEsperas = () => void (globalThis.setTimeout = ((f: () => void, ms = 0) => realTimeout(f, ms / 1000)) as typeof setTimeout);
