"""tools/borme/build.py: which days of the BORME are still to read.

    npm run test:py
"""
import unittest
from datetime import date

from pyload import functions

X = functions("tools/borme/build.py", "FIRST_DAY", "pending_days")


class PendingDays(unittest.TestCase):
    def test_today_is_not_read_yet(self):
        # Read up to Monday 30 November 2026; today is Thursday 3 December: Tuesday and
        # Wednesday, not today (its BORME may not be out yet).
        self.assertEqual(X["pending_days"]("2026-11-30", date(2026, 12, 3), 10000), [date(2026, 12, 1), date(2026, 12, 2)])

    def test_weekends_and_the_limit(self):
        days = X["pending_days"]("2026-11-26", date(2026, 12, 3), 10000)
        self.assertEqual(days, [date(2026, 11, 27), date(2026, 11, 30), date(2026, 12, 1), date(2026, 12, 2)])
        self.assertEqual(X["pending_days"]("2026-11-26", date(2026, 12, 3), 2), days[:2])

    def test_first_run_and_nothing_to_read(self):
        self.assertEqual(X["pending_days"](None, date(2009, 1, 3), 10000), [date(2009, 1, 1), date(2009, 1, 2)])
        self.assertEqual(X["pending_days"]("2026-12-02", date(2026, 12, 3), 10000), [])


if __name__ == "__main__":
    unittest.main()
