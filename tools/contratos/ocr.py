"""OCR the PDFs whose extracted text is empty. Appends {id, text, ocr: true} to the texts file.
Usage: ocr_batch.py <pdf dir> <texts.jsonl> <work dir>"""
import json, os, subprocess, sys, glob
from rapidocr import RapidOCR
pdf_dir, texts, work = sys.argv[1:4]
os.makedirs(work, exist_ok=True)
rows = {}
for line in open(texts):
    r = json.loads(line)
    if r.get("text") or r["id"] not in rows:
        rows[r["id"]] = r
todo = [i for i, r in rows.items() if not r.get("text")]
eng = RapidOCR()
with open(texts, "a") as out:
    for n, uid in enumerate(todo):
        prefix = os.path.join(work, uid)
        subprocess.run(["pdftoppm", "-r", "150", "-gray", "-png", "-f", "1", "-l", "2", os.path.join(pdf_dir, uid + ".pdf"), prefix], check=False)
        pages = []
        for img in sorted(glob.glob(prefix + "*.png")):
            res = eng(img)
            from PIL import Image
            width = Image.open(img).size[0]
            def keep(box):
                xs = [p[0] for p in box]; ys = [p[1] for p in box]
                w, h = max(xs) - min(xs), max(ys) - min(ys)
                # drop the vertical validation stamp in the right margin
                return h < 3 * w and min(xs) < 0.9 * width
            pairs = [(b, t) for b, t in zip(res.boxes, res.txts) if keep(b)] if res.txts else []
            boxes = sorted(pairs, key=lambda b: (round(b[0][0][1] / 15), b[0][0][0]))
            lines, last = [], None
            for box, txt in boxes:
                y = round(box[0][1] / 15)
                if last is not None and y == last: lines[-1] += "  " + txt
                else: lines.append(txt)
                last = y
            pages.append("\n".join(lines))
            os.remove(img)
        out.write(json.dumps({"id": uid, "text": "\n\n".join(pages), "ocr": True}, ensure_ascii=False) + "\n")
        out.flush()
        if n % 50 == 0: print("ocr", n, len(todo), flush=True)
print("OCR DONE", len(todo))
