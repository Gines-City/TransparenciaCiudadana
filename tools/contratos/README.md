# Minor contracts (contratos menores)

The council publishes each minor-contract award notice ("Anuncio web de transparencia y
adjudicación contrato menor") as a document in its e-office transparency section
6.3.1 CONTRATOS MENORES. About two thirds are scanned images, so they are OCR'd.

    python3 -I tools/contratos/list.py /tmp/cm/list.json            # all preview-document links
    python3 -I tools/contratos/fetch.py /tmp/cm/list.json /tmp/cm/pdf # ~2 requests per document
    node tools/contratos/texts.mjs /tmp/cm/pdf /tmp/cm/texts.jsonl     # text layer, reading order
    pip install rapidocr onnxruntime pillow                            # once
    python3 -I tools/contratos/ocr.py /tmp/cm/pdf /tmp/cm/texts.jsonl /tmp/cm/ocr  # scans (needs pdftoppm)
    python3 -I tools/contratos/parse.py /tmp/cm/texts.jsonl /tmp/cm/list.json data/contratos-menores.json

Every step skips work already done, so it can be re-run to pick up new notices.
Events are assigned at render time from the contract title (src/fiestas.ts, EVENTS).
