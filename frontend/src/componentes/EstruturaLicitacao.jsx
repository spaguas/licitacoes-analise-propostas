// Quadro "Estrutura da licitação" (Etapa 01): por item ou por lote, quantos lotes, quantos itens
// em cada um, valor estimado e alertas. É conferido ANTES dos requisitos e das propostas.
import { api } from '../api.js';
import { Icone, moeda } from './Comuns.jsx';
import { nomeGrupo } from '../grupos.js';

const ORIGEM = {
  documento: (e) => `Encontrado no ${e?.documento === 'edital' ? 'Edital' : 'TR'}${e?.pagina ? `, p. ${e.pagina}` : ''}: “${e?.trecho}”`,
  manual: () => 'Definido manualmente nesta tela.',
  capa: (_, c) => `Lido na capa do edital: “${c}”.`,
  padrao: () => 'Critério não encontrado nos documentos: usando o padrão (por item).',
};

export function EstruturaLicitacao({ pregaoId, estrutura: e, executar }) {
  // Misto: itens isolados + algum lote obrigatório (ex.: processador e placa-mãe juntos). Mostra a lista por item,
  // marcando os itens que só podem ser ofertados em conjunto.
  const misto = Boolean(e.misto);
  const porLote = e.julgamento === 'lote' && !misto;
  const loteDoItem = Object.fromEntries((e.agrupamentos || []).flatMap((g) => g.itens.map((n) => [n, g.lote])));
  const isolados = e.lotes.filter((l) => l.quantidade_itens === 1).length;
  const escolher = (valor) => executar(() => api.julgamento(pregaoId, valor === 'auto' ? null : valor === 'lote'),
    'Estrutura da licitação atualizada. Se já houver análise, recalcule na Etapa 04.');
  return (
    <div className={`cartao estrutura ${porLote ? 'estrutura-lote' : ''}`}>
      <div className="estrutura-topo">
        <div>
          <h3>Estrutura da licitação</h3>
          <p className="estrutura-titulo">
            <span className={`pilula-julgamento ${porLote || misto ? 'lote' : 'item'}`}>{misto ? 'Julgamento por item e por grupo' : porLote ? 'Julgamento por grupo' : 'Julgamento por item'}</span>
            {misto
              ? <strong>{isolados} item(ns) isolado(s) · {e.agrupamentos.map((g) => `${nomeGrupo(g.lote)} com os itens ${g.itens.join(' e ')}`).join(' · ')}</strong>
              : porLote
                ? <strong>{e.lotes.filter((l) => l.quantidade_itens > 1).length} grupo(s) · {e.total_itens} item(ns)</strong>
                : <strong>{e.total_itens} item(ns) julgado(s) separadamente</strong>}
          </p>
          <p className="ajuda">{ORIGEM[e.origem]?.(e.evidencia, e.criterio_capa)}</p>
        </div>
        <label className="julgamento">Corrigir, se preciso
          <select value={e.origem === 'manual' ? e.julgamento : 'auto'} onChange={(ev) => escolher(ev.target.value)}>
            <option value="auto">Automático (pelos documentos)</option>
            <option value="item">Por item</option>
            <option value="lote">Por grupo</option>
          </select>
        </label>
      </div>

      <p className="estrutura-regra"><Icone nome="info" tamanho={16} /> {e.regra}</p>

      {e.alertas.map((a) => <p key={a} className="estrutura-alerta"><Icone nome="alerta" tamanho={16} /> {a}</p>)}
      {misto && e.agrupamentos.map((g) => (
        <p key={g.lote} className="ajuda">{nomeGrupo(g.lote)}: encontrado no {g.documento === 'edital' ? 'Edital' : 'TR'}, p. {g.pagina}: “{g.trecho}”</p>
      ))}

      <div className="tabela-rolagem">
        <table className="tabela">
          <thead><tr>{(porLote || misto) && <th>Grupo</th>}<th>Item</th><th>Descrição</th><th>Qtd.</th><th>Valor unitário estimado</th><th>Valor total estimado</th></tr></thead>
          {porLote ? e.lotes.map((l) => (
            <tbody key={l.lote}>
              <tr className="linha-secao"><th colSpan={6}>{l.quantidade_itens > 1 ? `${nomeGrupo(l.lote)} · ${l.quantidade_itens} itens · valor estimado do grupo ${moeda(l.valor_estimado)}` : `Item ${l.itens[0]?.numero} · item isolado`}</th></tr>
              {l.itens.map((i) => (
                <tr key={i.numero}><td>{l.quantidade_itens > 1 ? nomeGrupo(l.lote) : '—'}</td><td>{i.numero}</td><td>{i.descricao}</td><td>{i.quantidade ?? '—'} {i.unidade || ''}</td>
                  <td>{moeda(i.valor_unitario_estimado)}</td><td>{moeda((Number(i.valor_unitario_estimado) || 0) * (Number(i.quantidade) || 0))}</td></tr>
              ))}
            </tbody>
          )) : (
            <tbody>
              {e.lotes.flatMap((l) => l.itens).sort((a, b) => Number(a.numero) - Number(b.numero)).map((i) => (
                <tr key={i.numero} className={loteDoItem[i.numero] ? 'linha-lote-obrigatorio' : ''}>{misto && <td>{loteDoItem[i.numero] ? <strong>{nomeGrupo(loteDoItem[i.numero])}</strong> : '—'}</td>}<td>{i.numero}</td><td>{i.descricao}</td><td>{i.quantidade ?? '—'} {i.unidade || ''}</td>
                  <td>{moeda(i.valor_unitario_estimado)}</td><td>{moeda((Number(i.valor_unitario_estimado) || 0) * (Number(i.quantidade) || 0))}</td></tr>
              ))}
            </tbody>
          )}
        </table>
      </div>
    </div>
  );
}
