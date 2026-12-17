// scanPages(): the JPEG of each scanned page, whether its /Length is given or referenced.
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { scanPages } from "../src/ocr";

const jpeg = (n: number) => `\xff\xd8\xff\xe0${"x".repeat(n)}\xff\xd9`;
const image = (obj: number, length: string, body: string) =>
  `${obj} 0 obj\n<<\n/Type /XObject\n/Subtype /Image\n/Width 2338\n/Height 1653\n/Filter /DCTDecode\n/Length ${length}\n>>\nstream\n${body}\nendstream\nendobj\n`;
const pdf = (s: string) => {
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b.buffer;
};

test("3515ea6a: '/Length 14 0 R' is a reference, not a 1-byte image; '/Length 9 0 R' and a direct length too", () => {
  const a = jpeg(100), b = jpeg(200), c = jpeg(300);
  const pages = scanPages(pdf("%PDF-1.4\n" + image(10, "9 0 R", a) + image(15, "14 0 R", b) + image(20, String(c.length), c)), 5);
  assert.deepEqual(pages.map((p) => p.bytes.length), [a.length, b.length, c.length]);
  for (const p of pages) assert.deepEqual([p.bytes[p.bytes.length - 2], p.bytes[p.bytes.length - 1]], [0xff, 0xd9]);
});
