// Pesquisa na internet sob demanda para linhas VERIFICAR EXTERNAMENTE.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { criarRepositorioMemoria } from '../src/db/repositorio.js';
import { criarAplicacao } from '../src/servicos/aplicacao.js';
import { criarEtapas } from '../src/pipeline/etapas.js';
import { criarClientePesquisaWeb, ferramentaDePesquisa } from '../src/ia/roteador.js';
import { validarPesquisaWeb } from '../src/ia/validacoes.js';

const config = { uploadDir: mkdtempSync(path.join(tmpdir(), 'licit-')), maxPdfMb: 5, ausenciaReprova: false, localTextos: 'São Paulo', rotas: {}, pesquisaWeb: { ativa: true, alias: 'ia-forte', timeoutMs: 1000 } };
const pdf = (nome) => ({ name: nome, arrayBuffer: async () => Buffer.from(`%PDF-1.4 ${nome}`) });

async function montar(respostaIA) {
  const repo = criarRepositorioMemoria();
  const tarefas = [];
  const app = criarAplicacao({ repo, orquestrador: { agendar: async (pregao_id, tipo, chave, payload) => tarefas.push({ pregao_id, tipo, chave, payload }) }, config });
  const pedidos = [];
  const pesquisaWeb = async (alias, op) => { pedidos.push({ alias, ...op }); return respostaIA(op); };
  const etapas = criarEtapas({ repo, roteador: null, pdfWorker: null, embedder: null, config, lerArquivo: null, pesquisaWeb });
  const pregao = await repo.inserir('pregoes', { nome: 'PE 71/2026', status: 'parado' });
  await repo.inserir('itens', { pregao_id: pregao.id, numero: '10', descricao: 'Fonte de alimentação' });
  const proposta = await app.enviarProposta(pregao.id, { cnpj: '52.346.736/0001-10', razao_social: 'MASO' }, pdf('p.pdf'));
  const ip = await repo.inserir('itens_proposta', { proposta_id: proposta.id, pregao_id: pregao.id, item_numero: '10', marca: 'Dmix', modelo: 'A-750', valor_unitario: 438 });
  const req = await repo.inserir('requisitos', { pregao_id: pregao.id, codigo: 'I10-001', item_numero: '10', categoria: 'TECNICO', status_validacao: 'validado', atributo: 'potencia', tipo: 'numerico', operador: '>=', valor: 750, unidade: 'W', origem: { trecho: 'Fonte com potência mínima de 750 W' } });
  const av = await repo.inserir('avaliacoes', { pregao_id: pregao.id, requisito_id: req.id, item_proposta_id: ip.id, status: 'VERIFICAR EXTERNAMENTE', justificativa: 'Conferir na ficha técnica oficial do modelo declarado (A-750).', metodo: 'regra', evidencia: { trecho: 'Fonte Dmix A-750, contato joao@maso.com' }, revisao_status: 'pendente' });
  const outra = await repo.inserir('avaliacoes', { pregao_id: pregao.id, requisito_id: 'r2', item_proposta_id: ip.id, status: 'ATENDE', revisao_status: 'pendente' });
  return { repo, app, etapas, tarefas, pedidos, proposta, av, outra };
}
const json = (o) => ({ conteudo: JSON.stringify(o), fontes: [], pesquisou: true, modelo: 'gpt-6.2-sol', tokens: 900, latenciaMs: 20000 });

test('agenda pesquisa só para as linhas VERIFICAR EXTERNAMENTE da empresa', async () => {
  const { app, tarefas, proposta, av } = await montar(() => json({}));
  tarefas.length = 0; // descarta a leitura da proposta agendada no envio
  const r = await app.pesquisarNaWeb(proposta.id);
  assert.equal(r.agendadas, 1);
  assert.equal(tarefas.length, 1);
  assert.equal(tarefas[0].tipo, 'pesquisar_externo');
  assert.equal(tarefas[0].chave, av.id);
  assert.match(tarefas[0].payload.titulo, /Pesquisa na internet · Item 10/);
});

test('resultado com fonte muda o status, guarda o anterior e manda para revisão; e-mail não vai para a pesquisa', async () => {
  const { repo, etapas, pedidos, av } = await montar(() => json({ aplicavel: true, modelo_identificado: 'Dmix A-750', status: 'ATENDE', valor_encontrado: '750 W', justificativa: 'A ficha técnica informa 750 W, igual ao mínimo exigido.', fontes: [{ titulo: 'Dmix A-750 datasheet', url: 'https://dmix.com.br/a-750' }] }));
  await etapas.pesquisar_externo({ payload: { avaliacao_id: av.id } }, { progresso: async () => {} });
  const nova = await repo.obter('avaliacoes', av.id);
  assert.equal(nova.status, 'ATENDE');
  assert.equal(nova.metodo, 'pesquisa_web');
  assert.match(nova.justificativa, /^Pesquisa na internet: A ficha técnica informa 750 W/);
  assert.equal(nova.pesquisa_web.status_anterior, 'VERIFICAR EXTERNAMENTE');
  assert.equal(nova.pesquisa_web.fontes[0].url, 'https://dmix.com.br/a-750');
  assert.equal(pedidos[0].alias, 'ia-forte');
  assert.doesNotMatch(pedidos[0].entrada, /joao@maso/);
  assert.equal((await repo.buscar('execucoes_ia', { tarefa: 'pesquisa_web' }))[0].status, 'ok');
});

test('sem fonte ou exigência geral: não muda o status, só registra o que achou', async () => {
  const { repo, etapas, av } = await montar(() => json({ aplicavel: false, status: 'VERIFICAR EXTERNAMENTE', justificativa: 'Exigência geral de compatibilidade, não é característica do modelo.', fontes: [] }));
  await etapas.pesquisar_externo({ payload: { avaliacao_id: av.id } }, { progresso: async () => {} });
  const nova = await repo.obter('avaliacoes', av.id);
  assert.equal(nova.status, 'VERIFICAR EXTERNAMENTE');
  assert.equal(nova.pesquisa_web.conclusiva, false);
  assert.equal(nova.pesquisa_web.aplicavel, false);
});

test('"ATENDE" sem URL é recusado e a IA tem uma segunda chance', async () => {
  let n = 0;
  const { repo, etapas, av } = await montar(() => { n += 1; return n === 1 ? json({ status: 'ATENDE', justificativa: 'atende', fontes: [] }) : json({ status: 'NÃO ATENDE', justificativa: 'A ficha diz 350 W.', valor_encontrado: '350 W', fontes: [{ url: 'https://dmix.com.br/a-750' }] }); });
  await etapas.pesquisar_externo({ payload: { avaliacao_id: av.id } }, { progresso: async () => {} });
  assert.equal(n, 2);
  assert.equal((await repo.obter('avaliacoes', av.id)).status, 'NÃO ATENDE');
  assert.deepEqual(validarPesquisaWeb({ status: 'ATENDE', justificativa: 'x', fontes: [] }), ['status ATENDE precisa de pelo menos uma fonte com URL']);
});

test('cliente da Responses API: manda web_search, junta texto e fontes citadas', async () => {
  let corpo;
  const fetchImpl = async (url, op) => {
    corpo = { url, ...JSON.parse(op.body) };
    return { ok: true, status: 200, json: async () => ({ model: 'gpt-6.2-sol', usage: { total_tokens: 50 }, output: [
      { type: 'web_search_call', status: 'completed' },
      { type: 'message', content: [{ type: 'output_text', text: '{"status":"ATENDE"}', annotations: [{ type: 'url_citation', url: 'https://fab.com/x', title: 'Ficha' }] }] },
    ] }) };
  };
  const r = await criarClientePesquisaWeb({ url: 'http://new-api:3000/v1', token: 't', fetchImpl })('ia-forte', { instrucoes: 'i', entrada: 'e' });
  assert.equal(corpo.url, 'http://new-api:3000/v1/responses');
  assert.deepEqual(corpo.tools, [{ type: 'web_search' }]);
  assert.equal(r.conteudo, '{"status":"ATENDE"}');
  assert.deepEqual(r.fontes, [{ titulo: 'Ficha', url: 'https://fab.com/x' }]);
  assert.equal(r.pesquisou, true);
});

test('New API sem /v1/responses: mensagem clara', async () => {
  const fetchImpl = async () => ({ ok: false, status: 404, json: async () => ({ error: { message: 'Invalid URL (POST /v1/responses)' } }) });
  await assert.rejects(criarClientePesquisaWeb({ url: 'http://x/v1', token: 't', fetchImpl })('ia-forte', { instrucoes: 'i', entrada: 'e' }), /não aceitou a pesquisa na internet/);
});

test('Parameter Override com max_completion_tokens no canal: mensagem explica o que mudar no New API', async () => {
  const fetchImpl = async () => ({ ok: false, status: 400, json: async () => ({ error: { message: "Unsupported parameter: 'max_completion_tokens'. In the Responses API, this parameter has moved to 'max_output_tokens'." } }) });
  await assert.rejects(criarClientePesquisaWeb({ url: 'http://x/v1', token: 't', fetchImpl })('ia-forte', { instrucoes: 'i', entrada: 'e' }), /Parameter Override/);
});

// Pesquisa pela DeepSeek: ferramenta deepseek_web_search, modelo próprio e status "failed" tratado.

test('escolhe a ferramenta de busca do provedor', () => {
  assert.equal(ferramentaDePesquisa({ url: 'http://new-api:3000/v1', alias: 'ia-forte' }), 'web_search');
  assert.equal(ferramentaDePesquisa({ url: 'http://new-api:3000/v1', alias: 'ia-media' }), 'deepseek_web_search');
  assert.equal(ferramentaDePesquisa({ url: 'https://api.deepseek.com', alias: 'qualquer' }), 'deepseek_web_search');
  assert.equal(ferramentaDePesquisa({ ferramenta: 'web_search', url: 'https://api.deepseek.com', alias: 'ia-media' }), 'web_search');
});

test('pesquisa direto na DeepSeek: manda deepseek_web_search e lê as fontes', async () => {
  let enviado;
  const fetchImpl = async (u, op) => { enviado = { u, corpo: JSON.parse(op.body) }; return { ok: true, status: 200, json: async () => ({
    status: 'completed', model: 'deepseek-flash',
    output: [{ type: 'web_search_call', status: 'completed', kind: 'search' }, { type: 'message', content: [{ type: 'output_text', text: '{"status":"ATENDE"}', annotations: [{ type: 'url_citation', url: 'https://fabricante.com/ficha', title: 'Ficha' }] }] }],
  }) }; };
  const pesquisar = criarClientePesquisaWeb({ url: 'https://api.deepseek.com', token: 'k', modelo: 'deepseek-flash', fetchImpl });
  const r = await pesquisar('ia-media', { instrucoes: 'x', entrada: 'y' });
  assert.equal(enviado.u, 'https://api.deepseek.com/responses');
  assert.equal(enviado.corpo.model, 'deepseek-flash');
  assert.deepEqual(enviado.corpo.tools, [{ type: 'deepseek_web_search' }]);
  assert.equal(r.pesquisou, true);
  assert.equal(r.fontes[0].url, 'https://fabricante.com/ficha');
});

test('status "failed" com HTTP 200 vira erro', async () => {
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ status: 'failed', error: { code: 'server_error' } }) });
  const pesquisar = criarClientePesquisaWeb({ url: 'https://api.deepseek.com', token: 'k', fetchImpl });
  await assert.rejects(() => pesquisar('ia-media', { instrucoes: 'x', entrada: 'y' }), /server_error/);
});
