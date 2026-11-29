"""Parse minor-contract award notices ("ANUNCIO WEB DE TRANSPARENCIA Y ADJUDICACIÓN CONTRATO
MENOR") into data/contratos-menores.json.
Usage: parse.py <texts.jsonl> <list.json> <out.json>
texts.jsonl: {id, text} per document (PDF text layer, or OCR for scans; the last line per id wins
when it has text)."""
import json, re, sys
texts_path, list_path, out_path = sys.argv[1:4]
BASE = "https://ayuntamientodegines.sedelectronica.es/preview-document/"

texts = {}
for line in open(texts_path):
    r = json.loads(line)
    if r.get("text") or r["id"] not in texts:
        texts[r["id"]] = r

LABELS = [
    ("expediente", r"REFERENCIA\s*/?\s*N[ÚU]MERO\s+DE(?:\s+EXPEDIENTE)?"),
    ("titulo", r"T[ÍI]TULO\s+DEL\s+PROCEDIMIEN?TO"),
    ("tipo", r"TIPO\s+DE\s+PROCEDIMIENTO"),
    ("unidad", r"UNIDAD\s+PROMOTORA"),
    ("ofertas", r"OFERTAS\s+PEDIDAS\s*/\s*RECIBIDAS"),
    ("adjudicatario", r"ADJUDICATARIO"),
    ("importe", r"IMPORTE"),
    ("duracion", r"DURACI[ÓO]N?"),
    ("fecha", r"FECHA\s+DE\s+ADJUDICACI[ÓO]N"),
]
NOISE = re.compile(r"(Excmo\.?\s*Ayto\.?.*|www\.gines\.es|AYUNTAMIENTO DE GINES|Cód\. Validación.*|Verificación:.*|Documento firmado.*|Página \d+ de \d+)", re.I)


def fields(text):
    text = NOISE.sub(" ", text)
    flat = re.sub(r"\s+", " ", text)
    spans = []
    for key, pattern in LABELS:
        m = re.search(pattern, flat)
        if m:
            spans.append((m.start(), m.end(), key))
    spans.sort()
    out = {}
    for i, (start, end, key) in enumerate(spans):
        stop = spans[i + 1][0] if i + 1 < len(spans) else len(flat)
        value = flat[end:stop].strip(" :.-")
        # the "EXPEDIENTE" word of a split label sometimes lands after the number
        value = re.sub(r"^EXPEDIENTE\s*", "", value) if key != "expediente" else re.sub(r"\s*EXPEDIENTE\s*", " ", value).strip()
        out[key] = value
    return out


def amount(value):
    if not value:
        return None
    m = re.search(r"(\d{1,3}(?:[.\s]\d{3})*(?:,\d{1,2})?|\d+(?:,\d{1,2})?)\s*(?:€|euros?|EUR)", value, re.I) or re.search(r"(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:,\d{1,2})?)", value)
    if not m:
        return None
    try:
        return round(float(m.group(1).replace(" ", "").replace(".", "").replace(",", ".")), 2)
    except ValueError:
        return None


def date(value):
    if not value:
        return None
    m = re.search(r"(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{2,4})", value)
    if not m:
        return None
    d, mo, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
    y = y + 2000 if y < 100 else y
    if not (1 <= d <= 31 and 1 <= mo <= 12 and 2015 <= y <= 2030):
        return None
    return f"{y:04d}-{mo:02d}-{d:02d}"


def clean(value, limit=300):
    if not value:
        return None
    value = re.sub(r"\s+", " ", value).strip(" .:-")
    return value[:limit] or None


urls = json.load(open(list_path))
contracts, unparsed = [], []
for url in urls:
    uid = url.rsplit("/", 1)[1]
    r = texts.get(uid)
    if not r or not r.get("text"):
        unparsed.append(uid)
        continue
    f = fields(r["text"])
    if not f.get("titulo"):
        unparsed.append(uid)
        continue
    contracts.append({
        "id": uid,
        "expediente": clean(f.get("expediente"), 40),
        "titulo": clean(f.get("titulo")),
        "unidad": clean(f.get("unidad"), 80),
        "adjudicatario": clean(f.get("adjudicatario"), 160),
        "importe": amount(f.get("importe")),
        "fecha": date(f.get("fecha")),
        "ofertas": clean(f.get("ofertas"), 20),
        "ocr": bool(r.get("ocr")),
        "url": BASE + uid,
    })
contracts.sort(key=lambda c: (c["fecha"] or "", c["expediente"] or ""), reverse=True)
json.dump(contracts, open(out_path, "w"), ensure_ascii=False, indent=0)
ok = sum(1 for c in contracts if c["importe"] is not None and c["fecha"])
print(f"documents {len(urls)}, parsed {len(contracts)} (amount+date {ok}), unparsed {len(unparsed)}")
