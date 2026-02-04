# Transparencia

This is a tool that will run in Cloudflare Workers and Pages to do the following:

- Daily monitor the url https://ayuntamientodegines.sedelectronica.es/board/
- If a new element/elements are found, access them
  - URL will be similar to https://ayuntamientodegines.sedelectronica.es/preview-document/1f8c6fc8-d4c4-4ab0-b55e-1c24a0c9dd72/
- Download the PDF document
- Using Workers AI LLM, it will create a human friendly summary in Spanish of what the document describes.

For each of the elements, it will create an entry in a json file with the details:

- Fecha Publicacion
- Categoria
- Procedimiento
- Link al elemento web
- Resumen del fichero

The idea is to create a mobile friendly simple web that will showcase daily news from the town in a language that most people can understand.
