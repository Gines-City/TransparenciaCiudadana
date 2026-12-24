"""Inventory of a Gestiona e-office transparency section: every category, its documents, and
what changed since the last inventory.

Usage: python3 -I tools/sede/inventario.py <sede> <snapshot.json> [instancia.ts]
  e.g. tools/sede/inventario.py https://ayuntamientodegines.sedelectronica.es \
         instancias/gines/sede.json instancias/gines/instancia.ts

Walks the whole tree from /transparency/ (including documents and categories that only show
after "Mostrar más", some of them at the top level), records each category's documents and
compares them with the previous snapshot: new and removed categories, new and removed
documents. With instancia.ts, each category says which reader of the Worker covers it, so
documents in categories nobody reads stand out. Prints a Markdown report (also to
$GITHUB_STEP_SUMMARY) and rewrites the snapshot. A walk that finds far fewer documents than
the last one (the portal failing half-way) is not saved.

Only document ids are kept and reported, never titles: titles sometimes name people
(appointments, job lists), and the snapshot and the report are public.

Each category is reached again from the top with a fresh session: the portal's links are tied
to the page they came from and sometimes answer with the wrong page. A few hundred requests in
all, a fraction of a second apart.

The e-office rejects many connections from data centres (GitHub's among them) since December
2026. With SEDE_RELAY_URL and SEDE_RELAY_TOKEN in the environment, a request that fails is made
again through the home relay (tools/relay/relay.mjs), and so are the next ones while it answers.
"""
import datetime, html, http.cookiejar, json, os, re, sys, time, urllib.error, urllib.parse, urllib.request

UA = "Mozilla/5.0 (compatible; TransparenciaCiudadana/1.0; +https://github.com/Gines-City/TransparenciaCiudadana)"
PAUSE = 0.3  # be gentle with the council's server
LINK = re.compile(r"wicketAjaxGet\('((?:\.\./)*\?x=[^']+)'[^>]*>([^<]*)(?:<span class=\"linkExtraInfo\">\s*\(\s*(\d+)\s*\))?")
DOC = re.compile(r'href="(https://[^"]+/preview-document/([0-9a-f-]{36}))"[^>]*>(.*?)</a>', re.S)
MORE = re.compile(r"<button[^>]*onclick=\"var wcall=wicketAjaxGet\('((?:\.\./)*\?x=[^']+)'[^>]*>\s*(?:<[^>]+>\s*)*Mostrar m")
SEP = " › "


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


class Session:
    relay = (os.environ.get("SEDE_RELAY_URL"), os.environ.get("SEDE_RELAY_TOKEN"))
    relaying = False  # shared by every session: which way the last request that worked went

    def __init__(self):
        self.jar = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))
        self.relay_opener = urllib.request.build_opener(NoRedirect)
        self.requests = 0

    def direct(self, url, headers):
        with self.opener.open(urllib.request.Request(url, headers=headers), timeout=60) as r:
            return r.geturl(), r.read().decode("utf-8", "replace")

    def relayed(self, url, headers):
        """The same request through the relay. Redirects are followed here, not there, so that
        the cookies set on the way are kept, under the e-office's own address."""
        relay_url, token = self.relay
        for _ in range(10):
            original = urllib.request.Request(url, headers=headers)
            self.jar.add_cookie_header(original)
            request = urllib.request.Request(relay_url, headers={**dict(original.header_items()), "x-relay-token": token, "x-relay-target": url, "x-relay-redirect": "manual"})
            try:
                r = self.relay_opener.open(request, timeout=100)
            except urllib.error.HTTPError as e:
                if not (300 <= e.code < 400 and e.headers.get("x-relay-url") and e.headers.get("location")):
                    raise
                r = e
            with r:
                if not r.headers.get("x-relay-url"):
                    raise RuntimeError("not an answer from the relay")
                self.jar.extract_cookies(r, original)
                if r.status < 300:
                    return url, r.read().decode("utf-8", "replace")
                url = urllib.parse.urljoin(url, r.headers["location"])
        raise RuntimeError("too many redirects")

    def get(self, url, ajax=False):
        headers = {"User-Agent": UA}
        if ajax:
            headers.update({"Wicket-Ajax": "true", "Accept": "text/xml"})
        for attempt in range(3):
            try:
                time.sleep(PAUSE)
                self.requests += 1
                return (self.relayed if Session.relaying else self.direct)(url, headers)
            except Exception as e:
                if all(self.relay):
                    Session.relaying = not Session.relaying
                    print(f"  {type(e).__name__}: se sigue {'por el relé' if Session.relaying else 'sin el relé'}", file=sys.stderr)
                if attempt == 2:
                    raise
                time.sleep(5 * (attempt + 1))


def clean(text):
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", text)).split())


def read_page(session, url, page, until=None):
    """Categories (label -> (href, total)) and documents (id -> title) of one page, all of it,
    or only up to the category `until` (to navigate without paging through every document)."""
    cats, docs = {}, {}
    for _ in range(300):
        for m in DOC.finditer(page):
            docs.setdefault(m.group(2), clean(m.group(3)))
        for m in LINK.finditer(page):
            label = clean(m.group(2))
            if label and m.group(3) is not None and label not in cats:
                cats[label] = (m.group(1), int(m.group(3)))
        if until in cats:
            break
        more = MORE.search(page)
        if not more:
            break
        page = session.get(urllib.parse.urljoin(url, html.unescape(more.group(1))), ajax=True)[1]
    return cats, docs


def open_path(session, root, path):
    """The page of a category, reached from the top label by label."""
    url, page = session.get(root)
    for label in path:
        cats, _ = read_page(session, url, page, until=label)
        if label not in cats:
            raise LookupError(f'"{label}" not found under {SEP.join(path)}')
        url, page = session.get(urllib.parse.urljoin(url, html.unescape(cats[label][0])))
    return url, page


def walk(root):
    tree, queue, requests = {}, [()], 0
    while queue:
        path = queue.pop(0)
        for attempt in range(3):
            session = Session()
            try:
                url, page = open_path(session, root, path)
                cats, docs = read_page(session, url, page)
                # The wrong page: a category we came from listed again as a child.
                if any(label in path for label in cats):
                    raise LookupError(f"unexpected page under {SEP.join(path)}")
                break
            except Exception as e:
                requests += session.requests
                if attempt == 2:
                    print(f"  ! {SEP.join(path) or '(raíz)'}: {e}", file=sys.stderr)
                    cats, docs = None, None
                    session = Session()
                time.sleep(3)
        requests += session.requests
        if cats is None:
            tree[SEP.join(path)] = {"error": True}
            continue
        total = sum(t for _, t in cats.values()) + len(docs)
        tree[SEP.join(path)] = {"documentos": sorted(docs), "subcategorias": {k: t for k, (_, t) in cats.items()}}
        print(f"  {SEP.join(path) or '(raíz)'}: {len(docs)} documentos, {len(cats)} subcategorías", file=sys.stderr)
        queue.extend(path + (label,) for label, (_, t) in cats.items() if t > 0)
    return tree, requests


def readers(instancia_path):
    """Category paths read by the Worker, from the instance config: [(reader, [labels])]."""
    if not instancia_path or not os.path.exists(instancia_path):
        return []
    src = open(instancia_path, encoding="utf-8").read()
    out = [(name, re.findall(r'"([^"]+)"', arr)) for name, arr in re.findall(r"(contratosMenores|contratosMayores|actasPleno|actasJunta|ordenesJunta):\s*\[([^\]]*)\]", src)]
    out += [(f"normativa ({n})", re.findall(r'"([^"]+)"', arr)) for n, arr in re.findall(r'nombre:\s*"([^"]+)",\s*ruta:\s*\[([^\]]*)\]', src)]
    return out


def reader_of(key, cfg):
    path = key.split(SEP) if key else []
    for name, prefixes in cfg:
        if len(path) >= len(prefixes) and all(p.startswith(q) for p, q in zip(path, prefixes)):
            return name
    return None


def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    sede, snapshot = sys.argv[1].rstrip("/"), sys.argv[2]
    cfg = readers(sys.argv[3] if len(sys.argv) > 3 else None)
    before = json.load(open(snapshot, encoding="utf-8")) if os.path.exists(snapshot) else None
    print(f"Recorriendo {sede}/transparency/ …", file=sys.stderr)
    tree, requests = walk(sede + "/transparency/")
    count = lambda t: sum(len(c.get("documentos", [])) for c in t.values())
    failed = [k for k, c in tree.items() if c.get("error")]
    now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")

    lines = [f"# Inventario de la sede ({now})", "", f"{len(tree)} categorías, {count(tree)} documentos, {requests} peticiones."]
    if failed:
        lines += ["", f"**No se pudieron leer {len(failed)} categorías** (se conserva lo de la vez anterior):", *[f"- {k or '(raíz)'}" for k in failed]]
    old = (before or {}).get("categorias", {})
    # Keep the last known state of a category that failed this time.
    for k in failed:
        if k in old:
            tree[k] = old[k]
    if before:
        added_cats = [k for k in tree if k not in old]
        removed_cats = [k for k in old if k not in tree and not any(k.startswith(f + SEP) or not f for f in failed)]
        if added_cats:
            lines += ["", "## Categorías nuevas", *[f"- {k} ({len(tree[k].get('documentos', []))} documentos){'' if reader_of(k, cfg) else ' · **nadie la lee**'}" for k in added_cats]]
        if removed_cats:
            lines += ["", "## Categorías que ya no están", *[f"- {k}" for k in removed_cats]]
        new_docs, gone_docs = [], []
        for k, c in tree.items():
            prev = set(old.get(k, {}).get("documentos", []))
            docs = set(c.get("documentos", []))
            who = reader_of(k, cfg)
            new_docs += [(k, i, who) for i in sorted(docs - prev) if k in old]
            gone_docs += [(k, i, who) for i in sorted(prev - docs)]
        link = lambda i: f"{sede}/preview-document/{i}"
        if new_docs:
            lines += ["", f"## Documentos nuevos ({len(new_docs)})"]
            lines += [f"- {link(i)} · {k or '(raíz)'} · {who or '**nadie lo lee**'}" for k, i, who in new_docs]
        if gone_docs:
            lines += ["", f"## Documentos retirados ({len(gone_docs)})"]
            lines += [f"- `{i}` · {k or '(raíz)'}" for k, i, _ in gone_docs]
        if not (added_cats or removed_cats or new_docs or gone_docs):
            lines += ["", "Sin cambios desde el último inventario."]
    else:
        lines += ["", "Primer inventario: no hay con qué comparar."]
    # Grouped by the first two levels: planning files and Pleno sessions are one category each.
    unread = {}
    for k, c in tree.items():
        if c.get("documentos") and not reader_of(k, cfg):
            group = SEP.join(k.split(SEP)[:2]) if k else "(raíz)"
            n, m = unread.get(group, (0, 0))
            unread[group] = (n + len(c["documentos"]), m + 1)
    if cfg and unread:
        lines += ["", "## Documentos que nadie lee, por sección", *[f"- {g}: {n} documentos{f' en {m} categorías' if m > 1 else ''}" for g, (n, m) in sorted(unread.items(), key=lambda x: -x[1][0])]]
    report = "\n".join(lines) + "\n"
    print(report)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8").write(report)

    if before and count(tree) < 0.5 * count(old):
        sys.exit(f"Solo {count(tree)} documentos frente a {count(old)} la vez anterior: no se guarda.")
    json.dump({"sede": sede, "obtenido": now, "categorias": tree}, open(snapshot, "w", encoding="utf-8"), ensure_ascii=False, indent=1, sort_keys=True)


if __name__ == "__main__":
    main()
