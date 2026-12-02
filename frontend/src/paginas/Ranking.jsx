// Ranking das propostas por item: para cada item do pregão, as empresas que o ofertaram, da que mais se
// aproxima do ideal do edital para a que menos se aproxima. Cálculo no backend (nucleo/ranking.js).
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Aviso, Botao, Icone, formatarCnpj, moeda } from '../componentes/Comuns.jsx';
import { nomeGrupo } from '../grupos.js';
import { CompararPropostas } from '../componentes/CompararPropostas.jsx';
import { condutor, rotuloCurto } from '../modalidades.js';

const CLASSE = {
  atende: { texto: 'Atende ao edital', icone: 'check' },
  pendencias: { texto: 'Atende com pendências', icone: 'alerta' },
  nao_atende: { texto: 'Não atende', icone: 'x' },
  aguardando: { texto: 'Aguardando análise', icone: 'info' },
};
const pct = (v) => (v == null ? '—' : `${String(v).replace('.', ',')}%`);

function exportarCsv(dados) {
  const cab = ['Item', 'Descrição', 'Posição', 'Empresa', 'CNPJ', 'Marca', 'Modelo', 'Valor unitário', 'Aderência (%)', 'Situação', 'Atende', 'Não atende', 'Pendências', 'Falta informação', 'Requisitos não atendidos'];
  const linhas = dados.itens.flatMap((i) => i.propostas.map((p) => [
    i.numero, i.descricao, p.posicao, p.empresa?.razao_social, formatarCnpj(p.empresa?.cnpj), p.marca, p.modelo,
    p.valor_unitario != null ? String(p.valor_unitario).replace('.', ',') : '', p.aderencia != null ? String(p.aderencia).replace('.', ',') : '',
    CLASSE[p.classe]?.texto, p.atende, p.nao_atende, p.pendentes, p.falta_info, p.codigos_nao_atende.join(' '),
  ]));
  const csv = [cab, ...linhas].map((l) => l.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `ranking-${rotuloCurto(dados.pregao) || 'licitacao'}.csv`.replace(/[\\/:*?"<>|]/g, '-') });
  a.click();
  URL.revokeObjectURL(url);
}

function LinhaRanking({ p, estimado, primeira, marcada = false, aoMarcar = null }) {
  const c = CLASSE[p.classe] || CLASSE.aguardando;
  const acima = estimado && p.valor_unitario ? ((p.valor_unitario / estimado) - 1) * 100 : null;
  return (
    <tr className={`ranking-linha ranking-${p.classe}${primeira ? ' ranking-melhor' : ''}`}>
      {aoMarcar && <td className="col-selecao"><input type="checkbox" checked={marcada} onChange={aoMarcar} aria-label={`Comparar ${p.empresa?.razao_social || 'empresa'}`} /></td>}
      <td className="ranking-posicao"><span>{p.posicao}º</span></td>
      <td>
        <strong>{p.empresa?.razao_social || formatarCnpj(p.empresa?.cnpj) || 'Empresa'}</strong>
        <small className="ajuda">{formatarCnpj(p.empresa?.cnpj)}</small>
        {primeira && <span className="etiqueta-melhor"><Icone nome="check" tamanho={13} /> Mais próxima do edital</span>}
      </td>
      <td>{[p.marca, p.modelo].filter(Boolean).join(' · ') || '—'}{p.fabricante && p.fabricante !== p.marca && <small className="ajuda">Fabricante: {p.fabricante}</small>}</td>
      <td className="ranking-valor">{moeda(p.valor_unitario)}
        {acima != null && <small className={acima > 0 ? 'texto-erro' : 'ajuda'}>{acima > 0 ? `${acima.toFixed(1).replace('.', ',')}% acima do estimado` : `${Math.abs(acima).toFixed(1).replace('.', ',')}% abaixo do estimado`}</small>}
      </td>
      <td className="ranking-aderencia">
        <span className="barra-aderencia" aria-hidden="true"><i style={{ width: `${p.aderencia ?? 0}%` }} /></span>
        <strong>{pct(p.aderencia)}</strong>
        <small className="ajuda">{p.total ? `${p.total} requisito(s)` : 'sem análise'}</small>
      </td>
      <td className="ranking-contagem">
        <span title="Atende" className="cont-ok">{p.atende}</span>
        <span title="Não atende" className="cont-erro">{p.nao_atende}</span>
        <span title="Pendências (verificar, revisar, parcial)" className="cont-atencao">{p.pendentes}</span>
        <span title="Falta informação na proposta" className="cont-neutro">{p.falta_info}</span>
      </td>
      <td>
        <span className={`selo-ranking selo-${p.classe}`}><Icone nome={c.icone} tamanho={14} /> {c.texto}</span>
        {p.codigos_nao_atende.length > 0 && <small className="ajuda">Não atende: {p.codigos_nao_atende.join(', ')}</small>}
        {p.habilitacao_nao_atende > 0 && <small className="texto-erro">Habilitação: {p.habilitacao_nao_atende} pendência(s) que reprovam</small>}
      </td>
    </tr>
  );
}

export function Ranking({ id, voltar }) {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState('');
  const [busca, setBusca] = useState('');
  // Comparar: até 2 empresas do mesmo item (a terceira escolhida substitui a mais antiga).
  const [escolha, setEscolha] = useState({ item: null, ids: [] });
  const [comparando, setComparando] = useState(null);
  const marcar = (numero, propostaId) => setEscolha((e) => {
    const ids = e.item === numero ? e.ids : [];
    if (ids.includes(propostaId)) return { item: numero, ids: ids.filter((x) => x !== propostaId) };
    return { item: numero, ids: [...ids, propostaId].slice(-2) };
  });
  const carregar = () => { setErro(''); return api.ranking(id).then(setDados).catch((e) => setErro(e.message)); };
  useEffect(() => { carregar(); }, [id]);

  return (
    <>
      <div className="pagina-cabecalho">
        <div>
          <p className="rotulo">RANKING POR ITEM{dados?.pregao ? ` · ${rotuloCurto(dados.pregao)}` : ''}</p>
          <h1>Propostas mais próximas do edital</h1>
          <p className="subtitulo">Para cada item, as empresas que o ofertaram: primeiro quem atende a tudo, depois quem tem pendências, por último quem não atende algum requisito obrigatório. Empate: maior aderência e, depois, menor preço.</p>
        </div>
        <div className="acoes-cabecalho">
          <Botao variante="secundario" icone="sair" onClick={voltar}>Voltar à licitação</Botao>
          <Botao variante="secundario" icone="grafico" onClick={() => { window.location.hash = `/pregoes/${id}/analise`; }}>Análise da licitação</Botao>
          <Botao variante="secundario" icone="atualizar" onClick={carregar}>Atualizar</Botao>
          {dados?.itens?.some((i) => i.propostas.length) && <Botao variante="secundario" icone="baixar" onClick={() => exportarCsv(dados)}>Exportar (CSV)</Botao>}
        </div>
      </div>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {!dados && !erro && <p className="ajuda">Carregando o ranking…</p>}
      {dados && !dados.analisado && (
        <Aviso tipo="info">As propostas ainda não foram analisadas. Volte à licitação e clique em "Iniciar análise"; o ranking usa o resultado do checklist.</Aviso>
      )}
      {dados && (
        <details className="cartao legenda-ranking">
          <summary><Icone nome="info" tamanho={16} /> Como a aderência é calculada</summary>
          <p>Conta os requisitos do item, os gerais e os comuns do grupo. Cada um vale: <strong>atende = 1</strong>; <strong>pendência</strong> (verificar externamente, revisar, parcial) = 0,5; <strong>falta informação</strong> na proposta = 0,25; <strong>não atende</strong> = 0. Requisito vago fica fora da conta. Se alguém revisou uma linha do checklist, vale a revisão. A habilitação aparece como aviso, mas não entra na aderência do item.</p>
          <p>É uma sugestão para orientar {condutor(dados.pregao).o}: a decisão continua sendo de quem conduz a licitação.</p>
        </details>
      )}
      {dados && dados.itens.length > 3 && (
        <label className="busca-ranking">Filtrar<input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Número do item, descrição, empresa ou marca" /></label>
      )}
      {dados && <ListaRanking dados={dados} busca={busca} escolha={escolha} aoMarcar={marcar}
        aoComparar={(item) => setComparando({ item, a: item.propostas.find((p) => p.proposta_id === escolha.ids[0]), b: item.propostas.find((p) => p.proposta_id === escolha.ids[1]) })} />}
      {comparando && <CompararPropostas pregaoId={id} item={comparando.item} a={comparando.a} b={comparando.b} aoFechar={() => setComparando(null)} />}
    </>
  );
}

// Os cartões de cada item (separado da página para poder ser testado sem chamar a API).
export function ListaRanking({ dados, busca = '', escolha = null, aoMarcar = null, aoComparar = null }) {
  const termo = busca.trim().toLowerCase();
  const itens = (dados?.itens || []).filter((i) => !termo || `${i.numero} ${i.descricao || ''} ${i.propostas.map((p) => `${p.empresa?.razao_social} ${p.marca} ${p.modelo}`).join(' ')}`.toLowerCase().includes(termo));
  const comPropostas = itens.filter((i) => i.propostas.length);
  const semPropostas = itens.filter((i) => !i.propostas.length);
  return (
    <>
      {comPropostas.map((i) => (
        <section key={i.numero} className="cartao ranking-item">
          <header className="ranking-item-cabecalho">
            <div>
              <h2>Item {i.numero}{i.descricao ? ` · ${i.descricao}` : ''}</h2>
              <small className="ajuda">
                {dados.julgamento_por_lote && i.lote ? `${nomeGrupo(i.lote)} · ` : ''}
                {i.quantidade ? `Quantidade: ${String(i.quantidade).replace('.', ',')} · ` : ''}
                {i.valor_estimado ? `Valor unitário estimado: ${moeda(i.valor_estimado)} · ` : ''}
                {i.propostas.length} proposta(s)
              </small>
            </div>
            {aoComparar && i.propostas.length > 1 && (
              <div className="comparar-acao">
                {escolha?.item === i.numero && escolha.ids.length === 2
                  ? <Botao pequeno icone="lista" onClick={() => aoComparar(i)}>Comparar as 2 selecionadas</Botao>
                  : <small className="ajuda">Marque 2 empresas para comparar</small>}
              </div>
            )}
          </header>
          <div className="tabela-rolagem">
            <table className="tabela tabela-ranking">
              <thead><tr>{aoMarcar && i.propostas.length > 1 && <th className="col-selecao" title="Comparar">⇄</th>}<th>Posição</th><th>Empresa</th><th>Produto ofertado</th><th>Valor unitário</th><th>Aderência</th><th title="Atende · Não atende · Pendências · Falta informação">A · NA · P · FI</th><th>Situação</th></tr></thead>
              <tbody>{i.propostas.map((p, k) => <LinhaRanking key={p.proposta_id} p={p} estimado={i.valor_estimado} primeira={k === 0 && (p.classe === 'atende' || p.classe === 'pendencias')}
                marcada={escolha?.item === i.numero && escolha.ids.includes(p.proposta_id)} aoMarcar={aoMarcar && i.propostas.length > 1 ? () => aoMarcar(i.numero, p.proposta_id) : null} />)}</tbody>
            </table>
          </div>
        </section>
      ))}
      {semPropostas.length > 0 && (
        <section className="cartao">
          <h2>Itens sem proposta</h2>
          <p className="ajuda">{semPropostas.map((i) => `Item ${i.numero}${i.descricao ? ` (${i.descricao})` : ''}`).join(' · ')}</p>
        </section>
      )}
    </>
  );
}
