"""Build an instance's presupuesto.json from the per-year CONPREL extracts (tools/conprel/extract.py).

Usage: python3 -I tools/conprel/build.py <extracts dir> instancias/<slug>/presupuesto.json ["<peer group>"]
  peer group: how the comparison towns are described, default
  "Municipios de la provincia de Sevilla de 10.000 a 20.000 habitantes" (must match fetch_all.sh).

Amounts are euros. In the final accounts (Liquidaciones):
  - spending by programme ("funcional") is obligaciones reconocidas (committed spending);
  - by economic chapter: imported = créditos/previsiones definitivos (final budget),
    importer = obligaciones/derechos reconocidos, importel = pagos/recaudación líquida.
In the budgets (Presupuestos) every amount is the initial budget.
"""
import glob, json, os, re, sys
from collections import defaultdict
from datetime import date

src, out = sys.argv[1], sys.argv[2]
PEER_GROUP = sys.argv[3] if len(sys.argv) > 3 else "Municipios de la provincia de Sevilla de 10.000 a 20.000 habitantes"

# Years whose files were published as "datos avance" (provisional) at build time.
AVANCE = {("Liquidaciones", 2025), ("Presupuestos", 2026)}

SPEND_CHAPTERS = {
    "1": "Personal", "2": "Bienes corrientes y servicios", "3": "Intereses de la deuda",
    "4": "Transferencias corrientes", "5": "Fondo de contingencia", "6": "Inversiones",
    "7": "Transferencias de capital", "8": "Activos financieros", "9": "Devolución de deuda",
}
INCOME_CHAPTERS = {
    "1": "Impuestos directos (IBI, vehículos, plusvalía…)", "2": "Impuestos indirectos",
    "3": "Tasas, precios públicos y otros", "4": "Transferencias corrientes (Estado, Junta, Diputación)",
    "5": "Ingresos patrimoniales", "6": "Venta de inversiones reales", "7": "Transferencias de capital",
    "8": "Activos financieros", "9": "Préstamos recibidos",
}


def sentence(name):
    name = re.sub(r"\s+", " ", name or "").strip()
    if name.isupper():
        name = name.lower()
        name = name[0].upper() + name[1:]
    return name


def rnd(x):
    return round(x, 2)


data = {"fuente": "Ministerio de Hacienda, CONPREL (presupuestos y liquidaciones de las entidades locales)",
        "generado": date.today().isoformat(), "entidad": None, "años": {}, "programas": {}, "comparacion": None}
programas = {}
economic_names = {}

for path in sorted(glob.glob(os.path.join(src, "*.json"))):
    d = json.load(open(path))
    kind, year = d["kind"], d["year"]
    data["entidad"] = {"nombre": d["entity"]["name"], "codigo": d["entity"]["code"]}
    for code, name in d.get("cuentasProgramas", {}).items():
        code = code.strip()
        if code and len(code) <= 3:
            programas[code] = sentence(name)
    y = data["años"].setdefault(str(year), {"poblacion": d["entity"]["pop"]})

    fun = d["gines"]["funcional"]
    by_len = defaultdict(lambda: defaultdict(float))
    for r in fun:
        by_len[len(r["prog"])][r["prog"]] += r["importe"]
    inversion_por_politica = defaultdict(float)
    for r in fun:
        if len(r["prog"]) == 2 and r["cap"] == "6":
            inversion_por_politica[r["prog"]] += r["importe"]

    eco = d["gines"]["economica"]
    chapters = {f'{r["tipo"]}{r["cta"]}': r for r in eco if len(r["cta"]) == 1}

    peers = d["peers"]
    peer_pol = defaultdict(float)
    for code, amount in peers["programas"].items():
        peer_pol[code[:2]] += amount
    peer_pop = peers["population"] or 1

    # Festivities (programme 338): by spending chapter, and the comparison towns per resident.
    fiestas = defaultdict(float)
    for r in fun:
        if r["prog"] == "338":
            fiestas[r["cap"]] += r["importe"]

    section = {
        "estado": "avance" if (kind, year) in AVANCE else "definitivo",
        "fiestas": {
            "total": rnd(sum(fiestas.values())),
            "capitulos": {k: rnd(v) for k, v in sorted(fiestas.items())},
            "comparacionPorHabitante": rnd(peers["programas"].get("338", 0) / peer_pop),
        },
        "total": rnd(sum(by_len[1].values())),
        "areas": {k: rnd(v) for k, v in by_len[1].items()},
        "politicas": {k: rnd(v) for k, v in by_len[2].items()},
        "grupos": {k: rnd(v) for k, v in by_len[3].items()},
        "comparacion": {
            "municipios": peers["count"],
            # Which towns, that year: the group changes as towns grow, shrink or stop reporting.
            "nombres": peers["names"],
            "poblacion": peer_pop,
            "politicasPorHabitante": {k: rnd(v / peer_pop) for k, v in peer_pol.items()},
        },
    }
    pol_cap = defaultdict(lambda: defaultdict(float))
    for r in fun:
        if len(r["prog"]) == 2:
            pol_cap[r["prog"]][r["cap"]] += r["importe"]
    section["politicasCapitulos"] = {k: {c: rnd(v) for c, v in caps.items()} for k, caps in pol_cap.items()}
    # Detail for the explanations: income concepts (3 digits) and spending articles (2 digits).
    def detail(tipo, length, col):
        return {r["cta"]: rnd(r.get(col, r.get("importe", 0)) or 0) for r in eco if r["tipo"] == tipo and len(r["cta"]) == length}
    amount_col = "importer" if kind == "Liquidaciones" else "importe"
    section["ingresosConceptos"] = {k: v for k, v in detail("I", 3, amount_col).items() if v}
    section["gastosArticulos"] = {k: v for k, v in detail("G", 2, amount_col).items() if v}
    for code in list(section["ingresosConceptos"]):
        economic_names.setdefault("I" + code, d["cuentasEconomica"].get("I" + code, ""))
    for code in list(section["gastosArticulos"]):
        economic_names.setdefault("G" + code, d["cuentasEconomica"].get("G" + code, ""))
    if kind == "Liquidaciones":
        ss = next((r for r in eco if r["tipo"] == "G" and r["cta"] == "160"), None)
        section["seguridadSocial"] = rnd(ss["importer"]) if ss else None
        section["inversionPorPolitica"] = {k: rnd(v) for k, v in inversion_por_politica.items()}
        section["gastos"] = {
            c: {"definitivo": rnd(r["imported"]), "obligaciones": rnd(r["importer"]), "pagos": rnd(r["importel"])}
            for k, r in chapters.items() if k[0] == "G" for c in [k[1:]]
        }
        section["ingresos"] = {
            c: {"definitivo": rnd(r["imported"]), "derechos": rnd(r["importer"]), "recaudado": rnd(r["importel"])}
            for k, r in chapters.items() if k[0] == "I" for c in [k[1:]]
        }
        section["comparacion"]["gastosPorHabitante"] = {
            k[1:]: rnd(v.get("importer", 0) / peer_pop) for k, v in peers["capitulos"].items() if k[0] == "G"
        }
        section["comparacion"]["ingresosPorHabitante"] = {
            k[1:]: rnd(v.get("importer", 0) / peer_pop) for k, v in peers["capitulos"].items() if k[0] == "I"
        }
        rem = {r["cta"]: r["importe"] for r in d.get("remanente", [])}
        names = d.get("remanenteCuentas", {})
        section["remanente"] = [{"cuenta": k, "nombre": sentence(names.get(k, k)), "importe": rnd(v)} for k, v in sorted(rem.items())]
        # Accounts the Ministry does not have, read from the council's own (liquidacion_pdf.py).
        if d.get("origen"):
            section["origen"] = d["origen"]
        y["liquidacion"] = section
    else:
        amount = lambda r: r.get("importe", r.get("imported", 0))
        section["gastos"] = {k[1:]: rnd(amount(r)) for k, r in chapters.items() if k[0] == "G"}
        section["ingresos"] = {k[1:]: rnd(amount(r)) for k, r in chapters.items() if k[0] == "I"}
        y["presupuesto"] = section
    data["comparacion"] = {
        "definicion": f"{PEER_GROUP} con datos ese año",
        "municipios": peers["names"],
    }

# Years the entity is missing from a published database (it did not report, or the
# Ministry did not include it). Range: first year found to the latest of each kind.
years_found = sorted(int(y) for y in data["años"])
faltan = {"liquidaciones": [], "presupuestos": []}
for kind, key in (("liquidacion", "liquidaciones"), ("presupuesto", "presupuestos")):
    have = [int(y) for y, v in data["años"].items() if kind in v]
    if have:
        faltan[key] = [y for y in range(years_found[0], max(have) + 1) if y not in have]
data["faltan"] = faltan

data["programas"] = dict(sorted(programas.items()))
data["cuentasEconomicas"] = {k: sentence(v) for k, v in sorted(economic_names.items()) if v}
data["capitulosGasto"] = SPEND_CHAPTERS
data["capitulosIngreso"] = INCOME_CHAPTERS
os.makedirs(os.path.dirname(out), exist_ok=True)
json.dump(data, open(out, "w"), ensure_ascii=False, indent=1, sort_keys=True)
print("years", sorted(data["años"]), "size", os.path.getsize(out))
