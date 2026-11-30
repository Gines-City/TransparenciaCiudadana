declare module "*.wasm" {
  const module: WebAssembly.Module;
  export default module;
}
declare module "*.jpg" {
  const data: ArrayBuffer;
  export default data;
}
declare module "*.ttf" {
  const data: ArrayBuffer;
  export default data;
}
