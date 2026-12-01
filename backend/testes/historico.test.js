// Histórico do pregão (quem fez o quê) e revisão em lote.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { criarRepositorioMemoria } from '../src/db/repositorio.js';
import { criarAplicacao } from '../src/servicos/aplicacao.js';
import { rodarComUsuario } from '../src/nucleo/contexto.js';

const config = { uploadDir: mkdtempSync(path.join(tmpdir(), 'hist-')), maxPdfMb: 5, ausenciaReprova: false, localTextos: 'SP', rotas: {} };
const pdf = (n) => ({ name: n, arrayBuffer: async () => Buffer.from(`%PDF-1.4 ${n}`) });
const renata = { id: 'u1', nome: 'Renata Machado', perfil: 'admin' };

async function montar() {
  const repo = criarRepositorioMemoria();
  const app = criarAplicacao({ repo, orquestrador: { agendar: async () => {}, cancelar: async () => [] }, config });
  return { repo, app };
}

test('ações ficam no histórico com o nome de quem fez', async () => {
  const { repo, app } = await montar();
  await rodarComUsuario(renata, async () => {
    const p = await app.criarPregao({ nome: 'PE 74/2026' }, renata);
    await app.enviarDocumento(p.id, 'tr', pdf('TR_errado.pdf'));
    await app.enviarDocumento(p.id, 'tr', pdf('TR_certo.pdf'));
    const prop = await app.enviarProposta(p.id, { cnpj: '52.346.736/0001-10', razao_social: 'MASO' }, pdf('proposta.pdf'));
    await app.editarProposta(prop.id, { razao_social: 'MASO COMERCIO PRODUTOS LTDA' });
    const h = await app.historicoDoPregao(p.id);
    const acoes = h.map((x) => x.acao).reverse();
    assert.deepEqual(acoes, ['pregao_criado', 'documento_enviado', 'documento_substituido', 'proposta_enviada', 'proposta_editada']);
    assert.ok(h.every((x) => x.usuario_nome === 'Renata Machado'));
    assert.match(h.find((x) => x.acao === 'documento_substituido').descricao, /"TR_errado.pdf" → "TR_certo.pdf"/);
    assert.match(h[0].descricao, /MASO COMERCIO PRODUTOS LTDA editada \(razao social\)/);
  });
  // Sem usuário (tarefa automática): aparece como "Sistema"
  const p2 = await repo.inserir('pregoes', { nome: 'X' });
  await app.validarTodos(p2.id);
  await repo.inserir('requisitos', { pregao_id: p2.id, codigo: 'R1', status_validacao: 'pendente', categoria: 'TECNICO' });
  await app.validarTodos(p2.id);
  assert.equal((await app.historicoDoPregao(p2.id))[0].usuario_nome, 'Sistema');
});

test('revisão de uma linha e em lote: status antes → depois no histórico', async () => {
  const { repo, app } = await montar();
  const p = await repo.inserir('pregoes', { nome: 'PE' });
  const forn = await repo.inserir('fornecedores', { cnpj: '1', razao_social: 'BETA' });
  const prop = await repo.inserir('propostas', { pregao_id: p.id, fornecedor_id: forn.id });
  const ip = await repo.inserir('itens_proposta', { pregao_id: p.id, proposta_id: prop.id, item_numero: '10' });
  const req = await repo.inserir('requisitos', { pregao_id: p.id, codigo: 'I10-001' });
  const req2 = await repo.inserir('requisitos', { pregao_id: p.id, codigo: 'I10-002' });
  const a1 = await repo.inserir('avaliacoes', { pregao_id: p.id, requisito_id: req.id, item_proposta_id: ip.id, status: 'VERIFICAR EXTERNAMENTE' });
  const a2 = await repo.inserir('avaliacoes', { pregao_id: p.id, requisito_id: req2.id, item_proposta_id: ip.id, status: 'ATENDE' });
  await rodarComUsuario(renata, async () => {
    await app.revisarAvaliacao(a1.id, { status: 'ATENDE', parecer: 'Conferido na ficha do fabricante' }, renata);
    const r = await app.revisarLote(p.id, { ids: [a1.id, a2.id] }, renata);
    assert.deepEqual(r, { revisadas: 2, mudaram: 0 });
    await assert.rejects(app.revisarLote(p.id, { ids: ['outro'] }, renata), /não pertence/);
  });
  assert.equal((await repo.obter('avaliacoes', a2.id)).revisao_status, 'confirmado');
  assert.equal((await repo.obter('avaliacoes', a1.id)).revisao_parecer, 'Conferido na ficha do fabricante', 'o lote sem parecer mantém o parecer escrito antes');
  const h = await app.historicoDoPregao(p.id);
  assert.match(h.find((x) => x.acao === 'linha_revisada').descricao, /I10-001 \(BETA, item 10\): VERIFICAR EXTERNAMENTE → ATENDE\. Parecer: Conferido/);
  assert.match(h.find((x) => x.acao === 'revisao_em_lote').descricao, /2 linha\(s\) confirmadas/);
});
