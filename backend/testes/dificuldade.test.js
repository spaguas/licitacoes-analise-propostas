import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linhasBasicas } from '../src/nucleo/dificuldade.js';

const L = (...t) => t.map((texto, i) => ({ id: `L${i}`, texto }));

test('linhas curtas e diretas do TR são básicas (vão para o Gemini)', () => {
  assert.equal(linhasBasicas(L('COR: preta', 'GARANTIA: No mínimo 12 meses', 'INTERFACE: USB 3.0')), true);
});

test('condição, faixa, remissão ou linha longa mandam o lote para as IAs pagas', () => {
  assert.equal(linhasBasicas(L('COR: preta', 'Fonte de 800W, exceto quando houver placa de vídeo dedicada')), false);
  assert.equal(linhasBasicas(L('Tensão entre 100 e 240 V')), false);
  assert.equal(linhasBasicas(L('Conforme especificado no item 5.2.1')), false);
  assert.equal(linhasBasicas(L('x'.repeat(200))), false);
  assert.equal(linhasBasicas([]), false);
});
