"""TR 262101/2026 da SP Águas: itens numa tabela (com coluna ANEXO e quantidade na coluna "TOTAL"),
quebrada entre páginas, e a especificação de cada objeto num anexo próprio ("19. Anexo X - Fonte de alimentação ATX")."""
import pathlib
import unittest

import leitura

PDF = (pathlib.Path(__file__).parent / "dados" / "TR_262101_anexos.pdf").read_bytes()


class TestTrComAnexosPorItem(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.linhas = leitura._linhas(PDF)

    def test_tabela_de_itens_inteira_com_anexo(self):
        tabela = leitura.tabelas_de_itens(PDF)[0]
        self.assertEqual(len(tabela["itens"]), 23)
        fonte = next(i for i in tabela["itens"] if i["item"] == "10")
        self.assertEqual((fonte["anexo"], fonte["quantidade"], fonte["valor_unitario_estimado"]), ("X", 57, 950.0))

    def test_anexos_de_especificacao(self):
        anexos = leitura.especificacoes_dos_anexos(PDF, self.linhas)
        self.assertEqual(len(anexos), 23)
        fonte = next(a for a in anexos if a["romano"] == "X")
        self.assertEqual(fonte["quantidade"], 57)
        textos = [l["texto"] for l in fonte["linhas"]]
        self.assertIn("POTÊNCIA: No mínimo 800W", textos)
        self.assertTrue(any(t.startswith("CONECTORES: No mínimo 1 x M/B 20+4 pinos; No mínimo 2 x CPU") for t in textos))
        placa = next(a for a in anexos if a["nome"] == "Placa mãe")
        self.assertIn("SLOTS DE EXPANSÃO: 1 x PCIe 4.0 x16 ou superior", [l["texto"] for l in placa["linhas"]])

    def test_partes_e_capitulos(self):
        partes = leitura.partes(PDF, self.linhas)
        self.assertEqual(sum(1 for p in partes if p["tipo"] == "especificacao_tecnica"), 23)
        titulos = [c["titulo"] for c in leitura.capitulos(PDF, self.linhas)]
        self.assertIn("4. Requisitos da contratação", titulos)
        self.assertIn("19. Anexo X - Fonte de alimentação ATX", titulos)


if __name__ == "__main__":
    unittest.main()
