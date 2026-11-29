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

## Archive

The council removes notices from its board once their display period ends. Every
document the Worker downloads is first copied to the R2 bucket `transparencia-archivo`
(binding `ARCHIVE`), so it stays available afterwards:

- `documentos/<id>.<ext>`: the file exactly as the portal served it
- `documentos/<id>.json`: board fields, source URL, original filename, SHA-256, save time
- `documentos/<id>.html`: the portal's preview page (Código CSV, official hash), kept as
  provenance and **not** served publicly

Copies are public at `https://transparencia.gines.city/archivo/<id>.<ext>` (record at
`/archivo/<id>.json`), linked from each entry as "Copia archivada" (`copiaUrl` in
`/api/entries`). They're sent with `X-Robots-Tag: noindex, noarchive` because many
notices name private individuals; remove that header in `serveArchived` to let search
engines index them.

## Runs

- `0 6 * * *`: full run (new notices, summary retries, archiving).
- `30 * * * *`: new notices and archiving only (no summary retries, so no extra AI cost).
- `POST /admin/run` with `Authorization: Bearer $ADMIN_TOKEN`: a full run on demand.

Each run handles at most 22 documents, to stay under the Workers Free plan's 50
subrequests per invocation. `/api/status` reports the last run's counts and error.

## Key information

Instead of a free-text summary, each document gets:

- `resumen`: one or two plain sentences.
- `detalles.datos`: key facts (date and time, place, application deadline, amounts, requirements).
- `detalles.puntos`: the agenda or numbered list of items, when the document has one.
  The model only decides whether there is a list; the wording and section headings of
  each item are copied from the PDF text, so names and figures are never rewritten.
- `expedientes`: case-file numbers found in the text by regex. The entry page links
  agenda items to other notices that mention the same expediente.

PDF text is rebuilt in reading order from text positions, because the internal order of
many Gestiona PDFs scrambles numbered lists across page breaks.

`POST /admin/reprocess/<id>` (Bearer `ADMIN_TOKEN`) redoes one entry from its archived copy.
Older entries are redone from the archive automatically, 12 per daily run.

## BOP Sevilla

A separate hourly cron (`15 * * * *`) reads each daily bulletin page of the Boletín Oficial
de la Provincia de Sevilla (`/publica/consulta-de-bops/buscador/BOP-DD-MM-YYYY/`, one request
per day, 404 when there is no bulletin), keeps the notices whose town is Gines, and archives
each notice PDF in R2 under `bop/<CVE>.{pdf,html,json}`, served at `/archivo/bop/<CVE>.pdf`.
The notice search is behind a reCAPTCHA and is not used.

Expediente and resolution numbers found in the text (board documents and BOP notices) link
the two: an entry page lists the BOP notices that cite the same numbers. Numbers cited by more
than four documents are ignored. BOP notices before roughly autumn 2026 are image-only PDFs, so
their numbers can't be read without OCR.

`GET /api/bop` lists the notices; `POST /admin/bop` (Bearer `ADMIN_TOKEN`) runs a sync.

## Cost guardrails (Workers Paid, $5/month)

Cloudflare has no spending cap, so the Worker stays inside the included allowances itself:

- Workers AI: at most 8,000 neurons per UTC day (free allowance 10,000/day), counted from
  each call's token usage in KV (`aiNeurons:<date>`). Calls beyond it are skipped and retried later.
- Public pages, API, feeds and archived files are served from the edge cache (query string
  ignored), so traffic causes few KV/R2 reads.
- `[limits] cpu_ms = 15000` bounds any single request or cron run.
- Preview images are rendered once per content (≈0.3–1 s CPU) and kept in R2 under `og/v1/<hash>.png`.
- Fetches to the council portal and the BOP are capped per run.

## Pages

All pages share one layout (`src/pages.ts`): header with navigation, footer with sources and data links.

- `/` Publicaciones: board entries and BOP notices in one feed (`public/app.js`), with search and filters.
- `/p/<id>` board entry and `/bop/<CVE>` BOP notice: summary, key facts, agenda, and the procedures it belongs to.
- `/procedimientos`: documents grouped by shared expediente / resolution numbers, with elapsed days.
  Agendas (entries with 3+ items) join every procedure they mention without merging them.
- `/cifras`: figures from the collected data (publications per month and category, withdrawn
  documents, highest resolution number this year, Pleno and Junta de Gobierno counts).

- `/feeds`: topic feeds (see below).

Charts are HTML (`src/charts.ts`), not SVG text, so labels stay readable on phones; bar lengths
use the generated `w-/h-/l-/b-<0…100>` classes because the CSP forbids inline styles.

Pages are edge-cached for a few minutes; the cache key includes the deployed version, so a deploy
never serves stale markup.


## Budget (`/presupuesto`)

Data from the Ministry of Finance's CONPREL database (budgets and final accounts of every local
entity), bundled as `data/presupuesto.json`. To refresh it (each autumn the Ministry publishes the
previous year's accounts and the current year's budget):

    python3 -m venv /tmp/venv && /tmp/venv/bin/pip install access-parser
    # edit the year list in tools/conprel/fetch_all.sh and AVANCE in tools/conprel/build.py
    tools/conprel/fetch_all.sh /tmp/conprel        # downloads ~50 MB per year, ~1 min each to extract
    python3 -I tools/conprel/build.py /tmp/conprel/conprel_out data/presupuesto.json

`fetch_all.sh` expects the venv at `$T/venv` and a cookie jar at `$T/hac/cj` under the work dir `$T`.
Comparison group: municipalities of the province of Seville with 10,000–20,000 residents.
Gines is missing from the published 2021 accounts and the 2019 budget; the page says so.

## Open deadlines and next Pleno

`src/deadlines.ts` reads the key facts extracted from each notice and parses Spanish dates
deterministically (ranges, missing years, "hasta el…"). The home page shows the deadlines still
open and the next Pleno (date, place, first agenda items); `/plazos` lists them all, plus the
relative ones ("10 días hábiles"), which are shown without a computed end date because they
usually count from an official publication elsewhere. Appeal deadlines are left out.

## Feeds by topic (`/feeds`)

`src/feeds.ts` builds one item list from board notices, BOP notices and minor contracts, and filters it
by topic: `todo`, `tablon`, `bop`, `plazos` (open deadlines), `pleno`, `empleo`, `subvenciones`,
`urbanismo`, `normas`, `actividades`, `contratos`. Themed topics match category, procedure and title, and
leave contracts to their own topic. Each topic has the 100 most recent items as:

- `/feeds/<topic>.xml`: RSS 2.0 (summary, key facts, agenda and links in the description);
- `/feeds/<topic>.json`: JSON Feed 1.1. For bots, every item has `_transparencia` with `fuente`, `categoria`,
  `procedimiento`, `datos`, `puntos`, `expedientes`, `resoluciones`, `plazosAbiertos` (ISO dates),
  `documentoOficial`, `copia` and, for contracts, `contrato` (adjudicatario, importe). CORS is open.

`/feed.xml` and `/atom.xml` are the `todo` topic. Notices without an extracted title get the
procedure name plus the start of the summary (`descriptiveTitle`).

## Preview images (`/og/<page>.png`)

Every page has its own 1200×630 `og:image` (`src/og.ts`): source and date, category, title and one
key fact, in the site fonts (subset TTFs in `assets/fonts/`). Satori lays it out, resvg-wasm renders
the PNG. `wrangler.toml` replaces two `process.env` reads in Satori at build time (`[define]`) instead of
enabling `nodejs_compat`, which would make pdf.js take its Node code path. Bump `OG_VERSION` after a
design change to redraw every image.
