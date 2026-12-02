"""tools/conprel/extract.py: cells of the Ministry's CONPREL Access databases.

    npm run test:py
"""
import contextlib
import io
import unittest

from pyload import functions

X = functions("tools/conprel/extract.py", "UNREADABLE", "num")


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


if __name__ == "__main__":
    unittest.main()
