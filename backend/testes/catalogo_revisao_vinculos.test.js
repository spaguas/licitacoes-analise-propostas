// POC catálogo: testes unitários da revisão humana de conflitos e dos vínculos com documentos do fornecedor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TIPO_LINHA, montarCatalogo, pendentes } from '../src/catalogo/catalogo.js';
import { CATEGORIA, ESCOPO, atualizarAposRevisao, normalizarRequisitos, requisitosParaAnalise } from '../src/catalogo/requisitos.js';
import { DECISAO, evidenciasDoConflito, resolverConflito } from '../src/catalogo/revisao.js';
import { REJEICAO_VINCULO, buscarPorNumeracao, vincularDocumentoFornecedor } from '../src/catalogo/vinculos.js';

const A = (numero, lote, nome, documento, pagina = 1) => ({ tipo: TIPO_LINHA.AQUISICAO, numero, lote, nome, documento, pagina, trecho: nome });
const EV = { documento: 'TR', pagina: 2, trecho: 'trecho' };

function divergente() {
  return montarCatalogo({ extracao_id: 'ex', linhas: [A('7', null, 'Mesa de reunião', 'EDITAL', 12), A('8', null, 'Mesa de reunião', 'TR', 5)] });
}

test('[RF-11] a revisão mostra as evidências dos candidatos lado a lado', () => {
  const c = divergente();
  const ev = evidenciasDoConflito(c, c.conflitos[0].conflito_id);
  assert.deepEqual(ev.map((e) => [e.rotulo, e.documentos.join(), e.evidencias[0].pagina]), [
    ['Item 7 · Mesa de reunião', 'EDITAL', 12],
    ['Item 8 · Mesa de reunião', 'TR', 5],
  ]);
  assert.throws(() => evidenciasDoConflito(c, 'cf_999'), /não encontrado/);
});

test('[RF-11] MESCLAR mantém o candidato escolhido, junta evidências e devolve o mapa de item_ids', () => {
  const c = divergente();
  const [edital, tr] = c.itens;
  const { catalogo, mapaItemIds } = resolverConflito(c, {
    conflito_id: c.conflitos[0].conflito_id,
    decisao: DECISAO.MESCLAR,
    manter: edital.catalog_id,
    usuario: 'renata',
    justificativa: 'A planilha do edital é a numeração oficial; o TR repetiu o item com número errado.',
    quando: '2026-12-04T10:00:00Z',
  });
  assert.equal(catalogo.itens.length, 1);
  assert.equal(catalogo.itens[0].reconciliation_status, 'CONCILIADO');
  assert.deepEqual(catalogo.itens[0].documentos, ['EDITAL', 'TR']);
  assert.deepEqual(mapaItemIds, { [tr.item_id]: edital.item_id });
  assert.equal(catalogo.conflitos.length, 0);
  assert.equal(catalogo.historico[0].usuario, 'renata');
  assert.equal(c.itens.length, 2, 'o catálogo original não é alterado');
});

test('[RF-11] SEPARAR mantém os dois objetos, agora conciliados', () => {
  const c = divergente();
  const { catalogo } = resolverConflito(c, { conflito_id: c.conflitos[0].conflito_id, decisao: DECISAO.SEPARAR, usuario: 'renata', justificativa: 'São mesas diferentes.' });
  assert.equal(catalogo.itens.length, 2);
  assert.equal(pendentes(catalogo).length, 0);
});

test('[RF-11] a revisão exige usuário, justificativa, decisão válida e "manter" entre os candidatos', () => {
  const c = divergente();
  const id = c.conflitos[0].conflito_id;
  assert.throws(() => resolverConflito(c, { conflito_id: id, decisao: DECISAO.SEPARAR, justificativa: 'x' }), /usuário/);
  assert.throws(() => resolverConflito(c, { conflito_id: id, decisao: DECISAO.SEPARAR, usuario: 'r', justificativa: ' ' }), /justificativa/);
  assert.throws(() => resolverConflito(c, { conflito_id: id, decisao: 'APAGAR', usuario: 'r', justificativa: 'x' }), /Decisão inválida/);
  assert.throws(() => resolverConflito(c, { conflito_id: id, decisao: DECISAO.MESCLAR, manter: 'ex#999', usuario: 'r', justificativa: 'x' }), /manter/);
  assert.throws(() => resolverConflito(c, { conflito_id: 'cf_999', decisao: DECISAO.SEPARAR, usuario: 'r', justificativa: 'x' }), /não encontrado/);
});

test('[RF-10][RF-11] fluxo completo: requisito do item pendente entra na análise só depois da revisão', () => {
  const c = divergente();
  const [edital, tr] = c.itens;
  const { aceitos } = normalizarRequisitos(c, [
    { texto: 'Tampo em MDF 25 mm', escopo: ESCOPO.ITEM, categoria: CATEGORIA.TECNICA, item_id: tr.item_id, evidencia: EV },
  ]);
  assert.equal(requisitosParaAnalise(aceitos).length, 0);
  const { catalogo, mapaItemIds } = resolverConflito(c, { conflito_id: c.conflitos[0].conflito_id, decisao: DECISAO.MESCLAR, manter: edital.catalog_id, usuario: 'r', justificativa: 'x' });
  const depois = atualizarAposRevisao(catalogo, aceitos, mapaItemIds);
  assert.equal(requisitosParaAnalise(depois).length, 1);
  assert.equal(depois[0].item_id, edital.item_id);
  assert.equal(depois[0].item_rotulo, 'Item 7 · Mesa de reunião');
});

test('[RF-14] documento do fornecedor só se vincula a objetos do catálogo; rótulo vem do backend', () => {
  const c = montarCatalogo({ extracao_id: 'ex', linhas: [A('1', '1', 'Desktop', 'EDITAL'), A('2', null, 'Notebook', 'EDITAL'), A('2', null, 'Cadeira', 'TR')] });
  const outro = montarCatalogo({ extracao_id: 'outra', linhas: [A('1', '1', 'Desktop', 'EDITAL')] });
  const [desktop, pend] = c.itens;
  const r = vincularDocumentoFornecedor(c, { documento_id: 'doc-1', cnpj: '00.000.000/0001-00', item_ids: [desktop.item_id, desktop.item_id, pend.item_id, outro.itens[0].item_id, null] });
  assert.deepEqual(r.vinculos.map((v) => [v.rotulo, v.item_pendente]), [['Grupo 1 · Item 1 · Desktop', false], ['Item 2 · Notebook', true]]);
  assert.deepEqual(r.rejeitados.map((x) => x.motivo), [REJEICAO_VINCULO.FORA_DO_CATALOGO, REJEICAO_VINCULO.SEM_ITEM_ID]);
  assert.throws(() => vincularDocumentoFornecedor(c, { item_ids: [] }), /documento_id/);
});

test('[RF-15] busca por numeração é exata: "Item 3" não vira "Item 003", só gera sugestão', () => {
  const c = montarCatalogo({ extracao_id: 'ex', linhas: [A('003', '02', 'Notebook', 'EDITAL'), A('004', '02', 'Monitor', 'EDITAL')] });
  const exato = buscarPorNumeracao(c, 'Grupo 02 - Item 003');
  assert.equal(exato.encontrado, c.itens[0].item_id);
  const aproximado = buscarPorNumeracao(c, 'Lote 2, item 3');
  assert.equal(aproximado.encontrado, null);
  assert.deepEqual(aproximado.sugestoes.map((s) => s.rotulo), ['Grupo 02 · Item 003 · Notebook']);
  assert.deepEqual(buscarPorNumeracao(c, 'Proposta comercial'), { encontrado: null, sugestoes: [] });
  assert.equal(buscarPorNumeracao(c, { lote: '02', item: '004' }).encontrado, c.itens[1].item_id);
});

test('[RF-15] numeração repetida em grupos diferentes sem grupo informado: ambíguo, sem vínculo automático', () => {
  const c = montarCatalogo({ extracao_id: 'ex', linhas: [A('1', '1', 'Desktop', 'EDITAL'), A('1', '2', 'Desktop', 'EDITAL')] });
  const r = buscarPorNumeracao(c, 'Item 1');
  assert.equal(r.encontrado, null);
  assert.equal(r.ambiguos.length, 2);
});
