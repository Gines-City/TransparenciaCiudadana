// Renders public/telegram/icono.png, the channel and bot picture (site green, Lato Bold).
//   node tools/telegram-icono.mjs "$PWD" public/telegram/icono.png
import { readFileSync, writeFileSync } from "node:fs";
const root = process.argv[2], out = process.argv[3];
const { initWasm, Resvg } = await import(root + "/node_modules/@resvg/resvg-wasm/index.mjs");
await initWasm(readFileSync(root + "/node_modules/@resvg/resvg-wasm/index_bg.wasm"));
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" viewBox="0 0 640 640">
  <rect width="640" height="640" fill="#1f6f5c"/>
  <circle cx="320" cy="320" r="250" fill="none" stroke="#e5efe8" stroke-opacity="0.18" stroke-width="6"/>
  <text x="320" y="352" text-anchor="middle" font-family="Lato" font-weight="700" font-size="230" fill="#ffffff" letter-spacing="-6">TC</text>
  <text x="320" y="440" text-anchor="middle" font-family="Lato" font-weight="700" font-size="44" fill="#e5efe8" letter-spacing="14">GINES</text>
</svg>`;
const r = new Resvg(svg, { font: { fontBuffers: [readFileSync(root + "/assets/fonts/Lato-Bold.ttf")], loadSystemFonts: false, defaultFontFamily: "Lato" } });
writeFileSync(out, r.render().asPng());
