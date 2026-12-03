# Minor contracts (contratos menores)

The council publishes each minor-contract award notice ("Anuncio web de transparencia y
adjudicación contrato menor") as a document in its e-office transparency section
6.3.1 CONTRATOS MENORES. About two thirds are scanned images, so they are OCR'd.

    python3 -I tools/contratos/list.py /tmp/cm/list.json            # all preview-document links
    python3 -I tools/contratos/fetch.py /tmp/cm/list.json /tmp/cm/pdf # ~2 requests per document
    node tools/contratos/texts.mjs /tmp/cm/pdf /tmp/cm/texts.jsonl     # text layer, reading order
    pip install rapidocr onnxruntime pillow                            # once
    python3 -I tools/contratos/ocr.py /tmp/cm/pdf /tmp/cm/texts.jsonl /tmp/cm/ocr  # scans (needs pdftoppm)
    python3 -I tools/contratos/parse.py /tmp/cm/texts.jsonl /tmp/cm/list.json instancias/gines/contratos-menores.json

Every step skips work already done, so it can be re-run to pick up new notices.
Events are assigned at render time from the contract title (src/fiestas.ts, EVENTS).

## Weekly update (in the Worker)

`src/contracts.ts` runs every Monday at 05:00 UTC (cron `0 5 * * 1`) and on `POST /admin/contratos`:
it walks the same section with one session (retrying if the portal answers with the wrong page),
skips the walk when the section's document count hasn't changed, and for each new notice downloads
the PDF, archives it in R2 (`contratos/<id>`, served at `/archivo/contratos/<id>.pdf`), extracts the
text and parses it (a TypeScript port of `parse.py`, identical output on all existing notices).
Contracts are stored in KV (`contratos`); `GET /api/contratos` returns them. Notices without a text
layer (scans) or with an unknown layout are recorded in `contratosSync.noText` for manual review;
the OCR step only exists in the offline tools. The status is in KV `contratosStatus`.

Copies of notices that were loaded without one (the initial 1,438 came from these offline tools,
which don't write to R2) are filled in by the hourly run: `archiveMissingContracts` in
`src/worker.ts` lists `contratos/` in R2, then archives up to 40 missing notices per run, newest first.
An id that fails 3 times is left to the daily 06:00 run, which retries it every day (KV
`contratosCopias`); a batch stops after 3 failures in a row (portal down).
`POST /admin/contratos/copias?n=100` runs a batch on demand, failed ids included.

Some notices in the section are award decrees instead of the standard notice ("Resolución …
PRIMERO. Adjudicar el contrato menor de X a favor de Y con NIF/CIF … totalizándose el precio …").
`parseDecree` in `src/contracts.ts` reads them (title, company, amount with VAT, case file; the
date is printed in the margin, which the text extraction skips, so only the year is kept). Tax
ids are never stored. `parse.py` does not handle them. Notices the sync could not parse
(`contratosSync.noText`) are read again from their archived copy, with OCR for scans, by the daily
run (`retryUnparsedContracts`, up to 3 tries each; `POST /admin/contratos/revisar` runs it now).

## Tramitación, tipo, plazo and órgano (2024 template)

The notices since 2024 also say how the contract was processed (`tramitacion`: Ordinario,
Urgente, Emergencia), its type (`tipoContrato`), its `duracion` (plazo de ejecución, free text)
and the `organo` de contratación (the mayor or a councillor's delegación). The parsers keep them
as printed; `src/contractFacets.ts` groups them when `/contratos` is built (a month is 30 days, a
year 365; dates and numbers without a unit are listed apart, never guessed) and adds who held
each delegación on the award date, from the decrees listed in `delegaciones` in
`instancias/<slug>/instancia.ts`.

To fill them in for notices read before they were kept, or after a parser change:

    mkdir -p /tmp/cm/pdf /tmp/cm/out
    curl -s https://transparencia.gines.city/api/contratos -o /tmp/cm/api.json
    # every archived copy: /archivo/contratos/<id>.pdf → /tmp/cm/pdf/<id>.pdf
    npm run campos -- /tmp/cm/pdf /tmp/cm/out --api /tmp/cm/api.json
    # read /tmp/cm/out/informe.txt: every difference with what is published, field by field
    curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" \
      --data @/tmp/cm/out/campos.json https://transparencia.gines.city/admin/contratos/campos

`campos.ts` reads each copy with the Worker's own `extractPdfText` and `parseNotice`. The endpoint
merges only those five fields, plus the awardee where the stored contract has none; running it
twice changes nothing.

The same endpoint also corrects a published `titulo` or `importe` (`{id: {titulo, importe}}`),
which the automatic re-reads never change. Use it after a parser fix: run `campos.ts` with the
code before and after the fix on the same copies, and send only the ids whose title or amount
changed between the two runs (so a difference that comes from the text extraction, not the fix,
is left alone); check each one against its PDF first. The value it replaces is kept in the
contract's `corregido` (`{titulo?, importe?, fecha}`), and the change goes in /metodo
(`src/method.ts`). Scans (no text layer) are not read by `campos.ts`: correct them by hand from
their OCR text.
