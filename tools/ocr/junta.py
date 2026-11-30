"""OCR of the scanned Junta de Gobierno minutes (.github/workflows/ocr-junta.yml).

Asks the site which minutes are scans (/admin/junta/escaneadas), downloads them from the
e-office (tools/contratos/fetch.py), reads every page with Tesseract (Spanish) and posts the
text to /admin/junta/texto, where the Worker parses it like any other minutes. The text is
never printed or saved outside the runner's temporary directory: minutes name people.

Env: SITE (https://…), OCR_TOKEN, LIMITE (how many minutes this run).
"""
import glob
import json
import os
import subprocess
import sys
import tempfile
import urllib.request

SITE = os.environ["SITE"].rstrip("/")
TOKEN = os.environ["OCR_TOKEN"]
LIMIT = int(os.environ.get("LIMITE") or "15")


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
    subprocess.run(["pdftoppm", "-r", "300", "-gray", "-png", pdf, prefix], check=True)
    pages = []
    for png in sorted(glob.glob(prefix + "*.png")):
        out = subprocess.run(["tesseract", png, "stdout", "-l", "spa", "--psm", "1"], check=True, capture_output=True, text=True)
        pages.append(out.stdout)
    return "\n\n".join(pages)


def main():
    scans = call("/admin/junta/escaneadas")[:LIMIT]
    print(f"{len(scans)} actas escaneadas en esta pasada")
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
            text = ocr(pdf, work)
            res = call("/admin/junta/texto", {"id": s["id"], "texto": text})
            print(s["id"][:8], res.get("fecha"), "->", res.get("puntos"), "puntos", "(sigue ilegible)" if res.get("escaneada") else "")
            done += 1
        except Exception as e:  # one bad scan must not stop the rest
            print(s["id"][:8], "error:", type(e).__name__)
        finally:
            os.remove(pdf)
    print(f"{done} actas leídas")


if __name__ == "__main__":
    main()
