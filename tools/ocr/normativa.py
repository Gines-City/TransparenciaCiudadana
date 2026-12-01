"""OCR of the scanned regulations (ordenanzas, reglamentos) with Tesseract, outside the Worker.

The Worker reads scans with Workers AI a few pages an hour, within its daily budget. This
reads all of them at once, for free: it asks the site which regulations still have pages to
read (/admin/normativa/escaneadas), downloads each archived copy from the site itself (never
from the council's e-office), reads every page with Tesseract (Spanish) and posts the text,
page by page, to /admin/normativa/texto. The next hourly run (minute 40) builds the
regulation from it. Runs in .github/workflows/ocr-normativa.yml, or locally:

    sudo apt install tesseract-ocr tesseract-ocr-spa poppler-utils
    SITE=https://transparencia.gines.city OCR_TOKEN=… python3 -I tools/ocr/normativa.py

Env: SITE (https://…), OCR_TOKEN (or the admin token), LIMITE (how many documents this run).
"""
import glob
import json
import os
import subprocess
import tempfile
import urllib.request

SITE = os.environ["SITE"].rstrip("/")
TOKEN = os.environ["OCR_TOKEN"]
LIMIT = int(os.environ.get("LIMITE") or "20")
UA = "TransparenciaCiudadana-OCR/1.0"


def call(path, data=None):
    req = urllib.request.Request(
        SITE + path,
        data=json.dumps(data).encode() if data is not None else None,
        headers={"authorization": "Bearer " + TOKEN, "content-type": "application/json", "user-agent": UA},
    )
    with urllib.request.urlopen(req, timeout=180) as r:
        return json.load(r)


def download(path, dest):
    req = urllib.request.Request(SITE + path, headers={"user-agent": UA})
    with urllib.request.urlopen(req, timeout=180) as r, open(dest, "wb") as f:
        f.write(r.read())


def ocr_pages(pdf, work):
    """One text per page, in order (pdftoppm at 300 dpi, Tesseract with automatic layout)."""
    pages_dir = os.path.join(work, "paginas")
    os.makedirs(pages_dir, exist_ok=True)
    for old in glob.glob(os.path.join(pages_dir, "*.png")):
        os.remove(old)
    prefix = os.path.join(pages_dir, "p")
    subprocess.run(["pdftoppm", "-r", "300", "-gray", "-png", pdf, prefix], check=True)
    # pdftoppm pads the page number to the document's length, so the names sort in order.
    pages = []
    for png in sorted(glob.glob(prefix + "*.png")):
        out = subprocess.run(["tesseract", png, "stdout", "-l", "spa", "--psm", "1"], check=True, capture_output=True, text=True)
        pages.append(out.stdout.strip())
    return pages


def main():
    scans = call("/admin/normativa/escaneadas")[:LIMIT]
    print(f"{len(scans)} documentos escaneados por leer")
    work = tempfile.mkdtemp()
    done = 0
    for s in scans:
        pdf = os.path.join(work, s["id"] + ".pdf")
        try:
            download(s["copia"], pdf)
            pages = ocr_pages(pdf, work)
            res = call("/admin/normativa/texto", {"id": s["id"], "paginas": pages})
            print(s["id"][:8], f"{res.get('paginas')} páginas ->", res.get("publica"), "·", s["titulo"][:70])
            done += 1
        except Exception as e:  # one bad scan must not stop the rest
            print(s["id"][:8], "error:", type(e).__name__, str(e)[:120])
        finally:
            if os.path.exists(pdf):
                os.remove(pdf)
    print(f"{done} documentos leídos")


if __name__ == "__main__":
    main()
