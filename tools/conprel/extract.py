"""Extract one municipality and its peer group from one CONPREL Access database.
Usage: extract.py <db.accdb> <year> <Liquidaciones|Presupuestos> <out.json> [<code> <min-max residents> [<neighbour codes>] [--sin-entidad]]
  code: the entity's CONPREL code (default 41047AA000, Gines); its first two digits are the province.
  Peers: main municipal entities (codbdgel ...AA000) of the same province with min-max residents
  (default 10000-20000). Uses the consolidated tables (*_cons).
  Neighbour codes (comma-separated CONPREL codes, e.g. 41017AA000,41093AA000): the towns the
  council compares itself with on /vecinos. Of each, only totals are kept ("vecinos"): residents,
  spending per policy (two digits) and on festivities (programme 338), and the economic
  chapters, read in the same pass so the database is not downloaded twice. "vecinosPedidos"
  records which codes were asked for, so a later neighbour makes the year be extracted again.
  --sin-entidad: the council did not report that year. Extract only the peers and neighbours
  ("entity" is null), for tools/conprel/liquidacion_pdf.py to add the council's own accounts."""
import json, sys, time
from collections import defaultdict
from access_parser import AccessParser

ONLY_PEERS = "--sin-entidad" in sys.argv
if ONLY_PEERS:
    sys.argv.remove("--sin-entidad")
db_path, year, kind, out = sys.argv[1], int(sys.argv[2]), sys.argv[3], sys.argv[4]
GINES = sys.argv[5] if len(sys.argv) > 5 else "41047AA000"
PEER_MIN, PEER_MAX = (map(float, sys.argv[6].split("-")) if len(sys.argv) > 6 else (10000, 20000))
VECINOS = [c for c in (sys.argv[7].split(",") if len(sys.argv) > 7 else []) if c.strip()]
PROVINCE = GINES[:2]
db = AccessParser(db_path)
t0 = time.time()

def strip(v):
    return v.strip() if isinstance(v, str) else v

UNREADABLE = []


def num(v):
    """An Access cell as a number. An empty cell is 0; anything else that is not a number is
    also counted as 0 but reported (stderr), never silently: a budget line would read as 0 €."""
    if v is None or (isinstance(v, str) and not v.strip()):
        return 0.0
    try:
        return float(v)
    except (TypeError, ValueError):
        UNREADABLE.append(v)
        if len(UNREADABLE) <= 20:
            print(f"warning: unreadable amount {v!r}, counted as 0", file=sys.stderr)
        return 0.0

def entity_table(inv):
    """{consolidated id: {code, name, pop}} from tb_inventario. The inventory has a row per body
    of each council (the council and its autonomous bodies), all with the consolidated id the
    data tables use: the council's own row (codente == codbdgel) gives the entity, named after
    the council (nombreppal). Reading every row let the last body's name win ("O. Aut. Local
    Espartinas"), and the peer group then left the council out. Databases without those
    columns are read as before."""
    has_own = "codente" in inv and "nombreppal" in inv
    out = {}
    for i in range(len(inv["id"])):
        k = inv["id"][i]
        own = has_own and strip(inv["codente"][i]) == strip(inv["codbdgel"][i])
        row = {"code": strip(inv["codbdgel"][i]), "name": strip(inv["nombreppal"][i] if own else inv["nombreente"][i]), "pop": num(inv["poblacion"][i])}
        # The council's own row wins; another body's row only stands in until it appears.
        if own or not has_own or k not in out:
            out[k] = row
    return out

inv = db.parse_table("tb_inventario")
entities = entity_table(inv)
gines_id = next((k for k, e in entities.items() if e["code"] == GINES), None)
if gines_id is None and not ONLY_PEERS:
    print(f"{GINES} not in this database ({year} {kind})", file=sys.stderr)
    sys.exit(3)
peers = {k for k, e in entities.items() if e["code"].startswith(PROVINCE) and e["code"].endswith("AA000") and not e["name"].lower().startswith(("o. aut", "o.aut", "organismo")) and PEER_MIN <= e["pop"] <= PEER_MAX and k != gines_id}
print(year, kind, "gines", entities.get(gines_id), "peers", len(peers), file=sys.stderr)
# Neighbours by code: councils only, not their autonomous bodies (entity_table).
by_code = {e["code"]: k for k, e in entities.items() if not e["name"].lower().startswith(("o. aut", "o.aut", "organismo"))}
vecinos = {by_code[c]: c for c in VECINOS if c in by_code}
for c in VECINOS:
    if c not in by_code:
        print(f"neighbour {c} not in this database ({year} {kind})", file=sys.stderr)
vec = {k: {"politicas": defaultdict(float), "fiestas": 0.0, "capitulos": defaultdict(lambda: defaultdict(float))} for k in vecinos}

tables = set(db.catalog.keys())
fun_name = "tb_funcional_cons" if "tb_funcional_cons" in tables else "tb_funcional"
eco_name = "tb_economica_cons" if "tb_economica_cons" in tables else "tb_economica"

result = {"year": year, "kind": kind, "entity": entities.get(gines_id), "peers": {"count": 0, "population": 0, "names": []}}

# Programme x chapter (spending): Gines rows, peer sums by programme group (3 digits) and area (1 digit).
fun = db.parse_table(fun_name)
amount_col = "importe" if "importe" in fun else next(c for c in fun if c.startswith("importe"))
g_fun, peer_fun, peer_ids_seen = [], defaultdict(float), set()
for i in range(len(fun["id"])):
    fid = fun["id"][i]
    if fid == gines_id:
        g_fun.append({"prog": strip(fun["cdfgr"][i]), "cap": strip(fun["cdcta"][i]), "importe": num(fun[amount_col][i])})
    if fid in vecinos:
        prog = strip(fun["cdfgr"][i])
        if len(prog) == 2:
            vec[fid]["politicas"][prog] += num(fun[amount_col][i])
        elif prog == "338":
            vec[fid]["fiestas"] += num(fun[amount_col][i])
    if fid in peers:
        peer_ids_seen.add(fid)
        prog = strip(fun["cdfgr"][i])
        if len(prog) == 3:  # programme group level only, avoid double counting across levels
            peer_fun[prog] += num(fun[amount_col][i])
del fun
print(fun_name, "gines rows", len(g_fun), f"{time.time()-t0:.0f}s", file=sys.stderr)

eco = db.parse_table(eco_name)
eco_cols = [c for c in eco if c.startswith("importe")]
g_eco, peer_eco = [], defaultdict(lambda: defaultdict(float))
for i in range(len(eco["id"])):
    eid = eco["id"][i]
    row = None
    if eid in vecinos:
        code = strip(eco["cdcta"][i])
        if len(code) == 1:
            for c in eco_cols:
                vec[eid]["capitulos"][f'{strip(eco["tipreig"][i])}{code}'][c] += num(eco[c][i])
    if eid == gines_id or eid in peers:
        code = strip(eco["cdcta"][i])
        row = {"tipo": strip(eco["tipreig"][i]), "cta": code, **{c: num(eco[c][i]) for c in eco_cols}}
    if eid == gines_id:
        g_eco.append(row)
    elif row and len(row["cta"]) == 1:  # chapters only for peers
        peer_ids_seen.add(eid)
        for c in eco_cols:
            peer_eco[f'{row["tipo"]}{row["cta"]}'][c] += row[c]
del eco
print(eco_name, "gines rows", len(g_eco), f"{time.time()-t0:.0f}s", file=sys.stderr)

if "tb_remanente" in tables:
    rem = db.parse_table("tb_remanente")
    result["remanente"] = [{"cta": strip(rem["cdrmte"][i]), "importe": num(rem["importe"][i])} for i in range(len(rem["id"])) if rem["id"][i] == gines_id]
    names = db.parse_table("tb_cuentasRemanente")
    cols = list(names.keys())
    result["remanenteCuentas"] = {strip(names[cols[0]][i]): strip(names[cols[-1]][i]) for i in range(len(names[cols[0]]))}

def accounts(name, key_cols):
    t = db.parse_table(name)
    cols = list(t.keys())
    return [{c: strip(t[c][i]) for c in cols} for i in range(len(t[cols[0]]))]

result["gines"] = {"funcional": g_fun, "economica": g_eco}
result["vecinosPedidos"] = VECINOS
result["vecinos"] = {
    code: {
        "name": entities[k]["name"],
        "pop": entities[k]["pop"],
        "politicas": {p: round(v, 2) for p, v in sorted(vec[k]["politicas"].items())},
        "fiestas": round(vec[k]["fiestas"], 2),
        "capitulos": {ch: {c: round(v, 2) for c, v in cols.items()} for ch, cols in sorted(vec[k]["capitulos"].items())},
    }
    for k, code in vecinos.items()
}
peers_used = sorted(peer_ids_seen)
result["peers"] = {
    "count": len(peers_used),
    "population": sum(entities[p]["pop"] for p in peers_used),
    "names": sorted(entities[p]["name"] for p in peers_used),
    "programas": dict(peer_fun),
    "capitulos": {k: dict(v) for k, v in peer_eco.items()},
}
prog_table = "tb_cuentasProgramas" if "tb_cuentasProgramas" in tables else "tb_cuentasFuncional"
result["cuentasProgramas"] = {r["cdfgr"]: r["nombre"] for r in accounts(prog_table, None)}
result["cuentasEconomica"] = {f'{r["tipreig"]}{r["cdcta"]}': r["nombre"] for r in accounts("tb_cuentasEconomica", None)}
if UNREADABLE:
    print(f"warning: {len(UNREADABLE)} unreadable amounts counted as 0", file=sys.stderr)
json.dump(result, open(out, "w"), ensure_ascii=False)
print(year, kind, "done", f"{time.time()-t0:.0f}s", file=sys.stderr)
