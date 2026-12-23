"""tools/sede/anexos.py: staff, investments and debt from the documents filed with the budget.
Fixtures: the text of three archived documents (/archivo/presupuestos/<id>.pdf) as
pdftotext -layout reads them, the signatory's name replaced:

  anexo-deuda-2022.txt         8ee27afb-d203-4472-8ae2-6ca570da83d1 (ANEXO DEL ESTADO DE LA DEUDA 2022)
  anexo-inversiones-2021.txt   562860dc-ae3c-4b86-b4dd-9a6767ccaad1 (ANEXO DE INVERSIONES 2021)
  anexo-plantilla-2021.txt     40dd9f99-b674-4c74-be0c-b6011ff983c5 (PLANTILLA 2021)

Every figure below was checked against the document by hand; all match instancias/gines/anexos.json.

    npm run test:py
"""
import unittest

from pyload import functions

X = functions("tools/sede/anexos.py", "AMOUNT", "num", "clean", "plantilla", "inversiones", "stated_total", "DEBT_TYPES", "deuda")


def lines(name):
    return X["clean"](open(f"tests/fixtures/{name}.txt", encoding="utf-8").read())


class Deuda2022(unittest.TestCase):
    def test_each_type_and_the_total(self):
        d = X["deuda"](lines("anexo-deuda-2022"))
        self.assertEqual(d["prestamos"], {"inicio": 138864.79, "altas": 0.0, "cancelaciones": 133190.78, "fin": 5674.01})
        self.assertEqual(d["otros"], {"inicio": 3001823.19, "altas": 0.0, "cancelaciones": 426174.54, "fin": 2575648.65})
        self.assertEqual(d["tesoreria"]["fin"], 0.0)
        # The document's own TOTAL line: 3.140.687,98 · 0,00 · 559.365,32 · 2.581.322,66.
        self.assertEqual(d["total"], {"inicio": 3140687.98, "altas": 0.0, "cancelaciones": 559365.32, "fin": 2581322.66})
        # (4) = (1) + (2) − (3), for every type.
        for t in ("prestamos", "tesoreria", "fianzas", "otros", "total"):
            self.assertAlmostEqual(d[t]["inicio"] + d[t]["altas"] - d[t]["cancelaciones"], d[t]["fin"], places=2)


class Inversiones2021(unittest.TestCase):
    def test_rows_add_up_to_the_documents_total(self):
        rows = X["inversiones"](lines("anexo-inversiones-2021"))
        self.assertEqual(len(rows), 6)
        self.assertEqual(round(sum(r["importe"] for r in rows), 2), 179000.0)
        self.assertEqual(X["stated_total"](lines("anexo-inversiones-2021")), 179000.0)  # TOTAL FINAL 179.000,00 €
        first = rows[0]
        self.assertEqual((first["programa"], first["economica"], first["importe"]), ("153", "619", 46000.0))
        self.assertEqual(first["descripcion"], "Inversiones de reposición de infraestructuras")
        self.assertEqual(first["gestor"], "Concejal Delegado de Urbanismo")
        # "170Mejoras" / "61907 Mejoras en Parque…": the code on the line before the row.
        parque = [r for r in rows if r["economica"] == "61907"][0]
        self.assertEqual(parque["programa"], "170")
        self.assertEqual(parque["importe"], 30000.0)
        self.assertTrue(parque["descripcion"].startswith("Mejoras en Parque Concejala Dolores Camino"))


class Amounts(unittest.TestCase):
    def test_thousands_without_decimals_are_one_number(self):
        line = "  153 625 Mobiliario urbano            2022  2022  15.000 €  15.000 €   Concejal Delegado de Urbanismo"
        [row] = X["inversiones"]([line])
        self.assertEqual(row["importe"], 15000.0)
        self.assertEqual(row["descripcion"], "Mobiliario urbano")
        debt = ["Préstamos y créditos……  1.420.400  0  536.268,33  884.131,67", "Operaciones de tesorería…  0  0  0  0", "Fianzas y depósitos……  0  0  0  0", "Otros pasivos……  0  0  0  0"]
        self.assertEqual(X["deuda"](debt)["prestamos"], {"inicio": 1420400.0, "altas": 0.0, "cancelaciones": 536268.33, "fin": 884131.67})


class Plantilla2021(unittest.TestCase):
    def test_totals_as_the_document_states_them(self):
        p = X["plantilla"](lines("anexo-plantilla-2021"))
        self.assertEqual(p["funcionarios"], {"plazas": 34, "vacantes": 12})
        self.assertEqual(p["laboralesFijos"], {"plazas": 110, "vacantes": 18})
        self.assertEqual(p["laboralesTemporales"], {"plazas": 8, "vacantes": None})
        self.assertNotIn("eventuales", p)  # the 2021 plan has no section III

    def test_sections_without_numbers(self):
        # Since 2023: a title for each section and "TOTAL: 33 PLAZAS", permanent and temporary together.
        p = X["plantilla"](["   PLANTILLA PERSONAL FUNCIONARIO", "   TOTAL: 33 PLAZAS", "   PLANTILLA PERSONAL LABORAL", "   TOTAL 143 PLAZAS"])
        self.assertEqual(p, {"funcionarios": {"plazas": 33, "vacantes": None}, "laborales": {"plazas": 143, "vacantes": None}})


class SplitLabels(unittest.TestCase):
    def test_debt_table_of_2026(self):
        d = X["deuda"](["Préstamos y", "créditos……………  0,00  0  0  0,00", "Operaciones de", "tesorería……….  0  0  0  0", "Fianzas y", "depósitos……………..  0  0  0  0", "Otros", "pasivos…………………….  2.355.240,89  0,00  498.926,78  1.856.314,11"])
        self.assertEqual(d["total"], {"inicio": 2355240.89, "altas": 0.0, "cancelaciones": 498926.78, "fin": 1856314.11})


if __name__ == "__main__":
    unittest.main()
