"""Where each company that wins a council contract has its registered office, as the Registro
Mercantil published it (BORME), into instancias/<slug>/domicilios.json (read by src/domicilios.ts).

The award notices give the company's name and CIF but no address. BORME prints a company's
registered office when it is founded ("Constitución … Domicilio: C/ … (GINES).") and whenever it
moves ("Cambio de domicilio social. C/ … (BORMUJOS)."), with the municipality in brackets. Only
that is used: nothing is inferred from the CIF, a postcode or a name. A company with no such
entry since 2009 (founded earlier and never moved) has no known office here.

Two steps:

  scan   reads section A of the province's BORME day by day (BOE open-data API) and keeps every
         office, change of name and register sheet in a compressed index, all companies of the
         province (instancias/<slug>/borme-domicilios.jsonl.gz, about 2 requests a day of BORME:
         the first run reads back to 2009, an hour or two; later runs only the new days).
  build  picks out of that index the companies that won a contract (matched by exact name once
         legal form and punctuation are dropped) and every company that ever had its office in
         the instance's municipality, so one that wins its first contract later is known too.
         Which contract is which company is decided by the site (src/domicilios.ts), with the
         same rule: this only picks the candidates.

Usage: python3 -I tools/borme/domicilios.py scan SEVILLA <index.jsonl.gz> [max days]
       python3 -I tools/borme/domicilios.py repair <index.jsonl.gz>   (after a change to facts())
       python3 -I tools/borme/domicilios.py build <index.jsonl.gz> GINES <out.json> <contracts.json>...
       (contracts: lists of objects with "adjudicatario", as /api/contratos or contratos-*.json)
Only the standard library is needed.
"""
import gzip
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

API = "https://www.boe.es/datosabiertos/api/borme/sumario/"
TXT = "https://www.boe.es/diario_borme/txt.php?id="
FIRST_DAY = date(2009, 1, 1)
UA = "TransparenciaCiudadana/1.0 (datos abiertos)"
WORKERS = 4


def fold(s):
    s = unicodedata.normalize("NFD", s or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", s)


# Legal forms at the end of a name, in the spellings of BORME headings and award notices.
LEGAL_FORM = re.compile(
    r"(?:^|[\s,.]+)(?:sociedad\s+de\s+responsabilidad\s+limitada|sociedad\s+limitada(?:\s+(?:laboral|profesional|unipersonal|nueva\s+empresa))?|sociedad\s+an[oó]nima(?:\s+(?:laboral|unipersonal|deportiva))?"
    r"|s\.?\s?l\.?\s?[lupn]?\.?|s\.?\s?a\.?\s?[ul]?\.?|s\.?\s?r\.?\s?l\.?|s\.?\s?c\.?\s?p\.?|s\.?\s?l\.?\s?n\.?\s?e\.?|en\s+liquidaci[oó]n)[\s.,]*$",
    re.I,
)


def key(name):
    """A company name without legal form, accents, case or punctuation: "RENTA DE MAQUINARIA,
    S.L." and "Renta de Maquinaria SL" give the same key, nothing looser does."""
    s = (name or "").strip()
    for _ in range(3):
        s2 = LEGAL_FORM.sub("", s)
        if s2 == s:
            break
        s = s2
    return fold(s)


def get(url, accept=None):
    req = urllib.request.Request(url, headers={"User-Agent": UA, **({"Accept": accept} if accept else {})})
    for attempt in range(5):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None  # no BORME that day
            if attempt == 4:
                raise
        except Exception:
            if attempt == 4:
                raise
        time.sleep(5 * (attempt + 1))


def as_list(x):
    return x if isinstance(x, list) else [x] if x else []


def items(section):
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
    m = re.search(r"\bH\s+([A-Z]{1,2})\s*(\d+)", text)
    return f"{m.group(1)} {m.group(2)}" if m else None


# "Domicilio: C/ RIOJA 13 1º C - CP 41001 (SEVILLA)." / "Cambio de domicilio social. C/ VIRGEN
# DE LA ESPERANZA 10 (RINCONADA (LA))." The municipality is the bracket that closes the field.
# BORME cuts long fields short, sometimes before the bracket closes ("CP 41 (BOLLULLOS DE LA
# MITACION. Datos registrales"): then the office is unreadable ("t"), never guessed.
OFFICE_MARK = re.compile(r"Domicilio:|Cambio de domicilio social\.")
# "C/ PIO XII 69 (PALACIOS Y VILLAFRANCA (LOS). Capital": cut after the article's bracket, which
# closes the name; the outer bracket is lost.
OFFICE_CUT = re.compile(r"\s*((?:[^()]|\([^()]*\))*?)\s*\(([^()]+?\s*\((?:EL|LA|LOS|LAS)\))\s*\.(?=\s|$)")
OFFICE = re.compile(r"\s*((?:[^()]|\([^()]*\))*?)\s*\(((?:[^()]|\([^()]*\))+)\)\s*\.(?=\s|$)")
# "Declaración de unipersonalidad … certificación literal para traslado de domicilio social a
# GRANADA." The company leaves for another province: its office is no longer in this one.
MOVED_OUT = re.compile(r"traslado de domicilio social a ([A-ZÁÉÍÓÚÑÜ][A-ZÁÉÍÓÚÑÜ ()/-]+?)\.(?=\s|$)")
NEW_NAME = re.compile(r"Cambio de denominaci[oó]n social\.\s*(.+?)\.\s+(?=[A-Z][a-zé]|Datos registrales)")


def town_key(name):
    """ "PALACIOS Y VILLAFRANCA (LOS)" and "Los Palacios y Villafranca" → "lospalaciosyvillafranca"."""
    m = re.match(r"^(.*?)\s*\((el|la|los|las)\)$", name.strip(), re.I)
    return fold(f"{m.group(2)} {m.group(1)}" if m else name)


# The province's municipalities (tools/borme/municipios/<PROVINCE>.json, INE list): key → the name
# as BORME writes it, upper case, article in brackets. Set by load_towns().
TOWNS = {}


def load_towns(province):
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "municipios", f"{province}.json")
    data = json.load(open(path))
    def borme(name):
        m = re.match(r"^(el|la|los|las)\s+(.*)$", name, re.I)
        return (f"{m.group(2)} ({m.group(1)})" if m else name).upper()
    TOWNS.clear()
    for t in data["municipios"]:
        TOWNS[town_key(t["nombre"])] = borme(t["nombre"])
    for old, now in data.get("antiguos", {}).items():
        TOWNS[town_key(old)] = borme(now)


def facts(text):
    """[("d", municipality) | ("t", office unreadable) | ("p", province it left for) | ("n", new name)]
    of one entry, in order."""
    out = []
    for mark in OFFICE_MARK.finditer(text):
        m = OFFICE.match(text, mark.end()) or OFFICE_CUT.match(text, mark.end())
        town = re.sub(r"\s+", " ", m.group(2)).strip() if m else ""
        # Only a municipality of the province: not a business park in brackets ("( EDISEVILLA)"),
        # a bare article, or text after a cut.
        ok = town and town_key(town) in TOWNS
        out.append((mark.start(), "d" if ok else "t", TOWNS[town_key(town)] if ok else ""))
    out += [(m.start(), "n", m.group(1).strip()) for m in NEW_NAME.finditer(text)]
    out += [(m.start(), "p", m.group(1).strip()) for m in MOVED_OUT.finditer(text)]
    return [(k, v) for _, k, v in sorted(out)]


def read_day(day, province):
    """(day, [(document id, entry number, company, text)]) of section A for the province."""
    raw = get(API + day.strftime("%Y%m%d"), "application/json")
    docs = []
    if not raw:
        return day, docs
    for d in as_list(json.loads(raw).get("data", {}).get("sumario", {}).get("diario")):
        for sec in as_list(d.get("seccion")):
            if sec.get("codigo") != "A":
                continue
            for it in items(sec):
                if fold(it.get("titulo", "")).startswith(fold(province)):
                    page = get(it.get("url_html") or TXT + it["identificador"])
                    docs += [(it["identificador"], num, name, text) for num, name, text in entries(page or "")]
    return day, docs


def load(path):
    head, rows = {}, []
    if os.path.exists(path):
        with gzip.open(path, "rt", encoding="utf-8") as f:
            for i, line in enumerate(f):
                if i == 0:
                    head = json.loads(line)
                else:
                    rows.append(json.loads(line))
    return head, rows


def save(path, head, rows):
    tmp = path + ".tmp"
    # mtime=0: the same content gives the same bytes, so git sees no change on a day without news.
    with open(tmp, "wb") as raw, gzip.GzipFile(fileobj=raw, mode="wb", mtime=0) as g:
        g.write((json.dumps(head, ensure_ascii=False) + "\n").encode())
        for r in rows:
            g.write((json.dumps(r, ensure_ascii=False, separators=(",", ":")) + "\n").encode())
    os.replace(tmp, path)


def scan(province, path, max_days):
    head, rows = load(path)
    load_towns(province)
    head.setdefault("fuente", "Boletín Oficial del Registro Mercantil (BORME), sección A, Agencia Estatal Boletín Oficial del Estado")
    head["provincia"] = province
    head.setdefault("desde", FIRST_DAY.isoformat())
    day = date.fromisoformat(head["hasta"]) + timedelta(days=1) if head.get("hasta") else FIRST_DAY
    days = []
    # Up to yesterday: today's BORME may not be out yet, and a day read too early would be
    # marked as read with its entries never looked at again.
    while day < date.today() and len(days) < max_days:
        if day.weekday() < 5:
            days.append(day)
        day += timedelta(days=1)
    with ThreadPoolExecutor(WORKERS) as pool:
        for start in range(0, len(days), 100):
            chunk = days[start : start + 100]
            for d, docs in pool.map(lambda x: read_day(x, province), chunk):
                for it_id, num, name, text in docs:
                    for kind, value in facts(text):
                        # [date, sheet, company heading, "d" office | "t" unreadable office | "p" left for province | "n" new name, value, document, entry]
                        rows.append([d.isoformat(), sheet(text), name, kind, value, it_id, num])
            head["hasta"] = chunk[-1].isoformat()
            save(path, head, rows)
            print("…", chunk[-1], len(rows), file=sys.stderr)
    if not days:
        save(path, head, rows)


def repair(path):
    """Read again the entries whose stored office the current rules would not accept (an index
    built by an older version of facts()), and replace what they say."""
    head, rows = load(path)
    load_towns(head["provincia"])
    suspect = lambda r: r[3] == "t" or (r[3] == "d" and (town_key(r[4]) not in TOWNS or TOWNS[town_key(r[4])] != r[4]))
    todo = sorted({(r[5], r[6]) for r in rows if suspect(r)})
    docs = sorted({d for d, _ in todo})
    print(f"{len(todo)} entradas en {len(docs)} documentos", file=sys.stderr)
    with ThreadPoolExecutor(WORKERS) as pool:
        pages = dict(zip(docs, pool.map(lambda d: get(TXT + d), docs)))
    fixed = {}
    for d in docs:
        for num, name, text in entries(pages[d] or ""):
            if (d, num) in todo:
                fixed[(d, num)] = facts(text)
    out, done = [], set()
    for r in rows:
        k = (r[5], r[6])
        if k not in fixed:
            out.append(r)
        elif k not in done:
            done.add(k)
            out += [[r[0], r[1], r[2], kind, value, r[5], r[6]] for kind, value in fixed[k]]
    missing = len(todo) - len(fixed)
    save(path, head, out)
    print(f"{len(fixed)} releídas; {missing} no encontradas (se dejan como estaban)", file=sys.stderr)


def build(path, town, out, contract_files):
    head, rows = load(path)
    awardees = set()
    for p in contract_files:
        data = json.load(open(p))
        for c in data if isinstance(data, list) else data.get("contratos", []):
            if c.get("adjudicatario") and not c.get("personaFisica"):
                awardees.add(key(c["adjudicatario"]))
    # Group by register sheet: one company through its moves and changes of name. Entries
    # without a sheet stand alone, under their heading.
    companies = {}
    for d, h, name, kind, value, it_id, num in rows:
        c = companies.setdefault(h or f"?{key(name)}", {"nombres": [], "domicilios": [], "cambiosNombre": []})
        for n in [name] + ([value] if kind == "n" else []):
            if n not in c["nombres"]:
                c["nombres"].append(n)
        if kind == "n":
            c["cambiosNombre"].append({"fecha": d, "nombre": value, "fuente": TXT + it_id, "entrada": num})
        if kind == "d":
            c["domicilios"].append({"fecha": d, "municipio": value, "fuente": TXT + it_id, "entrada": num})
        elif kind == "t":
            c["domicilios"].append({"fecha": d, "ilegible": True, "fuente": TXT + it_id, "entrada": num})
        elif kind == "p":
            c["domicilios"].append({"fecha": d, "provincia": value, "fuente": TXT + it_id, "entrada": num})
    want = fold(town)
    keep = {}
    for h, c in companies.items():
        names = {key(n) for n in c["nombres"]}
        if names & awardees or any(fold(x.get("municipio")) == want for x in c["domicilios"]):
            keep[h] = c
    result = {
        "generado": date.today().isoformat(),
        "fuente": head.get("fuente"),
        "provincia": head.get("provincia"),
        "desde": head.get("desde"),
        "hasta": head.get("hasta"),
        "municipio": town,
        "sociedades": dict(sorted(keep.items())),
    }
    tmp = out + ".tmp"
    with open(tmp, "w") as f:
        json.dump(result, f, ensure_ascii=False, indent=1)
        f.write("\n")
    os.replace(tmp, out)
    keys = {key(n) for c in keep.values() for n in c["nombres"]}
    print(f"{len(keep)} sociedades; {len(awardees & keys)} de {len(awardees)} adjudicatarios con domicilio en el BORME", file=sys.stderr)


if __name__ == "__main__":
    if sys.argv[1:2] == ["scan"]:
        scan(sys.argv[2], sys.argv[3], int(sys.argv[4]) if len(sys.argv) > 4 else 100000)
    elif sys.argv[1:2] == ["repair"]:
        repair(sys.argv[2])
    elif sys.argv[1:2] == ["build"]:
        build(sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5:])
    else:
        sys.exit(__doc__)
