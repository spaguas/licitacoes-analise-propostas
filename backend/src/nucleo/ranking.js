// Ranking das propostas por item: quem mais se aproxima do ideal do edital.
//
// Aderência = pontos / requisitos avaliados do item (requisitos do item + gerais + comuns do grupo):
//   ATENDE = 1 · PARCIAL, VERIFICAR EXTERNAMENTE, REVISAR = 0,5 · NÃO COMPROVADO (falta informação) = 0,25 · NÃO ATENDE = 0
//   VAGO (requisito mal escrito), NÃO OFERTADO e AGUARDANDO ANÁLISE ficam fora da conta.
// O status usado é o final: se alguém revisou a linha, vale a revisão.
//
// Ordem: 1º quem atende tudo, 2º quem tem só pendências, 3º quem não atende algum requisito obrigatório,
// por último quem ainda não foi analisado. Dentro de cada faixa: maior aderência e, empatando, menor preço.

export const PESO_STATUS = {
  ATENDE: 1, PARCIAL: 0.5, 'VERIFICAR EXTERNAMENTE': 0.5, REVISAR: 0.5, 'NÃO COMPROVADO': 0.25, 'NÃO ATENDE': 0,
};
const PENDENTES = new Set(['PARCIAL', 'VERIFICAR EXTERNAMENTE', 'REVISAR']);
export const ORDEM_CLASSE = { atende: 0, pendencias: 1, nao_atende: 2, aguardando: 3 };

export function pontuar(linhas) {
  const r = { total: 0, atende: 0, nao_atende: 0, nao_atende_obrigatorio: 0, pendentes: 0, falta_info: 0, aguardando: 0, codigos_nao_atende: [] };
  let pontos = 0;
  for (const l of linhas) {
    if (l.status === 'AGUARDANDO ANÁLISE') { r.aguardando += 1; continue; }
    if (!(l.status in PESO_STATUS)) continue; // VAGO, NÃO OFERTADO
    r.total += 1;
    pontos += PESO_STATUS[l.status];
    if (l.status === 'ATENDE') r.atende += 1;
    else if (l.status === 'NÃO ATENDE') {
      r.nao_atende += 1;
      if (l.obrigatorio !== false) { r.nao_atende_obrigatorio += 1; r.codigos_nao_atende.push(l.requisito_codigo); }
    } else if (l.status === 'NÃO COMPROVADO') r.falta_info += 1;
    else if (PENDENTES.has(l.status)) r.pendentes += 1;
  }
  r.aderencia = r.total ? Math.round((pontos / r.total) * 1000) / 10 : null; // uma casa decimal
  r.classe = !r.total ? 'aguardando'
    : r.nao_atende_obrigatorio ? 'nao_atende'
      : (r.pendentes || r.falta_info || r.nao_atende) ? 'pendencias' : 'atende';
  return r;
}

export function ordenarRanking(lista) {
  const preco = (v) => (Number(v) > 0 ? Number(v) : Infinity);
  return [...lista].sort((a, b) => (ORDEM_CLASSE[a.classe] - ORDEM_CLASSE[b.classe])
    || ((b.aderencia ?? -1) - (a.aderencia ?? -1))
    || (preco(a.valor_unitario) - preco(b.valor_unitario))
    || String(a.empresa?.razao_social || '').localeCompare(String(b.empresa?.razao_social || ''), 'pt-BR'))
    .map((p, i) => ({ ...p, posicao: i + 1 }));
}
