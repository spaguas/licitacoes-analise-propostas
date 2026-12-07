// POC catálogo: testes unitários da identidade compartilhada (shared/item-identity.js).
// Rastreabilidade com o SRS entre colchetes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  chaveDeIdentidade,
  gerarItemId,
  lerChave,
  lerNumeracao,
  limparCodigo,
  mesmaIdentidade,
  mesmoValorNumerico,
  normalizarNome,
  rotuloOficial,
  semelhancaNomes,
} from '../../shared/item-identity.js';

test('[RF-04] "003" e "3" são códigos diferentes', () => {
  assert.notEqual(chaveDeIdentidade({ numero: '003' }), chaveDeIdentidade({ numero: '3' }));
  assert.equal(mesmaIdentidade({ numero: '003' }, { numero: '3' }), false);
});

test('[RF-04] a pontuação faz parte do código', () => {
  assert.notEqual(chaveDeIdentidade({ numero: '1.2' }), chaveDeIdentidade({ numero: '1-2' }));
  assert.notEqual(chaveDeIdentidade({ numero: '1.2' }), chaveDeIdentidade({ numero: '12' }));
});

test('[RF-04] a hierarquia grupo/item faz parte da identidade', () => {
  assert.notEqual(chaveDeIdentidade({ lote: '1', numero: '1' }), chaveDeIdentidade({ lote: '2', numero: '1' }));
  assert.notEqual(chaveDeIdentidade({ lote: '01', numero: '1' }), chaveDeIdentidade({ lote: '1', numero: '1' }));
  assert.notEqual(chaveDeIdentidade({ lote: '1', numero: '1' }), chaveDeIdentidade({ numero: '1' }));
});

test('[RF-04] limparCodigo só mexe em espaços, nunca em zeros', () => {
  assert.equal(limparCodigo('  003 '), '003');
  assert.equal(limparCodigo('1 .  2'), '1 . 2');
  assert.equal(limparCodigo(''), null);
  assert.equal(limparCodigo(null), null);
  assert.equal(limparCodigo(0), '0');
});

test('[RF-05] item sem número: o nome determina a identidade (sem acento, caixa ou pontuação)', () => {
  assert.equal(
    chaveDeIdentidade({ nome: 'Licença de Software, anual' }),
    chaveDeIdentidade({ nome: 'licenca de  software anual' }),
  );
  assert.notEqual(chaveDeIdentidade({ nome: 'Notebook' }), chaveDeIdentidade({ nome: 'Monitor' }));
  assert.equal(normalizarNome('  Água  Mineral (500ml) '), 'agua mineral 500ml');
});

test('[RF-05] com número, o nome não muda a identidade', () => {
  assert.equal(chaveDeIdentidade({ numero: '7', nome: 'Mesa' }), chaveDeIdentidade({ numero: '7', nome: 'Mesa redonda' }));
});

test('item sem número e sem nome não tem identidade', () => {
  assert.throws(() => chaveDeIdentidade({}), /sem número e sem nome/);
});

test('lerChave devolve o tipo e os valores', () => {
  assert.deepEqual(lerChave(chaveDeIdentidade({ lote: '02', numero: '003' })), { tipo: 'NUMERO', lote: '02', valor: '003' });
  assert.deepEqual(lerChave(chaveDeIdentidade({ nome: 'Cadeira' })), { tipo: 'NOME', lote: null, valor: 'cadeira' });
});

test('[RF-04] lerNumeracao preserva zeros e hierarquia e tira só a pontuação de fim de frase', () => {
  assert.deepEqual(lerNumeracao('Lote 02 - Item 003.'), { lote: '02', item: '003' });
  assert.deepEqual(lerNumeracao('Grupo nº 1, item 3.1;'), { lote: '1', item: '3.1' });
  assert.deepEqual(lerNumeracao('ITEM N. 007'), { lote: null, item: '007' });
  assert.deepEqual(lerNumeracao('Proposta comercial'), { lote: null, item: null });
});

test('mesmoValorNumerico só sugere (003 x 3), nunca diz que são iguais quando já são idênticos', () => {
  assert.equal(mesmoValorNumerico('003', '3'), true);
  assert.equal(mesmoValorNumerico('1.02', '1.2'), true);
  assert.equal(mesmoValorNumerico('3', '3'), false);
  assert.equal(mesmoValorNumerico('3', '4'), false);
  assert.equal(mesmoValorNumerico('1.2', '12'), false);
});

test('semelhancaNomes vai de 0 a 1 e reconhece variações pequenas', () => {
  assert.equal(semelhancaNomes('Notebook', 'NOTEBOOK'), 1);
  assert.ok(semelhancaNomes('Monitor 24 polegadas', 'Monitor de 24 polegadas') >= 0.75);
  assert.ok(semelhancaNomes('Notebook corporativo', 'Cadeira giratória') < 0.2);
  assert.equal(semelhancaNomes('', 'x'), 0);
});

test('[RF-03] item_id é determinístico por extração e muda entre extrações', () => {
  const k = chaveDeIdentidade({ numero: '1' });
  assert.equal(gerarItemId('ex1', k), gerarItemId('ex1', k));
  assert.notEqual(gerarItemId('ex1', k), gerarItemId('ex2', k));
  assert.match(gerarItemId('ex1', k), /^it_[0-9a-f]{8}$/);
  assert.throws(() => gerarItemId('', k));
});

test('[RF-08] rótulo oficial usa "Grupo" e é montado só com dados do catálogo', () => {
  assert.equal(rotuloOficial({ lote_oficial: '02', numero_oficial: '003', nome_oficial: 'Notebook' }), 'Grupo 02 · Item 003 · Notebook');
  assert.equal(rotuloOficial({ nome_oficial: 'Licença anual' }), 'Licença anual');
});

test('o módulo compartilhado não depende de Node (pode ir para o navegador)', async () => {
  const { readFile } = await import('node:fs/promises');
  const fonte = await readFile(new URL('../../shared/item-identity.js', import.meta.url), 'utf8');
  assert.doesNotMatch(fonte, /from ['"]node:|require\(|process\.|Buffer\b|window\.|document\./);
});
