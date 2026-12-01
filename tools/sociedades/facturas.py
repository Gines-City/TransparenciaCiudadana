"""Invoices of the council's companies approved by the Junta de Gobierno, read from the minutes,
into instancias/<slug>/facturas-sociedades.json (read by src/sociedades.ts).

The site's extracts of each agreement keep only the largest amount, and some older ones have no
text: this reads the minutes themselves. For every session published on the site (its public
/api/junta), it downloads the minutes from the e-office, finds each paragraph that names a
company of sociedades.json (by name or tax id, spaces and OCR gaps allowed) and keeps the
invoice numbers, what they were for ("NÓMINAS DE MES OCTUBRE 2019") and every amount. Minutes
that are scans (no text layer) fall back to the site's own extract of each item, which came from
OCR. Sessions already read are remembered, so later runs only read new ones.

Usage: python3 -I tools/sociedades/facturas.py <site> <sociedades.json> <out.json>
       e.g. https://transparencia.gines.city instancias/gines/sociedades.json instancias/gines/facturas-sociedades.json
Needs pdftotext (poppler-utils).
"""
import html
import http.cookiejar
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor
import urllib.parse
import urllib.request
from datetime import date

SITE, SOCIEDADES, OUT = sys.argv[1].rstrip("/"), sys.argv[2], sys.argv[3]
UA = "Mozilla/5.0 (compatible; TransparenciaCiudadana/1.0; datos abiertos)"
AMOUNT = re.compile(r"(\d{1,3}(?:\.\d{3})+,\d{2}|\d{1,6},\d{2})\s*(?:€|EUR|euros)")
op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))


def get(url, raw=False):
    for attempt in range(3):
        try:
            r = op.open(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=90)
            body = r.read()
            return r.geturl(), body if raw else body.decode("utf-8", "replace")
        except Exception:
            if attempt == 2:
                raise
            time.sleep(5 * (attempt + 1))


def minutes_text(link):
    """Text of the minutes PDF behind a preview-document link ('' if none)."""
    url, preview = get(link)
    m = re.search(r'href="([^"]+)"[^>]*>(?:\s*<[^>]+>)*\s*Descargar una copia', preview)
    if not m:
        return ""
    _, pdf = get(urllib.parse.urljoin(url, html.unescape(m.group(1))), raw=True)
    with tempfile.NamedTemporaryFile(suffix=".pdf") as f:
        f.write(pdf)
        f.flush()
        return subprocess.run(["pdftotext", f.name, "-"], capture_output=True, text=True).stdout


def clean(text):
    # e-office stamps and letterheads that cut paragraphs across pages
    text = re.sub(r"(?m)^.*(Cód\. Validación|Verificación:|Documento firmado|Plaza de España, 1, Gines|Ayuntamiento de Gines\s*$).*$", " ", text)
    text = re.sub(r"\s+", " ", text)
    # OCR gaps inside numbers: "3 4. 6 6 1, 1 8 €" -> "34.661,18 €"
    return re.sub(r"(?<=[\d.,])\s(?=[\d.,]*\d[\s\d.,]*(?:€|EUR))", "", text)


def fold(s):
    return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFD", s).encode("ascii", "ignore").decode().lower())


def pattern(company):
    """Regex for the company in running text: its tax id with any spacing (OCR), or the words of its
    name without the legal form ("Gines[- ]Integra", "Sodegines"), as whole words."""
    parts = [r"\b" + r"\s*".join(company["nif"]) + r"\b"] if company.get("nif") else []
    core = re.sub(r"(?i)centro especial de empleo|,?\s*s\.?\s?l\.?u?\.?\s*$|,?\s*s\.?\s?a\.?\s*$", "", company["nombre"]).strip(" ,.")
    words = [w for w in re.split(r"[\s\-]+", unicodedata.normalize("NFD", core).encode("ascii", "ignore").decode()) if w]
    if words:
        parts.append(r"\b" + r"[\s\-]*".join(re.escape(w) for w in words) + r"\b")
    return re.compile("|".join(parts), re.I)


def invoices(text, company):
    """[{numeros, concepto, importes, texto}] for each passage of the minutes that names the company."""
    flat = unicodedata.normalize("NFD", clean(text).replace("€", "EUR")).encode("ascii", "ignore").decode()
    out, last_end = [], -1
    for m in pattern(company).finditer(flat):
        if m.start() < last_end:
            continue  # same passage as the previous mention
        # The passage: from the invoice it belongs to up to the agreement (or the next invoice).
        start = max(0, flat.rfind("Factura", 0, m.start()), flat.rfind("factura", 0, m.start()), flat.rfind("Habiendose", 0, m.start()), m.start() - 350)
        ends = [i for i in (flat.find("acuerda", m.end()), flat.find("Factura n", m.end())) if i > 0]
        end = min(ends + [m.end() + 500])
        last_end = end
        window = flat[start:end]
        amounts = [float(x.replace(".", "").replace(",", ".")) for x in AMOUNT.findall(window)]
        if not amounts:
            continue
        cif = re.search(r"CIF", window)
        head = window[: cif.start()] if cif else window[: m.start() - start]
        numbers = re.findall(r"\b(?:n\s*\.?\s*[o\"*?']?|numeros?)\s*(\d{1,4})\b", head, re.I)
        concept = re.search(r"\bpor\s+(nominas[^,]*?)(?:,|\s+por importe)", window, re.I)
        out.append({"numeros": list(dict.fromkeys(numbers)), "concepto": concept.group(1).strip() if concept else None, "importes": amounts, "texto": window.strip()[:400]})
    return out


def main():
    companies = json.load(open(SOCIEDADES))["sociedades"]
    state = json.load(open(OUT)) if os.path.exists(OUT) else {"revisadas": [], "facturas": {}}
    done = set(state["revisadas"])
    found = state["facturas"]
    _, raw = get(f"{SITE}/api/junta")
    sessions = [s for s in json.loads(raw) if s.get("enlace")]
    new = [s for s in sessions if s["id"] not in done]
    print(len(sessions), "sesiones;", len(new), "por leer", file=sys.stderr)
    def read(s):
        try:
            return s, minutes_text(s["enlace"]), None
        except Exception as e:
            return s, "", e

    # A few sessions at a time: the e-office takes seconds to answer each one.
    with ThreadPoolExecutor(4) as pool:
        for i, (s, text, error) in enumerate(pool.map(read, new)):
            if error:  # not counted as read: next run tries again
                print(s["id"], "error:", error, file=sys.stderr)
                continue
            # Minutes with no text layer, or with a broken font (gibberish), are scans in effect:
            # the site's extracts of each item (made from the OCR text) are what there is.
            readable = len(text.strip()) >= 500 and re.search(r"(?i)junta de gobierno|acuerd", text)
            passages = [(None, text)] if readable else [(p, f"{p['titulo']}. {' '.join(p.get('empresas') or [])}. {p.get('acuerdo') or ''}") for p in s["puntos"]]
            for c in companies:
                seen = {}
                for point, passage in passages:
                    for inv in invoices(passage, c):
                        key = tuple(inv["importes"])
                        if key in seen and len(seen[key]["numeros"]) >= len(inv["numeros"]):
                            continue  # the same invoice, named twice in the session
                        if point is None:
                            point = next((p for p in s["puntos"] if pattern(c).search(unicodedata.normalize("NFD", f"{p['titulo']} {' '.join(p.get('empresas') or [])} {p.get('acuerdo') or ''}").encode("ascii", "ignore").decode())), None)
                        seen[key] = {"sesion": s["id"], "fecha": s["fecha"], "punto": point["numero"] if point else None, "fuente": "acta" if readable else "extracto", **inv}
                for rec in seen.values():
                    found.setdefault(c["nif"], []).append(rec)
                    print(s["fecha"], c["nombre"], rec["numeros"], rec["concepto"], rec["importes"], file=sys.stderr)
            done.add(s["id"])
            if i % 25 == 24:
                save(state, done, found)
    save(state, done, found)


def save(state, done, found):
    for k in found:
        found[k].sort(key=lambda f: (f["fecha"] or "", f["punto"] or ""))
    out = {
        "generado": date.today().isoformat(),
        "fuente": "Actas de la Junta de Gobierno Local (sede electrónica del Ayuntamiento)",
        "revisadas": sorted(done),
        "facturas": found,
    }
    tmp = OUT + ".tmp"
    with open(tmp, "w") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
        f.write("\n")
    os.replace(tmp, OUT)


if __name__ == "__main__":
    main()
