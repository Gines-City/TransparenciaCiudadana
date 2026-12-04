"""Text of the council's newspaper and Feria magazines, page by page (.github/workflows/ocr-junta.yml).

Asks the site which archived issues have no text yet (/admin/prensa/sin-texto), downloads this site's
copy, reads each page's own text with pdftotext and, where a page is a picture (little or no text),
reads it with Tesseract (Spanish). Posts the pages to /admin/prensa/texto, where they are kept for
callejero.gines.city's search of who streets are named after (src/prensaTexto.ts). The text is never
printed or saved outside the runner's temporary directory: the magazines name private people.

Env: SITE (https://…), OCR_TOKEN, LIMITE (how many issues this run).
"""
import json
import os
import re
import shutil
import subprocess
import tempfile
import urllib.request

SITE = os.environ["SITE"].rstrip("/")
TOKEN = os.environ["OCR_TOKEN"]
LIMIT = int(os.environ.get("LIMITE") or "15")
POCO = 200  # letters on a page below which it is taken for a picture and read with Tesseract


def call(path, data=None):
    req = urllib.request.Request(
        SITE + path,
        data=json.dumps(data).encode() if data is not None else None,
        headers={"authorization": "Bearer " + TOKEN, "content-type": "application/json", "user-agent": "TransparenciaCiudadana-OCR/1.0"},
    )
    with urllib.request.urlopen(req, timeout=300) as r:
        return json.load(r)


def descargar(path, destino):
    req = urllib.request.Request(SITE + path, headers={"authorization": "Bearer " + TOKEN, "user-agent": "TransparenciaCiudadana-OCR/1.0"})
    with urllib.request.urlopen(req, timeout=600) as r, open(destino, "wb") as f:
        shutil.copyfileobj(r, f)
    with open(destino, "rb") as f:
        if f.read(5) != b"%PDF-":
            raise ValueError("no es un PDF")


def paginas(pdf):
    info = subprocess.run(["pdfinfo", pdf], capture_output=True, text=True, check=True).stdout
    return int(re.search(r"^Pages:\s+(\d+)", info, re.M).group(1))


def leer(pdf, work):
    """[text of page 1, page 2, …] and how many pages needed OCR."""
    out, ocr = [], 0
    for n in range(1, paginas(pdf) + 1):
        texto = subprocess.run(["pdftotext", "-f", str(n), "-l", str(n), "-enc", "UTF-8", pdf, "-"],
                               capture_output=True, text=True).stdout
        if len(re.findall(r"[^\W\d_]", texto)) < POCO:
            png = os.path.join(work, "p")
            subprocess.run(["pdftoppm", "-f", str(n), "-l", str(n), "-r", "300", "-gray", "-png", "-singlefile", pdf, png], check=True)
            leido = subprocess.run(["tesseract", png + ".png", "stdout", "-l", "spa", "--psm", "1"],
                                   capture_output=True, text=True).stdout
            os.remove(png + ".png")
            if len(leido.strip()) > len(texto.strip()):
                texto, ocr = leido, ocr + 1
        out.append(texto)
    return out, ocr


def main():
    pendientes = call("/admin/prensa/sin-texto")[:LIMIT]
    print(f"{len(pendientes)} números del periódico y la revista por leer en esta pasada")
    work = tempfile.mkdtemp()
    hechos = 0
    for p in pendientes:
        pdf = os.path.join(work, "n.pdf")
        try:
            descargar(p["archivo"], pdf)
            textos, ocr = leer(pdf, work)
            res = call("/admin/prensa/texto", {"id": p["id"], "paginas": textos, "ocr": ocr})
            print(p["id"], "->", res.get("paginas"), "páginas,", res.get("ocr"), "con OCR,", res.get("caracteres"), "caracteres")
            hechos += 1
        except Exception as e:  # one bad issue must not stop the rest
            print(p["id"], "error:", type(e).__name__, str(e)[:120])
        finally:
            if os.path.exists(pdf):
                os.remove(pdf)
    shutil.rmtree(work, ignore_errors=True)
    print(f"{hechos} números leídos")


if __name__ == "__main__":
    main()
