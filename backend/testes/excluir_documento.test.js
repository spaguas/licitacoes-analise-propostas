// Excluir ou trocar edital/TR enviado por engano: a fase preparatória recomeça do zero.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { criarRepositorioMemoria } from '../src/db/repositorio.js';
import { criarAplicacao } from '../src/servicos/aplicacao.js';
import { criarEtapas } from '../src/pipeline/etapas.js';

const config = { uploadDir: mkdtempSync(path.join(tmpdir(), 'licit-')), maxPdfMb: 5, ausenciaReprova: false, localTextos: 'São Paulo', rotas: {} };
const pdf = (nome) => ({ name: nome, arrayBuffer: async () => Buffer.from(`%PDF-1.4 ${nome}`) });

async function montar() {
  const repo = criarRepositorioMemoria();
  const orquestrador = { agendar: async (pregao_id, tipo, chave, payload) => repo.inserir('tarefas', { pregao_id, tipo, chave, payload, status: 'pendente' }) };
  const app = criarAplicacao({ repo, orquestrador, config });
  const pregao = await repo.inserir('pregoes', { nome: 'PE 71/2026', status: 'parado', numero: '90071/2026', processo: 'SEI 123' });
  const edital = await app.enviarDocumento(pregao.id, 'edital', pdf('SEI_Edital.pdf'));
  const tr = await app.enviarDocumento(pregao.id, 'tr', pdf('TR_errado.pdf'));
  // Simula o que a leitura já tinha extraído
  await repo.atualizar('documentos', edital.id, { status: 'analisado', analise: { metadados: { numero: '90071/2026', processo: 'SEI 999' } }, paginas: 34 });
  await repo.atualizar('documentos', tr.id, { status: 'analisado', analise: { metadados: {} }, paginas: 45 });
  for (const t of await repo.buscar('tarefas', {})) await repo.atualizar('tarefas', t.id, { status: 'concluida' });
  await repo.inserir('itens', { pregao_id: pregao.id, numero: '8', descricao: 'Conector' });
  const req = await repo.inserir('requisitos', { pregao_id: pregao.id, codigo: 'R1', categoria: 'TECNICO', atributo: 'x', tipo: 'texto_livre', origem: { documento_id: tr.id }, status_validacao: 'validado' });
  await repo.inserir('linhas_esqueleto', { pregao_id: pregao.id, codigo: 'item_8-L001', texto: 'COR: preta' });
  await repo.inserir('conflitos', { pregao_id: pregao.id, campo: 'Quantidade', valores: [] });
  await repo.inserir('partes_documento', { pregao_id: pregao.id, documento_id: edital.id, titulo: 'Anexo I' });
  await repo.inserir('avaliacoes', { pregao_id: pregao.id, requisito_id: req.id, item_proposta_id: 'ip1', status: 'ATENDE' });
  await repo.inserir('tarefas', { pregao_id: pregao.id, tipo: 'e3_lote', chave: `${tr.id}:x:0`, status: 'pendente' });
  return { repo, app, pregao, edital, tr };
}

test('excluir o TR apaga tudo o que foi extraído e lê o edital de novo, do zero', async () => {
  const { repo, app, pregao, edital, tr } = await montar();
  const r = await app.excluirDocumento(tr.id);
  assert.deepEqual(r, { excluido: 'TR_errado.pdf', relidos: 1 });
  assert.equal(await repo.obter('documentos', tr.id), null);
  for (const t of ['itens', 'requisitos', 'linhas_esqueleto', 'conflitos', 'partes_documento', 'avaliacoes']) {
    assert.equal((await repo.buscar(t, { pregao_id: pregao.id })).length, 0, `${t} devia estar vazio`);
  }
  const pend = await repo.buscar('tarefas', { pregao_id: pregao.id, status: 'pendente' });
  assert.deepEqual(pend.map((t) => [t.tipo, t.chave]), [['analisar_documento', edital.id]], 'só a nova leitura do edital; o e3_lote do TR foi cancelado');
  const ed = await repo.obter('documentos', edital.id);
  assert.equal(ed.status, 'recebido');
  assert.equal(ed.analise, null);
});

test('excluir o edital limpa só os dados do pregão que vieram dele (o digitado fica)', async () => {
  const { repo, app, pregao, edital } = await montar();
  await app.excluirDocumento(edital.id);
  const p = await repo.obter('pregoes', pregao.id);
  assert.equal(p.numero, null, 'número veio do edital: sai');
  assert.equal(p.processo, 'SEI 123', 'processo foi digitado (diferente do edital): fica');
});

test('enviar outro TR substitui o anterior e recomeça a fase preparatória', async () => {
  const { repo, app, pregao, edital, tr } = await montar();
  const novo = await app.enviarDocumento(pregao.id, 'tr', pdf('TR_certo.pdf'));
  assert.deepEqual(novo.substituiu, ['TR_errado.pdf']);
  const docs = await repo.buscar('documentos', { pregao_id: pregao.id });
  assert.deepEqual(docs.map((d) => d.nome_arquivo).sort(), ['SEI_Edital.pdf', 'TR_certo.pdf']);
  assert.equal((await repo.buscar('requisitos', { pregao_id: pregao.id })).length, 0);
  const pend = (await repo.buscar('tarefas', { pregao_id: pregao.id, status: 'pendente' })).map((t) => t.chave).sort();
  assert.deepEqual(pend, [edital.id, novo.id].sort());
  assert.equal(await repo.obter('documentos', tr.id), null);
});

test('reenviar o MESMO PDF só lê de novo, sem apagar nada', async () => {
  const { repo, app, pregao } = await montar();
  await app.enviarDocumento(pregao.id, 'tr', pdf('TR_errado.pdf'));
  assert.equal((await repo.buscar('requisitos', { pregao_id: pregao.id })).length, 1);
});

test('tarefa que já estava rodando com o documento excluído não grava nada', async () => {
  const { repo, pregao, tr } = await montar();
  await repo.remover('documentos', { id: tr.id });
  const etapas = criarEtapas({ repo, roteador: { executar: async () => { throw new Error('não devia chamar a IA'); } }, pdfWorker: null, embedder: null, config, lerArquivo: null });
  await etapas.analisar_documento({ pregao_id: pregao.id, payload: { documento_id: tr.id } }, { agendar: async () => {}, progresso: async () => {} });
  await etapas.e3b_capitulo({ pregao_id: pregao.id, payload: { documento_id: tr.id, titulo: 'X', categoria: 'TECNICO' } }, { progresso: async () => {} });
});
