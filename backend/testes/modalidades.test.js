// Modalidades da Lei 14.133 (art. 28): nomes, quem conduz cada uma, edição dos dados da licitação e textos gerados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { criarRepositorioMemoria } from '../src/db/repositorio.js';
import { criarAplicacao } from '../src/servicos/aplicacao.js';
import { rodarComUsuario } from '../src/nucleo/contexto.js';
import { condutor, identificacao, nomeModalidade, rotuloCurto } from '../src/nucleo/modalidades.js';
import { montarTexto } from '../src/servicos/textos.js';

const config = { uploadDir: mkdtempSync(path.join(tmpdir(), 'mod-')), maxPdfMb: 5, ausenciaReprova: false, localTextos: 'SP', rotas: {} };
const renata = { id: 'u1', nome: 'Renata Machado', perfil: 'admin' };

test('backend e frontend usam o mesmo arquivo de modalidades', () => {
  const be = readFileSync(new URL('../src/nucleo/modalidades.js', import.meta.url), 'utf8');
  const fe = readFileSync(new URL('../../frontend/src/modalidades.js', import.meta.url), 'utf8');
  assert.equal(fe, be);
});

test('nomes e rótulos de cada modalidade', () => {
  assert.equal(nomeModalidade({ modalidade: 'pregao', forma: 'eletronica' }), 'Pregão Eletrônico');
  assert.equal(nomeModalidade({ modalidade: 'concorrencia', forma: 'eletronica' }), 'Concorrência Eletrônica');
  assert.equal(nomeModalidade({ modalidade: 'leilao', forma: 'presencial' }), 'Leilão Presencial');
  assert.equal(nomeModalidade({}), 'Licitação');
  assert.equal(identificacao({ modalidade: 'concorrencia', numero: '12/2026' }), 'Concorrência nº 12/2026');
  assert.equal(rotuloCurto({ modalidade: 'pregao', forma: 'eletronica', numero: '71/2026' }), 'PE 71/2026');
  assert.equal(rotuloCurto({ modalidade: 'concorrencia', forma: 'eletronica', numero: '12/2026' }), 'Concorrência Eletrônica 12/2026');
  assert.equal(rotuloCurto({ nome: 'Compra de notebooks' }), 'Compra de notebooks');
});

test('quem conduz: pregoeiro só no pregão (art. 8º, § 5º)', () => {
  assert.equal(condutor({ modalidade: 'pregao' }).titulo, 'Pregoeiro(a)');
  assert.match(condutor({ modalidade: 'concorrencia' }).titulo, /Agente de contratação/);
  assert.doesNotMatch(condutor({ modalidade: 'concorrencia' }).titulo, /Pregoeir/);
  assert.equal(condutor({ modalidade: 'concurso' }).ao, 'à comissão julgadora');
  assert.equal(condutor({ modalidade: 'dialogo_competitivo' }).pelo, 'pela comissão de contratação');
});

test('criar com modalidade, editar os dados e registrar no histórico', async () => {
  const repo = criarRepositorioMemoria();
  const app = criarAplicacao({ repo, orquestrador: { agendar: async () => {}, cancelar: async () => [] }, config });
  await rodarComUsuario(renata, async () => {
    await assert.rejects(app.criarPregao({ nome: 'X', modalidade: 'tomada_de_precos' }, renata), /Modalidade inválida/);
    const sem = await app.criarPregao({ nome: 'Notebooks' }, renata);
    assert.equal(sem.modalidade, null, 'sem escolha, fica para o edital dizer');
    const lic = await app.criarPregao({ nome: 'Obra da sede', modalidade: 'concorrencia', forma: 'eletronica' }, renata);
    const editada = await app.editarLicitacao(lic.id, { modalidade: 'pregao', numero: ' 90071/2026 ', processo: '' });
    assert.equal(editada.modalidade, 'pregao');
    assert.equal(editada.numero, '90071/2026');
    await assert.rejects(app.editarLicitacao(lic.id, { forma: 'hibrida' }), /Forma inválida/);
    await assert.rejects(app.editarLicitacao(lic.id, { nome: '  ' }), /Informe o nome/);
    const h = await app.historicoDoPregao(lic.id);
    assert.match(h[0].descricao, /Modalidade Concorrência → Pregão; Número em branco → "90071\/2026"/);
    assert.match(h.at(-1).descricao, /Licitação "Obra da sede" criada \(Concorrência Eletrônica\)/);
    assert.equal(await app.editarLicitacao(lic.id, { modalidade: 'pregao' }).then(() => app.historicoDoPregao(lic.id)).then((x) => x.length), h.length, 'sem mudança, nada no histórico');
  });
});

test('textos de recusa e diligência usam a modalidade e quem conduz', () => {
  const linha = { requisito_codigo: 'I1-001', grupo: 'item_1', grupo_nome: 'Item 1', exigido: 'Tensão 220 V', status: 'NÃO ATENDE', obrigatorio: true, justificativa: 'Ofertado 110 V', revisao_status: 'confirmado', ofertado: '110 V' };
  const base = { fornecedorVisao: { fornecedor: { razao_social: 'ALFA', cnpj: '11111111000111' }, linhas: [linha] }, itensOfertados: [{ numero: '1' }] };
  const concorrencia = montarTexto({ ...base, pregao: { modalidade: 'concorrencia', forma: 'eletronica', numero: '12/2026' } }).texto;
  assert.match(concorrencia, /Concorrência Eletrônica nº 12\/2026/);
  assert.match(concorrencia, /cabendo ao\(à\) agente de contratação ou à comissão de contratação a decisão final/);
  assert.doesNotMatch(concorrencia, /[Pp]regoeir|[Pp]regão/);
  const pregao = montarTexto({ ...base, pregao: { modalidade: 'pregao', forma: 'eletronica', numero: '71/2026' } }).texto;
  assert.match(pregao, /Pregão Eletrônico nº 71\/2026/);
  assert.match(pregao, /conferido pelo\(a\) pregoeiro\(a\)/);
  const diligencia = montarTexto({ ...base, tipo: 'diligencia', pregao: { modalidade: 'concorrencia', numero: '12/2026' },
    fornecedorVisao: { ...base.fornecedorVisao, linhas: [{ ...linha, status: 'VERIFICAR EXTERNAMENTE' }] } }).texto;
  assert.match(diligencia, /no prazo fixado pelo\(a\) agente de contratação ou pela comissão de contratação/);
  assert.doesNotMatch(diligencia, /[Pp]regoeir/);
});
