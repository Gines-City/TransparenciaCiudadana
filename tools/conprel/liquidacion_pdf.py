"""The final accounts of a year the council is missing from in CONPREL, read from the council's own
PDF statements into an extract like the ones tools/conprel/extract.py writes, so build.py and
tools/vecinos/presupuestos.py treat it as any other year.

Usage: python3 -I tools/conprel/liquidacion_pdf.py <peers.json> <gastos.pdf> <ingresos.pdf> <out.json> \
         <entity code> <name> <residents> <origin.json>
  peers.json: `extract.py <db> <year> Liquidaciones peers.json <code> <min-max> <neighbours> --sin-entidad`
  origin.json: {"nota": …, "documentos": [{id, titulo, …}], "remanente": [{"cta", "importe"}]}: where the
    statements came from (shown on the page) and the cash figures, which these two PDFs do not have.

Three summaries of the statements are read ("ESTADO DE LIQUIDACIÓN DEL PRESUPUESTO", pdftotext -layout):
  - spending by programme and chapter ("Resumen Obligaciones Reconocidas Netas"): "231/6 … 889,17";
  - spending and income by economic code ("Resumen clasificación Económica"), codes of 1 to 3 digits.
    A code with sub-accounts appears twice, its own line and then the subtotal: the last one counts.
Nothing is written unless every level adds up to the one above and to the stated TOTAL.
"""
import json
import re
import subprocess
import sys
from collections import defaultdict

AMOUNT = r"-?\d{1,3}(?:\.\d{3})*,\d{2}"
HEADER = re.compile(r"\(Resumen ([^)]+)\)")


def num(text):
    return round(float(text.replace(".", "").replace(",", ".")), 2)


def section(text, name):
    """The lines of the pages headed "(Resumen <name>)"."""
    out = []
    for page in text.split("\f"):
        head = HEADER.search(page)
        if head and head.group(1).strip() == name:
            out += page.splitlines()
    return out


def programas(lines):
    """{(programme, chapter): amount} and the stated total."""
    rows, total = {}, None
    for line in lines:
        m = re.match(rf"\s*(\d{{1,3}})/(\d)\s.*?({AMOUNT})\s*$", line)
        if m:
            rows[(m.group(1), m.group(2))] = num(m.group(3))
        t = re.match(rf"\s*TOTAL:\s+({AMOUNT})\s*$", line)
        if t:
            total = num(t.group(1))
    return rows, total


def economica(lines, columns):
    """{code: [amounts]} for codes of 1 to 3 digits, and the stated total's amounts."""
    rows, total = {}, None
    for line in lines:
        amounts = re.findall(rf"(?<![\d.,]){AMOUNT}(?![\d,])", line)
        if len(amounts) != columns:
            continue
        values = [num(a) for a in amounts]
        m = re.match(r"\s*(\d+)\s", line)
        if re.match(r"\s*TOTAL:", line):
            total = values
        elif m and len(m.group(1)) <= 3:
            rows[m.group(1)] = values
    return rows, total


def check(ok, message):
    if not ok:
        sys.exit(f"does not add up: {message}")


def check_levels(rows, total, column, what):
    by_parent = defaultdict(float)
    for code, v in rows.items():
        by_parent[code[:-1]] += v[column]
    for parent, amount in by_parent.items():
        expected = total[column] if parent == "" else rows[parent][column] if parent in rows else None
        check(expected is not None and abs(expected - amount) < 0.01, f"{what} {parent or 'TOTAL'}: {amount:.2f}, stated {expected}")


def main():
    peers_path, spending_pdf, income_pdf, out, code, name, residents, origin_path = sys.argv[1:9]
    pdf = lambda path: subprocess.run(["pdftotext", "-layout", path, "-"], capture_output=True, text=True, check=True).stdout
    d = json.load(open(peers_path, encoding="utf-8"))
    spending, income = pdf(spending_pdf), pdf(income_pdf)
    for text in (spending, income):
        check(re.search(rf"EJERCICIO\s+{d['year']}\b", text) is not None, f"the statement is not of {d['year']}")

    prog, prog_total = programas(section(spending, "Obligaciones Reconocidas Netas"))
    # Iniciales, modificaciones, definitivos, comprometido, obligaciones, pagos, pendiente, remanente.
    gas, gas_total = economica(section(spending, "clasificación Económica"), 8)
    # Iniciales, modificaciones, definitivas, reconocidos, anulados, cancelados, netos, recaudado, pendiente, exceso.
    ing, ing_total = economica(section(income, "clasificación Económica"), 10)
    for column in (2, 4, 5):
        check_levels(gas, gas_total, column, "spending")
    for column in (2, 6, 7):
        check_levels(ing, ing_total, column, "income")
    check(prog_total == gas_total[4], f"programmes {prog_total}, chapters {gas_total[4]}")
    for length in (1, 2, 3):
        for chapter in {c for _, c in prog}:
            amount = sum(v for (p, c), v in prog.items() if len(p) == length and c == chapter)
            check(abs(amount - gas[chapter][4]) < 0.01, f"programmes of {length} digits, chapter {chapter}: {amount:.2f}, stated {gas[chapter][4]}")

    origin = json.load(open(origin_path, encoding="utf-8"))
    d["entity"] = {"code": code, "name": name, "pop": float(residents)}
    d["gines"] = {
        "funcional": [{"prog": p, "cap": c, "importe": v} for (p, c), v in prog.items()],
        "economica": [{"tipo": "G", "cta": k, "imported": v[2], "importer": v[4], "importel": v[5]} for k, v in gas.items()]
        + [{"tipo": "I", "cta": k, "imported": v[2], "importer": v[6], "importel": v[7]} for k, v in ing.items()],
    }
    d["remanente"] = origin.pop("remanente", [])
    d["origen"] = origin
    json.dump(d, open(out, "w", encoding="utf-8"), ensure_ascii=False)
    print(d["year"], "spent", gas_total[4], "income", ing_total[6], "programmes", len(prog), "codes", len(gas), len(ing))


if __name__ == "__main__":
    main()
