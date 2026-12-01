// Etapa 03: no envio, a empresa marca os itens que disputa. Grupo entra inteiro (processador + placa-mãe).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { criarRepositorioMemoria } from '../src/db/repositorio.js';
import { criarAplicacao } from '../src/servicos/aplicacao.js';

const config = { uploadDir: mkdtempSync(path.join(tmpdir(), 'disp-')), maxPdfMb: 5, ausenciaReprova: false, localTextos: 'São Paulo' };
const pdf = (nome) => ({ name: nome, arrayBuffer: async () => Buffer.from(`%PDF-1.4 ${nome}`) });

async function montar() {
  const repo = criarRepositorioMemoria();
  const agendadas = [];
  const app = criarAplicacao({ repo, orquestrador: { agendar: async (...a) => agendadas.push(a) }, config });
  const pregao = await repo.inserir('pregoes', { nome: 'PE 71/2026', julgamento_fonte: { modo: 'item', agrupamentos: [{ lote: 'G1', itens: ['18', '19'], pagina: 13, documento: 'tr', trecho: 'agrupamento constituído pelos itens 18 e 19' }] } });
  for (const [numero, descricao, lote] of [['8', 'CONECTOR KEYSTONE', null], ['10', 'FONTE DE ALIMENTAÇÃO', null], ['18', 'PROCESSADOR', 'G1'], ['19', 'PLACA MÃE', 'G1']]) {
    await repo.inserir('itens', { pregao_id: pregao.id, numero, descricao, lote, quantidade: 1 });
  }
  return { repo, app, pregao, agendadas };
}

test('marcar um item de grupo marca o grupo inteiro; item que não existe é recusado', async () => {
  const { app, pregao } = await montar();
  const p = await app.enviarProposta(pregao.id, { cnpj: '52346736000110', razao_social: 'MASO', itens_disputados: JSON.stringify(['10', '18']) }, pdf('proposta.pdf'));
  assert.deepEqual(p.itens_disputados, ['10', '18', '19']);
  await assert.rejects(app.enviarProposta(pregao.id, { cnpj: '11222333000181', itens_disputados: ['99'] }, pdf('x.pdf')), /99 não existe/);
});

test('sem marcação: vale o que for encontrado na proposta (como antes)', async () => {
  const { app, pregao } = await montar();
  const p = await app.enviarProposta(pregao.id, { cnpj: '52346736000110' }, pdf('proposta.pdf'));
  assert.equal(p.itens_disputados ?? null, null);
});

test('análise e visão: só os itens marcados; marcado e não achado na proposta fica como faltante', async () => {
  const { repo, app, pregao, agendadas } = await montar();
  const p = await app.enviarProposta(pregao.id, { cnpj: '52346736000110', razao_social: 'MASO', itens_disputados: ['10', '18'] }, pdf('proposta.pdf'));
  // A leitura achou os itens 8, 10 e 18 (o 19 não veio, o 8 não foi marcado).
  for (const n of ['8', '10', '18']) await repo.inserir('itens_proposta', { proposta_id: p.id, pregao_id: pregao.id, item_numero: n, marca: 'X', quantidade: 1, valor_unitario: 10 });
  for (const n of ['8', '10', '19']) await repo.inserir('requisitos', { pregao_id: pregao.id, codigo: `R${n}`, item_numero: n, lote: n === '19' ? 'G1' : null, categoria: 'TECNICO', status_validacao: 'validado', atributo: 'x', tipo: 'texto_livre', obrigatorio: true, origem: { trecho: 'x' } });

  agendadas.length = 0;
  const r = await app.iniciarAnalise(pregao.id);
  const analisados = agendadas.filter(([, tipo]) => tipo === 'analisar_item_proposta').map(([, , , pl]) => pl.titulo.match(/Item (\d+)/)[1]).sort();
  assert.deepEqual(analisados, ['10', '18'], 'item 8 não foi marcado: não é analisado');
  assert.equal(r.agendadas, 2);

  const [v] = await app.visaoCompleta(pregao.id);
  assert.deepEqual(v.itens_ofertados, ['10', '18']);
  assert.deepEqual(v.itens_nao_encontrados, ['19']);
  const linha = (cod) => v.linhas.find((l) => l.requisito_codigo === cod);
  assert.equal(linha('R8').status, 'NÃO OFERTADO');
  assert.equal(linha('R19').status, 'NÃO COMPROVADO');
  assert.equal(linha('R19').faltante, true);
  assert.match(linha('R19').justificativa, /marcou o item 19 como disputado, mas ele não foi encontrado/);
  const grupo = v.linhas.find((l) => l.requisito_codigo === 'GRUPO-1');
  assert.equal(grupo.status, 'NÃO ATENDE', 'grupo marcado sem o item 19: proposta incompleta para o grupo');

  const painel = await app.painelPregao(pregao.id);
  assert.deepEqual(painel.propostas[0].lotes, [{ lote: 'G1', nome: 'Grupo 1', itens_do_lote: ['18', '19'], faltam: ['19'] }]);
});

test('documento complementar pode mudar a seleção; sem marcação, mantém a anterior', async () => {
  const { repo, app, pregao } = await montar();
  const p = await app.enviarProposta(pregao.id, { cnpj: '52346736000110', itens_disputados: ['10'] }, pdf('proposta.pdf'));
  await app.enviarProposta(pregao.id, { cnpj: '52346736000110', modo: 'complementar' }, pdf('prospecto.pdf'));
  assert.deepEqual((await repo.obter('propostas', p.id)).itens_disputados, ['10']);
  await app.enviarProposta(pregao.id, { cnpj: '52346736000110', modo: 'complementar', itens_disputados: ['8', '10'] }, pdf('catalogo.pdf'));
  assert.deepEqual((await repo.obter('propostas', p.id)).itens_disputados, ['8', '10']);
});
