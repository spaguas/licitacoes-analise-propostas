// Obrigações de preenchimento da proposta são conferidas nos campos extraídos, seja qual for o tipo que a IA deu.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { avaliar, rotulosDosCamposDaProposta, STATUS } from '../src/nucleo/regras.js';
import { semTravessao } from '../src/servicos/textos.js';

const trecho = '5.1. O licitante deverá enviar sua proposta mediante o preenchimento, no sistema eletrônico, dos seguintes campos: 5.1.1. Valor unitário e total do item; 5.1.2. Marca; 5.1.3. Fabricante;';
const geral = (tipo, extra = {}) => ({ tipo, categoria: 'TECNICO', item_numero: null, atributo: 'campos_preenchimento', origem: { trecho }, ...extra });
const keystone = { marca: 'Keystone', modelo: 'Keystone', fabricante: null, quantidade: 100, valor_unitario: 3.7 };

test('Pregão 71/2026: requisito 5.1 marcado como texto_livre não vira "não informa"', () => {
  for (const tipo of ['texto_livre', 'booleano', 'campos_proposta']) {
    const r = avaliar(geral(tipo), null, keystone, {});
    assert.equal(r.status, STATUS.PARCIAL, tipo);
    assert.match(r.justificativa, /Falta: Fabricante/);
    assert.match(r.evidencia_campos, /Marca: Keystone/);
    assert.match(r.evidencia_campos, /Valor unitário: R\$\s?3,70/);
  }
});

test('com fabricante informado, atende', () => {
  const r = avaliar(geral('texto_livre'), null, { ...keystone, fabricante: 'Keystone Ltda' }, {});
  assert.equal(r.status, STATUS.ATENDE);
});

test('campos_proposta sem lista de opções usa os campos citados no trecho', () => {
  assert.deepEqual(rotulosDosCamposDaProposta(geral('campos_proposta', { opcoes: null })), ['Valor unitário', 'Valor total', 'Marca', 'Fabricante']);
});

test('não confunde especificação técnica nem pedido de documento com campos da proposta', () => {
  assert.equal(rotulosDosCamposDaProposta({ tipo: 'texto_livre', item_numero: '1', origem: { trecho: 'Informar marca, modelo e fabricante do processador' } }), null, 'requisito de item');
  assert.equal(rotulosDosCamposDaProposta({ tipo: 'booleano', item_numero: null, origem: { trecho: 'A proposta deverá conter catálogo do fabricante' } }), null, 'catálogo');
  assert.equal(rotulosDosCamposDaProposta({ tipo: 'numerico', item_numero: null, origem: { trecho: 'Garantia do fabricante de 36 meses' } }), null, 'numérico');
  assert.equal(rotulosDosCamposDaProposta({ tipo: 'texto_livre', categoria: 'HABILITACAO', item_numero: null, origem: { trecho: 'Preencher marca e fabricante' } }), null, 'habilitação');
});

test('texto sem travessão, sem mexer nas citações', () => {
  assert.equal(semTravessao('ANÁLISE TÉCNICA DA PROPOSTA — MOTIVOS DA RECUSA'), 'ANÁLISE TÉCNICA DA PROPOSTA: MOTIVOS DA RECUSA');
  assert.equal(semTravessao('1. [G-5] Geral — 5. DO PREENCHIMENTO DA PROPOSTA'), '1. [G-5] Geral: 5. DO PREENCHIMENTO DA PROPOSTA');
  assert.equal(semTravessao('Motivo: o item — conforme o TR — não atende.'), 'Motivo: o item, conforme o TR, não atende.');
  assert.equal(semTravessao('Exigido: "item 1 – Desktop"'), 'Exigido: "item 1 – Desktop"');
});
