// Dados de identificação da licitação: nome, modalidade (Lei 14.133, art. 28), forma, número e processo SEI.
// A modalidade decide os termos usados no sistema e nos textos (pregoeiro só no pregão, art. 8º, § 5º).
import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { Aviso, Botao } from './Comuns.jsx';
import { FORMAS, MODALIDADES, condutor } from '../modalidades.js';

// Seletor usado na criação e na edição. Em branco: o sistema lê do título do edital.
export function CamposModalidade({ valor, aoMudar, rotuloVazio = 'Ler do edital' }) {
  return (
    <>
      <label>Modalidade
        <select value={valor.modalidade || ''} onChange={(e) => aoMudar({ ...valor, modalidade: e.target.value || null })}>
          <option value="">{rotuloVazio}</option>
          {Object.entries(MODALIDADES).map(([k, m]) => <option key={k} value={k}>{m.nome}</option>)}
        </select>
      </label>
      <label>Forma
        <select value={valor.forma || ''} onChange={(e) => aoMudar({ ...valor, forma: e.target.value || null })}>
          <option value="">{rotuloVazio}</option>
          {Object.entries(FORMAS).map(([k, f]) => <option key={k} value={k}>{f}</option>)}
        </select>
      </label>
    </>
  );
}

export function EditarLicitacao({ licitacao, aoFechar, aoSalvar }) {
  const [dados, setDados] = useState(() => ({
    nome: licitacao.nome || '', modalidade: licitacao.modalidade || null, forma: licitacao.forma || null,
    numero: licitacao.numero || '', processo: licitacao.processo || '',
  }));
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const caixa = useRef(null);
  useEffect(() => { caixa.current?.querySelector('input')?.focus(); }, []);

  async function salvar(e) {
    e.preventDefault();
    setSalvando(true); setErro('');
    try { await api.editarLicitacao(licitacao.id, dados); aoSalvar(); } catch (x) { setErro(x.message); setSalvando(false); }
  }

  return (
    <div className="modal-fundo" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) aoFechar(); }}>
      <form className="modal-caixa editar-licitacao" role="dialog" aria-modal="true" aria-labelledby="editar-lic-titulo" ref={caixa} onSubmit={salvar}
        onKeyDown={(e) => { if (e.key === 'Escape') aoFechar(); }}>
        <p className="rotulo">DADOS DA LICITAÇÃO</p>
        <h2 id="editar-lic-titulo">Editar dados</h2>
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        <label>Nome<input value={dados.nome} onChange={(e) => setDados({ ...dados, nome: e.target.value })} required /></label>
        <div className="campos-lado">
          <CamposModalidade valor={dados} aoMudar={setDados} rotuloVazio="Não informada" />
        </div>
        <div className="campos-lado">
          <label>Número<input value={dados.numero} onChange={(e) => setDados({ ...dados, numero: e.target.value })} placeholder="Ex.: 90071/2026" /></label>
          <label>Processo SEI<input value={dados.processo} onChange={(e) => setDados({ ...dados, processo: e.target.value })} placeholder="Ex.: 137.00004821/2026-17" /></label>
        </div>
        <p className="ajuda">
          Condução: <strong>{condutor(dados).titulo}</strong>
          {dados.modalidade && <> ({MODALIDADES[dados.modalidade].fundamento} da Lei 14.133/2021)</>}.
          {' '}Esse termo aparece nas telas e nos textos de recusa e diligência.
        </p>
        <div className="modal-acoes">
          <Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao>
          <Botao type="submit" icone="check" disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</Botao>
        </div>
      </form>
    </div>
  );
}
