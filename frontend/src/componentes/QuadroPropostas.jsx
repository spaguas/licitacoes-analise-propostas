// Tabela-resumo das propostas (aba "Propostas e julgamento"): uma linha por licitante, com itens,
// valores, resultado sugerido e contagens. "Ver detalhamento" abre, na própria tabela, a visão
// completa daquele licitante (todos os requisitos, revisão e texto de recusa).
import { Fragment, useEffect, useState } from 'react';
import { api } from '../api.js';
import { Botao, Icone, formatarCnpj, moeda } from './Comuns.jsx';
import { VisaoCompleta } from './VisaoCompleta.jsx';
import { nomeGrupo } from '../grupos.js';
import { EditarProposta } from './EditarProposta.jsx';

const RESUMO = { 'não atende': 'erro', 'pendente de verificação': 'atencao', 'atende todos os obrigatórios': 'ok', 'aguardando análise': 'neutro' };
const A_REVISAR = ['REVISAR', 'VAGO', 'PARCIAL', 'VERIFICAR EXTERNAMENTE'];

export function QuadroPropostas({ pregaoId, propostas, itensPregao = [], versao, executar, aoEnviarProposta, podeAnalisar, tituloAnalisar, aoAnalisar }) {
  const [visao, setVisao] = useState([]);
  const [aberto, setAberto] = useState(null);
  const [editando, setEditando] = useState(null); // documentos da empresa em edição

  const excluirEmpresa = (p) => {
    const qtd = 1 + p.complementos.length;
    const nome = p.fornecedor?.razao_social || formatarCnpj(p.fornecedor?.cnpj);
    if (!window.confirm(`Excluir a proposta de ${nome}?\n\n${qtd > 1 ? `Os ${qtd} documentos enviados por esta empresa` : 'O documento enviado'}, os itens lidos e os resultados da análise serão apagados. Esta ação não pode ser desfeita.`)) return;
    if (aberto === p.id) setAberto(null);
    executar(() => api.excluirProposta(p.id, true), `Proposta de ${nome} excluída.`);
  };

  useEffect(() => { api.visaoCompleta(pregaoId).then(setVisao).catch(() => setVisao([])); }, [pregaoId, versao]);
  const porProposta = Object.fromEntries(visao.map((v) => [v.proposta_id, v]));

  // Uma linha por EMPRESA: documentos complementares (prospecto, catálogo) aparecem dentro da linha da principal.
  const ids = new Set(propostas.map((p) => p.id));
  const principais = propostas.filter((p) => !p.principal_id || !ids.has(p.principal_id));
  const linhas = principais.map((principal) => {
    const complementos = propostas.filter((x) => x.principal_id === principal.id);
    const doGrupo = [principal, ...complementos];
    const vistos = new Set();
    const itens = doGrupo.flatMap((x) => x.itens || []).filter((i) => {
      const k = String(i.item_numero).replace(/^0+(?=\d)/, '');
      if (vistos.has(k)) return false;
      vistos.add(k); return true;
    });
    const p = { ...principal, itens, complementos, status: doGrupo.every((x) => x.status === 'extraida') ? 'extraida' : doGrupo.some((x) => x.status === 'cancelada') ? 'cancelada' : 'recebida' };
    const v = porProposta[p.id];
    const c = v?.contagem || {};
    const avaliadas = (v?.linhas || []).filter((l) => l.avaliacao_id);
    return {
      p, v,
      atende: c['ATENDE'] || 0,
      naoAtende: c['NÃO ATENDE'] || 0,
      faltantes: v?.faltantes || 0,
      revisar: A_REVISAR.reduce((s, k) => s + (c[k] || 0), 0),
      revisadas: avaliadas.filter((l) => l.revisao_status && l.revisao_status !== 'pendente').length,
      avaliadas: avaliadas.length,
    };
  });
  const total = (campo) => linhas.reduce((s, l) => s + l[campo], 0);

  return (
    <section className="etapa quadro-propostas">
      <div className="etapa-cabecalho">
        <div>
          <p className="rotulo">RESUMO DAS PROPOSTAS</p>
          <h2>Licitantes e resultados</h2>
        </div>
        <div className="etapa-acoes">
          <Botao variante="secundario" icone="lista" title="Abre o ranking das propostas por item (quem mais se aproxima do edital)"
            onClick={() => { window.location.hash = `/pregoes/${pregaoId}/ranking`; }}>Ranking por item</Botao>
          <Botao variante="secundario" icone="grafico" title="Gráficos: aderência das empresas, falhas em comum, itens em risco e histórico"
            onClick={() => { window.location.hash = `/pregoes/${pregaoId}/analise`; }}>Análise</Botao>
          <Botao variante="secundario" icone="mais" onClick={aoEnviarProposta}>Enviar proposta</Botao>
          <Botao icone="play" disabled={!podeAnalisar} title={tituloAnalisar} onClick={aoAnalisar}>{podeAnalisar ? 'Iniciar análise' : 'Processando…'}</Botao>
        </div>
      </div>

      {!propostas.length ? (
        <div className="cartao vazio-tabela">
          Nenhuma proposta enviada ainda. <button type="button" className="link" onClick={aoEnviarProposta}>Enviar a primeira proposta</button>
        </div>
      ) : (
        <div className="cartao">
          <div className="tabela-rolagem">
            <table className="tabela tabela-quadro">
              <thead>
                <tr>
                  <th>Licitante</th><th>Itens ofertados</th><th>Resultado sugerido</th>
                  <th className="num" title="Requisitos atendidos">Atende</th>
                  <th className="num" title="Requisitos não atendidos">Não<br />atende</th>
                  <th className="num" title="Informação ausente na proposta">Falta<br />info</th>
                  <th className="num" title="Revisar, vago, parcial ou verificar externamente">A<br />revisar</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {linhas.map(({ p, v, atende, naoAtende, faltantes, revisar, revisadas, avaliadas }) => (
                  <Fragment key={p.id}>
                    <tr className={aberto === p.id ? 'linha-aberta' : ''}>
                      <td className="col-licitante"><strong>{p.fornecedor?.razao_social || '—'}</strong><br /><small className="ajuda">{formatarCnpj(p.fornecedor?.cnpj)}</small><br />
                        <span className={`situacao situacao-${p.status}`}>{p.status === 'extraida' ? 'leitura concluída' : p.status === 'cancelada' ? 'leitura cancelada' : 'leitura na fila'}</span></td>
                      <td className="col-itens">
                        {p.itens.length ? p.itens.map((i) => (
                          <div key={i.id || i.item_numero} className="item-ofertado">
                            <strong>Item {i.item_numero}</strong> · {[i.marca, i.modelo].filter(Boolean).join(' ') || 'marca/modelo não informados'} · {moeda(i.valor_unitario)}
                          </div>
                        )) : <span className="ajuda">—</span>}
                        {p.complementos.length > 0 && (
                          <small className="ajuda">Documentos analisados juntos: {[p.documento_nome, ...p.complementos.map((x) => x.documento_nome)].filter(Boolean).join(' · ')}</small>
                        )}
                        {(p.lotes || []).filter((l) => l.faltam.length).map((l) => (
                          <span key={l.lote} className="lote-proposta incompleto"><Icone nome="alerta" tamanho={14} /> {nomeGrupo(l.lote)} incompleto</span>
                        ))}
                      </td>
                      <td>{v ? <span className={`resumo resumo-${RESUMO[v.resumo] || 'neutro'}`}>{v.resumo}</span> : <span className="ajuda">aguardando análise</span>}
                        {avaliadas > 0 && (
                          <div className="revisao-resumo" title="Linhas já revisadas por uma pessoa">
                            <span className="revisao-progresso"><span style={{ width: `${Math.round((revisadas / avaliadas) * 100)}%` }} /></span>
                            <small className="ajuda">revisadas {revisadas} de {avaliadas}</small>
                          </div>
                        )}</td>
                      <td className="num ok">{v ? atende : '—'}</td>
                      <td className="num erro">{v ? naoAtende : '—'}</td>
                      <td className="num atencao">{v ? faltantes : '—'}</td>
                      <td className="num">{v ? revisar : '—'}</td>
                      <td className="col-acao">
                        <div className="acoes-licitante">
                          <button type="button" className="botao botao-secundario botao-pequeno" aria-expanded={aberto === p.id}
                            onClick={() => setAberto(aberto === p.id ? null : p.id)} disabled={!v}>
                            <Icone nome={aberto === p.id ? 'x' : 'lista'} tamanho={16} />{aberto === p.id ? 'Fechar' : 'Detalhamento'}
                          </button>
                          <button type="button" className="botao botao-secundario botao-pequeno" title="Editar CNPJ, nome da empresa e PDFs enviados"
                            onClick={() => setEditando([propostas.find((x) => x.id === p.id), ...p.complementos])}>
                            <Icone nome="revisar" tamanho={16} />Editar proposta
                          </button>
                          <button type="button" className="botao botao-perigo botao-pequeno" title="Excluir toda a proposta deste CNPJ (todos os PDFs e resultados)" onClick={() => excluirEmpresa(p)}>
                            <Icone nome="lixeira" tamanho={16} />Excluir proposta
                          </button>
                        </div>
                      </td>
                    </tr>
                    {aberto === p.id && (
                      <tr className="linha-detalhe">
                        <td colSpan={8}><VisaoCompleta pregaoId={pregaoId} versao={versao} executar={executar} apenas={p.id} /></td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
              {linhas.length > 1 && (
                <tfoot>
                  <tr><td colSpan={3}>Total · {linhas.length} licitantes</td>
                    <td className="num">{total('atende')}</td><td className="num">{total('naoAtende')}</td>
                    <td className="num">{total('faltantes')}</td><td className="num">{total('revisar')}</td><td /></tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}
      {editando && <EditarProposta documentos={editando} itensPregao={itensPregao} executar={executar} aoFechar={() => setEditando(null)} />}
    </section>
  );
}
