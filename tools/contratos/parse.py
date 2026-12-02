"""Parse minor-contract award notices ("ANUNCIO WEB DE TRANSPARENCIA Y ADJUDICACIÓN CONTRATO
MENOR") into instancias/gines/contratos-menores.json.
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
    ("titulo", r"T[ÍI]TULO\s+DEL\s+PROCEDIMIEN?T?O"),
    ("tipo", r"TIPO\s+DE\s+PROCEDIMIENTO"),
    ("unidad", r"UNIDAD\s+PROMOTORA"),
    ("ofertas", r"OFERTAS\s+PEDIDAS\s*/\s*RECIBIDAS"),
    ("adjudicatario", r"ADJUDICATARIO"),
    ("importe", r"IMPORTE"),
    ("duracion", r"DURACI[ÓO]N?"),
    ("fecha", r"FECHA\s+DE\s+ADJUDICACI[ÓO]N"),
]
# "Ayuntamiento de Gines" only as a line of its own (the footer): inside the text it is part of
# the contract's object. Same rule as ruidoContratos in instancias/gines/instancia.ts.
NOISE = re.compile(r"(Excmo\.?\s*Ayto\.?.*|www\.gines\.es|^[ \t]*AYUNTAMIENTO DE GINES[ \t.]*$|Cód\. Validación.*|Verificación:.*|Documento firmado.*|Página \d+ de \d+)", re.I | re.M)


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
    # Same rule as amount() in src/contracts.ts: a number is read whole ("17521,85" was read as
    # 175), and a dot before one or two final digits is a decimal point.
    m = re.search(r"(?<![\d.,])(\d{1,3}(?:[.\s]\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?![\d.,]\d)\s*(?:€|euros?|EUR)", value, re.I) or re.search(
        r"(?<![\d.,])(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?![\d.,]\d)", value
    )
    if not m:
        return None
    digits = m.group(1).replace(" ", "")
    try:
        return round(float(digits if re.fullmatch(r"\d+\.\d{1,2}", digits) else digits.replace(".", "").replace(",", ".")), 2)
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


def clean(value, limit=300, mark=True):
    if not value:
        return None
    value = re.sub(r"\s+", " ", value).strip(" .:-")
    if len(value) <= limit:
        return value or None
    if not mark:  # the CPV field: only its code is read
        return value[:limit]
    # Cut at the last whole word, ending in "…" (same rule as clean() in src/contracts.ts).
    cut = value[: limit - 1]
    word = cut.rfind(" ")
    return re.sub(r"[\s,;:.-]+$", "", cut[:word] if word > limit / 2 else cut) + "…"


# Newer template (2020 onwards): "ANUNCIO DE ADJUDICACIÓN DE CONTRATO MENOR." It has no amount.
NEW_LABELS = [
    ("expediente", r"N[ºo°]\s*de\s+expediente:"),
    ("titulo", r"OBJETO\s+DEL\s+CONTRATO:"),
    ("tramitacion", r"TIPO\s+DE\s+TRAMITACI[ÓO]N:"),
    ("tipoContrato", r"TIPO\s+DE\s+CONTRATO:"),
    ("duracion", r"PLAZO\s+DE\s+EJECUCI[ÓO]N:"),
    ("cpv", r"C[óo]digos?\s+CPVs?:"),
    ("fecha", r"FECHA\s+DE\s+ADJUDICACI[ÓO]N:"),
    ("organo", r"[ÓO]RGANO\s+DE\s+CONTRATACI[ÓO]N:"),
    ("adjudicatario", r"Datos\s+(?:de\s+Adjudicatario/?a?|personales\s+interesado):\s*(?:Nombre\s+y\s+Apellidos|Raz[óo]n\s+Social):"),
    ("cif", r"CIF:"),
    ("representante", r"Datos\s+del?\s+representante:"),
]


def fields_new(text):
    text = NOISE.sub(" ", text)
    text = re.sub(r"Calle Conde de Ofalia.*", " ", text)
    flat = re.sub(r"\s+", " ", text)
    spans = sorted((m.start(), m.end(), key) for key, pattern in NEW_LABELS for m in [re.search(pattern, flat, re.I)] if m)
    out = {}
    for i, (start, end, key) in enumerate(spans):
        stop = spans[i + 1][0] if i + 1 < len(spans) else len(flat)
        out[key] = flat[end:stop].strip(" :.-")
    return out


# Resolutions: "Visto el expediente nº 4071/2021 de contrato menor "X" ... a favor de la entidad Y con CIF ...
# totalizándose el precio de adjudicación del contrato en 150 €"
def fields_resolution(text):
    flat = re.sub(r"\s+", " ", text)
    out = {}
    m = re.search(r"expediente\s*n[ºo°]\s*([\d\s]+/\s*\d{4})", flat, re.I)
    if m: out["expediente"] = m.group(1).replace(" ", "")
    m = re.search(r"contrato menor\s*[\"“]([^\"”]{5,250})[\"”]", flat, re.I)
    if m: out["titulo"] = m.group(1)
    m = re.search(r"a favor de (?:la entidad |D\.?ª? |Dña\.? |D\. )?(.{3,120}?)(?:,)? con (?:CIF|NIF|DNI)", flat, re.I)
    if m: out["adjudicatario"] = m.group(1)
    m = re.search(r"precio de adjudicaci[óo]n del contrato en\s*([\d.,]+)\s*€", flat, re.I) or re.search(r"por un precio de\s*([\d.,]+)\s*€", flat, re.I)
    if m: out["importe"] = m.group(1) + " €"
    m = re.search(r"Fecha Firma:\s*(\d{2}/\d{2}/\d{4})", flat)
    if m: out["fecha"] = m.group(1)
    return out


urls = json.load(open(list_path))
contracts, unparsed = [], []
for url in urls:
    uid = url.rsplit("/", 1)[1]
    r = texts.get(uid)
    if not r or not r.get("text"):
        unparsed.append(uid)
        continue
    text = r["text"]
    if text.lstrip().startswith("ANUNCIO DE ADJUDICACI"):
        f, template = fields_new(text), "2020"
    elif re.search(r"Visto el expediente", text[:400], re.I) or text.lstrip().startswith("RESOLUCI"):
        f, template = fields_resolution(text), "resolucion"
    else:
        f, template = fields(text), "2018"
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
        # year from the award date, else from the file number ("4071/2021")
        "año": (date(f.get("fecha")) or "")[:4] or ((re.search(r"/\s*(20\d{2})", f.get("expediente") or "") or [None, None])[1]),
        "ofertas": clean(f.get("ofertas"), 20),
        "tramitacion": clean(f.get("tramitacion"), 40),
        "tipoContrato": clean(f.get("tipoContrato"), 40),
        "cpv": clean(f.get("cpv"), 20, False),
        "duracion": clean(f.get("duracion"), 80),
        "organo": clean(f.get("organo"), 80),
        "plantilla": template,
        "ocr": bool(r.get("ocr")),
        "url": BASE + uid,
    })
contracts.sort(key=lambda c: (c["fecha"] or "", c["expediente"] or ""), reverse=True)
json.dump(contracts, open(out_path, "w"), ensure_ascii=False, indent=0)
ok = sum(1 for c in contracts if c["importe"] is not None and c["fecha"])
print(f"documents {len(urls)}, parsed {len(contracts)} (amount+date {ok}), unparsed {len(unparsed)}: {unparsed[:5]}")
