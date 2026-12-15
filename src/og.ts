// Social preview images (og:image, 1200×630), one per page: what the page is about, in the
// site's colours and fonts. Satori lays the card out as SVG, resvg turns it into a PNG.
// Each image is rendered once and kept in R2 under a hash of its content, so a page whose
// title or figures change gets a new image and an unchanged one is never redrawn.

import I from "@instancia/instancia";
import satori from "satori";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import resvgWasm from "@resvg/resvg-wasm/index_bg.wasm";
import latoRegular from "../assets/fonts/Lato-Regular.ttf";
import latoBold from "../assets/fonts/Lato-Bold.ttf";
import ptSansBold from "../assets/fonts/PT_Sans-Web-Bold.ttf";
import logoJpg from "../assets/logo-og.jpg";

export type OgCard = {
  eyebrow: string; // source and date, e.g. "Tablón de anuncios · 27/11/2026"
  tag?: string; // category chip
  title: string;
  detail?: string; // one key fact or a short summary
};

const OG_VERSION = "v4"; // bump when the design changes, so every image is redrawn

const C = {
  bg: "#eef1f8",
  surface: "#ffffff",
  line: "#e0e5f0",
  ink: "#111936",
  muted: "#586180",
  accent: "#2547d0",
  accentStrong: "#1a34a3",
  accentSoft: "#e7ecff",
  highlight: "#f0ae1f"
};

type Node = { type: string; props: { style?: Record<string, unknown>; children?: unknown } };
const h = (type: string, style: Record<string, unknown>, children?: unknown): Node => ({ type, props: { style, children } });

// The site logo (assets/logo.svg, rendered small), bundled as a data URI for Satori.
let logoUri = "";
function logo(): string {
  if (!logoUri) {
    let binary = "";
    for (const b of new Uint8Array(logoJpg)) binary += String.fromCharCode(b);
    logoUri = `data:image/jpeg;base64,${btoa(binary)}`;
  }
  return logoUri;
}

function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 12)).replace(/[\s,.;:·-]+$/, "")}…`;
}

function card(c: OgCard, host: string): Node {
  const title = clip(c.title, 120);
  const size = title.length > 90 ? 52 : title.length > 60 ? 60 : 68;
  return h("div", { width: 1200, height: 630, display: "flex", flexDirection: "column", background: C.bg, fontFamily: "Lato", color: C.ink }, [
    h("div", { display: "flex", flexDirection: "column", flexGrow: 1, margin: "48px 56px 0", padding: "44px 52px", background: C.surface, border: `2px solid ${C.line}`, borderRadius: 28 }, [
      h("div", { display: "flex", alignItems: "center", gap: 16, fontSize: 26, color: C.accentStrong, fontWeight: 700 }, [
        h("div", { display: "flex" }, c.eyebrow),
        ...(c.tag ? [h("div", { display: "flex", padding: "4px 16px", borderRadius: 999, background: C.accentSoft, fontSize: 22 }, clip(c.tag, 40))] : [])
      ]),
      h("div", { display: "flex", marginTop: 26, fontFamily: "PT Sans", fontWeight: 700, fontSize: size, lineHeight: 1.12, color: C.ink }, title),
      ...(c.detail
        ? [h("div", { display: "flex", marginTop: "auto", paddingTop: 22, fontSize: 30, lineHeight: 1.35, color: C.muted, borderTop: `4px solid ${C.highlight}` }, clip(c.detail, 150))]
        : [])
    ]),
    h("div", { display: "flex", alignItems: "center", justifyContent: "space-between", height: 110, padding: "0 56px", fontSize: 26 }, [
      h("div", { display: "flex", alignItems: "center", gap: 18 }, [
        { type: "img", props: { src: logo(), width: 54, height: 54, style: { width: 54, height: 54, borderRadius: 14 } } } as Node,
        h("div", { display: "flex", flexDirection: "column", lineHeight: 1.15 }, [
          h("div", { display: "flex", fontWeight: 700, color: C.ink }, `Transparencia Ciudadana · ${I.municipio}`),
          h("div", { display: "flex", fontSize: 22, color: C.muted }, "Iniciativa ciudadana, no es una web oficial")
        ])
      ]),
      h("div", { display: "flex", color: C.accentStrong, fontWeight: 700 }, host)
    ])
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
      { name: "Lato", data: latoRegular, weight: 400, style: "normal" },
      { name: "Lato", data: latoBold, weight: 700, style: "normal" },
      { name: "PT Sans", data: ptSansBold, weight: 700, style: "normal" }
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
