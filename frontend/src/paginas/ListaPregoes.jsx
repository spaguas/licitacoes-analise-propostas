import { useState } from 'react';
import { api } from '../api.js';
import { Aviso, Botao, Icone, dataBr, moeda } from '../componentes/Comuns.jsx';
import { CamposModalidade } from '../componentes/EditarLicitacao.jsx';
import { nomeModalidade } from '../modalidades.js';

export function ListaPregoes({ pregoes, abrir, recarregar, criando, setCriando, admin }) {
  const [nome, setNome] = useState('');
  const [modalidade, setModalidade] = useState({ modalidade: null, forma: null });
  const [erro, setErro] = useState('');

  async function criar(e) {
    e.preventDefault();
    try { const p = await api.criarPregao(nome, modalidade.modalidade, modalidade.forma); setNome(''); setModalidade({ modalidade: null, forma: null }); setCriando(false); await recarregar(); abrir(p.id); } catch (x) { setErro(x.message); }
  }

  return (
    <>
      <div className="pagina-cabecalho">
        <div>
          <p className="rotulo">CENTRAL DE ANÁLISE · {new Date().getFullYear()}</p>
          <h1>Licitações</h1>
          <p className="subtitulo">Crie uma licitação, envie o edital e as propostas, e acompanhe o checklist de cada fornecedor.</p>
        </div>
        <Botao icone="mais" onClick={() => setCriando(true)}>Nova licitação</Botao>
      </div>
      {erro && <Aviso tipo="erro" aoFechar={() => setErro('')}>{erro}</Aviso>}
      {criando && (
        <form className="cartao formulario-linha" onSubmit={criar}>
          <label className="cresce">Nome da licitação
            <input autoFocus value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Computadores e notebooks" required />
          </label>
          <CamposModalidade valor={modalidade} aoMudar={setModalidade} />
          <Botao type="submit" icone="check">Criar</Botao>
          <Botao variante="secundario" onClick={() => setCriando(false)}>Cancelar</Botao>
        </form>
      )}
      {pregoes.length === 0 && !criando ? (
        <section className="cartao boas-vindas">
          <Icone nome="documento" tamanho={28} />
          <p className="rotulo">SUA PRÓXIMA LICITAÇÃO COMEÇA AQUI</p>
          <h2>Organize a análise.<br /><em>Decida com evidências.</em></h2>
          <p>Envie o edital e o termo de referência: o sistema separa os anexos, lê os itens e lista os requisitos de cada um.</p>
          <Botao icone="mais" onClick={() => setCriando(true)}>Criar primeira licitação</Botao>
          <div className="faixa-ondas" aria-hidden="true" />
        </section>
      ) : (
        <div className="grade-cartoes">
          {pregoes.map((p) => (
            <button type="button" key={p.id} className="cartao cartao-pregao" onClick={() => abrir(p.id)}>
              <span className="rotulo">{p.numero ? `${nomeModalidade(p)} ${p.numero}`.toUpperCase() : p.modalidade ? `${nomeModalidade(p).toUpperCase()} · AGUARDANDO EDITAL` : 'AGUARDANDO EDITAL'}</span>
              <strong>{p.nome}</strong>
              <span>{p.orgao || 'Órgão a identificar'}</span>
              <span className="detalhes">{p.criado_por_nome && <span>Criado por {p.criado_por_nome}</span>}<span>Processo SEI {p.processo || '—'}</span><span>{moeda(p.valor_total)}</span><span>Criado em {dataBr(p.criado_em)}</span></span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}
