# Transparencia Ciudadana

Transparencia Ciudadana is a Cloudflare Workers + Pages project that monitors the Ayuntamiento de Gines electronic board for new publications, downloads PDF documents, summarizes them in Spanish using Workers AI, and publishes a simple, mobile‑friendly web view of the daily news.

## Goals

- Monitor `https://ayuntamientodegines.sedelectronica.es/board/` daily for new items.
- For each new item, fetch its detail page and PDF document.
- Generate a human‑friendly Spanish summary of the PDF via Workers AI.
- Store entries in a JSON file with:
  - Fecha Publicacion
  - Categoria
  - Procedimiento
  - Link al elemento web
  - Resumen del fichero
- Render a simple, mobile‑friendly site that lists the latest entries.

## High‑Level Architecture (Planned)

- **Worker (Cron + Fetch):**
  - Scheduled daily to scan the board page.
  - Detect new entries, fetch PDFs, and call Workers AI for summaries.
  - Update a JSON datastore (e.g., KV/R2 or a file in Pages build pipeline).

- **Pages Frontend:**
  - Static site that reads the JSON and renders the latest entries.
  - Optimized for mobile and readability.

## Status

Initial implementation scaffolded. Worker, assets, and data flow are in place.

## Custom Domain

This Worker is configured to run on `https://transparencia.gines.city/*`.

## Notes

See `PLAN.md` for the phased implementation plan.

## Setup (Local)

1. Install dependencies: `npm install`
2. Configure `wrangler.toml` with your KV namespace ID.
3. Run the dev server: `npm run dev`

## Cloudflare Bindings

- `TRANSPARENCIA_KV` (KV Namespace) stores the entries JSON.
- `AI` (Workers AI binding) is used for Spanish summaries.
- `ADMIN_TOKEN` (optional) secures the manual refresh endpoint.

## Updates

Entries are refreshed by the scheduled cron job (daily). Data is exposed at `/api/entries` for the frontend only.

## One-Off Backfill

Set `ADMIN_TOKEN` and call `GET /api/trigger?token=ADMIN_TOKEN` once to process existing entries, then remove the token or disable the route.
