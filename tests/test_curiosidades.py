"""tools/curiosidades/buscar.py: which words make a line a candidate, and which don't.
The positive cases are real lines from the council's documents (minor contract d6ef9f72, the
annex of major contract fe1c9126 as RapidOCR reads it); the negatives are lines that matched
an earlier, looser word list and were noise.

    npm run test:py
"""
import unittest

from pyload import functions

X = functions("tools/curiosidades/buscar.py", "ROOT", "THEMES", "COMPILED", "DNI", "AMOUNT", "ROW", "URL", "norm", "flat", "hits", "snippets", "partidas")


def themes(text):
    return set(X["hits"](text))


class Words(unittest.TestCase):
    def test_sweets_and_the_georgian_desk(self):
        self.assertIn("Dulces, comida y bebida", themes("Adquirir golosinas para actividades deportivas"))
        desk = "Se sustituye la mesa de trabajo Tipo 04 prevista por una mesa antigua de roble, estilo georgiano, con ruedines originales, apliques y tiradores en bronce, tapeta original de cuero con decoración dorada"
        self.assertIn("Lujo, mobiliario y decoración", themes(desk))
        self.assertIn("Lujo, mobiliario y decoración", themes("Reproducción de chimenea en salón rojo, en mámoles naturales"))

    def test_accents_and_case_do_not_matter(self):
        self.assertIn("Dulces, comida y bebida", themes("JAMÓN IBÉRICO"))
        self.assertIn("Aparatos y vehículos", themes("Adquisición de un iPhone"))

    def test_noise_that_is_not_a_candidate(self):
        self.assertEqual(themes("Rehabilitación del antiguo colegio y las antiguas escuelas"), set())
        self.assertEqual(themes("Antigüedad del personal: trienios"), set())
        self.assertEqual(themes("FRANCISCO RAMOS GARCÍA"), set())
        self.assertEqual(themes("Ibérica de Mantenimiento, S.L."), set())
        self.assertEqual(themes("escritura otorgada ante notario de Sevilla, n.º protocolo 1083"), set())
        self.assertEqual(themes("los tributos y precios públicos, poniendo a disposición un teléfono móvil"), set())
        self.assertIn("Espectáculo y fiesta", themes("Actuación de un grupo tributo a Queen"))

    def test_a_word_inside_another_does_not_count(self):
        self.assertEqual(themes("Reparación del vehículo de la Policía Local, cargadores"), set())  # 'oro' only as a word
        self.assertEqual(themes("Contrato de suministro: reactivos de laboratorio"), set())


class Supplier(unittest.TestCase):
    def test_the_suppliers_name_is_not_a_detail_of_the_purchase(self):
        text = "adjudicado a EL PATIO ANTIGÜEDADES, S.L. una mesa antigua de roble"
        found = X["hits"](text, ["EL PATIO DE ANTIGUEDADES, S.L."])
        words = {w for v in found.values() for _, _, w in v}
        self.assertNotIn("antiguedades", words)
        self.assertTrue(any("antigua" in w for w in words))


class Quotes(unittest.TestCase):
    def test_quote_keeps_the_original_text_around_the_word(self):
        text = "x" * 300 + " una mesa antigua de roble, estilo georgiano " + "y" * 300
        spans = [s for v in X["hits"](text).values() for s in v]
        [quote] = X["snippets"](text, spans)
        self.assertIn("mesa antigua de roble, estilo georgiano", quote)
        self.assertTrue(quote.startswith("…") and quote.endswith("…"))

    def test_id_numbers_are_masked(self):
        text = "D. Fulano, con DNI núm. 29.478.213-X, adjudicatario de la mesa antigua de roble"
        spans = [s for v in X["hits"](text).values() for s in v]
        self.assertNotIn("29.478.213", " ".join(X["snippets"](text, spans)))


# Page 3 of fe1c9126 as RapidOCR reads it: each cell wraps above and below its row number.
ANNEX = """Lampara de techo colgante
12  decorativa en salón rojo de planta  No prevista  1  1.675,00  1.675,00
primera
Reproducción de chimenea en
13  salón rojo, inspirada en la que  No prevista  1  2.740,00  2.740,00
existía, en mámoles naturales
Accesorios eléctricos para la mesa
14  de juntas en Salón Rojo, incluido  No previstos  10  55,60  556,00
instalación
Se sustituye la mesa de trabajo
Tipo 04 prevista por una mesa
antigua de roble, estilo
15  Aumento de calidad en mesa de  georgiano, con ruedines  1  690,00  690,00
despacho de alcaldía
originales, apliques y tiradores
en bronce, tapeta original de
cuero con decoración dorada  tps://ayuntamientodegines.sedelectronica.es/
Se sustituye el proyectado por un
16  Mejora de calidad sillón dirección  sillón de dirección tapizado en  1  580,00  580,00
despacho de alcaldía
piel"""


class Partidas(unittest.TestCase):
    def rows(self):
        spans = [s for v in X["hits"](ANNEX).values() for s in v]
        return {r["importe"]: r["texto"] for r in X["partidas"](ANNEX, spans)}

    def test_each_word_gets_the_price_of_its_own_row(self):
        rows = self.rows()
        self.assertIn("chimenea", rows[2740.0])
        self.assertIn("georgiano", rows[690.0])
        self.assertIn("sillón", rows[580.0])

    def test_the_total_not_the_unit_price_and_no_links(self):
        rows = self.rows()
        self.assertIn(556.0, rows)  # 10 x 55,60
        self.assertNotIn(55.6, rows)
        self.assertNotIn("sedelectronica", " ".join(rows.values()))


if __name__ == "__main__":
    unittest.main()
