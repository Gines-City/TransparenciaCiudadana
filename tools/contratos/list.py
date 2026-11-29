"""List all preview-document links in the minor contracts category by pressing 'Mostrar más'.
Usage: sede_list.py <out.json> [max_pages]"""
import re, sys, html, json, time, urllib.request, http.cookiejar
BASE = "https://ayuntamientodegines.sedelectronica.es"
op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
op.addheaders = [("User-Agent", "Mozilla/5.0 (compatible; TransparenciaCiudadana/1.0; +https://transparencia.gines.city/)")]
def get(url, ajax=False):
    req = urllib.request.Request(url, headers={"Wicket-Ajax": "true", "Accept": "text/xml"} if ajax else {})
    with op.open(req, timeout=60) as r:
        return r.geturl(), r.read().decode("utf-8", "replace")
def click(page, url, label):
    for m in re.finditer(r"wicketAjaxGet\('((?:\.\./)+\?x=[^']+)'[^>]*>([^<]*)", page):
        if html.unescape(m.group(2)).strip().startswith(label):
            return urllib.parse.urljoin(url, m.group(1))
    return None
import urllib.parse
url, page = get(BASE + "/transparency/")
for label in ["6. INFORMACI", "6.3.", "6.3.1."]:
    url, page = get(click(page, url, label))
max_pages = int(sys.argv[2]) if len(sys.argv) > 2 else 1000
seen = []
for n in range(max_pages):
    for d in re.findall(r'href="(https://[^"]+/preview-document/[0-9a-f-]{36})"', page):
        if d not in seen:
            seen.append(d)
    more = re.search(r'<button[^>]*onclick="var wcall=wicketAjaxGet\(\'((?:\.\./)*\?x=[^\']+)\'[^>]*>\s*(?:<[^>]+>\s*)*Mostrar m', page)
    print(n, len(seen), bool(more), file=sys.stderr)
    if not more:
        break
    url2, chunk = get(urllib.parse.urljoin(url, html.unescape(more.group(1))))
    if len(chunk) < 100:
        url2, chunk = get(urllib.parse.urljoin(url, html.unescape(more.group(1))), ajax=True)
    page = chunk
    time.sleep(1)
json.dump(seen, open(sys.argv[1], "w"))
