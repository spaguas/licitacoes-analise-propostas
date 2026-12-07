// POC catálogo: testes unitários dos requisitos (escopo, categoria, pré-validação, pendências).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TIPO_LINHA, montarCatalogo } from '../src/catalogo/catalogo.js';
import {
  CATEGORIA,
  ESCOPO,
  MOTIVO_NAO_VALIDADO,
  REJEICAO,
  atualizarAposRevisao,
  normalizarRequisitos,
  requisitosParaAnalise,
  validarManualmente,
} from '../src/catalogo/requisitos.js';

const A = (numero, nome, documento) => ({ tipo: TIPO_LINHA.AQUISICAO, numero, lote: null, nome, documento, pagina: 1, trecho: nome });
const EV = { documento: 'TR', pagina: 4, trecho: 'trecho de origem' };

function cenario() {
  const catalogo = montarCatalogo({
    extracao_id: 'ex',
    linhas: [A('1', 'Desktop', 'EDITAL'), A('2', 'Notebook', 'EDITAL'), A('2', 'Cadeira giratória', 'TR')],
  });
  const [desktop, pend1, pend2] = catalogo.itens;
  return { catalogo, desktop, pend1, pend2 };
}

test('[RF-09] requisito geral fica no escopo PROPOSAL e a categoria é independente do escopo', () => {
  const { catalogo, desktop } = cenario();
  const { aceitos, rejeitados } = normalizarRequisitos(catalogo, [
    { texto: 'Validade da proposta de 60 dias', escopo: ESCOPO.PROPOSAL, categoria: CATEGORIA.ADMINISTRATIVA, evidencia: EV },
    { texto: 'Garantia contratual de 5%', escopo: ESCOPO.PROPOSAL, categoria: CATEGORIA.FINANCEIRA, evidencia: EV },
    { texto: 'Certificação INMETRO', escopo: ESCOPO.ITEM, categoria: CATEGORIA.LEGAL, item_id: desktop.item_id, evidencia: EV },
    { texto: 'Mínimo 16 GB de RAM', escopo: ESCOPO.ITEM, categoria: CATEGORIA.TECNICA, item_id: desktop.item_id, evidencia: EV },
  ]);
  assert.equal(rejeitados.length, 0);
  assert.deepEqual(aceitos.map((r) => [r.escopo, r.categoria]), [
    ['PROPOSAL', 'ADMINISTRATIVA'],
    ['PROPOSAL', 'FINANCEIRA'],
    ['ITEM', 'LEGAL'],
    ['ITEM', 'TECNICA'],
  ]);
  assert.equal(aceitos[0].item_id, null);
  assert.equal(aceitos[2].catalog_id, desktop.catalog_id);
});

test('[RF-09] recusa requisito mal formado, com o motivo', () => {
  const { catalogo, desktop } = cenario();
  const { aceitos, rejeitados } = normalizarRequisitos(catalogo, [
    { texto: '', escopo: ESCOPO.PROPOSAL, categoria: CATEGORIA.LEGAL, evidencia: EV },
    { texto: 'x', escopo: 'LOTE', categoria: CATEGORIA.LEGAL, evidencia: EV },
    { texto: 'x', escopo: ESCOPO.PROPOSAL, categoria: 'OUTRA', evidencia: EV },
    { texto: 'x', escopo: ESCOPO.ITEM, categoria: CATEGORIA.TECNICA, evidencia: EV },
    { texto: 'x', escopo: ESCOPO.ITEM, categoria: CATEGORIA.TECNICA, item_id: 'it_inventado', evidencia: EV },
    { texto: 'x', escopo: ESCOPO.PROPOSAL, categoria: CATEGORIA.TECNICA, item_id: desktop.item_id, evidencia: EV },
    { texto: 'x', escopo: ESCOPO.PROPOSAL, categoria: CATEGORIA.TECNICA, evidencia: { documento: 'TR', pagina: null, trecho: '' } },
  ]);
  assert.equal(aceitos.length, 0);
  assert.deepEqual(rejeitados.map((r) => r.motivos[0]), [
    REJEICAO.SEM_TEXTO,
    REJEICAO.ESCOPO_INVALIDO,
    REJEICAO.CATEGORIA_INVALIDA,
    REJEICAO.ITEM_SEM_ITEM_ID,
    REJEICAO.ITEM_ID_FORA_DO_CATALOGO,
    REJEICAO.PROPOSAL_COM_ITEM_ID,
    REJEICAO.SEM_EVIDENCIA,
  ]);
});

test('[RF-14] item_id de outra extração é recusado (não existe neste catálogo)', () => {
  const { catalogo } = cenario();
  const outro = montarCatalogo({ extracao_id: 'outra', linhas: [A('1', 'Desktop', 'EDITAL')] });
  const { rejeitados } = normalizarRequisitos(catalogo, [
    { texto: 'x', escopo: ESCOPO.ITEM, categoria: CATEGORIA.TECNICA, item_id: outro.itens[0].item_id, evidencia: EV },
  ]);
  assert.deepEqual(rejeitados[0].motivos, [REJEICAO.ITEM_ID_FORA_DO_CATALOGO]);
});

test('[RF-08] rótulo que a IA escreveu é descartado; o do catálogo prevalece', () => {
  const { catalogo, desktop } = cenario();
  const { aceitos } = normalizarRequisitos(catalogo, [
    { texto: '16 GB', escopo: ESCOPO.ITEM, categoria: CATEGORIA.TECNICA, item_id: desktop.item_id, numero_item: '01', nome_item: 'Computador gamer', evidencia: EV },
  ]);
  assert.equal(aceitos[0].numero_item, undefined);
  assert.equal(aceitos[0].nome_item, undefined);
  assert.equal(aceitos[0].item_rotulo, 'Item 1 · Desktop');
});

test('[RF-10] requisitos chegam pré-validados; os de item PENDENTE ficam com validated=false e fora da análise', () => {
  const { catalogo, desktop, pend1 } = cenario();
  const { aceitos } = normalizarRequisitos(catalogo, [
    { texto: 'Validade 60 dias', escopo: ESCOPO.PROPOSAL, categoria: CATEGORIA.ADMINISTRATIVA, evidencia: EV },
    { texto: '16 GB', escopo: ESCOPO.ITEM, categoria: CATEGORIA.TECNICA, item_id: desktop.item_id, evidencia: EV },
    { texto: 'Tela 14"', escopo: ESCOPO.ITEM, categoria: CATEGORIA.TECNICA, item_id: pend1.item_id, evidencia: EV },
  ]);
  assert.deepEqual(aceitos.map((r) => r.validated), [true, true, false]);
  assert.equal(aceitos[0].validado_por, 'AUTOMATICO');
  assert.equal(aceitos[2].motivo_nao_validado, MOTIVO_NAO_VALIDADO);
  assert.deepEqual(requisitosParaAnalise(aceitos).map((r) => r.texto), ['Validade 60 dias', '16 GB']);
});

test('[RF-09] a mesma linha devolvida duas vezes pela IA entra uma vez só', () => {
  const { catalogo, desktop } = cenario();
  const r = { texto: '16 GB', escopo: ESCOPO.ITEM, categoria: CATEGORIA.TECNICA, item_id: desktop.item_id, evidencia: EV };
  assert.equal(normalizarRequisitos(catalogo, [r, { ...r, texto: ' 16 GB ' }]).aceitos.length, 1);
});

test('[RF-12] validação humana registra quem e por quê; não valida requisito de item pendente', () => {
  const { catalogo, desktop, pend1 } = cenario();
  const { aceitos } = normalizarRequisitos(catalogo, [
    { texto: '16 GB', escopo: ESCOPO.ITEM, categoria: CATEGORIA.TECNICA, item_id: desktop.item_id, evidencia: EV },
    { texto: 'Tela 14"', escopo: ESCOPO.ITEM, categoria: CATEGORIA.TECNICA, item_id: pend1.item_id, evidencia: EV },
  ]);
  const recusado = validarManualmente(catalogo, aceitos[0], { usuario: 'ana', validated: false, justificativa: 'Não consta no TR' });
  assert.equal(recusado.validated, false);
  assert.equal(recusado.historico_validacao[0].usuario, 'ana');
  assert.throws(() => validarManualmente(catalogo, aceitos[1], { usuario: 'ana', validated: true }), /Resolva a identidade/);
  assert.throws(() => validarManualmente(catalogo, aceitos[0], { validated: true }), /usuário/);
  assert.throws(() => validarManualmente(catalogo, aceitos[0], { usuario: 'ana', validated: 'sim' }), /true ou false/);
});

test('[RF-11] depois da revisão, requisitos são remapeados e liberados; recusa humana é mantida', () => {
  const { catalogo, desktop, pend1 } = cenario();
  const { aceitos } = normalizarRequisitos(catalogo, [
    { texto: '16 GB', escopo: ESCOPO.ITEM, categoria: CATEGORIA.TECNICA, item_id: desktop.item_id, evidencia: EV },
    { texto: 'Tela 14"', escopo: ESCOPO.ITEM, categoria: CATEGORIA.TECNICA, item_id: pend1.item_id, evidencia: EV },
  ]);
  const recusado = validarManualmente(catalogo, aceitos[0], { usuario: 'ana', validated: false, justificativa: 'x' });
  const resolvido = { ...catalogo, itens: catalogo.itens.map((i) => ({ ...i, reconciliation_status: 'CONCILIADO' })) };
  const depois = atualizarAposRevisao(resolvido, [recusado, aceitos[1]]);
  assert.deepEqual(depois.map((r) => r.validated), [false, true]);
  const removido = atualizarAposRevisao({ ...resolvido, itens: [] }, [aceitos[1]]);
  assert.equal(removido[0].motivo_nao_validado, 'ITEM_REMOVIDO_DO_CATALOGO');
});
