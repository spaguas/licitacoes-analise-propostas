import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { Aviso, Botao, Icone, dataBr } from '../componentes/Comuns.jsx';
import { EtapaDocumentos } from '../componentes/EtapaDocumentos.jsx';
import { EtapaRequisitos } from '../componentes/EtapaRequisitos.jsx';
import { EtapaPropostas } from '../componentes/EtapaPropostas.jsx';
import { EtapaResultados } from '../componentes/EtapaResultados.jsx';
import { QuadroPropostas } from '../componentes/QuadroPropostas.jsx';
import { ModalProgresso } from '../componentes/ModalProgresso.jsx';
import { ProximoPasso } from '../componentes/ProximoPasso.jsx';
import { HistoricoPregao } from '../componentes/HistoricoPregao.jsx';
import { EditarLicitacao } from '../componentes/EditarLicitacao.jsx';
import { MODALIDADES, condutor, nomeModalidade, rotuloCurto } from '../modalidades.js';
import { avisarFim, prepararAviso, restaurarTitulo, tituloProgresso } from '../avisos.js';

export function Pregao({ id, setOcupado, voltar }) {
  const [dados, setDados] = useState(null);
  const [checklist, setChecklist] = useState([]);
  const [aviso, setAviso] = useState(null);
  // Acompanhamento do processamento (pop-up com a água subindo)
  const [progresso, setProgresso] = useState(null);
  const [final, setFinal] = useState(null);
  const [popupAberto, setPopupAberto] = useState(false);
  const [rastreando, setRastreando] = useState(false);
  const rastreandoRef = useRef(false);
  const acompanhar = (sim) => { rastreandoRef.current = sim; setRastreando(sim); };
  const nomeRef = useRef('');
  const [historicoAberto, setHistoricoAberto] = useState(false);
  const [editandoDados, setEditandoDados] = useState(false);
  useEffect(() => () => restaurarTitulo(), []); // ao sair da página, o título da aba volta ao normal

  const carregar = useCallback(async () => {
    try {
      const [d, c] = await Promise.all([api.pregao(id), api.checklist(id)]);
      setDados(d); setChecklist(c);
      nomeRef.current = d.pregao?.nome || '';
      setOcupado(d.indicadores.tarefas_abertas > 0);
    } catch (e) { setAviso({ tipo: 'erro', texto: e.message }); }
  }, [id, setOcupado]);

  useEffect(() => { setDados(null); carregar(); }, [carregar]);
  // Enquanto houver tarefas rodando, atualiza a cada 4 segundos.
  useEffect(() => {
    if (!dados?.indicadores.tarefas_abertas) return undefined;
    const t = setInterval(carregar, 4000);
    return () => clearInterval(t);
  }, [dados, carregar]);
  useEffect(() => () => setOcupado(false), [setOcupado]);

  // Consulta o andamento. Quando o lote termina, mostra o resumo final e recarrega a página.
  const consultarProgresso = useCallback(async () => {
    try {
      const p = await api.progresso(id);
      if (p.ativo) { setProgresso(p); setFinal(null); acompanhar(true); tituloProgresso(p.percentual); return p; }
      if (rastreandoRef.current) {
        acompanhar(false);
        setProgresso(p);
        setFinal({ total: p.total, erros: p.erros, canceladas: p.canceladas || 0 });
        // Aviso de fim (som, notificação, título da aba). Cancelado pelo próprio usuário não precisa de aviso.
        if (p.erros || !p.canceladas) {
          avisarFim({
            titulo: p.erros ? 'Processamento concluído com avisos' : 'Processamento concluído',
            texto: `${nomeRef.current}: ${p.erros ? `${p.erros} etapa(s) com erro de ${p.total}` : `${p.total} etapa(s) concluídas`}.`,
            ok: !p.erros,
          });
        } else restaurarTitulo();
        carregar();
      }
      return p;
    } catch { return null; }
  }, [id, carregar]);

  // Ao abrir a página com algo rodando, começa a acompanhar (indicador minimizado no canto).
  useEffect(() => { if (dados?.indicadores.tarefas_abertas > 0 && !rastreandoRef.current) acompanhar(true); }, [dados]);
  useEffect(() => {
    if (!rastreando) return undefined;
    consultarProgresso();
    const t = setInterval(consultarProgresso, 2000);
    return () => clearInterval(t);
  }, [rastreando, consultarProgresso]);

  // rolar = true: leva a tela até o aviso (o botão "Iniciar análise" também fica no rodapé e no fim da página,
  // longe do aviso; sem rolar, parecia que o clique não fazia nada).
  const avisoRef = useRef(null);
  const mostrarAviso = (novo, rolar = false) => {
    setAviso(novo);
    if (rolar) setTimeout(() => avisoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
  };
  const executar = async (acao, sucesso, rolar = false) => {
    prepararAviso(); // clique do usuário: libera o som do aviso de fim
    try {
      await acao();
      if (sucesso) mostrarAviso({ tipo: 'sucesso', texto: sucesso }, rolar);
      await carregar();
      const p = await consultarProgresso();
      if (p?.ativo) setPopupAberto(true); // envio de documento, proposta ou análise: abre o pop-up
    } catch (e) { mostrarAviso({ tipo: 'erro', texto: e.message }, rolar); }
  };

  // Barra compacta com as ações do pregão: aparece quando o cartão do pregão sai da tela (rolando para baixo).
  const cartaoRef = useRef(null);
  const [cartaoVisivel, setCartaoVisivel] = useState(true);
  const carregado = Boolean(dados);
  useEffect(() => {
    const alvo = cartaoRef.current;
    if (!alvo || typeof IntersectionObserver === 'undefined') return undefined;
    const altura = document.querySelector('.superior')?.offsetHeight ?? 70;
    document.documentElement.style.setProperty('--altura-topo', `${altura}px`); // a barra encosta logo abaixo do topo
    const obs = new IntersectionObserver(([e]) => setCartaoVisivel(e.isIntersecting), { rootMargin: `-${altura}px 0px 0px 0px`, threshold: 0 });
    obs.observe(alvo);
    return () => obs.disconnect();
  }, [carregado]);

  // Abas das fases da licitação (art. 17 da Lei 14.133/2021): preparatória × propostas e julgamento
  const [fase, setFase] = useState(null);
  const envioRef = useRef(null);
  const abrirEnvio = () => {
    setFase('propostas');
    setTimeout(() => { if (envioRef.current) { envioRef.current.open = true; envioRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, 50);
  };

  // Faixa "próximo passo": leva até a etapa (e, no passo atual, já faz a ação).
  const irPara = (chave, fazer = false) => {
    const rolar = (alvo) => setTimeout(() => document.getElementById(alvo)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
    if (chave === 'documentos') { setFase('preparatoria'); rolar('etapa-documentos'); }
    else if (chave === 'requisitos') { setFase('preparatoria'); rolar('etapa-requisitos'); }
    else if (chave === 'propostas' && fazer) abrirEnvio();
    else if (chave === 'analise' && fazer) iniciarAnaliseRef.current?.();
    else { setFase('propostas'); rolar('quadro-propostas'); }
  };
  const iniciarAnaliseRef = useRef(null);

  if (!dados) return <p className="carregando">Carregando licitação…</p>;
  const { pregao, indicadores } = dados;
  const erros = dados.tarefas.filter((t) => t.status === 'erro');
  // O botão não fica mais cinza sem explicação: só trava enquanto algo está processando; nos outros casos,
  // o clique mostra o que falta (requisitos validados, propostas...).
  const processando = indicadores.tarefas_abertas > 0;
  const podeAnalisar = !processando;
  const motivoBloqueio = processando ? `Aguarde: ${indicadores.tarefas_abertas} etapa(s) ainda em processamento.`
    : !indicadores.requisitos ? 'Ainda não há requisitos. Envie o edital e o termo de referência na Etapa 01 e aguarde a extração.'
    : !indicadores.validados ? 'Nenhum requisito validado ainda. Na fase preparatória (Etapa 02), confira os requisitos e clique em "Validar todos desta aba".'
    : !dados.propostas.length ? 'Nenhuma proposta enviada ainda. Envie ao menos uma proposta na Etapa 03.'
    : null;
  const iniciarAnalise = () => {
    if (motivoBloqueio) { mostrarAviso({ tipo: 'erro', texto: motivoBloqueio }, true); return; }
    setFase('propostas');
    executar(() => api.iniciarAnalise(id), 'Análise iniciada. Os resultados aparecem em "Propostas e julgamento".', true);
  };
  iniciarAnaliseRef.current = iniciarAnalise;
  const tituloBotao = processando ? motivoBloqueio : undefined;
  const faseAtual = fase ?? (indicadores.validados > 0 && dados.propostas.length ? 'propostas' : 'preparatoria');
  const situacao = indicadores.tarefas_abertas ? 'Processando' : checklist.some((g) => g.linhas.length) ? 'Analisado' : 'Aguardando análise';

  return (
    <>
      <div className="pagina-cabecalho">
        <div>
          <p className="rotulo">CENTRAL DE ANÁLISE · {new Date().getFullYear()}</p>
          <h1>Avaliação de propostas</h1>
          <p className="subtitulo">Compare requisitos do edital com as entregas de cada fornecedor.</p>
        </div>
        <div className="acoes-cabecalho">
          <Botao variante="secundario" icone="revisar" onClick={() => setEditandoDados(true)} title="Nome, modalidade, forma, número e processo SEI">Editar dados</Botao>
          <Botao variante="secundario" icone="lista" onClick={() => setHistoricoAberto(true)} title="Quem fez o quê e quando nesta licitação">Histórico</Botao>
          <Botao variante="secundario" icone="atualizar" onClick={carregar}>Atualizar</Botao>
        </div>
      </div>
      {historicoAberto && <HistoricoPregao pregaoId={id} nome={rotuloCurto(pregao)} aoFechar={() => setHistoricoAberto(false)} />}
      {editandoDados && <EditarLicitacao licitacao={pregao} aoFechar={() => setEditandoDados(false)} aoSalvar={() => { setEditandoDados(false); setAviso({ tipo: 'sucesso', texto: 'Dados da licitação salvos.' }); carregar(); }} />}

      {aviso && <div ref={avisoRef}><Aviso tipo={aviso.tipo} aoFechar={() => setAviso(null)}>{aviso.texto}</Aviso></div>}
      {erros.length > 0 && (
        <Aviso tipo="erro">
          {erros.length} etapa(s) com erro. Último: {erros[erros.length - 1].erro?.slice(0, 220)}
          {' '}<button type="button" className="link" onClick={() => executar(() => api.reprocessarErros(id), 'Etapas com erro reenviadas.')}>Tentar de novo</button>
        </Aviso>
      )}

      {!cartaoVisivel && (
        <div className="barra-pregao-fixa" role="region" aria-label="Ações da licitação">
          <div className="barra-pregao-conteudo">
            <span className="barra-pregao-nome"><Icone nome="documento" tamanho={18} /><strong>{pregao.nome}</strong>
              {pregao.numero && <small>{rotuloCurto(pregao)}</small>}</span>
            <span className={`pilula ${indicadores.tarefas_abertas ? 'pilula-ativa' : ''}`}><i aria-hidden="true" />{situacao}</span>
            <Botao icone="play" disabled={!podeAnalisar} title={tituloBotao} onClick={iniciarAnalise}>{processando ? 'Processando…' : 'Iniciar análise'}</Botao>
            <button type="button" className="link" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>Voltar ao topo</button>
          </div>
        </div>
      )}

      <section className="cartao projeto" ref={cartaoRef}>
        <span className="projeto-icone"><Icone nome="documento" tamanho={22} /></span>
        <div className="projeto-info">
          <p className="rotulo">LICITAÇÃO SELECIONADA</p>
          <h2>{pregao.nome}</h2>
          <p className="meta">
            {pregao.modalidade ? nomeModalidade(pregao) : 'Modalidade a identificar'}{pregao.numero ? ` nº ${pregao.numero}` : ' · número a identificar'}
            {pregao.modalidade && <> · Condução: {MODALIDADES[pregao.modalidade] ? condutor(pregao).titulo : ''}</>} · Processo SEI {pregao.processo || '—'} · UASG {pregao.uasg || '—'} · {pregao.criterio || 'critério a identificar'} · criado em {dataBr(pregao.criado_em)}
          </p>
        </div>
        <span className={`pilula ${indicadores.tarefas_abertas ? 'pilula-ativa' : ''}`}><i aria-hidden="true" />{situacao}</span>
        <Botao icone="play" disabled={!podeAnalisar} title={tituloBotao} onClick={iniciarAnalise}>{processando ? 'Processando…' : 'Iniciar análise'}</Botao>
        {dados.pode_excluir && (
          <Botao variante="perigo" icone="x" onClick={async () => { if (window.confirm('Excluir esta licitação e todos os dados dela?')) { await api.excluirPregao(id); voltar(); } }}>Excluir</Botao>
        )}
      </section>

      <ProximoPasso dados={dados} aoIr={irPara} aoRanking={() => { window.location.hash = `/pregoes/${id}/ranking`; }} aoAnalise={() => { window.location.hash = `/pregoes/${id}/analise`; }} />

      <div className="indicadores">
        <Indicador titulo="Requisitos extraídos" valor={indicadores.requisitos} legenda={`${indicadores.validados} validados`} icone="lista" />
        <Indicador titulo="Fornecedores" valor={indicadores.fornecedores} legenda="Propostas recebidas" icone="empresa" />
        <Indicador titulo="Requisitos atendidos" valor={indicadores.atendidos} legenda="Com evidência suficiente" icone="check" />
        <Indicador titulo="Pontos de atenção" valor={indicadores.pontos_de_atencao} legenda="Não atende, revisar, vago, conflitos" icone="alerta" destaque />
      </div>

      <div className="container-fases">
      <div className="fases" role="tablist" aria-label="Fases da licitação">
        <button type="button" role="tab" id="aba-preparatoria" aria-controls="painel-fase" aria-selected={faseAtual === 'preparatoria'}
          className={faseAtual === 'preparatoria' ? 'ativa' : ''} onClick={() => setFase('preparatoria')}>
          <span className="fase-numero">1</span>
          <span className="fase-texto"><strong>Fase preparatória</strong><small>Edital e Termo de Referência · etapas 01 e 02</small></span>
          <em>{indicadores.validados}/{indicadores.requisitos} requisitos validados</em>
        </button>
        <button type="button" role="tab" id="aba-propostas" aria-controls="painel-fase" aria-selected={faseAtual === 'propostas'}
          className={faseAtual === 'propostas' ? 'ativa' : ''} onClick={() => setFase('propostas')}>
          <span className="fase-numero">2</span>
          <span className="fase-texto"><strong>Propostas e julgamento</strong><small>Licitantes, análise e checklist · etapas 03 e 04</small></span>
          <em>{dados.propostas.length} proposta(s)</em>
        </button>
      </div>

      <div id="painel-fase" role="tabpanel" aria-labelledby={faseAtual === 'preparatoria' ? 'aba-preparatoria' : 'aba-propostas'} className="painel-fase">
        {faseAtual === 'preparatoria' ? (
          <>
            <div id="etapa-documentos"><EtapaDocumentos dados={dados} executar={executar} /></div>
            <div id="etapa-requisitos"><EtapaRequisitos dados={dados} executar={executar} /></div>
            <div className="proxima-fase">
              <span>Requisitos validados? A próxima fase recebe as propostas dos licitantes.</span>
              <Botao icone="play" onClick={() => setFase('propostas')}>Ir para Propostas e julgamento</Botao>
            </div>
          </>
        ) : (
          <>
            <div id="quadro-propostas">
              <QuadroPropostas pregaoId={id} propostas={dados.propostas} itensPregao={dados.itens || []} versao={checklist} executar={executar}
                aoEnviarProposta={abrirEnvio} podeAnalisar={podeAnalisar} tituloAnalisar={tituloBotao} aoAnalisar={iniciarAnalise} />
            </div>
            <details className="detalhe-etapa" ref={envioRef} open={!dados.propostas.length || undefined}>
              <summary><span>Etapa 03 · Enviar propostas e conferir a leitura</span><small>formulário de envio, especificações extraídas e alertas</small></summary>
              <EtapaPropostas dados={dados} executar={executar} />
            </details>
            <details className="detalhe-etapa">
              <summary><span>Etapa 04 · Critérios de julgamento e checklist completo</span><small>informação ausente, julgamento por item ou grupo, visão por item e exportações</small></summary>
              <EtapaResultados pregaoId={id} pregao={dados.pregao} checklist={checklist} executar={executar} />
            </details>
          </>
        )}
      </div>
      </div>

      <ModalProgresso
        progresso={progresso}
        final={final}
        aberto={popupAberto}
        aoAbrir={() => setPopupAberto(true)}
        aoMinimizar={() => setPopupAberto(false)}
        aoFechar={() => { setPopupAberto(false); setFinal(null); setProgresso(null); }}
        aoTentarDeNovo={() => executar(() => api.reprocessarErros(id))}
        aoCancelar={async () => {
          try { await api.cancelarProcessamento(id); } catch (e) { setAviso({ tipo: 'erro', texto: e.message }); }
          await consultarProgresso();
          await carregar();
        }}
      />
    </>
  );
}

function Indicador({ titulo, valor, legenda, icone, destaque }) {
  return (
    <div className={`cartao indicador ${destaque && valor ? 'indicador-destaque' : ''}`}>
      <span className="indicador-titulo">{titulo}<Icone nome={icone} /></span>
      <strong>{valor}</strong>
      <span className="indicador-legenda">{legenda}</span>
    </div>
  );
}
