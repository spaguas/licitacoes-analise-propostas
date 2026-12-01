// Excluir e editar proposta (Etapa 03 / quadro de licitantes).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { criarRepositorioMemoria } from '../src/db/repositorio.js';
import { criarAplicacao } from '../src/servicos/aplicacao.js';

const config = { uploadDir: mkdtempSync(path.join(tmpdir(), 'licit-')), maxPdfMb: 5, ausenciaReprova: false, localTextos: 'São Paulo', rotas: {} };
const pdf = (nome) => ({ name: nome, arrayBuffer: async () => Buffer.from(`%PDF-1.4 ${nome}`) });
const CNPJ = '52.346.736/0001-10';

async function montar() {
  const repo = criarRepositorioMemoria();
  const app = criarAplicacao({ repo, orquestrador: { agendar: async (pregao_id, tipo, chave) => repo.inserir('tarefas', { pregao_id, tipo, chave, status: 'pendente' }) }, config });
  const pregao = await repo.inserir('pregoes', { nome: 'Pregão 71/2026', status: 'parado' });
  for (const n of ['8', '10']) await repo.inserir('itens', { pregao_id: pregao.id, numero: n, descricao: `Item ${n}` });
  const principal = await app.enviarProposta(pregao.id, { cnpj: CNPJ, razao_social: 'MASO COMERCIO' }, pdf('proposta.pdf'));
  const prospecto = await app.enviarProposta(pregao.id, { cnpj: CNPJ, modo: 'complementar' }, pdf('prospecto.pdf'));
  const ip8 = await repo.inserir('itens_proposta', { proposta_id: principal.id, pregao_id: pregao.id, item_numero: '8', marca: 'Keystone', valor_unitario: 3.7 });
  const ip10 = await repo.inserir('itens_proposta', { proposta_id: prospecto.id, pregao_id: pregao.id, item_numero: '10', marca: 'Dmix', valor_unitario: 438 });
  await repo.inserir('avaliacoes', { pregao_id: pregao.id, requisito_id: 'r1', item_proposta_id: ip10.id, status: 'ATENDE' });
  for (const t of await repo.buscar('tarefas', {})) await repo.atualizar('tarefas', t.id, { status: 'concluida' });
  return { repo, app, pregao, principal, prospecto, ip8, ip10 };
}

test('excluir só o complemento: a principal continua e os resultados da empresa são apagados', async () => {
  const { repo, app, pregao, principal, prospecto } = await montar();
  const r = await app.excluirProposta(prospecto.id);
  assert.deepEqual(r, { excluidas: 1, restantes: 1 });
  const ficaram = await repo.buscar('propostas', { pregao_id: pregao.id });
  assert.deepEqual(ficaram.map((p) => p.id), [principal.id]);
  assert.equal((await repo.buscar('itens_proposta', { pregao_id: pregao.id })).length, 1);
  assert.equal((await repo.buscar('avaliacoes', {})).length, 0);
  assert.equal((await repo.buscar('documentos', { pregao_id: pregao.id })).length, 1);
});

test('excluir a principal: o complemento vira principal e herda os itens disputados', async () => {
  const { repo, app, principal, prospecto } = await montar();
  await repo.atualizar('propostas', principal.id, { itens_disputados: ['8', '10'] });
  await app.excluirProposta(principal.id);
  const novo = await repo.obter('propostas', prospecto.id);
  assert.equal(novo.principal_id, null);
  assert.deepEqual(novo.itens_disputados, ['8', '10']);
});

test('excluir a empresa inteira apaga todos os documentos, itens e tarefas pendentes dela', async () => {
  const { repo, app, pregao, principal } = await montar();
  await repo.inserir('tarefas', { pregao_id: pregao.id, tipo: 'analisar_proposta', chave: principal.id, status: 'pendente' });
  const r = await app.excluirProposta(principal.id, { empresa: true });
  assert.equal(r.excluidas, 2);
  assert.equal((await repo.buscar('propostas', { pregao_id: pregao.id })).length, 0);
  assert.equal((await repo.buscar('itens_proposta', { pregao_id: pregao.id })).length, 0);
  assert.equal((await repo.buscar('tarefas', { pregao_id: pregao.id, status: 'pendente' })).length, 0);
});

test('não exclui nem edita enquanto a proposta está sendo lida', async () => {
  const { repo, app, pregao, principal } = await montar();
  await repo.inserir('tarefas', { pregao_id: pregao.id, tipo: 'analisar_proposta', chave: principal.id, status: 'executando' });
  await assert.rejects(app.excluirProposta(principal.id), /sendo lida ou analisada/);
  await assert.rejects(app.editarProposta(principal.id, { razao_social: 'X' }), /sendo lida ou analisada/);
});

test('editar: razão social, condições, marca e valor (com vírgula) sem apagar os resultados', async () => {
  const { repo, app, principal, ip8 } = await montar();
  const r = await app.editarProposta(principal.id, { razao_social: 'MASO COMERCIO PRODUTOS LTDA', garantia_meses: '12', itens: [{ id: ip8.id, marca: 'Furukawa', valor_unitario: '1.234,50' }] });
  assert.equal(r.resultados_apagados, false);
  assert.equal((await repo.obter('fornecedores', principal.fornecedor_id)).razao_social, 'MASO COMERCIO PRODUTOS LTDA');
  assert.equal((await repo.obter('propostas', principal.id)).garantia_meses, 12);
  const ip = await repo.obter('itens_proposta', ip8.id);
  assert.equal(ip.marca, 'Furukawa');
  assert.equal(ip.valor_unitario, 1234.5);
  assert.equal((await repo.buscar('avaliacoes', {})).length, 1);
});

test('editar o número do item ou os itens disputados apaga os resultados (precisa analisar de novo)', async () => {
  const { repo, app, prospecto, ip10 } = await montar();
  await assert.rejects(app.editarProposta(prospecto.id, { itens: [{ id: ip10.id, item_numero: '99' }] }), /não existe nesta licitação/);
  const r = await app.editarProposta(prospecto.id, { itens: [{ id: ip10.id, item_numero: '8' }] });
  assert.equal(r.resultados_apagados, true);
  assert.equal((await repo.buscar('avaliacoes', {})).length, 0);
});

test('editar o CNPJ move os documentos para a outra empresa sem alterar o cadastro antigo', async () => {
  const { repo, app, pregao, principal, prospecto } = await montar();
  const antigo = principal.fornecedor_id;
  await app.editarProposta(principal.id, { cnpj: '11.222.333/0001-81', razao_social: 'OUTRA LTDA' });
  const p1 = await repo.obter('propostas', principal.id); const p2 = await repo.obter('propostas', prospecto.id);
  assert.notEqual(p1.fornecedor_id, antigo);
  assert.equal(p1.fornecedor_id, p2.fornecedor_id);
  assert.equal((await repo.obter('fornecedores', antigo)).cnpj, '52346736000110');
  // CNPJ de empresa que já tem proposta no pregão: recusa
  await app.enviarProposta(pregao.id, { cnpj: CNPJ, razao_social: 'MASO' }, pdf('nova.pdf'));
  await assert.rejects(app.editarProposta(principal.id, { cnpj: CNPJ }), /Já existe proposta desse CNPJ/);
});
