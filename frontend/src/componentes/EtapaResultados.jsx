import { useEffect, useMemo, useRef, useState } from 'react';
import { EvidenciaPdf } from './EvidenciaPdf.jsx';
import { api } from '../api.js';
import { Botao, CabecalhoEtapa, Icone, LISTA_STATUS, Origem, SeloStatus, formatarCnpj, moeda } from './Comuns.jsx';
import { VisaoCompleta } from './VisaoCompleta.jsx';

const RESUMO = { 'não atende': 'erro', 'pendente de verificação': 'atencao', 'atende todos os obrigatórios': 'ok', 'aguardando análise': 'neutro' };

export function EtapaResultados({ pregaoId, pregao, checklist, executar }) {
  const itens = useMemo(() => [...new Set(checklist.map((g) => g.item))], [checklist]);
  const [item, setItem] = useState(null);
  const itemAtual = item ?? itens[0];
  const grupos = checklist.filter((g) => g.item === itemAtual);
  const [grupoId, setGrupoId] = useState(null);
  const grupo = grupos.find((g) => g.item_proposta_id === grupoId) || grupos[0];
  const [filtro, setFiltro] = useState('');
  const [modo, setModo] = useState('completa');

  const rigoroso = Boolean(pregao?.ausencia_reprova_efetiva);
  const criterio = (
    <div className="criterio-ausencia">
      <label className="chave">
        <input type="checkbox" role="switch" checked={rigoroso}
          onChange={(e) => executar(() => api.criterioAusencia(pregaoId, e.target.checked),
            'Critério alterado. Clique em "Recalcular agora" para aplicar às propostas já analisadas.')} />
        <span className="chave-trilho" aria-hidden="true"><i /></span>
        <span><strong>Informação ausente na proposta = NÃO ATENDE</strong>
          <small>{rigoroso
            ? 'Ligado: o que a proposta não informa entra como NÃO ATENDE (faltante).'
            : 'Desligado: o que a proposta não informa entra como NÃO COMPROVADO (cabe diligência).'}</small></span>
      </label>
      <label className="julgamento">Julgamento
        <select value={pregao?.julgamento_por_lote == null ? 'auto' : pregao.julgamento_por_lote ? 'lote' : 'item'}
          onChange={(e) => executar(() => api.julgamento(pregaoId, e.target.value === 'auto' ? null : e.target.value === 'lote'), 'Critério de julgamento atualizado.')}>
          <option value="auto">Automático pelo edital → {pregao?.julgamento_por_lote_detectado ? 'por grupo' : 'por item'}</option>
          <option value="item">Por item</option>
          <option value="lote">Por grupo (ofertar todos os itens do grupo)</option>
        </select>
        {pregao?.julgamento_evidencia
          ? <small className="prova-julgamento">Encontrado no {pregao.julgamento_evidencia.documento === 'edital' ? 'Edital' : 'TR'}, p. {pregao.julgamento_evidencia.pagina}: “{pregao.julgamento_evidencia.trecho}”</small>
          : <small className="prova-julgamento aviso-julgamento">Critério de julgamento não encontrado no edital nem no TR. Confira e escolha manualmente.</small>}
      </label>
      {checklist.length > 0 && <Botao variante="secundario" icone="atualizar" onClick={() => executar(() => api.iniciarAnalise(pregaoId))}>Recalcular agora</Botao>}
    </div>
  );

  if (!checklist.length) {
    return (
      <section className="etapa">
        <CabecalhoEtapa numero={4} rotulo="RESULTADOS" titulo="Checklist por fornecedor" />
        {criterio}
        <div className="cartao vazio-tabela">Envie as propostas, valide os requisitos e clique em “Iniciar análise”.</div>
      </section>
    );
  }

  const linhasMatriz = [...new Map(grupos.flatMap((g) => g.linhas.map((l) => [l.requisito_codigo, l]))).values()];
  const linhas = (grupo?.linhas || []).filter((l) => !filtro || l.status === filtro);

  return (
    <section className="etapa">
      <CabecalhoEtapa numero={4} rotulo="RESULTADOS" titulo="Checklist por fornecedor"
        acoes={<>
          <Botao variante="secundario" icone="baixar" onClick={() => executar(() => api.baixarCsv(pregaoId))}>Exportar planilha (CSV)</Botao>
          <Botao variante="secundario" icone="baixar" onClick={() => executar(() => api.baixarTreino())}>Exemplos de treino</Botao>
        </>} />
      {criterio}
      <div className="alternar-visao" role="tablist" aria-label="Tipo de visão">
        <button type="button" role="tab" aria-selected={modo === 'completa'} className={modo === 'completa' ? 'ativa' : ''} onClick={() => setModo('completa')}>
          Visão completa do fornecedor (todos os requisitos)
        </button>
        <button type="button" role="tab" aria-selected={modo === 'item'} className={modo === 'item' ? 'ativa' : ''} onClick={() => setModo('item')}>
          Por item
        </button>
      </div>
      {modo === 'completa' ? <VisaoCompleta pregaoId={pregaoId} versao={checklist} executar={executar} /> : (<>
      <div className="abas" role="tablist">
        {itens.map((i) => (
          <button key={i} type="button" role="tab" aria-selected={i === itemAtual} className={i === itemAtual ? 'ativa' : ''} onClick={() => { setItem(i); setGrupoId(null); }}>
            Item {i} · {checklist.find((g) => g.item === i)?.descricao_item || ''}
          </button>
        ))}
      </div>

      <div className="grade-fornecedores">
        {grupos.map((g) => (
          <button type="button" key={g.item_proposta_id} className={`cartao fornecedor ${g === grupo ? 'selecionado' : ''}`} onClick={() => setGrupoId(g.item_proposta_id)}>
            <span className="rotulo">{formatarCnpj(g.fornecedor?.cnpj)}</span>
            <strong>{g.fornecedor?.razao_social || 'Fornecedor'}</strong>
            <span className="depara-item">
              <span><small>Item do TR</small>{g.item_encontrado_no_tr ? `${g.item} · ${g.descricao_item}${g.quantidade_tr ? ` (${g.quantidade_tr} un.)` : ''}` : `“${g.item}” — não encontrado no TR`}</span>
              <span aria-hidden="true">⇄</span>
              <span><small>Ofertado</small>{g.marca || 'marca não informada'} · {g.modelo || 'modelo não informado'}{g.quantidade_ofertada ? ` (${g.quantidade_ofertada} un.)` : ''} · {moeda(g.valor_unitario)}</span>
            </span>
            {g.quantidade_tr && g.quantidade_ofertada && Number(g.quantidade_tr) !== Number(g.quantidade_ofertada) && (
              <span className="aviso-qtd"><Icone nome="alerta" tamanho={14} /> Quantidade ofertada ({g.quantidade_ofertada}) diferente do TR ({g.quantidade_tr})</span>
            )}
            <span className={`resumo resumo-${RESUMO[g.resumo] || 'neutro'}`}>Sugestão: {g.resumo}</span>
            {g.linhas.length > 0 && (
              <span className="aplicaveis">
                {g.linhas.length} requisitos aplicados: {g.aplicaveis?.gerais ?? 0} gerais + {g.aplicaveis?.do_item ?? 0} do item {g.item}
                {g.faltantes ? ` · ${g.faltantes} faltante(s) na proposta` : ''}
              </span>
            )}
            <span className="contagem">{Object.entries(g.contagem).map(([s, n]) => <span key={s}><SeloStatus status={s} compacto /> {n} {s.toLowerCase()}</span>)}</span>
          </button>
        ))}
      </div>

      {grupo?.alertas_preco?.length > 0 && (
        <div className="aviso aviso-atencao"><Icone nome="alerta" /><div>
          Preço ofertado {moeda(grupo.valor_unitario)} acima da estimativa: {grupo.alertas_preco.map((a) => `${moeda(a.valor)} (+${a.percentual}% · ${a.fonte})`).join('; ')}.
          {grupo.estimativas.length > 1 && ' Há mais de uma estimativa para este item: confira o conflito na Etapa 01.'}
        </div></div>
      )}

      {grupos.length > 1 && (
        <div className="cartao">
          <h3>Matriz requisito × fornecedor</h3>
          <div className="tabela-rolagem">
            <table className="tabela matriz">
              <thead><tr><th>Requisito</th>{grupos.map((g) => <th key={g.item_proposta_id}>{g.fornecedor?.razao_social}</th>)}</tr></thead>
              <tbody>
                {linhasMatriz.map((l) => (
                  <tr key={l.requisito_codigo}>
                    <td>{l.exigido}</td>
                    {grupos.map((g) => <td key={g.item_proposta_id}><SeloStatus status={g.linhas.find((x) => x.requisito_codigo === l.requisito_codigo)?.status} compacto /></td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {grupo && (
        <div className="cartao">
          <div className="barra-aba">
            <h3>Checklist · {grupo.fornecedor?.razao_social}</h3>
            <label className="filtro">Mostrar
              <select value={filtro} onChange={(e) => setFiltro(e.target.value)}>
                <option value="">todos os status</option>
                {LISTA_STATUS.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
          </div>
          <div className="tabela-rolagem">
            <table className="tabela checklist">
              <thead><tr><th>Exigido (Edital / TR)</th><th>Ofertado (proposta)</th><th>Status sugerido</th><th>Justificativa</th><th>Revisão</th></tr></thead>
              <tbody>
                {linhas.map((l) => <LinhaChecklist key={l.avaliacao_id} linha={l} executar={executar} />)}
              </tbody>
            </table>
          </div>
        </div>
      )}
      </>)}
    </section>
  );
}

// Diálogo de revisão de uma linha do checklist: mostra exigido × ofertado e a sugestão do sistema,
// e registra a decisão (confirmar ou corrigir) com um parecer opcional.
function DialogRevisao({ linha, aoSalvar, aoFechar }) {
  const [status, setStatus] = useState(linha.status);
  const [parecer, setParecer] = useState(linha.revisao_parecer || '');
  const [salvando, setSalvando] = useState(false);
  const caixa = useRef(null);
  useEffect(() => { caixa.current?.querySelector('.opcao-status[aria-checked="true"]')?.focus(); }, []);
  const corrigindo = status !== linha.status;
  const salvar = async () => { setSalvando(true); await aoSalvar(status, parecer.trim()); setSalvando(false); };

  return (
    <div className="modal-fundo" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) aoFechar(); }}>
      <div className="modal-caixa dialog-revisao" role="dialog" aria-modal="true" aria-labelledby="revisao-titulo" ref={caixa}
        onKeyDown={(e) => { if (e.key === 'Escape') aoFechar(); }}>
        <p className="rotulo">REVISAR RESULTADO · {linha.requisito_codigo} <Origem fonte={linha.fonte} pagina={linha.pagina_edital} /></p>
        <h2 id="revisao-titulo">Conferir e decidir</h2>

        <div className="revisao-comparacao">
          <div className="trecho-original">
            <span>Exigido (Edital / TR)</span>
            <blockquote>{linha.exigido}</blockquote>
          </div>
          <div className="trecho-original trecho-ofertado">
            <span>Ofertado (proposta){linha.pagina_proposta ? ` · p. ${linha.pagina_proposta}` : ''}</span>
            <blockquote>{!linha.ofertado ? 'Não encontrado na proposta' : linha.ofertado_campos ? `${linha.ofertado} (dados extraídos da proposta)` : `“${linha.ofertado}”`}</blockquote>
          </div>
        </div>

        <div className="revisao-sugestao">
          <span className="rotulo">SUGESTÃO DO SISTEMA</span>
          <div><SeloStatus status={linha.status} />{linha.faltante && <span className="etiqueta-faltante">faltante</span>}
            <small className="metodo"> · {linha.metodo === 'regra' ? 'regra' : `IA${linha.aliases?.length ? ` (${linha.aliases.join(' + ')})` : ''}`}</small></div>
          <p>{linha.justificativa}</p>
        </div>

        <div className="revisao-decisao" role="radiogroup" aria-label="Sua decisão">
          <span className="rotulo">SUA DECISÃO</span>
          <div className="opcoes-status">
            {LISTA_STATUS.map((s) => (
              <button key={s} type="button" role="radio" aria-checked={status === s}
                className={`opcao-status ${status === s ? 'escolhida' : ''}`} onClick={() => setStatus(s)}>
                <SeloStatus status={s} />{s === linha.status && <small> sugestão</small>}
              </button>
            ))}
          </div>
          <p className={`revisao-efeito ${corrigindo ? 'corrigindo' : ''}`}>
            {corrigindo
              ? <>Você está <strong>corrigindo</strong> a sugestão: de {linha.status} para <strong>{status}</strong>.</>
              : <>Você está <strong>confirmando</strong> a sugestão do sistema.</>}
          </p>
        </div>

        <label>Parecer (opcional)
          <textarea rows={3} value={parecer} onChange={(e) => setParecer(e.target.value)} maxLength={1000}
            placeholder="Ex.: confirmado no catálogo do fabricante; pedir diligência sobre a garantia..." />
        </label>

        <div className="modal-acoes">
          <Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao>
          <Botao icone="check" onClick={salvar} disabled={salvando}>{salvando ? 'Salvando…' : corrigindo ? 'Salvar correção' : 'Confirmar sugestão'}</Botao>
        </div>
      </div>
    </div>
  );
}

// Resultado da pesquisa na internet guardado na linha: o que achou, as fontes e o status de antes.
function ResultadoPesquisa({ p }) {
  return (
    <div className="pesquisa-web">
      <small><Icone nome="lupa" tamanho={14} /> <strong>Pesquisa na internet</strong>
        {p.conclusiva ? <> · antes: {p.status_anterior}</> : <> · sem conclusão</>}
        {p.valor_encontrado && <> · encontrado: {p.valor_encontrado}</>}</small>
      {!p.conclusiva && <small>{p.justificativa}</small>}
      {p.fontes?.length > 0 && (
        <ul>{p.fontes.map((f) => <li key={f.url}><a href={f.url} target="_blank" rel="noopener noreferrer">{f.titulo || f.url}</a></li>)}</ul>
      )}
    </div>
  );
}

// selecao: { marcada, aoMarcar } mostra a caixa de seleção (revisão em lote); focada: linha do cursor do teclado;
// comando: { tipo: 'revisar' | 'pdf', n } abre o diálogo pedido pelo atalho de teclado.
export function LinhaChecklist({ linha, executar, propostaId = null, selecao = null, focada = false, comando = null, aoFocar = null }) {
  const [revisando, setRevisando] = useState(false);
  const [vendoPdf, setVendoPdf] = useState(false);
  const temPdf = Boolean(linha.documento_edital_id || linha.documento_proposta_id);
  const linhaRef = useRef(null);
  useEffect(() => { if (focada) linhaRef.current?.scrollIntoView({ block: 'nearest' }); }, [focada]);
  useEffect(() => {
    if (!comando) return;
    if (comando.tipo === 'revisar') setRevisando(true);
    if (comando.tipo === 'pdf' && temPdf) setVendoPdf(true);
  }, [comando?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  const salvar = (status, parecer) => executar(async () => {
    await api.revisar(linha.avaliacao_id, status, parecer);
    setRevisando(false);
  }, 'Revisão registrada.');
  return (
    <tr ref={linhaRef} className={focada ? 'linha-focada' : undefined} onClick={aoFocar ? (e) => { if (!e.target.closest?.('.modal-caixa, input, textarea, select')) aoFocar(); } : undefined}>
      {selecao && (
        <td className="col-selecao"><input type="checkbox" checked={selecao.marcada} onChange={selecao.aoMarcar} aria-label={`Selecionar ${linha.requisito_codigo}`} onClick={(e) => e.stopPropagation()} /></td>
      )}
      <td><small className="codigo">{linha.requisito_codigo}</small> <Origem fonte={linha.fonte} pagina={linha.pagina_edital} /><br />{linha.exigido}
        {temPdf && <div><button type="button" className="link link-evidencia" onClick={() => setVendoPdf(true)}><Icone nome="olho" tamanho={14} /> Ver no PDF</button></div>}
        {vendoPdf && <EvidenciaPdf linha={linha} aoFechar={() => setVendoPdf(false)} />}</td>
      <td>{!linha.ofertado ? <span className="ajuda">Não encontrado na proposta</span>
        : linha.ofertado_campos ? <><span className="trecho">{linha.ofertado}</span><br /><small>dados extraídos da proposta</small></>
          : <><span className="trecho">“{linha.ofertado}”</span><br /><small>p. {linha.pagina_proposta ?? '—'}</small></>}</td>
      <td><SeloStatus status={linha.status} />{linha.faltante && <span className="etiqueta-faltante">faltante</span>}<br /><small className="metodo">{linha.metodo === 'regra' ? 'regra' : linha.metodo === 'pesquisa_web' ? 'pesquisa na internet' : `IA${linha.aliases?.length ? ` (${linha.aliases.join(' + ')})` : ''}`}</small></td>
      <td>{linha.justificativa}
        {linha.pesquisa_web && <ResultadoPesquisa p={linha.pesquisa_web} />}
        {propostaId && linha.status === 'VERIFICAR EXTERNAMENTE' && (
          <div><button type="button" className="link" onClick={() => executar(() => api.pesquisarNaWeb(propostaId, [linha.avaliacao_id]),
            'Pesquisa na internet iniciada. O resultado aparece nesta linha quando terminar.')}>
            <Icone nome="lupa" tamanho={14} /> {linha.pesquisa_web ? 'Pesquisar de novo' : 'Pesquisar na internet'}</button></div>
        )}</td>
      <td className="revisao">
        <span className={`situacao situacao-${linha.revisao_status || 'pendente'}`}>{linha.revisao_status || 'pendente'}</span>
        {linha.revisao_parecer && <small className="parecer">{linha.revisao_parecer}</small>}
        <button type="button" className="link" onClick={() => setRevisando(true)}>Revisar</button>
        {revisando && <DialogRevisao linha={linha} aoSalvar={salvar} aoFechar={() => setRevisando(false)} />}
      </td>
    </tr>
  );
}
