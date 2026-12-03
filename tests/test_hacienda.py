"""tools/hacienda/build.py: supplier payment times by council, from the Ministry's tables.

    npm run test:py
"""
import unittest

from pyload import functions

X = functions("tools/hacienda/build.py", "norm", "quarter", "PROVINCES", "province_names", "pmp_table")

# The shape of a 'Periodo Medio de Pago por Corporación Local' sheet: a title, a header row that
# starts with "Código", then one row per council of Spain. Here two councils share a name in
# different provinces; the codes and figures are invented.
ROWS = [
    ["Periodo Medio de Pago por Corporación Local"],
    ["Código", "Provincia", "Corporación Local", "2024 - T1", "2024 - T2"],
    ["01-41-047", "Sevilla", "Gines", 12.5, "Sin datos"],
    ["01-41-001", "Sevilla", "Cañada Rosal", 40.0, 41.0],
    ["10-46-079", "Valencia/València", "Cañada Rosal", 99.0, 99.0],
    ["12-15-030", "Coruña (A)", "Coruña (A)", 20.0, 21.0],
    ["12-15-031", "A Coruña", "Ames", 22.0, 23.0],
]


class PaymentTimes(unittest.TestCase):
    def table(self, prov, offset=0):
        X["PROV"] = prov
        return X["pmp_table"](ROWS, offset)

    def test_only_the_councils_province(self):
        towns = self.table("41")
        self.assertEqual(set(towns), {"gines", "canada rosal"})
        # The town of the same name in Valencia is not mixed in.
        self.assertEqual(towns["canada rosal"], {"2024-T1": 40.0, "2024-T2": 41.0})
        self.assertEqual(towns["gines"], {"2024-T1": 12.5, "2024-T2": None})

    def test_another_province_is_not_every_province(self):
        # Before, any code other than 41 accepted every row of the table.
        self.assertEqual(set(self.table("46")), {"canada rosal"})
        self.assertEqual(self.table("46")["canada rosal"]["2024-T1"], 99.0)

    def test_province_spellings(self):
        # "Coruña (A)" and "A Coruña" are the same province.
        self.assertEqual(set(self.table("15")), {"coruna (a)", "ames"})
        self.assertIn("alacant", X["province_names"]("Alicante/Alacant"))
        self.assertIn("illes balears", X["province_names"]("Balears (Illes)"))

    def test_old_method_offset(self):
        # Before April 2018 the count started 30 days after the invoice.
        self.assertEqual(self.table("41", 30)["gines"]["2024-T1"], 42.5)


if __name__ == "__main__":
    unittest.main()
