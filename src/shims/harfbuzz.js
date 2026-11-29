// harfbuzzjs (text shaping for Satori) for Cloudflare Workers. Its Emscripten loader looks for
// hb.wasm next to the script via self.location, which Workers don't have; hand it the
// bundled module instead. Aliased in wrangler.toml.
import hb from "../../node_modules/harfbuzzjs/hb.js";
import hbjs from "../../node_modules/harfbuzzjs/hbjs.js";
import wasm from "../../node_modules/harfbuzzjs/hb.wasm";

if (typeof self !== "undefined" && !self.location) self.location = { href: "https://worker.invalid/" };

export default hb({
  instantiateWasm(imports, done) {
    WebAssembly.instantiate(wasm, imports).then((instance) => done(instance, wasm));
    return {};
  }
}).then((instance) => hbjs(instance));
