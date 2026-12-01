// Decide se um lote de linhas do TR é "básico" (pode ir para a IA gratuita) ou precisa das IAs pagas.
// Básico = linhas curtas e diretas, do tipo "COR: preta", "GARANTIA: No mínimo 12 meses", "Interface USB 3.0".
// Qualquer sinal de regra composta (condição, exceção, remissão a outro trecho, faixa com dois limites)
// manda o lote para a rota pesada, porque é onde a IA gratuita mais erra.

const CONDICAO = /\b(caso|quando|salvo|exceto|desde que|se houver|na hip[oó]tese|conforme|de acordo com|nos termos|sob pena|respectiv|alternativamente|cumulativ|simultaneamente|inclusive|vedad[oa])\b/i;
const FAIXA = /\b(entre|de)\s+\d[\d.,]*\s*\S*\s+(e|a|at[eé])\s+\d/i;
const REMISSAO = /\b(item|subitem|anexo|cl[aá]usula|tabela)\s+[\divxlc]+(\.\d+)*\b/i;

export function linhasBasicas(linhas, { maxLinha = 140, maxLote = 1500 } = {}) {
  if (!linhas?.length) return false;
  let total = 0;
  for (const l of linhas) {
    const texto = String(l.texto || '').trim();
    total += texto.length;
    if (texto.length > maxLinha) return false;
    if (CONDICAO.test(texto) || FAIXA.test(texto) || REMISSAO.test(texto)) return false;
    if ((texto.match(/;/g) || []).length >= 2) return false; // várias exigências na mesma linha
  }
  return total <= maxLote;
}
