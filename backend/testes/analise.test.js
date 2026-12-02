// Análise da licitação: aderência por empresa, falhas em comum, temas, itens em risco e histórico entre licitações.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { montarAnalise } from '../src/nucleo/analise.js';
import { criarRepositorioMemoria } from '../src/db/repositorio.js';
import { criarAplicacao } from '../src/servicos/aplicacao.js';

const linha = (id, grupo, status, extra = {}) => ({ requisito_id: id, requisito_codigo: id, exigido: `exigido ${id}`, grupo, grupo_nome: grupo, atributo: extra.atributo || id,
  obrigatorio: true, status, avaliacao_id: status === 'NÃO OFERTADO' ? null : `av-${id}-${status}`, revisao_status: extra.revisao || 'pendente' });
const visao = (id, nome, linhas, itens = ['1']) => ({ proposta_id: id, fornecedor: { id: `f-${id}`, razao_social: nome, cnpj: id }, itens_ofertados: itens, linhas });

test('aderência por empresa, falhas em comum e exigência possivelmente restritiva', () => {
  const visoes = [
    visao('a', 'ALFA', [linha('G1', 'geral', 'ATENDE'), linha('I1', 'item_1', 'ATENDE'), linha('I2', 'item_1', 'NÃO ATENDE', { atributo: 'certificacao_epeat' }), linha('H1', 'habilitacao', 'ATENDE', { revisao: 'confirmado' })]),
    visao('b', 'BETA', [linha('G1', 'geral', 'NÃO COMPROVADO'), linha('I1', 'item_1', 'ATENDE'), linha('I2', 'item_1', 'NÃO ATENDE', { atributo: 'certificacao_epeat', revisao: 'corrigido' }), linha('H1', 'habilitacao', 'ATENDE')]),
    visao('c', 'GAMA', [linha('G1', 'geral', 'ATENDE'), linha('I1', 'item_1', 'VERIFICAR EXTERNAMENTE'), linha('I2', 'item_1', 'NÃO COMPROVADO', { atributo: 'certificacao_epeat' }), linha('H1', 'habilitacao', 'VAGO')]),
  ];
  const ranking = [{ numero: '1', descricao: 'Notebook', valor_estimado: 1000, propostas: [
    { proposta_id: 'c', classe: 'pendencias', aderencia: 62.5, valor_unitario: 900 },
    { proposta_id: 'a', classe: 'nao_atende', aderencia: 75, valor_unitario: 800 },
    { proposta_id: 'b', classe: 'nao_atende', aderencia: 50, valor_unitario: 1200 },
  ] }, { numero: '2', descricao: 'Mouse', valor_estimado: 50, propostas: [] }];
  const r = montarAnalise({ pregao: { id: 'p' }, visoes, ranking });

  assert.deepEqual(r.empresas.map((e) => [e.empresa.razao_social, e.aderencia, e.classe]), [['ALFA', 75, 'nao_atende'], ['GAMA', 58.3, 'pendencias'], ['BETA', 56.3, 'nao_atende']]);
  assert.equal(r.empresas[0].por_tipo.itens.aderencia, 50);
  assert.equal(r.empresas[0].preco_vs_estimado.media_pct, -20);

  // I2 reprovado (não atende ou não comprovado) nas 3 empresas: falha em comum e possível exigência restritiva
  assert.equal(r.falhas_comuns[0].codigo, 'I2');
  assert.equal(r.falhas_comuns[0].falhas, 3);
  assert.equal(r.falhas_comuns[0].pct_falha, 100);
  assert.equal(r.falhas_comuns[0].possivel_restritiva, true);
  assert.deepEqual(r.falhas_comuns[0].empresas.map((e) => e.nome), ['ALFA', 'BETA', 'GAMA']);
  assert.ok(!r.falhas_comuns.some((f) => f.codigo === 'G1'), 'G1 só falhou numa empresa: não é falha em comum');
  assert.equal(r.temas[0].atributo, 'certificacao epeat');
  assert.equal(r.resumo.requisitos_restritivos, 1);

  // Itens: o 2 não teve proposta; no 1, a única aceitável é a GAMA (900 = 10% abaixo do estimado)
  assert.equal(r.itens[1].risco, 'sem_proposta');
  assert.equal(r.itens[0].menor_preco_aceitavel, 900);
  assert.equal(r.itens[0].diferenca_pct, -10);
  assert.equal(r.resumo.itens_em_risco, 1);

  // Distribuição e revisão (VAGO fica fora)
  assert.deepEqual(r.resumo.distribuicao, { atende: 6, pendencias: 1, nao_comprovado: 2, nao_atende: 2 });
  assert.equal(r.resumo.revisao.revisadas, 2);
  assert.equal(r.resumo.revisao.corrigidas, 1);
  assert.equal(r.resumo.revisao.pct_corrigido, 50);
  assert.equal(r.resumo.aderencia_mediana, 58.3);
});

test('sem análise: tudo vazio e sem erro', () => {
  const r = montarAnalise({ pregao: { id: 'p' }, visoes: [visao('a', 'ALFA', [{ ...linha('I1', 'item_1', 'AGUARDANDO ANÁLISE'), avaliacao_id: null }])] });
  assert.equal(r.analisado, false);
  assert.equal(r.empresas[0].aderencia, null);
  assert.deepEqual(r.falhas_comuns, []);
});

test('de ponta a ponta: histórico da empresa em outra licitação e falha recorrente', async () => {
  const repo = criarRepositorioMemoria();
  const config = { uploadDir: mkdtempSync(path.join(tmpdir(), 'analise-')), maxPdfMb: 5, ausenciaReprova: false, localTextos: 'SP', rotas: {} };
  const app = criarAplicacao({ repo, orquestrador: { agendar: async () => {}, cancelar: async () => [] }, config });
  const pdf = (n) => ({ name: n, arrayBuffer: async () => Buffer.from(`%PDF-1.4 ${n}`) });
  async function licitacao(nome, numero, statusAlfa, statusBeta) {
    const pregao = await repo.inserir('pregoes', { nome, numero, modalidade: 'pregao', forma: 'eletronica', status: 'parado' });
    await repo.inserir('itens', { pregao_id: pregao.id, numero: '1', descricao: 'Notebook', valor_unitario_estimado: 5000 });
    const req = await repo.inserir('requisitos', { pregao_id: pregao.id, codigo: 'I1-001', item_numero: '1', categoria: 'TECNICO', escopo: 'ITEM', status_validacao: 'validado', atributo: 'certificacao_epeat', obrigatorio: true, origem: { trecho: 'EPEAT Silver' } });
    const pa = await app.enviarProposta(pregao.id, { cnpj: '11.111.111/0001-11', razao_social: 'ALFA' }, pdf(`a-${numero}.pdf`));
    const ia = await repo.inserir('itens_proposta', { proposta_id: pa.id, pregao_id: pregao.id, item_numero: '1', valor_unitario: 4500 });
    await repo.inserir('avaliacoes', { pregao_id: pregao.id, requisito_id: req.id, item_proposta_id: ia.id, status: statusAlfa });
    if (statusBeta) {
      const pb = await app.enviarProposta(pregao.id, { cnpj: '22.222.222/0001-22', razao_social: 'BETA' }, pdf(`b-${numero}.pdf`));
      const ib = await repo.inserir('itens_proposta', { proposta_id: pb.id, pregao_id: pregao.id, item_numero: '1', valor_unitario: 5200 });
      await repo.inserir('avaliacoes', { pregao_id: pregao.id, requisito_id: req.id, item_proposta_id: ib.id, status: statusBeta });
    }
    return pregao;
  }
  await licitacao('Notebooks 2025', '10/2025', 'NÃO ATENDE');
  const atual = await licitacao('Notebooks 2026', '71/2026', 'NÃO ATENDE', 'ATENDE');

  const r = await app.analiseDaLicitacao(atual.id);
  const alfa = r.empresas.find((e) => e.empresa.razao_social === 'ALFA');
  const beta = r.empresas.find((e) => e.empresa.razao_social === 'BETA');
  assert.equal(alfa.historico.outras_licitacoes, 1);
  assert.equal(alfa.historico.licitacoes[0].nome, 'PE 10/2025');
  assert.equal(alfa.historico.aderencia_media, 0);
  assert.deepEqual(alfa.historico.falhas_recorrentes, [{ atributo: 'certificacao epeat', vezes: 2 }]);
  assert.equal(beta.historico.outras_licitacoes, 0);
  assert.equal(r.itens[0].menor_preco_aceitavel, 5200, 'o preço da ALFA não conta: ela não atende');
  assert.equal(r.itens[0].diferenca_pct, 4);
  await assert.rejects(app.analiseDaLicitacao('nao-existe'), /Licitação não encontrada/);
});
