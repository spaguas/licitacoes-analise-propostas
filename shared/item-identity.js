// Identidade dos objetos do catálogo de uma licitação.
// Módulo puro (sem Node, sem DOM): usado igual pelo backend e pelo frontend, para que os dois
// lados nunca discordem sobre "qual item é este".
//
// Regras (descrição do projeto):
//  - a numeração oficial é texto: preserva zeros, pontuação e a hierarquia lote/item
//    ("003" e "3" são códigos DIFERENTES; "1.2" e "1-2" também);
//  - item sem número é identificado pelo nome normalizado;
//  - o item_id é um identificador interno gerado a partir do catálogo daquela extração,
//    não representa um produto predefinido.

export const RECONCILIACAO = Object.freeze({ CONCILIADO: 'CONCILIADO', PENDENTE: 'PENDENTE' });

// Limpa um código oficial sem mudar o seu significado: só normaliza Unicode e espaços.
// Nunca remove zeros à esquerda nem pontuação interna.
export function limparCodigo(valor) {
  if (valor === null || valor === undefined) return null;
  const s = String(valor).normalize('NFC').replace(/\s+/g, ' ').trim();
  return s === '' ? null : s;
}

// Nome normalizado para comparação: sem acentos, minúsculo, só letras e números.
export function normalizarNome(nome) {
  return String(nome ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const CODIGO = '([0-9][0-9A-Za-z./-]*)';
const RE_LOTE = new RegExp(`\\b(?:lote|grupo)\\s*(?:n(?:[º°o]|\\.)?\\s*)?${CODIGO}`, 'i');
const RE_ITEM = new RegExp(`\\bitem\\s*(?:n(?:[º°o]|\\.)?\\s*)?${CODIGO}`, 'i');

function semPontuacaoFinal(codigo) {
  return codigo ? codigo.replace(/[./-]+$/, '') : codigo;
}

// Lê a numeração escrita num texto ("Lote 02 - Item 003", "Grupo 1, item 3.1", "Item nº 007").
// Devolve os códigos exatamente como escritos (só a pontuação de fim de frase sai).
export function lerNumeracao(texto) {
  const s = String(texto ?? '');
  const lote = s.match(RE_LOTE);
  const item = s.match(RE_ITEM);
  return {
    lote: lote ? semPontuacaoFinal(lote[1]) : null,
    item: item ? semPontuacaoFinal(item[1]) : null,
  };
}

// Chave de identidade (texto opaco). Com número: lote + número. Sem número: lote + nome normalizado.
export function chaveDeIdentidade({ lote = null, numero = null, nome = null } = {}) {
  const l = limparCodigo(lote) ?? '';
  const n = limparCodigo(numero);
  if (n) return JSON.stringify(['N', l, n]);
  const nn = normalizarNome(nome);
  if (!nn) throw new Error('Item sem número e sem nome não tem identidade.');
  return JSON.stringify(['D', l, nn]);
}

export function lerChave(chave) {
  const [tipo, lote, valor] = JSON.parse(chave);
  return { tipo: tipo === 'N' ? 'NUMERO' : 'NOME', lote: lote || null, valor };
}

export function mesmaIdentidade(a, b) {
  return chaveDeIdentidade(a) === chaveDeIdentidade(b);
}

// "003" e "3" são diferentes, mas têm o mesmo valor numérico. Serve só para SUGERIR revisão,
// nunca para vincular automaticamente.
export function mesmoValorNumerico(a, b) {
  const x = limparCodigo(a);
  const y = limparCodigo(b);
  if (!x || !y || x === y) return false;
  const partes = (c) => c.split(/[./-]/).map((p) => (/^\d+$/.test(p) ? String(Number(p)) : p.toLowerCase()));
  const px = partes(x);
  const py = partes(y);
  return px.length === py.length && px.every((p, i) => p === py[i]);
}

// Semelhança entre nomes (coeficiente de Dice sobre trigramas de caracteres), de 0 a 1.
export function semelhancaNomes(a, b) {
  const na = normalizarNome(a);
  const nb = normalizarNome(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const trigramas = (s) => {
    const t = `  ${s} `;
    const m = new Map();
    for (let i = 0; i < t.length - 2; i++) {
      const g = t.slice(i, i + 3);
      m.set(g, (m.get(g) ?? 0) + 1);
    }
    return m;
  };
  const ta = trigramas(na);
  const tb = trigramas(nb);
  let comuns = 0;
  let total = 0;
  for (const [g, q] of ta) {
    comuns += Math.min(q, tb.get(g) ?? 0);
    total += q;
  }
  for (const q of tb.values()) total += q;
  return (2 * comuns) / total;
}

// FNV-1a de 32 bits: determinístico, sem dependências, igual no navegador e no Node.
function fnv1a(texto) {
  let h = 0x811c9dc5;
  for (const ch of String(texto)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

// item_id interno: depende da extração (catálogo) e da identidade do objeto dentro dela.
// O mesmo objeto em outra extração recebe outro item_id, de propósito.
export function gerarItemId(extracaoId, chave, desempate = '') {
  if (!extracaoId) throw new Error('item_id precisa do id da extração.');
  return `it_${fnv1a(`${extracaoId}|${chave}|${desempate}`)}`;
}

export function gerarHash(prefixo, ...partes) {
  return `${prefixo}_${fnv1a(partes.join('|'))}`;
}

// Rótulo de tela, montado a partir dos dados oficiais (nunca do texto devolvido pela IA).
export function rotuloOficial({ lote_oficial = null, numero_oficial = null, nome_oficial = '' } = {}) {
  const partes = [];
  if (lote_oficial) partes.push(`Grupo ${lote_oficial}`);
  if (numero_oficial) partes.push(`Item ${numero_oficial}`);
  if (nome_oficial) partes.push(nome_oficial);
  return partes.join(' · ');
}
