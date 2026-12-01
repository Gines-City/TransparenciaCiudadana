"""OCR of the scanned board notices the Worker's own OCR couldn't read (.github/workflows/ocr-junta.yml).

Asks the site which notices are still unreadable scans (/admin/tablon/escaneados), downloads them
from the e-office (tools/contratos/fetch.py), reads every page with Tesseract (Spanish) and posts
the text to /admin/tablon/texto, where the Worker summarises it like any other notice. The text
is never printed or saved outside the runner's temporary directory: notices name people.

Env: SITE (https://…), OCR_TOKEN, LIMITE (how many notices this run).
"""
import glob
import json
import os
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request

SITE = os.environ["SITE"].rstrip("/")
TOKEN = os.environ["OCR_TOKEN"]
LIMIT = int(os.environ.get("LIMITE") or "20")
MAX_PAGES = 6  # notices are short; the summary reads the first pages only


def call(path, data=None):
    req = urllib.request.Request(
        SITE + path,
        data=json.dumps(data).encode() if data is not None else None,
        headers={"authorization": "Bearer " + TOKEN, "content-type": "application/json", "user-agent": "TransparenciaCiudadana-OCR/1.0"},
    )
    with urllib.request.urlopen(req, timeout=180) as r:
        return json.load(r)


def ocr(pdf, work):
    pages_dir = os.path.join(work, "paginas")
    os.makedirs(pages_dir, exist_ok=True)
    for old in glob.glob(os.path.join(pages_dir, "*.png")):
        os.remove(old)
    prefix = os.path.join(pages_dir, "p")
    subprocess.run(["pdftoppm", "-r", "300", "-gray", "-png", "-l", str(MAX_PAGES), pdf, prefix], check=True)
    pages = []
    for png in sorted(glob.glob(prefix + "*.png")):
        out = subprocess.run(["tesseract", png, "stdout", "-l", "spa", "--psm", "1"], check=True, capture_output=True, text=True)
        pages.append(out.stdout)
    return "\n\n".join(pages), len(pages)


def main():
    scans = call("/admin/tablon/escaneados")[:LIMIT]
    print(f"{len(scans)} anuncios escaneados en esta pasada")
    if not scans:
        return
    work = tempfile.mkdtemp()
    with open(os.path.join(work, "links.json"), "w") as f:
        json.dump([s["enlace"] for s in scans], f)
    subprocess.run([sys.executable, "-I", "tools/contratos/fetch.py", os.path.join(work, "links.json"), os.path.join(work, "pdf")], check=False)
    done = 0
    for s in scans:
        pdf = os.path.join(work, "pdf", s["id"] + ".pdf")
        if not os.path.exists(pdf):
            print(s["id"][:8], "no se pudo descargar")
            continue
        try:
            text, pages = ocr(pdf, work)
            res = call("/admin/tablon/texto", {"id": s["id"], "texto": text, "paginas": pages})
            print(s["id"][:8], s.get("fecha"), "->", "resumido" if res.get("leido") else f"sin resumen ({res.get('error')})")
            done += 1 if res.get("leido") else 0
        except urllib.error.HTTPError as e:
            print(s["id"][:8], "error:", e.code)
        except Exception as e:  # one bad scan must not stop the rest
            print(s["id"][:8], "error:", type(e).__name__)
        finally:
            if os.path.exists(pdf):
                os.remove(pdf)
    print(f"{done} anuncios resumidos")


if __name__ == "__main__":
    main()
