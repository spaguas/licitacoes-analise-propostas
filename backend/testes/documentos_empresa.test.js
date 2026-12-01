// Documentos da mesma empresa (proposta comercial + prospecto) analisados juntos.
// Caso real do Pregão 71/2026: MASO COMERCIO mandou a proposta (itens 8 e 10) e, separado, o prospecto do item 10,
// que contradiz a proposta (750 W na proposta, 350 W no prospecto).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { criarRepositorioMemoria } from '../src/db/repositorio.js';
import { criarAplicacao } from '../src/servicos/aplicacao.js';
import { criarEtapas } from '../src/pipeline/etapas.js';
import { criarEmbedder } from '../src/ia/embeddings.js';
import { agruparItens, combinarDocumentos, mesclarCampos } from '../src/nucleo/grupos.js';
import { avaliar, STATUS } from '../src/nucleo/regras.js';

const config = {
  uploadDir: mkdtempSync(path.join(tmpdir(), 'licit-')), maxPdfMb: 5, ausenciaReprova: false, limiarDepara: 0.6,
  localTextos: 'São Paulo', rotas: { e5_pares: ['ia-forte'], e6_texto_livre: ['ia-forte'], e6_segunda: ['ia-media'] },
};
const pdf = (nome) => ({ name: nome, arrayBuffer: async () => Buffer.from(`%PDF-1.4 ${nome}`) });
const CNPJ = '52.346.736/0001-10';

async function montar() {
  const repo = criarRepositorioMemoria();
  const agendadas = [];
  const orquestrador = { agendar: async (pregaoId, tipo, chave, payload) => agendadas.push({ pregaoId, tipo, chave, payload }) };
  const app = criarAplicacao({ repo, orquestrador, config });
  const etapas = criarEtapas({ repo, roteador: null, pdfWorker: null, config, lerArquivo: null, embedder: criarEmbedder({ ollamaUrl: 'http://127.0.0.1:9', modelo: 'x', fetchImpl: async () => { throw new Error('sem ollama'); } }) });
  const pregao = await repo.inserir('pregoes', { nome: 'Pregão 71/2026', status: 'parado' });
  await repo.inserir('itens', { pregao_id: pregao.id, numero: '8', descricao: 'Conector RJ45' });
  await repo.inserir('itens', { pregao_id: pregao.id, numero: '10', descricao: 'Fonte de alimentação' });
  return { repo, app, etapas, pregao, agendadas };
}

// Simula a extração (E4) de um documento já enviado.
async function extrair(repo, proposta, itens) {
  const doc = await repo.obter('documentos', proposta.documento_id);
  for (const it of itens) {
    const ip = await repo.inserir('itens_proposta', { proposta_id: proposta.id, pregao_id: proposta.pregao_id, item_numero: it.item, marca: it.marca ?? null, fabricante: null, modelo: it.modelo ?? null, quantidade: it.quantidade ?? null, valor_unitario: it.valor ?? null });
    for (const [i, e] of (it.specs || []).entries()) {
      await repo.inserir('especificacoes', { item_proposta_id: ip.id, codigo: `E00${i + 1}`, secao_declarada: null, atributo_declarado: e.atributo, valor: e.valor, unidade: e.unidade, origem: { documento_id: doc.id, pagina: e.pagina, trecho: e.trecho } });
    }
  }
  await repo.atualizar('propostas', proposta.id, { status: 'extraida' });
}

test('segundo PDF da mesma empresa exige escolher complementar ou substituir', async () => {
  const { app, pregao } = await montar();
  await app.enviarProposta(pregao.id, { cnpj: CNPJ, razao_social: 'MASO COMERCIO PRODUTOS LTDA' }, pdf('proposta_4_item_8.pdf'));
  await assert.rejects(app.enviarProposta(pregao.id, { cnpj: CNPJ }, pdf('prospecto_item_10.pdf')), /complementa os anteriores ou substitui/);
  await assert.rejects(app.enviarProposta(pregao.id, { cnpj: CNPJ, modo: 'substituir' }, pdf('prospecto_item_10.pdf')), /qual documento/);
});

test('proposta + prospecto: uma análise por item da empresa, e a divergência 750 W x 350 W sai como NÃO ATENDE', async () => {
  const { repo, app, etapas, pregao, agendadas } = await montar();
  const principal = await app.enviarProposta(pregao.id, { cnpj: CNPJ, razao_social: 'MASO COMERCIO PRODUTOS LTDA' }, pdf('proposta_4_item_8.pdf'));
  const prospecto = await app.enviarProposta(pregao.id, { cnpj: CNPJ, modo: 'complementar' }, pdf('prospecto_item_10.pdf'));
  assert.equal(prospecto.principal_id, principal.id);
  assert.match(agendadas.at(-1).payload.titulo, /^Complemento/);

  await extrair(repo, principal, [
    { item: '8', marca: 'Keystone', modelo: 'Keystone', quantidade: 100, valor: 3.7 },
    { item: '10', marca: 'Dmix', modelo: 'Dmix', quantidade: 57, valor: 438, specs: [{ atributo: 'potencia', valor: 750, unidade: 'W', pagina: 1, trecho: 'Fonte Alimentação potência: 750' }] },
  ]);
  await extrair(repo, prospecto, [
    { item: '10', marca: 'Dmix', modelo: 'A-350', specs: [{ atributo: 'potencia', valor: 350, unidade: 'W', pagina: 1, trecho: 'Potência de saída 350 W' }] },
  ]);
  const req = await repo.inserir('requisitos', { pregao_id: pregao.id, codigo: 'I10-001', item_numero: '10', categoria: 'TECNICO', status_validacao: 'validado', secao: null, atributo: 'potencia', tipo: 'numerico', operador: '>=', valor: 750, unidade: 'W', obrigatorio: true, origem: { pagina: 12, trecho: 'Fonte de alimentação com potência mínima de 750 W' } });

  agendadas.length = 0;
  const r = await app.iniciarAnalise(pregao.id);
  assert.equal(r.agendadas, 2, 'item 8 e item 10 da empresa (o item 10 do prospecto não vira análise separada)');
  for (const t of agendadas) await etapas.analisar_item_proposta({ pregao_id: pregao.id, payload: t.payload }, { progresso: async () => {} });

  const [av] = await repo.buscar('avaliacoes', { requisito_id: req.id });
  assert.equal(av.status, STATUS.NAO_ATENDE);
  assert.match(av.justificativa, /Divergência entre os documentos do licitante/);
  assert.match(av.justificativa, /proposta_4_item_8\.pdf/);
  assert.match(av.justificativa, /prospecto_item_10\.pdf/);
  assert.equal(av.evidencia.arquivo, 'prospecto_item_10.pdf');

  const visao = await app.visaoCompleta(pregao.id);
  assert.equal(visao.length, 1, 'uma visão para a empresa, não uma por PDF');
  assert.deepEqual(visao[0].documentos, ['proposta_4_item_8.pdf', 'prospecto_item_10.pdf']);
  const texto = await app.gerarTexto(prospecto.id, { tipo: 'recusa' });
  assert.match(texto.texto, /Item 10 \(Fonte de alimentação\): ofertado Dmix \/ Dmix, 57 un\., valor unitário R\$\s?438,00/);
  assert.match(texto.texto, /para o\(s\) item\(ns\) 10, por não obedecer/, 'item 8 atende e não entra na recusa');
  assert.match(texto.texto, /prospecto_item_10\.pdf, p\. 1/);
  assert.doesNotMatch(texto.texto, /[—–]/);
});

test('substituir a proposta principal mantém o prospecto ligado ao documento novo', async () => {
  const { repo, app, pregao } = await montar();
  const antiga = await app.enviarProposta(pregao.id, { cnpj: CNPJ, razao_social: 'MASO' }, pdf('proposta_v1.pdf'));
  const prospecto = await app.enviarProposta(pregao.id, { cnpj: CNPJ, modo: 'complementar' }, pdf('prospecto.pdf'));
  const nova = await app.enviarProposta(pregao.id, { cnpj: CNPJ, modo: 'substituir', substitui_id: antiga.id }, pdf('proposta_v2.pdf'));
  assert.equal(await repo.obter('propostas', antiga.id), null);
  assert.equal(nova.principal_id, null);
  assert.equal((await repo.obter('propostas', prospecto.id)).principal_id, nova.id);
  assert.equal((await repo.buscar('documentos', { pregao_id: pregao.id })).some((d) => d.nome_arquivo === 'proposta_v1.pdf'), false);
});

test('documentos antigos soltos da mesma empresa viram um grupo no próximo envio', async () => {
  const { repo, app, pregao } = await montar();
  const a = await repo.inserir('propostas', { pregao_id: pregao.id, fornecedor_id: (await repo.upsert('fornecedores', ['cnpj'], { cnpj: '52346736000110' })).id, status: 'extraida', criado_em: '2026-11-20' });
  const b = await repo.inserir('propostas', { pregao_id: pregao.id, fornecedor_id: a.fornecedor_id, status: 'extraida', criado_em: '2026-11-21' });
  await app.enviarProposta(pregao.id, { cnpj: CNPJ, modo: 'complementar' }, pdf('ficha.pdf'));
  assert.equal((await repo.obter('propostas', b.id)).principal_id, a.id);
});

test('campos somados: a proposta comercial vem antes do prospecto, mesmo enviada depois', () => {
  const propostas = [{ id: 'p', principal_id: null, criado_em: '1' }, { id: 'c', principal_id: 'p', criado_em: '2' }];
  const itens = [{ id: 'a', proposta_id: 'p', item_numero: '10', marca: 'Dmix', modelo: 'A-350', criado_em: '1' }, { id: 'b', proposta_id: 'c', item_numero: '010', marca: 'Dmix', modelo: 'Dmix', valor_unitario: 438, quantidade: 57, criado_em: '2' }];
  const [lista] = [...agruparItens(propostas, itens, [{ numero: '10' }]).values()];
  assert.deepEqual(lista.map((x) => x.id), ['b', 'a']);
  assert.equal(mesclarCampos(lista).modelo, 'Dmix');
});

test('prospecto que só completa (proposta sem a informação) não vira divergência', () => {
  const req = { tipo: 'numerico', operador: '>=', valor: 750, unidade: 'W' };
  const base = avaliar(req, null, {}, {});
  const spec = { valor: 800, unidade: 'W', origem: { trecho: 'Potência 800 W', pagina: 2 } };
  const c = combinarDocumentos(base, null, 'proposta.pdf', [{ r: avaliar(req, spec, {}, {}), spec, documento: 'prospecto.pdf' }]);
  assert.equal(c.r.status, STATUS.ATENDE);
  assert.equal(c.spec, spec);
});
