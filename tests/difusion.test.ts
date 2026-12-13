// The WhatsApp version of the daily digest and the contact form (src/telegram.ts, src/about.ts).
//
//   npm test

import { strict as assert } from "node:assert";
import { test } from "node:test";
import { checkStamp, contactStamp, parseContact } from "../src/about";
import { shareLinks } from "../src/pages";
import { type QueuedItem, whatsappDigest } from "../src/telegram";

const origin = "https://transparencia.example";
const item = (id: string, title: string, summary: string, source: QueuedItem["source"] = "tablon"): QueuedItem => ({ id, url: `${origin}/p/${id}`, title, summary, source });

test("whatsapp digest: WhatsApp bold, bare links, no HTML, same titles grouped", () => {
  const [text, ...rest] = whatsappDigest(origin, "2026-12-03", [
    item("a", "Ayudas al *alquiler* <2027>", "Abre el plazo para pedir ayudas. Más detalles en el anuncio."),
    item("b", "Elecciones", "x"),
    item("c", "Elecciones", "y")
  ], []);
  assert.equal(rest.length, 0);
  assert.match(text, /^\*Hoy en .+\* · 03\/12\/2026/);
  assert.match(text, /• Ayudas al alquiler <2027>\. Abre el plazo para pedir ayudas\.\nhttps:\/\/transparencia\.example\/p\/a/);
  assert.match(text, /• Elecciones \(2 anuncios\)\n/);
  assert.doesNotMatch(text, /<a |&lt;/);
});

test("whatsapp digest: long days are split into several messages", () => {
  const many = Array.from({ length: 80 }, (_, i) => item(`n${i}`, `Anuncio número ${i} con un título bastante largo para llenar`, "Un resumen de una frase que ocupa sitio en el mensaje."));
  const parts = whatsappDigest(origin, "2026-12-03", many, []);
  assert.ok(parts.length > 1);
  for (const p of parts) assert.ok(p.length <= 3500);
  assert.equal(parts.join("\n").match(/^• /gm)?.length, 80);
});

test("contact form: message required, email optional but valid, honeypot, page on this site", () => {
  const form = (o: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(o)) f.set(k, v);
    return f;
  };
  assert.deepEqual(parseContact(form({ mensaje: "  " }), origin), { error: "Escribe tu mensaje." });
  assert.ok("error" in parseContact(form({ mensaje: "Hola", contacto: "no-es-un-correo" }), origin));
  assert.deepEqual(parseContact(form({ mensaje: "Hola", web: "http://spam" }), origin), { spam: true });
  const ok = parseContact(form({ mensaje: "Hay un error", motivo: "inventado", contacto: "" }), origin);
  assert.ok("mensaje" in ok && ok.mensaje.motivo === "Otro" && ok.mensaje.contacto === "");
  // What the lead-generation bots send: a town name where the page goes.
  assert.ok("error" in parseContact(form({ mensaje: "Hello team", pagina: "Honefoss", contacto: "hello@boostleadgen.com" }), origin));
  assert.ok("error" in parseContact(form({ mensaje: "Hola", pagina: `${origin}.evil.example/x` }), origin));
  const page = parseContact(form({ mensaje: "Hola", pagina: `${origin}/p/abc` }), origin);
  assert.ok("mensaje" in page && page.mensaje.pagina === `${origin}/p/abc`);
});

test("contact form stamp: signed, not too fast, not too old", async () => {
  const t0 = Date.UTC(2026, 11, 13, 10);
  const stamp = await contactStamp("secreto", t0);
  assert.equal(await checkStamp("secreto", stamp, t0 + 60_000), "ok");
  assert.equal(await checkStamp("secreto", stamp, t0 + 1_000), "spam");
  assert.equal(await checkStamp("secreto", stamp, t0 + 2 * 86400_000), "expired");
  assert.equal(await checkStamp("otro", stamp, t0 + 60_000), "spam");
  assert.equal(await checkStamp("secreto", "", t0), "spam");
  assert.equal(await checkStamp("secreto", `${t0 - 60_000}.${stamp.split(".")[1]}`, t0), "spam");
});

test("share links encode the title and the address", () => {
  const html = shareLinks(`${origin}/p/x`, "Plazo & ayudas");
  assert.match(html, /wa\.me\/\?text=Plazo%20%26%20ayudas%20https%3A%2F%2Ftransparencia\.example%2Fp%2Fx/);
  assert.match(html, /t\.me\/share\/url\?url=https%3A%2F%2F/);
});
