"""OCR of the BOP notices whose PDF gave no case-file or resolution number (.github/workflows/ocr-junta.yml).

Most of them have no usable text layer: in 2023 the body is set in a Type 3 font with no Unicode
map (its text comes out as control characters), and since 2024 it is drawn as outlines. Asks the
site which notices those are (/admin/bop/sin-numeros), downloads the site's own copy, renders the
first pages at 300 dpi, reads them with Tesseract (Spanish) and posts the text to /admin/bop/texto,
where the Worker keeps only the numbers. The text is never printed or saved outside the runner's
temporary directory: notices name people.

Env: SITE (https://…), OCR_TOKEN, LIMITE (how many notices this run).
"""
import glob
import json
import os
import subprocess
import tempfile
import urllib.error
import urllib.request

SITE = os.environ["SITE"].rstrip("/")
TOKEN = os.environ["OCR_TOKEN"]
LIMIT = int(os.environ.get("LIMITE") or "100")
# The numbers are in the first paragraphs; long notices go on with lists and annexes.
MAX_PAGES = 3
AGENT = "TransparenciaCiudadana-OCR/1.0"


def call(path, data=None):
    req = urllib.request.Request(
        SITE + path,
        data=json.dumps(data).encode() if data is not None else None,
        headers={"authorization": "Bearer " + TOKEN, "content-type": "application/json", "user-agent": AGENT},
    )
    with urllib.request.urlopen(req, timeout=180) as r:
        return json.load(r)


def ocr(pdf, work):
    for old in glob.glob(os.path.join(work, "p*.png")):
        os.remove(old)
    prefix = os.path.join(work, "p")
    subprocess.run(["pdftoppm", "-r", "300", "-gray", "-png", "-l", str(MAX_PAGES), pdf, prefix], check=True, capture_output=True)
    pages = []
    for png in sorted(glob.glob(prefix + "*.png")):
        out = subprocess.run(["tesseract", png, "stdout", "-l", "spa", "--psm", "1"], check=True, capture_output=True, text=True)
        pages.append(out.stdout)
    return "\n\n".join(pages)


def main():
    try:
        notices = call("/admin/bop/sin-numeros")
    except json.JSONDecodeError:
        # Cloudflare Access answers with its login page: each OCR path needs its own bypass.
        raise SystemExit("/admin/bop/sin-numeros y /admin/bop/texto necesitan una excepción (Bypass) en Cloudflare Access")
    print(f"{len(notices)} anuncios del BOP sin números; {min(len(notices), LIMIT)} en esta pasada")
    work = tempfile.mkdtemp()
    pdf = os.path.join(work, "anuncio.pdf")
    found = 0
    for n in notices[:LIMIT]:
        try:
            req = urllib.request.Request(SITE + n["copia"], headers={"user-agent": AGENT})
            with urllib.request.urlopen(req, timeout=120) as r:
                data = r.read()
            if data[:4] != b"%PDF":
                print(n["cve"], "la copia no es un PDF")
                continue
            with open(pdf, "wb") as f:
                f.write(data)
            res = call("/admin/bop/texto", {"cve": n["cve"], "texto": ocr(pdf, work)})
            print(n["cve"], "->", res.get("expedientes", 0), "expedientes,", res.get("resoluciones", 0), "resoluciones")
            found += 1 if res.get("expedientes") or res.get("resoluciones") else 0
        except urllib.error.HTTPError as e:
            print(n["cve"], "error:", e.code)
        except Exception as e:  # one bad notice must not stop the rest
            print(n["cve"], "error:", type(e).__name__)
        finally:
            if os.path.exists(pdf):
                os.remove(pdf)
    print(f"{found} anuncios con números")


if __name__ == "__main__":
    main()
