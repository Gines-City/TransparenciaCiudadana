"""The companies the council owns (sociedades mercantiles municipales), into
instancias/<slug>/sociedades.json (read by src/sociedades.ts for /sociedades-municipales).
Monthly in .github/workflows/hacienda.yml.

- Which companies, since when and how much of each the council owns: Ministry of Finance,
  Inventario de Entes del Sector Público Local (the public "consulta anónima" of BDGEL).
- Whether each year's accounts were filed: the council's Cuenta General on rendiciondecuentas.es
  lists its companies with their own status (a wholly-owned company's accounts are part of the
  council's Cuenta General, art. 209 TRLRHL).
- For filed years, the balance sheet and the profit and loss account, read from the portal's
  viewer (the tables a visitor sees). Each statement also gives the previous year, which fills
  years whose own accounts were not filed.
- Grants each company received, from the Base de Datos Nacional de Subvenciones (by tax id).
  BDNS only shows an award for four years: awards already in the file are kept, marked with
  the day they stopped being listed.

Usage: python3 -I tools/sociedades/build.py <rendiciondecuentas idEntidad> <province code> <municipality code> <out.json>
       e.g. 6098 41 047 instancias/gines/sociedades.json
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

ID, PROV, MUNI, OUT = sys.argv[1:5]
RC = "https://www.rendiciondecuentas.es"
CUENTAS = RC + "/es/consultadeentidadesycuentas/buscarCuentas"
VIEWER = RC + "/VisualizadorPortalCiudadano"
BDNS = "https://www.infosubvenciones.es/bdnstrans/api"
INV = "https://serviciostelematicosext.hacienda.gob.es/sgcief/InventarioBDGEL"
FIRST_YEAR = 2012
UA = "Mozilla/5.0 (compatible; TransparenciaCiudadana/1.0; datos abiertos)"


def opener():
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))


def fetch(op, url, data=None, json_body=None):
    if json_body is not None:
        body, ctype = json_body.encode(), "application/json"
    elif data is not None:
        body, ctype = urllib.parse.urlencode(data).encode(), "application/x-www-form-urlencoded"
    else:
        body, ctype = None, None
    headers = {"User-Agent": UA, **({"Content-Type": ctype} if ctype else {})}
    for attempt in range(3):
        try:
            with op.open(urllib.request.Request(url, data=body, headers=headers), timeout=180) as r:
                return r.read().decode(r.headers.get_content_charset() or "utf-8", "replace")
        except Exception:
            if attempt == 2:
                raise
            time.sleep(10 * (attempt + 1))


def text(fragment):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", fragment))).strip()


def key(name):
    """'CENTRO ESPECIAL DE EMPLEO GINES-INTEGRA S.L.' and 'Centro Especial de Empleo Gines Integra S.L.' match."""
    return re.sub(r"[^a-z0-9]", "", name.lower())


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


def day(iso):
    d = (iso or "")[:10]
    return None if not d or d.startswith(("0001", "9999")) else d


# ---------------------------------------------------------------------------
# Hacienda's inventory: the companies, their tax id, founding date and owners


def inventory():
    op = opener()
    fetch(op, f"{INV}/Home/AccesoAnonimoInventario")
    listing = fetch(op, f"{INV}/ListadoEntes?codigo={PROV}")
    prov_id = re.search(r"idProvincia:\s*(\d+)", listing).group(1)
    councils = json.loads(fetch(op, f"{INV}/ListadoEntes/FilterByTypeEnte", {"idProvincia": prov_id, "idTipoEntidadDependiente": 1}))
    council = next(c for c in councils if c["corporacion"] == MUNI)
    page = fetch(op, f"{INV}/Ente/Index/{council['idEnte']}")
    out = []
    for ente_id in dict.fromkeys(re.findall(r'href="/sgcief/InventarioBDGEL/Ente/Index/(\d+)"', page)):
        if int(ente_id) == council["idEnte"]:
            continue
        p = fetch(op, f"{INV}/Ente/Index/{ente_id}")
        m = re.search(r'JSON\.stringify\((\{"idEnte".*?\})\),', p)
        if not m:
            continue
        ente = json.loads(m.group(1))
        # Only what the council itself controls (not federations it belongs to), and only companies.
        if ente.get("entePadreId") != council["idEnte"] or not ente.get("esEmpresa"):
            continue
        fetch(op, f"{INV}/HistoricoParticipes/HistoricoParticipesIndex", json_body=m.group(1))
        owners = json.loads(fetch(op, f"{INV}/HistoricoParticipes/GetListHistParticipes", {"enteId": ente_id, "getAll": "true"})).get("listParticipes") or []
        out.append({
            "nombre": re.sub(r"\s+", " ", ente["nombreCorporacion"]).strip(),
            "nif": (ente.get("ciF_Codigo") or "").strip() or None,
            "codigo": ente.get("codigoBDGEL"),
            "tipo": ente.get("tipoOrganismoPrincipalODependiente_Nombre") or "Sociedad mercantil",
            "constitucion": day(ente.get("fechaConstitucion")),
            "disolucion": day(ente.get("fechaDisolucion")),
            "socios": [
                {"nombre": re.sub(r"\s+", " ", o["nombreCorporacion"]).strip(), "porcentaje": o["porcentaje"], "desde": day(o.get("altaDesde")), "hasta": day(o.get("bajaDesde"))}
                for o in owners
            ],
            "inventario": f"{INV}/Ente/Index/{ente_id}",
        })
        time.sleep(1)
    return out


# ---------------------------------------------------------------------------
# rendiciondecuentas.es: each year's status, and the statements of filed years


def council_year(year):
    """{name key: (name, status, link params or None)} for the companies on the council's page
    of that year; None if the council's own account for the year was not filed."""
    try:
        page = fetch(opener(), f"{CUENTAS}/consultarCuenta.html?idEntidad={ID}&ejercicio={year}")
    except Exception as e:  # the portal answers some unfiled years with an error page
        print(year, "página del año:", e, file=sys.stderr)
        return None
    block = re.search(r"Entidades Dependientes([\s\S]*?)Leyenda", page)
    if not block:
        return None
    out = {}
    for name, cell in re.findall(r"<td>\s*([^<]+?)\s*</td>\s*<td[^>]*>([\s\S]*?)</td>", block.group(1)):
        status = re.search(r'alt="Cuenta ([^"]+)"', cell)
        link = re.search(r'consultarCuenta\.html\?([^"]+)"', cell)
        params = dict(urllib.parse.parse_qsl(html.unescape(link.group(1)))) if link else None
        out[key(name)] = (text(name), status.group(1) if status else "no rendida", params)
    return out


def rows(page):
    out = []
    for tr in re.findall(r"<tr[\s\S]*?</tr>", page):
        cells = [text(c) for c in re.findall(r"<t[dh][^>]*>([\s\S]*?)</t[dh]>", tr)]
        if cells and cells[0]:
            out.append(cells)
    return out


def statements(params):
    op = opener()
    viewer = fetch(op, f"{CUENTAS}/consultarCuenta.html", {"option": "ea", "nombreEntidad": "x", **params})
    out = {}
    for estado in ("BalanceSM", "PYGSM"):
        link = re.search(r'ServletDatosEstados\?[^"]*estado=' + estado + r'&[^"]*', viewer)
        if link:
            out[estado] = rows(fetch(op, f"{VIEWER}/{html.unescape(link.group(0))}"))
            time.sleep(1)
    return out


def cols(table, pattern, nth=0):
    """[this year, previous year] of the nth row whose label matches (label | note | now | before)."""
    hits = [r for r in table if re.search(pattern, r[0], re.I)]
    if len(hits) <= nth:
        return [None, None]
    r = hits[nth]
    return [number(r[2]) if len(r) > 2 else None, number(r[3]) if len(r) > 3 else None]


# The full model (PYM) numbers balance-sheet lines "1." under "I. Fondos propios"; the abridged
# one (ABR) uses roman numerals: the patterns accept both.
FIGURES = {
    # Balance sheet
    "activoTotal": ("BalanceSM", r"Total Activo"),
    "pasivoTotal": ("BalanceSM", r"Total Patrimonio Neto y Pasivo"),
    "efectivo": ("BalanceSM", r"^[IVX]+\. Efectivo"),
    "patrimonioNeto": ("BalanceSM", r"^A\. Patrimonio neto"),
    "capital": ("BalanceSM", r"^(?:1|I)\. Capital$"),
    "resultadosAnteriores": ("BalanceSM", r"^(?:\d+|[IVX]+)\. Resultados de ejercicios anteriores"),
    "aportacionesSocios": ("BalanceSM", r"^(?:\d+|[IVX]+)\. Otras aportaciones de socios"),
    "subvencionesCapital": ("BalanceSM", r"^(?:III|A-3)\. Subvenciones, donaciones"),
    "pasivoNoCorriente": ("BalanceSM", r"^B\. Pasivo no corriente"),
    "pasivoCorriente": ("BalanceSM", r"^C\. Pasivo corriente"),
    "deudasLargoPlazo": ("BalanceSM", r"^[IVX]+\. Deudas a largo plazo"),
    "deudasCortoPlazo": ("BalanceSM", r"^[IVX]+\. Deudas a corto plazo"),
    "deudasGrupoCorto": ("BalanceSM", r"^[IVX]+\. Deudas con empresas del grupo y asociadas a corto"),
    "acreedoresComerciales": ("BalanceSM", r"^[IVX]+\. Acreedores comerciales y otras"),
    # Profit and loss
    "cifraNegocios": ("PYGSM", r"^1\. Importe neto de la cifra de negocios"),
    "otrosIngresos": ("PYGSM", r"^5\. Otros ingresos de explotaci"),
    "aprovisionamientos": ("PYGSM", r"^4\. Aprovisionamientos"),
    "gastosPersonal": ("PYGSM", r"^6\. Gastos de personal"),
    "otrosGastos": ("PYGSM", r"^7\. Otros gastos de explotaci"),
    "resultadoExplotacion": ("PYGSM", r"RESULTADO DE EXPLOTACI"),
    "resultado": ("PYGSM", r"RESULTADO DEL EJERCICIO"),
}


def figures(st):
    """{name: [this year, previous year]}."""
    f = {name: cols(st.get(table, []), pattern) for name, (table, pattern) in FIGURES.items()}
    # Bank debt is a line under both long- and short-term debts.
    bank = [cols(st.get("BalanceSM", []), r"^1\. Deudas con entidades de cr[ée]ditos?", n) for n in (0, 1)]
    f["deudasBancos"] = [None if all(b[i] is None for b in bank) else round(sum(b[i] or 0 for b in bank), 2) for i in (0, 1)]
    return f


def checks(c):
    """Whether the figures are worth showing and whether the balance sheet adds up, as filed."""
    if not c:
        return {}
    if not any(abs(v) >= 1 for v in c.values()):
        return {"vacia": True}  # an account sent with every figure at zero
    a, pn, nc, cu = (c.get(k) for k in ("activoTotal", "patrimonioNeto", "pasivoNoCorriente", "pasivoCorriente"))
    out = {}
    if None not in (a, pn, nc, cu) and abs(a - (pn + nc + cu)) > 1:
        # Assets do not equal equity plus liabilities: the account as filed has an error.
        out["descuadre"] = round(a - (pn + nc + cu), 2)
    return out


def search_terms(name, nif):
    """What identifies the company in minutes: its tax id and its name without the legal form
    (folded: lowercase letters and digits only), e.g. 'ginesintegra', 'sodegines'."""
    core = re.sub(r"(?i)centro especial de empleo|sociedad limitada|\bs\.?\s?l\.?u?\.?$|\bs\.?\s?a\.?$", "", name.strip().rstrip(",. "))
    core = re.sub(r"(?i)[,\s]+s\.?\s?l\.?u?\.?$", "", core)
    return [t for t in (nif, key(core)) if t]


def grants(nif, previous):
    """Awards to one tax id, newest first, merged with the ones already in the file."""
    found, page = [], 0
    while True:
        d = json.loads(fetch(opener(), f"{BDNS}/concesiones/busqueda?vpd=GE&nifCif={nif}&page={page}&pageSize=50"))
        found += d.get("content", [])
        time.sleep(1.2)
        if d.get("last", True) or not d.get("content"):
            break
        page += 1
    out = {}
    for g in found:
        out[g["codConcesion"]] = {
            "codigo": g["codConcesion"],
            "fecha": g["fechaConcesion"],
            "importe": g["importe"],
            "concedente": g.get("nivel3") or g.get("nivel2"),
            "administracion": g.get("nivel2") if g.get("nivel1") == "AUTONOMICA" else g.get("nivel1"),
            "convocatoria": re.sub(r"\s+", " ", g.get("convocatoria") or "").strip(),
            "numeroConvocatoria": g.get("numeroConvocatoria"),
            "bases": g.get("urlBR"),
        }
    for g in previous:
        if g["codigo"] not in out:
            out[g["codigo"]] = {**g, "retiradaEn": g.get("retiradaEn") or date.today().isoformat()}
    return sorted(out.values(), key=lambda g: g["fecha"], reverse=True)


def main():
    try:
        before = {c["nif"]: c for c in json.load(open(OUT))["sociedades"]}
    except Exception:
        before = {}
    companies = inventory()
    print(len(companies), "sociedades en el inventario:", [c["nombre"] for c in companies], file=sys.stderr)
    by_key = {key(c["nombre"]): c for c in companies}
    for c in companies:
        c["años"], c["_figs"] = {}, {}
    last = date.today().year - 1
    for y in range(FIRST_YEAR, last + 1):
        listed = council_year(y)
        if listed is None and y == last:
            break  # this year's accounts are not due yet
        for c in companies:
            entry = (listed or {}).get(key(c["nombre"]))
            if listed is None:
                estado = "no rendida (tampoco la cuenta del Ayuntamiento)"
            elif entry is None:
                # Not on the council's page: before it was founded, after it was dissolved, or missing.
                founded = c["constitucion"] and int(c["constitucion"][:4]) > y
                if founded:
                    continue
                estado = "no figura en la cuenta del Ayuntamiento"
            else:
                estado = "rendida" if entry[1] == "rendida" and entry[2] else entry[1]
            c["años"][y] = {"año": y, "estado": estado, "cifras": {}, "fuenteCifras": None}
            if entry and entry[2] and estado == "rendida":
                try:
                    c["_figs"][y] = figures(statements(entry[2]))
                except Exception as e:  # one year that fails must not stop the rest
                    print(c["nombre"], y, "error:", e, file=sys.stderr)
                print(c["nombre"], y, estado, sum(1 for v in c["_figs"].get(y, {}).values() if v[0] is not None), "cifras", file=sys.stderr)
        time.sleep(1)
    for c in companies:
        figs = c.pop("_figs")
        for y, rec in c["años"].items():
            own = {k: v[0] for k, v in figs.get(y, {}).items() if v[0] is not None}
            if own:
                rec.update(checks(own))
                rec["cifras"] = {} if rec.get("vacia") else own
                rec["fuenteCifras"] = None if rec.get("vacia") else f"cuenta de {y}"
                continue
            # The previous-year column of the next filed account, if it was really filled in
            # (some files leave it at zero).
            nxt = figs.get(y + 1, {})
            if nxt.get("activoTotal", [None, None])[1]:
                rec["cifras"] = {k: v[1] for k, v in nxt.items() if v[1] is not None}
                rec.update(checks(rec["cifras"]))
                rec["fuenteCifras"] = f"cuenta de {y + 1} (columna del año anterior)"
        c["años"] = [c["años"][y] for y in sorted(c["años"])]
        c["busqueda"] = search_terms(c["nombre"], c["nif"])
        previous = before.get(c["nif"], {}).get("subvenciones", [])
        try:
            c["subvenciones"] = grants(c["nif"], previous) if c["nif"] else previous
        except Exception as e:  # BDNS down: keep what was there
            print(c["nombre"], "BDNS:", e, file=sys.stderr)
            c["subvenciones"] = previous
    out = {
        "generado": date.today().isoformat(),
        "fuente": "Ministerio de Hacienda (Inventario de Entes del Sector Público Local) y Plataforma de Rendición de Cuentas de las Entidades Locales",
        "enlaces": {"cuentas": f"{CUENTAS}/consultarCuentasEjercicios.html?idEntidad={ID}", "inventario": f"{INV}/Home/ConsultaInventario"},
        "sociedades": companies,
    }
    with open(OUT, "w") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print(f"{len(companies)} sociedades; " + "; ".join(f"{c['nombre']}: {sum(1 for a in c['años'] if a['cifras'])} años con cifras" for c in companies), file=sys.stderr)


if __name__ == "__main__":
    main()
