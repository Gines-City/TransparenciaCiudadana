"""The budget figures of the council and its neighbours (/vecinos), from the CONPREL extracts.

Usage: python3 -I tools/vecinos/presupuestos.py instancias/gines/conprel instancias/gines/vecinos/municipios.json \
         instancias/gines/vecinos/presupuestos.json

The extracts (tools/conprel/extract.py) hold the council in full and, when the neighbours' codes
were given, a summary of each neighbour ("vecinos"). The council is summarised here the same way,
from the same tables, so every town is measured alike:
  - poblacion: the residents the Ministry uses that year;
  - gastos / ingresos: economic chapters. Final accounts: obligaciones / derechos reconocidos;
    budgets: the initial budget;
  - politicas: spending per policy (two-digit programme code); fiestas: programme 338.
Only years from municipios.json "desde" are kept. A year where a town is missing (it did not
report, or the extract predates the neighbour) simply lacks that town.
"""
import glob
import json
import os
import sys
from collections import defaultdict
from datetime import date

SRC, CONFIG, OUT = sys.argv[1], sys.argv[2], sys.argv[3]


def rnd(x):
    return round(x, 2)


def own_summary(d, kind):
    """The council's rows, summarised like a neighbour's."""
    fun, eco = d["gines"]["funcional"], d["gines"]["economica"]
    politicas, fiestas = defaultdict(float), 0.0
    for r in fun:
        if len(r["prog"]) == 2:
            politicas[r["prog"]] += r["importe"]
        elif r["prog"] == "338":
            fiestas += r["importe"]
    capitulos = {f'{r["tipo"]}{r["cta"]}': {k: v for k, v in r.items() if k.startswith("importe")} for r in eco if len(r["cta"]) == 1}
    return {"name": d["entity"]["name"], "pop": d["entity"]["pop"], "politicas": politicas, "fiestas": fiestas, "capitulos": capitulos}


def town(s, kind):
    col = "importer" if kind == "Liquidaciones" else "importe"

    def amount(cols):
        # Budgets: one amount ("importe"); some years name it "imported".
        return cols.get(col, cols.get("imported", 0)) or 0

    chapters = s["capitulos"]
    return {
        "poblacion": int(s["pop"] or 0),
        "gastos": {k[1:]: rnd(amount(v)) for k, v in sorted(chapters.items()) if k[0] == "G" and amount(v)},
        "ingresos": {k[1:]: rnd(amount(v)) for k, v in sorted(chapters.items()) if k[0] == "I" and amount(v)},
        "politicas": {k: rnd(v) for k, v in sorted(s["politicas"].items()) if v},
        "fiestas": rnd(s["fiestas"]),
    }


def main():
    config = json.load(open(CONFIG))
    since = int(config.get("desde", 2018))
    wanted = {m["ine"]: m["nombre"] for m in config["municipios"]}
    own_code = None
    años = defaultdict(dict)
    for path in sorted(glob.glob(os.path.join(SRC, "*.json"))):
        d = json.load(open(path))
        kind, year = d["kind"], int(d["year"])
        if year < since:
            continue
        own_code = d["entity"]["code"][:5]
        section = {own_code: town(own_summary(d, kind), kind)}
        for code, s in (d.get("vecinos") or {}).items():
            if code[:5] in wanted:
                section[code[:5]] = town(s, kind)
        años[str(year)]["liquidacion" if kind == "Liquidaciones" else "presupuesto"] = section
    if own_code is None:
        sys.exit(f"no extracts in {SRC}")
    out = {
        "fuente": "Ministerio de Hacienda, CONPREL (presupuestos y liquidaciones de las entidades locales)",
        "enlace": "https://serviciostelematicosext.hacienda.gob.es/SGFAL/CONPREL/",
        "generado": date.today().isoformat(),
        "propio": own_code,
        "municipios": wanted,
        "años": {y: años[y] for y in sorted(años)},
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        json.dump(out, f, ensure_ascii=False, indent=1, sort_keys=True)
        f.write("\n")
    have = {y: sorted(len(v) for v in s.values()) for y, s in out["años"].items()}
    print("towns per year (liquidación, presupuesto):", have, file=sys.stderr)


if __name__ == "__main__":
    main()
