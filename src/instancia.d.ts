// The instance a build is for. The bundler resolves "@instancia" through the [alias] of the
// wrangler config being deployed (wrangler.toml: Gines; wrangler.<slug>.toml: other towns).
declare module "@instancia/instancia" {
  const instancia: import("./instance").Instancia;
  export default instancia;
}
declare module "@instancia/normativa.json" {
  const data: unknown;
  export default data;
}
declare module "@instancia/presupuesto.json" {
  const data: unknown;
  export default data;
}
declare module "@instancia/cuentas.json" {
  const data: unknown;
  export default data;
}
declare module "@instancia/facturas-sociedades.json" {
  const data: unknown;
  export default data;
}
declare module "@instancia/borme.json" {
  const data: unknown;
  export default data;
}
declare module "@instancia/sociedades.json" {
  const data: unknown;
  export default data;
}
declare module "@instancia/hacienda.json" {
  const data: unknown;
  export default data;
}
declare module "@instancia/licitaciones.json" {
  const data: unknown;
  export default data;
}
declare module "@instancia/contratos-mayores.json" {
  const data: unknown;
  export default data;
}
declare module "@instancia/anexos.json" {
  const data: unknown;
  export default data;
}
declare module "@instancia/gobierno.json" {
  const data: unknown;
  export default data;
}
declare module "@instancia/vecinos/presupuestos.json" {
  const data: unknown;
  export default data;
}
declare module "@instancia/vecinos/hacienda.json" {
  const data: unknown;
  export default data;
}
declare module "@instancia/vecinos/contratos.json" {
  const data: unknown;
  export default data;
}
declare module "@instancia/domicilios.json" {
  const data: unknown;
  export default data;
}
