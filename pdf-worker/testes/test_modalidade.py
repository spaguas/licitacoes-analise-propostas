"""Modalidade, forma e número da licitação lidos do título do edital (Lei 14.133, art. 28)."""
import unittest

import leitura


class TestModalidade(unittest.TestCase):
    def caso(self, texto, esperado):
        r = leitura.modalidade(texto)
        self.assertEqual((r["modalidade"], r["forma"], r["numero"]), esperado, texto)

    def test_modalidades_do_titulo(self):
        self.caso("PREGÃO ELETRÔNICO Nº 90071/2026\nProcesso", ("pregao", "eletronica", "90071/2026"))
        self.caso("PREGÃO PRESENCIAL nº 3/2026", ("pregao", "presencial", "3/2026"))
        self.caso("CONCORRÊNCIA ELETRÔNICA SRP Nº 12/2026", ("concorrencia", "eletronica", "12/2026"))
        self.caso("LEILÃO Nº 1/2026", ("leilao", None, "1/2026"))
        self.caso("Diálogo Competitivo n° 2/2026", ("dialogo_competitivo", None, "2/2026"))

    def test_vale_o_titulo_e_nao_mencoes_no_corpo(self):
        self.caso("EDITAL\nCONCORRÊNCIA Nº 12/2026\n... como no pregão nº 5/2025", ("concorrencia", None, "12/2026"))

    def test_datas_e_leis_nao_sao_numero_da_licitacao(self):
        self.caso("Pregão eletrônico, sessão em 12/03/2026", (None, None, None))
        self.caso("pregão regido pela Lei nº 14.133/2021", (None, None, None))
        self.caso("Texto sem modalidade", (None, None, None))

    def test_metadados_trazem_modalidade(self):
        m = leitura.metadados("CONCORRÊNCIA ELETRÔNICA Nº 7/2026")
        self.assertEqual((m["modalidade"], m["forma"], m["numero"]), ("concorrencia", "eletronica", "7/2026"))


if __name__ == "__main__":
    unittest.main()
