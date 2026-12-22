"""tools/vecinos/contratos.py: which PLACSP files a run still has to read, and what it keeps.

    npm run test:py
"""
import importlib.util
import json
import os
import tempfile
import unittest
from datetime import date

from pyload import functions

X = functions("tools/vecinos/contratos.py", "periods", "period_end", "covered", "compact")

spec = importlib.util.spec_from_file_location("contratos", "tools/vecinos/contratos.py")
C = importlib.util.module_from_spec(spec)
spec.loader.exec_module(C)


class Periods(unittest.TestCase):
    def test_past_years_whole_this_year_by_month(self):
        self.assertEqual(X["periods"](date(2026, 3, 9), 2024), ["2024", "2025", "2026-01", "2026-02", "2026-03"])

    def test_period_end(self):
        self.assertEqual(X["period_end"]("2026-02"), date(2026, 2, 28))
        self.assertEqual(X["period_end"]("2026-12"), date(2026, 12, 31))
        self.assertEqual(X["period_end"]("2025"), date(2025, 12, 31))

    def test_a_year_read_by_months_needs_no_yearly_file(self):
        months = {f"2026-{m:02d}": {"final": True} for m in range(1, 13)}
        self.assertTrue(X["covered"]("2026", months))
        months["2026-12"]["final"] = False
        self.assertFalse(X["covered"]("2026", months))
        self.assertFalse(X["covered"]("2026-12", months))
        self.assertTrue(X["covered"]("2026-11", months))


class Compact(unittest.TestCase):
    def record(self, **o):
        r = {"id": "1", "expediente": "E", "titulo": "Obras de la plaza", "tipo": "Obras", "procedimiento": "Concurso de proyectos", "tramitacion": "Ordinaria", "estado": "Resuelta", "presupuesto": 39000.0, "enlace": "https://x", "actualizado": "2026-01-02", "resultados": []}
        r.update(o)
        return r

    def test_lots_add_up_and_the_first_award_dates_it(self):
        c = X["compact"](self.record(resultados=[{"fecha": "2026-03-01", "importe": 1000.0, "ofertas": 3}, {"fecha": "2026-02-01", "importe": 500.0, "ofertas": 1}]), "41093")
        self.assertEqual((c["importe"], c["fecha"], c["ofertas"], c["lotes"], c["municipio"]), (1500.0, "2026-02-01", 1, 2, "41093"))

    def test_a_minor_contract_has_no_procedure(self):
        # Code 6 reads «Concurso de proyectos» in the tenders' list: meaningless for a minor contract.
        self.assertIsNone(X["compact"](self.record(), "41093", True)["procedimiento"])
        self.assertEqual(X["compact"](self.record(), "41093")["procedimiento"], "Concurso de proyectos")

    def test_no_award_no_amount(self):
        c = X["compact"](self.record(), "41017")
        self.assertIsNone(c["importe"])
        self.assertIsNone(c["fecha"])

    def test_long_titles_are_cut(self):
        self.assertEqual(len(X["compact"](self.record(titulo="a " * 300), "41017")["titulo"]), 198)


class StopAtTheDeadline(unittest.TestCase):
    """The workflow gives the run --minutos: past it the script stops and writes what it read
    (see .github/workflows/vecinos.yml). That stop is routine, not a failure: the step only
    failed once because it exited 1 (2026-12-17, run 50018245617)."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.cfg = os.path.join(self.tmp.name, "municipios.json")
        self.out = os.path.join(self.tmp.name, "contratos.json")
        with open(self.cfg, "w") as f:
            json.dump({"contratosDesde": 2026, "municipios": [{"ine": "41093", "nif": "P4109300I", "nombre": "Sevilla"}]}, f)

    def tearDown(self):
        self.tmp.cleanup()

    def run_main(self, *extra):
        import sys
        argv = ["contratos.py", self.cfg, self.out, "--propio", "41047", "P4104700B", "Gines", "--hoy", "2026-12-22", *extra]
        old_argv, sys.argv = sys.argv, argv
        try:
            C.main()
        finally:
            sys.argv = old_argv

    def test_running_out_of_time_writes_what_was_read_and_exits_cleanly(self):
        # --minutos -1 puts the deadline in the past: download() stops before reading anything,
        # as in the failed run, mid-download of the first period.
        self.run_main("--minutos", "-1")  # must not raise SystemExit: the workflow commits what was read
        with open(self.out) as f:
            result = json.load(f)
        self.assertEqual(result["licitaciones"], [])
        self.assertIn("2026-01", result["pendientes"]["643"])  # the unread period stays pending

    def test_a_real_download_failure_still_fails_the_run(self):
        def no_download(*args, **kwargs):
            raise RuntimeError("could not download https://contrataciondelsectorpublico.gob.es/x.zip")

        old_download, C.download = C.download, no_download
        try:
            with self.assertRaises(SystemExit) as exit:
                self.run_main()
            self.assertIn("could not download", str(exit.exception))
        finally:
            C.download = old_download


if __name__ == "__main__":
    unittest.main()
