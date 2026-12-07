// Vínculo entre documentos do fornecedor (proposta, catálogo técnico, folder) e objetos do catálogo.
//  - só é possível vincular a objetos do catálogo DESTA licitação (item_id da extração);
//  - o rótulo exibido vem do catálogo, nunca do texto do fornecedor ou da IA;
//  - quando o fornecedor escreve só a numeração, a busca é exata: "Item 3" não vira "Item 003"
//    sozinho; o sistema só SUGERE o candidato para revisão.
import { RECONCILIACAO, limparCodigo, lerNumeracao, mesmoValorNumerico } from '../../../shared/item-identity.js';
import { buscarPorItemId } from './catalogo.js';

export const REJEICAO_VINCULO = Object.freeze({ FORA_DO_CATALOGO: 'FORA_DO_CATALOGO', SEM_ITEM_ID: 'SEM_ITEM_ID' });

export function vincularDocumentoFornecedor(catalogo, { documento_id, cnpj = null, item_ids = [] }) {
  if (!documento_id) throw new Error('documento_id é obrigatório.');
  const vinculos = [];
  const rejeitados = [];
  for (const itemId of [...new Set(item_ids)]) {
    if (!itemId) {
      rejeitados.push({ item_id: itemId, motivo: REJEICAO_VINCULO.SEM_ITEM_ID });
      continue;
    }
    const item = buscarPorItemId(catalogo, itemId);
    if (!item) {
      rejeitados.push({ item_id: itemId, motivo: REJEICAO_VINCULO.FORA_DO_CATALOGO });
      continue;
    }
    vinculos.push({
      documento_id,
      cnpj,
      item_id: item.item_id,
      catalog_id: item.catalog_id,
      rotulo: item.rotulo,
      item_pendente: item.reconciliation_status === RECONCILIACAO.PENDENTE,
    });
  }
  return { vinculos, rejeitados };
}

// Procura o objeto pela numeração escrita pelo fornecedor ("Grupo 1 - Item 003").
export function buscarPorNumeracao(catalogo, texto) {
  const { lote, item } = typeof texto === 'string' ? lerNumeracao(texto) : { lote: limparCodigo(texto?.lote), item: limparCodigo(texto?.item) };
  if (!item) return { encontrado: null, sugestoes: [] };
  const mesmoGrupo = (i) => (lote ? i.lote_oficial === lote : true);
  const exatos = catalogo.itens.filter((i) => i.numero_oficial === item && mesmoGrupo(i));
  const sugestoes = catalogo.itens
    .filter((i) => !exatos.includes(i))
    .filter((i) => mesmoValorNumerico(i.numero_oficial, item) && (!lote || i.lote_oficial === lote || mesmoValorNumerico(i.lote_oficial, lote)))
    .map((i) => ({ item_id: i.item_id, rotulo: i.rotulo, motivo: 'Mesmo valor numérico, escrita diferente: confirme antes de vincular.' }));
  return { encontrado: exatos.length === 1 ? exatos[0].item_id : null, ambiguos: exatos.length > 1 ? exatos.map((i) => i.item_id) : [], sugestoes };
}
