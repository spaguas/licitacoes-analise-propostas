// Documentos da mesma empresa no mesmo pregão (proposta comercial, prospecto, catálogo...).
// Cada PDF continua sendo uma linha em "propostas", mas os complementares apontam para a proposta
// principal (propostas.principal_id). A análise, o checklist e o texto de recusa são por EMPRESA:
// os campos comerciais vêm de quem os tiver e as especificações dos documentos se somam.
import { normalizarNumeroItem } from './normalizacao.js';
import { STATUS } from './regras.js';

export const principalDe = (p) => p?.principal_id || p?.id;

// Escolhe a proposta principal de uma empresa: a mais antiga que não é complemento de outra.
export function escolherPrincipal(propostasDaEmpresa) {
  const ordem = [...propostasDaEmpresa].sort((a, b) => String(a.criado_em).localeCompare(String(b.criado_em)));
  return ordem.find((p) => !p.principal_id) || ordem[0] || null;
}

// Agrupa os itens extraídos por empresa (proposta principal) e número do item.
// Ordem dentro do grupo: primeiro quem tem preço (é a proposta comercial), depois a principal, depois a mais antiga.
export function agruparItens(propostas, itensProposta, itensDoPregao = []) {
  const propPorId = Object.fromEntries(propostas.map((p) => [p.id, p]));
  const grupos = new Map();
  for (const ip of itensProposta) {
    const p = propPorId[ip.proposta_id];
    if (!p) continue;
    const chave = `${principalDe(p)}|${normalizarNumeroItem(ip.item_numero, itensDoPregao) || String(ip.item_numero)}`;
    if (!grupos.has(chave)) grupos.set(chave, []);
    grupos.get(chave).push(ip);
  }
  const temPreco = (ip) => Number(ip.valor_unitario) > 0;
  for (const lista of grupos.values()) {
    lista.sort((a, b) => (temPreco(b) - temPreco(a))
      || (Boolean(propPorId[a.proposta_id].principal_id) - Boolean(propPorId[b.proposta_id].principal_id))
      || String(a.criado_em).localeCompare(String(b.criado_em)));
  }
  return grupos;
}

// Item "representante" de cada grupo: é nele que a análise roda e as avaliações ficam gravadas.
// Devolve Map(id do representante -> todos os itens do grupo, representante primeiro).
export function representantes(grupos) {
  return new Map([...grupos.values()].map((lista) => [lista[0].id, lista]));
}

// Grupo do item (representante primeiro); um item solto vira grupo de um só.
export function grupoDoItem(ip, propostas, itensProposta, itensDoPregao = []) {
  for (const lista of agruparItens(propostas, itensProposta, itensDoPregao).values()) {
    if (lista.some((x) => x.id === ip.id)) return lista;
  }
  return [ip];
}

// Campos comerciais do item, somando os documentos (vale o primeiro preenchido, na ordem do grupo).
const CAMPOS = ['marca', 'fabricante', 'modelo', 'quantidade', 'valor_unitario'];
export function mesclarCampos(lista) {
  const base = { ...lista[0] };
  for (const c of CAMPOS) base[c] = lista.map((ip) => ip[c]).find((v) => v !== null && v !== undefined && String(v).trim() !== '') ?? null;
  return base;
}

// Junta o resultado do de-para com todas as especificações (base) e o de cada documento sozinho (candidatos).
// - documentos dizem coisas diferentes (um atende, outro não): NÃO ATENDE, citando os dois trechos;
// - a base não achou nada e algum documento sozinho achou: vale o documento que achou.
// candidatos: [{ r: resultado de avaliar(), spec, documento: 'nome do arquivo' }]
const INFORMATIVOS = new Set([STATUS.ATENDE, STATUS.NAO_ATENDE, STATUS.PARCIAL]);
export function combinarDocumentos(base, specBase, documentoBase, candidatos) {
  const uteis = candidatos.filter((c) => INFORMATIVOS.has(c.r.status));
  if (!uteis.length) return { r: base, spec: specBase };
  if (!INFORMATIVOS.has(base.status)) {
    const pior = uteis.find((c) => c.r.status === STATUS.NAO_ATENDE) || uteis.find((c) => c.r.status === STATUS.PARCIAL) || uteis[0];
    return { r: pior.r, spec: pior.spec };
  }
  const cita = (spec, doc) => `${doc || 'proposta'}${spec?.origem?.pagina ? ` (p. ${spec.origem.pagina})` : ''} informa "${spec?.origem?.trecho ?? ''}"`;
  const contraria = base.status === STATUS.ATENDE
    ? uteis.find((c) => c.r.status === STATUS.NAO_ATENDE)
    : base.status === STATUS.NAO_ATENDE ? uteis.find((c) => c.r.status === STATUS.ATENDE) : null;
  if (!contraria) return { r: base, spec: specBase };
  const [atende, naoAtende] = base.status === STATUS.ATENDE
    ? [{ spec: specBase, doc: documentoBase }, { spec: contraria.spec, doc: contraria.documento, r: contraria.r }]
    : [{ spec: contraria.spec, doc: contraria.documento }, { spec: specBase, doc: documentoBase, r: base }];
  return {
    r: {
      ...naoAtende.r, status: STATUS.NAO_ATENDE, metodo: 'regra', precisa_ia: false, divergencia: true,
      justificativa: `Divergência entre os documentos do licitante: ${cita(atende.spec, atende.doc)}, mas ${cita(naoAtende.spec, naoAtende.doc)}. ${naoAtende.r.justificativa}`,
    },
    spec: naoAtende.spec,
  };
}
