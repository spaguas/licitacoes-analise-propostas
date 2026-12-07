// POC catálogo: testes unitários da montagem e da reconciliação local do catálogo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MOTIVO, TIPO_LINHA, buscarPorItemId, itensParaIA, montarCatalogo, pendentes, rotuloDoItem } from '../src/catalogo/catalogo.js';

const L = (tipo, numero, lote, nome, documento, pagina = 1) => ({ tipo, numero, lote, nome, documento, pagina, trecho: `trecho de ${nome}` });
const A = (...args) => L(TIPO_LINHA.AQUISICAO, ...args);
const resumo = (c) => c.itens.map((i) => [i.lote_oficial, i.numero_oficial, i.reconciliation_status]);

test('[RF-03] o catálogo nasce do edital: sem linhas, sem itens', () => {
  const c = montarCatalogo({ extracao_id: 'ex', linhas: [] });
  assert.deepEqual(c.itens, []);
  assert.deepEqual(c.conflitos, []);
});

test('[RF-03] extracao_id é obrigatório e linhas inválidas são recusadas com o motivo', () => {
  assert.throws(() => montarCatalogo({ linhas: [] }), /extracao_id/);
  assert.throws(() => montarCatalogo({ extracao_id: 'ex', linhas: [{ tipo: 'XYZ', nome: 'a', documento: 'TR' }] }), /tipo desconhecido/);
  assert.throws(() => montarCatalogo({ extracao_id: 'ex', linhas: [{ tipo: 'AQUISICAO', documento: 'TR' }] }), /sem número e sem nome/);
  assert.throws(() => montarCatalogo({ extracao_id: 'ex', linhas: [{ tipo: 'AQUISICAO', nome: 'a' }] }), /sem documento/);
});

test('[RF-03] cada objeto recebe catalog_id sequencial e item_id único da extração', () => {
  const c = montarCatalogo({ extracao_id: 'pe54', linhas: [A('1', null, 'Desktop', 'EDITAL'), A('2', null, 'Monitor', 'EDITAL')] });
  assert.deepEqual(c.itens.map((i) => i.catalog_id), ['pe54#001', 'pe54#002']);
  assert.equal(new Set(c.itens.map((i) => i.item_id)).size, 2);
  const outra = montarCatalogo({ extracao_id: 'pe55', linhas: [A('1', null, 'Desktop', 'EDITAL')] });
  assert.notEqual(outra.itens[0].item_id, c.itens[0].item_id);
});

test('[RF-04] itens 003 e 3 continuam separados', () => {
  const c = montarCatalogo({ extracao_id: 'ex', linhas: [A('003', null, 'Notebook', 'EDITAL'), A('3', null, 'Monitor', 'EDITAL')] });
  assert.deepEqual(resumo(c), [[null, '003', 'CONCILIADO'], [null, '3', 'CONCILIADO']]);
});

test('[RF-04] mesmo número em grupos diferentes são objetos diferentes', () => {
  const c = montarCatalogo({ extracao_id: 'ex', linhas: [A('1', '1', 'Desktop', 'EDITAL'), A('1', '2', 'Desktop', 'EDITAL')] });
  assert.equal(c.itens.length, 2);
  assert.equal(pendentes(c).length, 0);
});

test('[RF-06] componentes e características não criam itens adicionais', () => {
  const c = montarCatalogo({
    extracao_id: 'ex',
    linhas: [
      A('1', null, 'Kit de videoconferência', 'EDITAL'),
      L(TIPO_LINHA.COMPONENTE, null, null, 'Câmera PTZ', 'TR'),
      L(TIPO_LINHA.COMPONENTE, null, null, 'Microfone de mesa', 'TR'),
      L(TIPO_LINHA.CARACTERISTICA, null, null, 'Resolução 4K', 'TR'),
    ],
  });
  assert.equal(c.itens.length, 1);
  assert.equal(c.ignoradas.length, 3);
  assert.match(c.ignoradas[0].motivo, /não cria item/);
});

test('[RF-07] edital e TR com o mesmo número e nomes compatíveis viram um objeto só, com as duas evidências', () => {
  const c = montarCatalogo({ extracao_id: 'ex', linhas: [A('1', null, 'Notebook corporativo', 'EDITAL', 10), A('1', null, 'NOTEBOOK Corporativo', 'TR', 3)] });
  assert.equal(c.itens.length, 1);
  assert.deepEqual(c.itens[0].documentos, ['EDITAL', 'TR']);
  assert.equal(c.itens[0].evidencias.length, 2);
  assert.equal(c.itens[0].nome_oficial, 'Notebook corporativo', 'o nome do edital tem preferência');
});

test('[RF-07] mesmo número com nomes incompatíveis: candidatos separados e PENDENTE', () => {
  const c = montarCatalogo({ extracao_id: 'ex', linhas: [A('2', null, 'Notebook', 'EDITAL'), A('2', null, 'Cadeira giratória', 'TR')] });
  assert.equal(c.itens.length, 2);
  assert.ok(c.itens.every((i) => i.reconciliation_status === 'PENDENTE'));
  assert.equal(c.conflitos.length, 1);
  assert.equal(c.conflitos[0].motivo, MOTIVO.MESMO_NUMERO_NOMES_DIFERENTES);
  assert.deepEqual(c.conflitos[0].catalog_ids, c.itens.map((i) => i.catalog_id));
  assert.notEqual(c.itens[0].item_id, c.itens[1].item_id);
});

test('[RF-07] TR sem número, mas com o nome de um item numerado: conciliado no item numerado', () => {
  const c = montarCatalogo({ extracao_id: 'ex', linhas: [A('3', null, 'Monitor 24 polegadas', 'EDITAL'), A(null, null, 'Monitor de 24 polegadas', 'TR')] });
  assert.equal(c.itens.length, 1);
  assert.equal(c.itens[0].numero_oficial, '3');
  assert.equal(c.itens[0].reconciliation_status, 'CONCILIADO');
  assert.equal(c.itens[0].reconciliacoes_automaticas[0].de, 'sem número');
});

test('[RF-07] TR sem número parecido com dois itens numerados: PENDENTE', () => {
  const c = montarCatalogo({
    extracao_id: 'ex',
    linhas: [A('1', null, 'Monitor 24 polegadas', 'EDITAL'), A('2', null, 'Monitor 27 polegadas', 'EDITAL'), A(null, null, 'Monitor polegadas', 'TR')],
  });
  assert.equal(pendentes(c).length, 3);
  assert.equal(c.conflitos[0].motivo, MOTIVO.NOME_AMBIGUO);
});

test('[RF-07] TR omite o grupo: conciliado quando só um grupo tem aquele número e nome', () => {
  const c = montarCatalogo({ extracao_id: 'ex', linhas: [A('1', '2', 'Switch 24 portas', 'EDITAL'), A('1', null, 'Switch 24 portas', 'TR')] });
  assert.deepEqual(resumo(c), [['2', '1', 'CONCILIADO']]);
});

test('[RF-07] TR omite o grupo e o número existe em dois grupos com o mesmo nome: PENDENTE', () => {
  const c = montarCatalogo({
    extracao_id: 'ex',
    linhas: [A('1', '1', 'Switch 24 portas', 'EDITAL'), A('1', '2', 'Switch 24 portas', 'EDITAL'), A('1', null, 'Switch 24 portas', 'TR')],
  });
  assert.equal(c.itens.length, 3);
  assert.equal(pendentes(c).length, 3);
  assert.equal(c.conflitos[0].motivo, MOTIVO.GRUPO_AMBIGUO);
});

test('[RF-07] mesmo nome e números diferentes no MESMO documento: itens distintos (cota principal e reservada)', () => {
  const c = montarCatalogo({ extracao_id: 'ex', linhas: [A('5', null, 'Cadeira giratória', 'EDITAL'), A('6', null, 'Cadeira giratória', 'EDITAL')] });
  assert.equal(c.itens.length, 2);
  assert.equal(pendentes(c).length, 0);
});

test('[RF-07] mesmo nome e número diferente entre edital e TR: numeração divergente, PENDENTE', () => {
  const c = montarCatalogo({ extracao_id: 'ex', linhas: [A('7', null, 'Mesa de reunião', 'EDITAL'), A('8', null, 'Mesa de reunião', 'TR')] });
  assert.equal(pendentes(c).length, 2);
  assert.equal(c.conflitos[0].motivo, MOTIVO.NUMERACAO_DIVERGENTE);
});

test('[RF-05] itens sem número com nomes quase iguais em documentos diferentes viram um só', () => {
  const c = montarCatalogo({ extracao_id: 'ex', linhas: [A(null, null, 'Licença de antivírus anual', 'EDITAL'), A(null, null, 'Licenças de antivírus anual', 'TR')] });
  assert.equal(c.itens.length, 1);
  assert.equal(c.itens[0].reconciliation_status, 'CONCILIADO');
});

test('[RF-05] itens sem número com nomes só parecidos em documentos diferentes: PENDENTE', () => {
  const c = montarCatalogo({ extracao_id: 'ex', linhas: [A(null, null, 'Serviço de limpeza predial', 'EDITAL'), A(null, null, 'Serviço de manutenção predial', 'TR')] });
  assert.equal(pendentes(c).length, 2);
  assert.equal(c.conflitos[0].motivo, MOTIVO.NOMES_PARECIDOS);
});

test('[RF-08] a IA recebe só item_id e descrição; rótulos vêm do catálogo', () => {
  const c = montarCatalogo({ extracao_id: 'ex', linhas: [A('003', '02', 'Notebook', 'EDITAL')] });
  const [paraIA] = itensParaIA(c);
  assert.deepEqual(Object.keys(paraIA).sort(), ['descricao', 'item_id']);
  assert.equal(rotuloDoItem(c, paraIA.item_id).rotulo, 'Grupo 02 · Item 003 · Notebook');
  assert.equal(rotuloDoItem(c, 'it_00000000'), null);
  assert.equal(buscarPorItemId(c, paraIA.item_id).catalog_id, 'ex#001');
});

test('a montagem é determinística (mesma entrada, mesmo catálogo)', () => {
  const linhas = [A('1', null, 'Desktop', 'EDITAL'), A('2', null, 'Notebook', 'TR'), A('2', null, 'Cadeira', 'EDITAL')];
  assert.deepEqual(montarCatalogo({ extracao_id: 'ex', linhas }), montarCatalogo({ extracao_id: 'ex', linhas }));
});

test('[RF-07] conflitos encadeados viram um só conflito, para revisão conjunta das evidências', () => {
  const c = montarCatalogo({
    extracao_id: 'ex',
    linhas: [A('7', null, 'Mesa de reunião', 'EDITAL'), A('7', null, 'Cadeira giratória', 'TR'), A('8', null, 'Mesa de reunião', 'TR'), A('8', null, 'Armário de aço', 'EDITAL')],
  });
  assert.equal(c.conflitos.length, 1);
  assert.equal(c.conflitos[0].catalog_ids.length, 4);
  assert.equal(pendentes(c).length, 4);
});

test('buscarPorCatalogId encontra o objeto ou devolve null', async () => {
  const { buscarPorCatalogId } = await import('../src/catalogo/catalogo.js');
  const c = montarCatalogo({ extracao_id: 'ex', linhas: [A('1', null, 'Desktop', 'EDITAL')] });
  assert.equal(buscarPorCatalogId(c, 'ex#001').nome_oficial, 'Desktop');
  assert.equal(buscarPorCatalogId(c, 'ex#002'), null);
});
