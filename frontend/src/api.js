// Comunicação com a API. O token de sessão fica no sessionStorage da aba: sobrevive ao F5, mas some quando
// a aba ou o navegador é fechado (e o servidor derruba a sessão depois de 12 h de qualquer jeito).
const CHAVE_SESSAO = 'licit_sessao';
const lerGuardado = () => { try { return sessionStorage.getItem(CHAVE_SESSAO); } catch { return null; } };
let token = lerGuardado();
let aoExpirar = () => {};

export function definirSessao(novoToken, callbackExpirou) {
  token = novoToken;
  try {
    if (novoToken) sessionStorage.setItem(CHAVE_SESSAO, novoToken);
    else sessionStorage.removeItem(CHAVE_SESSAO);
  } catch { /* navegador sem sessionStorage: continua só na memória */ }
  if (callbackExpirou) aoExpirar = callbackExpirou;
}

// Token da sessão atual (a página do Swagger usa para as chamadas de teste).
export const tokenAtual = () => token;

// Token guardado de antes do F5 (ou null).
export const sessaoGuardada = () => lerGuardado();

async function chamar(caminho, { metodo = 'GET', corpo, formulario } = {}) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  let body;
  if (formulario) body = formulario;
  else if (corpo !== undefined) { body = JSON.stringify(corpo); headers['Content-Type'] = 'application/json'; }
  let resposta;
  try {
    resposta = await fetch(`/api${caminho}`, { method: metodo, headers, body });
  } catch {
    throw new Error('Não foi possível falar com a API. Confira se ela está rodando.');
  }
  if (resposta.status === 401 && caminho !== '/login') { aoExpirar(); throw new Error('Sessão expirada. Entre novamente.'); }
  const tipo = resposta.headers.get('content-type') || '';
  const dados = tipo.includes('application/json') ? await resposta.json() : await resposta.text();
  if (!resposta.ok) {
    if (!dados?.erro && [502, 503, 504].includes(resposta.status)) {
      throw new Error('O sistema não está respondendo agora (pode estar reiniciando depois de uma atualização). Aguarde alguns segundos e tente de novo. Se continuar, avise o administrador.');
    }
    throw new Error(dados?.erro || `Erro ${resposta.status}`);
  }
  return dados;
}

// Evidência no PDF: imagem da página com o trecho destacado (precisa do token, então vem por fetch).
export async function paginaEvidencia(documentoId, pagina, trecho) {
  const consulta = new URLSearchParams({ n: String(pagina || 1), trecho: String(trecho || '').slice(0, 600) });
  let r;
  try {
    r = await fetch(`/api/documentos/${documentoId}/pagina?${consulta}`, { headers: { Authorization: `Bearer ${token}` } });
  } catch { throw new Error('Não foi possível falar com a API.'); }
  if (r.status === 401) { aoExpirar(); throw new Error('Sessão expirada. Entre novamente.'); }
  if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.erro || `Erro ${r.status}`); }
  return {
    url: URL.createObjectURL(await r.blob()), encontrado: r.headers.get('X-Encontrado') === '1',
    pagina: Number(r.headers.get('X-Pagina')) || 1, total: Number(r.headers.get('X-Total-Paginas')) || 1,
    // Área do trecho destacado em frações da página (x0, topo, x1, base), para centralizar o zoom.
    destaque: (r.headers.get('X-Destaque') || '').split(',').map(Number).filter((n) => Number.isFinite(n)).length === 4
      ? r.headers.get('X-Destaque').split(',').map(Number) : null,
  };
}

// Abre o PDF inteiro numa janela nova, já na página indicada. A janela é aberta antes do download
// (no clique), senão o navegador bloqueia como pop-up.
export async function abrirPdf(documentoId, pagina = 1) {
  const janela = window.open('', '_blank');
  try {
    const r = await fetch(`/api/documentos/${documentoId}/pdf`, { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) throw new Error('Não foi possível abrir o PDF.');
    const url = URL.createObjectURL(new Blob([await r.arrayBuffer()], { type: 'application/pdf' }));
    if (janela) janela.location.href = `${url}#page=${pagina || 1}`;
    else window.location.href = `${url}#page=${pagina || 1}`;
  } catch (e) { janela?.close(); throw e; }
}

async function baixar(caminho, nome) {
  const r = await fetch(`/api${caminho}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error('Não foi possível baixar o arquivo.');
  const url = URL.createObjectURL(await r.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: nome });
  a.click();
  URL.revokeObjectURL(url);
}

export const api = {
  entrar: (email, senha) => chamar('/login', { metodo: 'POST', corpo: { email, senha } }),
  sair: () => chamar('/sair', { metodo: 'POST' }).catch(() => {}),
  cadastrar: (dados) => chamar('/cadastro', { metodo: 'POST', corpo: dados }),
  esqueciSenha: (email) => chamar('/esqueci-senha', { metodo: 'POST', corpo: { email } }),
  redefinirPeloLink: (token, nova) => chamar('/redefinir-senha', { metodo: 'POST', corpo: { token, nova } }),
  pendencias: () => chamar('/pendencias'),
  situacaoEmail: () => chamar('/email/situacao'),
  testarEmail: (para) => chamar('/email/teste', { metodo: 'POST', corpo: { para } }),
  segurancaResumo: () => chamar('/seguranca/resumo'),
  segurancaEventos: (filtros = {}) => chamar(`/seguranca/eventos?${new URLSearchParams(Object.entries(filtros).filter(([, v]) => v))}`),
  bloquearIp: (ip, minutos, motivo) => chamar('/seguranca/bloqueios', { metodo: 'POST', corpo: { ip, minutos, motivo } }),
  desbloquearIp: (id) => chamar(`/seguranca/bloqueios/${id}/desbloquear`, { metodo: 'POST' }),
  baixarEventosCsv: () => baixar('/seguranca/eventos.csv', 'eventos-seguranca.csv'),
  aprovarCadastro: (id) => chamar(`/usuarios/${id}/aprovar`, { metodo: 'POST' }),
  recusarCadastro: (id) => chamar(`/usuarios/${id}/recusar`, { metodo: 'POST' }),
  trocarSenha: (atual, nova) => chamar('/eu/senha', { metodo: 'POST', corpo: { atual, nova } }),
  usuarios: () => chamar('/usuarios'),
  criarUsuario: (dados) => chamar('/usuarios', { metodo: 'POST', corpo: dados }),
  atualizarUsuario: (id, patch) => chamar(`/usuarios/${id}`, { metodo: 'PATCH', corpo: patch }),
  redefinirSenha: (id) => chamar(`/usuarios/${id}/redefinir-senha`, { metodo: 'POST' }),
  excluirUsuario: (id) => chamar(`/usuarios/${id}`, { metodo: 'DELETE' }),
  pregoes: () => chamar('/pregoes'),
  criarPregao: (nome, modalidade = null, forma = null) => chamar('/pregoes', { metodo: 'POST', corpo: { nome, modalidade, forma } }),
  editarLicitacao: (id, dados) => chamar(`/pregoes/${id}`, { metodo: 'PATCH', corpo: dados }),
  excluirPregao: (id) => chamar(`/pregoes/${id}`, { metodo: 'DELETE' }),
  pregao: (id) => chamar(`/pregoes/${id}`),
  progresso: (id) => chamar(`/pregoes/${id}/progresso`),
  enviarDocumentos: (id, papel, arquivos) => {
    const f = new FormData();
    f.append('papel', papel);
    for (const a of arquivos) f.append('arquivos', a);
    return chamar(`/pregoes/${id}/documentos`, { metodo: 'POST', formulario: f });
  },
  // Exclui edital/TR/anexo: a fase preparatória recomeça com os documentos que sobraram.
  // Interrompe o processamento do pregão (o que já terminou fica gravado).
  eu: () => chamar('/eu'),
  versao: () => chamar('/versao'),
  openapi: () => chamar('/openapi.json'),
  historico: (pregaoId) => chamar(`/pregoes/${pregaoId}/historico`),
  revisarLote: (pregaoId, ids, status, parecer) => chamar(`/pregoes/${pregaoId}/avaliacoes/revisar-lote`, { metodo: 'POST', corpo: { ids, status, parecer } }),
  analise: (pregaoId) => chamar(`/pregoes/${pregaoId}/analise`),
  ranking: (pregaoId) => chamar(`/pregoes/${pregaoId}/ranking`),
  cancelarProcessamento: (pregaoId) => chamar(`/pregoes/${pregaoId}/cancelar`, { metodo: 'POST' }),
  excluirDocumento: (documentoId) => chamar(`/documentos/${documentoId}`, { metodo: 'DELETE' }),
  enviarProposta: (id, { cnpj, razao_social, arquivo, modo, substitui_id, itens_disputados }) => {
    const f = new FormData();
    f.append('cnpj', cnpj); f.append('razao_social', razao_social); f.append('arquivo', arquivo);
    if (modo) f.append('modo', modo);
    if (substitui_id) f.append('substitui_id', substitui_id);
    if (Array.isArray(itens_disputados)) f.append('itens_disputados', JSON.stringify(itens_disputados));
    return chamar(`/pregoes/${id}/propostas`, { metodo: 'POST', formulario: f });
  },
  especificacoes: (propostaId) => chamar(`/propostas/${propostaId}/especificacoes`),
  // Pesquisa na internet das linhas VERIFICAR EXTERNAMENTE (todas da empresa, ou só as avaliações indicadas).
  pesquisarNaWeb: (propostaId, avaliacao_ids) => chamar(`/propostas/${propostaId}/pesquisa-web`, { metodo: 'POST', corpo: avaliacao_ids ? { avaliacao_ids } : {} }),
  editarProposta: (propostaId, dados) => chamar(`/propostas/${propostaId}`, { metodo: 'PATCH', corpo: dados }),
  // empresa = true: apaga todos os documentos da empresa no pregão; senão, só este documento.
  excluirProposta: (propostaId, empresa = false) => chamar(`/propostas/${propostaId}${empresa ? '?empresa=1' : ''}`, { metodo: 'DELETE' }),
  atualizarRequisito: (id, patch) => chamar(`/requisitos/${id}`, { metodo: 'PATCH', corpo: patch }),
  validarTodos: (id, item_numero) => chamar(`/pregoes/${id}/requisitos/validar-todos`, { metodo: 'POST', corpo: { item_numero } }),
  iniciarAnalise: (id) => chamar(`/pregoes/${id}/analisar`, { metodo: 'POST' }),
  julgamento: (id, por_lote) => chamar(`/pregoes/${id}/julgamento`, { metodo: 'PATCH', corpo: { por_lote } }),
  criterioAusencia: (id, ausencia_reprova) => chamar(`/pregoes/${id}/criterio-ausencia`, { metodo: 'PATCH', corpo: { ausencia_reprova } }),
  reprocessarErros: (id) => chamar(`/pregoes/${id}/reprocessar-erros`, { metodo: 'POST' }),
  checklist: (id) => chamar(`/pregoes/${id}/checklist`),
  visaoCompleta: (id) => chamar(`/pregoes/${id}/visao-completa`),
  gerarTexto: (propostaId, tipo, incluirPendencias) => chamar(`/propostas/${propostaId}/texto`, { metodo: 'POST', corpo: { tipo, incluir_pendencias: incluirPendencias } }),
  melhorarTexto: (propostaId, texto, codigos) => chamar(`/propostas/${propostaId}/texto/ia`, { metodo: 'POST', corpo: { texto, codigos } }),
  baixarTextoDoc: async (texto, tipo) => {
    const r = await fetch('/api/texto.doc', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ texto, tipo }) });
    if (!r.ok) throw new Error('Não foi possível gerar o arquivo.');
    const url = URL.createObjectURL(await r.blob());
    Object.assign(document.createElement('a'), { href: url, download: tipo === 'diligencia' ? 'diligencia.doc' : 'motivos-da-recusa.doc' }).click();
    URL.revokeObjectURL(url);
  },
  baixarVisaoCompletaCsv: (id) => baixar(`/pregoes/${id}/visao-completa.csv`, 'visao-completa.csv'),
  baixarCsv: (id) => baixar(`/pregoes/${id}/checklist.csv`, 'checklist.csv'),
  baixarTreino: () => baixar('/treino.jsonl', 'exemplos_treino.jsonl'),
  revisar: (avaliacaoId, status, parecer) => chamar(`/avaliacoes/${avaliacaoId}`, { metodo: 'PATCH', corpo: { status, parecer } }),
  painelIA: (pregaoId) => chamar(`/ia/painel${pregaoId ? `?pregao=${pregaoId}` : ''}`),
};
