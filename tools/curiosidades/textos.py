"""Full text of every PDF in a folder, every page, for tools/curiosidades/buscar.py.

Usage: python3 tools/curiosidades/textos.py <pdf dir> <texts.jsonl> [--max-paginas 60]

The text layer comes from pdftotext. Pages without one (scans) are read with RapidOCR
(pip install rapidocr onnxruntime pillow; needs pdftoppm) when it is installed, and skipped
otherwise. Appends {id, text, ocr, paginas} per document; ids already in the file are skipped,
so it can be re-run. The interesting lines are usually in the annexes (price tables, upgrades),
which is why no page limit applies below --max-paginas.
"""
import glob, json, os, subprocess, sys, tempfile

pdf_dir, out = sys.argv[1], sys.argv[2]
max_pages = int(sys.argv[sys.argv.index("--max-paginas") + 1]) if "--max-paginas" in sys.argv else 60

try:
    from rapidocr import RapidOCR
    engine = RapidOCR()
except ImportError:
    engine = None
    print("RapidOCR not installed: scanned pages are skipped", file=sys.stderr)


def page_count(pdf):
    info = subprocess.run(["pdfinfo", pdf], capture_output=True, text=True).stdout
    return next((int(l.split()[-1]) for l in info.splitlines() if l.startswith("Pages:")), 0)


def ocr_page(pdf, n, work):
    prefix = os.path.join(work, f"p{n}")
    subprocess.run(["pdftoppm", "-r", "200", "-gray", "-png", "-f", str(n), "-l", str(n), pdf, prefix], check=False)
    lines = []
    for img in glob.glob(prefix + "*.png"):
        res = engine(img)
        if res.txts:
            # One line per row of boxes, left to right: keeps a table row ("16 Mejora de calidad sillón … 580,00") together.
            boxes = sorted(zip(res.boxes, res.txts), key=lambda b: (round(b[0][0][1] / 18), b[0][0][0]))
            last = None
            for box, txt in boxes:
                y = round(box[0][1] / 18)
                if last is not None and y == last:
                    lines[-1] += "  " + txt
                else:
                    lines.append(txt)
                last = y
        os.remove(img)
    return "\n".join(lines)


done = set()
if os.path.exists(out):
    done = {json.loads(l)["id"] for l in open(out, encoding="utf-8") if l.strip()}
files = sorted(f for f in os.listdir(pdf_dir) if f.endswith(".pdf") and f[:-4] not in done)
with open(out, "a", encoding="utf-8") as sink, tempfile.TemporaryDirectory() as work:
    for k, f in enumerate(files):
        pdf = os.path.join(pdf_dir, f)
        pages, used_ocr = [], False
        for n in range(1, min(page_count(pdf), max_pages) + 1):
            text = subprocess.run(["pdftotext", "-layout", "-f", str(n), "-l", str(n), pdf, "-"], capture_output=True, text=True).stdout
            if len(text.strip()) < 80 and engine:
                text, used_ocr = ocr_page(pdf, n, work), True
            pages.append(text)
        sink.write(json.dumps({"id": f[:-4], "text": "\n\f".join(pages), "ocr": used_ocr, "paginas": len(pages)}, ensure_ascii=False) + "\n")
        sink.flush()
        print(f"{k + 1}/{len(files)} {f[:-4]} {len(pages)} págs{' (OCR)' if used_ocr else ''}", flush=True)
