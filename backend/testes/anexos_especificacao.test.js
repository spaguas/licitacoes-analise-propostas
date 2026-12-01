// Anexos de especificação técnica por item (TR 262101/2026 da SP Águas: "10. Anexo I - Adaptador HDMI para VGA" ...).
// Os dados de testes/dados/tr_262101_anexos.json são a saída real do pdf-worker para esse TR.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { criarRepositorioMemoria } from '../src/db/repositorio.js';
import { criarEtapas } from '../src/pipeline/etapas.js';
import { criarEmbedder } from '../src/ia/embeddings.js';
import { ligarAnexosAosItens, conflitosDosAnexos, parecenca } from '../src/nucleo/anexos.js';
import { avaliar, STATUS } from '../src/nucleo/regras.js';

const TR = JSON.parse(readFileSync(new URL('./dados/tr_262101_anexos.json', import.meta.url), 'utf8'));
const itensDaTabela = TR.tabelas_itens[0].itens.map((i) => ({ numero: i.item, descricao: i.descricao, quantidade: i.quantidade, anexo: i.anexo }));

test('a tabela de itens do TR vem inteira (23 itens, mesmo quebrada entre páginas) e com a coluna ANEXO', () => {
  assert.equal(TR.tabelas_itens[0].itens.length, 23);
  const fonte = TR.tabelas_itens[0].itens.find((i) => i.item === '10');
  assert.deepEqual([fonte.descricao, fonte.anexo, fonte.quantidade, fonte.valor_unitario_estimado], ['FONTE DE ALIMENTAÇÃO', 'X', 57, 950]);
});

test('o anexo X traz as exigências da fonte, com a lista de conectores numa linha só', () => {
  const x = TR.anexos_especificacao.find((a) => a.romano === 'X');
  const textos = x.linhas.map((l) => l.texto);
  assert.ok(textos.includes('POTÊNCIA: No mínimo 800W'));
  assert.ok(textos.includes('CERTIFICAÇÃO: 80 PLUS GOLD ou equivalente'));
  assert.ok(textos.some((t) => /^CONECTORES: No mínimo 1 x M\/B 20\+4 pinos; .*No mínimo 4 x SATA$/.test(t)));
  assert.ok(!textos.some((t) => /QUANTIDADE/.test(t)), 'quantidade não é exigência técnica');
});

test('cada anexo é ligado ao item certo pelo nome, mesmo com a numeração errada do TR', () => {
  const r = ligarAnexosAosItens(TR.anexos_especificacao, itensDaTabela);
  assert.equal(r.ligacoes.length, 23);
  assert.deepEqual(r.semItem, []);
  const de = (n) => r.ligacoes.find((l) => l.item.numero === n).anexo;
  assert.equal(de('10').nome, 'Fonte de alimentação ATX');
  assert.equal(de('8').nome, 'Conector keystone RJ45 Cat6');
  assert.equal(de('9').nome, 'Conector RJ45 Cat6 blindado');
  assert.equal(de('14').nome, 'NVME 500GB'); // o TR chama de Anexo XV, a tabela diz XIV
  assert.equal(de('18').nome, 'Processador'); // o TR tem dois "Anexo XIX"
  assert.equal(de('19').nome, 'Placa mãe');
  const campos = conflitosDosAnexos(r, 'TR.pdf').map((c) => c.campo);
  assert.deepEqual(campos.sort(), ['Anexo de especificação do item 14', 'Anexo de especificação do item 17', 'Anexo de especificação do item 18', 'Anexo de especificação do item 23'].sort());
});

test('anexo que serve igualmente para dois itens não é ligado sozinho', () => {
  const anexos = [{ romano: 'I', nome: 'Cabo HDMI', objeto: 'CABO HDMI', quantidade: null, pagina: 1, linhas: [{ texto: 'X: y' }] }];
  const r = ligarAnexosAosItens(anexos, [{ numero: '1', descricao: 'CABO HDMI 2 M' }, { numero: '2', descricao: 'CABO HDMI 10 M' }]);
  assert.equal(r.ligacoes.length, 0);
  assert.equal(r.semItem[0].ambiguo, true);
  assert.ok(parecenca('MEMÓRIA RAM DDR4-2666 8 GB', 'Memória RAM DDR4-2666 8GB') === 1);
});

test('ler o TR gera as linhas por item a partir dos anexos e agenda a extração de requisitos', async () => {
  const repo = criarRepositorioMemoria();
  const pregao = await repo.inserir('pregoes', { nome: 'PE 71/2026' });
  const doc = await repo.inserir('documentos', { pregao_id: pregao.id, papel: 'tr', publico: true, nome_arquivo: 'TR_OUTRO262101_000269_2026_3.pdf', caminho: 'x' });
  const pdfWorker = { analisarEdital: async () => ({
    conversao: { paginas: [{ pagina: 1, texto: 'TR' }], paginas_sem_texto: [] }, metadados: {}, partes: TR.partes,
    tabelas_itens: TR.tabelas_itens, capitulos: [], esqueleto: { sem_marcadores: false, blocos: {} }, anexos_especificacao: TR.anexos_especificacao,
  }) };
  const config = { e3LinhasPorLote: 15, capitulosGerais: [], capitulosHabilitacao: [], rotas: {} };
  const etapas = criarEtapas({ repo, roteador: null, pdfWorker, config, lerArquivo: async () => Buffer.from('%PDF'), embedder: criarEmbedder({ ollamaUrl: 'http://x', modelo: 'x', fetchImpl: async () => { throw new Error('off'); } }) });
  const agendadas = [];
  await etapas.analisar_documento({ pregao_id: pregao.id, payload: { documento_id: doc.id } }, { agendar: async (...a) => agendadas.push(a), progresso: async () => {} });

  assert.equal((await repo.buscar('itens', { pregao_id: pregao.id })).length, 23);
  const doItem10 = (await repo.buscar('linhas_esqueleto', { pregao_id: pregao.id, item_numero: '10' })).map((l) => [l.codigo, l.texto]);
  assert.ok(doItem10.some(([c, t]) => c === 'item_10-AX-L002' && t === 'POTÊNCIA: No mínimo 800W'), JSON.stringify(doItem10.slice(0, 3)));
  const e3 = agendadas.filter(([, tipo]) => tipo === 'e3_lote');
  assert.equal(new Set(e3.map(([, , , p]) => p.item_numero)).size, 23, 'uma extração por item (cada anexo cabe num lote)');
  const conflitos = await repo.buscar('conflitos', { pregao_id: pregao.id });
  assert.ok(conflitos.some((c) => c.campo === 'Anexo de especificação do item 23'));
});

test('exigência do anexo ausente na proposta fica como faltante (não comprovado), como na habilitação', () => {
  const r = avaliar({ tipo: 'numerico', atributo: 'potencia', operador: '>=', valor: 800, unidade: 'W', obrigatorio: true }, null, {}, {});
  assert.equal(r.status, STATUS.NAO_COMPROVADO);
  assert.equal(r.faltante, true);
});
