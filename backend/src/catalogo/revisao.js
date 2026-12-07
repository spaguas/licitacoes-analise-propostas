// Revisão humana de um conflito de identidade no catálogo.
// A pessoa vê as evidências dos candidatos (edital e TR lado a lado) e decide:
//  - MESCLAR: os candidatos são o mesmo objeto; fica o catalog_id escolhido em "manter";
//  - SEPARAR: são objetos diferentes; todos continuam no catálogo, agora conciliados.
// Toda decisão exige usuário e justificativa e fica no histórico do catálogo.
// O catálogo é tratado como imutável: a função devolve um catálogo novo.
import { RECONCILIACAO } from '../../../shared/item-identity.js';

export const DECISAO = Object.freeze({ MESCLAR: 'MESCLAR', SEPARAR: 'SEPARAR' });

export function evidenciasDoConflito(catalogo, conflitoId) {
  const conflito = catalogo.conflitos.find((c) => c.conflito_id === conflitoId);
  if (!conflito) throw new Error(`Conflito ${conflitoId} não encontrado.`);
  return conflito.catalog_ids.map((id) => {
    const item = catalogo.itens.find((i) => i.catalog_id === id);
    return { catalog_id: id, rotulo: item.rotulo, documentos: item.documentos, evidencias: item.evidencias };
  });
}

export function resolverConflito(catalogo, { conflito_id, decisao, manter = null, usuario, justificativa, quando = new Date().toISOString() }) {
  if (!usuario) throw new Error('A revisão exige o usuário responsável.');
  if (!justificativa || !String(justificativa).trim()) throw new Error('A revisão exige justificativa.');
  const conflito = catalogo.conflitos.find((c) => c.conflito_id === conflito_id);
  if (!conflito) throw new Error(`Conflito ${conflito_id} não encontrado.`);
  if (!Object.values(DECISAO).includes(decisao)) throw new Error(`Decisão inválida: ${decisao}`);

  const participantes = new Set(conflito.catalog_ids);
  const mapaItemIds = {};
  let itens = catalogo.itens.map((i) => ({ ...i }));

  if (decisao === DECISAO.MESCLAR) {
    if (!participantes.has(manter)) throw new Error('Em MESCLAR, "manter" deve ser um dos candidatos do conflito.');
    const destino = itens.find((i) => i.catalog_id === manter);
    for (const item of itens.filter((i) => participantes.has(i.catalog_id) && i.catalog_id !== manter)) {
      mapaItemIds[item.item_id] = destino.item_id;
      destino.evidencias = [...destino.evidencias, ...item.evidencias];
      destino.documentos = [...new Set([...destino.documentos, ...item.documentos])].sort();
      destino.variantes_de_nome = [...new Set([...destino.variantes_de_nome, item.nome_oficial, ...item.variantes_de_nome])].filter((n) => n !== destino.nome_oficial);
    }
    itens = itens.filter((i) => !participantes.has(i.catalog_id) || i.catalog_id === manter);
  }

  itens = itens.map((i) =>
    participantes.has(i.catalog_id)
      ? { ...i, reconciliation_status: RECONCILIACAO.CONCILIADO, conflito_id: null, resolvido_por: usuario }
      : i,
  );

  return {
    catalogo: {
      ...catalogo,
      itens,
      conflitos: catalogo.conflitos.filter((c) => c.conflito_id !== conflito_id),
      historico: [
        ...catalogo.historico,
        { quando, usuario, justificativa, conflito_id, motivo: conflito.motivo, decisao, manter, candidatos: [...participantes] },
      ],
    },
    mapaItemIds,
  };
}
