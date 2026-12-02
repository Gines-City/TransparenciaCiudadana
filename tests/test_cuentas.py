"""tools/cuentas/build.py and tools/sociedades/build.py: figures read from the viewer of
rendiciondecuentas.es. Fixture: the three statements of Gines' 2023 accounts as the viewer
showed them on 2026-12-02 (tests/fixtures/cuentas-gines-2023.json).

    npm run test:py
"""
import json
import unittest

from pyload import functions

CUENTAS = functions("tools/cuentas/build.py", "number", "values", "find", "section_sum", "figures")
SOCIEDADES = functions("tools/sociedades/build.py", "number")
ESTADOS = json.load(open("tests/fixtures/cuentas-gines-2023.json", encoding="utf-8"))["estados"]


class Number(unittest.TestCase):
    def test_spanish_figures(self):
        for number in (CUENTAS["number"], SOCIEDADES["number"]):
            self.assertEqual(number("1.234.567,89"), 1234567.89)
            self.assertEqual(number("-2.974.537,81"), -2974537.81)
            self.assertEqual(number("0,00"), 0.0)
            self.assertEqual(number("5.674,06"), 5674.06)
            # Without a comma, dots in groups of three are thousands, never decimals.
            self.assertEqual(number("1.234"), 1234.0)
            self.assertEqual(number("-12.500.000"), -12500000.0)
            self.assertEqual(number("15"), 15.0)
            self.assertIsNone(number(""))
            self.assertIsNone(number("Ejercicio Actual"))


class Figures2023(unittest.TestCase):
    """Each figure checked by hand against the rows of the viewer."""

    def setUp(self):
        self.f = CUENTAS["figures"](ESTADOS)

    def test_cash_position(self):
        self.assertEqual(self.f["fondosLiquidos"], [2843062.65, 5969114.56])
        self.assertEqual(self.f["pendienteCobro"], [4677012.50, 4423727.82])
        self.assertEqual(self.f["pendientePago"], [2075076.42, 2497590.24])
        self.assertEqual(self.f["remanenteTotal"], [5450840.04, 7909690.16])
        self.assertEqual(self.f["remanenteGastosGenerales"], [1025418.81, 3549873.94])
        # I = 1 + 2 - 3 + 4 (partidas pendientes de aplicación 5.841,31), as the statement says.
        self.assertAlmostEqual(2843062.65 + 4677012.50 - 2075076.42 + 5841.31, self.f["remanenteTotal"][0], places=2)

    def test_debts_are_the_sum_of_their_rows(self):
        # II. Deudas a largo plazo: 0 + 0 + 0 + 1.723.299,67 (2023); 0 + 5.674,06 + 0 + 2.575.648,65 (2022).
        self.assertEqual(self.f["deudasLargoPlazo"], [1723299.67, 2581322.71])
        self.assertEqual(self.f["deudasCortoPlazo"], [1596054.58, 1616204.37])
        # IV. Acreedores a corto plazo: 1.142.307,66 + 18.905,10 + 84.254,05 + 0.
        self.assertEqual(self.f["acreedoresCortoPlazo"], [1245466.81, 1000914.82])
        # Bank debt, long and short term rows added.
        self.assertEqual(self.f["deudasBancos"], [0.0, 5674.06])
        self.assertEqual(self.f["activoTotal"], [52807432.75, 52095462.48])

    def test_budget_result(self):
        # The last column of "I. RESULTADO PRESUPUESTARIO DEL EJERCICIO" (derechos − obligaciones).
        self.assertEqual(self.f["resultadoPresupuestario"], [-2055251.34])
        self.assertAlmostEqual(14344618.39 - 16399869.73, -2055251.34, places=2)
        self.assertEqual(self.f["resultadoAjustado"], [487184.58])


if __name__ == "__main__":
    unittest.main()
