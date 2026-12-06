"""Debt and supplier payment times of one council, from the Ministry of Finance, into
instancias/<slug>/hacienda.json (read by src/hacienda.ts for /deuda-y-pagos).

- Deuda viva (outstanding debt at 31 December, thousands of euros): one spreadsheet of every
  council per year, linked from the Ministry's DeudaViva page.
- Periodo medio de pago a proveedores (PMP, days): two series files. Until March 2018 (RD
  635/2014) the count started 30 days after the invoice, so a negative figure meant paying
  early; from April 2018 (RD 1040/2017) it starts at the invoice. The old figures are given
  30 more days here, so the whole series reads the same way: the legal limit is 30 days.
  Small councils report each quarter; "Sin datos" is a quarter the council did not report.
- Peers: the median PMP of the comparison towns in presupuesto.json, each quarter.

Usage: python3 -I tools/hacienda/build.py <province code> <municipality code> <name> \
         instancias/<slug>/presupuesto.json instancias/<slug>/hacienda.json \
         [--vecinos instancias/<slug>/vecinos/municipios.json instancias/<slug>/vecinos/hacienda.json]
       e.g. 41 047 Gines instancias/gines/presupuesto.json instancias/gines/hacienda.json
  --vecinos: also the debt and payment times of the council and its neighbours (/vecinos), from
  the same files (each is downloaded once).
Needs: openpyxl, xlrd (for the older .xls files).
"""
import io
import json
import re
import statistics
import sys
import time
import unicodedata
import urllib.parse
import urllib.request
from datetime import date

PROV, MUNI, NAME, BUDGET, OUT = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5]
VECINOS = sys.argv[sys.argv.index("--vecinos") + 1 : sys.argv.index("--vecinos") + 3] if "--vecinos" in sys.argv else None
BASE = "https://www.hacienda.gob.es"
DEBT_PAGE = BASE + "/es-ES/Areas%20Tematicas/Administracion%20Electronica/OVEELL/Paginas/DeudaViva.aspx"
PMP_PAGE = BASE + "/es-es/cdi/paginas/periodomediopago/informacionaapps/pmpdelasaapp.aspx"
UA = "TransparenciaCiudadana/1.0 (datos abiertos)"


def get(url):
    req = urllib.request.Request(urllib.parse.quote(url, safe=":/%?=&"), headers={"User-Agent": UA})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read()
        except Exception:
            if attempt == 3:
                raise
            time.sleep(30 * (attempt + 1))


def norm(s):
    s = unicodedata.normalize("NFD", str(s or "")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"\s+", " ", s).strip()


def rows_of(data, filename):
    """Every row of every sheet, as lists of cell values."""
    if filename.lower().endswith(".xlsx"):
        import openpyxl
        wb = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        for ws in wb.worksheets:
            yield ws.title, [list(r) for r in ws.iter_rows(values_only=True)]
    else:
        import xlrd
        wb = xlrd.open_workbook(file_contents=data)
        for ws in wb.sheets():
            yield ws.name, [ws.row_values(i) for i in range(ws.nrows)]


def links(page, pattern):
    html = get(page).decode("utf-8", "replace")
    out = []
    for href in re.findall(r'href="([^"]+)"', html):
        if re.search(pattern, href, re.I):
            out.append(href if href.startswith("http") else BASE + href)
    return list(dict.fromkeys(out))


# ---------------------------------------------------------------------------
# Debt


def code(value, width):
    s = str(value).strip()
    if re.fullmatch(r"\d+(\.0)?", s):
        return s.split(".")[0].zfill(width)
    return s


def debt_in(rows, name=None, prov=None, muni=None):
    """Thousands of euros for the council: the first number after its name, on a row that also
    has its province code (41 / SEVILLA) and municipality code (047)."""
    name, prov, muni = name or NAME, prov or PROV, muni or MUNI
    for r in rows:
        cells = [c for c in r if c not in (None, "")]
        names = [i for i, c in enumerate(cells) if isinstance(c, str) and norm(c) == norm(name)]
        if not names:
            continue
        codes = {code(c, 3) for c in cells[: names[0]]} | {code(c, 2) for c in cells[: names[0]]}
        if muni not in codes or prov not in codes:
            continue
        for c in cells[names[0] + 1 :]:
            if isinstance(c, (int, float)):
                return float(c)
    return None


def debt(towns=None):
    """[{año, euros}] for the council; with towns ([(prov, muni, name)]), {name: that list} for
    each of them, from the same files."""
    many = towns is not None
    towns = towns or [(PROV, MUNI, NAME)]
    found = {t[2]: {} for t in towns}
    for url in links(DEBT_PAGE, r"ayuntamientos[^/]*\.xlsx?$"):
        plain = urllib.parse.unquote(url)
        year = re.search(r"/(20\d{2})/", plain) or re.search(r"ayuntamientos\D*(20\d{2})", plain, re.I)
        if not year:
            continue
        y = int(year.group(1))
        data = get(url)
        sheets = list(rows_of(data, url))
        for prov, muni, name in towns:
            value = None
            for _, rows in sheets:
                value = debt_in(rows, name, prov, muni)
                if value is not None:
                    break
            print("deuda", y, name, value, url.rsplit("/", 1)[-1], file=sys.stderr)
            if value is not None:
                found[name][y] = round(value * 1000)
    series = {name: [{"año": y, "euros": out[y]} for y in sorted(out)] for name, out in found.items()}
    return series if many else series[NAME]


# ---------------------------------------------------------------------------
# Supplier payment times


def quarter(label):
    """'2018 - T2' -> '2018-T2'; '2014 - 09' (the month a quarter ends) -> '2014-T3'."""
    m = re.match(r"\s*(20\d{2})\s*-\s*T\s*(\d)", str(label))
    if m:
        return f"{m.group(1)}-T{m.group(2)}"
    m = re.match(r"\s*(20\d{2})\s*-\s*(\d{2})\s*$", str(label))
    if m and int(m.group(2)) % 3 == 0:
        return f"{m.group(1)}-T{int(m.group(2)) // 3}"
    return None


# INE province codes and their names, as the Ministry's tables write them in either official
# language or with the article after the name ("Coruña (A)", "Balears (Illes)").
PROVINCES = {
    "01": "Araba/Álava", "02": "Albacete", "03": "Alicante/Alacant", "04": "Almería", "05": "Ávila",
    "06": "Badajoz", "07": "Balears (Illes)", "08": "Barcelona", "09": "Burgos", "10": "Cáceres",
    "11": "Cádiz", "12": "Castellón/Castelló", "13": "Ciudad Real", "14": "Córdoba", "15": "Coruña (A)",
    "16": "Cuenca", "17": "Girona", "18": "Granada", "19": "Guadalajara", "20": "Gipuzkoa",
    "21": "Huelva", "22": "Huesca", "23": "Jaén", "24": "León", "25": "Lleida", "26": "Rioja (La)",
    "27": "Lugo", "28": "Madrid", "29": "Málaga", "30": "Murcia", "31": "Navarra", "32": "Ourense",
    "33": "Asturias", "34": "Palencia", "35": "Palmas (Las)", "36": "Pontevedra", "37": "Salamanca",
    "38": "Santa Cruz de Tenerife", "39": "Cantabria", "40": "Segovia", "41": "Sevilla", "42": "Soria",
    "43": "Tarragona", "44": "Teruel", "45": "Toledo", "46": "Valencia/València", "47": "Valladolid",
    "48": "Bizkaia", "49": "Zamora", "50": "Zaragoza", "51": "Ceuta", "52": "Melilla",
}
if PROV not in PROVINCES:
    sys.exit(f"unknown province code {PROV!r}: two digits, e.g. 41 for Sevilla")


def province_names(name):
    """Every way a province can be written: 'Coruña (A)' -> {'coruna (a)', 'coruna', 'a coruna'};
    'Alicante/Alacant' -> also 'alicante' and 'alacant'."""
    out = {norm(name)}
    for part in name.split("/"):
        m = re.fullmatch(r"\s*(.*?)\s*\((.*)\)\s*", part)
        out |= {norm(part)} | ({norm(m.group(1)), norm(f"{m.group(2)} {m.group(1)}"), norm(f"{m.group(1)}, {m.group(2)}")} if m else set())
    return out


def pmp_table(rows, offset, prov=None):
    """{town name: {quarter: days or None}} for the province, from one 'Periodo Medio de Pago
    por Corporación Local' table."""
    prov = prov or PROV
    head = next((i for i, r in enumerate(rows) if r and str(r[0]).strip() == "Código"), None)
    if head is None:
        return {}
    hdr = rows[head]
    col_name = next(i for i, c in enumerate(hdr) if "CORPORACI" in str(c).upper())
    col_prov = next(i for i, c in enumerate(hdr) if str(c).strip().lower() == "provincia")
    periods = [(i, quarter(c)) for i, c in enumerate(hdr) if quarter(c)]
    # Only the council's province: two towns with the same name in different provinces (there
    # are many) must not be mixed up.
    names = province_names(PROVINCES[prov])
    out = {}
    for r in rows[head + 1 :]:
        if len(r) <= col_name or norm(r[col_prov] if col_prov < len(r) else "") not in names:
            continue
        series = {}
        for i, q in periods:
            v = r[i] if i < len(r) else None
            if isinstance(v, (int, float)):
                series[q] = round(float(v) + offset, 2)
            elif isinstance(v, str) and "sin datos" in v.lower():
                series[q] = None
        out[norm(r[col_name])] = series
    return out


def pmp(provs=None):
    """{province: {town name: {quarter: days}}} for the given provinces (default: the council's),
    or just the council's province's towns when none are given."""
    many = provs is not None
    provs = provs or [PROV]
    files = links(PMP_PAGE, r"/cdi/pmp/pmp[ -_%20]*series[^/]*\.xlsx$")
    by_prov = {p: {} for p in provs}
    for url in files:
        old = "635" in url
        data = get(url)
        for title, rows in rows_of(data, url):
            text = " ".join(str(c) for r in rows[:4] for c in r if c)
            if not re.search(r"Periodo Medio de Pago por Corporaci[oó]n Local", text, re.I):
                continue
            for p in provs:
                for town, series in pmp_table(rows, 30 if old else 0, p).items():
                    for q, v in series.items():
                        by_prov[p].setdefault(town, {}).setdefault(q, v)
            print("pmp", url.rsplit("/", 1)[-1], title, file=sys.stderr)
    return by_prov if many else by_prov[PROV]


def main():
    budget = json.load(open(BUDGET))
    peers = [norm(p) for p in budget["comparacion"]["municipios"]]
    # The neighbours (/vecinos): every town as (province, municipality, name), the council first.
    neighbours = None
    if VECINOS:
        config = json.load(open(VECINOS[0]))
        neighbours = [(PROV, MUNI, NAME)] + [(m["ine"][:2], m["ine"][2:], m["nombre"]) for m in config["municipios"]]
    by_prov = pmp(sorted({t[0] for t in neighbours})) if neighbours else {PROV: pmp()}
    towns = by_prov[PROV]
    if norm(NAME) not in towns:
        sys.exit(f"{NAME} is not in the payment-time tables of province {PROV} ({PROVINCES[PROV]}): check the codes and the spelling")
    own = towns.get(norm(NAME), {})
    quarters = sorted(set(own) | {q for p in peers for q in towns.get(p, {})})
    series = []
    for q in quarters:
        peer_values = [towns[p][q] for p in peers if towns.get(p, {}).get(q) is not None]
        series.append({
            "trimestre": q,
            "dias": own.get(q) if q in own else None,
            "comunicado": q in own and own[q] is not None,
            "mediana": round(statistics.median(peer_values), 2) if len(peer_values) >= 3 else None,
            "municipios": len(peer_values),
            "metodo": "RD 635/2014 (+30 días)" if q < "2018-T2" else "RD 1040/2017",
        })
    # Quarters before the council's first figure say nothing about it.
    first = next((i for i, s in enumerate(series) if s["trimestre"] in own), len(series))
    out = {
        "entidad": NAME,
        "generado": date.today().isoformat(),
        "fuente": "Ministerio de Hacienda: deuda viva de las entidades locales y periodo medio de pago a proveedores",
        "enlaces": {"deuda": DEBT_PAGE, "pmp": PMP_PAGE},
        "deuda": None,
        "pmp": series[first:],
        "comparacion": budget["comparacion"]["definicion"],
    }
    debts = debt(neighbours) if neighbours else {NAME: debt()}
    out["deuda"] = debts[NAME]
    with open(OUT, "w") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
        f.write("\n")
    if neighbours:
        vecinos = {
            "generado": date.today().isoformat(),
            "fuente": out["fuente"],
            "enlaces": out["enlaces"],
            "municipios": {},
        }
        for prov, muni, name in neighbours:
            quarters = by_prov[prov].get(norm(name))
            if quarters is None:
                print(f"vecinos: {name} no está en las tablas de periodo medio de pago de {PROVINCES[prov]}", file=sys.stderr)
            if not debts[name]:
                print(f"vecinos: {name} no está en los ficheros de deuda viva", file=sys.stderr)
            vecinos["municipios"][prov + muni] = {
                "nombre": name,
                "deuda": debts[name],
                "pmp": [{"trimestre": q, "dias": d} for q, d in sorted((quarters or {}).items())],
            }
        with open(VECINOS[1], "w") as f:
            json.dump(vecinos, f, ensure_ascii=False, indent=1)
            f.write("\n")
    print(f"{len(out['deuda'])} años de deuda, {len(out['pmp'])} trimestres de PMP", file=sys.stderr)


if __name__ == "__main__":
    main()
