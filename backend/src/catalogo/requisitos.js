// Requisitos extraídos pela IA, conferidos contra o catálogo da extração.
//
//  - escopo: PROPOSAL (obrigação geral da proposta) ou ITEM (vinculado a um objeto do catálogo);
//  - categoria: TECNICA, ADMINISTRATIVA, LEGAL ou FINANCEIRA, independente do escopo;
//  - a IA devolve só o item_id; nome e número oficiais vêm do catálogo (o que a IA escrever como
//    rótulo é descartado);
//  - requisitos de item PENDENTE recebem validated=false e ficam fora da análise até a revisão humana;
//  - os demais chegam pré-validados (validated=true, validado_por=AUTOMATICO), sem perder a
//    possibilidade de validação humana.
import { RECONCILIACAO, gerarHash } from '../../../shared/item-identity.js';
import { buscarPorItemId } from './catalogo.js';

export const ESCOPO = Object.freeze({ PROPOSAL: 'PROPOSAL', ITEM: 'ITEM' });
export const CATEGORIA = Object.freeze({ TECNICA: 'TECNICA', ADMINISTRATIVA: 'ADMINISTRATIVA', LEGAL: 'LEGAL', FINANCEIRA: 'FINANCEIRA' });
export const REJEICAO = Object.freeze({
  SEM_TEXTO: 'SEM_TEXTO',
  ESCOPO_INVALIDO: 'ESCOPO_INVALIDO',
  CATEGORIA_INVALIDA: 'CATEGORIA_INVALIDA',
  ITEM_SEM_ITEM_ID: 'ITEM_SEM_ITEM_ID',
  ITEM_ID_FORA_DO_CATALOGO: 'ITEM_ID_FORA_DO_CATALOGO',
  PROPOSAL_COM_ITEM_ID: 'PROPOSAL_COM_ITEM_ID',
  SEM_EVIDENCIA: 'SEM_EVIDENCIA',
});
export const MOTIVO_NAO_VALIDADO = 'ITEM_PENDENTE_DE_RECONCILIACAO';

// Campos que a IA às vezes devolve e que o sistema NÃO usa (o rótulo vem do catálogo).
const CAMPOS_DESCARTADOS = ['numero_item', 'nome_item', 'item_numero', 'item_nome', 'lote', 'grupo', 'rotulo'];

function motivosDeRejeicao(bruto, catalogo) {
  const m = [];
  if (!bruto || typeof bruto.texto !== 'string' || !bruto.texto.trim()) m.push(REJEICAO.SEM_TEXTO);
  if (!Object.values(ESCOPO).includes(bruto?.escopo)) m.push(REJEICAO.ESCOPO_INVALIDO);
  if (!Object.values(CATEGORIA).includes(bruto?.categoria)) m.push(REJEICAO.CATEGORIA_INVALIDA);
  if (bruto?.escopo === ESCOPO.ITEM) {
    if (!bruto.item_id) m.push(REJEICAO.ITEM_SEM_ITEM_ID);
    else if (!buscarPorItemId(catalogo, bruto.item_id)) m.push(REJEICAO.ITEM_ID_FORA_DO_CATALOGO);
  }
  if (bruto?.escopo === ESCOPO.PROPOSAL && bruto.item_id) m.push(REJEICAO.PROPOSAL_COM_ITEM_ID);
  const ev = bruto?.evidencia;
  if (!ev || !ev.documento || !Number.isInteger(ev.pagina) || !String(ev.trecho ?? '').trim()) m.push(REJEICAO.SEM_EVIDENCIA);
  return m;
}

function estadoDeValidacao(item) {
  if (item && item.reconciliation_status === RECONCILIACAO.PENDENTE) {
    return { validated: false, validado_por: null, motivo_nao_validado: MOTIVO_NAO_VALIDADO };
  }
  return { validated: true, validado_por: 'AUTOMATICO', motivo_nao_validado: null };
}

export function normalizarRequisitos(catalogo, brutos = []) {
  const aceitos = [];
  const rejeitados = [];
  const vistos = new Set();
  for (const bruto of brutos) {
    const motivos = motivosDeRejeicao(bruto, catalogo);
    if (motivos.length) {
      rejeitados.push({ bruto, motivos });
      continue;
    }
    const item = bruto.escopo === ESCOPO.ITEM ? buscarPorItemId(catalogo, bruto.item_id) : null;
    const id = gerarHash('rq', catalogo.extracao_id, bruto.escopo, item?.item_id ?? '', bruto.texto.trim(), bruto.evidencia.pagina);
    if (vistos.has(id)) continue; // a mesma linha devolvida duas vezes pela IA
    vistos.add(id);
    const limpo = Object.fromEntries(Object.entries(bruto).filter(([k]) => !CAMPOS_DESCARTADOS.includes(k)));
    aceitos.push({
      ...limpo,
      id,
      texto: bruto.texto.trim(),
      item_id: item?.item_id ?? null,
      catalog_id: item?.catalog_id ?? null,
      item_rotulo: item?.rotulo ?? null,
      ...estadoDeValidacao(item),
      historico_validacao: [],
    });
  }
  return { aceitos, rejeitados };
}

// Só os requisitos validados entram na comparação com as propostas.
export function requisitosParaAnalise(requisitos) {
  return requisitos.filter((r) => r.validated === true);
}

// Validação humana de UM requisito. Não é possível validar requisito de item ainda pendente:
// primeiro se resolve a identidade do item (revisão do catálogo).
export function validarManualmente(catalogo, requisito, { usuario, validated, justificativa = '' }) {
  if (!usuario) throw new Error('Validação manual exige o usuário responsável.');
  if (typeof validated !== 'boolean') throw new Error('validated deve ser true ou false.');
  const item = requisito.item_id ? buscarPorItemId(catalogo, requisito.item_id) : null;
  if (requisito.escopo === ESCOPO.ITEM && !item) throw new Error('O item deste requisito não existe mais no catálogo.');
  if (validated && item?.reconciliation_status === RECONCILIACAO.PENDENTE) {
    throw new Error('Resolva a identidade do item no catálogo antes de validar este requisito.');
  }
  return {
    ...requisito,
    validated,
    validado_por: validated ? `HUMANO:${usuario}` : null,
    motivo_nao_validado: validated ? null : `RECUSADO_POR:${usuario}`,
    historico_validacao: [...(requisito.historico_validacao ?? []), { usuario, validated, justificativa }],
  };
}

// Depois de uma revisão do catálogo: troca item_ids mesclados, refaz rótulos e libera os
// requisitos cujo item deixou de estar pendente. Recusas humanas são preservadas.
export function atualizarAposRevisao(catalogo, requisitos, mapaItemIds = {}) {
  return requisitos.map((r) => {
    if (r.escopo !== ESCOPO.ITEM) return r;
    const novoId = mapaItemIds[r.item_id] ?? r.item_id;
    const item = buscarPorItemId(catalogo, novoId);
    if (!item) return { ...r, validated: false, motivo_nao_validado: 'ITEM_REMOVIDO_DO_CATALOGO' };
    const base = { ...r, item_id: item.item_id, catalog_id: item.catalog_id, item_rotulo: item.rotulo };
    if (r.motivo_nao_validado && r.motivo_nao_validado !== MOTIVO_NAO_VALIDADO) return base; // recusa humana
    if (r.validado_por?.startsWith('HUMANO:')) return base;
    return { ...base, ...estadoDeValidacao(item) };
  });
}
