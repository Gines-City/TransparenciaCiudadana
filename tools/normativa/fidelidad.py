"""Check the text of each regulation against its PDF, word by word.

Reads the <slug>.json files written by tools/normativa/revisar.ts and compares the words of the
PDF text (raw) with the words the page shows (title, headings, paragraphs and the notice). Case
is ignored (headings in capitals are shown in sentence case) and so are words cut at the end of
a line ("adminis-" / "tración"). Reports, per regulation, the words the page adds (should never
happen) and the ones it leaves out (should only be page furniture: footers, validation codes).

    python3 -I tools/normativa/fidelidad.py <out dir> [--detalle]
"""

import difflib
import json
import re
import sys
import unicodedata
from pathlib import Path

LABELS = {"capitulo": "capítulo", "articulo": "artículo", "titulo": "título", "seccion": "sección", "disposicion": "disposición"}
WORD = re.compile(r"[\w€%º°ª]+", re.UNICODE)


def words(text):
    text = unicodedata.normalize("NFC", text)
    # A word cut at the end of a line is one word.
    text = re.sub(r"(\w)-[ \t]*\n\s*(\w)", r"\1\2", text)
    out = []
    for w in WORD.findall(text):
        w = w.lower()
        # Heading labels are written alike in every regulation ("Artículo 1º" → "Artículo 1").
        w = re.sub(r"^(\d+)[º°ª]$", r"\1", w)
        out.append(LABELS.get(w, w))
    return out


def shown(reg):
    # In the order of the PDF: the notice usually comes before the regulation.
    parts = list(reg["anuncio"]) + [reg.get("titulo") or ""]
    for b in reg["bloques"]:
        parts.append(b["etiqueta"])
        parts.append(b.get("titulo") or "")
        parts.extend(b["parrafos"])
    return "\n".join(parts)


def main():
    out = Path(sys.argv[1])
    detail = "--detalle" in sys.argv
    total_add = total_del = 0
    for f in sorted(out.glob("*.json")):
        d = json.loads(f.read_text())
        a, b = words(d["raw"]), words(shown(d["regulation"]))
        sm = difflib.SequenceMatcher(None, a, b, autojunk=False)
        added, dropped = [], []
        for op, i1, i2, j1, j2 in sm.get_opcodes():
            if op == "equal":
                continue
            ctx = " ".join(a[max(0, i1 - 4):i1])
            if j2 > j1:
                added.append(f"…{ctx} [+{' '.join(b[j1:j2])}]" + (f" (en vez de: {' '.join(a[i1:i2])})" if i2 > i1 else ""))
            if i2 > i1 and j2 == j1:
                dropped.append(f"…{ctx} [-{' '.join(a[i1:i2])}]")
        total_add += len(added)
        total_del += len(dropped)
        print(f"{f.stem[:70]:70} añadidas {len(added):3}  quitadas {len(dropped):3}")
        if detail:
            for x in added:
                print("   +", x[:300])
            for x in dropped:
                print("   -", x[:300])
    print(f"TOTAL añadidas {total_add}, quitadas {total_del}")


if __name__ == "__main__":
    main()
