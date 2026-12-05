"""tools/curiosidades/buscar.py: which words make a line a candidate, and which don't.
The positive cases are real lines from the council's documents (minor contract d6ef9f72, the
annex of major contract fe1c9126 as RapidOCR reads it); the negatives are lines that matched
an earlier, looser word list and were noise.

    npm run test:py
"""
import unittest

from pyload import functions

X = functions("tools/curiosidades/buscar.py", "ROOT", "THEMES", "COMPILED", "DNI", "norm", "flat", "hits", "snippets")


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


if __name__ == "__main__":
    unittest.main()
