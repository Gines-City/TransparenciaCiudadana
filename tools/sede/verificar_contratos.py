"""Check instancias/<slug>/contratos-mayores.json against the contracts themselves.

Usage: python3 -I tools/sede/verificar_contratos.py instancias/gines/contratos-mayores.json <dir>

<dir> holds the PDFs downloaded with tools/sede/descargar.py from the contracts category
("6. INFORMACI|6.3.|6.3.2." in Gines). The list was made by reading each contract by hand;
this tool repeats the check anyone can do: every amount (as written, textoImporte and
textoImporteConIva) and every NIF must appear literally in the text of its document.
Text comes from pdftotext; for scanned contracts ("lectura": "ocr") from <id>.ocr.txt,
made with Tesseract (see the README). Net and total must also differ by a VAT rate (catches digits OCR misread). Exit status 1
if anything is missing.
"""
import json, os, re, subprocess, sys

data, folder = json.load(open(sys.argv[1])), sys.argv[2]
problems = 0
for c in data["contratos"]:
    ocr = os.path.join(folder, c["id"] + ".ocr.txt")
    if c.get("lectura") == "ocr":
        text = open(ocr, encoding="utf-8", errors="replace").read() if os.path.exists(ocr) else ""
    else:
        pdf = os.path.join(folder, c["id"] + ".pdf")
        text = subprocess.run(["pdftotext", "-layout", pdf, "-"], capture_output=True, text=True).stdout if os.path.exists(pdf) else ""
    flat = re.sub(r"\s+", " ", text)
    if not flat.strip():
        print(f"{c['id']}: no text ({c['documento'][:60]})")
        problems += 1
        continue
    for field in ("textoImporte", "textoImporteConIva"):
        if field in c.get("comprobadoEnImagen", []):
            continue  # OCR misread it; checked by looking at the page
        if c.get(field) and c[field] not in flat:
            print(f"{c['id']}: {field} {c[field]!r} not in the document")
            problems += 1
    # Net and total must differ by a Spanish VAT rate (21, 10 or 4 %) or none (exempt); an OCR
    # misread digit breaks this. A sum the document itself gets wrong is marked "sumaErronea";
    # a contract partly exempt from VAT, "ivaParcial".
    if c.get("importe") and c.get("importeConIva") and not c.get("sumaErronea") and not c.get("ivaParcial"):
        ratio = c["importeConIva"] / c["importe"]
        if not any(abs(ratio - r) < 0.0005 for r in (1.21, 1.10, 1.04, 1.0)):
            print(f"{c['id']}: {c['importe']} and {c['importeConIva']} differ by no VAT rate")
            problems += 1
    if c.get("nif") and c["nif"] not in re.sub(r"[\s-]", "", flat):
        print(f"{c['id']}: NIF {c['nif']} not in the document")
        problems += 1
print(f"{len(data['contratos'])} contracts checked, {problems} problems")
sys.exit(1 if problems else 0)
