// O E3b (requisitos em texto corrido) não perde o capítulo inteiro por pequenos erros da IA:
// o atributo é padronizado, o tipo incompleto vira texto livre e o requisito inventado é descartado sozinho.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { atributoPadrao, separarE3b, validarE3bTolerante } from '../src/ia/validacoes.js';

const TEXTO = '4.1. Os equipamentos deverão ter garantia mínima de 12 meses. 4.2. A entrega será feita em até 30 dias corridos. 4.3. Os produtos deverão ser novos e de primeiro uso.';

test('atributo com acento e espaço é padronizado', () => {
  assert.equal(atributoPadrao('Garantia Mínima'), 'garantia_minima');
  assert.equal(atributoPadrao('  Prazo de entrega (dias) '), 'prazo_de_entrega_dias');
});

test('a resposta do erro da tela passa: atributo com acento e numérico sem valor', () => {
  const json = { requisitos: [
    { atributo: 'Garantia mínima', tipo: 'numerico', valor: 12, operador: '>=', trecho: 'garantia mínima de 12 meses' },
    { atributo: 'prazo de entrega', tipo: 'numerico', valor: null, operador: '<=', trecho: 'em até 30 dias corridos' },
    { atributo: 'produto_novo', tipo: 'booleano', trecho: 'novos e de primeiro uso' },
  ] };
  assert.deepEqual(validarE3bTolerante(json, TEXTO), []);
  const { validos, descartados } = separarE3b(json, TEXTO);
  assert.equal(validos.length, 3);
  assert.equal(descartados.length, 0);
  assert.equal(validos[0].atributo, 'garantia_minima');
  assert.equal(validos[1].tipo, 'texto_livre', 'numérico sem número vira texto livre, sem inventar valor');
  assert.equal(validos[1].valor, undefined);
});

test('requisito com trecho inventado é descartado sozinho', () => {
  const json = { requisitos: [
    { atributo: 'garantia', tipo: 'texto_livre', trecho: 'garantia mínima de 12 meses' },
    { atributo: 'entrega', tipo: 'texto_livre', trecho: 'em até 30 dias corridos' },
    { atributo: 'inventado', tipo: 'texto_livre', trecho: 'instalação inclusa no preço' },
  ] };
  assert.deepEqual(validarE3bTolerante(json, TEXTO), []);
  const { validos, descartados } = separarE3b(json, TEXTO);
  assert.equal(validos.length, 2);
  assert.equal(descartados.length, 1);
});

test('mais da metade errada: recusa, e a IA tenta de novo ou passa para a reserva', () => {
  const json = { requisitos: [
    { atributo: 'garantia', tipo: 'texto_livre', trecho: 'garantia mínima de 12 meses' },
    { atributo: 'x', tipo: 'texto_livre', trecho: 'não existe 1' },
    { atributo: 'y', tipo: 'texto_livre', trecho: 'não existe 2' },
  ] };
  assert.notDeepEqual(validarE3bTolerante(json, TEXTO), []);
  assert.deepEqual(validarE3bTolerante({}, TEXTO), ['falta a lista "requisitos"']);
});
