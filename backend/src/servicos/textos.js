// Textos formais gerados a partir dos resultados da análise (sem IA: nada é inventado).
//  - recusa:     exigências obrigatórias NÃO ATENDIDAS, com exigido × ofertado × motivo e fundamentação legal
//  - diligencia: pontos faltantes, vagos ou a revisar, pedindo comprovação ao licitante
// O texto é uma SUGESTÃO para quem conduz a licitação (pregoeiro(a), agente ou comissão de contratação, conforme a modalidade), que decide e assina.
import { normalizarNumeroItem } from '../nucleo/normalizacao.js';
import { condutor, nomeModalidade } from '../nucleo/modalidades.js';

const PENDENTES = ['NÃO COMPROVADO', 'VAGO', 'REVISAR', 'PARCIAL', 'VERIFICAR EXTERNAMENTE'];

const dataExtenso = (d = new Date()) => d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
const moeda = (v) => (v == null || v === '' ? 'não informado' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const cnpjFormatado = (c) => {
  const d = String(c ?? '').replace(/\W/g, '');
  return d.length === 14 ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}` : (c || 'não informado');
};
const origem = (l) => `${l.fonte?.sigla || 'Edital/TR'}${l.pagina_edital ? `, p. ${l.pagina_edital}` : ''}`;
const limpar = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();

// Motivo em linguagem de documento: só a explicação principal (sem "ia-forte: … | ia-media: …")
// e operadores por extenso ("não atende >= 36 meses" -> "não atende ao mínimo de 36 meses").
function motivoFormal(justificativa) {
  let t = limpar(justificativa);
  const m = t.match(/^ia-forte:\s*(.*?)\s*\|\s*ia-media:/);
  if (m) t = m[1];
  t = t.replace(/^Faltante na proposta:\s*/i, 'Informação ausente na proposta: ')
    .replace(/(n[ãa]o )?atende >= /g, (_, nao) => `${nao || ''}atende ao mínimo de `)
    .replace(/(n[ãa]o )?atende <= /g, (_, nao) => `${nao || ''}atende ao máximo de `)
    .replace(/(n[ãa]o )?atende = /g, (_, nao) => `${nao || ''}atende ao valor exigido de `)
    .replace(/(n[ãa]o )?atende > /g, (_, nao) => `${nao || ''}atende ao exigido (acima de `)
    .replace(/(n[ãa]o )?atende < /g, (_, nao) => `${nao || ''}atende ao exigido (abaixo de `);
  if (/\((acima|abaixo) de [^)]*$/.test(t)) t = t.replace(/\.?$/, ').');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function cabecalho({ pregao, fornecedor, itens }) {
  const linhas = [
    `${nomeModalidade(pregao)} nº ${pregao.numero || 'não informado'}${pregao.processo ? ` · Processo nº ${pregao.processo}` : ''}`,
    pregao.orgao ? `Órgão: ${pregao.orgao}` : null,
    `Licitante: ${fornecedor?.razao_social || 'não informado'} · CNPJ ${cnpjFormatado(fornecedor?.cnpj)}`,
    ...itens.map((i) => `Item ${i.numero}${i.descricao ? ` (${i.descricao})` : ''}: ofertado ${[i.marca, i.modelo].filter(Boolean).join(' / ') || 'marca/modelo não informados'}, ${i.quantidade != null ? `${i.quantidade} un.` : 'quantidade não informada'}, valor unitário ${moeda(i.valor_unitario)}.`),
  ];
  return linhas.filter(Boolean).join('\n');
}

function blocoLinha(l, n, pregao) {
  // Campos da proposta (marca, valor...) não são citação literal: saem sem aspas, como dados extraídos.
  const ofertado = !l.ofertado ? 'a proposta não apresenta essa informação'
    : l.ofertado_campos ? `${limpar(l.ofertado)} (dados extraídos da proposta)`
      : `"${limpar(l.ofertado)}"${l.pagina_proposta ? ` (${l.arquivo_proposta || 'proposta'}, p. ${l.pagina_proposta})` : ''}`;
  return [
    `${n}. [${l.requisito_codigo}] ${l.grupo_nome}${l.secao && !String(l.grupo_nome).includes(l.secao) ? `: ${l.secao}` : ''}`,
    `   Exigido (${origem(l)}): "${limpar(l.exigido)}"`,
    `   Ofertado: ${ofertado}`,
    `   Motivo: ${motivoFormal(l.justificativa)}${l.revisao_status === 'corrigido' || l.revisao_status === 'confirmado' ? ` (resultado conferido ${condutor(pregao).pelo})` : ''}`,
  ].join('\n');
}

export function montarTexto({ pregao, fornecedorVisao, itensOfertados, tipo = 'recusa', incluirPendencias = false, local = '' }) {
  const linhas = fornecedorVisao.linhas.filter((l) => l.status !== 'NÃO OFERTADO');
  const naoAtende = linhas.filter((l) => l.status === 'NÃO ATENDE' && l.obrigatorio !== false);
  const pendentes = linhas.filter((l) => PENDENTES.includes(l.status));
  const fornecedor = fornecedorVisao.fornecedor;
  // Itens da recusa: só os que têm problema. Falha em requisito geral, de lote ou de habilitação vale para todos.
  const todosOsItens = itensOfertados.map((i) => `${i.numero}`);
  const soDeItem = naoAtende.every((l) => String(l.grupo || '').startsWith('item_'));
  // Mesma normalização usada para saber quais itens foram ofertados (visaoCompleta).
  const itensComProblema = soDeItem ? todosOsItens.filter((n) => naoAtende.some((l) => normalizarNumeroItem(l.grupo.slice(5)) === n)) : todosOsItens;
  const itensTexto = (itensComProblema.length ? itensComProblema : todosOsItens).join(', ') || 'não informado';
  const cab = cabecalho({ pregao, fornecedor, itens: itensOfertados });

  if (tipo === 'diligencia') {
    const lista = pendentes.length ? pendentes : [];
    return {
      tipo, codigos: lista.map((l) => l.requisito_codigo),
      texto: [
        'SOLICITAÇÃO DE DILIGÊNCIA: COMPLEMENTAÇÃO DA PROPOSTA',
        '',
        cab,
        '',
        lista.length
          ? `Na análise da proposta em confronto com o Edital e o Termo de Referência, os pontos abaixo não puderam ser confirmados com as informações apresentadas. Solicita-se ao licitante que, no prazo fixado ${condutor(pregao).pelo}, apresente documentação que comprove o atendimento de cada um deles (por exemplo, catálogo, ficha técnica ou declaração do fabricante), sem alteração da substância da proposta:`
          : 'Na análise da proposta, não foram identificados pontos pendentes de comprovação.',
        '',
        ...lista.map((l, i) => blocoLinha(l, i + 1, pregao)).flatMap((b) => [b, '']),
        'A complementação deverá se limitar a esclarecer ou comprovar informações já existentes na data da apresentação da proposta.',
        '',
        `${local || '[Local]'}, ${dataExtenso()}.`,
        '',
        '_______________________________________',
        condutor(pregao).titulo,
        '',
        `Texto sugerido pelo sistema de análise de propostas, sujeito à conferência e decisão ${condutor(pregao).do}.`,
      ].join('\n'),
    };
  }

  const conclusao = naoAtende.length
    ? `Diante do exposto, sugere-se a RECUSA (desclassificação) da proposta do licitante ${fornecedor?.razao_social || ''} para o(s) item(ns) ${itensTexto}, por não obedecer às especificações técnicas pormenorizadas no Edital e em seus Anexos, com fundamento no art. 59, inciso II, da Lei nº 14.133/2021, cabendo ${condutor(pregao).ao} a decisão final.`
    : 'Não foram identificadas exigências obrigatórias não atendidas que justifiquem a recusa da proposta. Recomenda-se, se for o caso, a solicitação de diligência para os pontos pendentes.';
  const textoPendencias = incluirPendencias && pendentes.length
    ? ['', `Além dos motivos acima, ${pendentes.length} ponto(s) não puderam ser confirmados com as informações da proposta (informação ausente, vaga ou a revisar):`, '',
      ...pendentes.map((l, i) => blocoLinha(l, i + 1, pregao)).flatMap((b) => [b, ''])]
    : [];
  return {
    tipo,
    codigos: [...naoAtende, ...(incluirPendencias ? pendentes : [])].map((l) => l.requisito_codigo),
    texto: [
      'ANÁLISE TÉCNICA DA PROPOSTA: MOTIVOS DA RECUSA',
      '',
      cab,
      '',
      naoAtende.length
        ? `Após a análise da proposta em confronto com as especificações técnicas do Termo de Referência e com as regras do Edital, verificou-se que ela não atende a ${naoAtende.length} exigência(s) obrigatória(s), detalhadas a seguir:`
        : 'Após a análise da proposta em confronto com as especificações técnicas do Termo de Referência e com as regras do Edital:',
      '',
      ...naoAtende.map((l, i) => blocoLinha(l, i + 1, pregao)).flatMap((b) => [b, '']),
      ...textoPendencias,
      conclusao,
      '',
      `${local || '[Local]'}, ${dataExtenso()}.`,
      '',
      '_______________________________________',
      condutor(pregao).titulo,
      '',
      `Texto sugerido pelo sistema de análise de propostas, sujeito à conferência e decisão ${condutor(pregao).do}.`,
    ].join('\n'),
  };
}

// Tira travessão (—) e meia-risca (–) de um texto formal. A IA de redação às vezes ignora a regra do prompt.
//  - "TÍTULO — SUBTÍTULO" ou "Geral — 5. SEÇÃO" (primeiro travessão da linha, antes de qualquer dois-pontos) -> ": "
//  - qualquer outro travessão no meio da frase -> ", "
//  - trechos entre aspas (citação literal do edital ou da proposta) ficam como estão.
export function semTravessao(texto) {
  return String(texto ?? '').split('\n').map((linha) => {
    const partes = linha.split(/("[^"]*")/); // índices ímpares = trechos entre aspas
    let primeira = true;
    return partes.map((parte, i) => {
      if (i % 2 === 1) return parte;
      return parte.replace(/\s*[—–]\s*/g, (_, pos) => {
        const antes = partes.slice(0, i).join('') + parte.slice(0, pos);
        const titulo = primeira && !antes.includes(':') && !/[.,;]\s*$/.test(antes);
        primeira = false;
        return titulo ? ': ' : ', ';
      }).replace(/,\s*([,.;:])/g, '$1');
    }).join('');
  }).join('\n');
}

// Versão para o Word: HTML simples salvo como .doc (o Word abre normalmente).
export function textoParaDoc(texto, titulo) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const corpo = texto.split('\n').map((l) => (l.trim() ? `<p>${esc(l).replace(/^ {3}/, '&nbsp;&nbsp;&nbsp;&nbsp;')}</p>` : '<p>&nbsp;</p>')).join('\n');
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${esc(titulo)}</title>
<style>body{font-family:Arial,sans-serif;font-size:12pt;line-height:1.4} p{margin:0 0 4pt}</style></head><body>${corpo}</body></html>`;
}
