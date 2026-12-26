# Transparencia Ciudadana

**Lo que publica tu Ayuntamiento, explicado y guardado.** Una web que lee cada día el tablón de
anuncios de un ayuntamiento y su boletín provincial, explica cada documento en lenguaje claro
(datos clave, orden del día, plazos), guarda una copia permanente y lo cruza con el presupuesto y
los contratos. Instancia en marcha: [transparencia.gines.city](https://transparencia.gines.city)
(Gines, Sevilla). Iniciativa ciudadana independiente, no es una web oficial.

The code is open so that anyone can check how every figure on the site is produced, reproduce
it, and run their own instance for their town.

- **Code:** [GNU AGPL-3.0](LICENSE) (or later). You may run, study, change and share it. If you run a
  modified version as a public website, you must offer its source to its users, as this site does
  in its footer and at `/api/status` (`codigo`).
- **Derived data** (summaries, key facts, figures, feeds): [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  The official documents themselves are public-sector information from the council and the
  Diputación (Ley 37/2007 on re-use); credit the original body.
- **Fonts:** Inter and Instrument Sans, SIL Open Font License ([assets/fonts](assets/fonts/README.md)).
- **Party logos** (`public/partidos/`): the public-domain files on Wikimedia Commons ("Logo PSOE
  41 Congreso.svg", "Logo del PP (2022).svg", "VOX logo.svg", "Ciudadanos logo 2017.svg",
  "Izquierda Unida (logo).svg"). They are trademarks of their parties, shown only to identify
  them; groups without a free logo get a badge with their initials (`src/parties.ts`).

## Replicar

How to check that what the site shows matches the sources. Every step uses public URLs only.

**1. Which code is running.** The footer links to the exact commit deployed (also
`GET /api/status` → `codigo.commit`). Every push to `main` is built and deployed by Cloudflare Workers Builds straight
from GitHub with `npm run deploy` (`tools/deploy.mjs`), which tests it and stamps the commit being built. Run by
hand, the same script refuses uncommitted changes or commits that are not on GitHub, so the linked
commit is always the code running.

**2. An archived copy is the council's document.** Each notice has a record next to its copy:

    curl -s https://transparencia.gines.city/archivo/<id>.json    # source URL, size, SHA-256, save time
    curl -s https://transparencia.gines.city/archivo/<id>.pdf | sha256sum

The hash must equal `sha256` in the record. While the notice is still on the board, the file at
`enlace` (the council's own page) is byte-identical; Gestiona PDFs also carry a verification code
(CSV) that can be checked at the council's e-office. BOP copies: `/archivo/bop/<CVE>.{pdf,json}`;
minor contracts: `/archivo/contratos/<id>.{pdf,json}`.

If the council later replaces a file at the same address, the first copy is left untouched and
the new one is kept beside it (`/archivo/<id>.v2.pdf`), listed under `cambios` in the record with
its own SHA-256 and, when both texts can be read, the passages added and removed. See
[Changes to the originals](#changes-to-the-originals).

**3. Re-run the extraction.** One command does steps 2 and 3 for any archived document, with the
same code the Worker runs (`src/extract.ts`, `src/contracts.ts`):

    npm install
    npm run replicar -- <id>                  # board notice, as in /p/<id>
    npm run replicar -- BOP-SE-2026-229011    # BOP notice
    npm run replicar -- contratos/<id>        # minor contract
    #   --texto  save the extracted text   --ia  save the exact AI request (and, with
    #   CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN, run it on Workers AI)
    #   --base <url>  check another instance

It downloads the copy and its record, checks the SHA-256, extracts the text and recomputes the
case-file and resolution numbers, the agenda items and the contract fields, and compares them
with the public API. On 2026-11-29 all 96 archived documents matched. Each page also has a
"Procedencia" box with the same facts, and [/metodo](https://transparencia.gines.city/metodo)
explains the method for non-programmers.

**4. The key facts of a document.** Two kinds of output, kept apart:

- *Deterministic*, identical on every run: PDF text in reading order (`pageToText`), the agenda items
  (`parseNumberedList`, copied verbatim from the PDF), case-file and resolution numbers
  (`findReferences`), deadlines (`src/deadlines.ts`), procedure grouping (`buildProcedures`), and
  contract fields (`src/contracts.ts`). All in `src/`; run them on the archived PDF.
- *AI-assisted*: the one-paragraph summary, the short title and the labels of the key facts, written by
  Workers AI `@cf/meta/llama-3.3-70b-instruct-fp8-fast` with the prompt and JSON schema in
  `src/worker.ts` (`EXTRACTION_PROMPT`, `EXTRACTION_SCHEMA`). Language models are not bit-for-bit
  reproducible: re-running the prompt on the archived text gives an equivalent, not identical,
  wording. The site labels this text as AI-generated and the original document is always linked.
  Since 2026-11-29 every summary records its model and prompt version (`ia` in `/api/entries`;
  the version is a hash of the prompt and schema, `promptVersion()`).

**5. Budget and festivities figures** (`/presupuesto`, `/fiestas`) come from the Ministry of Finance's
CONPREL database. Rebuild `instancias/<slug>/presupuesto.json` from the Ministry's downloads with the steps in
[Budget](#budget-presupuesto); from the same Ministry files the result is identical apart from the
`generado` date (provisional years, marked as such on the site, change when the Ministry revises them).

**6. Minor contracts** (`/fiestas`, `/feeds/contratos.json`): rebuild the list from the council's
e-office with [tools/contratos](tools/contratos/README.md) (download, text layer, OCR for scans, parse).

**7. Everything else** (procedures, deadlines, counts on `/cifras`) is computed when the page is
rendered from the same data published at `/api/entries`, `/api/bop` and `/api/contratos`.

**8. Outside this site.** [/datos](https://transparencia.gines.city/datos) lists the datasets and
`/datos/manifiesto.json`, every archived copy with its source and SHA-256. Every Monday
`.github/workflows/datos.yml` commits a snapshot of all of them to the `datos` branch of this
repository and asks the Internet Archive to save them. The documents themselves are not mirrored
(many name private individuals); their hashes are, so a copy can be checked against any past week.

Found a difference? Open an issue with the URL and what you expected.

## Run your own instance

Requirements: a Cloudflare account (the Workers Paid plan, $5/month, is recommended; see
[Cost guardrails](#cost-guardrails-workers-paid-5month)), Node 20+, and a town whose e-office runs on
Gestiona (`<ayuntamiento>.sedelectronica.es`).

    git clone https://github.com/Gines-City/TransparenciaCiudadana && cd TransparenciaCiudadana
    npm install
    npx wrangler kv namespace create TRANSPARENCIA_KV     # put the id in wrangler.toml
    npx wrangler r2 bucket create <your-archive-bucket>   # and its name in wrangler.toml
    npx wrangler secret put ADMIN_TOKEN                   # protects the /admin/* endpoints
    npx wrangler secret put GITHUB_TOKEN                  # optional: read-only, for the workflows' health check

Then describe the town. Everything specific to one town lives in `instancias/<slug>/`:

- `instancia.ts`: name, e-office, provincial bulletin (only Sevilla's reader exists so far),
  path to the minor-contracts category or `null`, PDF footer address, local festivities, known
  data gaps, mirror branch, and `indexable: false` + `aviso` for a test site (see `src/instance.ts`).
- `presupuesto.json`: the budget data, built from CONPREL with the town's code and a peer group:

      tools/conprel/fetch_all.sh /tmp/work <CONPREL code, e.g. 41047AA000> <min-max residents, e.g. 10000-20000> [first year] [last year]
      # years default to 2010 (first year of today's programme classification) to the current year;
      # years already extracted are skipped, so re-running adds new or missing years only
      python3 -I tools/conprel/build.py /tmp/work/conprel_out instancias/<slug>/presupuesto.json \
        "Municipios de la provincia de Sevilla de 2.000 a 5.000 habitantes"

- `vecinos/municipios.json` (optional, with `vecinos: true` in `instancia.ts`): the towns to compare
  with on `/vecinos` (name, INE code, council NIF). Their figures come only from national sources,
  without AI: CONPREL in the same pass as the town's own budget (`fetch_all.sh … <neighbour codes>`,
  then `tools/vecinos/presupuestos.py`), debt and payment times with `tools/hacienda/build.py
  … --vecinos`, and tenders and minor contracts from PLACSP with `tools/vecinos/contratos.py`. The
  workflows keep the three JSON files next to it up to date.
- `gobierno.json`: who governed each year (mayor and party), shown on the budget and fiestas pages:

      python3 -I tools/gobierno/wikipedia.py "<Spanish Wikipedia article>" instancias/<slug>/gobierno.json

  It reads the `{{Alcaldes_España}}` template most municipality articles carry and records the article
  revision (credit: Wikipedia, CC BY-SA 4.0). Check the result; an instance without it uses
  `{"mandatos": []}` and shows nothing.
- `anexos.json`: staff positions, planned investments and debt from the documents filed with each
  year's budget, shown on `/presupuesto/<year>`. Download each year's budget folder of the e-office,
  then read the "PLANTILLA", "ANEXO DE INVERSIONES" and "ANEXO DEL ESTADO DE LA DEUDA" PDFs
  (needs `pdftotext` from poppler-utils):

      python3 -I tools/sede/descargar.py <sede> "3. ECON|3.1.|3.1.1.|PRESUPUESTO 2022" /tmp/pres/2022
      python3 -I tools/sede/anexos.py <sede> instancias/<slug>/anexos.json 2019=/tmp/pres/2019 2022=/tmp/pres/2022

  Totals are taken as each document states them (nothing is counted from the rows) and every figure
  keeps its source document, which the weekly run archives under `presupuestos/<id>`. Check the
  output against the PDFs. Documents the council handed over instead of publishing go in the same way,
  with a `lista.json` written by hand (see the script) and their PDF and `.json` record uploaded to
  R2 under `presupuestos/<id>`; those with a `grupo` are listed on the year's page. An instance without these documents uses `{"años": {}}`.

Each instance has its own wrangler config: copy `wrangler.toml` to `wrangler.<slug>.toml` and change
the Worker name, the address (`routes`, or `workers_dev = true` for a test site), the KV namespace, the
R2 bucket, the five `@instancia/*` aliases (pointing at `instancias/<slug>/`), `SITE_URL`, and its share of
the daily Workers AI allowance (`AI_DAILY_NEURONS`; instances on one account must add up to less than
10,000, the free allowance).

    npm run deploy -- --config wrangler.<slug>.toml

Running instance: Gines (`wrangler.toml`, https://transparencia.gines.city). Test sites were built
for Alcolea del Río and Valencina de la Concepción (November 2026) and then removed.

    npm run dev       # local, with remote bindings: npx wrangler dev --remote
    npm run deploy    # stamped with the current commit

The crons fill the site over the first hours. If you publish a modified version, keep the footer's
source link pointing at your fork (AGPL section 13).

**Personal data.** Many council notices name people (admitted candidates, appointments,
election officials). `src/privacy.ts` applies one rule: *a copy that names private individuals is
public only as long as the official source publishes it.*

- Detection, whenever a document's text is read: masked or full ID numbers in the text (the legal
  format for naming people in public notices, e.g. `**1234***`), or a kind of notice that always
  identifies people (cemetery, elections, Juzgado de Paz, appointments, notifications). Bases and
  application forms, which only describe future lists, are not flagged. Stored as `privacidad`.
- The daily run rechecks up to 10 flagged notices on the e-office; when one shows as withdrawn
  ("deshabilitada"), its copy stops being served `GRACE_DAYS` (30) days later. It is kept in R2,
  not deleted; its SHA-256 stays in the record, the page and `/datos/manifiesto.json`.
- BOP notices are not locked automatically (the bulletin keeps them online), nor are contracts
  (the awardee must be published by law); both can be removed on request.
- Requests: the form at `/retirada` (rate-limited, deleted once resolved). The operator reads them
  at `GET /admin/solicitudes` and acts with `POST /admin/retirar {tipo, id, alcance: "copia"|"todo",
  solicitud}`, `POST /admin/restaurar {tipo, id}` or `POST /admin/descartar {id}` (Bearer `ADMIN_TOKEN`).
- Every lock is in KV `bloqueos` with a version stamp: archive requests check it before the edge
  cache, and the stamp is part of every page's cache key, so a removal or restore applies everywhere
  within about a minute (KV propagation). Listed publicly at `/retiradas` (date, document, reason;
  never who asked).
- The AI prompt forbids names and ID numbers of private individuals in summaries and key facts.
- Copies are also served with `noindex, noarchive`. The weekly mirrors never include the documents.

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

### Changes to the originals

Copies already made are compared with their originals again (`src/cambios.ts`):

- **Board:** while a notice is still on the board, the daily run downloads up to 40 of them
  again (each about once a day; two portal requests each) and compares SHA-256. The e-office
  sends no `Last-Modified`, but serves the same bytes on every download, so a different hash is
  a real change.
- **Newspaper:** 12 issues per run get a `HEAD` request (each about once a week). Only if
  `Content-Length`, `ETag` or `Last-Modified` differ from what was seen before is the file
  downloaded and hashed. A 404 marks the issue as no longer on the council's website.

A changed file is stored as the next version (`documentos/<id>.v2.pdf`, `prensa/<id>.v2.pdf`)
and appended to `cambios` in the entry, the issue and the R2 record. Board PDFs have their text
compared with the previous version: `texto` is `igual` (re-signed or re-saved), `distinto` (with
`añadido` / `quitado` passages) or `sin comparar` (newspaper issues, scans, files too large).
The operator gets an email for each run that finds changes; `/cambios` lists them all, and each
notice's Procedencia box shows them.

## Runs

- `0 6 * * *`: the board's daily run (new notices, summary retries, archiving, contract copies, health). Until 2026-12-17 a second, hourly board run picked up new notices; every source changes once a day at most, so every job now runs once a day with a day's batch. Not at :30: the e-office board answered 522 to Cloudflare three hours running at :30 (December 2026) and fine minutes later.
- `50 7,9,12,16,20 * * *`: the recovery pass (see [When something fails](#when-something-fails)). Nothing to do on a day when all went well, except sending the Telegram digest in winter, when the 06:00 UTC run ends before 08:00 in Madrid.
- `POST /admin/run` with `Authorization: Bearer $ADMIN_TOKEN`: a full run on demand.

Each run handles a capped number of documents (originally sized for the Workers Free plan's 50
subrequests per invocation). `/api/status` reports the last run's counts and error.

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

**Scanned notices (`src/ocr.ts`).** When a PDF has no text layer, its JPEG page images are
taken straight out of the file (no rendering) and `@cf/qwen/qwen3.8-27b` transcribes the
first two pages; tables are cut to their first 8 rows, which is enough to say what the notice
is and keeps cost and personal data down. The transcription goes through the same summary,
reference and personal-data steps as any text, is never stored, and the entry's provenance
(`ia.ocr`) says the text was read from a scan. About 1,200 neurons for two A4 pages, within the
daily AI budget; notices without a summary but with a copy are retried by the daily run (up to 3
times, `rehecho`). Weekly contract notices and BOP notices (for their numbers) use the same step. Not yet: CCITT
(fax) scans.

## BOP Sevilla

A separate daily cron (`25 4 * * *`) reads each daily bulletin page of the Boletín Oficial
de la Provincia de Sevilla (`/publica/consulta-de-bops/buscador/BOP-DD-MM-YYYY/`, one request
per day, 404 when there is no bulletin), keeps the notices whose town is Gines, and archives
each notice PDF in R2 under `bop/<CVE>.{pdf,html,json}`, served at `/archivo/bop/<CVE>.pdf`.
The notice search is behind a reCAPTCHA and is not used.

Expediente and resolution numbers found in the text (board documents and BOP notices) link
the two: an entry page lists the BOP notices that cite the same numbers. Numbers cited by more
than four documents are ignored. BOP notices before roughly autumn 2026 are image-only PDFs:
their numbers are read with OCR (`src/ocr.ts`), for new notices when archived and for older ones
a few per run from the archived copy, within the daily AI budget. `lectura` records when
a notice was read and whether the text came from a scan.

Besides moving forward, each run reads the archive backwards with the requests it has left, from
`boletin.desde` down to `boletin.historico` (2022-12-01, where the bulletin's current site starts;
older bulletins are in a separate digitised archive). Bulletins before 2023 name the advertiser
"Ayuntamiento de Gines". Each notice keeps the bulletin's category (`metadato`, since 2023). Only
items published in the last 30 days go to Telegram and webhooks, so the backfill never reaches
subscribers as news, and only this year's scanned notices are read with OCR.

`GET /api/bop` lists the notices; `POST /admin/bop` (Bearer `ADMIN_TOKEN`) runs a sync.

## Cost guardrails (Workers Paid, $5/month)

Cloudflare has no spending cap, so the Worker stays inside the included allowances itself:

- Workers AI: at most 8,000 neurons per UTC day (free allowance 10,000/day), counted from
  each call's token usage in KV (`aiNeurons:<date>`). Calls beyond it are skipped and retried later.
- Public pages, API, feeds and archived files are served from the edge cache (query string
  ignored), so traffic causes few KV/R2 reads.
- `[limits] cpu_ms = 300000` bounds any single request or cron run (a daily run reads a day's PDFs).
- Preview images are rendered once per content (≈0.3–1 s CPU) and kept in R2 under `og/<version>/<hash>.png`.
- Fetches to the council portal and the BOP are capped per run.

## Pages

All pages share one layout (`src/pages.ts`): header with navigation, footer with sources and data links.
The site is organised in three layers, and the navigation follows them (Hoy · Años · Pleno · Dinero · Más):

1. **Today** (`/`, `src/today.ts`): what is happening now: open deadlines and the next Pleno,
   this week's notices grouped by day, what the last Pleno decided, contracts of the last 30 days
   and a strip with the current year. Nothing historical beyond that strip.
2. **Year** (`/<year>`, `src/yearPage.ts`): everything about one year, one block per source (money,
   staff, investments and debt, Pleno, minor contracts, publications), each linking to its detail.
   Blocks without data for the year are left out. From the first budget year to the current one.
   The same blocks run over any span of time (a `Period`): **terms** (`/mandatos/<desde-hasta>`,
   from the day a corporation takes office to the day the next one does) and **mayors**
   (`/alcaldes/<slug>`), both in `src/termPages.ts`; `/mandatos` compares the terms. Dated records
   (Pleno, contracts, publications) use exact dates; budget years count whole for the span that
   covers 1 July. A new kind of span only needs a `Period` and a call to `periodBody`.
3. **Topics** (`/pleno`, `/presupuesto`, `/fiestas`…): trends across years. Their year selectors
   link back to the year pages.

Only legal entities (S.L., S.A., cooperatives, associations…) are named in the contract lists of
these pages: many minor contracts go to self-employed people, who stay in the official notice
and the API but aren't singled out.

- `/empresas` and `/empresas/<slug>` (`src/companies.ts`): companies awarded minor contracts, with
  how many each year and the amounts the notices publish. Spellings of one company ("X, S.L",
  "X SOCIEDAD LIMITADA") are joined by `companyKey` (name without its legal form). Gines' notices
  stopped stating amounts in 2024, so for 2024 onwards the page can only count contracts.
  Larger contracts come from `contratos-mayores.json`: the signed contracts of the e-office
  contracts category, read one by one (company, NIF, award amount, and whether the council pays
  or receives a fee). Every amount and NIF is kept as written so it can be checked:

      python3 -I tools/sede/descargar.py <sede> "6. INFORMACI|6.3.|6.3.2." /tmp/mayores
      python3 -I tools/sede/verificar_contratos.py instancias/<slug>/contratos-mayores.json /tmp/mayores

  Scanned contracts need OCR first. Tesseract runs without installing it system-wide:
  `apt-get download tesseract-ocr tesseract-ocr-spa tesseract-ocr-eng tesseract-ocr-osd libtesseract5
  libleptonica6`, `dpkg -x` each into a folder, then run its `usr/bin/tesseract` with
  `LD_LIBRARY_PATH` and `TESSDATA_PREFIX` pointing inside it, on pages rendered with
  `pdftoppm -r 300 -gray -png`. Save the text as `<id>.ocr.txt` and mark those contracts
  `"lectura": "ocr"`.
  Documents of that category that are not a new contract (a second copy of one, a BOP notice, the
  certificate of an agreement already counted) go in its `descartados` list with the reason, so
  the weekly check for new contracts (and the alert in /admin) stops listing them.
- `/publicaciones`: board entries and BOP notices in one feed (`public/app.js`), with search and filters.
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
entity), bundled as `instancias/<slug>/presupuesto.json`. To refresh it (each autumn the Ministry publishes the
previous year's accounts and the current year's budget):

    python3 -m venv /tmp/venv && /tmp/venv/bin/pip install access-parser
    # edit the year list in tools/conprel/fetch_all.sh and AVANCE in tools/conprel/build.py
    tools/conprel/fetch_all.sh /tmp/conprel        # downloads ~50 MB per year, ~1 min each to extract
    python3 -I tools/conprel/build.py /tmp/conprel/conprel_out instancias/gines/presupuesto.json

`fetch_all.sh` expects the venv at `$T/venv` and a cookie jar at `$T/hac/cj` under the work dir `$T`.
Comparison group: municipalities of the province of Seville with 10,000–20,000 residents.
Gines is missing from the published 2018 and 2021 accounts and the 2019 budget; the page says so.
The 2021 accounts come from the council's own statements, handed over in December 2026 (access request,
expediente 10350/2026): `extract.py … --sin-entidad` reads that year's comparison towns and
`tools/conprel/liquidacion_pdf.py` adds the council from its two PDFs, refusing any total that does not
add up. The result is an extract like the others (`conprel/Liquidaciones2021.json`, with `origen`), so
the monthly rebuild keeps it.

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
the PNG. Satori is made to run on Workers without `nodejs_compat` (which would make pdf.js take its
Node code path): `[define]` in `wrangler.toml` replaces two `process.env` reads, and `[alias]` points
Node's `fs`/`path` at an empty stub and `harfbuzzjs` at `src/shims/harfbuzz.js`, which hands HarfBuzz
its bundled WebAssembly module. Bump `OG_VERSION` after a
design change to redraw every image.

## Notifications (`src/notify.ts`)

**Email to the operator** through Cloudflare Email Routing (binding `EMAIL`, sender `NOTIFY_FROM`,
recipient the `NOTIFY_EMAIL` secret, which must be a verified destination address). Sent for every
removal request (reply-to the requester, with the commands to act on it) and as a reminder for
requests still open after 20 days. `POST /admin/correo-prueba` sends a test.

    npx wrangler secret put NOTIFY_EMAIL

**Webhooks for programs.** After every scheduled run, publications not delivered before are POSTed to
each subscriber whose topics match: `{ evento: "nuevas-publicaciones", generado, temas, items }`, items in
the JSON Feed shape of `/feeds/<topic>.json` (at most 50 per delivery). Board notices wait until they
have their summary. Each request carries `X-Transparencia-Firma: sha256=<HMAC-SHA256 of the raw body
with the subscriber's secret>`; verify it before trusting the body. Delivery stops after 20 consecutive
failures. The operator manages subscribers (Bearer `ADMIN_TOKEN`):

    GET  /admin/webhooks                                   list (and valid topics)
    POST /admin/webhooks         {"url": "https://…", "temas": ["plazos", "pleno"]}   returns the secret
    POST /admin/webhooks/probar  {"id": "…"}               send a signed test event
    POST /admin/webhooks/borrar  {"id": "…"}

Verifying a delivery in Node:

    const expected = "sha256=" + crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
    if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(req.headers["x-transparencia-firma"]))) reject();

## Regulations (`/normativa`, `src/normativa.ts`, `src/lawText.ts`)

Ordinances, regulations, statutes and bases from the e-office sections in the instance config
(`normativa`: 2.1 drafts, 2.2 ordinances and regulations, 2.3 other provisions, 7.3 urban
planning). Each document is archived in R2 (`normativa/<id>`) and its text read:

- **Text**: all pages, with runs joined without a space when they touch (`extractPdfText` with
  `tight`, so justified lines don't split words). Scanned documents are transcribed page by page
  with `@cf/qwen/qwen3.8-27b` (`transcribePage` in `src/ocr.ts`), three pages per run within the
  daily AI budget.
- **Repairs**: some BOP pages print with a font shifted 29 code points and no spaces; those runs
  are decoded and a text model puts the spaces back (accepted only if it changed nothing else).
- **Notice**: a page of the provincial bulletin is cut to the town's notice (from the line with the
  town's name to the notice reference "36W-6907"); page headers and e-office footers are dropped.
- **Structure**: the agreement around the regulation is kept apart; the regulation is split into
  preamble, titles, chapters, sections, articles, bases, provisions and annexes, each with a stable
  anchor (`#articulo-12`, `#disposicion-final-primera`). An index printed at the start is dropped.
- **Laws cited** ("Ley 39/2015, de 1 de octubre") link to their consolidated text in the BOE through
  the European Legislation Identifier built from the number and date (`/eli/es/l/2015/10/01/39`;
  Andalusian laws as `es-an`).

Pages: `/normativa` (by type, with a search box) and `/normativa/<slug>` (index, full text,
official document and archived copy, `Legislation` JSON-LD, canonical URL); `/api/normativa`;
every regulation and article is in the search (`tipo=norma`); `/sitemap.xml` (an index of `/sitemaps/<part>.xml`, with `lastmod` from each page's own date) lists the regulations
and Pleno sessions. The daily run reads up to 20 new documents and 30 scanned pages (the AI budget usually stops it first); the listing
is refreshed weekly (`POST /admin/normativa?listar` now).

The BOP is the second source (the tax ordinances are only there): regulation notices in the BOP
archive (by the bulletin's category "Fiscales", "Municipales y Reguladoras", "Reglamentos", or
before 2023 by title) are read from their archived PDF, three per run. Publications of the same
regulation (same title once "municipal", "reguladora de la", "de Gines"… are dropped) become one
page with a list of its publications; the text shown is the most complete one, so an amendment
with a few articles does not replace the full text. Scanned BOP notices are left out for now.

## When something fails

What the site does by itself, from the smallest failure to the largest:

- **A source out of reach** (`src/fallos.ts`): HTTP 5xx, 429, a timeout or a dropped connection says
  nothing about the document, so it never uses up its tries nor marks it as "not one of ours". Only
  a real answer (404, not a PDF, unreadable) counts, and then the document is given up. After three
  such failures in a row a run stops asking that source. Every request has a time limit (60 s to
  answer, 5 min to finish).
- **One bad document** never stops the ones behind it.
- **A job that failed** (`src/repaso.ts`): five times a day the recovery pass reads the run log and
  runs again only the jobs whose last run failed, was cut off or never happened. A source out of
  reach is tried on every pass; any other error, once more. Health is then checked again.
- **A page that changed its design**: a board with no notices, or a bulletin page with none, is an
  error and not a day without news. The BOP waits at that day for a week before going on.
- **Damaged or missing data** (`src/respaldo.ts`): every stored list is copied daily to R2
  (`respaldo/<key>/<date>.json`, 14 days, never served). A damaged one is set aside in KV
  (`cuarentena:<key>`, 30 days) and put back from its copy; without a copy it is not written over.
  A write that would lose half of a list or more is refused, and the job fails. If such a write is
  right, make it by hand: `npx wrangler kv key put --binding TRANSPARENCIA_KV --remote <key> --path <file>`.
  Lists with people's addresses or messages are never copied to R2, only set aside if damaged.
- **Alerts not delivered**: webhooks, email and Telegram each keep what was not accepted for the next run.
- **A bad commit** (`tools/deploy.mjs`): Workers Builds checks the types and the tests before it
  deploys, and the public pages after (`tools/humo.mjs`). If one that worked now fails, the previous
  version is put back and the build fails.
- **A workflow that failed** (`vigilancia.yml`, daily): run again, up to three attempts. The same workflow checks
  the site from outside, so GitHub writes to the owner even if every job of the Worker has stopped.
  Workflows save through `tools/publicar.sh`, which refuses broken JSON and retries a push that
  lost the race with another.

- **A vulnerable package** (`tools/dependencias.mjs`, `dependencias.yml`, daily): npm's own fix, and for a
  package that another one holds back, an `overrides` entry with the first patched version. It is
  published only if signatures, types, tests and the trial build pass, and then goes through the
  same deploy checks and rollback as any commit. Nothing published less than three days ago is
  installed. What it can't fix (a package used directly that needs a new major version, a Python
  package, no patch yet) goes to one GitHub issue that closes itself. Only security fixes are automatic: the rest of
  the updates are by hand. An `overrides` entry can go once the package above asks for that version itself.
- **A hijacked package**: packages can't run scripts when installed (`.npmrc`), Python ones are pinned with
  their hash (`tools/requisitos/`), workflows only use GitHub's own actions, and in `dependencias.yml` the
  job that runs packages can't write to the repository; the one that writes accepts only version changes
  from the npm registry.
- **A deploy that failed**: `vigilancia.yml` compares the commit being served with the last one on `main`.
- **The relay's machine**: Debian updates itself; `sudo sh tools/relay/actualizaciones.sh`, once, adds `cloudflared`.

Tests: `npm test` (TypeScript and Python), `npm run test:ts -- <part of a file name>` for some.
`tests/worker-recuperacion.test.ts` runs the real scheduled handler against in-memory KV, R2, AI and
network (`tests/apoyo/falsos.ts`), with failures put in. `comprobar.yml` runs everything on each push.

## Running on its own

Nothing needs the operator's computer. Cloudflare crons (wrangler.toml; weekdays as names,
because Cloudflare counts 1 = Sunday): all daily (UTC): Junta de Gobierno 04:10, BOP 04:25,
regulations 04:40, press and Pleno re-reading 05:20, the board and contract copies 06:00; minor
contracts and new major contracts Mondays 05:00, Pleno Mondays 05:45. GitHub Actions: tenders daily
(licitaciones.yml), OCR of scanned Junta minutes and of scanned regulations daily
(ocr-junta.yml, ocr-normativa.yml: Tesseract, which leaves the Workers AI budget to the
summaries; ocr-junta.yml also reads the board's scanned notices, which the Worker's own AI OCR
only retries after Tesseract has failed twice on them; tools/ocr/normativa.py also runs locally), open-data copy
Mondays (datos.yml), budgets from CONPREL monthly (conprel.yml, with the yearly extracts in
instancias/gines/conprel/, the neighbours' totals included), the neighbours' tenders and minor
contracts weekly (vecinos.yml), and keepalive.yml, which re-enables the scheduled workflows
every month (GitHub disables them after 60 days without activity).

Health (src/health.ts): after the 06:00 run the Worker checks that every job ran recently and
without errors, that the home relay answers, that the Telegram digest went out, that each source still produces new items, and that every GitHub workflow's
last run succeeded (with GITHUB_TOKEN, a fine-grained token with read-only access to Actions on
this repository; without it GitHub often refuses the anonymous requests, and the workflows are
then not checked). Problems go to the operator's Telegram chat (linked once with the button
on /admin, a one-time `t.me/<bot>?start=adm_…` link) and to NOTIFY_EMAIL: when the list
changes, every three days while it lasts, and once when it clears. `/admin/salud` shows the
check now (`?enviar=1` also sends it). Still manual: reading new major contracts (they are
detected, archived and listed on /empresas as pending), the budget annexes and gobierno.json.

E-office relay (`src/egress.ts`, `tools/relay/relay.mjs`): since 13 December 2026 the e-office
drops many connections from Cloudflare (HTTP 522, and 503 since 16 December) and from GitHub's
machines, and answers home connections. A GET to the e-office that fails from the Worker (52x,
502-504 or no connection) is made again through a relay on a machine with a home connection,
reached by a Cloudflare Tunnel at SEDE_RELAY_URL (secret SEDE_RELAY_TOKEN); after a failure the
relay goes first for 15 minutes. The relay only takes GET and HEAD to `https://*.sedelectronica.es`,
follows redirects only within it, and listens on 127.0.0.1:8790; it and cloudflared should run
as unprivileged system services with their secrets readable by root only. With the relay down,
the Worker goes direct as before. Each job's e-office requests (direct, failed, relayed) and the
data centre it ran in are kept in KV `sedeSalida`.

## Junta de Gobierno Local (`/junta-de-gobierno`, `src/junta.ts`)

The minutes of the Junta de Gobierno Local (e-office section 1.5.2.2, `actasJunta` in the
instance config), read daily by `src/juntaSync.ts` (cron `10 4 * * *`): date, attendance and
each agenda item with case files, a category, the result, the largest amount in the resolution,
companies named, warning signs (contract modifications and extensions, extrajudicial credit,
validations, missing audit, objections) and a redacted extract. Rule-based, no AI.
Privacy: extracts replace private individuals ("D./Dª/Sr./Sra. Name", except Junta members),
identity numbers, home addresses, e-mails, phones and natural persons who won contracts;
emergency social aid keeps only its amounts. Copies of minutes whose PDF shows full DNIs (the
2019 template) are archived but not served (410). The first load was a seed parsed offline
with the same code; the Worker archives the copies and reads new minutes. Scanned minutes
(~110) wait for OCR: `.github/workflows/ocr-junta.yml` runs Tesseract and posts the text to
`/admin/junta/texto` (needs the `ADMIN_TOKEN` GitHub secret). Pages: `/junta-de-gobierno`,
`/junta-de-gobierno/<year>`, `/junta-de-gobierno/<id>`; data: `/api/junta`; search kind
`junta`; MCP tool `junta_de_gobierno`.

## MCP server (`/mcp`, `src/mcp.ts`)

A public, read-only [Model Context Protocol](https://modelcontextprotocol.io/) server, so people
can connect their own AI assistant and ask about the council. Streamable HTTP, stateless JSON
responses, no auth, CORS open; GET `/mcp` from a browser shows how to connect each client.
Tools: `buscar`, `contratos_menores`, `empresas`, `empresa`, `contratos_mayores`,
`licitaciones`, `plenos`, `normativa`, `norma`, `novedades`, `presupuesto`. It runs no AI and
reads the same public data as the pages (natural persons by code).

## Natural persons in the contracts (`src/people.ts`)

Many minor contracts go to self-employed people under their own names. The site never publishes
those names, but groups each person's contracts under a stable code, "Adjudicatario 7K2QX", so
a person with many contracts shows up in /empresas and /empresas/senales. The code is an HMAC
(secret `PSEUDONYM_KEY`) of the normalised name, so it cannot be recomputed from the names in
the council's notices; the normalisation joins the spellings of one person (accents, case,
titles, particles and given-name abbreviations: "Mª Ángeles", "Mari Ángeles", "María de los
Ángeles"). Code pages are noindex. Only the internal data (KV `contratos`, read by the syncs)
keeps the names; pages, `/api/contratos`, feeds, Telegram and search use `loadPublicContracts`.
A name is a company if it has a legal form, a business word, is a single word or a company tax
id, or another spelling of it is one (`isCompany` in `src/yearPage.ts`); personal tax ids and
"D./Dña./Don" are always persons.

## Tenders (`/empresas/licitaciones`, `tools/placsp/`)

The council's tenders from the Plataforma de Contratación del Sector Público (PLACSP): the
Ministry of Finance publishes every tender update in Spain as ATOM (dataset 643, minor
contracts excluded). `tools/placsp/extract.py` keeps the council's entries (DIR3 `L01410476`,
NIF `P4104700B`), the latest version of each tender, and writes `instancias/gines/licitaciones.json`
(bundled into the Worker). The national feed is far too large for the Worker (~10 MB per page of
500 updates), so `.github/workflows/licitaciones.yml` reads it daily from the newest page back
to the last update already in the file and commits the result, which deploys the site.
History comes from the yearly archives (`tools/placsp/backfill.sh 2018 2026`: large downloads
from a slow server, kept in `.placsp/`, ignored by git). PLACSP's firewall rejects plain
automated requests, so the tool sends browser-like headers.

The page shows open tenders, and for each award the bids received (one bid is flagged), budget,
award and discount, and the company (linked to its page when it also has minor contracts);
`/empresas/senales` lists the single-bid awards. Minor contracts are not tendered, and the
council does not report them to PLACSP (checked: none of its identifiers in October 2025's
minor-contracts data), so their 2024-2026 amounts are still not available.

## Admin status (`/admin`)

`/admin` is a page behind Cloudflare Access, with the same login as callejero.gines.city/admin:
one Access application ("Callejero · admin") lists both paths, so its policy and session cover
both. The Worker checks Access's signed token too (`src/access.ts`, `ACCESS_TEAM_DOMAIN` and
`ACCESS_AUD` in `wrangler.toml`), so `/admin` stays closed if Access is ever misconfigured. The
paths that scripts call with a bearer token are bypassed in a second Access application
("Transparencia · máquinas"): `/admin/{junta,normativa}/{escaneadas,texto}`,
`/admin/tablon/{escaneados,texto}` and `/admin/prensa/{sin-texto,texto,buscar}`. Every other
`/admin/*` path also accepts `ADMIN_TOKEN` as a bearer token, but Access stops a script before the
Worker: from outside, call them with an Access service token as well, or add the path to the
bypass. Without Access (wrangler dev), the page asks for `ADMIN_TOKEN` once (kept in the tab's
session storage). It shows what every scheduled job has recorded: AI neurons used today against the daily limit, board,
BOP (with the progress of the archive read backwards and notices by category), regulations
(documents, articles, scans still being read page by page, discarded documents), contracts
(copies pending and failed, notices not parsed), Pleno, Telegram and webhooks, refreshed every
minute. The same data is `GET /admin/estado` (Bearer `ADMIN_TOKEN`). The token is a Worker
secret and can't be read back: to change it, `npx wrangler secret put ADMIN_TOKEN`.

## Search (`/buscar`, `src/search.ts`)

Word search over what the site publishes: board and BOP notices (title, summary, key facts,
agenda), Pleno items and questions, minor contracts and companies. Not the full text of the PDFs:
many notices name private individuals, and the site should not become a way to look people up.
Accents, case and plural endings are ignored, a few synonyms are expanded (ayuda ↔ subvención,
basura ↔ residuos…) at half weight, and every word must match. A case file (`938/2026`), decree
(`2026-3595`) or BOP CVE finds its documents directly. The index (~2,700 items) is built in
~30 ms and cached for 10 minutes; a search takes ~3 ms.

    GET /buscar?q=piscina[&tipo=anuncio|pleno|contrato|empresa]   page (noindex)
    GET /api/buscar?q=piscina                                      JSON

The header has a search box on every page, and the Telegram bot answers `/buscar <words>` (or
any plain message) with the top 8 results.

## Telegram channel (`src/telegram.ts`)

Every morning from 08:00 (Madrid), the channel set as `telegram` in the instance config gets a
digest of what was published since the previous one (board, BOP, minor contracts; the same items
as the feeds, so withdrawn notices are never posted), plus a reminder for deadlines that close
within 3 days. Notices with the same title are grouped. Nothing new, no message. The queue is in
KV (`telegram`) and is only emptied once Telegram accepts the post, so a failed post is retried on
the next run. The first run only records what exists.

Setup: create a bot with @BotFather, make it an administrator of the channel with permission to
post, set `telegram: "<handle>"` in `instancias/<slug>/instancia.ts`, and store the token:

    npx wrangler secret put TELEGRAM_BOT_TOKEN      # name first, then paste the token as the value
    POST /admin/telegram/probar                     # checks the token, posts a test message
    POST /admin/telegram/enviar                     # posts the digest now instead of at 08:00
    POST /admin/telegram/configurar                 # re-applies the presentation (below) now

The Worker also sets up the presentation itself (`src/telegramBot.ts`), once per `SETUP_VERSION`
and retried on each run until every step works: the channel photo and description, a pinned welcome post, and the bot's
photo, description, command menu and webhook (`/telegram/webhook`, authenticated with a secret derived
from the token). In a private chat the bot answers `/hoy` (latest notices) and `/plazos` (open
deadlines). The bot needs the channel permissions to change info, post, edit and pin messages.
The pictures are `public/telegram/canal.jpg` and `bot.jpg` (640×640 JPG); to change them, replace
the file and bump `SETUP_VERSION` in `src/telegramBot.ts`.

## What they said and what they did (`/dijeron-hicieron`)

The council's own newspaper and Feria magazines (`/prensa`) are set against the record of what
it did. Three steps, each in its own file:

1. **Claims** (`src/afirmaciones.ts`). The OCR text of each issue (KV `prensa-texto/<id>`) is
   read newest issue first, in blocks of pages (~14,000 characters; only pages that mention the
   council and something it builds, buys or pays for). Workers AI (Llama 3.3 70B) lists the
   verifiable claims: works, purchases, services, investments, grants, plans with a deadline;
   each with the passage that says it, the amount, who pays, the deadline and the place. A claim
   whose passage is not on the page is dropped. VAT is read from the words after the amount, not
   asked of the model. Up to six blocks per daily run (`20 5 * * *`), within the AI budget's reserve;
   KV `afirmaciones`. Asking for the answer with `response_format: json_schema` made this model
   return empty lists, so the JSON is asked for in the prompt.
2. **Matching** (`src/afirmacionesCruce.ts`, `src/hechos.ts`). Every record the site holds
   (minor and major contracts, tenders, Junta agreements except social aid, licences and staff,
   Pleno items, board and BOP notices) is indexed; each claim gets up to six candidates by the
   rarity of the words they share, a window of dates that depends on whether the claim is done,
   under way or announced, and a bonus when the amounts agree (with or without VAT). The model
   then says which candidates are that same work, only when a claim's candidates change. KV
   `afirmaciones-cruce`. The verdict: *hay rastro*, *cifra distinta*, *todavía en plazo* (an
   announcement less than a year old), *sin rastro todavía*, or *sin datos* (before the first
   full year of Junta minutes).
3. **Review** (`/admin/dijeron`, behind Access). Nothing is public until the operator publishes
   it, after ticking the records that are really that work's own (this replaces the model's
   choice) and, optionally, adding a public note. KV `afirmaciones-revision`.

`POST /admin/dijeron/leer?llamadas=N` reads N blocks now; `POST /admin/dijeron/cruzar` matches now;
`GET /admin/dijeron/estado` returns the claims read so far.

## Pleno minutes (`/pleno`)

What the Pleno decides and how each group votes, read from the minutes (actas) the council
publishes in its e-office transparency section (`actasPleno` path in the instance config; for
Gines `1.5.1. PLENO → 1.5.1.2. ACTAS`, 82 documents since June 2019).

`src/pleno.ts` reads each minutes text (all pages, `src/extract.ts`) with fixed rules, no AI:
date, kind and length of the session, attendance (by group, and the "quince miembros de los
diecisiete" count), each agenda item with its kind (motion, proposal, report…), who proposed it,
its result and the vote of each group with seats ("a favor del Grupo PSOE (11) y del Grupo Popular
(2)…"), and the "Ruegos y preguntas" of the opposition, attributed to councillor and group. Figures
are approximate (summarised minutes, several templates over the years) and every session links to
its minutes; videos, scans and certificates of recordings are skipped.

Rebuilding everything from the e-office:

    python3 -I tools/sede/descargar.py <sede> "1. INSTITUCIONAL|1.5.|1.5.1.|1.5.1.2." /tmp/actas
    npm run textos -- /tmp/actas                              # text of every PDF, all pages
    npm run plenos -- /tmp/actas instancias/<slug>/plenos.json # parse; prints one line per session
    npm run plenos -- /tmp/actas --detalle 2026-0011           # one session in full
    npx wrangler kv key put --remote --namespace-id <id> plenos --path instancias/<slug>/plenos.json

`tools/sede/descargar.py` downloads any transparency category (budgets, Junta de Gobierno,
ordinances…), not only minutes. In the Worker, `src/plenoSync.ts` runs every Monday at 05:45 UTC
(and on `POST /admin/plenos`): it lists the category, archives and parses up to two new minutes per
run (parsing a long PDF is CPU-heavy) and archives copies of seeded ones in R2 under `actas/`,
served at `/archivo/actas/<id>.pdf`. `/api/plenos` returns all sessions as JSON.

The category readers (minor contracts, Pleno, Junta de Gobierno) skip a category whose document
count is unchanged. That misses a document the council replaced with another, so each one also
lists its category in full at least once a day, and on demand with `?forzar`:

    curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" "https://<sitio>/admin/contratos?forzar"
    curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" "https://<sitio>/admin/plenos?forzar"
    curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" "https://<sitio>/admin/junta?forzar"
    curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" "https://<sitio>/admin/normativa?listar"
