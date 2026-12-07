import { Fragment, useMemo, useState } from 'react';
import { FAQ } from '../faq.js';
import { Icone, SeloStatus } from '../componentes/Comuns.jsx';

// Ajuda › FAQ (último item do menu), para todos os perfis: perguntas frequentes sobre o uso do sistema.
// As perguntas ficam em faq.js. A documentação da API (Swagger) é outro item do menu, só do administrador.

const semAcento = (t) => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const textoDe = (blocos) => blocos.map((b) => (typeof b === 'string' ? b : b.lista ? b.lista.join(' ') : b.tabela ? b.tabela.linhas.flat().join(' ') : '')).join(' ');
const SUGESTOES = ['senha', 'não comprovado', 'ranking', 'ver no PDF', 'texto de recusa'];

// **texto** vira negrito
function Texto({ children }) {
  return String(children).split(/(\*\*[^*]+\*\*)/g).map((parte, i) => (
    parte.startsWith('**') && parte.endsWith('**') ? <strong key={i}>{parte.slice(2, -2)}</strong> : <Fragment key={i}>{parte}</Fragment>
  ));
}

// Pinta no título da pergunta as palavras procuradas (sem ligar para acento e maiúscula).
function Destaque({ texto, termos }) {
  if (!termos.length) return texto;
  const base = semAcento(texto);
  const marcas = new Array(texto.length).fill(false);
  for (const t of termos) {
    let i = base.indexOf(t);
    while (t && i >= 0) { for (let k = i; k < i + t.length; k += 1) marcas[k] = true; i = base.indexOf(t, i + t.length); }
  }
  const partes = [];
  let inicio = 0;
  for (let i = 1; i <= texto.length; i += 1) {
    if (i === texto.length || marcas[i] !== marcas[inicio]) {
      const trecho = texto.slice(inicio, i);
      partes.push(marcas[inicio] ? <mark key={inicio}>{trecho}</mark> : <Fragment key={inicio}>{trecho}</Fragment>);
      inicio = i;
    }
  }
  return partes;
}

function Teclas({ texto }) {
  return texto.split(' ou ').map((alternativa, i) => (
    <Fragment key={i}>
      {i > 0 && <span className="faq-ou">ou</span>}
      {alternativa.split(' ').map((t) => <kbd key={t}>{t}</kbd>)}
    </Fragment>
  ));
}

function Resposta({ blocos }) {
  return blocos.map((b, i) => {
    if (typeof b === 'string') return <p key={i}><Texto>{b}</Texto></p>;
    if (b.lista) return <ul key={i}>{b.lista.map((item, j) => <li key={j}><Texto>{item}</Texto></li>)}</ul>;
    if (b.tabela) {
      const { tipo, cabecalho, linhas } = b.tabela;
      return (
        <div key={i} className="faq-tabela">
          <table>
            <thead><tr>{cabecalho.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={l[0]}>
                  <td>{tipo === 'status' ? <SeloStatus status={l[0]} /> : tipo === 'teclas' ? <Teclas texto={l[0]} /> : <strong>{l[0]}</strong>}</td>
                  {l.slice(1).map((c, j) => <td key={j}>{c}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    return null;
  });
}

function Pergunta({ q, aberta, alternar, termos }) {
  const id = `faq-${semAcento(q.p).replace(/[^a-z0-9]+/g, '-').slice(0, 60)}`;
  return (
    <div className={`faq-item ${aberta ? 'aberta' : ''}`}>
      <h3>
        <button type="button" aria-expanded={aberta} aria-controls={id} onClick={alternar}>
          <span><Destaque texto={q.p} termos={termos} /></span>
          <span className="faq-seta" aria-hidden="true"><Icone nome="mais" tamanho={18} /></span>
        </button>
      </h3>
      {aberta && <div id={id} className="faq-resposta"><Resposta blocos={q.r} /></div>}
    </div>
  );
}

export function Ajuda() {
  const [busca, setBusca] = useState('');
  const [assunto, setAssunto] = useState('todos');
  const [abertas, setAbertas] = useState(() => new Set());

  const termos = useMemo(() => semAcento(busca).split(/\s+/).filter(Boolean), [busca]);
  const grupos = useMemo(() => FAQ
    .filter((g) => termos.length || assunto === 'todos' || g.id === assunto)
    .map((g) => ({
      ...g,
      perguntas: termos.length
        ? g.perguntas.filter((q) => { const t = semAcento(`${q.p} ${textoDe(q.r)}`); return termos.every((x) => t.includes(x)); })
        : g.perguntas,
    }))
    .filter((g) => g.perguntas.length), [termos, assunto]);
  const total = grupos.reduce((n, g) => n + g.perguntas.length, 0);
  const totalGeral = FAQ.reduce((n, g) => n + g.perguntas.length, 0);
  // Com poucas perguntas encontradas na busca, as respostas já aparecem abertas.
  const abrirTudo = termos.length > 0 && total <= 3;

  const alternar = (p) => setAbertas((atual) => {
    const novo = new Set(atual);
    if (novo.has(p)) novo.delete(p); else novo.add(p);
    return novo;
  });
  const escolherAssunto = (id) => { setAssunto(id); setBusca(''); };

  return (
    <div className="faq">
      <div className="pagina-cabecalho">
        <div>
          <p className="rotulo">AJUDA</p>
          <h1>Perguntas frequentes</h1>
          <p className="subtitulo">Dúvidas sobre o uso do sistema, na ordem das etapas da licitação.</p>
        </div>
      </div>

      <section className="faq-busca" aria-label="Procurar uma dúvida">
        <label htmlFor="faq-campo">Procurar uma dúvida</label>
        <div className="faq-campo">
          <Icone nome="lupa" tamanho={20} />
          <input id="faq-campo" type="search" value={busca} onChange={(e) => setBusca(e.target.value)}
            placeholder="Digite uma palavra: senha, status, ranking, PDF…" autoComplete="off" />
          {busca && (
            <button type="button" className="faq-limpar" onClick={() => setBusca('')} aria-label="Limpar a busca">
              <Icone nome="x" tamanho={16} />
            </button>
          )}
        </div>
        <div className="faq-sugestoes">
          <span>Mais procuradas:</span>
          {SUGESTOES.map((s) => <button key={s} type="button" onClick={() => setBusca(s)}>{s}</button>)}
        </div>
      </section>

      <div className="faq-corpo">
        <nav className="faq-assuntos" aria-label="Assuntos">
          <p className="faq-assuntos-titulo">Assuntos</p>
          <button type="button" className={assunto === 'todos' && !termos.length ? 'ativo' : ''} onClick={() => escolherAssunto('todos')}>
            <span className="faq-assunto-icone"><Icone nome="ajuda" tamanho={16} /></span>
            <span>Todos</span><em>{totalGeral}</em>
          </button>
          {FAQ.map((g) => (
            <button key={g.id} type="button" className={assunto === g.id && !termos.length ? 'ativo' : ''} onClick={() => escolherAssunto(g.id)}>
              <span className="faq-assunto-icone"><Icone nome={g.icone} tamanho={16} /></span>
              <span>{g.etapa && <small>Etapa {g.etapa}</small>}{g.grupo}</span><em>{g.perguntas.length}</em>
            </button>
          ))}
        </nav>

        <div className="faq-lista">
          {termos.length > 0 && (
            <p className="faq-resultado" role="status">
              {total ? <><strong>{total}</strong> pergunta{total > 1 ? 's' : ''} com “{busca.trim()}”</> : 'Nenhuma pergunta encontrada.'}
            </p>
          )}
          {grupos.length === 0 && (
            <div className="faq-vazio">
              <span className="faq-vazio-icone"><Icone nome="lupa" tamanho={28} /></span>
              <strong>Não achamos essa dúvida</strong>
              <p>Tente outra palavra, por exemplo o nome do botão ou a mensagem que apareceu na tela.</p>
            </div>
          )}
          {grupos.map((g) => (
            <section key={g.id} className="faq-grupo" aria-labelledby={`grupo-${g.id}`}>
              <header>
                <span className="faq-grupo-icone"><Icone nome={g.icone} tamanho={20} /></span>
                <div>
                  {g.etapa && <p className="faq-etapa">Etapa {g.etapa}</p>}
                  <h2 id={`grupo-${g.id}`}>{g.grupo}</h2>
                  <p className="faq-resumo">{g.resumo}</p>
                </div>
              </header>
              <div className="faq-perguntas">
                {g.perguntas.map((q) => (
                  <Pergunta key={q.p} q={q} termos={termos} aberta={abrirTudo !== abertas.has(q.p)} alternar={() => alternar(q.p)} />
                ))}
              </div>
            </section>
          ))}

          <aside className="faq-contato">
            <span className="faq-grupo-icone"><Icone nome="info" tamanho={20} /></span>
            <div>
              <strong>Não encontrou o que procurava?</strong>
              <p>Fale com o administrador do sistema. Conte em que tela estava e, se apareceu, qual foi a mensagem.</p>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
