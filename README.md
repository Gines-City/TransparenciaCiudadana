# Datos de Transparencia Ciudadana Gines

Instantánea semanal de los datos abiertos de https://transparencia.gines.city (licencia CC BY 4.0).
La genera `.github/workflows/datos.yml` en la rama principal; el historial de esta rama
muestra qué cambió cada semana.

- `tablon.json`: anuncios del tablón (`/api/entries`)
- `bop.json`: anuncios en el BOP de Sevilla (`/api/bop`)
- `contratos.json`: contratos menores (`/api/contratos`)
- `manifiesto.json`: cada copia archivada con su origen y su huella SHA-256
- `canal-todo.json`: el canal JSON Feed con datos estructurados

Las copias de los documentos no están aquí (muchas nombran a personas), pero sí sus
huellas: `sha256sum` de una copia descargada de https://transparencia.gines.city/archivo/ debe coincidir.
