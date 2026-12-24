"""tools/placsp/extract.py: one tender of the PLACSP feed (dataset 643) into a record. Fixture: a
tender with two lots, each with its own budget, from the live feed of 2026-12-02
(tests/fixtures/placsp-lotes.atom; another contracting body, chosen for its lots).

    npm run test:py
"""
import contextlib
import io
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import xml.etree.ElementTree as ET

from pyload import functions

X = functions(
    "tools/placsp/extract.py",
    "NS", "ESTADOS", "TIPOS", "PROCEDIMIENTOS", "TRAMITACIONES", "UNIDADES", "RESULTADOS", "LEGAL_FORM",
    "text", "amount", "is_person", "duration", "record",
    "HEADERS", "OutOfTime", "fetch",
)


class Lots(unittest.TestCase):
    def setUp(self):
        entry = ET.parse("tests/fixtures/placsp-lotes.atom").getroot().find("a:entry", X["NS"])
        self.r = X["record"](entry)

    def test_tender(self):
        self.assertEqual(self.r["expediente"], "2026/AR40U/00003696E")
        self.assertEqual(self.r["presupuesto"], 53662.0)
        self.assertEqual(self.r["tipo"], "Suministros")

    def test_each_award_keeps_its_lot_budget(self):
        [res] = self.r["resultados"]
        self.assertEqual(res["lote"], "1")
        self.assertEqual(res["loteNombre"], "Lote 1: Identificador de metales EOD")
        # Lot 1's budget (27.048 €), not the tender's (53.662 €).
        self.assertEqual(res["presupuestoLote"], 27048.0)
        self.assertEqual(res["importe"], 27048.0)
        self.assertEqual(res["adjudicatario"], "TECOMAR, S.L.")
        self.assertEqual(res["nif"], "B20071155")
        self.assertIsNone(res["personaFisica"])


class Slow(BaseHTTPRequestHandler):
    """A server that sends a byte every 50 ms and never finishes."""
    def do_GET(self):
        self.send_response(200)
        self.end_headers()
        try:
            while True:
                self.wfile.write(b"<")
                self.wfile.flush()
                time.sleep(0.05)
        except OSError:
            pass

    def log_message(self, *args):
        pass


class Fetch(unittest.TestCase):
    def test_a_feed_that_trickles_is_given_up_at_the_deadline(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), Slow)
        server.daemon_threads = True
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            started = time.time()
            with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(X["OutOfTime"]):
                X["fetch"](f"http://127.0.0.1:{server.server_port}/", deadline=started + 0.5)
            self.assertLess(time.time() - started, 5)
        finally:
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    unittest.main()
