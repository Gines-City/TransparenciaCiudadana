"""Download every document of one category of a Gestiona e-office transparency section.

Usage: python3 -I tools/sede/descargar.py <sede> "<label>|<label>|..." <out dir>
  e.g. tools/sede/descargar.py https://ayuntamientodegines.sedelectronica.es \
         "1. INSTITUCIONAL|1.5.|1.5.1.|1.5.1.2." /tmp/actas

Labels are matched by prefix, level by level, as shown on the site. Writes <out>/lista.json
([{id, enlace, titulo}]) and <out>/<id>.pdf; files already downloaded are skipped, so it can be
re-run to pick up new documents. About two requests per document.
"""
import html, http.cookiejar, json, os, re, sys, time, urllib.parse, urllib.request

sede, path, out = sys.argv[1].rstrip("/"), sys.argv[2].split("|"), sys.argv[3]
UA = "Mozilla/5.0 (compatible; TransparenciaCiudadana/1.0; +https://github.com/Gines-City/TransparenciaCiudadana)"
os.makedirs(out, exist_ok=True)
jar = http.cookiejar.CookieJar()
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))

def get(url, raw=False, ajax=False):
    headers = {"User-Agent": UA}
    if ajax:
        headers.update({"Wicket-Ajax": "true", "Accept": "text/xml"})
    r = opener.open(urllib.request.Request(url, headers=headers), timeout=60)
    body = r.read()
    return r.geturl(), body if raw else body.decode("utf-8", "replace")

LINK = re.compile(r"wicketAjaxGet\('((?:\.\./)*\?x=[^']+)'[^>]*>([^<]*)")
url, page = get(sede + "/transparency/")
for label in path:
    match = next(((m.group(1), m.group(2)) for m in LINK.finditer(page) if html.unescape(m.group(2)).strip().startswith(label)), None)
    if not match:
        sys.exit(f'section "{label}" not found; options: {[html.unescape(m.group(2)).strip() for m in LINK.finditer(page)][:20]}')
    url, page = get(urllib.parse.urljoin(url, html.unescape(match[0])))

docs = []
for _ in range(200):  # "Mostrar más" pages
    for m in re.finditer(r'href="(https://[^"]+/preview-document/([0-9a-f-]{36}))"[^>]*>(.*?)</a>', page, re.S):
        if m.group(2) not in {d["id"] for d in docs}:
            docs.append({"id": m.group(2), "enlace": m.group(1), "titulo": " ".join(html.unescape(re.sub(r"<[^>]+>", " ", m.group(3))).split())})
    more = re.search(r"<button[^>]*onclick=\"var wcall=wicketAjaxGet\('((?:\.\./)*\?x=[^']+)'[^>]*>\s*(?:<[^>]+>\s*)*Mostrar m", page)
    if not more:
        break
    page = get(urllib.parse.urljoin(url, html.unescape(more.group(1))), ajax=True)[1]
json.dump(docs, open(os.path.join(out, "lista.json"), "w"), ensure_ascii=False, indent=1)
print(len(docs), "documents listed")

for i, d in enumerate(docs):
    target = os.path.join(out, d["id"] + ".pdf")
    if os.path.exists(target) and os.path.getsize(target) > 0:
        continue
    try:
        _, preview = get(d["enlace"])
        m = re.search(r'href="([^"]+)"[^>]*>(?:\s*<[^>]+>)*\s*Descargar una copia', preview)
        if not m:
            print("no download link:", d["titulo"][:80]); continue
        _, pdf = get(urllib.parse.urljoin(d["enlace"], html.unescape(m.group(1))), raw=True)
        open(target, "wb").write(pdf)
    except Exception as e:
        print("failed:", d["titulo"][:80], e)
    time.sleep(0.5)  # be gentle with the council's server
print("done:", sum(1 for d in docs if os.path.exists(os.path.join(out, d["id"] + ".pdf"))), "of", len(docs), "downloaded")
