// Comparação requisito × especificação ofertada (etapa E6), sem IA.
// A ORDEM das verificações é parte da regra de negócio — não altere sem atualizar os testes:
//   0. requisitos especiais (campos obrigatórios da proposta, verificação externa)
//   1. sem especificação ligada            -> NÃO COMPROVADO
//   2. proposta nega expressamente         -> NÃO ATENDE
//   3. só identificador de modelo          -> VERIFICAR EXTERNAMENTE
//   4. falta a grandeza exigida            -> NÃO COMPROVADO
//   5. termo vago                          -> VAGO
//   6. alternativas ou contradição         -> REVISAR
//   7. regra do tipo (ou IA, para texto livre, condicional e equivalência de norma)
// REGRA FIXA: ausência de informação NUNCA vira NÃO ATENDE.

import { converter, extrairQuantidade } from './unidades.js';
import { normalizar } from './texto.js';
import { normalizarOperador } from './normalizacao.js';

export const STATUS = {
  ATENDE: 'ATENDE',
  NAO_ATENDE: 'NÃO ATENDE',
  PARCIAL: 'PARCIAL',
  NAO_COMPROVADO: 'NÃO COMPROVADO',
  VAGO: 'VAGO',
  VERIFICAR: 'VERIFICAR EXTERNAMENTE',
  REVISAR: 'REVISAR',
};

const COMPARA = {
  '>=': (a, b) => a >= b,
  '<=': (a, b) => a <= b,
  '>': (a, b) => a > b,
  '<': (a, b) => a < b,
  '=': (a, b) => Math.abs(a - b) < 1e-9,
};

const resultado = (status, justificativa, extra = {}) => ({ status, justificativa, metodo: 'regra', precisa_ia: false, ...extra });
const paraIA = (motivo) => ({ status: null, justificativa: motivo, metodo: 'ia', precisa_ia: true });
const fmt = (n) => Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 3 });
const PLURAL = { dia: 'dias', mes: 'meses', ano: 'anos', un: 'unidades', h: 'horas' };
const un = (valor, unidade) => (Number(valor) !== 1 && PLURAL[String(unidade).toLowerCase()]) || unidade;

function quantidadeDa(especificacao) {
  const v = especificacao.valor;
  if (typeof v === 'number' && especificacao.unidade) return { valor: v, unidade: especificacao.unidade };
  return extrairQuantidade(typeof v === 'string' ? v : especificacao.origem?.trecho);
}

const PALAVRAS_VAZIAS = new Set(['DEVERA', 'DEVE', 'POSSUIR', 'TER', 'COM', 'SEM', 'PARA', 'DOS', 'DAS', 'QUE', 'OU', 'UMA', 'UM', 'NO', 'NA', 'MINIMO', 'MAXIMO', 'TIPO', 'SUPERIOR', 'INTEGRADO', 'INTEGRADA']);
function temTermoEmComum(textoRequisito, especificacao) {
  const termos = normalizar(textoRequisito).split(/[^A-Z0-9.]+/).filter((t) => t.length >= 3 && !PALAVRAS_VAZIAS.has(t));
  const oferta = textoDa(especificacao);
  return termos.some((t) => oferta.includes(t));
}

// Todos os termos do atributo do requisito aparecem no atributo/seção/texto da especificação?
function mesmoAtributo(requisito, especificacao) {
  const termos = normalizar(requisito.atributo).split(/[_\s]+/).filter((t) => t.length >= 3 && !PALAVRAS_VAZIAS.has(t));
  const alvo = normalizar(`${especificacao.atributo_declarado ?? ''} ${especificacao.secao_declarada ?? ''} ${textoDa(especificacao)}`).replace(/_/g, ' ');
  return termos.length > 0 && termos.every((t) => alvo.includes(t));
}

function textoDa(especificacao) {
  return normalizar(`${especificacao.valor ?? ''} ${especificacao.origem?.trecho ?? ''}`);
}

// Modo rigoroso (opção do pregão): informação ausente na proposta vira NÃO ATENDE ("faltante").
// Desligado (padrão), ausência é NÃO COMPROVADO — normalmente resolvido por diligência.
function faltante(justificativa, opcoes) {
  return opcoes.ausenciaReprova
    ? resultado(STATUS.NAO_ATENDE, `Faltante na proposta: ${justificativa}`, { faltante: true })
    : resultado(STATUS.NAO_COMPROVADO, justificativa.charAt(0).toUpperCase() + justificativa.slice(1), { faltante: true });
}

// Campos obrigatórios da proposta: a IA copia os rótulos do edital ("Valor unitário e total do item", "Marca"),
// que precisam ser traduzidos para os campos gravados em itens_proposta (valor_unitario, marca...).
const preenchido = (v) => v != null && String(v).trim() !== '';
const CAMPOS_CONHECIDOS = {
  marca: (ip) => preenchido(ip.marca),
  fabricante: (ip) => preenchido(ip.fabricante),
  modelo: (ip) => preenchido(ip.modelo),
  quantidade: (ip) => preenchido(ip.quantidade),
  valor_unitario: (ip) => preenchido(ip.valor_unitario),
  // O total pode não vir escrito, mas é deduzido de unitário × quantidade.
  valor_total: (ip) => preenchido(ip.valor_total) || (preenchido(ip.valor_unitario) && preenchido(ip.quantidade)),
};

export function camposDoRotulo(rotulo) {
  const t = normalizar(rotulo).replace(/_/g, ' ');
  const campos = [];
  if (/\bMARCA/.test(t)) campos.push('marca');
  if (/FABRICANTE/.test(t)) campos.push('fabricante');
  if (/\bMODELO/.test(t)) campos.push('modelo');
  if (/QUANTIDADE|\bQTD|\bQTDE/.test(t)) campos.push('quantidade');
  if (/VALOR|PRECO/.test(t)) {
    const unitario = /UNIT/.test(t);
    const total = /TOTAL|GLOBAL/.test(t);
    if (unitario || !total) campos.push('valor_unitario');
    if (total) campos.push('valor_total');
  }
  return campos;
}

// ---------------------------------------------------------------- campos obrigatórios da proposta
// Obrigação de escopo PROPOSTA ("a proposta deverá conter valor unitário, marca e fabricante") não é
// característica do produto: confere-se nos campos extraídos da proposta, nunca no de-para com as
// especificações. Como a IA nem sempre marca o tipo "campos_proposta", o texto do requisito também é olhado.
const ROTULO_DO_CAMPO = { marca: 'Marca', fabricante: 'Fabricante', modelo: 'Modelo', quantidade: 'Quantidade', valor_unitario: 'Valor unitário', valor_total: 'Valor total' };
const PEDE_PREENCHIMENTO = /PREENCH|\bCAMPOS?\b|DEVERA (CONTER|CONSTAR|INFORMAR|INDICAR|APRESENTAR)|DEVE (CONTER|CONSTAR|INFORMAR|INDICAR)|CONSTAR (NA|DA) PROPOSTA|INFORMAR (NA|NO) (PROPOSTA|SISTEMA)/;
const TIPOS_COM_VALOR = ['numerico', 'faixa', 'norma', 'opcao'];
const PEDE_DOCUMENTO = /CATALOGO|FICHA|FOLDER|PROSPECTO|MANUA(L|IS)|DECLARA|CERTIFICA|LAUDO|ATESTADO|DOCUMENT|GARANTIA|ASSISTENCIA|AMOSTRA/;

// Campos citados num texto livre ("5.1.1. Valor unitário e total do item; 5.1.2. Marca; 5.1.3. Fabricante").
function camposCitados(texto) {
  const t = normalizar(texto);
  const campos = new Set();
  for (const pedaco of t.split(/[;\n]|\d+(?:\.\d+)+\.?/)) for (const c of camposDoRotulo(pedaco)) campos.add(c);
  return [...campos];
}

// Rótulos a conferir, ou null se o requisito não é sobre campos da proposta.
export function rotulosDosCamposDaProposta(requisito) {
  if (requisito.categoria === 'HABILITACAO') return null;
  const textoRequisito = `${requisito.origem?.trecho ?? ''} ${requisito.atributo ?? ''}`;
  if (requisito.tipo === 'campos_proposta') {
    if (requisito.opcoes?.length) return requisito.opcoes;
    return camposCitados(textoRequisito).map((c) => ROTULO_DO_CAMPO[c]);
  }
  // Outros tipos: só obrigações gerais (sem item) e sem valor a comparar, que falem de preencher campos.
  if (requisito.item_numero != null || TIPOS_COM_VALOR.includes(requisito.tipo)) return null;
  // Pedido de documento ("catálogo do fabricante", "declaração informando marca e modelo") não é campo da proposta.
  if (PEDE_DOCUMENTO.test(normalizar(textoRequisito))) return null;
  const campos = camposCitados(textoRequisito);
  const pedePreenchimento = PEDE_PREENCHIMENTO.test(normalizar(textoRequisito));
  if ((pedePreenchimento && campos.length >= 1) || campos.length >= 3) return campos.map((c) => ROTULO_DO_CAMPO[c]);
  return null;
}

// O que a proposta trouxe em cada campo, em texto (vai para a linha "Ofertado" do checklist e da recusa).
const brl = (v) => (Number.isFinite(Number(v)) ? Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : String(v));
const VALOR_DO_CAMPO = {
  marca: (ip) => ip.marca,
  fabricante: (ip) => ip.fabricante,
  modelo: (ip) => ip.modelo,
  quantidade: (ip) => (preenchido(ip.quantidade) ? `${fmt(ip.quantidade)} un.` : null),
  valor_unitario: (ip) => (preenchido(ip.valor_unitario) ? brl(ip.valor_unitario) : null),
  valor_total: (ip) => (preenchido(ip.valor_total) ? brl(ip.valor_total)
    : preenchido(ip.valor_unitario) && preenchido(ip.quantidade) ? `${brl(Number(ip.valor_unitario) * Number(ip.quantidade))} (unitário × quantidade)` : null),
};
export function evidenciaDosCampos(rotulos, itemProposta = {}) {
  const vistos = new Set(); const partes = [];
  for (const rotulo of rotulos) {
    for (const c of camposDoRotulo(rotulo)) {
      if (vistos.has(c)) continue;
      vistos.add(c);
      const v = VALOR_DO_CAMPO[c](itemProposta);
      if (preenchido(v)) partes.push(`${ROTULO_DO_CAMPO[c]}: ${v}`);
    }
  }
  return partes.length ? partes.join('; ') : null;
}

function avaliarCamposProposta(requisito, itemProposta, opcoes) {
  const rotulos = rotulosDosCamposDaProposta(requisito) || requisito.opcoes || [];
  const evidencia = evidenciaDosCampos(rotulos, itemProposta);
  const comEvidencia = (r) => ({ ...r, evidencia_campos: evidencia });
  return comEvidencia(avaliarRotulos(rotulos, itemProposta, opcoes));
}

function avaliarRotulos(rotulos, itemProposta, opcoes) {
  const presentes = []; const faltam = []; const conferirManual = [];
  for (const rotulo of rotulos) {
    const campos = camposDoRotulo(rotulo);
    if (!campos.length) { conferirManual.push(rotulo); continue; }
    (campos.every((c) => CAMPOS_CONHECIDOS[c](itemProposta)) ? presentes : faltam).push(rotulo);
  }
  if (faltam.length && !presentes.length) return faltante(`a proposta não informa: ${faltam.join(', ')}.`, opcoes);
  if (faltam.length) return resultado(STATUS.PARCIAL, `Informado: ${presentes.join(', ')}. Falta: ${faltam.join(', ')}.`);
  if (conferirManual.length) {
    return resultado(STATUS.REVISAR, `${presentes.length ? `Informado: ${presentes.join(', ')}. ` : ''}Conferir manualmente na proposta: ${conferirManual.join(', ')}.`);
  }
  if (!presentes.length) return resultado(STATUS.REVISAR, 'O requisito não lista quais campos são obrigatórios. Confira o requisito na Etapa 02.');
  return resultado(STATUS.ATENDE, `Campos informados: ${presentes.join(', ')}.`);
}

export function avaliar(requisito, especificacao, itemProposta = {}, opcoes = {}) {
  const tipo = requisito.tipo;

  // 0. Requisitos especiais
  if (tipo === 'campos_proposta' || rotulosDosCamposDaProposta(requisito)) return avaliarCamposProposta(requisito, itemProposta, opcoes);
  if (tipo === 'verificacao_externa') {
    const modelo = especificacao?.identificador_modelo ? especificacao.valor : itemProposta.modelo;
    return resultado(STATUS.VERIFICAR, `Conferir em fonte oficial (ficha técnica, benchmark, data de lançamento)${modelo ? ` para o modelo declarado: ${modelo}` : ''}.`);
  }

  // 1. Sem especificação ligada
  if (!especificacao) return faltante('a proposta não traz essa informação.', opcoes);

  const trecho = especificacao.origem?.trecho ?? '';

  // 2. Negação expressa ("Com monitor: Não", "não acompanha chave de ativação")
  if (especificacao.negado) return resultado(STATUS.NAO_ATENDE, `A proposta declara: "${trecho}".`);

  // 3. Só o identificador do modelo (ex.: "Ryzen 7 5700G") -> conferir na ficha técnica
  if (especificacao.identificador_modelo && ['numerico', 'faixa', 'booleano', 'norma'].includes(tipo)) {
    return resultado(STATUS.VERIFICAR, `Conferir na ficha técnica oficial do modelo declarado (${especificacao.valor}).`);
  }

  // 4. A especificação tem a grandeza exigida?
  let quantidade = null;
  if ((tipo === 'numerico' || tipo === 'faixa') && requisito.unidade) {
    quantidade = quantidadeDa(especificacao);
    const convertido = quantidade ? converter(quantidade.valor, quantidade.unidade, requisito.unidade) : null;
    if (convertido == null) {
      return faltante(`a especificação ligada ("${trecho}") não traz valor em ${requisito.unidade}.`, opcoes);
    }
    quantidade.convertido = convertido;
  }

  // 5. Termo vago
  if (especificacao.vago) return resultado(STATUS.VAGO, `A proposta usa termo sem compromisso verificável: "${trecho}".`);

  // 6. Alternativas ou contradição
  if (especificacao.alternativas?.length) {
    return resultado(STATUS.REVISAR, `A proposta oferece alternativas (${especificacao.alternativas.join(' / ')}); confirmar qual será entregue.`);
  }
  if (especificacao.contradiz) return resultado(STATUS.REVISAR, `A proposta se contradiz: ${especificacao.contradiz}.`);

  // 7. Regra do tipo
  switch (tipo) {
    case 'numerico': {
      const op = normalizarOperador(requisito.operador) ?? (requisito.operador == null ? '>=' : undefined);
      if (!op || !COMPARA[op]) return resultado(STATUS.REVISAR, `Regra do requisito com operador não reconhecido ("${requisito.operador}"). Corrija o requisito na Etapa 02.`);
      if (!Number.isFinite(Number(requisito.valor))) return resultado(STATUS.REVISAR, `Requisito numérico sem valor válido ("${requisito.valor}"). Corrija na Etapa 02.`);
      const ok = COMPARA[op](quantidade.convertido, Number(requisito.valor));
      return resultado(ok ? STATUS.ATENDE : STATUS.NAO_ATENDE,
        `${fmt(quantidade.valor)} ${un(quantidade.valor, quantidade.unidade)} ${ok ? 'atende' : 'não atende'} ${op} ${fmt(requisito.valor)} ${un(requisito.valor, requisito.unidade)}.`);
    }
    case 'faixa': {
      const x = quantidade.convertido;
      const ok = x >= Number(requisito.valor_min) && x <= Number(requisito.valor_max);
      return resultado(ok ? STATUS.ATENDE : STATUS.NAO_ATENDE,
        `${fmt(quantidade.valor)} ${quantidade.unidade} ${ok ? 'dentro' : 'fora'} da faixa de ${fmt(requisito.valor_min)} a ${fmt(requisito.valor_max)} ${requisito.unidade}.`);
    }
    case 'booleano': {
      if (especificacao.valor === false) return resultado(STATUS.NAO_ATENDE, `A proposta declara: "${trecho}".`);
      // Só vale como prova se a especificação mencionar o assunto do requisito (ex.: "Bluetooth").
      // Senão (ex.: "GPU integrada" × "Vega 8"), quem decide é a dupla de IAs.
      if (temTermoEmComum(requisito.origem?.trecho, especificacao)) return resultado(STATUS.ATENDE, `Declarado na proposta: "${trecho}".`);
      return paraIA(`Confirmar se "${trecho}" atende "${requisito.origem?.trecho ?? requisito.atributo}".`);
    }
    case 'opcao': {
      const ofertado = textoDa(especificacao);
      const ok = (requisito.opcoes || []).some((o) => ofertado.includes(normalizar(o)));
      if (ok) return resultado(STATUS.ATENDE, `Ofertado "${especificacao.valor}"; permitido: ${(requisito.opcoes || []).join(', ')}.`);
      // Só conclui NÃO ATENDE se a especificação trata do MESMO atributo (ex.: formato do gabinete × "ATX").
      // Se ela fala de outra coisa (ex.: "Tecnologia NVMe" × "SSD 1TB"), falta a informação.
      if (!mesmoAtributo(requisito, especificacao)) {
        return faltante(`a especificação ligada ("${trecho}") não informa ${requisito.atributo.replace(/_/g, ' ')}.`, opcoes);
      }
      return resultado(STATUS.NAO_ATENDE, `Ofertado "${especificacao.valor}"; permitido: ${(requisito.opcoes || []).join(', ')}.`);
    }
    case 'norma': {
      const exigido = normalizar(requisito.valor);
      const ofertado = textoDa(especificacao);
      if (exigido && ofertado.includes(exigido)) return resultado(STATUS.ATENDE, `A proposta cita ${requisito.valor}.`);
      // Sem nenhum código (letras + números) na oferta, não há o que comparar: falta a informação.
      if (!/[A-Z]+[\s.-]?\d|\d+[A-Z]/.test(ofertado)) {
        return faltante(`a proposta não informa a norma/padrão exigido (${requisito.valor}).`, opcoes);
      }
      return paraIA(`Avaliar equivalência entre "${requisito.valor}" e "${trecho}".`);
    }
    case 'texto_livre':
    case 'condicional':
      return paraIA('Requisito descritivo: julgamento por IA com segunda opinião.');
    default:
      return resultado(STATUS.REVISAR, `Tipo de requisito desconhecido: ${tipo}.`);
  }
}

// Junta os pareceres das duas IAs (E6): concordância vira o status; divergência vira REVISAR.
export function combinarPareceres(principal, segunda, opcoes = {}) {
  // No modo rigoroso, "não comprovado" das IAs também vira NÃO ATENDE (faltante).
  const ajustar = (p) => {
    if (!p || p.status !== STATUS.NAO_COMPROVADO) return p;
    return opcoes.ausenciaReprova
      ? { ...p, status: STATUS.NAO_ATENDE, justificativa: `Faltante na proposta: ${p.justificativa}`, faltante: true }
      : { ...p, faltante: true };
  };
  principal = ajustar(principal); segunda = ajustar(segunda);
  if (!principal) return resultado(STATUS.REVISAR, 'A IA principal não respondeu.', { metodo: 'ia' });
  if (!segunda) return { ...principal, metodo: 'ia', precisa_ia: false, concordancia_ias: null };
  const concordam = principal.status === segunda.status;
  return {
    status: concordam ? principal.status : STATUS.REVISAR,
    faltante: concordam && Boolean(principal.faltante),
    justificativa: `${opcoes.nomes?.[0] || 'ia-forte'}: ${principal.justificativa} | ${opcoes.nomes?.[1] || 'ia-media'}: ${segunda.justificativa}`,
    metodo: 'ia',
    precisa_ia: false,
    concordancia_ias: concordam,
  };
}

// Resumo sugerido por item e fornecedor (é sempre uma SUGESTÃO para o pregoeiro).
export function resumir(avaliacoes) {
  const obrig = avaliacoes.filter((a) => a.obrigatorio !== false);
  if (obrig.some((a) => a.status === STATUS.NAO_ATENDE)) return 'não atende';
  const pendentes = [STATUS.NAO_COMPROVADO, STATUS.VAGO, STATUS.VERIFICAR, STATUS.REVISAR, STATUS.PARCIAL];
  if (obrig.some((a) => pendentes.includes(a.status))) return 'pendente de verificação';
  return 'atende todos os obrigatórios';
}
