// Visão completa do fornecedor: TODOS os requisitos validados do pregão, cada um com um resultado.
// Gerais, todos os itens (o que não foi ofertado aparece como NÃO OFERTADO) e habilitação.
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { Botao, Icone, SeloStatus, formatarCnpj } from './Comuns.jsx';
import { LinhaChecklist } from './EtapaResultados.jsx';
import { TextoRecusa } from './TextoRecusa.jsx';
import { EditarProposta } from './EditarProposta.jsx';

const ORDEM = ['NÃO ATENDE', 'REVISAR', 'VAGO', 'PARCIAL', 'NÃO COMPROVADO', 'VERIFICAR EXTERNAMENTE', 'ATENDE', 'NÃO OFERTADO', 'AGUARDANDO ANÁLISE'];
const RESUMO = { 'não atende': 'erro', 'pendente de verificação': 'atencao', 'atende todos os obrigatórios': 'ok', 'aguardando análise': 'neutro' };

function Contagem({ contagem }) {
  return (
    <span className="contagem">
      {ORDEM.filter((s) => contagem[s]).map((s) => <span key={s}><SeloStatus status={s} compacto /> {contagem[s]} {s.toLowerCase()}</span>)}
    </span>
  );
}

export function VisaoCompleta({ pregaoId, versao, executar , apenas = null }) {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState('');
  const [fornecedorId, setFornecedorId] = useState(null);
  const [filtro, setFiltro] = useState('');
  const [soFaltantes, setSoFaltantes] = useState(false);
  const [soRevisar, setSoRevisar] = useState(false);
  // Revisão rápida: linhas escolhidas para ação em lote, cursor do teclado e atalho pedido para a linha.
  const [marcadas, setMarcadas] = useState(() => new Set());
  const [foco, setFoco] = useState(-1);
  const [comando, setComando] = useState(null);
  const tabelaRef = useRef(null);
  const [textoAberto, setTextoAberto] = useState(false);
  const [edicao, setEdicao] = useState(null); // { documentos, itens } da empresa em edição

  // A janela de edição precisa dos documentos da empresa e dos itens do pregão: busca na hora de abrir.
  const abrirEdicao = async (propostaId) => {
    try {
      const painel = await api.pregao(pregaoId);
      const base = painel.propostas.find((x) => x.id === propostaId);
      if (!base) throw new Error('Proposta não encontrada. Atualize a página.');
      setEdicao({ documentos: painel.propostas.filter((x) => x.fornecedor_id === base.fornecedor_id), itens: painel.itens || [] });
    } catch (e) { executar(async () => { throw e; }); } // mostra o erro no aviso da página, sem esconder o card
  };

  useEffect(() => { api.visaoCompleta(pregaoId).then(setDados).catch((e) => setErro(e.message)); }, [pregaoId, versao]);

  // apenas: mostra um licitante só (aberto pelo "Ver detalhamento" da tabela-resumo), sem as abas de fornecedor
  const lista = apenas ? (dados || []).filter((f) => f.proposta_id === apenas) : dados;
  const atual = lista?.find((f) => f.proposta_id === fornecedorId) || lista?.[0];
  const faltaRevisar = (l) => l.avaliacao_id && (l.revisao_status || 'pendente') === 'pendente' && l.status !== 'ATENDE';
  const linhas = useMemo(() => (atual?.linhas || []).filter((l) => (!filtro || l.status === filtro) && (!soFaltantes || l.faltante) && (!soRevisar || faltaRevisar(l))), [atual, filtro, soFaltantes, soRevisar]);
  const grupos = useMemo(() => {
    const m = new Map();
    for (const l of linhas) { if (!m.has(l.grupo)) m.set(l.grupo, { nome: l.grupo_nome, linhas: [] }); m.get(l.grupo).linhas.push(l); }
    return [...m.entries()];
  }, [linhas]);

  // Linhas que o teclado percorre (as que têm avaliação), na ordem em que aparecem na tela.
  const navegaveis = grupos.flatMap(([, g]) => g.linhas.filter((l) => l.avaliacao_id));
  const focada = navegaveis[foco] || null;
  const alternar = (id) => setMarcadas((m) => { const n = new Set(m); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const revisarUma = (l, status) => executar(() => api.revisar(l.avaliacao_id, status, undefined),
    status && status !== l.status ? `${l.requisito_codigo}: ${l.status} → ${status}.` : `${l.requisito_codigo}: sugestão confirmada.`);
  const revisarMarcadas = (status) => {
    const ids = [...marcadas];
    if (!ids.length) return;
    const pergunta = status ? `Marcar ${ids.length} linha(s) como ${status}?` : `Confirmar o status sugerido de ${ids.length} linha(s)?`;
    if (!window.confirm(pergunta)) return;
    executar(async () => { await api.revisarLote(pregaoId, ids, status || null); setMarcadas(new Set()); },
      status ? `${ids.length} linha(s) marcadas como ${status}.` : `${ids.length} linha(s) confirmadas.`);
  };
  const teclado = (e) => {
    if (e.target.closest?.('.modal-caixa') || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) && e.target.type !== 'checkbox') return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    const mover = (d) => { e.preventDefault(); setFoco((f) => Math.max(0, Math.min(navegaveis.length - 1, (f < 0 ? (d > 0 ? -1 : navegaveis.length) : f) + d))); };
    if (k === 'arrowdown' || k === 'j') return mover(1);
    if (k === 'arrowup' || k === 'k') return mover(-1);
    if (!focada) return;
    if (k === ' ') { e.preventDefault(); alternar(focada.avaliacao_id); }
    else if (k === 'a') revisarUma(focada, 'ATENDE');
    else if (k === 'n') revisarUma(focada, 'NÃO ATENDE');
    else if (k === 'c') revisarUma(focada, null);
    else if (k === 'r' || k === 'enter') { e.preventDefault(); setComando({ tipo: 'revisar', n: Date.now() }); }
    else if (k === 'v') setComando({ tipo: 'pdf', n: Date.now() });
  };
  const visiveisMarcaveis = linhas.filter((l) => l.avaliacao_id).map((l) => l.avaliacao_id);
  const todasMarcadas = visiveisMarcaveis.length > 0 && visiveisMarcaveis.every((id) => marcadas.has(id));

  if (erro) return <div className="cartao vazio-tabela">{erro}</div>;
  if (!dados) return <div className="cartao vazio-tabela">Carregando a visão completa…</div>;
  if (!lista.length) return <div className="cartao vazio-tabela">{apenas ? 'Esta proposta ainda não foi extraída.' : 'Nenhuma proposta extraída ainda.'}</div>;

  return (
    <>
      {!apenas && <div className="abas" role="tablist">
        {lista.map((f) => (
          <button key={f.proposta_id} type="button" role="tab" aria-selected={f === atual} className={f === atual ? 'ativa' : ''} onClick={() => setFornecedorId(f.proposta_id)}>
            {f.fornecedor?.razao_social || formatarCnpj(f.fornecedor?.cnpj)}<em>{f.total}</em>
          </button>
        ))}
      </div>}

      <div className="cartao resumo-completo">
        <div className="resumo-completo-topo">
          <div>
            <p className="rotulo">{formatarCnpj(atual.fornecedor?.cnpj)}</p>
            <h3>{atual.fornecedor?.razao_social}</h3>
            <p className="ajuda">Itens ofertados: {atual.itens_ofertados.join(', ') || 'nenhum'}</p>
            {atual.documentos?.length > 1 && <p className="ajuda">Documentos analisados juntos: {atual.documentos.join(' · ')}</p>}
          </div>
          <div className="total-requisitos"><strong>{atual.total}</strong><span>requisitos conferidos</span></div>
        </div>
        <div className="resumo-e-acao">
          <span className={`resumo resumo-${RESUMO[atual.resumo] || 'neutro'}`}>Sugestão: {atual.resumo}</span>
          <div className="acoes-visao">
            <Botao variante="perigo" icone="lixeira" onClick={() => {
              const nome = atual.fornecedor?.razao_social || formatarCnpj(atual.fornecedor?.cnpj);
              const qtd = atual.documentos?.length || 1;
              if (!window.confirm(`Excluir a proposta de ${nome} (CNPJ ${formatarCnpj(atual.fornecedor?.cnpj)})?\n\n${qtd > 1 ? `Os ${qtd} documentos enviados por esta empresa` : 'O documento enviado'}, os itens lidos e os resultados da análise serão apagados. Esta ação não pode ser desfeita.`)) return;
              setFornecedorId(null);
              executar(() => api.excluirProposta(atual.proposta_id, true), `Proposta de ${nome} excluída.`);
            }}>Excluir proposta</Botao>
            <Botao variante="secundario" icone="revisar" onClick={() => abrirEdicao(atual.proposta_id)}>Editar proposta</Botao>
            {atual.contagem['VERIFICAR EXTERNAMENTE'] > 0 && (
              <Botao variante="secundario" icone="lupa" title="A IA pesquisa na internet a ficha técnica do modelo declarado" onClick={() => {
                const n = atual.contagem['VERIFICAR EXTERNAMENTE'];
                if (!window.confirm(`Pesquisar na internet ${n} linha(s) "VERIFICAR EXTERNAMENTE" de ${atual.fornecedor?.razao_social || 'esta empresa'}?\n\nA IA procura a ficha técnica do modelo declarado. Cada pesquisa pode levar alguns minutos e tem custo na OpenAI. Só muda o status quando acha uma fonte; a linha volta para revisão.`)) return;
                executar(() => api.pesquisarNaWeb(atual.proposta_id), 'Pesquisa na internet iniciada. Os resultados aparecem nas linhas quando terminar.');
              }}>Pesquisar na internet ({atual.contagem['VERIFICAR EXTERNAMENTE']})</Botao>
            )}
            <Botao icone="documento" onClick={() => setTextoAberto(true)}>
              {atual.contagem['NÃO ATENDE'] ? 'Gerar texto de recusa' : 'Gerar texto de diligência / recusa'}
            </Botao>
          </div>
        </div>
        <Contagem contagem={atual.contagem} />
        <div className="tabela-rolagem">
          <table className="tabela tabela-grupos">
            <thead><tr><th>Grupo</th><th>Requisitos</th><th>Resultado</th></tr></thead>
            <tbody>
              {atual.grupos.map((g) => <tr key={g.chave}><td>{g.nome}</td><td>{g.total}</td><td><Contagem contagem={g.contagem} /></td></tr>)}
              <tr className="linha-total"><td>Total</td><td>{atual.total}</td><td>{atual.faltantes} faltante(s) na proposta</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className="cartao">
        <div className="barra-aba">
          <h3>Todos os requisitos · {atual.fornecedor?.razao_social}</h3>
          <div className="filtros">
            <label className="filtro">Mostrar
              <select value={filtro} onChange={(e) => setFiltro(e.target.value)}>
                <option value="">todos os status</option>
                {ORDEM.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label className="caixa-marcar"><input type="checkbox" checked={soFaltantes} onChange={(e) => setSoFaltantes(e.target.checked)} /> só faltantes</label>
            <label className="caixa-marcar"><input type="checkbox" checked={soRevisar} onChange={(e) => { setSoRevisar(e.target.checked); setFoco(-1); }} /> só o que falta revisar
              {' '}<small className="ajuda">({(atual.linhas || []).filter(faltaRevisar).length})</small></label>
            <Botao variante="secundario" icone="baixar" onClick={() => executar(() => api.baixarVisaoCompletaCsv(pregaoId))}>Exportar (CSV)</Botao>
          </div>
        </div>
        {marcadas.size > 0 && (
          <div className="barra-lote" role="region" aria-label="Ações com as linhas selecionadas">
            <strong>{marcadas.size} linha(s) selecionada(s)</strong>
            <Botao pequeno icone="check" onClick={() => revisarMarcadas(null)}>Confirmar sugestão</Botao>
            <Botao pequeno variante="secundario" onClick={() => revisarMarcadas('ATENDE')}>Marcar como Atende</Botao>
            <Botao pequeno variante="secundario" onClick={() => revisarMarcadas('NÃO ATENDE')}>Marcar como Não atende</Botao>
            <button type="button" className="link" onClick={() => setMarcadas(new Set())}>Limpar seleção</button>
          </div>
        )}
        <p className="ajuda atalhos">Atalhos (clique na tabela antes): <kbd>↑</kbd> <kbd>↓</kbd> navegar · <kbd>Espaço</kbd> selecionar · <kbd>A</kbd> atende · <kbd>N</kbd> não atende · <kbd>C</kbd> confirmar sugestão · <kbd>R</kbd> revisar com parecer · <kbd>V</kbd> ver no PDF</p>
        <div className="tabela-rolagem" tabIndex={0} ref={tabelaRef} onKeyDown={teclado} aria-label="Tabela de requisitos (use as setas para navegar)">
          <table className="tabela checklist com-selecao">
            <thead><tr>
              <th className="col-selecao"><input type="checkbox" aria-label="Selecionar todas as linhas visíveis" checked={todasMarcadas} disabled={!visiveisMarcaveis.length}
                onChange={() => setMarcadas(todasMarcadas ? new Set() : new Set(visiveisMarcaveis))} /></th>
              <th>Exigido (Edital / TR)</th><th>Ofertado (proposta)</th><th>Status sugerido</th><th>Justificativa</th><th>Revisão</th>
            </tr></thead>
            {grupos.map(([chave, g]) => (
              <tbody key={chave}>
                <tr className="linha-secao"><th colSpan={6}>{g.nome} · {g.linhas.length}</th></tr>
                {g.linhas.map((l) => (l.avaliacao_id
                  ? <LinhaChecklist key={l.requisito_id} linha={l} executar={executar} propostaId={atual.proposta_id}
                    selecao={{ marcada: marcadas.has(l.avaliacao_id), aoMarcar: () => alternar(l.avaliacao_id) }}
                    focada={focada?.avaliacao_id === l.avaliacao_id} comando={focada?.avaliacao_id === l.avaliacao_id ? comando : null}
                    aoFocar={() => { setFoco(navegaveis.findIndex((x) => x.avaliacao_id === l.avaliacao_id)); tabelaRef.current?.focus({ preventScroll: true }); }} />
                  : (
                    <tr key={l.requisito_id} className="linha-sem-avaliacao">
                      <td className="col-selecao" />
                      <td><small className="codigo">{l.requisito_codigo}</small><br />{l.exigido}</td>
                      <td><span className="ajuda">—</span></td>
                      <td><SeloStatus status={l.status} /></td>
                      <td>{l.justificativa}</td>
                      <td><Icone nome="info" tamanho={16} /></td>
                    </tr>
                  )))}
              </tbody>
            ))}
          </table>
        </div>
      </div>
      {edicao && <EditarProposta documentos={edicao.documentos} itensPregao={edicao.itens} executar={executar} aoFechar={() => setEdicao(null)} />}
      {textoAberto && <TextoRecusa propostaId={atual.proposta_id} fornecedor={atual.fornecedor?.razao_social || ''} aoFechar={() => setTextoAberto(false)} />}
    </>
  );
}
