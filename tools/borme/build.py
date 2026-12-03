"""What the Registro Mercantil published about the council's companies (BORME, Boletín Oficial
del Registro Mercantil), into instancias/<slug>/borme.json (read by src/sociedades.ts).

BORME has no search by company: every day it publishes, per province, the acts registered
(section A, "Actos inscritos", and B, "Otros actos") plus legal notices (section C). This tool
reads the daily summary from the BOE open-data API (four days at a time), opens the province's documents of
sections A and B and keeps the entries of the companies in sociedades.json: by name (the
folded search terms of each company) and, once one entry has given it, by register sheet
("H SE 12345"), which survives a change of name. Section C notices are matched by title.

The file remembers the last day read: the first run reads back to 2009 (about two requests a
day of BORME, an hour or two), later runs only the new days.

Usage: python3 -I tools/borme/build.py <province, as BORME titles it> <sociedades.json> <out.json> [max days]
       e.g. SEVILLA instancias/gines/sociedades.json instancias/gines/borme.json
Only the standard library is needed.
"""
import html
import json
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

PROVINCE, SOCIEDADES, OUT = sys.argv[1:4]
MAX_DAYS = int(sys.argv[4]) if len(sys.argv) > 4 else 10000
API = "https://www.boe.es/datosabiertos/api/borme/sumario/"
TXT = "https://www.boe.es/diario_borme/txt.php?id="
FIRST_DAY = date(2009, 1, 1)
UA = "TransparenciaCiudadana/1.0 (datos abiertos)"
WORKERS = 4


def fold(s):
    s = unicodedata.normalize("NFD", s or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", s)


def get(url, accept=None):
    req = urllib.request.Request(url, headers={"User-Agent": UA, **({"Accept": accept} if accept else {})})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None  # no BORME that day
            if attempt == 3:
                raise
        except Exception:
            if attempt == 3:
                raise
        time.sleep(5 * (attempt + 1))


def as_list(x):
    return x if isinstance(x, list) else [x] if x else []


def items(section):
    """Every item of a summary section, whether listed directly or under issuers."""
    out = as_list(section.get("item"))
    for e in as_list(section.get("emisor")):
        out += as_list(e.get("item"))
    return out


def entries(page):
    """[(number, company, text)] of one province document."""
    out = []
    for num, name, text in re.findall(r'<h5 class="articulo">\s*(\d+)\s*-\s*(.*?)</h5>\s*<p class="parrafo">(.*?)</p>', page, re.S):
        out.append((num, html.unescape(re.sub(r"<[^>]+>", "", name)).strip().rstrip("."), re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", text))).strip()))
    return out


def sheet(text):
    m = re.search(r"\bH\s+([A-Z]{1,2})\s+(\d+)", text)
    return f"{m.group(1)} {m.group(2)}" if m else None


def read_day(day):
    """(day, [(document id, entry number, company, text, section)], [(notice id, title)])."""
    raw = get(API + day.strftime("%Y%m%d"), "application/json")
    docs, notices = [], []
    if not raw:
        return day, docs, notices
    for d in as_list(json.loads(raw).get("data", {}).get("sumario", {}).get("diario")):
        for sec in as_list(d.get("seccion")):
            code = sec.get("codigo")
            for it in items(sec):
                title = it.get("titulo", "")
                if code in ("A", "B") and fold(title).startswith(fold(PROVINCE)):
                    page = get(it.get("url_html") or TXT + it["identificador"])
                    docs += [(it["identificador"], num, name, text, code) for num, name, text in entries(page or "")]
                elif code == "C":
                    notices.append((it["identificador"], title))
    return day, docs, notices


def pending_days(hasta, today, max_days):
    """Weekdays after the last day read, up to yesterday. Today's BORME may not be out yet (it
    appears in the morning), and a day without a summary reads as a day without BORME: were
    today read too early, it would be marked as read and its entries never looked at again."""
    day = date.fromisoformat(hasta) + timedelta(days=1) if hasta else FIRST_DAY
    days = []
    while day < today and len(days) < max_days:
        if day.weekday() < 5:
            days.append(day)
        day += timedelta(days=1)
    return days


def main():
    companies = json.load(open(SOCIEDADES))["sociedades"]
    state = json.load(open(OUT)) if os.path.exists(OUT) else {}
    known = state.get("sociedades", {})
    for c in companies:
        rec = known.setdefault(c["nif"] or c["nombre"], {"nombre": c["nombre"], "hojas": [], "actos": []})
        rec["nombre"] = c["nombre"]
        rec["_terms"] = [t for t in (fold(x) for x in c["busqueda"] + [c["nombre"]]) if len(t) >= 6 and not re.fullmatch(r"[a-z]\d{8}", t)]
    seen = {(a["id"], a["numero"]) for r in known.values() for a in r["actos"]}
    day = date.fromisoformat(state["hasta"]) + timedelta(days=1) if state.get("hasta") else FIRST_DAY
    last = date.today() - timedelta(days=1)

    def save(upto):
        out = {
            "generado": date.today().isoformat(),
            "fuente": "Boletín Oficial del Registro Mercantil (BORME), Agencia Estatal Boletín Oficial del Estado",
            "provincia": PROVINCE,
            "desde": state.get("desde", FIRST_DAY.isoformat()),
            "hasta": upto.isoformat(),
            "sociedades": {k: {kk: vv for kk, vv in v.items() if not kk.startswith("_")} for k, v in known.items()},
        }
        for v in out["sociedades"].values():
            v["actos"].sort(key=lambda a: (a["fecha"], a["id"], a["numero"]))
        tmp = OUT + ".tmp"
        with open(tmp, "w") as f:
            json.dump(out, f, ensure_ascii=False, indent=1)
            f.write("\n")
        os.replace(tmp, OUT)

    # Weekdays still to read, fetched a few at a time (the BOE is slow to answer, not busy);
    # matched in date order, so a register sheet learnt from one entry finds the later ones.
    days = pending_days(state.get("hasta"), date.today(), MAX_DAYS)
    with ThreadPoolExecutor(WORKERS) as pool:
        for start in range(0, len(days), 100):
            chunk = days[start : start + 100]
            for d, docs, notices in pool.map(read_day, chunk):
                for it_id, num, name, text, code in docs:
                    for rec in known.values():
                        hit = any(t in fold(name) for t in rec["_terms"]) or (sheet(text) and sheet(text) in rec["hojas"])
                        if not hit or (it_id, num) in seen:
                            continue
                        seen.add((it_id, num))
                        if sheet(text) and sheet(text) not in rec["hojas"]:
                            rec["hojas"].append(sheet(text))
                        rec["actos"].append({"fecha": d.isoformat(), "seccion": code, "id": it_id, "numero": num, "empresa": name, "texto": text, "url": TXT + it_id})
                        print(d, it_id, name, text[:120], file=sys.stderr)
                for it_id, title in notices:
                    for rec in known.values():
                        if any(t in fold(title) for t in rec["_terms"]) and (it_id, "") not in seen:
                            seen.add((it_id, ""))
                            rec["actos"].append({"fecha": d.isoformat(), "seccion": "C", "id": it_id, "numero": "", "empresa": title, "texto": "", "url": TXT + it_id})
                            print(d, it_id, title, file=sys.stderr)
            save(chunk[-1])
            print("…", chunk[-1], file=sys.stderr)
    day = days[-1] + timedelta(days=1) if days else day
    if not days or days[-1] < last:
        save(min(day - timedelta(days=1), last))
    print("; ".join(f"{v['nombre']}: {len(v['actos'])} actos, hojas {v['hojas']}" for v in known.values()), file=sys.stderr)


if __name__ == "__main__":
    main()
