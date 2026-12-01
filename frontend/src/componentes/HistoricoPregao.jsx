// Histórico da licitação: quem fez o quê e quando (documentos, propostas, requisitos, revisões, análise).
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { Aviso, Botao, Icone } from './Comuns.jsx';

const TIPOS = {
  documentos: { nome: 'Documentos', icone: 'documento', acoes: ['documento_enviado', 'documento_substituido', 'documento_excluido', 'documento_relido'] },
  propostas: { nome: 'Propostas', icone: 'empresa', acoes: ['proposta_enviada', 'proposta_editada', 'proposta_excluida'] },
  requisitos: { nome: 'Requisitos', icone: 'lista', acoes: ['requisito_alterado', 'requisitos_validados'] },
  revisao: { nome: 'Revisão do checklist', icone: 'revisar', acoes: ['linha_revisada', 'revisao_em_lote', 'depara_corrigido'] },
  analise: { nome: 'Análise e IA', icone: 'ia', acoes: ['analise_iniciada', 'processamento_cancelado', 'pesquisa_web'] },
  pregao: { nome: 'Dados da licitação', icone: 'pasta', acoes: ['pregao_criado', 'licitacao_editada'] },
};
const tipoDe = (acao) => Object.entries(TIPOS).find(([, t]) => t.acoes.includes(acao))?.[0] || 'pregao';
const dia = (v) => new Date(v).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
const hora = (v) => new Date(v).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

function exportarCsv(itens, nome) {
  const linhas = [['Data', 'Hora', 'Usuário', 'Tipo', 'Descrição'], ...itens.map((h) => [
    new Date(h.criado_em).toLocaleDateString('pt-BR'), hora(h.criado_em), h.usuario_nome, TIPOS[tipoDe(h.acao)].nome, h.descricao,
  ])];
  const csv = linhas.map((l) => l.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' }));
  Object.assign(document.createElement('a'), { href: url, download: `historico-${nome}.csv`.replace(/[\\/:*?"<>|\s]+/g, '-') }).click();
  URL.revokeObjectURL(url);
}

export function HistoricoPregao({ pregaoId, nome, aoFechar }) {
  const [itens, setItens] = useState(null);
  const [erro, setErro] = useState('');
  const [tipo, setTipo] = useState('');
  const [busca, setBusca] = useState('');
  const caixa = useRef(null);
  useEffect(() => { caixa.current?.focus(); api.historico(pregaoId).then(setItens).catch((e) => setErro(e.message)); }, [pregaoId]);

  const filtrados = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return (itens || []).filter((h) => (!tipo || tipoDe(h.acao) === tipo) && (!t || `${h.descricao} ${h.usuario_nome}`.toLowerCase().includes(t)));
  }, [itens, tipo, busca]);
  const porDia = useMemo(() => {
    const m = new Map();
    for (const h of filtrados) { const d = dia(h.criado_em); if (!m.has(d)) m.set(d, []); m.get(d).push(h); }
    return [...m.entries()];
  }, [filtrados]);

  return (
    <div className="modal-fundo" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) aoFechar(); }}>
      <div className="modal-caixa modal-largo historico" role="dialog" aria-modal="true" aria-labelledby="historico-titulo" tabIndex={-1} ref={caixa}
        onKeyDown={(e) => { if (e.key === 'Escape') aoFechar(); }}>
        <div className="evidencia-topo">
          <div>
            <p className="rotulo">HISTÓRICO · {nome}</p>
            <h2 id="historico-titulo">Quem fez o quê e quando</h2>
          </div>
          <Botao variante="secundario" icone="x" onClick={aoFechar}>Fechar</Botao>
        </div>
        <div className="filtros">
          <label className="filtro">Tipo
            <select value={tipo} onChange={(e) => setTipo(e.target.value)}>
              <option value="">todos</option>
              {Object.entries(TIPOS).map(([k, t]) => <option key={k} value={k}>{t.nome}</option>)}
            </select>
          </label>
          <label className="filtro cresce">Buscar<input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Empresa, requisito, usuário…" /></label>
          {filtrados.length > 0 && <Botao variante="secundario" icone="baixar" onClick={() => exportarCsv(filtrados, nome)}>Exportar (CSV)</Botao>}
        </div>
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        {!itens && !erro && <p className="ajuda">Carregando o histórico…</p>}
        {itens && !filtrados.length && <p className="ajuda">{itens.length ? 'Nada encontrado com esse filtro.' : 'Nenhuma alteração registrada ainda. O histórico começa a partir desta versão do sistema.'}</p>}
        <div className="historico-lista">
          {porDia.map(([d, lista]) => (
            <section key={d}>
              <h3>{d}</h3>
              <ol>
                {lista.map((h) => {
                  const t = TIPOS[tipoDe(h.acao)];
                  return (
                    <li key={h.id} className={`historico-item historico-${tipoDe(h.acao)}`}>
                      <span className="historico-hora">{hora(h.criado_em)}</span>
                      <span className="historico-icone" title={t.nome}><Icone nome={t.icone} tamanho={15} /></span>
                      <span className="historico-texto">{h.descricao}<small>{h.usuario_nome}</small></span>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
