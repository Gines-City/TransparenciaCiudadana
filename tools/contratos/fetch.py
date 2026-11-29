"""Download every minor-contract notice PDF listed in cm_list.json into a directory (skips existing).
Usage: cm_fetch_all.py <list.json> <out dir>"""
import json, os, re, sys, time, html, urllib.parse, urllib.request, http.cookiejar
urls = json.load(open(sys.argv[1])); out = sys.argv[2]; os.makedirs(out, exist_ok=True)
UA = "Mozilla/5.0 (compatible; TransparenciaCiudadana/1.0; +https://transparencia.gines.city/)"
ok = fail = 0
for i, url in enumerate(urls):
    uid = url.rsplit("/", 1)[1]
    path = os.path.join(out, uid + ".pdf")
    if os.path.exists(path):
        continue
    op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    op.addheaders = [("User-Agent", UA)]
    try:
        with op.open(url, timeout=60) as r:
            page = r.read().decode("utf-8", "replace")
        m = re.search(r'href="([^"]+)"[^>]*>\s*(?:<[^>]+>\s*)*Descargar una copia', page)
        if not m:
            h1 = re.search(r"<h1[^>]*>([^<]*)", page)
            print("nolink", uid, h1.group(1).strip() if h1 else "?", flush=True); fail += 1; continue
        link = urllib.parse.urljoin(url, html.unescape(m.group(1)))
        op.addheaders.append(("Referer", url))
        with op.open(link, timeout=120) as r:
            data = r.read()
        if data[:5] != b"%PDF-":
            print("notpdf", uid, len(data), flush=True); fail += 1; continue
        open(path, "wb").write(data); ok += 1
    except Exception as e:
        print("error", uid, e, flush=True); fail += 1
    if i % 50 == 0:
        print("progress", i, len(urls), "ok", ok, "fail", fail, flush=True)
    time.sleep(0.4)
print("DONE ok", ok, "fail", fail, flush=True)
