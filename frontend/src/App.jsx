import { useCallback, useEffect, useState } from 'react';
import { api, definirSessao, sessaoGuardada } from './api.js';
import { VERSAO } from './versao.js';
import { BarraLateral, BarraSuperior } from './componentes/Estrutura.jsx';
import { Login } from './paginas/Login.jsx';
import { ListaPregoes } from './paginas/ListaPregoes.jsx';
import { Pregao } from './paginas/Pregao.jsx';
import { PainelIA } from './paginas/PainelIA.jsx';
import { Usuarios } from './paginas/Usuarios.jsx';
import { TrocarSenha } from './paginas/TrocarSenha.jsx';
import { RedefinirSenha } from './paginas/RedefinirSenha.jsx';
import { Seguranca } from './paginas/Seguranca.jsx';
import { Ranking } from './paginas/Ranking.jsx';
import { Analise } from './paginas/Analise.jsx';
import { Ajuda } from './paginas/Ajuda.jsx';
import { DocumentacaoApi } from './paginas/DocumentacaoApi.jsx';

// Navegação simples pelo endereço (#/pregoes, #/pregoes/<id>, #/pregoes/<id>/ranking, #/ia, #/faq, #/api), sem biblioteca de rotas.
function lerEndereco() {
  const [, a, b, c] = window.location.hash.split('/');
  if (a === 'pregoes' && b && c === 'ranking') return { nome: 'ranking', id: b };
  if (a === 'pregoes' && b && c === 'analise') return { nome: 'analise', id: b };
  if (a === 'pregoes' && b) return { nome: 'pregao', id: b };
  if (a === 'ia') return { nome: 'ia' };
  if (a === 'usuarios') return { nome: 'usuarios' };
  if (a === 'seguranca') return { nome: 'seguranca' };
  if (a === 'faq' || a === 'ajuda') return { nome: 'faq' };
  if (a === 'api') return { nome: 'api' };
  if (a === 'redefinir' && b) return { nome: 'redefinir', token: b };
  return { nome: 'pregoes' };
}

export function App() {
  const [sessao, setSessao] = useState(null);
  // F5: se havia sessão nesta aba, recupera o usuário antes de mostrar o login.
  const [restaurando, setRestaurando] = useState(() => Boolean(sessaoGuardada()));
  const [pagina, setPagina] = useState(lerEndereco);
  const [pregoes, setPregoes] = useState([]);
  const [ocupado, setOcupado] = useState(false);
  const [criando, setCriando] = useState(false);

  const encerrar = useCallback(() => { definirSessao(null); setSessao(null); }, []);
  useEffect(() => {
    const guardado = sessaoGuardada();
    if (!guardado) return;
    definirSessao(guardado, encerrar);
    api.eu().then((usuario) => setSessao({ token: guardado, usuario }))
      .catch(() => definirSessao(null)) // expirou ou foi derrubada: volta para o login
      .finally(() => setRestaurando(false));
  }, [encerrar]);
  // Versão da API, para avisar quando a tela está numa versão diferente (cache do navegador).
  const [versaoApi, setVersaoApi] = useState(null);
  useEffect(() => { api.versao().then((v) => setVersaoApi(v.versao)).catch(() => {}); }, []);
  const sair = useCallback(async () => { await api.sair(); encerrar(); }, [encerrar]);
  const ir = (p) => {
    window.location.hash = p.nome === 'ranking' ? `/pregoes/${p.id}/ranking` : p.nome === 'analise' ? `/pregoes/${p.id}/analise` : p.nome === 'pregao' ? `/pregoes/${p.id}` : p.nome === 'ia' ? '/ia' : p.nome === 'usuarios' ? '/usuarios' : p.nome === 'seguranca' ? '/seguranca' : p.nome === 'faq' ? '/faq' : p.nome === 'api' ? '/api' : '/pregoes';
  };
  const admin = sessao?.usuario?.perfil === 'admin';
  const [pendencias, setPendencias] = useState(0);
  const [alertas, setAlertas] = useState(0);
  useEffect(() => {
    if (!admin || sessao?.usuario?.trocar_senha) return;
    api.pendencias().then((p) => setPendencias(p.total)).catch(() => {});
    api.segurancaResumo().then((r) => setAlertas(r.ultimas_24h?.graves || 0)).catch(() => {});
  }, [admin, sessao, pagina]);
  useEffect(() => {
    const ouvir = () => setPagina(lerEndereco());
    window.addEventListener('hashchange', ouvir);
    return () => window.removeEventListener('hashchange', ouvir);
  }, []);

  const carregarPregoes = useCallback(() => api.pregoes().then(setPregoes).catch(() => {}), []);
  useEffect(() => { if (sessao) carregarPregoes(); }, [sessao, carregarPregoes, pagina]);

  // Link "criar nova senha" recebido por e-mail (funciona sem estar logado)
  if (pagina.nome === 'redefinir') {
    return <RedefinirSenha token={pagina.token} irParaLogin={() => { window.location.hash = ''; }} />;
  }
  if (restaurando) return <div className="carregando-sessao" role="status">Carregando…</div>;
  if (!sessao) {
    return <Login aoEntrar={(s) => { definirSessao(s.token, encerrar); setSessao(s); }} />;
  }
  // Senha temporária (primeiro acesso ou senha redefinida): troca obrigatória antes de usar o sistema.
  if (sessao.usuario.trocar_senha) {
    return <TrocarSenha obrigatoria usuario={sessao.usuario} aoTrocar={(u) => setSessao({ ...sessao, usuario: u })} sair={sair} />;
  }
  // Usuário da equipe não acessa as páginas de administrador, nem pelo endereço.
  const paginaVisivel = !admin && (pagina.nome === 'ia' || pagina.nome === 'usuarios' || pagina.nome === 'seguranca' || pagina.nome === 'api') ? { nome: 'pregoes' } : pagina;
  const trilha = paginaVisivel.nome === 'ranking' ? 'RANKING DAS PROPOSTAS' : paginaVisivel.nome === 'analise' ? 'ANÁLISE DA LICITAÇÃO' : paginaVisivel.nome === 'ia' ? 'USO DAS IAS' : paginaVisivel.nome === 'usuarios' ? 'USUÁRIOS' : paginaVisivel.nome === 'seguranca' ? 'SEGURANÇA' : paginaVisivel.nome === 'faq' ? 'PERGUNTAS FREQUENTES' : paginaVisivel.nome === 'api' ? 'DOCUMENTAÇÃO DA API' : 'ANÁLISE DE PROPOSTAS';
  return (
    <div className="aplicacao">
      <BarraLateral pagina={paginaVisivel} ir={ir} pregoes={pregoes} usuario={sessao.usuario} sair={sair} pendencias={pendencias} alertas={alertas} versaoApi={versaoApi} />
      <div className="conteudo">
        {/* "Nova licitação" fica só na página Licitações (não repete na barra do topo) */}
        <BarraSuperior trilha={trilha} ocupado={ocupado} />
        <main className="pagina" id="principal">
          {paginaVisivel.nome === 'pregoes' && (
            <ListaPregoes pregoes={pregoes} abrir={(id) => ir({ nome: 'pregao', id })} recarregar={carregarPregoes}
              criando={criando} setCriando={setCriando} admin={admin} />
          )}
          {paginaVisivel.nome === 'pregao' && <Pregao id={pagina.id} setOcupado={setOcupado} voltar={() => { carregarPregoes(); ir({ nome: 'pregoes' }); }} />}
          {paginaVisivel.nome === 'ranking' && <Ranking id={pagina.id} voltar={() => ir({ nome: 'pregao', id: pagina.id })} />}
          {paginaVisivel.nome === 'analise' && <Analise id={pagina.id} voltar={() => ir({ nome: 'pregao', id: pagina.id })} />}
          {paginaVisivel.nome === 'ia' && <PainelIA />}
          {paginaVisivel.nome === 'seguranca' && <Seguranca />}
          {paginaVisivel.nome === 'faq' && <Ajuda />}
          {paginaVisivel.nome === 'api' && <DocumentacaoApi />}
          {paginaVisivel.nome === 'usuarios' && <Usuarios usuarioAtual={sessao.usuario} aoMudarPendencias={setPendencias} />}
        </main>
      </div>
    </div>
  );
}
