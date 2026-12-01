// Comparar duas empresas no mesmo item, requisito por requisito, com as diferenças destacadas.
// Usa a visão completa (o mesmo resultado do checklist, já com as revisões).
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { Aviso, Botao, SeloStatus, formatarCnpj, moeda } from './Comuns.jsx';

const pct = (v) => (v == null ? '—' : `${String(v).replace('.', ',')}%`);

// Junta, requisito por requisito, o resultado das duas empresas no item (diferenças primeiro).
export function cruzarLinhas(visao, item, a, b) {
  if (!visao) return [];
  const lote = String(item.lote || item.numero);
  const grupos = item.grupos ? new Set(item.grupos) : null; // vem do ranking (mesma regra do backend)
  const doItem = (l) => (grupos ? grupos.has(l.grupo)
    : l.grupo === 'geral' || l.grupo === `lotecomum_${lote}` || l.grupo === `lote_${lote}` || l.grupo === `item_${item.numero}`);
  const va = visao.find((v) => v.proposta_id === a.proposta_id);
  const vb = visao.find((v) => v.proposta_id === b.proposta_id);
  const mapa = new Map();
  for (const [lado, v] of [['a', va], ['b', vb]]) {
    for (const l of (v?.linhas || []).filter(doItem)) {
      if (!mapa.has(l.requisito_id)) mapa.set(l.requisito_id, { requisito_id: l.requisito_id, codigo: l.requisito_codigo, exigido: l.exigido, grupo: l.grupo_nome });
      mapa.get(l.requisito_id)[lado] = l;
    }
  }
  return [...mapa.values()].map((r) => ({ ...r, diferente: (r.a?.status || '') !== (r.b?.status || '') }))
    .sort((x, y) => Number(y.diferente) - Number(x.diferente) || String(x.codigo).localeCompare(String(y.codigo), 'pt-BR', { numeric: true }));
}

export function CompararPropostas({ pregaoId, item, a, b, aoFechar }) {
  const [visao, setVisao] = useState(null);
  const [erro, setErro] = useState('');
  const [soDiferencas, setSoDiferencas] = useState(false);
  const caixa = useRef(null);
  useEffect(() => { caixa.current?.focus(); api.visaoCompleta(pregaoId).then(setVisao).catch((e) => setErro(e.message)); }, [pregaoId]);

  const linhas = useMemo(() => cruzarLinhas(visao, item, a, b), [visao, item, a, b]);
  const mostradas = soDiferencas ? linhas.filter((l) => l.diferente) : linhas;
  const diferencas = linhas.filter((l) => l.diferente).length;

  const Cabecalho = ({ p }) => (
    <div className="comparar-empresa">
      <strong>{p.posicao}º · {p.empresa?.razao_social || formatarCnpj(p.empresa?.cnpj)}</strong>
      <small className="ajuda">{[p.marca, p.modelo].filter(Boolean).join(' · ') || 'produto não identificado'}</small>
      <span>{moeda(p.valor_unitario)} · aderência {pct(p.aderencia)}</span>
    </div>
  );
  const Celula = ({ l }) => (!l ? <td className="ajuda">—</td> : (
    <td>
      <SeloStatus status={l.status} compacto />
      {l.ofertado ? <small className="trecho">{l.ofertado_campos ? l.ofertado : `“${l.ofertado}”`}</small> : <small className="ajuda">Não encontrado na proposta</small>}
    </td>
  ));

  return (
    <div className="modal-fundo" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) aoFechar(); }}>
      <div className="modal-caixa modal-evidencia comparar" role="dialog" aria-modal="true" aria-labelledby="comparar-titulo" tabIndex={-1} ref={caixa}
        onKeyDown={(e) => { if (e.key === 'Escape') aoFechar(); }}>
        <div className="evidencia-topo">
          <div>
            <p className="rotulo">COMPARAR PROPOSTAS · ITEM {item.numero}{item.descricao ? ` · ${item.descricao}` : ''}</p>
            <h2 id="comparar-titulo">{diferencas ? `${diferencas} requisito(s) com resultado diferente` : visao ? 'As duas têm o mesmo resultado em todos os requisitos' : 'Comparando…'}</h2>
          </div>
          <Botao variante="secundario" icone="x" onClick={aoFechar}>Fechar</Botao>
        </div>
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        <label className="caixa-marcar"><input type="checkbox" checked={soDiferencas} onChange={(e) => setSoDiferencas(e.target.checked)} /> só as diferenças</label>
        <div className="tabela-rolagem">
          <table className="tabela tabela-comparar">
            <thead><tr><th>Exigido (Edital / TR)</th><th><Cabecalho p={a} /></th><th><Cabecalho p={b} /></th></tr></thead>
            <tbody>
              {mostradas.map((l) => (
                <tr key={l.requisito_id} className={l.diferente ? 'comparar-diferente' : undefined}>
                  <td><small className="codigo">{l.codigo}</small> {l.diferente && <span className="etiqueta-diferenca">diferença</span>}<br />{l.exigido}</td>
                  <Celula l={l.a} />
                  <Celula l={l.b} />
                </tr>
              ))}
              {visao && !mostradas.length && <tr><td colSpan={3} className="ajuda">Nada para mostrar.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
