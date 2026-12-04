"""Mayors and parties of a Spanish municipality from its Spanish Wikipedia article.

Usage: python3 -I tools/gobierno/wikipedia.py "<article title>" instancias/<slug>/gobierno.json

Reads the {{Alcaldes_España}} template that many municipality articles use: Alcalde_N and
Partido_N are the N-th council term since the 1979 elections. A term can list several mayors
with their years ("Manuel Camino Payán (2015)<br/>Romualdo Garrido Sánchez (2016-2019)").
The output records the article revision it was read from, so the data can be checked and
credited (Wikipedia text is CC BY-SA 4.0). Review it: Wikipedia can be out of date.
"""
import json, re, sys, urllib.parse, urllib.request
from datetime import date

title, out = sys.argv[1], sys.argv[2]
API = "https://es.wikipedia.org/w/api.php"
# Municipal elections: each term runs from its election year to the next one.
ELECTIONS = [1979, 1983, 1987, 1991, 1995, 1999, 2003, 2007, 2011, 2015, 2019, 2023, 2027]

query = urllib.parse.urlencode({"action": "parse", "page": title, "prop": "wikitext|revid", "format": "json", "formatversion": 2, "redirects": 1})
req = urllib.request.Request(f"{API}?{query}", headers={"User-Agent": "TransparenciaCiudadana/1.0 (civic data tool; https://github.com/Gines-City/TransparenciaCiudadana)"})
page = json.load(urllib.request.urlopen(req, timeout=30))["parse"]
wikitext, revid, real_title = page["wikitext"], page["revid"], page["title"]

m = re.search(r"\{\{\s*Alcaldes[_ ]España(.*?)\n\}\}", wikitext, re.S)
if not m:
    sys.exit(f"{real_title}: no {{{{Alcaldes_España}}}} template in the article")
fields = dict(re.findall(r"\|\s*(Alcalde_\d+|Partido_\d+)\s*=\s*(.*)", m.group(1)))

def clean(value):
    value = re.sub(r"\[\[(?:Archivo|File|Imagen):[^\]]*\]\]", "", value)          # party logos
    value = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", value)              # [[link|text]] → text
    value = re.sub(r"<ref[^>]*>.*?</ref>|<ref[^>]*/>|\{\{[^}]*\}\}|'''?", "", value)
    return " ".join(value.split())

terms = []
for n in sorted({int(k.split("_")[1]) for k in fields}):
    if n >= len(ELECTIONS):
        continue
    start, end = ELECTIONS[n - 1], ELECTIONS[n]
    names = [clean(x) for x in re.split(r"<br\s*/?>", fields.get(f"Alcalde_{n}", ""))]
    parties = [clean(x) for x in re.split(r"<br\s*/?>", fields.get(f"Partido_{n}", ""))]
    mayors = []
    for i, raw in enumerate(n for n in names if n):
        years = re.search(r"\((?:desde\s+)?(\d{4})(?:\s*[-–]\s*(\d{4}))?\)\s*$", raw)
        name = re.sub(r"\s*\([^)]*\)\s*$", "", raw).strip()
        party = parties[i] if i < len(parties) and parties[i] else (parties[0] if parties else "")
        since = int(years.group(1)) if years and not raw.lower().count("desde") else start
        until = int(years.group(2)) if years and years.group(2) else (int(years.group(1)) if years and not years.group(2) and not raw.lower().count("desde") else end)
        mayors.append({"nombre": name, "partido": party, "desde": max(since, start), "hasta": min(until, end)})
    if mayors:
        terms.append({"desde": start, "hasta": end, "alcaldes": mayors})

data = {
    "fuente": {
        "nombre": "Wikipedia",
        "articulo": real_title,
        "url": f"https://es.wikipedia.org/w/index.php?title={urllib.parse.quote(real_title.replace(' ', '_'))}&oldid={revid}",
        "revision": revid,
        "licencia": "CC BY-SA 4.0",
        "obtenido": date.today().isoformat(),
    },
    "mandatos": terms,
}
json.dump(data, open(out, "w"), ensure_ascii=False, indent=1)
for t in terms:
    print(t["desde"], "-", t["hasta"], "; ".join(f'{a["nombre"]} ({a["partido"]}, {a["desde"]}-{a["hasta"]})' for a in t["alcaldes"]))
