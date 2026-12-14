"""tools/borme/domicilios.py: the registered office an entry of the BORME states, and nothing else.

    npm run test:py
"""
import importlib.util
import unittest

spec = importlib.util.spec_from_file_location("domicilios", "tools/borme/domicilios.py")
D = importlib.util.module_from_spec(spec)
spec.loader.exec_module(D)
D.load_towns("SEVILLA")


class Offices(unittest.TestCase):
    def test_founding_and_moves(self):
        self.assertEqual(D.facts("Constitución. Objeto social: X.- Domicilio: C/ RIOJA 13 1º C - CP 41001 (SEVILLA). Capital: 3.000,00 Euros."), [("d", "SEVILLA")])
        self.assertEqual(D.facts("Cambio de domicilio social. C/ VIRGEN 10 - BARRIO DE SAN JOSE. (RINCONADA (LA)). Cambio de objeto social. X."), [("d", "RINCONADA (LA)")])
        self.assertEqual(D.facts("Cambio de domicilio social. C/ X 1 (GINES). Datos registrales. S 8 , H SE 1, I/A 2 ( 3.12.25)."), [("d", "GINES")])

    def test_cut_short_is_unreadable_never_guessed(self):
        # The bracket never closes: the date of the registration must not be taken for the town.
        self.assertEqual(D.facts("Cambio de domicilio social. AVDA DE PILAS 15, CP 41 (BOLLULLOS DE LA MITACION. Datos registrales. S 8 , H SE 5408, I/A 7 ( 8.01.25)."), [("t", "")])
        self.assertEqual(D.facts("Domicilio: C/ DOLMEN 15 - CP 419 (VALENCINA DE LA CONCEPCION. Capital: 3.000,00 Euros. Artículo de los estatutos: 8 (Modo de deliberar y adoptar acuerdos los órganos colegiados)."), [("t", "")])
        # Cut after the article's bracket: the name is whole.
        self.assertEqual(D.facts("Domicilio: C/ PIO XII 69 (PALACIOS Y VILLAFRANCA (LOS). Capital: 3.010,00 Euros."), [("d", "PALACIOS Y VILLAFRANCA (LOS)")])

    def test_only_municipalities_of_the_province(self):
        self.assertEqual(D.facts("Cambio de domicilio social. AVDA PARSI S/N - PARQUE EMPRESARIAL ROYAL ( EDISEVILLA). Datos registrales."), [("t", "")])
        self.assertEqual(D.facts("Domicilio: C/ X -CP 41300- . Población: RINCONADA (LA) . Provincia: SEVILLA ."), [("t", "")])
        # Former names, as the INE list had them.
        self.assertEqual(D.facts("Cambio de domicilio social. C/ X (CUERVO (EL)). Datos registrales."), [("d", "CUERVO DE SEVILLA (EL)")])
        self.assertEqual(D.facts("Domicilio: C/ X 1 (LANTEJUELA (LA)). Capital: 3.000,00 Euros."), [("d", "LANTEJUELA")])

    def test_leaving_the_province_and_new_names(self):
        self.assertEqual(D.facts("Declaración de unipersonalidad. Otros conceptos: Certificación literal para traslado de domicilio social a GRANADA. Datos registrales."), [("p", "GRANADA")])
        self.assertEqual(D.facts("Cambio de denominación social. NUEVO NOMBRE SL. Datos registrales. S 8."), [("n", "NUEVO NOMBRE SL")])


class Names(unittest.TestCase):
    def test_legal_form_accents_and_punctuation(self):
        self.assertEqual(D.key("RENTA DE MAQUINARIA,  S.L."), D.key("Renta de Maquinaria SL"))
        self.assertEqual(D.key("CRANON INVERSORA SOCIEDAD DE RESPONSABILIDAD LIMITADA"), "cranoninversora")
        self.assertEqual(D.key("DAVINCIS DREAM CIRCUS l.l"), "davincisdreamcircusll")


if __name__ == "__main__":
    unittest.main()
