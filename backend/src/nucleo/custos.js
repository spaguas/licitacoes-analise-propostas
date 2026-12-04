// Custo estimado das chamadas de IA, a partir dos tokens gravados em execucoes_ia e dos preços do .env (PRECOS_IA).
// Preço em US$ por 1 milhão de tokens. Tokens de raciocínio já estão dentro da saída (é assim que os provedores cobram).

export function custoDaChamada(e, precos) {
  const p = precos?.[e.alias];
  if (!p || e.tokens_entrada == null || e.tokens_saida == null) return null;
  const cache = Math.min(e.tokens_cache || 0, e.tokens_entrada);
  return ((e.tokens_entrada - cache) * p.entrada + cache * (p.cache ?? p.entrada) + e.tokens_saida * p.saida) / 1e6;
}

function somar(lista, precos) {
  const t = { chamadas: 0, tokens: 0, entrada: 0, saida: 0, raciocinio: 0, cache: 0, custo: 0, sem_detalhe: 0, sem_preco: 0 };
  for (const e of lista) {
    if (e.status === 'pulado') continue;
    t.chamadas += 1;
    t.tokens += e.tokens || 0;
    t.entrada += e.tokens_entrada || 0; t.saida += e.tokens_saida || 0; t.raciocinio += e.tokens_raciocinio || 0; t.cache += e.tokens_cache || 0;
    const c = custoDaChamada(e, precos);
    if (c != null) t.custo += c;
    else if (e.tokens_entrada == null) t.sem_detalhe += 1; // chamada antiga (antes da v20) ou provedor sem detalhe
    else t.sem_preco += 1;
  }
  t.custo = Math.round(t.custo * 10000) / 10000;
  return t;
}

const agrupar = (lista, chave) => {
  const m = new Map();
  for (const e of lista) { const k = chave(e); if (!m.has(k)) m.set(k, []); m.get(k).push(e); }
  return m;
};

// Por licitação (mais recentes primeiro), com o detalhe por IA; e por tarefa (onde os tokens foram gastos).
export function resumirCustos(execucoes, precos, nomeDaLicitacao = () => null) {
  const porLicitacao = [...agrupar(execucoes.filter((e) => e.pregao_id), (e) => e.pregao_id)].map(([pregaoId, lista]) => ({
    pregao_id: pregaoId, nome: nomeDaLicitacao(pregaoId),
    ultima: lista.reduce((m, e) => (String(e.criado_em) > m ? String(e.criado_em) : m), ''),
    ...somar(lista, precos),
    por_alias: [...agrupar(lista, (e) => e.alias)].map(([alias, l]) => ({ alias, ...somar(l, precos) })).sort((a, b) => b.tokens - a.tokens),
  })).sort((a, b) => b.ultima.localeCompare(a.ultima));
  const porTarefa = [...agrupar(execucoes, (e) => `${e.tarefa}|${e.alias}`)].map(([k, lista]) => {
    const [tarefa, alias] = k.split('|');
    return { tarefa, alias, ...somar(lista, precos) };
  }).filter((t) => t.chamadas > 0).sort((a, b) => (b.custo - a.custo) || (b.tokens - a.tokens));
  return { por_licitacao: porLicitacao, por_tarefa: porTarefa, precos_configurados: Object.keys(precos || {}).length > 0 };
}
