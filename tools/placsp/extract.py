"""Tenders of one contracting body from the Plataforma de Contratación del Sector Público (PLACSP).

The Ministry of Finance publishes every tender update in Spain as ATOM files (dataset 643,
"licitaciones publicadas en los perfiles del contratante", minor contracts excluded): yearly ZIPs
since 2012, monthly ZIPs of the current year, and a live feed of the latest updates, 500
entries per page, each page linking to the previous one. This keeps the entries of one body
(by DIR3 code or NIF), the latest version of each tender, and writes a small JSON file.

    # history, from the yearly ZIPs (downloaded beforehand: they are large and slow)
    python3 -I tools/placsp/extract.py instancias/gines/licitaciones.json --zip .placsp/2025.zip --zip .placsp/2026.zip
    # weekly: the live feed, from the newest page back to the last update already read
    python3 -I tools/placsp/extract.py instancias/gines/licitaciones.json --live

The body comes from the existing JSON ("organo": {"dir3", "nif"}) or --dir3/--nif. Natural
persons who win a tender are kept without their name (only that it was a natural person).
Each tender also keeps its processing ("tramitacion": Ordinaria, Urgente, Emergencia) and planned
duration ("duracion": {"valor", "unidad"} or {"inicio", "fin"}); tenders read before these fields
existed get them when their archive year is read again (licitaciones-historico.yml).
PLACSP's firewall rejects plain automated requests, so the live feed is read with browser-like
headers.
"""

import argparse
import io
import json
import re
import sys
import time
import urllib.request
import zipfile
import xml.etree.ElementTree as ET

LIVE = "https://contrataciondelsectorpublico.gob.es/sindicacion/sindicacion_643/licitacionesPerfilesContratanteCompleto3.atom"
HEADERS = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36",
    "Referer": "https://www.hacienda.gob.es/",
}
NS = {
    "a": "http://www.w3.org/2005/Atom",
    "at": "http://purl.org/atompub/tombstones/1.0",
    "cac": "urn:dgpe:names:draft:codice:schema:xsd:CommonAggregateComponents-2",
    "cbc": "urn:dgpe:names:draft:codice:schema:xsd:CommonBasicComponents-2",
    "cacx": "urn:dgpe:names:draft:codice-place-ext:schema:xsd:CommonAggregateComponents-2",
    "cbcx": "urn:dgpe:names:draft:codice-place-ext:schema:xsd:CommonBasicComponents-2",
}

ESTADOS = {"PRE": "Anuncio previo", "PUB": "En plazo", "EV": "Pendiente de adjudicación", "ADJ": "Adjudicada", "RES": "Resuelta", "ANUL": "Anulada"}
TIPOS = {"1": "Suministros", "2": "Servicios", "3": "Obras", "21": "Gestión de servicios públicos", "22": "Concesión de servicios", "31": "Concesión de obras públicas", "32": "Concesión de obras", "40": "Colaboración público-privada", "7": "Administrativo especial", "8": "Privado", "50": "Patrimonial", "999": "Otros"}
PROCEDIMIENTOS = {"1": "Abierto", "2": "Restringido", "3": "Negociado con publicidad", "4": "Negociado sin publicidad", "5": "Diálogo competitivo", "6": "Concurso de proyectos", "7": "Abierto simplificado", "8": "Basado en acuerdo marco", "9": "Abierto simplificado", "10": "Asociación para la innovación", "11": "Basado en sistema dinámico", "100": "Normas internas", "999": "Otros"}
# How the tender is processed (CODICE DiligenceTypeCode) and the units of its planned duration.
TRAMITACIONES = {"1": "Ordinaria", "2": "Urgente", "3": "Emergencia"}
UNIDADES = {"DAY": "días", "MON": "meses", "ANN": "años"}
RESULTADOS = {"1": "Adjudicado provisionalmente", "2": "Adjudicado definitivamente", "3": "Desierto", "4": "Desistimiento", "5": "Renuncia", "6": "Desierto provisionalmente", "7": "Desierto definitivamente", "8": "Adjudicado", "9": "Formalizado", "10": "Licitador mejor valorado: requerimiento de documentación", "11": "Licitador mejor valorado"}


def text(el, path):
    found = el.find(path, NS) if el is not None else None
    return found.text.strip() if found is not None and found.text else None


def amount(el, path):
    t = text(el, path)
    try:
        return round(float(t), 2) if t else None
    except ValueError:
        return None


LEGAL_FORM = re.compile(
    r"(\bS\.?\s?L\.?(\s?L\.?|\s?U\.?|\s?P\.?)?\b|\bS\.?\s?A\.?(\s?U\.?)?\b|\bS\.?\s?C\.?(\s?A\.?)?$|\bC\.?\s?B\.?$|\bS\.?\s?COOP|SOCIEDAD|LIMITADA|AN[OÓ]NIMA|ASOCIACI[OÓ]N|FUNDACI[OÓ]N|COOPERATIVA|FEDERACI[OÓ]N|\bCLUB\b|COMPA[ÑN][IÍ]A|SUCURSAL|\bAG\b|\bGMBH\b|\bUTE\b|\bAIE\b|\bSLP\b|\bSLU\b|\bSAU\b)",
    re.I,
)


def is_person(nif, name=None):
    # Spanish NIF of a natural person: digits + letter, or X/Y/Z (foreigners); companies start with a letter.
    if nif and re.match(r"^(?:\d|[XYZKLM]\d)", nif.upper()):
        return True
    # PLACSP masks some tax ids ("***1234**"): then only the name tells, and without a legal
    # form it is treated as a person, so a name is never published by mistake.
    return bool(nif) and "*" in nif and not LEGAL_FORM.search(name or "")


def parties(entry):
    ids = set()
    for p in entry.iterfind(".//cacx:LocatedContractingParty/cac:Party/cac:PartyIdentification/cbc:ID", NS):
        if p.text:
            ids.add(p.text.strip().upper())
    return ids


def duration(project):
    """The planned duration: an amount and unit ({"valor": 2, "unidad": "años"}) or dates."""
    period = project.find("cac:PlannedPeriod", NS) if project is not None else None
    if period is None:
        return None
    measure = period.find("cbc:DurationMeasure", NS)
    if measure is not None and (measure.text or "").strip():
        try:
            value = float(measure.text.strip())
        except ValueError:
            value = None
        unit = UNIDADES.get(measure.get("unitCode") or "")
        if value is not None and value > 0 and unit:
            return {"valor": int(value) if value.is_integer() else value, "unidad": unit}
    start, end = text(period, "cbc:StartDate"), text(period, "cbc:EndDate")
    return {"inicio": start, "fin": end} if start and end else None


def record(entry):
    status = entry.find("cacx:ContractFolderStatus", NS)
    project = status.find("cac:ProcurementProject", NS)
    process = status.find("cac:TenderingProcess", NS)
    deadline = process.find("cac:TenderSubmissionDeadlinePeriod", NS) if process is not None else None
    link = entry.find("a:link", NS)
    lots, lot_budgets = {}, {}
    for lot in status.iterfind("cac:ProcurementProjectLot", NS):
        lots[text(lot, "cbc:ID")] = text(lot, "cac:ProcurementProject/cbc:Name")
        # Each lot's own budget: an award is compared with it, not with the whole tender's.
        lot_budgets[text(lot, "cbc:ID")] = amount(lot, "cac:ProcurementProject/cac:BudgetAmount/cbc:TaxExclusiveAmount")
    resultados = []
    for r in status.iterfind("cac:TenderResult", NS):
        nif = text(r, "cac:WinningParty/cac:PartyIdentification/cbc:ID")
        person = is_person(nif, text(r, "cac:WinningParty/cac:PartyName/cbc:Name"))
        lot_id = text(r, "cac:AwardedTenderedProject/cbc:ProcurementProjectLotID")
        resultados.append({
            "lote": lot_id,
            "loteNombre": lots.get(lot_id) if lot_id else None,
            "presupuestoLote": lot_budgets.get(lot_id) if lot_id else None,
            "resultado": RESULTADOS.get(text(r, "cbc:ResultCode") or "", text(r, "cbc:ResultCode")),
            "fecha": text(r, "cbc:AwardDate"),
            "ofertas": int(text(r, "cbc:ReceivedTenderQuantity")) if (text(r, "cbc:ReceivedTenderQuantity") or "").isdigit() else None,
            "ofertaMenor": amount(r, "cbc:LowerTenderAmount"),
            "ofertaMayor": amount(r, "cbc:HigherTenderAmount"),
            "adjudicatario": None if person else text(r, "cac:WinningParty/cac:PartyName/cbc:Name"),
            "nif": None if person else nif,
            "personaFisica": person or None,
            "pyme": text(r, "cbc:SMEAwardedIndicator") == "true" if text(r, "cbc:SMEAwardedIndicator") else None,
            "importe": amount(r, "cac:AwardedTenderedProject/cac:LegalMonetaryTotal/cbc:TaxExclusiveAmount"),
            "importeConIva": amount(r, "cac:AwardedTenderedProject/cac:LegalMonetaryTotal/cbc:PayableAmount"),
        })
    end_date = text(deadline, "cbc:EndDate")
    end_time = text(deadline, "cbc:EndTime")
    code = text(status, "cbcx:ContractFolderStatusCode")
    return {
        "id": (text(entry, "a:id") or "").rsplit("/", 1)[-1],
        "expediente": text(status, "cbc:ContractFolderID"),
        "titulo": text(entry, "a:title") or text(project, "cbc:Name"),
        "estado": ESTADOS.get(code or "", code),
        "codigoEstado": code,
        "tipo": TIPOS.get(text(project, "cbc:TypeCode") or "", text(project, "cbc:TypeCode")),
        "procedimiento": PROCEDIMIENTOS.get(text(process, "cbc:ProcedureCode") or "", text(process, "cbc:ProcedureCode")),
        "tramitacion": TRAMITACIONES.get(text(process, "cbc:UrgencyCode") or "", text(process, "cbc:UrgencyCode")),
        "duracion": duration(project),
        "presupuesto": amount(project, "cac:BudgetAmount/cbc:TaxExclusiveAmount"),
        "presupuestoConIva": amount(project, "cac:BudgetAmount/cbc:TotalAmount"),
        "valorEstimado": amount(project, "cac:BudgetAmount/cbc:EstimatedOverallContractAmount"),
        "cpv": text(project, "cac:RequiredCommodityClassification/cbc:ItemClassificationCode"),
        "plazo": f"{end_date}T{end_time[:8]}" if end_date and end_time else end_date,
        "enlace": link.get("href") if link is not None else None,
        "resultados": resultados,
        "actualizado": text(entry, "a:updated"),
    }


def entries(stream, ids, out, stats):
    """Parse one ATOM document, keeping the body's entries; returns the oldest update seen."""
    oldest = None
    for _, el in ET.iterparse(stream, events=("end",)):
        if el.tag != f"{{{NS['a']}}}entry":
            continue
        stats["entries"] += 1
        updated = text(el, "a:updated")
        if updated and (oldest is None or updated < oldest):
            oldest = updated
        if parties(el) & ids:
            try:
                r = record(el)
                key = r["id"] or r["expediente"]
                # The same version read again replaces it too, so fields added to record() fill in.
                if key not in out or (r["actualizado"] or "") >= (out[key]["actualizado"] or ""):
                    out[key] = r
                stats["kept"] += 1
            except Exception as e:  # one malformed entry must not stop the run
                print("skipped entry:", e, file=sys.stderr)
        el.clear()
    return oldest


class OutOfTime(Exception):
    pass


def fetch(url, tries=3, deadline=float("inf"), attempt_seconds=600):
    """One page of the feed. The Plataforma sometimes stops answering or sends a few bytes at a
    time: a minute of silence or attempt_seconds in all ends an attempt, the deadline all of them."""
    for i in range(tries):
        limit = min(deadline, time.time() + attempt_seconds)
        try:
            data = bytearray()
            with urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=60) as r:
                while chunk := r.read1(1 << 16):
                    data += chunk
                    if time.time() > limit:
                        raise RuntimeError(f"too slow: {len(data) >> 10} KB")
            if data[:1] != b"<" or b"Request Rejected" in data[:400]:
                raise RuntimeError(f"not a feed: {bytes(data[:120])!r}")
            return bytes(data)
        except Exception as e:
            print(f"retry {i + 1} {url}: {e}", file=sys.stderr)
        pause = 10 * (i + 1)
        if time.time() + pause > deadline:
            raise OutOfTime(f"out of time for {url}")
        time.sleep(pause)
    raise RuntimeError(f"could not fetch {url}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("--zip", action="append", default=[])
    ap.add_argument("--live", action="store_true")
    ap.add_argument("--dir3")
    ap.add_argument("--nif")
    ap.add_argument("--max-pages", type=int, default=40)
    ap.add_argument("--minutos", type=float, default=float("inf"), help="give up reading the live feed after this long (nothing is written: the next run starts from the same place)")
    args = ap.parse_args()
    deadline = time.time() + args.minutos * 60

    try:
        with open(args.out, encoding="utf-8") as f:
            data = json.load(f)
    except FileNotFoundError:
        data = {}
    organo = data.get("organo", {})
    dir3 = args.dir3 or organo.get("dir3")
    nif = args.nif or organo.get("nif")
    ids = {x.upper() for x in (dir3, nif) if x}
    if not ids:
        sys.exit("needs --dir3/--nif or an existing file with organo")
    out = {(r["id"] or r["expediente"]): r for r in data.get("licitaciones", [])}
    stats = {"entries": 0, "kept": 0, "pages": 0}

    for path in args.zip:
        with zipfile.ZipFile(path) as z:
            for name in sorted(n for n in z.namelist() if n.endswith(".atom")):
                with z.open(name) as f:
                    entries(f, ids, out, stats)
                stats["pages"] += 1
        print(f"{path}: {stats}", file=sys.stderr)

    cursor = data.get("leidoHasta")
    if args.live:
        url = LIVE
        newest = None
        while url and stats["pages"] < args.max_pages:
            doc = fetch(url, deadline=deadline)
            stats["pages"] += 1
            oldest = entries(io.BytesIO(doc), ids, out, stats)
            if newest is None:
                m = re.search(rb"<updated>([^<]+)</updated>", doc)
                newest = m.group(1).decode() if m else None
            if cursor and oldest and oldest < cursor:
                break
            m = re.search(rb'<link href="([^"]+)" rel="next"', doc)
            url = m.group(1).decode() if m else None
        if newest:
            cursor = max(cursor or "", newest)
        print(f"live: {stats}", file=sys.stderr)

    licitaciones = sorted(out.values(), key=lambda r: (r["actualizado"] or ""), reverse=True)
    result = {
        "fuente": "Plataforma de Contratación del Sector Público, conjunto de datos 643 (licitaciones en perfiles del contratante, sin contratos menores), Ministerio de Hacienda",
        "enlaceFuente": "https://www.hacienda.gob.es/es-ES/GobiernoAbierto/Datos%20Abiertos/Paginas/LicitacionesContratante.aspx",
        "organo": {"dir3": dir3, "nif": nif},
        "leidoHasta": cursor,
        "licitaciones": licitaciones,
    }
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print(f"{len(licitaciones)} licitaciones -> {args.out}", file=sys.stderr)


if __name__ == "__main__":
    main()
