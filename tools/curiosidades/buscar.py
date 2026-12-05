"""Curiosities: the details in what the council publishes that a neighbour would find striking
(sweets bought by emergency procedure, an antique Georgian desk in a furniture contract...).

A review list for a person, not a publication: every candidate carries the document's own words
and its link, and nothing is published until someone has read the original. No AI, no scores
beyond counting what the documents say.

Usage:
  python3 -I tools/curiosidades/buscar.py <out dir> [--sitio https://transparencia.gines.city]
         [--textos <texts.jsonl> --lista <lista.json>]...

Sources:
  - <sitio>/api/contratos, /api/junta, /api/entries (downloaded into <out dir> once; delete the
    files to download them again) and instancias/gines/contratos-mayores.json.
  - Optional full texts: a JSON-lines file of {id, text} (tools/contratos/texts.mjs and
    tools/contratos/ocr.py write them) with the lista.json of tools/sede/descargar.py that gave
    the PDFs, for the title and link. Repeat the pair for several folders.

Writes <out dir>/informe.md (grouped by theme, for reading) and <out dir>/candidatos.json.
Natural persons are never named: a contract awarded to one shows "persona física".
"""
import json, os, re, sys, unicodedata, urllib.request
from collections import Counter, defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

# Themes and the words that point at them, written without accents (text is normalised first).
# Each pattern is matched from a word start. Keep them specific: a long list of false positives
# is the cost of a reviewer's time.
THEMES = {
    "Dulces, comida y bebida": [
        r"golosin", r"caramel", r"chuche", r"bombon", r"chocolat", r"turron", r"mantecad", r"polvoron",
        r"roscon", r"dulces\b", r"jamon", r"(embutidos?|productos?|paleta|lomo) iberic", r"marisc", r"gamba", r"langost", r"catering",
        r"aperitiv", r"vino de honor", r"copa de vino", r"cerveza", r"refresc", r"bebidas\b", r"agape",
        r"almuerzo", r"desayuno", r"\bcena\b", r"\bcenas\b", r"menu\b", r"tarta", r"churro", r"paella",
        r"pescaito", r"helado", r"bocadillo", r"merienda", r"degustacion",
    ],
    "Lujo, mobiliario y decoración": [
        r"(mesa|mueble|silla|sillon|lampara|reloj|espejo|comoda|aparador|vitrina|arcon|piezas?)s? (de \w+ )?antigu(o|a|os|as)\b", r"antiguedades\b", r"roble\b", r"nogal\b", r"caoba", r"georgian",
        r"estilo (isabelino|ingles|imperio|clasico|georgiano|victoriano|colonial)", r"cuero", r"tapizad[oa]s? en piel",
        r"dorad[oa]", r"bronce", r"marmol", r"\blujo", r"lujos", r"premium", r"alfombra", r"tapiz\b",
        r"lampara de arana", r"\bretrato", r"escultura", r"\bbusto\b", r"estatua", r"orfebre", r"plata\b",
        r"(de|en|pan de) oro\b", r"vajilla", r"chimenea", r"reproduccion de", r"mar?moles", r"salon rojo", r"cuberteria", r"sillon", r"despacho de alcaldia",
        r"despacho del alcalde", r"mejora de calidad", r"aumento de calidad",
    ],
    "Regalos, premios y protocolo": [
        r"regalo", r"obsequi", r"protocolari", r"gastos de protocolo", r"homenaje", r"ramos? de flores", r"corona de flores", r"centros? de flores",
        r"cesta", r"lote navide", r"merchandising", r"camisetas", r"gorras", r"trofeo",
        r"medalla", r"insignia", r"placa conmemorativa", r"metopa", r"reina de las fiestas",
        r"cartel de feria", r"pregon",
    ],
    "Viajes y estancias": [
        r"hotel", r"alojamiento", r"\bviaje", r"avion", r"\bvuelo", r"\bave\b", r"excursion",
        r"crucero", r"dietas\b",
    ],
    "Espectáculo y fiesta": [
        r"fuegos artificiales", r"pirotecni", r"castillo hinchable", r"hinchables", r"toro mecanico",
        r"orquesta", r"\bdj\b", r"humorista", r"\bmago\b", r"payaso", r"animacion infantil", r"carroza",
        r"cabalgata", r"globos", r"confeti", r"photocall", r"alfombra roja", r"\bdrones?\b", r"espectaculo de luz",
        r"karaoke", r"nieve artificial", r"canon de nieve", r"pista de hielo", r"discoteca", r"(grupo|banda|concierto|espectaculo|show) tributo",
    ],
    "Animales": [
        r"caballo", r"\bburro", r"\bponis?\b", r"\bponys?\b", r"\bperros?\b", r"felina", r"palomas", r"halcon",
        r"cetreria", r"\bganso", r"\bpatos?\b", r"jabali", r"cotorra", r"\bratas?\b", r"mosquito",
    ],
    "Aparatos y vehículos": [
        r"iphone", r"\bipad", r"apple", r"macbook", r"smartwatch", r"tablet", r"todoterreno",
        r"\bsuv\b", r"berlina", r"patinete", r"vehiculo oficial", r"coche oficial", r"televisor", r"videoconsola",
        r"\bgafas de realidad", r"cafetera",
    ],
}
COMPILED = {t: [re.compile(p if p.startswith(r"\b") else r"(?<![a-zñ])" + p) for p in ps] for t, ps in THEMES.items()}


def norm(s):
    s = unicodedata.normalize("NFD", s or "")
    return "".join(c for c in s if unicodedata.category(c) != "Mn").lower()


def flat(s):
    return re.sub(r"\s+", " ", s or "").strip()


def hits(text, ignore=()):
    """{theme: [(start, end, word)]} on the normalised text (same length as the original).
    A match that is a word of one of the names in ignore is left out: in a full contract the
    supplier's name ("El Patio Antigüedades") repeats on every page and says nothing of what
    was bought."""
    n = norm(text)
    skip = {w for name in ignore for w in re.findall(r"[a-zñ]{3,}", norm(name))}
    out = defaultdict(list)
    for theme, pats in COMPILED.items():
        for p in pats:
            for m in p.finditer(n):
                if not any(w.startswith(m.group(0).strip()) or m.group(0).strip().startswith(w) for w in skip if len(w) > 4):
                    out[theme].append((m.start(), m.end(), m.group(0)))
    return out


DNI = re.compile(r"\b\d{1,2}\.?\d{3}\.?\d{3}\s?-?\s?[A-Za-z]\b|\b[XYZ]-?\d{7}-?[A-Z]\b")


def snippets(text, spans, width=110, most=3):
    """Quotes of the original text around each match, merged when they overlap."""
    spans = sorted(spans)
    windows = []
    for a, b, _ in spans:
        lo, hi = max(0, a - width), min(len(text), b + width)
        if windows and lo <= windows[-1][1]:
            windows[-1][1] = hi
        else:
            windows.append([lo, hi])
    quotes = []
    for lo, hi in windows[:most]:
        q = DNI.sub("[DNI]", flat(text[lo:hi]))
        quotes.append(("…" if lo else "") + q + ("…" if hi < len(text) else ""))
    return quotes


def fetch(sitio, name, out):
    path = os.path.join(out, f"api-{name}.json")
    if not os.path.exists(path):
        req = urllib.request.Request(f"{sitio}/api/{name}", headers={"User-Agent": "TransparenciaCiudadana/1.0 (curiosidades)"})
        with urllib.request.urlopen(req, timeout=120) as r, open(path, "wb") as f:
            f.write(r.read())
    return json.load(open(path, encoding="utf-8"))


def euros(n):
    return "" if n is None else f"{n:,.2f} €".replace(",", "X").replace(".", ",").replace("X", ".")


def company(c):
    if c.get("personaFisica"):
        return "persona física"
    return c.get("adjudicatario") or ""


def main(argv):
    if not argv or argv[0].startswith("-"):
        sys.exit(__doc__)
    out, sitio, textos = argv[0], "https://transparencia.gines.city", []
    i = 1
    while i < len(argv):
        if argv[i] == "--sitio":
            sitio = argv[i + 1].rstrip("/"); i += 2
        elif argv[i] == "--textos":
            textos.append([argv[i + 1], None]); i += 2
        elif argv[i] == "--lista":
            textos[-1][1] = argv[i + 1]; i += 2
        else:
            sys.exit(f"unknown option {argv[i]}")
    os.makedirs(out, exist_ok=True)

    candidates = []  # {fuente, id, fecha, titulo, enlace, importe, empresa, temas: {tema: [palabras]}, citas: [..]}

    def consider(fuente, id_, fecha, titulo, enlace, texto, importe=None, empresa="", extra=None, ignorar=()):
        found = hits(texto, ignorar)
        if not found:
            return
        spans = [s for v in found.values() for s in v]
        candidates.append({
            "fuente": fuente, "id": id_, "fecha": fecha, "titulo": flat(titulo), "enlace": enlace,
            "importe": importe, "empresa": empresa,
            "temas": {t: sorted({w.strip() for _, _, w in v}) for t, v in found.items()},
            "citas": snippets(texto, spans) if len(texto) > 400 else [],
            **(extra or {}),
        })

    # Minor contracts: the title is all a notice says.
    contratos = fetch(sitio, "contratos", out)
    for c in contratos:
        if c.get("duplicadoDe"):
            continue
        consider("Contrato menor", c["id"], c.get("fechaAdjudicacion") or c.get("fecha") or c.get("año"),
                 c["titulo"], c["url"], c["titulo"] + " · " + company(c), c.get("importeConIva") or c.get("importePublicado"), company(c),
                 {"tramitacion": c.get("tramitacionNormalizada")})

    # Junta de Gobierno: title and agreement of each item.
    for s in fetch(sitio, "junta", out):
        for p in s.get("puntos", []):
            # Licences name the activity ("venta de bebidas") and the applicant, not a council expense.
            if p.get("vacio") or p.get("encabezado") or p.get("categoria") in ("licencias", "urbanismo", "tramite"):
                continue
            texto = (p.get("titulo") or "") + "\n" + (p.get("acuerdo") or "")
            consider("Junta de Gobierno", f"{s['id']}#{p['numero']}", s.get("fecha"), p.get("titulo") or "",
                     f"{sitio}/junta-de-gobierno/{s['id']}", texto, p.get("importe"), ", ".join(p.get("empresas") or []))

    # Board notices: title and summary.
    for e in fetch(sitio, "entries", out):
        f = e.get("fechaPublicacion") or ""
        fecha = f"{f[6:10]}-{f[3:5]}-{f[0:2]}" if re.match(r"\d\d/\d\d/\d{4}", f) else f
        consider("Tablón", e["id"], fecha, e.get("titulo") or e.get("procedimiento") or "", e.get("link"),
                 (e.get("titulo") or "") + "\n" + (e.get("resumen") or ""))

    # Major contracts: the curated list, then their full text when given.
    mayores = json.load(open(os.path.join(ROOT, "instancias/gines/contratos-mayores.json"), encoding="utf-8"))["contratos"]
    by_id = {c["id"]: c for c in mayores}
    for c in mayores:
        consider("Contrato", c["id"], c.get("fecha"), c.get("objeto") or c["documento"], c["enlace"],
                 (c.get("objeto") or "") + "\n" + c["documento"] + "\n" + (c.get("nota") or ""), c.get("importeConIva"), company(c))

    suppliers = [c["adjudicatario"] for c in mayores if c.get("adjudicatario") and not c.get("personaFisica")]
    seen_text = set()
    for path, lista in textos:
        meta = {d["id"]: d for d in json.load(open(lista, encoding="utf-8"))} if lista else {}
        for line in open(path, encoding="utf-8"):
            r = json.loads(line)
            text = r.get("text") or ""
            if not text.strip() or r["id"] in seen_text:
                continue
            seen_text.add(r["id"])
            m, c = meta.get(r["id"], {}), by_id.get(r["id"], {})
            titulo = c.get("objeto") or m.get("titulo") or r["id"]
            enlace = c.get("enlace") or m.get("enlace") or ""
            consider("Texto completo", r["id"], c.get("fecha"), titulo, enlace, text, c.get("importeConIva"), company(c) if c else "",
                     {"ocr": bool(r.get("ocr"))}, [c["adjudicatario"]] if c else suppliers)

    # Signals that are about the numbers, not the words.
    señales = []
    for c in mayores:
        m = re.search(r"el (\d+(?:,\d+)?) ?% del precio", c.get("nota") or "")
        if m and 15 <= float(m.group(1).replace(",", ".")) < 20:
            señales.append({"tipo": "Modificado justo bajo el 20 %", "detalle": f"{m.group(1)} % del precio de adjudicación (el límite de una modificación no prevista es el 20 %, art. 205 LCSP)",
                            "titulo": c.get("objeto"), "enlace": c["enlace"], "fecha": c.get("fecha"), "importe": c.get("importeConIva"), "empresa": company(c)})
    for c in contratos:
        if c.get("tramitacionNormalizada") == "Emergencia" and not c.get("duplicadoDe"):
            señales.append({"tipo": "Contrato menor por emergencia", "detalle": "tramitación de emergencia" + (f", plazo {c['duracion']}" if c.get("duracion") else ""),
                            "titulo": c["titulo"], "enlace": c["url"], "fecha": c.get("fechaAdjudicacion") or c.get("fecha"),
                            "importe": c.get("importeConIva") or c.get("importePublicado"), "empresa": company(c)})

    # Words that appear in a single contract title: a cheap way to meet the unusual.
    words = Counter()
    for c in contratos:
        words.update(set(re.findall(r"[a-zñ]{7,}", norm(c["titulo"]))))
    raras = []
    for c in contratos:
        rare = sorted(w for w in set(re.findall(r"[a-zñ]{7,}", norm(c["titulo"]))) if words[w] == 1)
        if rare:
            raras.append({"palabras": rare, "titulo": c["titulo"], "enlace": c["url"], "fecha": c.get("fechaAdjudicacion") or c.get("fecha"), "empresa": company(c)})

    # A contract read in full replaces its line from the curated list.
    full = {c["id"]: c for c in candidates if c["fuente"] == "Texto completo"}
    for c in [c for c in candidates if c["fuente"] == "Contrato" and c["id"] in full]:
        for t, ws in c["temas"].items():
            full[c["id"]]["temas"][t] = sorted(set(full[c["id"]]["temas"].get(t, [])) | set(ws))
        candidates.remove(c)

    candidates.sort(key=lambda x: (x["fecha"] or ""), reverse=True)
    json.dump({"candidatos": candidates, "senales": señales, "palabrasUnicas": raras}, open(os.path.join(out, "candidatos.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)

    md = ["# Curiosidades: candidatos para revisar", "",
          "Lista para leer a mano. Nada de esto está comprobado: cada línea enlaza el documento original, "
          "que es lo único que vale. Las palabras en *cursiva* son las que hicieron saltar la línea.", ""]
    by_theme = defaultdict(list)
    for c in candidates:
        for t in c["temas"]:
            by_theme[t].append(c)
    md.append("## Resumen")
    md += [f"- {t}: {len(by_theme[t])}" for t in THEMES]
    md += [f"- Señales en las cifras: {len(señales)}", f"- Títulos de contrato con una palabra única (en candidatos.json): {len(raras)}", ""]
    for t in THEMES:
        if not by_theme[t]:
            continue
        md += [f"## {t} ({len(by_theme[t])})", ""]
        for c in by_theme[t]:
            bits = [c["fecha"] or "s/f", c["fuente"], euros(c["importe"]), c["empresa"]]
            md.append(f"- **[{c['titulo'][:180]}]({c['enlace']})** · " + " · ".join(b for b in bits if b) + f" · *{', '.join(c['temas'][t])}*")
            md += [f"  > {q}" for q in c["citas"]]
        md.append("")
    md += [f"## Señales en las cifras ({len(señales)})", ""]
    for s in sorted(señales, key=lambda s: (s["tipo"], s["fecha"] or ""), reverse=True):
        bits = [s["fecha"] or "s/f", euros(s["importe"]), s["empresa"], s["detalle"]]
        md.append(f"- {s['tipo']}: **[{flat(s['titulo'])[:180]}]({s['enlace']})** · " + " · ".join(b for b in bits if b))
    md += ["", "Los títulos de contrato con una palabra que no sale en ningún otro están en candidatos.json (palabrasUnicas): "
           "muchos son nombres propios, pero ahí aparece lo inesperado."]
    open(os.path.join(out, "informe.md"), "w", encoding="utf-8").write("\n".join(md) + "\n")
    print(f"{len(candidates)} candidatos, {len(señales)} señales, {len(raras)} títulos con palabras únicas → {out}/informe.md")


if __name__ == "__main__":
    main(sys.argv[1:])
