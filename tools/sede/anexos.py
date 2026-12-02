"""Staff positions, investments and debt from the documents filed with each year's budget.

Usage: python3 -I tools/sede/anexos.py <sede> <out.json> <year>=<dir> [<year>=<dir> ...]
  e.g. tools/sede/anexos.py https://ayuntamientodegines.sedelectronica.es \
         instancias/gines/anexos.json 2019=/tmp/pres/2019 2020=/tmp/pres/2020

Each <dir> is a budget-year folder downloaded with tools/sede/descargar.py (lista.json and the
PDFs), e.g. "3. ECON|3.1.|3.1.1.|PRESUPUESTO 2022". Needs pdftotext (poppler-utils): these are
tables, and its -layout mode keeps the columns. Reads, by title:
  - "PLANTILLA": totals of each section (civil servants, permanent and temporary staff), as
    the document states them ("TOTAL n  Vacantes: v"); nothing is counted from the rows.
  - "ANEXO DE INVERSIONES": one line per budget line (programme, economic code, description,
    amount, department).
  - "ANEXO DEL ESTADO DE LA DEUDA": balance at 1 January, new debt, repayments and balance at
    31 December, by type.
Every figure keeps the document it came from (id and link), so it can be checked.
"""
import json, re, subprocess, sys

sede, out, pairs = sys.argv[1].rstrip("/"), sys.argv[2], sys.argv[3:]
# "46.000,00", "0,00", "0", and also "15.000" (thousands without decimals): a number is never
# split at its thousands dot ("15.000" read as 15 and 000).
AMOUNT = r"\d{1,3}(?:\.\d{3})+(?:,\d{2})?|\d+(?:,\d{2})?"


def num(text):
    return round(float(text.replace(".", "").replace(",", ".")), 2)


def layout(path):
    return subprocess.run(["pdftotext", "-layout", path, "-"], capture_output=True, text=True, check=True).stdout


def clean(text):
    # Signature stamps of the e-office platform, at the margins of every page.
    drop = re.compile(r"Cód\. Validación|Verificación:|Documento firmado|Fecha Firma|^HASH:|\(1 de 1\)|^\s*Alcalde\s*$")
    return [re.sub(r"\s{3,}(Cód\. Validación|Documento firmado).*$", "", l) for l in text.splitlines() if not drop.search(l.strip())]


def source(doc):
    return {"id": doc["id"], "titulo": doc["titulo"], "enlace": doc["enlace"]}


def plantilla(lines):
    sections, current = {}, None
    names = [("I.A", "funcionarios"), ("II.A", "laboralesFijos"), ("II.B", "laboralesTemporales"), ("III", "eventuales")]
    for line in lines:
        head = re.match(r"\s*(I{1,3}\.[A-Z]?)\.?-", line)
        if head:
            key = dict(names).get(head.group(1).rstrip("."))
            if key:
                current = key
        total = re.search(r"TOTAL\s+(\d+)(?:\s+Vacantes:\s*(\d+))?", line)
        if total and current and current not in sections:
            sections[current] = {"plazas": int(total.group(1)), "vacantes": int(total.group(2)) if total.group(2) else None}
    return sections


def inversiones(lines):
    rows, pending, last = [], None, None
    year_col = None
    for line in lines:
        if re.search(r"\bTOTAL\b|\bTotal\b", line):
            last = None
            continue
        code_only = re.match(r"\s*(\d{3})\s+(\d{3,5})\s*$", line)
        if code_only:
            pending = code_only.groups()
            continue
        # Some pdftotext versions put the programme on a line of its own, glued to the first
        # word of the description ("170Mejoras"), and the economic code alone on the row
        # ("61907 Mejoras en Parque…"): the same row must come out with either layout.
        programme_only = re.match(r"\s*(\d{3})(?:[^\d\s]\S*)?\s*$", line)
        if programme_only:
            pending = (programme_only.group(1), None)
            continue
        row = re.match(rf"\s*(?:(\d{{3}})\s+(\d{{3,5}})\s+|(\d{{3,5}})\s+(?=[A-ZÁÉÍÓÚÑ]))?(.*?)\s{{2,}}(20\d\d)\s+(20\d\d)\s+({AMOUNT})\s*€?\s+({AMOUNT})\s*€?\s*(.*)$", line)
        if row and (row.group(1) or row.group(3) or pending or last):
            if row.group(1):
                programa, economica = row.group(1), row.group(2)
            else:
                programa, economica = pending or (last["programa"], None)
                economica = row.group(3) or economica
            description = re.sub(r"^Mejoras (?=Mejoras)", "", row.group(4).strip())
            last = {
                "programa": programa,
                "economica": economica or last["economica"],
                "descripcion": description,
                "inicio": int(row.group(5)),
                "fin": int(row.group(6)),
                "importe": num(row.group(7)),
                "gestor": re.sub(r"\s+", " ", row.group(9)).strip(),
            }
            year_col = row.start(5)
            rows.append(last)
            pending = None
            continue
        if last and year_col and line.strip():
            # Continuation: description (before the year columns) and department (after them).
            left, right = line[:year_col].strip(), line[year_col:].strip()
            if left:
                # A generic economic label ("Mobiliario") followed by the project, or a wrapped line.
                generic = re.fullmatch(r"(Edificios y otras construcciones|Mobiliario|Maquinaria.*|Equipos.*|Elementos de transporte)\.?", last["descripcion"])
                sep = ". " if generic and not last.get("_cont") else " "
                last["descripcion"] = last["descripcion"].rstrip(".") + sep + left
                last["_cont"] = True
            if right and not re.search(AMOUNT, right):
                last["gestor"] = (last["gestor"] + " " + right).strip()
    # The department is written once per programme, sometimes split over its rows.
    for programa in {r["programa"] for r in rows}:
        group = [r for r in rows if r["programa"] == programa]
        joined = re.sub(r"\s+", " ", " ".join(r["gestor"] for r in group if r["gestor"])).strip()
        if joined.count("Concejal") == 1:
            for r in group:
                r["gestor"] = joined
    for r in rows:
        r.pop("_cont", None)
        r["descripcion"] = re.sub(r"\s+", " ", r["descripcion"]).strip().rstrip(".")
        r["descripcion"] = re.sub(r"(\w)\.(?=[A-ZÁÉÍÓÚ])", r"\1. ", r["descripcion"]).replace("ColegioAngel", "Colegio Ángel")
        r["gestor"] = re.sub(r"\s+", " ", r["gestor"]).strip() or None
    return rows


def stated_total(lines):
    """The "TOTAL FINAL" an investment annex states, if it has one."""
    for line in lines:
        m = re.search(rf"TOTAL\s+FINAL\s+({AMOUNT})", line)
        if m:
            return num(m.group(1))
    return None


DEBT_TYPES = [("Préstamos y créditos", "prestamos"), ("Operaciones de tesorería", "tesoreria"), ("Fianzas y depósitos", "fianzas"), ("Otros pasivos", "otros")]


def deuda(lines):
    result = {}
    for line in lines:
        for label, key in DEBT_TYPES:
            if line.strip().startswith(label):
                values = [num(v) for v in re.findall(AMOUNT, re.sub(r"^[^…]*[….]+", "", line.strip()))]
                if len(values) == 4:
                    result[key] = {"inicio": values[0], "altas": values[1], "cancelaciones": values[2], "fin": values[3]}
    if len(result) != len(DEBT_TYPES):
        return None
    result["total"] = {k: round(sum(result[t][k] for _, t in DEBT_TYPES), 2) for k in ("inicio", "altas", "cancelaciones", "fin")}
    return result


years = {}
for pair in pairs:
    year, folder = pair.split("=", 1)
    docs = json.load(open(f"{folder}/lista.json"))
    entry = {}
    for doc in docs:
        title = doc["titulo"].upper()
        kind = "plantilla" if re.search(r"\bPLANTILLA\b", title) else "inversiones" if "ANEXO DE INVERSIONES" in title else "deuda" if "ESTADO DE LA DEUDA" in title else None
        if not kind or kind in entry:
            continue
        lines = clean(layout(f"{folder}/{doc['id']}.pdf"))
        data = {"plantilla": plantilla, "inversiones": inversiones, "deuda": deuda}[kind](lines)
        if not data:
            print(f"{year}: could not read {doc['titulo']}", file=sys.stderr)
            continue
        if kind == "inversiones":
            data = {"lineas": data, "total": round(sum(r["importe"] for r in data), 2)}
            # The rows must add up to the document's own total: a row that was not recognised
            # would otherwise go unnoticed.
            stated = stated_total(lines)
            if stated is not None and abs(stated - data["total"]) > 0.01:
                print(f"{year}: the rows of {doc['titulo']} add up to {data['total']}, the document says {stated}", file=sys.stderr)
        if kind == "deuda" and not any(re.search(rf"EJERCICIO\s+{year}", l) for l in lines):
            data["nota"] = "El documento lleva el encabezado de otro ejercicio; se archivó con el presupuesto de este año y su saldo inicial sigue al del año anterior."
        entry[kind] = {**data, "documento": source(doc)}
    years[year] = entry
    print(year, {k: (v.get("total") if k != "plantilla" else {s: x["plazas"] for s, x in v.items() if isinstance(x, dict) and "plazas" in x}) for k, v in entry.items()})

json.dump({
    "fuente": f"{sede}/transparency/",
    "descripcion": "Plantilla de personal, anexo de inversiones y estado de la deuda presentados con cada presupuesto anual.",
    "años": years,
}, open(out, "w"), ensure_ascii=False, indent=1)
