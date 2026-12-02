"""The council's annual accounts (Cuenta General) as filed with the audit bodies on
rendiciondecuentas.es, into instancias/<slug>/cuentas.json (read by src/hacienda.ts for
/deuda-y-pagos). Monthly in .github/workflows/hacienda.yml.

For every year from 2012:
- whether the accounts were filed ("rendida") and the dates of each step (budget approved,
  final accounts approved by the Pleno, sent), from the public account page;
- for filed years, three statements read from the portal's viewer (the same tables a visitor
  sees): cash position (Remanente de Tesorería), balance sheet (debts and creditors) and budget
  result. Each statement also gives the previous year, which fills years whose own accounts
  were not filed (or whose file the viewer cannot show).

Usage: python3 -I tools/cuentas/build.py <idEntidad> <NIF> <CCAA id> <province code> <name> <out.json>
       e.g. 6098 P4104700B 1 41 Gines instancias/gines/cuentas.json
Only the standard library is needed.
"""
import html
import http.cookiejar
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import date

ID, NIF, CCAA, PROV, NAME, OUT = sys.argv[1:7]
BASE = "https://www.rendiciondecuentas.es"
CUENTAS = BASE + "/es/consultadeentidadesycuentas/buscarCuentas"
VIEWER = BASE + "/VisualizadorPortalCiudadano"
FIRST_YEAR = 2012
UA = "Mozilla/5.0 (compatible; TransparenciaCiudadana/1.0; datos abiertos)"


def opener():
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))


def fetch(op, url, data=None):
    body = urllib.parse.urlencode(data).encode() if data is not None else None
    req = urllib.request.Request(url, data=body, headers={"User-Agent": UA})
    for attempt in range(3):
        try:
            with op.open(req, timeout=180) as r:
                # The account pages are Latin-1, the viewer UTF-8: use what each one declares.
                return r.read().decode(r.headers.get_content_charset() or "utf-8", "replace")
        except Exception:
            if attempt == 2:
                raise
            time.sleep(10 * (attempt + 1))


def text(fragment):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", fragment))).strip()


def number(value):
    """A figure as the viewer prints it, in Spanish: "1.234.567,89", "-2.974.537,81", "0,00".
    Without a comma, dots in groups of three are thousands ("1.234" is 1234, not 1.234)."""
    v = (value or "").strip()
    if not v:
        return None
    if "," in v or re.fullmatch(r"-?\d{1,3}(?:\.\d{3})+", v):
        v = v.replace(".", "").replace(",", ".")
    try:
        return round(float(v), 2)
    except ValueError:
        return None


# ---------------------------------------------------------------------------
# Filing status and dates


def statuses():
    """{year: "rendida" | "no rendida" | "rendida no disponible"} from the history page and the
    search results (the last three years)."""
    out = {}
    page = fetch(opener(), f"{CUENTAS}/consultarCuentasEjercicios.html?idEntidad={ID}")
    table = next((t for t in re.findall(r"<table[\s\S]*?</table>", page) if "Ejercicio" in t), "")
    years = [int(y) for y in re.findall(r"Ejercicio\s*(?:<[^>]+>\s*)*(\d{4})", table)]
    cells = [c for c in re.findall(r"<td[^>]*>([\s\S]*?)</td>", table) if re.search(r'(?:title|alt)="Cuenta', c)]
    for y, c in zip(years, cells):
        out[y] = re.search(r'(?:title|alt)="(Cuenta[^"]+)"', c).group(1).replace("Cuenta ", "")
    search = fetch(opener(), f"{CUENTAS}/index.html", {"idComunidadAutonoma": CCAA, "idProvincia": PROV, "idTipoEntidad": "A", "denominacion": NAME, "submitFormBusquedaGeneral": "Buscar"})
    for y, title in re.findall(r'consultarCuenta\.html\?idEntidad=' + ID + r'&amp;ejercicio=(\d{4})"[\s\S]{0,400}?(?:title|alt)="(Cuenta[^"]+)"', search):
        out.setdefault(int(y), title.replace("Cuenta ", ""))
    # A year with an icon but no link in the history is shown with its title only.
    for y in re.findall(r'ejercicio=(\d{4})', search):
        out.setdefault(int(y), "rendida")
    return out


DATE_LABELS = {
    "presupuesto": r"aprobaci[óo]n definitiva del Presupuesto",
    "liquidacion": r"aprobaci[óo]n de liquidaci[óo]n del Presupuesto",
    "formacion": r"formaci[óo]n de la Cuenta General",
    "comision": r"Informe de la Comisi[óo]n Especial de Cuentas",
    "exposicion": r"inicio de la exposici[óo]n p[úu]blica",
    "presentacionPleno": r"presentaci[óo]n de la Cuenta General al Pleno",
    "aprobacion": r"aprobaci[óo]n de la Cuenta General",
    "envio": r"Fecha de env[íi]o",
}


def year_page(year):
    page = fetch(opener(), f"{CUENTAS}/consultarCuenta.html?idEntidad={ID}&ejercicio={year}")
    flat = text(page)
    dates = {}
    for key, label in DATE_LABELS.items():
        m = re.search(label + r"\s+(\d{2}/\d{2}/\d{4})", flat, re.I)
        if m:
            d, mo, y = m.group(1).split("/")
            dates[key] = f"{y}-{mo}-{d}"
    own = re.search(r'consultarCuenta\.html\?dd=true&amp;idEntidadPpal=' + ID + r'&amp;idEntidad=' + ID + r'&amp;idTipoEntidad=(\w)&amp;idModelo=(\d+)', page)
    dependientes = sorted({t for m in re.findall(r"Sociedades mercantiles([\s\S]*?)(?:Leyenda|</table>)", page) for x in re.findall(r"<(?:li|td|a)[^>]*>([^<]{3,})<", m) if (t := text(x))})
    return dates, (own.group(1), own.group(2)) if own else None, dependientes


# ---------------------------------------------------------------------------
# Statements, from the viewer


def rows(page):
    out = []
    for tr in re.findall(r"<tr[\s\S]*?</tr>", page):
        cells = [text(c) for c in re.findall(r"<t[dh][^>]*>([\s\S]*?)</t[dh]>", tr)]
        if cells and cells[0]:
            out.append(cells)
    return out


def statements(year, tipo, modelo):
    op = opener()
    viewer = fetch(op, f"{CUENTAS}/consultarCuenta.html", {
        "option": "ea", "nombreEntidad": f"Ayuntamiento {NAME}", "idTipoEntidad": tipo, "idModelo": modelo,
        "idEntidadPpal": ID, "idEntidad": ID, "ejercicio": year, "nifEntidad": NIF, "dd": "true",
    })
    out = {}
    for estado in ("RemanenteTesoreria", "Balance", "ResPpto"):
        link = re.search(r'ServletDatosEstados\?[^"]*estado=' + estado + r'&[^"]*', viewer)
        if not link:
            continue
        page = fetch(op, f"{VIEWER}/{html.unescape(link.group(0))}")
        out[estado] = rows(page)
        time.sleep(1)
    return out


def values(row):
    """The figures of a row: [this year, previous year] (or the one figure)."""
    return [number(c) for c in row[1:] if c and number(c) is not None]


def find(table, pattern):
    for r in table:
        if re.search(pattern, r[0], re.I):
            v = values(r)
            if v:
                return v
    return None


def section_sum(table, header, stop=r"^(?:[IVX]+\.|[A-E]\.|\(A)"):
    """Sum of the numbered rows under a section header (e.g. 'II. Deudas a largo plazo')."""
    total, inside, found = [0.0, 0.0], False, False
    for r in table:
        if re.search(header, r[0], re.I):
            inside, found = True, True
            v = values(r)
            if v:  # a header that carries its own total
                return v
            continue
        if inside and re.match(stop, r[0]):
            break
        if inside:
            v = values(r)
            for i, x in enumerate(v[:2]):
                total[i] += x
    return [round(x, 2) for x in total] if found else None


def figures(st):
    """{name: [this year, previous year]} for the figures shown on the page."""
    rt, bal, res = st.get("RemanenteTesoreria", []), st.get("Balance", []), st.get("ResPpto", [])
    f = {
        "fondosLiquidos": find(rt, r"Fondos l[íi]quidos"),
        "pendienteCobro": find(rt, r"^2\. \(\+\) Derechos pendientes de cobro"),
        "pendientePago": find(rt, r"^3\. \(-\) Obligaciones pendientes de pago"),
        "remanenteTotal": find(rt, r"Remanente de tesorer[íi]a total"),
        "dudosoCobro": find(rt, r"Saldos de dudoso cobro"),
        "excesoFinanciacion": find(rt, r"Exceso de financiaci[óo]n afectada"),
        "remanenteGastosGenerales": find(rt, r"Remanente de tesorer[íi]a para gastos generales"),
        "deudasLargoPlazo": section_sum(bal, r"^II\. Deudas a largo plazo"),
        "deudasCortoPlazo": section_sum(bal, r"^II\. Deudas a corto plazo"),
        "acreedoresCortoPlazo": section_sum(bal, r"^IV\. Acreedores y otras cuentas a pagar a corto plazo"),
        "activoTotal": find(bal, r"Total Activo"),
        "resultadoPresupuestario": None,
        "resultadoAjustado": None,
    }
    # Bank debt appears twice (long and short term): add both rows.
    bank = [values(r) for r in bal if re.search(r"Deudas con entidades de cr[ée]dito", r[0], re.I) and values(r)]
    f["deudasBancos"] = [round(sum(v[i] for v in bank if len(v) > i), 2) for i in (0, 1)] if bank else None
    total = next((r for r in res if re.search(r"RESULTADO PRESUPUESTARIO DEL EJERCICIO", r[0], re.I)), None)
    if total and values(total):
        f["resultadoPresupuestario"] = [values(total)[-1]]
    adjusted = next((r for r in res if re.search(r"RESULTADO PRESUPUESTARIO AJUSTADO", r[0], re.I)), None)
    if adjusted and values(adjusted):
        f["resultadoAjustado"] = [values(adjusted)[0]]
    return {k: v for k, v in f.items() if v}


def main():
    status = statuses()
    last = max(status) if status else date.today().year - 1
    years = {}
    for y in range(FIRST_YEAR, last + 1):
        try:
            dates, own, dependientes = year_page(y)
        except Exception as e:  # the portal answers some unfiled years with an error page
            print(y, "página del año:", e, file=sys.stderr)
            dates, own, dependientes = {}, None, []
        years[y] = {"año": y, "estado": status.get(y, "no rendida"), "fechas": dates, "dependientes": dependientes, "cifras": {}, "fuenteCifras": None}
        if own and years[y]["estado"] == "rendida":
            try:
                st = statements(y, *own)
            except Exception as e:  # one year that fails must not stop the rest
                print(y, "error:", e, file=sys.stderr)
                st = {}
            figs = figures(st)
            years[y]["_figs"] = figs
            print(y, years[y]["estado"], len(figs), "cifras", file=sys.stderr)
        time.sleep(1)
    # Each year's own figures; failing that, the "previous year" column of the next year's file.
    for y, rec in years.items():
        own = {k: v[0] for k, v in rec.get("_figs", {}).items() if v}
        if own:
            rec["cifras"], rec["fuenteCifras"] = own, f"cuenta de {y}"
        elif (y + 1) in years:
            nxt = {k: v[1] for k, v in years[y + 1].get("_figs", {}).items() if len(v) > 1}
            if nxt:
                rec["cifras"], rec["fuenteCifras"] = nxt, f"cuenta de {y + 1} (columna del año anterior)"
    for rec in years.values():
        rec.pop("_figs", None)
    out = {
        "entidad": NAME,
        "generado": date.today().isoformat(),
        "fuente": "Tribunal de Cuentas y órganos de control externo: Plataforma de Rendición de Cuentas de las Entidades Locales",
        "enlace": f"{CUENTAS}/consultarCuentasEjercicios.html?idEntidad={ID}",
        "años": [years[y] for y in sorted(years)],
    }
    with open(OUT, "w") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print(f"{len(years)} años; con cifras: {sum(1 for r in years.values() if r['cifras'])}", file=sys.stderr)


if __name__ == "__main__":
    main()
