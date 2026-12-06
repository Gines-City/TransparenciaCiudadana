"""tools/conprel/extract.py: cells of the Ministry's CONPREL Access databases.

    npm run test:py
"""
import contextlib
import io
import unittest

from pyload import functions

X = functions("tools/conprel/extract.py", "UNREADABLE", "num", "strip", "entity_table")


class Num(unittest.TestCase):
    def setUp(self):
        X["UNREADABLE"].clear()

    def test_numbers_and_empty_cells(self):
        self.assertEqual(X["num"](1234.56), 1234.56)
        self.assertEqual(X["num"]("1234.56"), 1234.56)
        self.assertEqual(X["num"](None), 0.0)
        self.assertEqual(X["num"](""), 0.0)
        self.assertEqual(X["UNREADABLE"], [])

    def test_an_unreadable_cell_is_reported(self):
        err = io.StringIO()
        with contextlib.redirect_stderr(err):
            self.assertEqual(X["num"]("1.234,56"), 0.0)
        self.assertIn("unreadable amount '1.234,56'", err.getvalue())
        self.assertEqual(X["UNREADABLE"], ["1.234,56"])


def inventory(rows, own_columns=True):
    """tb_inventario as access_parser gives it: one list per column."""
    cols = ["id", "codbdgel", "nombreente", "poblacion"] + (["codente", "nombreppal"] if own_columns else [])
    return {c: [r[c] for r in rows] for c in cols}


# The 2024 database, as it is: Espartinas and its autonomous body share the consolidated id.
ESPARTINAS = [
    {"id": "2638.", "codbdgel": "41040AA000", "codente": "41040AA000", "nombreente": "Espartinas   ", "nombreppal": "Espartinas   ", "poblacion": "16482."},
    {"id": "2638.", "codbdgel": "41040AA000", "codente": "41040AV001", "nombreente": "O. Aut. Local Espartinas   ", "nombreppal": "Espartinas   ", "poblacion": "16482."},
    {"id": "2700.", "codbdgel": "41047AA000", "codente": "41047AA000", "nombreente": "Gines", "nombreppal": "Gines", "poblacion": "13524."},
]


class Entities(unittest.TestCase):
    def test_a_council_is_not_named_after_its_autonomous_body(self):
        e = X["entity_table"](inventory(ESPARTINAS))
        self.assertEqual(e["2638."], {"code": "41040AA000", "name": "Espartinas", "pop": 16482.0})
        self.assertEqual(e["2700."]["name"], "Gines")

    def test_the_council_wins_whatever_the_order(self):
        e = X["entity_table"](inventory(list(reversed(ESPARTINAS))))
        self.assertEqual(e["2638."]["name"], "Espartinas")

    def test_older_databases_without_those_columns(self):
        e = X["entity_table"](inventory(ESPARTINAS[2:], own_columns=False))
        self.assertEqual(e["2700."]["name"], "Gines")


if __name__ == "__main__":
    unittest.main()
