"""Evidência no PDF: página desenhada com resolução para zoom e a área do trecho destacado."""
import io
import pathlib
import unittest

from PIL import Image

import leitura

PDF = (pathlib.Path(__file__).parent / "dados" / "TR_por_lote.pdf").read_bytes()


class TestPaginaDestacada(unittest.TestCase):
    def test_resolucao_para_zoom(self):
        r = leitura.pagina_destacada(PDF, 1, "")
        largura, _ = Image.open(io.BytesIO(r["png"])).size
        self.assertGreaterEqual(largura, 1300, "A4 a 170 DPI tem cerca de 1400 px de largura")
        self.assertIsNone(r["destaque"])

    def test_area_do_trecho_em_fracoes_da_pagina(self):
        r = leitura.pagina_destacada(PDF, 1, "Aquisição de mobiliário, julgamento por menor preço por lote.")
        self.assertTrue(r["encontrado"])
        x0, topo, x1, base = r["destaque"]
        self.assertTrue(0 <= x0 < x1 <= 1 and 0 <= topo < base <= 1, r["destaque"])
        self.assertLess(topo, 0.4, "o trecho está no alto da primeira página")


if __name__ == "__main__":
    unittest.main()
