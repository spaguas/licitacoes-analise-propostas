// "Cancelar processamento": a tarefa em andamento para na hora e as da fila não começam.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarRepositorioMemoria } from '../src/db/repositorio.js';
import { criarOrquestrador } from '../src/pipeline/orquestrador.js';
import { criarClienteNewApi } from '../src/ia/roteador.js';
import { sinalComTempo } from '../src/nucleo/cancelamento.js';

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
async function ate(cond, limite = 3000) { const t0 = Date.now(); while (!(await cond())) { if (Date.now() - t0 > limite) throw new Error('tempo esgotado no teste'); await esperar(20); } }

test('cancelar interrompe a tarefa em andamento (fetch abortado) e cancela as da fila', async () => {
  const repo = criarRepositorioMemoria();
  const orq = criarOrquestrador({ repo, simultaneas: 1, intervaloMs: 20 });
  let abortouOFetch = false; let gravouDepois = false;
  // Simula a leitura do PDF: um "fetch" de 10 s que respeita o sinal da tarefa.
  orq.registrar('analisar_documento', async (_t, { progresso }) => {
    await progresso(5, 'Lendo o PDF');
    const sinal = sinalComTempo(10000);
    await new Promise((resolve, rejeitar) => {
      const t = setTimeout(resolve, 10000);
      sinal.addEventListener('abort', () => { clearTimeout(t); abortouOFetch = true; rejeitar(new Error('aborted')); });
    });
    gravouDepois = true;
  });
  const pregao = await repo.inserir('pregoes', { nome: 'P' });
  await orq.agendar(pregao.id, 'analisar_documento', 'doc1', {});
  await orq.agendar(pregao.id, 'analisar_documento', 'doc2', {});
  orq.iniciar();
  await ate(async () => (await repo.buscar('tarefas', { chave: 'doc1' }))[0].status === 'executando');
  const inicio = Date.now();
  const canceladas = await orq.cancelar(pregao.id);
  assert.equal(canceladas.length, 2);
  await orq.aguardarOcioso(3000);
  assert.ok(Date.now() - inicio < 2000, 'parou na hora, sem esperar os 10 s');
  const status = Object.fromEntries((await repo.buscar('tarefas', {})).map((t) => [t.chave, t.status]));
  assert.deepEqual(status, { doc1: 'cancelada', doc2: 'cancelada' });
  assert.equal(abortouOFetch, true);
  assert.equal(gravouDepois, false);
  orq.parar();
});

test('cancelar só alguns tipos deixa as outras tarefas seguirem', async () => {
  const repo = criarRepositorioMemoria();
  const orq = criarOrquestrador({ repo, simultaneas: 2, intervaloMs: 20 });
  orq.registrar('analisar_proposta', async () => {});
  orq.registrar('e3_lote', async () => { await esperar(5000); });
  const pregao = await repo.inserir('pregoes', { nome: 'P' });
  await orq.agendar(pregao.id, 'e3_lote', 'l1', {});
  await orq.agendar(pregao.id, 'analisar_proposta', 'p1', {});
  await orq.cancelar(pregao.id, { tipos: ['e3_lote'] });
  orq.iniciar();
  await orq.aguardarOcioso(3000);
  const status = Object.fromEntries((await repo.buscar('tarefas', {})).map((t) => [t.chave, t.status]));
  assert.deepEqual(status, { l1: 'cancelada', p1: 'concluida' });
  orq.parar();
});

test('chamada de IA cancelada não vira "erro de rede" (não pausa a IA nem vai para a reserva)', async () => {
  const repo = criarRepositorioMemoria();
  const orq = criarOrquestrador({ repo, simultaneas: 1, intervaloMs: 20 });
  const fetchImpl = (_u, op) => new Promise((_, rejeitar) => op.signal.addEventListener('abort', () => rejeitar(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
  const chat = criarClienteNewApi({ url: 'http://x/v1', token: 't', fetchImpl });
  let erroVisto = null;
  orq.registrar('analisar_item_proposta', async () => { try { await chat('ia-forte', [], { timeoutMs: 10000 }); } catch (e) { erroVisto = e; throw e; } });
  const pregao = await repo.inserir('pregoes', { nome: 'P' });
  await orq.agendar(pregao.id, 'analisar_item_proposta', 'i1', {});
  orq.iniciar();
  await ate(async () => (await repo.buscar('tarefas', {}))[0].status === 'executando');
  await esperar(50);
  await orq.cancelar(pregao.id);
  await ate(() => erroVisto !== null);
  assert.equal(erroVisto.cancelado, true);
  assert.notEqual(erroVisto.transitorio, true);
  orq.parar();
});
