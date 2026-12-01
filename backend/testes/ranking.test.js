// Ranking das propostas por item.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pontuar, ordenarRanking } from '../src/nucleo/ranking.js';
import { criarRepositorioMemoria } from '../src/db/repositorio.js';
import { criarAplicacao } from '../src/servicos/aplicacao.js';

const L = (...status) => status.map((s, i) => ({ status: s, requisito_codigo: `R${i + 1}`, obrigatorio: true }));

test('pontuação: atende = 1, pendência = 0,5, falta informação = 0,25, não atende = 0; VAGO fica fora', () => {
  const r = pontuar(L('ATENDE', 'ATENDE', 'VERIFICAR EXTERNAMENTE', 'NÃO COMPROVADO', 'VAGO'));
  assert.equal(r.total, 4);
  assert.equal(r.aderencia, 68.8); // (1 + 1 + 0,5 + 0,25) / 4
  assert.equal(r.classe, 'pendencias');
  assert.equal(pontuar(L('ATENDE', 'ATENDE')).classe, 'atende');
  const na = pontuar(L('ATENDE', 'NÃO ATENDE'));
  assert.equal(na.classe, 'nao_atende');
  assert.deepEqual(na.codigos_nao_atende, ['R2']);
  assert.equal(pontuar([{ status: 'NÃO ATENDE', obrigatorio: false }]).classe, 'pendencias', 'não obrigatório não desclassifica');
  assert.equal(pontuar(L('AGUARDANDO ANÁLISE')).classe, 'aguardando');
});

test('ordem: atende tudo > pendências > não atende > sem análise; depois aderência; empate: menor preço', () => {
  const r = ordenarRanking([
    { empresa: { razao_social: 'A' }, classe: 'nao_atende', aderencia: 95, valor_unitario: 1 },
    { empresa: { razao_social: 'B' }, classe: 'atende', aderencia: 100, valor_unitario: 500 },
    { empresa: { razao_social: 'C' }, classe: 'atende', aderencia: 100, valor_unitario: 300 },
    { empresa: { razao_social: 'D' }, classe: 'pendencias', aderencia: 80, valor_unitario: 100 },
    { empresa: { razao_social: 'E' }, classe: 'aguardando', aderencia: null, valor_unitario: null },
  ]);
  assert.deepEqual(r.map((p) => `${p.posicao}${p.empresa.razao_social}`), ['1C', '2B', '3D', '4A', '5E']);
});

test('ranking do pregão: duas empresas no mesmo item, revisão humana conta', async () => {
  const repo = criarRepositorioMemoria();
  const config = { uploadDir: mkdtempSync(path.join(tmpdir(), 'licit-')), maxPdfMb: 5, ausenciaReprova: false, localTextos: 'SP', rotas: {} };
  const app = criarAplicacao({ repo, orquestrador: { agendar: async () => {} }, config });
  const pregao = await repo.inserir('pregoes', { nome: 'PE 71/2026', status: 'parado' });
  await repo.inserir('itens', { pregao_id: pregao.id, numero: '10', descricao: 'Fonte', valor_unitario_estimado: 500, quantidade: 2 });
  const r1 = await repo.inserir('requisitos', { pregao_id: pregao.id, codigo: 'I10-001', item_numero: '10', categoria: 'TECNICO', escopo: 'ITEM', status_validacao: 'validado', atributo: 'potencia', tipo: 'numerico', obrigatorio: true, origem: { trecho: '750 W' } });
  const r2 = await repo.inserir('requisitos', { pregao_id: pregao.id, codigo: 'I10-002', item_numero: '10', categoria: 'TECNICO', escopo: 'ITEM', status_validacao: 'validado', atributo: 'certificacao', tipo: 'texto_livre', obrigatorio: true, origem: { trecho: '80 Plus' } });
  const pdf = (n) => ({ name: n, arrayBuffer: async () => Buffer.from(`%PDF-1.4 ${n}`) });
  const pa = await app.enviarProposta(pregao.id, { cnpj: '11.111.111/0001-11', razao_social: 'ALFA' }, pdf('a.pdf'));
  const pb = await app.enviarProposta(pregao.id, { cnpj: '22.222.222/0001-22', razao_social: 'BETA' }, pdf('b.pdf'));
  const ia = await repo.inserir('itens_proposta', { proposta_id: pa.id, pregao_id: pregao.id, item_numero: '10', marca: 'Dmix', modelo: 'A-750', valor_unitario: 438 });
  const ib = await repo.inserir('itens_proposta', { proposta_id: pb.id, pregao_id: pregao.id, item_numero: '10', marca: 'Corsair', modelo: 'CX750', valor_unitario: 520 });
  await repo.inserir('avaliacoes', { pregao_id: pregao.id, requisito_id: r1.id, item_proposta_id: ia.id, status: 'ATENDE' });
  await repo.inserir('avaliacoes', { pregao_id: pregao.id, requisito_id: r2.id, item_proposta_id: ia.id, status: 'NÃO ATENDE' }); // ALFA mais barata, mas não atende
  await repo.inserir('avaliacoes', { pregao_id: pregao.id, requisito_id: r1.id, item_proposta_id: ib.id, status: 'ATENDE' });
  const revisada = await repo.inserir('avaliacoes', { pregao_id: pregao.id, requisito_id: r2.id, item_proposta_id: ib.id, status: 'VERIFICAR EXTERNAMENTE' });
  let rk = await app.rankingPorItem(pregao.id);
  assert.equal(rk.analisado, true);
  const item = rk.itens[0];
  assert.equal(item.valor_estimado, 500);
  assert.deepEqual(item.propostas.map((p) => [p.posicao, p.empresa.razao_social, p.classe, p.aderencia]), [[1, 'BETA', 'pendencias', 75], [2, 'ALFA', 'nao_atende', 50]]);
  assert.equal(item.propostas[0].marca, 'Corsair');
  assert.equal(item.propostas[1].valor_unitario, 438);
  // A comparação lado a lado usa os mesmos grupos de requisitos que o ranking contou para o item
  const visao = await app.visaoCompleta(pregao.id);
  const gruposDasLinhas = new Set(visao.flatMap((v) => v.linhas.filter((l) => [r1.id, r2.id].includes(l.requisito_id)).map((l) => l.grupo)));
  assert.ok(item.grupos.length > 0);
  for (const g of gruposDasLinhas) assert.ok(item.grupos.includes(g), `grupo ${g} do item 10 deveria contar`);
  // Revisão humana: o pregoeiro confirma que a BETA atende
  await repo.atualizar('avaliacoes', revisada.id, { status: 'ATENDE', revisao_status: 'corrigido' });
  rk = await app.rankingPorItem(pregao.id);
  assert.deepEqual(rk.itens[0].propostas.map((p) => [p.empresa.razao_social, p.classe, p.aderencia]), [['BETA', 'atende', 100], ['ALFA', 'nao_atende', 50]]);
});
