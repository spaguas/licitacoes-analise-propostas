// Análise da licitação: visão de conjunto das empresas que participaram.
// Usa os mesmos pesos do ranking (nucleo/ranking.js) e o status final de cada linha (com a revisão, quando houver).
//
// Entradas (montadas em servicos/aplicacao.js):
//   visoes    = visaoCompleta(pregaoId): uma entrada por empresa, com todas as linhas de requisito
//   ranking   = rankingPorItem(pregaoId).itens
//   historico = Map(fornecedor_id -> [{ pregao_id, nome, aderencia, falhas: [atributo] }]) das OUTRAS licitações
import { pontuar } from './ranking.js';

const FALHA = new Set(['NÃO ATENDE', 'NÃO COMPROVADO']);
const AVALIADO = new Set(['ATENDE', 'PARCIAL', 'VERIFICAR EXTERNAMENTE', 'REVISAR', 'NÃO COMPROVADO', 'NÃO ATENDE']);
// A partir de quantas empresas e de que fração reprovada um requisito merece atenção como possível exigência restritiva.
export const LIMITE_RESTRITIVA = { minimoEmpresas: 2, fracao: 0.6 };

export const tipoDoGrupo = (grupo) => (grupo === 'habilitacao' ? 'habilitacao' : String(grupo).startsWith('item_') ? 'itens' : 'gerais');
export const NOMES_TIPO = { gerais: 'Requisitos gerais e comuns do lote', itens: 'Especificações dos itens', habilitacao: 'Habilitação' };
export const nomeAtributo = (a) => String(a || '').replace(/_/g, ' ').trim();
const media = (lista) => (lista.length ? Math.round((lista.reduce((s, v) => s + v, 0) / lista.length) * 10) / 10 : null);
const mediana = (lista) => {
  if (!lista.length) return null;
  const o = [...lista].sort((a, b) => a - b);
  const m = Math.floor(o.length / 2);
  return o.length % 2 ? o[m] : Math.round(((o[m - 1] + o[m]) / 2) * 10) / 10;
};
const pct = (parte, todo) => (todo ? Math.round((parte / todo) * 1000) / 10 : null);

export function montarAnalise({ pregao, visoes, ranking = [], historico = new Map() }) {
  // ---- empresas
  const empresas = visoes.map((v) => {
    const geral = pontuar(v.linhas);
    const porTipo = Object.fromEntries(Object.keys(NOMES_TIPO).map((t) => {
      const p = pontuar(v.linhas.filter((l) => tipoDoGrupo(l.grupo) === t));
      return [t, { aderencia: p.aderencia, total: p.total }];
    }));
    const avaliadas = v.linhas.filter((l) => l.avaliacao_id);
    const revisadas = avaliadas.filter((l) => l.revisao_status && l.revisao_status !== 'pendente');
    // Preço: diferença média do valor ofertado para o estimado, nos itens com os dois valores.
    const difs = ranking.flatMap((i) => i.propostas.filter((p) => p.proposta_id === v.proposta_id && p.valor_unitario > 0 && i.valor_estimado > 0)
      .map((p) => ((p.valor_unitario - i.valor_estimado) / i.valor_estimado) * 100));
    const passado = historico.get(v.fornecedor?.id) || [];
    const contaFalhas = new Map();
    for (const h of passado) for (const a of new Set(h.falhas)) contaFalhas.set(a, (contaFalhas.get(a) || 0) + 1);
    for (const a of new Set(v.linhas.filter((l) => FALHA.has(l.status)).map((l) => nomeAtributo(l.atributo)).filter(Boolean))) {
      if (contaFalhas.has(a)) contaFalhas.set(a, contaFalhas.get(a) + 1);
    }
    return {
      proposta_id: v.proposta_id,
      empresa: { razao_social: v.fornecedor?.razao_social || null, cnpj: v.fornecedor?.cnpj || null },
      aderencia: geral.aderencia, classe: geral.classe,
      contagem: { total: geral.total, atende: geral.atende, pendentes: geral.pendentes, falta_info: geral.falta_info, nao_atende: geral.nao_atende, nao_atende_obrigatorio: geral.nao_atende_obrigatorio, aguardando: geral.aguardando },
      por_tipo: porTipo,
      itens_ofertados: (v.itens_ofertados || []).length,
      revisao: { avaliadas: avaliadas.length, revisadas: revisadas.length },
      preco_vs_estimado: difs.length ? { itens: difs.length, media_pct: media(difs) } : null,
      historico: {
        outras_licitacoes: passado.length,
        aderencia_media: media(passado.map((h) => h.aderencia).filter((x) => x != null)),
        licitacoes: passado.slice(0, 5).map((h) => ({ pregao_id: h.pregao_id, nome: h.nome, aderencia: h.aderencia })),
        // Mesmo tipo de exigência reprovada em mais de uma licitação (inclui esta)
        falhas_recorrentes: [...contaFalhas.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 5)
          .map(([atributo, vezes]) => ({ atributo, vezes })),
      },
    };
  }).sort((a, b) => (b.aderencia ?? -1) - (a.aderencia ?? -1) || String(a.empresa.razao_social).localeCompare(String(b.empresa.razao_social), 'pt-BR'));

  // ---- falhas em comum: requisito por requisito, quantas empresas avaliadas não atenderam ou não comprovaram
  const porRequisito = new Map();
  for (const v of visoes) {
    for (const l of v.linhas) {
      if (!AVALIADO.has(l.status)) continue;
      if (!porRequisito.has(l.requisito_id)) {
        porRequisito.set(l.requisito_id, { requisito_id: l.requisito_id, codigo: l.requisito_codigo, exigido: l.exigido, atributo: nomeAtributo(l.atributo),
          grupo: l.grupo, grupo_nome: l.grupo_nome, obrigatorio: l.obrigatorio !== false, avaliadas: 0, nao_atende: 0, nao_comprovado: 0, empresas: [] });
      }
      const r = porRequisito.get(l.requisito_id);
      r.avaliadas += 1;
      if (l.status === 'NÃO ATENDE') r.nao_atende += 1;
      if (l.status === 'NÃO COMPROVADO') r.nao_comprovado += 1;
      if (FALHA.has(l.status)) r.empresas.push({ nome: v.fornecedor?.razao_social || v.fornecedor?.cnpj || 'empresa', status: l.status });
    }
  }
  const requisitos = [...porRequisito.values()].map((r) => {
    const falhas = r.nao_atende + r.nao_comprovado;
    return { ...r, falhas, pct_falha: pct(falhas, r.avaliadas),
      possivel_restritiva: r.avaliadas >= LIMITE_RESTRITIVA.minimoEmpresas && falhas / r.avaliadas >= LIMITE_RESTRITIVA.fracao };
  });
  const falhasComuns = requisitos.filter((r) => r.falhas >= 2 || (r.avaliadas === 1 && r.falhas === 1 && visoes.length === 1))
    .sort((a, b) => b.falhas - a.falhas || b.pct_falha - a.pct_falha || String(a.codigo).localeCompare(String(b.codigo), 'pt-BR', { numeric: true }))
    .slice(0, 20);

  // Falhas agrupadas pelo tipo de exigência (atributo do requisito: "tensão", "garantia", "certificação"...)
  const porAtributo = new Map();
  for (const r of requisitos) {
    if (!r.atributo) continue;
    const a = porAtributo.get(r.atributo) || { atributo: r.atributo, requisitos: 0, avaliacoes: 0, falhas: 0, empresas: new Set() };
    a.requisitos += 1; a.avaliacoes += r.avaliadas; a.falhas += r.falhas;
    r.empresas.forEach((e) => a.empresas.add(e.nome));
    porAtributo.set(r.atributo, a);
  }
  const temas = [...porAtributo.values()].filter((a) => a.falhas > 0)
    .map((a) => ({ atributo: a.atributo, requisitos: a.requisitos, falhas: a.falhas, pct_falha: pct(a.falhas, a.avaliacoes), empresas: a.empresas.size }))
    .sort((a, b) => b.empresas - a.empresas || b.falhas - a.falhas).slice(0, 10);

  // ---- itens: concorrência, quem atende e preço
  const itens = ranking.map((i) => {
    const validas = i.propostas.filter((p) => p.classe !== 'aguardando');
    const atendem = validas.filter((p) => p.classe === 'atende');
    const aceitaveis = validas.filter((p) => p.classe !== 'nao_atende');
    const precos = aceitaveis.map((p) => p.valor_unitario).filter((v) => v > 0);
    const menor = precos.length ? Math.min(...precos) : null;
    let risco = null;
    if (!i.propostas.length) risco = 'sem_proposta';
    else if (validas.length && !aceitaveis.length) risco = 'ninguem_atende';
    else if (validas.length === 1) risco = 'uma_proposta';
    return {
      numero: i.numero, descricao: i.descricao, lote: i.lote, propostas: i.propostas.length, atendem: atendem.length,
      com_pendencias: validas.filter((p) => p.classe === 'pendencias').length, nao_atendem: validas.filter((p) => p.classe === 'nao_atende').length,
      melhor_aderencia: validas.length ? Math.max(...validas.map((p) => p.aderencia ?? 0)) : null,
      valor_estimado: i.valor_estimado, menor_preco_aceitavel: menor,
      diferenca_pct: menor != null && i.valor_estimado > 0 ? Math.round(((menor - i.valor_estimado) / i.valor_estimado) * 1000) / 10 : null,
      risco,
    };
  });

  // ---- distribuição geral dos resultados e revisão
  const todas = visoes.flatMap((v) => v.linhas.filter((l) => AVALIADO.has(l.status)));
  const conta = (f) => todas.filter(f).length;
  const distribuicao = {
    atende: conta((l) => l.status === 'ATENDE'),
    pendencias: conta((l) => ['PARCIAL', 'VERIFICAR EXTERNAMENTE', 'REVISAR'].includes(l.status)),
    nao_comprovado: conta((l) => l.status === 'NÃO COMPROVADO'),
    nao_atende: conta((l) => l.status === 'NÃO ATENDE'),
  };
  const avaliadas = visoes.flatMap((v) => v.linhas.filter((l) => l.avaliacao_id));
  const revisadas = avaliadas.filter((l) => l.revisao_status && l.revisao_status !== 'pendente');
  const corrigidas = revisadas.filter((l) => l.revisao_status === 'corrigido');
  const aderencias = empresas.map((e) => e.aderencia).filter((x) => x != null);

  return {
    pregao,
    analisado: todas.length > 0,
    limite_restritiva: LIMITE_RESTRITIVA,
    resumo: {
      empresas: visoes.length,
      aderencia_media: media(aderencias),
      aderencia_mediana: mediana(aderencias),
      melhor: empresas[0] && empresas[0].aderencia != null ? { razao_social: empresas[0].empresa.razao_social, aderencia: empresas[0].aderencia } : null,
      atendem_tudo: empresas.filter((e) => e.classe === 'atende').length,
      nao_atendem_obrigatorio: empresas.filter((e) => e.classe === 'nao_atende').length,
      itens: itens.length,
      itens_em_risco: itens.filter((i) => i.risco).length,
      requisitos_restritivos: requisitos.filter((r) => r.possivel_restritiva).length,
      distribuicao,
      revisao: { avaliadas: avaliadas.length, revisadas: revisadas.length, corrigidas: corrigidas.length,
        pct_revisado: pct(revisadas.length, avaliadas.length), pct_corrigido: pct(corrigidas.length, revisadas.length) },
    },
    empresas, falhas_comuns: falhasComuns, temas, itens,
  };
}
