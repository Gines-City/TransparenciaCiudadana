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
         instancias/<slug>/presupuesto.json instancias/<slug>/hacienda.json
       e.g. 41 047 Gines instancias/gines/presupuesto.json instancias/gines/hacienda.json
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


def debt_in(rows):
    """Thousands of euros for the council: the first number after its name, on a row that also
    has its province code (41 / SEVILLA) and municipality code (047)."""
    for r in rows:
        cells = [c for c in r if c not in (None, "")]
        names = [i for i, c in enumerate(cells) if isinstance(c, str) and norm(c) == norm(NAME)]
        if not names:
            continue
        codes = {code(c, 3) for c in cells[: names[0]]} | {code(c, 2) for c in cells[: names[0]]}
        if MUNI not in codes or PROV not in codes:
            continue
        for c in cells[names[0] + 1 :]:
            if isinstance(c, (int, float)):
                return float(c)
    return None


def debt():
    out = {}
    for url in links(DEBT_PAGE, r"ayuntamientos[^/]*\.xlsx?$"):
        plain = urllib.parse.unquote(url)
        year = re.search(r"/(20\d{2})/", plain) or re.search(r"ayuntamientos\D*(20\d{2})", plain, re.I)
        if not year:
            continue
        y = int(year.group(1))
        data = get(url)
        value = None
        for _, rows in rows_of(data, url):
            value = debt_in(rows)
            if value is not None:
                break
        print("deuda", y, value, url.rsplit("/", 1)[-1], file=sys.stderr)
        if value is not None:
            out[y] = round(value * 1000)
    return [{"año": y, "euros": out[y]} for y in sorted(out)]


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


def pmp_table(rows, offset):
    """{town name: {quarter: days or None}} for the province, from one 'Periodo Medio de Pago
    por Corporación Local' table."""
    head = next((i for i, r in enumerate(rows) if r and str(r[0]).strip() == "Código"), None)
    if head is None:
        return {}
    hdr = rows[head]
    col_name = next(i for i, c in enumerate(hdr) if "CORPORACI" in str(c).upper())
    col_prov = next(i for i, c in enumerate(hdr) if str(c).strip().lower() == "provincia")
    periods = [(i, quarter(c)) for i, c in enumerate(hdr) if quarter(c)]
    # Only the council's province: two towns with the same name in different provinces (there
    # are many) must not be mixed up.
    names = province_names(PROVINCES[PROV])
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


def pmp():
    files = links(PMP_PAGE, r"/cdi/pmp/pmp[ -_%20]*series[^/]*\.xlsx$")
    towns = {}
    for url in files:
        old = "635" in url
        data = get(url)
        for title, rows in rows_of(data, url):
            text = " ".join(str(c) for r in rows[:4] for c in r if c)
            if not re.search(r"Periodo Medio de Pago por Corporaci[oó]n Local", text, re.I):
                continue
            for town, series in pmp_table(rows, 30 if old else 0).items():
                for q, v in series.items():
                    towns.setdefault(town, {}).setdefault(q, v)
            print("pmp", url.rsplit("/", 1)[-1], title, file=sys.stderr)
    return towns


def main():
    budget = json.load(open(BUDGET))
    peers = [norm(p) for p in budget["comparacion"]["municipios"]]
    towns = pmp()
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
        "deuda": debt(),
        "pmp": series[first:],
        "comparacion": budget["comparacion"]["definicion"],
    }
    with open(OUT, "w") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print(f"{len(out['deuda'])} años de deuda, {len(out['pmp'])} trimestres de PMP", file=sys.stderr)


if __name__ == "__main__":
    main()
