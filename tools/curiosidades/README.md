# Curiosidades

On the site: `/curiosidades` shows what the operator published from `/admin/curiosidades`.
The Worker (`src/curiosidades.ts`) finds the candidates itself in what it already holds
(contract titles, Junta agreements, board summaries, the curated major contracts) and the daily
06:00 run tells the admin Telegram chat what is new to review. The word list is shared:
`src/curiosidadesTemas.json`.

The tools here do what the Worker can't: read every page of the major contracts, with OCR for
the scans. `--enviar` sends those candidates to the same review queue:

    ADMIN_TOKEN=… python3 -I tools/curiosidades/buscar.py /tmp/cur --textos /tmp/mayores/textos.jsonl --lista /tmp/mayores/lista.json --enviar

Each full-text candidate also carries the priced rows of the tables that hold a match
("mesa antigua de roble, estilo georgiano … 690,00"): in an OCR'd price table a cell wraps above
and below its row number, so each line goes to the nearest numbered row, and the row's last
amount is its total. On the review page you tick the rows to publish; the page shows them and
their sum.

Since 2024 the minor-contract notices print no amount (and the council doesn't report them to
PLACSP's minor-contracts dataset either: checked for 2025 and October 2026), so those cards say
"importe no publicado". Matching Junta amounts by company name was tried and rejected: it joins
unrelated matters (licences, other contracts' extensions).

Full-text quotes can include names from signature blocks (ID numbers are masked): read the
quote before publishing.

## Offline report

The offline tools look through what the council publishes for details a neighbour would find striking: sweets
bought by emergency procedure, an antique Georgian oak desk and a marble fireplace added to a
furniture contract as "mejoras de calidad", a statue, a mechanical bull. The output is a **review list**,
not a publication. Every line quotes the document and links the original, and nothing should
appear on the site until someone has read that original.

No AI. A word list by theme (`src/curiosidadesTemas.json`) and three signals from the figures:

- modifications of a contract between 15 and 20 % of the award price (the limit for an
  unplanned modification is 20 %, art. 205 LCSP),
- minor contracts processed by emergency procedure,
- words that appear in a single contract title (in `candidatos.json` only: many are names).

## Run

    # 1. Titles and agreements already on the site (contracts, Junta de Gobierno, tablón)
    python3 -I tools/curiosidades/buscar.py /tmp/cur

    # 2. Full text of the major contracts, all pages: the striking lines are in the annexes
    python3 -I tools/sede/descargar.py https://ayuntamientodegines.sedelectronica.es "6. INFORMACI|6.3.|6.3.2." /tmp/mayores
    pip install rapidocr onnxruntime pillow     # once, in a virtualenv; needs pdftoppm and pdfinfo
    python3 tools/curiosidades/textos.py /tmp/mayores /tmp/mayores/textos.jsonl
    python3 -I tools/curiosidades/buscar.py /tmp/cur --textos /tmp/mayores/textos.jsonl --lista /tmp/mayores/lista.json

Read `/tmp/cur/informe.md`. `--textos/--lista` can be repeated for other folders downloaded
with `descargar.py` (Junta minutes, budget annexes...). Every step skips work already done.
The API answers are cached in the output folder as `api-*.json`; delete them to fetch again.

Natural persons are never named: a contract awarded to one says "persona física". The Junta
items about licences and routine business are left out (they name the activity and the
applicant, not a council expense).

When a word brings in only noise, narrow it in `src/curiosidadesTemas.json` and add the noisy line to
`tests/curiosidades.test.ts` and `tests/test_curiosidades.py`.
