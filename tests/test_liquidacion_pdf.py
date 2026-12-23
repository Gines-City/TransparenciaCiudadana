"""tools/conprel/liquidacion_pdf.py: the summaries of the 2021 statements, as pdftotext -layout
gives them (a few rows of each, figures as in the documents).

    npm run test:py
"""
import unittest

from pyload import functions

X = functions("tools/conprel/liquidacion_pdf.py", "AMOUNT", "HEADER", "num", "section", "programas", "economica", "check", "check_levels")


class Liquidacion2021(unittest.TestCase):
    def test_programmes_count_the_subtotal_once(self):
        rows, total = X["programas"]([
            "  231 /6      Asistencia social primaria      INVERSIONES REALES        889,17",
            "  231/6       Asistencia social primaria                                889,17",
            "  23/6        Servicios sociales y promoción social                     889,17",
            "                                              TOTAL:              10.824.549,76",
        ])
        self.assertEqual(rows, {("231", "6"): 889.17, ("23", "6"): 889.17})
        self.assertEqual(total, 10824549.76)

    def test_a_code_with_sub_accounts_takes_its_subtotal(self):
        rows, _ = X["economica"]([
            "625    Mobiliario    27.000,00  45.725,51  72.725,51  53.183,84  23.388,80  2.829,33  20.559,47  49.336,71",
            "62501  MOBILIARIO    0,00  118.980,00  118.980,00  113.798,90  113.798,90  113.798,90  0,00  5.181,10",
            "625    Mobiliario    27.000,00  302.361,97  329.361,97  303.423,39  208.669,85  188.110,38  20.559,47  120.692,12",
        ], 8)
        self.assertEqual(list(rows), ["625"])
        self.assertEqual(rows["625"][4], 208669.85)

    def test_only_the_pages_of_that_summary(self):
        text = "(Resumen clasificación Funcional)\na\f(Resumen clasificación Económica)\nb"
        self.assertIn("b", X["section"](text, "clasificación Económica"))
        self.assertNotIn("a", X["section"](text, "clasificación Económica"))

    def test_sums_that_do_not_match_are_refused(self):
        X["check_levels"]({"8": [5.0], "83": [5.0]}, [5.0], 0, "x")
        for rows in ({"8": [5.0], "83": [4.0]}, {"8": [4.0]}, {"83": [5.0]}):
            with self.assertRaises(SystemExit):
                X["check_levels"](rows, [5.0], 0, "x")


if __name__ == "__main__":
    unittest.main()
