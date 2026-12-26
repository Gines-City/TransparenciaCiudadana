// Social preview images (og:image, 1200×630), one per page: what the page is about, in the
// site's colours and fonts. Satori lays the card out as SVG, resvg turns it into a PNG.
// Each image is rendered once and kept in R2 under a hash of its content, so a page whose
// title or figures change gets a new image and an unchanged one is never redrawn.

import I from "@instancia/instancia";
import satori from "satori";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import resvgWasm from "@resvg/resvg-wasm/index_bg.wasm";
import inter from "../assets/fonts/Inter-ExtraBold.ttf";
import instrument from "../assets/fonts/InstrumentSans-Regular.ttf";
import instrumentSemiBold from "../assets/fonts/InstrumentSans-SemiBold.ttf";

export type OgCard = {
  eyebrow: string; // source and date, e.g. "Tablón de anuncios · 27/11/2026"
  tag?: string; // category chip
  title: string;
  detail?: string; // one key fact or a short summary
};

const OG_VERSION = "v6"; // bump when the design changes, so every image is redrawn

// The brand's flat colours (GinesCityIG/docs/marca.md); olive is Transparencia's.
const C = { olivo: "#08776b", albero: "#f4bf47", noche: "#0d1638", blanco: "#ffffff" };

type Node = { type: string; props: { style?: Record<string, unknown>; children?: unknown } };
const h = (type: string, style: Record<string, unknown>, children?: unknown): Node => ({ type, props: { style, children } });

const svgUri = (viewBox: string, body: string) =>
  `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${body}</svg>`)}`;
const img = (src: string, width: number, height: number): Node => ({ type: "img", props: { src, width, height, style: { width, height } } as Node["props"] });

// The G of gines.city, and some of the town's blocks (GinesCityIG/packages/brand/assets/plano/transparencia-og.svg).
const MARK = svgUri("0 0 200 200", `<path fill="${C.blanco}" d="M96 0A96 96 0 0 0 0 96H52A44 44 0 0 1 96 52ZM0 104A96 96 0 0 0 96 200V148A44 44 0 0 1 52 104ZM104 0A96 96 0 0 1 171.9 28.1L135.1 64.9A44 44 0 0 0 104 52Z"/><path fill="${C.albero}" d="M104 104H200A96 96 0 0 1 104 200Z"/>`);
const BLOCKS = svgUri("10900 6700 1200 3600", `<path fill="${C.noche}" d="M11865 10326L11734 10059L12058 9815L12811 9485L13481 10785L12962 11057L12583 10880ZM12072 7373L13052 9127L12870 9257L11858 7400L12002 7326ZM11689 5911L12284 6328L11747 6630L11477 6853L11332 6678ZM11774 9385L12075 9235L12256 9604L12010 9720L11692 9978L11044 9142L11468 8794L11054 7742L11358 7616L11910 8744L11527 8941L11734 9218L11691 9249Z"/><path fill="${C.blanco}" d="M12888 6742L11036 7632L10938 7433L10926 7171L11103 6954L11389 7313L11468 7256L11266 6998L11321 6953L11388 7031L11472 7039L11780 6776L12412 6440ZM11737 8984L11964 8866L12036 9098L11871 9178ZM10304 10065L10705 9465L10951 9216L11481 9864L11688 10320Z"/><path fill="${C.albero}" d="M11722 7466L12755 9375L12354 9561L12253 9347L12379 9299L12351 9202L12223 9243L12044 8659L11496 7563ZM9601 5970L10445 5580L10766 5519L10785 5461L11047 5535L11486 5834L11127 6640L10834 7094L10578 7321L10257 7000L10553 6631ZM10924 7763L11321 8747L10984 9066L10640 8763L10258 8570L9959 8730L9347 8416L9582 8174L10050 7942L10575 8189L10835 7918Z"/>`);

function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 12)).replace(/[\s,.;:·-]+$/, "")}…`;
}

function card(c: OgCard, host: string): Node {
  const title = clip(c.title, 120);
  const size = title.length > 90 ? 46 : title.length > 60 ? 58 : 70;
  return h("div", { width: 1200, height: 630, display: "flex", background: C.olivo, fontFamily: "Instrument Sans", color: C.blanco }, [
    h("div", { display: "flex", flexDirection: "column", width: 990, height: 630, padding: "56px 56px 48px 64px" }, [
      h("div", { display: "flex", fontSize: 28, fontWeight: 600 }, c.tag ? `${c.eyebrow} · ${clip(c.tag, 40)}` : c.eyebrow),
      h("div", { display: "flex", marginTop: 24, fontFamily: "Inter", fontWeight: 800, fontSize: size, lineHeight: 1.06, letterSpacing: "-0.035em" }, title),
      ...(c.detail ? [h("div", { display: "flex", marginTop: 26, fontSize: 31, lineHeight: 1.32 }, clip(c.detail, title.length > 60 ? 110 : 150))] : []),
      h("div", { display: "flex", alignItems: "center", marginTop: "auto", gap: 18, fontSize: 25, lineHeight: 1.25 }, [
        img(MARK, 60, 60),
        h("div", { display: "flex", flexDirection: "column" }, [
          h("div", { display: "flex", fontWeight: 600 }, `Transparencia Ciudadana · ${I.municipio}`),
          h("div", { display: "flex" }, "Iniciativa ciudadana, no es una web oficial")
        ]),
        h("div", { display: "flex", marginLeft: "auto", fontWeight: 600 }, host)
      ])
    ]),
    img(BLOCKS, 210, 630)
  ]);
}

let ready: Promise<void> | null = null;
function init(): Promise<void> {
  ready ??= initWasm(resvgWasm as WebAssembly.Module).catch((error) => {
    ready = null;
    throw error;
  });
  return ready;
}

export async function renderOgPng(c: OgCard, host: string): Promise<Uint8Array> {
  await init();
  const svg = await satori(card(c, host) as unknown as Parameters<typeof satori>[0], {
    width: 1200,
    height: 630,
    fonts: [
      { name: "Instrument Sans", data: instrument, weight: 400, style: "normal" },
      { name: "Instrument Sans", data: instrumentSemiBold, weight: 600, style: "normal" },
      { name: "Inter", data: inter, weight: 800, style: "normal" }
    ]
  });
  const png = new Resvg(svg, { fitTo: { mode: "width", value: 1200 } }).render();
  const bytes = png.asPng();
  png.free();
  return bytes;
}

// The R2 key for a card: same content, same key.
export async function ogKey(c: OgCard, host: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([OG_VERSION, host, c])));
  const hex = [...new Uint8Array(digest)].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
  return `og/${OG_VERSION}/${hex}.png`;
}
