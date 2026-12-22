"""Tenders and minor contracts of the council and its neighbours (/vecinos), from the Plataforma de
Contratación del Sector Público (PLACSP), into instancias/<slug>/vecinos/contratos.json.

    python3 -I tools/vecinos/contratos.py instancias/gines/vecinos/municipios.json \
        instancias/gines/vecinos/contratos.json --propio 41047 P4104700B Gines

Two datasets of the Ministry of Finance, the same shape (CODICE ATOM, read with
tools/placsp/extract.py's record()):
  - 643: tenders published in the contracting profiles (minor contracts excluded);
  - 1143: minor contracts published in the contracting profiles. Not every council publishes
    them here: one that publishes none simply has none in the file (the page says so).
Each dataset comes as yearly ZIPs (past years) and monthly ZIPs (this year). The file remembers
the periods already read ("leidos"); a period is final once read after it ended, so each run
reads only what is new or may still change (this month and the last), and at most one yearly
ZIP per dataset (they are large: ~2 GB for the tenders), going back to "contratosDesde".

Each contract keeps only what the comparison needs: the town, type, procedure, processing
(ordinary, urgent, emergency), award date and amount without VAT, number of offers, title and
link. Winners are not kept (some are natural persons).
"""

import argparse
import json
import os
import re
import sys
import tempfile
import time
import urllib.error
import urllib.request
import zipfile
from datetime import date, timedelta
import xml.etree.ElementTree as ET

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "placsp"))
import extract as placsp  # noqa: E402  (tools/placsp/extract.py)

BASE = "https://contrataciondelsectorpublico.gob.es/sindicacion"
DATASETS = {
    "643": f"{BASE}/sindicacion_643/licitacionesPerfilesContratanteCompleto3_{{periodo}}.zip",
    "1143": f"{BASE}/sindicacion_1143/contratosMenoresPerfilesContratantes_{{periodo}}.zip",
}
KEYS = {"643": "licitaciones", "1143": "menores"}


def periods(today, since):
    """Every period the file should cover: past years whole, this year by month."""
    out = [str(y) for y in range(since, today.year)]
    out += [f"{today.year}-{m:02d}" for m in range(1, today.month + 1)]
    return out


def period_end(p):
    if len(p) == 4:
        return date(int(p), 12, 31)
    y, m = map(int, p.split("-"))
    return (date(y + (m == 12), m % 12 + 1, 1)) - timedelta(days=1)


def covered(p, read):
    """A past year is also covered when its twelve months were read to the end."""
    if read.get(p, {}).get("final"):
        return True
    return len(p) == 4 and all(read.get(f"{p}-{m:02d}", {}).get("final") for m in range(1, 13))


class OutOfTime(Exception):
    pass


def download(url, path, tries=3, deadline=float("inf")):
    """A file that is still coming in at the deadline (the Plataforma serves some at ~60 KB/s,
    with no size and no resuming) is given up: OutOfTime."""
    for i in range(tries):
        if time.time() > deadline:
            raise OutOfTime(f"sin tiempo para {url}")
        try:
            req = urllib.request.Request(url, headers=placsp.HEADERS)
            with urllib.request.urlopen(req, timeout=300) as r, open(path, "wb") as f:
                while True:
                    if time.time() > deadline:
                        raise OutOfTime(f"sin tiempo para {url}: {f.tell() // (1 << 20)} MB en {i + 1} intentos")
                    chunk = r.read(1 << 20)
                    if not chunk:
                        break
                    f.write(chunk)
            if zipfile.is_zipfile(path):
                return True
            raise RuntimeError("not a ZIP")
        except OutOfTime:
            raise
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return False
            print(f"retry {i + 1} {url}: {e}", file=sys.stderr)
        except Exception as e:
            print(f"retry {i + 1} {url}: {e}", file=sys.stderr)
        time.sleep(30 * (i + 1))
    raise RuntimeError(f"could not download {url}")


def compact(r, town, minor=False):
    """The fields /vecinos uses, from tools/placsp/extract.py's record(). A minor contract has no
    procedure (its code 6 would read as «Concurso de proyectos» in the tenders' list)."""
    results = r.get("resultados") or []
    awarded = [x for x in results if x.get("importe") is not None or x.get("fecha")]
    amounts = [x["importe"] for x in awarded if x.get("importe") is not None]
    offers = [x["ofertas"] for x in awarded if x.get("ofertas") is not None]
    dates = sorted(x["fecha"] for x in awarded if x.get("fecha"))
    titulo = re.sub(r"\s+", " ", r.get("titulo") or "").strip()
    return {
        "id": r["id"] or r["expediente"],
        "municipio": town,
        "expediente": r.get("expediente"),
        "titulo": titulo[:197] + "…" if len(titulo) > 200 else titulo,
        "tipo": r.get("tipo"),
        "procedimiento": None if minor else r.get("procedimiento"),
        "tramitacion": r.get("tramitacion"),
        "estado": r.get("estado"),
        "fecha": dates[0] if dates else None,
        "importe": round(sum(amounts), 2) if amounts else None,
        "presupuesto": r.get("presupuesto"),
        "ofertas": min(offers) if offers else None,
        "lotes": len(awarded) if len(awarded) > 1 else None,
        "enlace": r.get("enlace"),
        "actualizado": r.get("actualizado"),
    }


def read_zip(path, nifs, out, minor=False):
    """Every entry of the given councils in one ZIP into out ({id: compact record})."""
    seen = kept = 0
    with zipfile.ZipFile(path) as z:
        for name in sorted(n for n in z.namelist() if n.endswith(".atom")):
            with z.open(name) as f:
                for _, el in ET.iterparse(f, events=("end",)):
                    if el.tag != f"{{{placsp.NS['a']}}}entry":
                        continue
                    seen += 1
                    town = next((nifs[i] for i in placsp.parties(el) if i in nifs), None)
                    if town:
                        try:
                            c = compact(placsp.record(el), town, minor)
                            old = out.get(c["id"])
                            if not old or (c["actualizado"] or "") >= (old["actualizado"] or ""):
                                out[c["id"]] = c
                            kept += 1
                        except Exception as e:  # one malformed entry must not stop the run
                            print("skipped entry:", e, file=sys.stderr)
                    el.clear()
    return seen, kept


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("config")
    ap.add_argument("out")
    ap.add_argument("--propio", nargs=3, metavar=("INE", "NIF", "NOMBRE"), required=True)
    ap.add_argument("--hoy", help="today's date (tests)")
    ap.add_argument("--max-anuales", type=int, default=1, help="yearly ZIPs per dataset and run")
    ap.add_argument("--max-meses", type=int, default=6, help="monthly ZIPs per dataset and run")
    ap.add_argument("--minutos", type=float, default=float("inf"), help="stop reading after this long, and write what was read")
    args = ap.parse_args()

    today = date.fromisoformat(args.hoy) if args.hoy else date.today()
    deadline = time.time() + args.minutos * 60
    config = json.load(open(args.config))
    since = int(config.get("contratosDesde", today.year - 1))
    towns = [{"ine": args.propio[0], "nif": args.propio[1], "nombre": args.propio[2]}] + config["municipios"]
    nifs = {t["nif"].upper(): t["ine"] for t in towns}
    try:
        data = json.load(open(args.out))
    except FileNotFoundError:
        data = {}
    leidos = data.get("leidos", {})
    store = {ds: {c["id"]: c for c in data.get(KEYS[ds], [])} for ds in DATASETS}
    # A town added to municipios.json since a period was read: read that period again.
    known = set(data.get("municipios", {}))
    if not set(nifs.values()) <= known:
        print("vecinos nuevos: se vuelven a leer todos los periodos", file=sys.stderr)
        leidos = {}

    # The Plataforma unreachable (connection timeouts, 2026-12-16): what was read up to then is
    # still written, the missing periods stay pending, and the run fails so it shows. Running out
    # of the time budget (--minutos) is not that: it is how a long backlog progresses by design,
    # so the script stops, writes what was read, and exits cleanly for the workflow to commit it
    # (2026-12-17, run 50018245617: the run went red merely because the budget ran out mid-download).
    failed = None
    stopped = False
    with tempfile.TemporaryDirectory() as tmp:
        for ds, url in DATASETS.items():
            if failed or stopped:
                break
            read = leidos.setdefault(ds, {})
            yearly = monthly = 0
            for p in periods(today, since):
                if covered(p, read):
                    continue
                if len(p) == 4:
                    if yearly >= args.max_anuales:
                        continue
                    yearly += 1
                else:
                    if monthly >= args.max_meses:
                        continue
                    monthly += 1
                path = os.path.join(tmp, f"{ds}-{p}.zip")
                t0 = time.time()
                try:
                    found = download(url.format(periodo=p.replace("-", "")), path, deadline=deadline)
                except OutOfTime as e:
                    print(f"se guarda lo leído, no es un fallo: {e}", file=sys.stderr)
                    stopped = True
                    break
                except RuntimeError as e:
                    failed = str(e)
                    break
                if not found:
                    # This month's file may not exist yet; a past one that is missing is reported.
                    print(f"{ds} {p}: no publicado", file=sys.stderr)
                    continue
                seen, kept = read_zip(path, nifs, store[ds], ds == "1143")
                os.remove(path)
                read[p] = {"leido": today.isoformat(), "final": today > period_end(p) + timedelta(days=3)}
                print(f"{ds} {p}: {seen} entradas, {kept} de estos municipios, {time.time() - t0:.0f}s", file=sys.stderr)

    since_iso = f"{since}-01-01"
    def keep(c):
        return (c["fecha"] or c["actualizado"] or "") >= since_iso

    result = {
        "fuente": "Plataforma de Contratación del Sector Público: conjuntos de datos 643 (licitaciones) y 1143 (contratos menores), Ministerio de Hacienda",
        "enlaceFuente": "https://www.hacienda.gob.es/es-ES/GobiernoAbierto/Datos%20Abiertos/Paginas/LicitacionesContratante.aspx",
        "generado": today.isoformat(),
        "desde": since,
        "propio": args.propio[0],
        "municipios": {t["ine"]: {"nombre": t["nombre"], "nif": t["nif"]} for t in towns},
        "leidos": leidos,
        "pendientes": {ds: [p for p in periods(today, since) if not covered(p, leidos.get(ds, {}))] for ds in DATASETS},
    }
    for ds, key in KEYS.items():
        result[key] = sorted((c for c in store[ds].values() if keep(c)), key=lambda c: (c["municipio"], c["fecha"] or "", c["id"]))
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=0)
        f.write("\n")
    counts = {key: {t: sum(1 for c in result[key] if c["municipio"] == t) for t in result["municipios"]} for key in KEYS.values()}
    print(json.dumps(counts, ensure_ascii=False), file=sys.stderr)
    if failed:
        sys.exit(failed)


if __name__ == "__main__":
    main()
