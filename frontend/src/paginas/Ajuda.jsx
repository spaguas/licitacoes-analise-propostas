import { Fragment, useMemo, useState } from 'react';
import { FAQ } from '../faq.js';
import { DocumentacaoApi } from './DocumentacaoApi.jsx';

// Ajuda › FAQ (último item do menu). Todos os perfis veem as perguntas frequentes;
// a aba "API (Swagger)" aparece só para o administrador (a API também recusa o documento para a Equipe).

// **texto** vira negrito
function Texto({ children }) {
  return String(children).split(/(\*\*[^*]+\*\*)/g).map((parte, i) => (
    parte.startsWith('**') && parte.endsWith('**') ? <strong key={i}>{parte.slice(2, -2)}</strong> : <Fragment key={i}>{parte}</Fragment>
  ));
}

function Resposta({ blocos }) {
  return blocos.map((b, i) => {
    if (typeof b === 'string') return <p key={i}><Texto>{b}</Texto></p>;
    if (b.lista) return <ul key={i}>{b.lista.map((item, j) => <li key={j}><Texto>{item}</Texto></li>)}</ul>;
    if (b.tabela) {
      return (
        <div key={i} className="tabela-rolagem">
          <table className="tabela">
            <thead><tr>{b.tabela.cabecalho.map((c) => <th key={c}>{c}</th>)}</tr></thead>
            <tbody>{b.tabela.linhas.map((l) => <tr key={l[0]}>{l.map((c, j) => <td key={j}>{j === 0 ? <strong>{c}</strong> : c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      );
    }
    return null;
  });
}

const semAcento = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const textoDe = (blocos) => blocos.map((b) => (typeof b === 'string' ? b : b.lista ? b.lista.join(' ') : b.tabela ? b.tabela.linhas.flat().join(' ') : '')).join(' ');

function PerguntasFrequentes() {
  const [busca, setBusca] = useState('');
  const grupos = useMemo(() => {
    const termos = semAcento(busca).split(/\s+/).filter(Boolean);
    if (!termos.length) return FAQ;
    return FAQ.map((g) => ({
      ...g,
      perguntas: g.perguntas.filter((q) => { const t = semAcento(`${q.p} ${textoDe(q.r)}`); return termos.every((x) => t.includes(x)); }),
    })).filter((g) => g.perguntas.length);
  }, [busca]);
  const total = grupos.reduce((n, g) => n + g.perguntas.length, 0);
  return (
    <div className="faq">
      <label className="faq-busca">
        Procurar uma dúvida
        <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Ex.: senha, não comprovado, ranking, PDF" />
      </label>
      {busca && <p className="ajuda" role="status">{total ? `${total} pergunta(s) encontrada(s).` : 'Nenhuma pergunta com essas palavras. Tente outras, ou fale com o administrador.'}</p>}
      {grupos.map((g) => (
        <section key={g.grupo} className="cartao faq-grupo">
          <h2>{g.grupo}</h2>
          {g.perguntas.map((q) => (
            <details key={q.p} className="faq-item" open={Boolean(busca) && total <= 3}>
              <summary>{q.p}</summary>
              <div className="faq-resposta"><Resposta blocos={q.r} /></div>
            </details>
          ))}
        </section>
      ))}
    </div>
  );
}

export function Ajuda({ admin }) {
  const [aba, setAba] = useState('faq');
  const abaVisivel = admin ? aba : 'faq';
  return (
    <div className="ajuda-pagina">
      <div className="pagina-cabecalho">
        <div>
          <p className="rotulo">AJUDA</p>
          <h1>FAQ</h1>
          <p className="subtitulo">Perguntas frequentes sobre o uso do sistema, na ordem das etapas da licitação.</p>
        </div>
      </div>
      {admin && (
        <div className="abas" role="tablist" aria-label="Ajuda">
          <button type="button" role="tab" aria-selected={abaVisivel === 'faq'} className={abaVisivel === 'faq' ? 'ativa' : ''} onClick={() => setAba('faq')}>Perguntas frequentes</button>
          <button type="button" role="tab" aria-selected={abaVisivel === 'api'} className={abaVisivel === 'api' ? 'ativa' : ''} onClick={() => setAba('api')}>API (Swagger)</button>
        </div>
      )}
      {abaVisivel === 'faq' ? <PerguntasFrequentes /> : <DocumentacaoApi />}
    </div>
  );
}
