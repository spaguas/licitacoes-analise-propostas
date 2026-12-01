// 1) A extração de requisitos (E3) não perde o lote inteiro por um erro da IA.
// 2) Itens que o TR manda ofertar juntos (processador + placa-mãe) viram um lote, com o resto julgado por item.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { criarRepositorioMemoria } from '../src/db/repositorio.js';
import { criarEtapas } from '../src/pipeline/etapas.js';
import { criarAplicacao } from '../src/servicos/aplicacao.js';
import { criarEmbedder } from '../src/ia/embeddings.js';
import { detectarAgrupamentos, numerosDeItens } from '../src/nucleo/agrupamentos.js';

const TR = JSON.parse(readFileSync(new URL('./dados/tr_262101_anexos.json', import.meta.url), 'utf8'));
const config = { e3LinhasPorLote: 15, capitulosGerais: [], capitulosHabilitacao: [], rotas: { e3_requisitos: ['ia-media', 'ia-forte'] } };
const embedder = criarEmbedder({ ollamaUrl: 'http://x', modelo: 'x', fetchImpl: async () => { throw new Error('off'); } });
// Texto real da página 13 do TR 262101/2026 (item 8.1).
const PAGINA_13 = '8.1. O fornecedor será selecionado por meio da realização de procedimento de LICITAÇÃO, na modalidade PREGÃO\n, sob a forma ELETRÔNICA, com adoção do critério de julgamento de menor preço por item para os itens 1 a 17 e\n20 a 23, e de menor preço global do lote para o agrupamento constituído pelos itens 18 – Processador e 19 – Placa-\nMãe, conforme quadro do item 1 - Condições gerais da contratação.';

// Roteador de mentira: devolve a resposta dada, passando pela validação de verdade (como o roteador real).
const roteadorQueResponde = (resposta) => ({
  executar: async ({ validar }) => {
    const erros = validar(resposta);
    if (erros.length) throw new Error(`Nenhuma IA concluiu a tarefa "e3_requisitos": ${erros.join(' / ')}`);
    return { json: resposta, alias: 'ia-media' };
  },
});

async function lerTr(roteador) {
  const repo = criarRepositorioMemoria();
  const pregao = await repo.inserir('pregoes', { nome: 'PE 71/2026' });
  const doc = await repo.inserir('documentos', { pregao_id: pregao.id, papel: 'tr', publico: true, nome_arquivo: 'TR.pdf', caminho: 'x' });
  const paginas = [{ pagina: 13, texto: PAGINA_13 }];
  const pdfWorker = { analisarEdital: async () => ({
    conversao: { paginas, paginas_sem_texto: [] }, metadados: {}, partes: TR.partes, tabelas_itens: TR.tabelas_itens,
    capitulos: [], esqueleto: { sem_marcadores: false, blocos: {} }, anexos_especificacao: TR.anexos_especificacao,
  }) };
  const etapas = criarEtapas({ repo, roteador, pdfWorker, config, lerArquivo: async () => Buffer.from('%PDF'), embedder });
  const agendadas = [];
  await etapas.analisar_documento({ pregao_id: pregao.id, payload: { documento_id: doc.id } }, { agendar: async (...a) => agendadas.push(a), progresso: async () => {} });
  return { repo, etapas, pregao, agendadas };
}

test('E3: requisito ruim é descartado e a linha sem requisito válido é copiada para revisão', async () => {
  const resposta = { requisitos: [
    { linha_id: 'item_3-AIII-L001', atributo: 'interface', tipo: 'opcao', opcoes: ['USB'], trecho: 'USB' },
    { linha_id: 'item_3-AIII-L002', atributo: 'tecnologia_wifi', tipo: 'texto_livre', trecho: 'WIFI 6 (802.11AX)' },
    { linha_id: 'item_3-AIII-L003', atributo: 'velocidade', tipo: 'texto_livre' }, // sem trecho: descartado
    { linha_id: 'item_3-AIII-L004', atributo: 'padrao_wireless', tipo: 'texto_livre', trecho: 'IEEE 802.11a/b/g/n/ac/ax' },
    { linha_id: 'item_3-AIII-L005', atributo: 'potencia', tipo: 'texto_livre', trecho: '5 GHz = 10dBm' },
    { linha_id: 'item_3-AIII-L006', atributo: 'antena', tipo: 'texto_livre', trecho: '2 x Antenas Dual-Band' },
  ] }; // L007 e L008 nem vieram
  const { repo, etapas, pregao, agendadas } = await lerTr(roteadorQueResponde(resposta));
  const [, , , payload] = agendadas.find(([, tipo, , p]) => tipo === 'e3_lote' && p.item_numero === '3');
  assert.equal(payload.codigos.length, 8, 'a linha vazia "2.1.9" do anexo III não entra');
  await etapas.e3_lote({ pregao_id: pregao.id, payload }, { progresso: async () => {} });
  const reqs = await repo.buscar('requisitos', { pregao_id: pregao.id, item_numero: '3' });
  assert.equal(reqs.length, 8, 'uma exigência por linha: 5 da IA + 3 copiadas');
  const copiados = reqs.filter((r) => r.extraido_por === 'cópia da linha (sem IA)');
  assert.deepEqual(copiados.map((r) => r.linha_codigo).sort(), ['item_3-AIII-L003', 'item_3-AIII-L007', 'item_3-AIII-L008']);
  assert.ok(copiados.every((r) => r.tipo === 'texto_livre' && r.conflito));
  assert.equal(copiados.find((r) => r.linha_codigo === 'item_3-AIII-L008').origem.trecho, 'GARANTIA: No mínimo 12 meses');
  // Pré-validação: o que a IA tipificou já vem validado; o que foi copiado sem IA espera conferência humana.
  assert.ok(reqs.filter((r) => !copiados.includes(r)).every((r) => r.status_validacao === 'validado'));
  assert.ok(copiados.every((r) => r.status_validacao === 'pendente'));
});

test('E3: se nenhuma IA concluir, as exigências do anexo continuam lá (copiadas), em vez de a etapa dar erro', async () => {
  const roteador = { executar: async () => { throw new Error('Nenhuma IA concluiu a tarefa "e3_requisitos"'); } };
  const { repo, etapas, pregao, agendadas } = await lerTr(roteador);
  const [, , , payload] = agendadas.find(([, tipo, , p]) => tipo === 'e3_lote' && p.item_numero === '10');
  await etapas.e3_lote({ pregao_id: pregao.id, payload }, { progresso: async () => {} });
  const reqs = await repo.buscar('requisitos', { pregao_id: pregao.id, item_numero: '10' });
  assert.equal(reqs.length, 11);
  assert.ok(reqs.some((r) => r.origem.trecho === 'POTÊNCIA: No mínimo 800W' && r.atributo === 'potencia'));
  assert.match(reqs[0].conflito, /Nenhuma IA conseguiu/);
});

test('agrupamento do TR: itens 18 e 19 viram o lote G1, com o trecho de prova', () => {
  assert.deepEqual(numerosDeItens('18 – Processador e 19 – Placa-Mãe'), ['18', '19']);
  assert.deepEqual(numerosDeItens('1 a 3 e 7'), ['1', '2', '3', '7']);
  const [g] = detectarAgrupamentos([{ papel: 'tr', nome_arquivo: 'TR.pdf', paginas: [{ pagina: 13, texto: PAGINA_13 }] }], Array.from({ length: 23 }, (_, i) => String(i + 1)));
  assert.deepEqual([g.lote, g.itens, g.pagina], ['G1', ['18', '19'], 13]);
  assert.match(g.trecho, /agrupamento constituído pelos itens 18/);
  assert.deepEqual(detectarAgrupamentos([{ papel: 'tr', paginas: [{ pagina: 1, texto: 'menor preço por item para os itens 1 a 17' }] }], ['1', '2']), []);
});

test('ler o TR: itens 18 e 19 ficam no lote G1, os outros isolados, e a estrutura mostra julgamento misto', async () => {
  const { repo, pregao } = await lerTr(roteadorQueResponde({ requisitos: [] }));
  const itens = await repo.buscar('itens', { pregao_id: pregao.id });
  assert.deepEqual(itens.filter((i) => i.lote).map((i) => [i.numero, i.lote]).sort(), [['18', 'G1'], ['19', 'G1']]);
  const linhasDoProcessador = await repo.buscar('linhas_esqueleto', { pregao_id: pregao.id, item_numero: '18' });
  assert.ok(linhasDoProcessador.length && linhasDoProcessador.every((l) => l.lote === 'G1'));

  const app = criarAplicacao({ repo, orquestrador: { agendar: async () => {} }, config: { uploadDir: '/tmp', maxPdfMb: 5 } });
  const painel = await app.painelPregao(pregao.id);
  const e = painel.estrutura;
  assert.equal(e.misto, true);
  assert.match(e.regra, /Julgamento por item, exceto o Grupo 1 \(itens 18 e 19\)/);
  assert.equal(e.lotes.find((l) => l.lote === 'G1').quantidade_itens, 2);
  assert.ok(!e.alertas.some((a) => /único item/.test(a)));
});
