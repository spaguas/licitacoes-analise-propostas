// Operações da aplicação usadas pelas rotas HTTP.
import { createHash, randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { resumir, STATUS } from '../nucleo/regras.js';
import { normalizarNumeroItem } from '../nucleo/normalizacao.js';
import { escopoDoRequisito } from '../nucleo/aplicabilidade.js';
import { agruparItens, escolherPrincipal, mesclarCampos, principalDe, representantes } from '../nucleo/grupos.js';
import { nomeGrupo } from '../nucleo/agrupamentos.js';
import { ordenarRanking, pontuar } from '../nucleo/ranking.js';
import { usuarioAtual } from '../nucleo/contexto.js';
import { FORMAS, MODALIDADES, formaValida, modalidadeValida, nomeModalidade, rotuloCurto } from '../nucleo/modalidades.js';
import { montarAnalise, nomeAtributo } from '../nucleo/analise.js';
import { resumirCustos } from '../nucleo/custos.js';
import { MODELO_DE_NUVEM, SEM_CREDITO } from '../ia/roteador.js';
import { montarTexto, semTravessao, textoParaDoc } from './textos.js';
import { mascarar } from '../nucleo/lgpd.js';
import { carregarPrompt } from '../ia/validacoes.js';

const scrypt = promisify(scryptCb);

export class ErroUso extends Error {
  constructor(mensagem, status = 400) { super(mensagem); this.status = status; }
}

// Célula de CSV segura: entre aspas e, se começar com = + - @ (fórmula), com um apóstrofo na frente.
// Evita que um texto vindo de uma proposta vire fórmula ao abrir no Excel ("injeção de CSV").
export function celulaCsv(v) {
  let t = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return `"${t.replace(/"/g, '""')}"`;
}

export function criarAplicacao({ repo, orquestrador, config, roteador = null, email = null, pdfWorker = null, lerArquivo = readFile }) {
  // ---------------------------------------------------------------- usuários e sessões
  async function hashSenha(senha) {
    const sal = randomBytes(16).toString('hex');
    const h = await scrypt(senha, sal, 64);
    return `${sal}:${h.toString('hex')}`;
  }
  async function conferirSenha(senha, guardado) {
    const [sal, h] = String(guardado).split(':');
    const calc = await scrypt(senha, sal, 64);
    return timingSafeEqual(calc, Buffer.from(h, 'hex'));
  }
  // ---------------------------------------------------------------- usuários, perfis e sessões
  // Perfis: 'admin' vê tudo (todas as licitações, uso das IAs, usuários); 'licitante' (exibido como "Equipe":
  // pela Lei 14.133, licitante é a empresa que disputa) trabalha nas licitações. O valor gravado continua 'licitante'.
  const PERFIS = { admin: 'Administrador', licitante: 'Equipe' };
  const publico = (u) => ({ id: u.id, nome: u.nome, email: u.email, perfil: u.perfil, perfil_nome: PERFIS[u.perfil] || u.perfil,
    ativo: u.ativo !== false, trocar_senha: Boolean(u.trocar_senha), ultimo_acesso: u.ultimo_acesso ?? null, criado_em: u.criado_em,
    aprovacao: u.aprovacao || 'aprovado' });
  const emailValido = (e) => /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(e);
  function validarSenhaNova(senha, email) {
    const s = String(senha || '');
    if (s.length < 8) throw new ErroUso('A senha precisa ter pelo menos 8 caracteres.');
    if (s.length > 128) throw new ErroUso('A senha pode ter no máximo 128 caracteres.');
    if (!/[A-Za-z]/.test(s) || !/\d/.test(s)) throw new ErroUso('Use letras e números na senha.');
    const nomeEmail = String(email || '').split('@')[0].toLowerCase();
    if (nomeEmail.length >= 4 && s.toLowerCase().includes(nomeEmail)) throw new ErroUso('A senha não pode conter o seu e-mail.');
  }
  const senhaTemporaria = () => {
    const alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    const b = randomBytes(12);
    return Array.from(b, (x) => alfabeto[x % alfabeto.length]).join('').replace(/^(.{4})(.{4})(.{4})$/, '$1-$2-$3');
  };

  async function garantirAdmin() {
    if ((await repo.buscar('usuarios')).length) return;
    if (!config.adminSenhaInicial) {
      console.warn('[login] Nenhum usuário cadastrado. Defina ADMIN_SENHA_INICIAL no .env para criar o administrador.');
      return;
    }
    await repo.inserir('usuarios', { email: config.adminEmail, nome: 'Administrador', senha_hash: await hashSenha(config.adminSenhaInicial), perfil: 'admin', ativo: true, trocar_senha: false });
    console.log(`[login] Administrador criado: ${config.adminEmail}`);
  }

  // Bloqueio contra tentativa de adivinhar senha: 5 erros seguidos -> 15 minutos bloqueado (por e-mail).
  const tentativas = new Map();
  const LIMITE_TENTATIVAS = 5;
  const BLOQUEIO_MS = 15 * 60 * 1000;
  async function entrar(email, senha) {
    const chave = String(email || '').trim().toLowerCase().slice(0, 254);
    const t = tentativas.get(chave);
    if (t?.bloqueadoAte > Date.now()) {
      throw new ErroUso(`Muitas tentativas erradas. Tente de novo em ${Math.ceil((t.bloqueadoAte - Date.now()) / 60000)} minuto(s).`, 429);
    }
    const [u] = emailValido(chave) ? await repo.buscar('usuarios', { email: chave }) : [];
    let ok = false;
    try { ok = Boolean(u) && u.ativo !== false && u.aprovacao !== 'recusado' && (await conferirSenha(String(senha || '').slice(0, 128), u.senha_hash)); } catch { ok = false; }
    if (ok && u.aprovacao === 'pendente') {
      tentativas.delete(chave);
      throw new ErroUso('Seu cadastro está aguardando a aprovação do administrador.', 403);
    }
    if (!ok) {
      const n = (t?.n || 0) + 1;
      tentativas.set(chave, { n, bloqueadoAte: n >= LIMITE_TENTATIVAS ? Date.now() + BLOQUEIO_MS : 0 });
      throw new ErroUso('E-mail ou senha inválidos.', 401); // mesma mensagem para e-mail inexistente, senha errada ou usuário desativado
    }
    tentativas.delete(chave);
    const token = randomBytes(32).toString('hex');
    await repo.inserir('sessoes', { token, usuario_id: u.id, expira_em: new Date(Date.now() + 12 * 3600 * 1000).toISOString() });
    await repo.atualizar('usuarios', u.id, { ultimo_acesso: new Date().toISOString() });
    return { token, usuario: publico(u) };
  }
  async function usuarioDoToken(token) {
    if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
    const [s] = await repo.buscar('sessoes', { token });
    if (!s || new Date(s.expira_em) < new Date()) return null;
    const u = await repo.obter('usuarios', s.usuario_id);
    return u && u.ativo !== false && (u.aprovacao || 'aprovado') === 'aprovado' ? publico(u) : null; // desativado ou não aprovado: sem sessão
  }
  async function sair(token) {
    if (token) await repo.remover('sessoes', { token });
    return { ok: true };
  }
  async function trocarMinhaSenha(usuario, { atual, nova }) {
    const u = await repo.obter('usuarios', usuario.id);
    let ok = false;
    try { ok = await conferirSenha(String(atual || ''), u.senha_hash); } catch { ok = false; }
    if (!ok) throw new ErroUso('A senha atual não confere.', 400);
    if (String(atual) === String(nova)) throw new ErroUso('A nova senha precisa ser diferente da atual.');
    validarSenhaNova(nova, u.email);
    await repo.atualizar('usuarios', u.id, { senha_hash: await hashSenha(String(nova)), trocar_senha: false });
    return publico({ ...u, trocar_senha: false });
  }

  // ---- pedidos públicos (tela de login): limite por endereço de rede e por e-mail, contra robôs e excesso de pedidos
  const limites = new Map();
  function limitar(chave, maximo, janelaMs) {
    const agora = Date.now();
    const lista = (limites.get(chave) || []).filter((t) => agora - t < janelaMs);
    if (lista.length >= maximo) throw new ErroUso('Muitos pedidos seguidos. Tente de novo mais tarde.', 429);
    lista.push(agora); limites.set(chave, lista);
  }
  // Autocadastro: entra como LICITANTE e só acessa depois que um administrador aprovar.
  // Avisos por e-mail: nunca derrubam a operação (se o e-mail falhar, fica registrado no terminal).
  const emailAtivo = () => Boolean(email?.ativo);
  function avisar(para, assunto, texto) {
    if (!emailAtivo()) { console.log(`[e-mail] não enviado (e-mail não configurado): "${assunto}"`); return; }
    if (!para) { console.warn(`[e-mail] não enviado: "${assunto}" não tem destinatário (confira EMAIL_AVISOS_ADMIN no .env)`); return; }
    email.enviar({ para, assunto, texto })
      .then(() => console.log(`[e-mail] enviado para ${para}: "${assunto}" (aceito pelo servidor de e-mail)`))
      .catch((erro) => console.warn(`[e-mail] falhou para ${para} ("${assunto}"): ${erro.message}`));
  }
  const RODAPE = '\n\n—\nSP Águas · Análise de Propostas\nMensagem automática: não responda este e-mail.';
  // Filtros de e-mail (Microsoft 365) desconfiam de links para "localhost": nos avisos, só põe link
  // quando o sistema tiver um endereço de verdade (APP_URL_PUBLICA de um servidor).
  const enderecoLocal = () => /\/\/(localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(String(config.urlPublica || ''));
  const ondeAbrir = (caminho, sem, com) => (enderecoLocal() ? sem : `${com}\n${config.urlPublica}${caminho}`);

  // (o e-mail digitado chama "emailInformado" para não confundir com o serviço de envio "email")
  async function cadastrarSe({ nome, email: emailInformado, senha }, ip = '') {
    limitar(`cadastro:${ip}`, 5, 60 * 60 * 1000);
    const e = String(emailInformado || '').trim().toLowerCase();
    if (!String(nome || '').trim()) throw new ErroUso('Informe o seu nome.');
    if (!emailValido(e)) throw new ErroUso('E-mail inválido.');
    validarSenhaNova(senha, e);
    const mensagem = 'Cadastro enviado. Você poderá entrar assim que um administrador aprovar o seu acesso.';
    if ((await repo.buscar('usuarios', { email: e })).length) return { ok: true, mensagem }; // não revela que o e-mail já existe
    await repo.inserir('usuarios', { email: e, nome: String(nome).trim().slice(0, 120), senha_hash: await hashSenha(String(senha)),
      perfil: 'licitante', ativo: true, trocar_senha: false, aprovacao: 'pendente' });
    avisar(config.emailAvisosAdmin, 'Novo cadastro aguardando aprovação',
      `${String(nome).trim()} (${e}) pediu acesso ao sistema de Análise de Propostas.\n\nPara aprovar ou recusar, ${ondeAbrir('/#/usuarios', 'abra o sistema de Análise de Propostas e vá ao menu Usuários.', 'abra o menu Usuários:')}${RODAPE}`);
    return { ok: true, mensagem };
  }
  // "Esqueci a senha": registra o pedido para o administrador. Resposta igual exista ou não o e-mail.
  async function esqueciSenha({ email: emailInformado }, ip = '') {
    limitar(`esqueci:${ip}`, 5, 15 * 60 * 1000);
    const e = String(emailInformado || '').trim().toLowerCase();
    const mensagem = emailAtivo()
      ? 'Se o e-mail estiver cadastrado, você vai receber um link para criar uma nova senha. Confira também a caixa de spam.'
      : 'Se o e-mail estiver cadastrado, o administrador recebeu o seu pedido e vai entregar uma senha temporária.';
    if (!emailValido(e)) return { ok: true, mensagem };
    limitar(`esqueci-email:${e}`, 3, 60 * 60 * 1000);
    const [u] = await repo.buscar('usuarios', { email: e });
    if (!u || u.ativo === false || (u.aprovacao || 'aprovado') !== 'aprovado') return { ok: true, mensagem };
    if (emailAtivo()) {
      const codigo = randomBytes(32).toString('hex');
      await repo.inserir('tokens_senha', { usuario_id: u.id, token_hash: createHash('sha256').update(codigo).digest('hex'),
        expira_em: new Date(Date.now() + 30 * 60 * 1000).toISOString(), usado: false });
      try {
        await email.enviar({ para: u.email, assunto: 'Criar uma nova senha',
          texto: `Olá, ${u.nome.split(' ')[0]}.\n\nRecebemos um pedido para criar uma nova senha no sistema de Análise de Propostas.\nPara continuar, abra o link abaixo (vale por 30 minutos e só pode ser usado uma vez):\n\n${config.urlPublica}/#/redefinir/${codigo}\n\nSe não foi você, ignore este e-mail: a sua senha atual continua valendo.${RODAPE}` });
        return { ok: true, mensagem };
      } catch (erro) {
        console.warn(`[e-mail] não foi possível enviar o link de nova senha: ${erro.message} — o pedido vai para o administrador.`);
      }
    }
    const abertos = (await repo.buscar('pedidos_senha', { usuario_id: u.id })).filter((p) => !p.atendido);
    if (!abertos.length) await repo.inserir('pedidos_senha', { usuario_id: u.id, atendido: false });
    return { ok: true, mensagem };
  }
  // Criar a nova senha pelo link do e-mail (uso único, expira em 30 minutos).
  async function redefinirComLink({ token, nova }, ip = '') {
    limitar(`link:${ip}`, 10, 15 * 60 * 1000);
    const invalido = () => new ErroUso('Link inválido ou expirado. Peça um novo em "Esqueceu a senha?".', 400);
    if (!/^[0-9a-f]{64}$/.test(String(token || ''))) throw invalido();
    const [t] = await repo.buscar('tokens_senha', { token_hash: createHash('sha256').update(String(token)).digest('hex') });
    if (!t || t.usado || new Date(t.expira_em) < new Date()) throw invalido();
    const u = await repo.obter('usuarios', t.usuario_id);
    if (!u || u.ativo === false || (u.aprovacao || 'aprovado') !== 'aprovado') throw invalido();
    validarSenhaNova(nova, u.email);
    await repo.atualizar('usuarios', u.id, { senha_hash: await hashSenha(String(nova)), trocar_senha: false });
    for (const x of await repo.buscar('tokens_senha', { usuario_id: u.id })) await repo.atualizar('tokens_senha', x.id, { usado: true });
    for (const p of (await repo.buscar('pedidos_senha', { usuario_id: u.id })).filter((x) => !x.atendido)) await repo.atualizar('pedidos_senha', p.id, { atendido: true });
    await repo.remover('sessoes', { usuario_id: u.id }); // derruba sessões antigas
    tentativas.delete(u.email);
    return { ok: true, mensagem: 'Senha criada. Já pode entrar com a nova senha.' };
  }
  // Situação do e-mail e envio de teste (tela Usuários)
  function situacaoEmail() {
    const s = email?.situacao ? email.situacao() : { ativo: false, ultimos: [] };
    return { ...s, avisos_para: config.emailAvisosAdmin || null };
  }
  async function testarEmail(para) {
    if (!emailAtivo()) throw new ErroUso('O e-mail não está configurado. Rode o configurar-email.ps1 na pasta do projeto.');
    const destino = String(para || config.emailAvisosAdmin || '').trim();
    if (!emailValido(destino.toLowerCase())) throw new ErroUso('Informe um e-mail válido para o teste.');
    try {
      await email.enviar({ para: destino, assunto: 'Teste de e-mail – Análise de Propostas',
        texto: `Este é um teste do envio de e-mails do sistema de Análise de Propostas.\n\nSe você recebeu, os avisos de cadastro e de aprovação também vão chegar.${RODAPE}` });
    } catch (erro) {
      throw new ErroUso(`O envio falhou: ${situacaoEmail().ultimos[0]?.erro || erro.message}`, 502);
    }
    return { ok: true, mensagem: `E-mail de teste enviado para ${destino}. Confira a caixa de entrada e o spam.` };
  }

  async function pendencias() {
    const [usuarios, pedidos] = await Promise.all([repo.buscar('usuarios'), repo.buscar('pedidos_senha')]);
    const porId = Object.fromEntries(usuarios.map((u) => [u.id, u]));
    const abertos = pedidos.filter((p) => !p.atendido && porId[p.usuario_id]);
    return {
      cadastros: usuarios.filter((u) => u.aprovacao === 'pendente').map(publico),
      pedidos_senha: abertos.map((p) => ({ id: p.id, pedido_em: p.criado_em, usuario: publico(porId[p.usuario_id]) })),
      total: usuarios.filter((u) => u.aprovacao === 'pendente').length + abertos.length,
    };
  }
  async function decidirCadastro(id, aprovar) {
    const u = await repo.obter('usuarios', id);
    if (!u || u.aprovacao !== 'pendente') throw new ErroUso('Cadastro pendente não encontrado.', 404);
    // Aprovado sempre como licitante; promover a administrador é uma ação separada, na tabela.
    const atualizado = await repo.atualizar('usuarios', id, { aprovacao: aprovar ? 'aprovado' : 'recusado', perfil: 'licitante', ativo: Boolean(aprovar) });
    if (aprovar) {
      avisar(u.email, 'Seu acesso foi aprovado',
        `Olá, ${u.nome.split(' ')[0]}.\n\nO seu acesso ao sistema de Análise de Propostas foi aprovado. Entre com o e-mail e a senha que você cadastrou${enderecoLocal() ? ', no endereço do sistema que a equipe de GTI informou.' : `:\n${config.urlPublica}`}${RODAPE}`);
    }
    return publico(atualizado);
  }

  // ---- gestão de usuários (só administrador)
  async function listarUsuarios() {
    const pregoes = await repo.buscar('pregoes');
    return (await repo.buscar('usuarios', {}, { ordem: 'criado_em' })).filter((u) => (u.aprovacao || 'aprovado') === 'aprovado')
      .map((u) => ({ ...publico(u), pregoes_criados: pregoes.filter((p) => p.criado_por === u.id).length }));
  }
  async function criarUsuario({ email, nome, perfil = 'licitante' }) {
    const e = String(email || '').trim().toLowerCase();
    if (!String(nome || '').trim()) throw new ErroUso('Informe o nome.');
    if (!emailValido(e)) throw new ErroUso('E-mail inválido.');
    if (!PERFIS[perfil]) throw new ErroUso('Perfil inválido.');
    if ((await repo.buscar('usuarios', { email: e })).length) throw new ErroUso('Já existe um usuário com esse e-mail.');
    const temporaria = senhaTemporaria();
    const u = await repo.inserir('usuarios', { email: e, nome: String(nome).trim().slice(0, 120), senha_hash: await hashSenha(temporaria), perfil, ativo: true, trocar_senha: true });
    return { usuario: publico(u), senha_temporaria: temporaria }; // mostrada uma única vez ao administrador
  }
  async function adminsAtivos() {
    return (await repo.buscar('usuarios', { perfil: 'admin' })).filter((u) => u.ativo !== false);
  }
  async function atualizarUsuario(id, patch, admin) {
    const u = await repo.obter('usuarios', id);
    if (!u) throw new ErroUso('Usuário não encontrado.', 404);
    const limpo = {};
    if ('nome' in patch) { if (!String(patch.nome || '').trim()) throw new ErroUso('Informe o nome.'); limpo.nome = String(patch.nome).trim().slice(0, 120); }
    if ('perfil' in patch) { if (!PERFIS[patch.perfil]) throw new ErroUso('Perfil inválido.'); limpo.perfil = patch.perfil; }
    if ('ativo' in patch) limpo.ativo = Boolean(patch.ativo);
    const deixaDeSerAdmin = u.perfil === 'admin' && ((limpo.perfil && limpo.perfil !== 'admin') || limpo.ativo === false);
    if (deixaDeSerAdmin && u.id === admin.id) throw new ErroUso('Você não pode desativar nem tirar o seu próprio acesso de administrador.');
    if (deixaDeSerAdmin && (await adminsAtivos()).length <= 1) throw new ErroUso('O sistema precisa de pelo menos um administrador ativo.');
    const atualizado = await repo.atualizar('usuarios', id, limpo);
    if (limpo.ativo === false) await repo.remover('sessoes', { usuario_id: id }); // derruba as sessões abertas
    return publico(atualizado);
  }
  // Exclusão definitiva de um usuário. Os pregões que ele criou passam para o administrador que excluiu
  // (nada se perde); sessões, pedidos e links de senha são apagados junto.
  async function excluirUsuario(id, admin) {
    const u = await repo.obter('usuarios', id);
    if (!u) throw new ErroUso('Usuário não encontrado.', 404);
    if (u.id === admin.id) throw new ErroUso('Você não pode excluir a sua própria conta.');
    if (u.perfil === 'admin' && u.ativo !== false && (await adminsAtivos()).length <= 1) throw new ErroUso('O sistema precisa de pelo menos um administrador ativo.');
    const seus = await repo.buscar('pregoes', { criado_por: id });
    for (const p of seus) await repo.atualizar('pregoes', p.id, { criado_por: admin.id });
    for (const t of ['sessoes', 'pedidos_senha', 'tokens_senha']) await repo.remover(t, { usuario_id: id });
    await repo.remover('usuarios', { id });
    return { ok: true, email: u.email, nome: u.nome, pregoes_transferidos: seus.length };
  }

  async function redefinirSenha(id) {
    const u = await repo.obter('usuarios', id);
    if (!u) throw new ErroUso('Usuário não encontrado.', 404);
    const temporaria = senhaTemporaria();
    await repo.atualizar('usuarios', id, { senha_hash: await hashSenha(temporaria), trocar_senha: true });
    await repo.remover('sessoes', { usuario_id: id });
    for (const p of (await repo.buscar('pedidos_senha', { usuario_id: id })).filter((x) => !x.atendido)) await repo.atualizar('pedidos_senha', p.id, { atendido: true });
    return { usuario: publico(u), senha_temporaria: temporaria };
  }

  // ---- acesso aos dados: todos os usuários (equipe e administradores) veem e trabalham em todas as licitações.
  // Excluir a licitação continua restrito a quem a criou ou a um administrador.
  const ehAdmin = (usuario) => usuario?.perfil === 'admin';
  async function exigirPregao(usuario, pregaoId, { dono = false } = {}) {
    const pregao = await repo.obter('pregoes', pregaoId);
    if (!pregao) throw new ErroUso('Licitação não encontrada.', 404);
    if (dono && !ehAdmin(usuario) && pregao.criado_por !== usuario?.id) {
      const erro = new ErroUso('Só quem criou a licitação ou um administrador pode excluí-la.', 403);
      erro.indevido = true; // vai para o monitor de segurança
      erro.detalhe = 'Tentou excluir uma licitação criada por outra pessoa';
      throw erro;
    }
    return pregao;
  }
  async function exigirRegistro(usuario, tabela, id) {
    const reg = await repo.obter(tabela, id);
    if (!reg) throw new ErroUso('Registro não encontrado.', 404);
    await exigirPregao(usuario, reg.pregao_id);
    return reg;
  }
  async function listarPregoesDo(usuario) {
    const todos = await repo.buscar('pregoes', {}, { ordem: 'criado_em' });
    const nomes = Object.fromEntries((await repo.buscar('usuarios')).map((u) => [u.id, u.nome]));
    return todos.map((p) => ({ ...p, criado_por_nome: nomes[p.criado_por] ?? null, pode_excluir: ehAdmin(usuario) || p.criado_por === usuario?.id }));
  }

  // ---------------------------------------------------------------- pregões e documentos
  // ------------------------------------------------------------------ histórico do pregão
  // Quem fez o quê e quando. Nunca atrapalha a ação: se gravar falhar, só registra no terminal.
  async function anotar(pregaoId, acao, descricao, detalhes = null) {
    if (!pregaoId) return;
    const u = usuarioAtual();
    try {
      await repo.inserir('historico', { pregao_id: pregaoId, usuario_id: u?.id ?? null, usuario_nome: u?.nome ?? 'Sistema', acao, descricao: String(descricao).slice(0, 500), detalhes });
    } catch (erro) { console.warn(`[histórico] não gravou "${acao}": ${erro.message}`); }
  }
  async function historicoDoPregao(pregaoId) {
    const lista = await repo.buscar('historico', { pregao_id: pregaoId });
    // Mais recente primeiro; no empate (mesmo milissegundo), a gravada por último vem antes.
    return [...lista].reverse().sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em))).slice(0, 1000);
  }
  const nomeEmpresa = async (fornecedorId) => { const f = fornecedorId && await repo.obter('fornecedores', fornecedorId); return f?.razao_social || f?.cnpj || 'empresa'; };

  // Modalidade e forma: escolhidas na criação ou deixadas em branco para o sistema ler do título do edital.
  function conferirModalidade({ modalidade, forma }) {
    if (!modalidadeValida(modalidade)) throw new ErroUso(`Modalidade inválida. Use: ${Object.keys(MODALIDADES).join(', ')}.`);
    if (!formaValida(forma)) throw new ErroUso(`Forma inválida. Use: ${Object.keys(FORMAS).join(', ')}.`);
    return { modalidade: modalidade || null, forma: forma || null };
  }
  async function criarPregao({ nome, modalidade, forma }, usuario) {
    if (!nome?.trim()) throw new ErroUso('Informe o nome da licitação.');
    const m = conferirModalidade({ modalidade, forma });
    const p = await repo.inserir('pregoes', { nome: nome.trim(), ...m, status: 'rascunho', criado_por: usuario?.id ?? null, atualizado_em: new Date().toISOString() });
    await anotar(p.id, 'pregao_criado', `Licitação "${p.nome}" criada${m.modalidade ? ` (${nomeModalidade(p)})` : ''}.`);
    return p;
  }

  // Corrige os dados de identificação da licitação (nome, modalidade, forma, número e processo).
  const CAMPOS_EDITAVEIS = { nome: 'Nome', modalidade: 'Modalidade', forma: 'Forma', numero: 'Número', processo: 'Processo SEI' };
  async function editarLicitacao(pregaoId, dados = {}) {
    const atual = await repo.obter('pregoes', pregaoId);
    if (!atual) throw new ErroUso('Licitação não encontrada.', 404);
    const mudar = {};
    for (const campo of Object.keys(CAMPOS_EDITAVEIS)) {
      if (dados[campo] === undefined) continue;
      const v = typeof dados[campo] === 'string' ? dados[campo].trim() : dados[campo];
      mudar[campo] = v === '' ? null : v;
    }
    if ('nome' in mudar && !mudar.nome) throw new ErroUso('Informe o nome da licitação.');
    if ('numero' in mudar && mudar.numero && String(mudar.numero).length > 40) throw new ErroUso('Número muito longo.');
    if ('processo' in mudar && mudar.processo && String(mudar.processo).length > 60) throw new ErroUso('Número do processo muito longo.');
    conferirModalidade({ modalidade: mudar.modalidade, forma: mudar.forma });
    const trocas = Object.entries(mudar).filter(([c, v]) => (atual[c] ?? null) !== v);
    if (!trocas.length) return atual;
    const salvo = await repo.atualizar('pregoes', pregaoId, { ...Object.fromEntries(trocas), atualizado_em: new Date().toISOString() });
    const mostrar = (c, v) => (v == null ? 'em branco' : c === 'modalidade' ? MODALIDADES[v]?.nome : c === 'forma' ? FORMAS[v] : `"${v}"`);
    await anotar(pregaoId, 'licitacao_editada', `Dados da licitação alterados: ${trocas.map(([c, v]) => `${CAMPOS_EDITAVEIS[c]} ${mostrar(c, atual[c] ?? null)} → ${mostrar(c, v)}`).join('; ')}.`,
      { antes: Object.fromEntries(trocas.map(([c]) => [c, atual[c] ?? null])), depois: Object.fromEntries(trocas) });
    return salvo;
  }

  async function salvarArquivo(pregaoId, arquivo) {
    const bytes = Buffer.from(await arquivo.arrayBuffer());
    if (!bytes.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new ErroUso(`"${arquivo.name}" não é um PDF.`);
    if (bytes.length > config.maxPdfMb * 1024 * 1024) throw new ErroUso(`"${arquivo.name}" passa de ${config.maxPdfMb} MB.`);
    const hash = createHash('sha256').update(bytes).digest('hex');
    const pasta = path.join(config.uploadDir, pregaoId);
    await mkdir(pasta, { recursive: true });
    const caminho = path.join(pasta, `${hash}.pdf`);
    await writeFile(caminho, bytes);
    return { hash, caminho, nome: arquivo.name };
  }

  // ------------------------------------------------------------------ fase preparatória (edital, TR, anexos)
  const PAPEIS_BASE = ['edital', 'tr', 'anexo'];
  const TAREFAS_PREPARATORIAS = ['analisar_documento', 'e3_lote', 'e3b_capitulo'];
  const TAREFAS_DA_ANALISE = ['analisar_item_proposta', 'analisar_habilitacao', 'pesquisar_externo'];
  const CAMPOS_DO_EDITAL = { modalidade: 'modalidade', forma: 'forma', numero: 'numero', processo: 'processo', uasg: 'uasg', orgao: 'orgao', criterio: 'criterio_julgamento', valor_total: 'valor_total', validade_minima_dias: 'validade_minima_proposta_dias' };

  // Recomeça a fase preparatória do zero: tira os documentos indicados, apaga tudo o que foi extraído dos
  // documentos (itens, linhas do TR, requisitos, conflitos, critério de julgamento e os resultados das propostas,
  // que dependem dos requisitos) e lê de novo todos os documentos que ficaram. As propostas enviadas continuam.
  async function reiniciarFasePreparatoria(pregaoId, { remover = [], novo = null } = {}) {
    const pregao = await repo.obter('pregoes', pregaoId);
    // Leitura e extração em andamento (e a análise das propostas, que usa os requisitos que vão ser apagados)
    // são interrompidas na hora. As tarefas da fase preparatória saem da lista: eram de documentos que mudaram.
    await orquestrador.cancelar?.(pregaoId, { tipos: [...TAREFAS_PREPARATORIAS, ...TAREFAS_DA_ANALISE] });
    for (const t of await repo.buscar('tarefas', { pregao_id: pregaoId })) {
      if (TAREFAS_PREPARATORIAS.includes(t.tipo)) await repo.remover('tarefas', { id: t.id });
    }
    // Dados do pregão preenchidos automaticamente pelo edital excluído saem também (o que foi digitado fica).
    const limpar = {};
    for (const d of remover.filter((x) => x.papel === 'edital')) {
      const m = d.analise?.metadados || {};
      for (const [campo, chave] of Object.entries(CAMPOS_DO_EDITAL)) {
        if (m[chave] != null && pregao?.[campo] != null && String(pregao[campo]) === String(m[chave])) limpar[campo] = null;
      }
    }
    await repo.atualizar('pregoes', pregaoId, { ...limpar, julgamento_fonte: null, atualizado_em: new Date().toISOString() });
    for (const tabela of ['avaliacoes', 'depara', 'requisitos', 'linhas_esqueleto', 'conflitos', 'itens', 'partes_documento']) {
      await repo.remover(tabela, { pregao_id: pregaoId });
    }
    for (const d of remover) await repo.remover('documentos', { id: d.id });
    if (novo) await repo.inserir('documentos', novo);
    const ficaram = (await repo.buscar('documentos', { pregao_id: pregaoId })).filter((d) => PAPEIS_BASE.includes(d.papel));
    // Edital e TR primeiro (os anexos usam a tabela de itens deles).
    ficaram.sort((a, b) => PAPEIS_BASE.indexOf(a.papel) - PAPEIS_BASE.indexOf(b.papel));
    for (const d of ficaram) {
      await repo.atualizar('documentos', d.id, { status: 'recebido', analise: null, paginas: null });
      await orquestrador.agendar(pregaoId, 'analisar_documento', d.id, { documento_id: d.id, titulo: `${novo && d.id === novo.id ? 'Leitura' : 'Nova leitura'} · ${d.nome_arquivo}` });
    }
    return ficaram;
  }

  async function enviarDocumento(pregaoId, papel, arquivo) {
    if (!PAPEIS_BASE.includes(papel)) throw new ErroUso('Papel do documento inválido (edital, tr ou anexo).');
    if (!(await repo.obter('pregoes', pregaoId))) throw new ErroUso('Licitação não encontrada.', 404);
    const a = await salvarArquivo(pregaoId, arquivo);
    // O mesmo PDF enviado de novo (mesmo conteúdo e papel) não duplica: o documento é lido outra vez.
    // Serve para aproveitar melhorias da leitura (ex.: anexos de especificação) sem apagar o pregão.
    const mesmo = (await repo.buscar('documentos', { pregao_id: pregaoId, papel, hash: a.hash }))[0];
    if (mesmo) {
      const doc = await repo.atualizar('documentos', mesmo.id, { status: 'recebido', nome_arquivo: a.nome });
      await orquestrador.agendar(pregaoId, 'analisar_documento', doc.id, { documento_id: doc.id, titulo: `Nova leitura · ${a.nome}` });
      await anotar(pregaoId, 'documento_relido', `Mesmo PDF enviado de novo (${papel}): "${a.nome}" lido outra vez.`);
      return doc;
    }
    // O pregão tem um edital e um TR. Outro PDF de edital/TR entra NO LUGAR do anterior (documento errado)
    // e a fase preparatória recomeça do zero com o documento novo.
    const anteriores = papel === 'anexo' ? [] : await repo.buscar('documentos', { pregao_id: pregaoId, papel });
    const novo = { id: randomUUID(), pregao_id: pregaoId, papel, publico: true, nome_arquivo: a.nome, hash: a.hash, caminho: a.caminho, status: 'recebido' };
    if (anteriores.length) {
      await reiniciarFasePreparatoria(pregaoId, { remover: anteriores, novo });
      await anotar(pregaoId, 'documento_substituido', `${papel === 'tr' ? 'Termo de referência' : 'Edital'} substituído: "${anteriores.map((d) => d.nome_arquivo).join('", "')}" → "${a.nome}". A fase preparatória recomeçou.`);
      return { ...novo, substituiu: anteriores.map((d) => d.nome_arquivo) };
    }
    const doc = await repo.inserir('documentos', novo);
    await orquestrador.agendar(pregaoId, 'analisar_documento', doc.id, { documento_id: doc.id, titulo: `Leitura · ${a.nome}` });
    await anotar(pregaoId, 'documento_enviado', `${papel === 'tr' ? 'Termo de referência' : papel === 'edital' ? 'Edital' : 'Anexo'} enviado: "${a.nome}".`);
    return doc;
  }

  // ------------------------------------------------------------------ evidência no PDF
  async function documentoDoPregao(documentoId) {
    const doc = await repo.obter('documentos', documentoId);
    if (!doc) throw new ErroUso('Documento não encontrado.', 404);
    try { return { doc, pdf: await lerArquivo(doc.caminho) }; } catch { throw new ErroUso('O arquivo deste documento não foi encontrado no servidor.', 404); }
  }
  // PNG da página com o trecho pintado de amarelo (desenhado pelo pdf-worker).
  async function paginaEvidencia(documentoId, { pagina, trecho } = {}) {
    if (!pdfWorker?.paginaDestacada) throw new ErroUso('O leitor de PDF não está disponível.', 503);
    const { pdf } = await documentoDoPregao(documentoId);
    const r = await pdfWorker.paginaDestacada(pdf, Number(pagina) || 1, trecho || '');
    return {
      __arquivo: r.png, tipo: 'image/png', nome: `pagina-${r.pagina}.png`, inline: true,
      cabecalhos: { 'X-Encontrado': r.encontrado ? '1' : '0', 'X-Pagina': String(r.pagina), 'X-Total-Paginas': String(r.total), ...(r.destaque ? { 'X-Destaque': r.destaque } : {}), 'Cache-Control': 'private, max-age=300' },
    };
  }
  async function arquivoDocumento(documentoId) {
    const { doc, pdf } = await documentoDoPregao(documentoId);
    return { __arquivo: pdf, tipo: 'application/pdf', nome: doc.nome_arquivo || 'documento.pdf', inline: true };
  }

  // Excluir edital, TR ou anexo enviado por engano: a fase preparatória recomeça com os documentos que sobraram.
  async function excluirDocumento(documentoId) {
    const doc = await repo.obter('documentos', documentoId);
    if (!doc || !PAPEIS_BASE.includes(doc.papel)) throw new ErroUso('Documento não encontrado.', 404);
    const ficaram = await reiniciarFasePreparatoria(doc.pregao_id, { remover: [doc] });
    await anotar(doc.pregao_id, 'documento_excluido', `Documento excluído: "${doc.nome_arquivo}" (${doc.papel}). A fase preparatória recomeçou.`);
    return { excluido: doc.nome_arquivo, relidos: ficaram.length };
  }

  // Itens que a empresa disputa, marcados no envio (Etapa 03). Grupo entra sempre inteiro: marcar um item de um grupo
  // marca todos. Devolve a lista em ordem, ou null quando nada foi marcado (= todos os itens encontrados na proposta).
  function expandirDisputados(entrada, itens) {
    let lista = entrada;
    if (typeof lista === 'string') { try { lista = JSON.parse(lista); } catch { lista = lista.split(','); } }
    if (!Array.isArray(lista)) return undefined; // não informado: mantém o que já estava
    const numeros = lista.map((n) => normalizarNumeroItem(String(n).trim(), itens) || String(n).trim()).filter(Boolean);
    if (!numeros.length) return null;
    const existentes = new Set(itens.map((i) => i.numero));
    const desconhecidos = numeros.filter((n) => !existentes.has(n));
    if (desconhecidos.length) throw new ErroUso(`Item(ns) ${desconhecidos.join(', ')} não existe(m) nesta licitação.`);
    const loteDe = Object.fromEntries(itens.map((i) => [i.numero, i.lote ? String(i.lote) : null]));
    const saida = new Set();
    for (const n of numeros) {
      saida.add(n);
      if (loteDe[n]) for (const i of itens) if (loteDe[i.numero] === loteDe[n]) saida.add(i.numero);
    }
    return [...saida].sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
  }
  // Conjunto dos itens disputados pela empresa (proposta principal), ou null = todos os encontrados.
  const disputadosDe = (principal) => (Array.isArray(principal?.itens_disputados) && principal.itens_disputados.length ? new Set(principal.itens_disputados.map(String)) : null);

  // Envio de PDF de proposta. Se a empresa (CNPJ) já mandou documento neste pregão, quem envia diz se o novo PDF
  //  - modo "complementar": soma aos anteriores (prospecto, catálogo, ficha técnica...), ou
  //  - modo "substituir" + substitui_id: entra no lugar de um documento já enviado (proposta corrigida, por exemplo).
  async function enviarProposta(pregaoId, { cnpj, razao_social, modo, substitui_id: substituiId, itens_disputados: disputadosInformados }, arquivo) {
    const cnpjLimpo = String(cnpj || '').replace(/\W/g, '').toUpperCase();
    if (cnpjLimpo.length !== 14) throw new ErroUso('Informe o CNPJ da empresa (14 caracteres).');
    if (!(await repo.obter('pregoes', pregaoId))) throw new ErroUso('Licitação não encontrada.', 404);
    const jaCadastrado = (await repo.buscar('fornecedores', { cnpj: cnpjLimpo }))[0];
    const fornecedor = await repo.upsert('fornecedores', ['cnpj'], { cnpj: cnpjLimpo, razao_social: razao_social?.trim() || jaCadastrado?.razao_social || null });
    const daEmpresa = (await repo.buscar('propostas', { pregao_id: pregaoId, fornecedor_id: fornecedor.id }));
    if (daEmpresa.length && !['complementar', 'substituir'].includes(modo)) {
      throw new ErroUso('Esta empresa já enviou documento nesta licitação. Informe se o novo PDF complementa os anteriores ou substitui um deles.', 409);
    }
    const disputados = expandirDisputados(disputadosInformados, await repo.buscar('itens', { pregao_id: pregaoId }));
    let alvo = null;
    if (daEmpresa.length && modo === 'substituir') {
      alvo = daEmpresa.find((p) => p.id === substituiId);
      if (!alvo) throw new ErroUso('Escolha qual documento o novo PDF substitui.');
    }
    // Documentos antigos da empresa que ainda estavam soltos passam a ser um grupo só, com uma principal.
    let principal = daEmpresa.length ? escolherPrincipal(daEmpresa) : null;
    for (const p of daEmpresa) {
      if (p.id !== principal.id && p.principal_id !== principal.id) await repo.atualizar('propostas', p.id, { principal_id: principal.id });
    }

    const a = await salvarArquivo(pregaoId, arquivo);
    // Proposta NÃO é documento público: a trava de dados impede que vá para a IA gratuita.
    const doc = await repo.inserir('documentos', { pregao_id: pregaoId, papel: 'proposta', publico: false, nome_arquivo: a.nome, hash: a.hash, caminho: a.caminho, status: 'recebido' });
    const substituiPrincipal = alvo && alvo.id === principal.id;
    const proposta = await repo.inserir('propostas', {
      pregao_id: pregaoId, fornecedor_id: fornecedor.id, documento_id: doc.id, status: 'recebida',
      principal_id: principal && !substituiPrincipal ? principal.id : null,
      ...(!principal && disputados !== undefined ? { itens_disputados: disputados } : {}),
    });
    if (alvo) {
      if (substituiPrincipal) {
        // Os complementos passam a apontar para o documento novo antes de o antigo sair.
        for (const p of daEmpresa) if (p.id !== alvo.id) await repo.atualizar('propostas', p.id, { principal_id: proposta.id });
        principal = proposta;
      }
      await repo.remover('tarefas', { pregao_id: pregaoId, chave: alvo.id, status: 'pendente' });
      await repo.remover('propostas', { id: alvo.id });
      if (alvo.documento_id) await repo.remover('documentos', { id: alvo.documento_id });
    }
    if (principal && disputados !== undefined) {
      // A seleção de itens é da empresa: fica na proposta principal (a substituta herda a anterior se nada vier marcado).
      await repo.atualizar('propostas', principal.id, { itens_disputados: disputados });
    } else if (substituiPrincipal && alvo.itens_disputados) {
      await repo.atualizar('propostas', proposta.id, { itens_disputados: alvo.itens_disputados });
    }
    if (principal) {
      // O conjunto de documentos mudou: os resultados antigos da empresa deixam de valer até a nova análise.
      const doGrupo = (await repo.buscar('propostas', { pregao_id: pregaoId, fornecedor_id: fornecedor.id })).map((p) => p.id);
      for (const id of doGrupo) for (const ip of await repo.buscar('itens_proposta', { proposta_id: id })) await repo.remover('avaliacoes', { item_proposta_id: ip.id });
    }
    const papelDoc = !principal ? 'Proposta' : alvo ? 'Substituição' : 'Complemento';
    await orquestrador.agendar(pregaoId, 'analisar_proposta', proposta.id, { proposta_id: proposta.id, titulo: `${papelDoc} · ${fornecedor.razao_social || fornecedor.cnpj} · ${a.nome}` });
    await anotar(pregaoId, 'proposta_enviada', `${papelDoc} de ${fornecedor.razao_social || fornecedor.cnpj}: "${a.nome}".`);
    return proposta;
  }

  // ------------------------------------------------------------------ excluir e editar proposta
  // Documentos da empresa neste pregão (principal + complementos).
  const documentosDaEmpresa = async (proposta) => repo.buscar('propostas', { pregao_id: proposta.pregao_id, fornecedor_id: proposta.fornecedor_id });

  async function limparResultadosDaEmpresa(proposta) {
    for (const p of await documentosDaEmpresa(proposta)) {
      for (const ip of await repo.buscar('itens_proposta', { proposta_id: p.id })) await repo.remover('avaliacoes', { item_proposta_id: ip.id });
    }
  }

  async function exigirSemProcessamento(propostas) {
    const ids = new Set(propostas.map((p) => p.id));
    for (const p of propostas) for (const ip of await repo.buscar('itens_proposta', { proposta_id: p.id })) ids.add(ip.id);
    const tarefas = await repo.buscar('tarefas', { pregao_id: propostas[0].pregao_id });
    if (tarefas.some((t) => t.status === 'executando' && ids.has(t.chave))) {
      throw new ErroUso('Esta proposta está sendo lida ou analisada agora. Aguarde terminar e tente de novo.', 409);
    }
    return { ids, tarefas };
  }

  // empresa = true: apaga todos os documentos da empresa no pregão. Senão, só este documento; se ele era o
  // principal, o complemento mais antigo assume o lugar (com os itens disputados).
  async function excluirProposta(propostaId, { empresa = false } = {}) {
    const proposta = await repo.obter('propostas', propostaId);
    if (!proposta) throw new ErroUso('Proposta não encontrada.', 404);
    const daEmpresa = await documentosDaEmpresa(proposta);
    const apagar = empresa ? daEmpresa : [proposta];
    const { ids, tarefas } = await exigirSemProcessamento(apagar);
    for (const t of tarefas) if (ids.has(t.chave) && t.status !== 'executando') await repo.remover('tarefas', { id: t.id });

    const restantes = daEmpresa.filter((p) => !apagar.some((a) => a.id === p.id));
    if (restantes.length) {
      // Sobrou documento da empresa: reorganiza o grupo e invalida os resultados (o conjunto mudou).
      const principalAtual = restantes.find((p) => p.id === (proposta.principal_id || proposta.id)) ? null : escolherPrincipal(restantes.map((p) => ({ ...p, principal_id: null })));
      if (principalAtual) {
        await repo.atualizar('propostas', principalAtual.id, { principal_id: null, ...(proposta.itens_disputados ? { itens_disputados: proposta.itens_disputados } : {}) });
        for (const p of restantes) if (p.id !== principalAtual.id) await repo.atualizar('propostas', p.id, { principal_id: principalAtual.id });
      }
      await limparResultadosDaEmpresa(restantes[0]);
    }
    for (const p of apagar) {
      // O banco já apaga em cascata; aqui também vale para o banco em memória.
      for (const ip of await repo.buscar('itens_proposta', { proposta_id: p.id })) {
        await repo.remover('avaliacoes', { item_proposta_id: ip.id });
        await repo.remover('depara', { item_proposta_id: ip.id });
        await repo.remover('especificacoes', { item_proposta_id: ip.id });
      }
      await repo.remover('itens_proposta', { proposta_id: p.id });
    }
    // Complementos primeiro (apontam para a principal).
    for (const p of [...apagar].sort((a, b) => Number(!a.principal_id) - Number(!b.principal_id))) {
      await repo.remover('propostas', { id: p.id });
      if (p.documento_id) await repo.remover('documentos', { id: p.documento_id });
    }
    await anotar(proposta.pregao_id, 'proposta_excluida', empresa
      ? `Proposta de ${await nomeEmpresa(proposta.fornecedor_id)} excluída (${apagar.length} documento(s)).`
      : `Documento da proposta de ${await nomeEmpresa(proposta.fornecedor_id)} excluído.`);
    return { excluidas: apagar.length, restantes: restantes.length };
  }

  const inteiroOuNulo = (v, campo) => {
    if (v === undefined) return undefined;
    if (v === null || v === '') return null;
    const n = Number(String(v).replace(',', '.'));
    if (!Number.isFinite(n) || n < 0) throw new ErroUso(`${campo}: informe um número válido.`);
    return Math.round(n);
  };
  const decimalOuNulo = (v, campo) => {
    if (v === undefined) return undefined;
    if (v === null || v === '') return null;
    const texto = String(v).trim().replace(/[R$\s]/g, '');
    const n = Number(texto.includes(',') ? texto.replace(/\./g, '').replace(',', '.') : texto);
    if (!Number.isFinite(n) || n < 0) throw new ErroUso(`${campo}: informe um valor válido.`);
    return n;
  };
  const textoOuNulo = (v) => (v === undefined ? undefined : (String(v ?? '').trim() || null));
  const semIndefinidos = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

  // Corrige o que a leitura trouxe errado ou o que foi digitado no envio, sem reenviar o PDF.
  // Dados da empresa (CNPJ, razão social, itens disputados) valem para todos os documentos dela.
  async function editarProposta(propostaId, dados = {}) {
    const proposta = await repo.obter('propostas', propostaId);
    if (!proposta) throw new ErroUso('Proposta não encontrada.', 404);
    const daEmpresa = await documentosDaEmpresa(proposta);
    await exigirSemProcessamento(daEmpresa);
    const principal = daEmpresa.find((p) => p.id === (proposta.principal_id || proposta.id)) || proposta;
    let invalidar = false;

    // Empresa
    const fornecedorAtual = await repo.obter('fornecedores', proposta.fornecedor_id);
    let fornecedorId = proposta.fornecedor_id;
    if (dados.cnpj !== undefined) {
      const cnpjLimpo = String(dados.cnpj || '').replace(/\W/g, '').toUpperCase();
      if (cnpjLimpo.length !== 14) throw new ErroUso('Informe o CNPJ da empresa (14 caracteres).');
      if (cnpjLimpo !== fornecedorAtual?.cnpj) {
        // O cadastro de fornecedores é compartilhado entre pregões: troca a proposta de empresa, sem mexer no cadastro antigo.
        const outra = (await repo.buscar('fornecedores', { cnpj: cnpjLimpo }))[0];
        if (outra && (await repo.buscar('propostas', { pregao_id: proposta.pregao_id, fornecedor_id: outra.id })).length) {
          throw new ErroUso('Já existe proposta desse CNPJ nesta licitação. Para juntar os documentos, envie este PDF como complemento daquela empresa.', 409);
        }
        const nova = outra || await repo.inserir('fornecedores', { cnpj: cnpjLimpo, razao_social: textoOuNulo(dados.razao_social) ?? fornecedorAtual?.razao_social ?? null });
        fornecedorId = nova.id;
        for (const p of daEmpresa) await repo.atualizar('propostas', p.id, { fornecedor_id: fornecedorId });
      }
    }
    const razao = textoOuNulo(dados.razao_social);
    if (razao !== undefined) await repo.atualizar('fornecedores', fornecedorId, { razao_social: razao });

    // Itens disputados e condições comerciais ficam na proposta principal.
    const itensPregao = await repo.buscar('itens', { pregao_id: proposta.pregao_id });
    const disputados = dados.itens_disputados === undefined ? undefined : expandirDisputados(dados.itens_disputados, itensPregao);
    if (disputados !== undefined && JSON.stringify(disputados ?? null) !== JSON.stringify(principal.itens_disputados ?? null)) invalidar = true;
    const camposPrincipal = semIndefinidos({
      itens_disputados: disputados,
      garantia_meses: inteiroOuNulo(dados.garantia_meses, 'Garantia'),
      prazo_entrega_dias: inteiroOuNulo(dados.prazo_entrega_dias, 'Prazo de entrega'),
      validade_dias: inteiroOuNulo(dados.validade_dias, 'Validade'),
    });
    if (Object.keys(camposPrincipal).length) await repo.atualizar('propostas', principal.id, camposPrincipal);

    // Itens ofertados (de qualquer documento da empresa)
    const doGrupo = new Set(daEmpresa.map((p) => p.id));
    for (const it of Array.isArray(dados.itens) ? dados.itens : []) {
      const ip = await repo.obter('itens_proposta', it.id);
      if (!ip || !doGrupo.has(ip.proposta_id)) throw new ErroUso('Item ofertado não pertence a esta proposta.');
      let itemNumero;
      if (it.item_numero !== undefined) {
        const bruto = String(it.item_numero ?? '').trim();
        if (!bruto) throw new ErroUso('Informe o número do item ofertado.');
        itemNumero = normalizarNumeroItem(bruto, itensPregao) || bruto;
        if (itensPregao.length && !itensPregao.some((i) => i.numero === itemNumero)) throw new ErroUso(`O item ${bruto} não existe nesta licitação.`);
        if (itemNumero !== ip.item_numero) invalidar = true;
      }
      const campos = semIndefinidos({
        item_numero: itemNumero, marca: textoOuNulo(it.marca), fabricante: textoOuNulo(it.fabricante), modelo: textoOuNulo(it.modelo),
        quantidade: decimalOuNulo(it.quantidade, `Quantidade do item ${ip.item_numero}`), valor_unitario: decimalOuNulo(it.valor_unitario, `Valor do item ${ip.item_numero}`),
      });
      if (Object.keys(campos).length) await repo.atualizar('itens_proposta', ip.id, campos);
    }
    // Mudou o que é analisado (itens disputados ou número de item): os resultados antigos deixam de valer.
    if (invalidar) await limparResultadosDaEmpresa(proposta);
    const mudou = Object.keys(dados).filter((k) => dados[k] !== undefined && k !== 'itens').concat(Array.isArray(dados.itens) && dados.itens.length ? ['itens ofertados'] : []);
    await anotar(proposta.pregao_id, 'proposta_editada', `Proposta de ${await nomeEmpresa(fornecedorId)} editada (${mudou.map((k) => k.replace(/_/g, ' ')).join(', ') || 'sem mudanças'})${invalidar ? '; resultados apagados para nova análise' : ''}.`);
    return { ok: true, resultados_apagados: invalidar };
  }

  // Pesquisa na internet sob demanda: linhas VERIFICAR EXTERNAMENTE da empresa (ou só as escolhidas).
  async function pesquisarNaWeb(propostaId, { avaliacao_ids: escolhidas } = {}) {
    if (!config.pesquisaWeb?.ativa) throw new ErroUso('A pesquisa na internet está desligada (PESQUISA_WEB_ATIVA=false no .env).');
    const proposta = await repo.obter('propostas', propostaId);
    if (!proposta) throw new ErroUso('Proposta não encontrada.', 404);
    const itens = [];
    for (const p of await documentosDaEmpresa(proposta)) itens.push(...await repo.buscar('itens_proposta', { proposta_id: p.id }));
    const porItem = Object.fromEntries(itens.map((i) => [i.id, i]));
    let alvo = [];
    for (const ip of itens) alvo.push(...await repo.buscar('avaliacoes', { item_proposta_id: ip.id }));
    if (Array.isArray(escolhidas) && escolhidas.length) alvo = alvo.filter((a) => escolhidas.includes(a.id));
    else alvo = alvo.filter((a) => a.status === 'VERIFICAR EXTERNAMENTE');
    if (!alvo.length) throw new ErroUso('Nenhuma linha "VERIFICAR EXTERNAMENTE" para pesquisar nesta proposta.');
    const forn = await repo.obter('fornecedores', proposta.fornecedor_id);
    for (const a of alvo) {
      const ip = porItem[a.item_proposta_id];
      const req = await repo.obter('requisitos', a.requisito_id);
      await orquestrador.agendar(proposta.pregao_id, 'pesquisar_externo', a.id, {
        avaliacao_id: a.id, titulo: `Pesquisa na internet · Item ${ip?.item_numero ?? '?'} · ${req?.codigo ?? ''} · ${forn?.razao_social || forn?.cnpj || 'fornecedor'}`,
      });
    }
    await anotar(proposta.pregao_id, 'pesquisa_web', `Pesquisa na internet pedida para ${alvo.length} linha(s) de ${forn?.razao_social || forn?.cnpj || 'empresa'}.`);
    return { agendadas: alvo.length };
  }

  async function iniciarAnalise(pregaoId) {
    const abertas = (await repo.buscar('tarefas', { pregao_id: pregaoId })).filter((t) => t.status === 'pendente' || t.status === 'executando');
    if (abertas.length) throw new ErroUso(`Ainda há ${abertas.length} etapa(s) em processamento (leitura de documentos, requisitos ou propostas). Aguarde terminar e clique de novo.`);
    const validados = await repo.buscar('requisitos', { pregao_id: pregaoId, status_validacao: 'validado' });
    if (!validados.length) {
      const total = (await repo.buscar('requisitos', { pregao_id: pregaoId })).length;
      throw new ErroUso(total
        ? 'Nenhum requisito validado ainda. Na fase preparatória (Etapa 02), confira os requisitos e clique em "Validar todos desta aba".'
        : 'Ainda não há requisitos. Envie o edital e o termo de referência na Etapa 01 e aguarde a extração.');
    }
    const itens = await repo.buscar('itens_proposta', { pregao_id: pregaoId });
    if (!itens.length) {
      const propostasEnviadas = (await repo.buscar('propostas', { pregao_id: pregaoId })).length;
      throw new ErroUso(propostasEnviadas
        ? 'A leitura das propostas não encontrou nenhum item ofertado. Confira a Etapa 03 (especificações extraídas e alertas) ou reenvie a proposta.'
        : 'Nenhuma proposta enviada ainda. Envie ao menos uma proposta na Etapa 03.');
    }
    const propostas = Object.fromEntries((await repo.buscar('propostas', { pregao_id: pregaoId })).map((p) => [p.id, p]));
    // Documentos da mesma empresa: uma análise por item da EMPRESA (no representante do grupo), somando os documentos.
    const itensDoPregao = await repo.buscar('itens', { pregao_id: pregaoId });
    const repr = representantes(agruparItens(Object.values(propostas), itens, itensDoPregao));
    // Só os itens que a empresa marcou como disputados (sem marcação: todos os encontrados na proposta).
    const disputa = (ip) => {
      const marcados = disputadosDe(propostas[principalDe(propostas[ip.proposta_id])]);
      return !marcados || marcados.has(normalizarNumeroItem(ip.item_numero, itensDoPregao) || String(ip.item_numero));
    };
    const aAnalisar = itens.filter((x) => repr.has(x.id) && disputa(x));
    for (const ip of aAnalisar) {
      const forn = await repo.obter('fornecedores', propostas[ip.proposta_id]?.fornecedor_id);
      await orquestrador.agendar(pregaoId, 'analisar_item_proposta', ip.id, { item_proposta_id: ip.id, titulo: `Análise · Item ${ip.item_numero} · ${forn?.razao_social || forn?.cnpj || 'fornecedor'}` });
    }
    // Habilitação: uma conferência por proposta (os documentos são da empresa, não do item).
    const temHabilitacao = validados.some((r) => r.categoria === 'HABILITACAO');
    let habilitacoes = 0;
    if (temHabilitacao) {
      const principais = Object.values(propostas).filter((p) => principalDe(p) === p.id || !propostas[p.principal_id]);
      for (const proposta of principais.filter((p) => itens.some((i) => principalDe(propostas[i.proposta_id]) === p.id))) {
        const forn = await repo.obter('fornecedores', proposta.fornecedor_id);
        await orquestrador.agendar(pregaoId, 'analisar_habilitacao', proposta.id, { proposta_id: proposta.id, titulo: `Habilitação · ${forn?.razao_social || forn?.cnpj || 'fornecedor'}` });
        habilitacoes += 1;
      }
    }
    // Sem isso o botão "parecia não fazer nada": nenhuma tarefa criada e nenhum aviso.
    if (!aAnalisar.length && !habilitacoes) {
      throw new ErroUso('Nenhum item para analisar: os itens encontrados nas propostas não batem com os itens marcados como disputados. Confira os itens disputados de cada empresa na Etapa 03.');
    }
    await anotar(pregaoId, 'analise_iniciada', `Análise iniciada (${aAnalisar.length} item(ns) de proposta${habilitacoes ? ` e ${habilitacoes} habilitação(ões)` : ''}).`);
    return { agendadas: aAnalisar.length + habilitacoes };
  }

  // Botão "Cancelar processamento": interrompe o que está rodando e tira da fila o que ainda não começou.
  // O que já terminou fica gravado. Documentos e propostas cuja leitura parou ficam marcados como cancelados.
  async function cancelarProcessamento(pregaoId) {
    const canceladas = await orquestrador.cancelar(pregaoId);
    for (const t of canceladas) {
      if (t.tipo === 'analisar_documento' && await repo.obter('documentos', t.chave)) await repo.atualizar('documentos', t.chave, { status: 'cancelado' });
      if (t.tipo === 'analisar_proposta' && await repo.obter('propostas', t.chave)) await repo.atualizar('propostas', t.chave, { status: 'cancelada' });
    }
    if (canceladas.length) await anotar(pregaoId, 'processamento_cancelado', `Processamento cancelado (${canceladas.length} etapa(s)).`);
    return { canceladas: canceladas.length };
  }

  // "Tentar de novo": roda outra vez as etapas com erro e as canceladas.
  async function reprocessarErros(pregaoId) {
    const erros = (await repo.buscar('tarefas', { pregao_id: pregaoId })).filter((t) => t.status === 'erro' || t.status === 'cancelada');
    for (const t of erros) {
      if (t.tipo === 'analisar_documento' && (await repo.obter('documentos', t.chave))?.status === 'cancelado') await repo.atualizar('documentos', t.chave, { status: 'recebido' });
      if (t.tipo === 'analisar_proposta' && (await repo.obter('propostas', t.chave))?.status === 'cancelada') await repo.atualizar('propostas', t.chave, { status: 'recebida' });
    }
    if (erros.length) {
      // O pop-up passa a acompanhar a partir da tarefa mais antiga que vai rodar de novo.
      const maisAntiga = Math.min(...erros.map((t) => new Date(t.criado_em).getTime()));
      await repo.atualizar('pregoes', pregaoId, { lote_inicio: new Date(maisAntiga).toISOString() });
    }
    for (const t of erros) await repo.atualizar('tarefas', t.id, { status: 'pendente', erro: null, progresso: null });
    return { reagendadas: erros.length };
  }

  // ---------------------------------------------------------------- consultas
  // Julgamento por lote: escolha manual do pregão ou detecção pelo critério do edital.
  const criterioFalaDeLote = (criterio) => /\b(lote|grupo|global)\b/i.test(String(criterio || ''));
  // Ordem: escolha manual > critério encontrado no edital/TR (com prova) > texto do critério da capa.
  // Com agrupamentos (ex.: itens 18 e 19 juntos) o julgamento é misto: na prática "por lote", em que cada item solto é um lote de um item só.
  const temAgrupamentos = (pregao) => Boolean(pregao?.julgamento_fonte?.agrupamentos?.length);
  const detectadoPorLote = (pregao) => temAgrupamentos(pregao) || (pregao?.julgamento_fonte?.modo ? pregao.julgamento_fonte.modo === 'lote' : criterioFalaDeLote(pregao?.criterio));
  const julgamentoPorLote = (pregao) => pregao?.julgamento_por_lote ?? detectadoPorLote(pregao);
  // Estrutura da licitação (Etapa 01): por item ou por lote, quantos lotes, quantos itens em cada um,
  // valor estimado de cada lote e alertas quando o edital, a tabela de itens e o TR não batem.
  function estruturaDaLicitacao(pregao, itens, requisitos) {
    const porLote = julgamentoPorLote(pregao);
    const fonte = pregao.julgamento_fonte || {};
    const origem = pregao.julgamento_por_lote != null ? 'manual' : fonte.modo ? 'documento' : criterioFalaDeLote(pregao.criterio) ? 'capa' : 'padrao';
    const temColunaLote = itens.some((i) => i.lote);
    const grupos = new Map();
    for (const i of [...itens].sort((a, b) => Number(a.numero) - Number(b.numero))) {
      const l = String(i.lote || i.numero);
      if (!grupos.has(l)) grupos.set(l, []);
      grupos.get(l).push(i);
    }
    const lotes = [...grupos.entries()].sort(([a], [b]) => a.localeCompare(b, 'pt-BR', { numeric: true })).map(([lote, lista]) => ({
      lote,
      quantidade_itens: lista.length,
      valor_estimado: Math.round(lista.reduce((s, i) => s + (Number(i.valor_unitario_estimado) || 0) * (Number(i.quantidade) || 0), 0) * 100) / 100,
      itens: lista.map((i) => ({ numero: i.numero, descricao: i.descricao, quantidade: i.quantidade, unidade: i.unidade, valor_unitario_estimado: i.valor_unitario_estimado })),
    }));
    const lotesNoTr = [...new Set(requisitos.filter((r) => r.lote).map((r) => String(r.lote)))];
    const alertas = [];
    const agrupamentos = pregao.julgamento_por_lote == null ? (fonte.agrupamentos || []) : [];
    const misto = porLote && agrupamentos.length > 0 && lotes.some((l) => l.quantidade_itens === 1);
    if (origem === 'padrao') alertas.push('O critério de julgamento não foi encontrado no edital nem no TR. O padrão é "por item": confira e ajuste, se preciso.');
    if (fonte.conflito) alertas.push('O edital e o TR indicam critérios diferentes (veja "Conflitos entre documentos"). Confira qual vale.');
    if (porLote && !temColunaLote && itens.length > 1) alertas.push('O julgamento é por grupo, mas a tabela de itens não indica o grupo de cada item: cada item está sendo tratado como item isolado. Confira a composição dos grupos no edital.');
    for (const g of agrupamentos) {
      const doLote = itens.filter((i) => String(i.lote) === g.lote).map((i) => i.numero);
      if (doLote.length !== g.itens.length) alertas.push(`O ${g.documento === 'edital' ? 'edital' : 'TR'} junta os itens ${g.itens.join(' e ')} num grupo (p. ${g.pagina}), mas a tabela de itens indica outro grupo para algum deles. Confira.`);
    }
    if (porLote && temColunaLote && lotes.length && lotes.every((l) => l.quantidade_itens === 1)) alertas.push('Nenhum grupo tem mais de um item: na prática, todos são itens isolados e a análise fica igual à por item.');
    if (!porLote && temColunaLote && lotes.some((l) => l.quantidade_itens > 1)) alertas.push('A tabela de itens junta itens em grupos, mas o critério encontrado é por item. Confira se o fornecedor pode ofertar itens isolados.');
    if (lotesNoTr.some((l) => !grupos.has(l))) alertas.push(`O TR traz especificações do(s) lote(s) ${lotesNoTr.filter((l) => !grupos.has(l)).join(', ')}, que não aparecem na tabela de itens.`);
    return {
      julgamento: porLote ? 'lote' : 'item',
      origem,
      evidencia: origem === 'documento' ? (fonte.evidencias?.[0] ?? null) : null,
      criterio_capa: pregao.criterio || null,
      misto,
      agrupamentos: agrupamentos.map((g) => ({ lote: g.lote, itens: g.itens, pagina: g.pagina, documento: g.documento, trecho: g.trecho })),
      regra: misto
        ? `Julgamento por item, exceto ${agrupamentos.map((g) => `o ${nomeGrupo(g.lote)} (itens ${g.itens.join(' e ')})`).join(', ')}: quem disputar o grupo deve ofertar TODOS os itens dele; faltando um, a proposta não atende ao grupo.`
        : porLote
          ? 'O fornecedor que disputar um grupo deve ofertar TODOS os itens dele; faltando um item, a proposta não atende ao grupo. Item que está sozinho é julgado como item isolado.'
          : 'O fornecedor pode ofertar itens isolados; cada item é julgado separadamente.',
      total_itens: itens.length,
      total_lotes: porLote ? lotes.length : null,
      lotes,
      alertas,
    };
  }

  // Conferência rápida, logo depois de ler a proposta (antes da análise): no julgamento por lote,
  // cada lote disputado precisa ter TODOS os itens ofertados.
  function conferirLotesDaProposta(pregao, itens, itensDaProposta, marcados = null) {
    if (!julgamentoPorLote(pregao) || (!itensDaProposta.length && !marcados)) return null;
    const loteDoItem = Object.fromEntries(itens.map((i) => [i.numero, String(i.lote || i.numero)]));
    const ofertados = new Set(itensDaProposta.map((ip) => normalizarNumeroItem(ip.item_numero, itens)));
    // Grupos disputados: os marcados no envio ou, sem marcação, os dos itens achados na proposta.
    const disputados = [...new Set([...(marcados || ofertados)].map((n) => loteDoItem[n]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
    return disputados.map((lote) => {
      const doLote = itens.filter((i) => loteDoItem[i.numero] === lote).map((i) => i.numero);
      return { lote, nome: nomeGrupo(lote), itens_do_lote: doLote, faltam: doLote.filter((n) => !ofertados.has(n)) };
    }).filter((g) => g.itens_do_lote.length > 1); // item sozinho não é grupo
  }

  async function definirJulgamento(pregaoId, porLote) {
    if (!(await repo.obter('pregoes', pregaoId))) throw new ErroUso('Licitação não encontrada.', 404);
    return repo.atualizar('pregoes', pregaoId, { julgamento_por_lote: porLote === null ? null : Boolean(porLote), atualizado_em: new Date().toISOString() });
  }

  // De qual documento veio o requisito: "TR" ou "Edital" (e o nome do arquivo).
  const SIGLA_PAPEL = { tr: 'TR', edital: 'Edital', anexo: 'Anexo', proposta: 'Proposta' };
  function fonteDoDocumento(documentos, documentoId) {
    const d = documentos.find((x) => x.id === documentoId);
    return d ? { sigla: SIGLA_PAPEL[d.papel] || d.papel, arquivo: d.nome_arquivo } : null;
  }

  async function painelPregao(pregaoId) {
    const pregao = await repo.obter('pregoes', pregaoId);
    if (!pregao) throw new ErroUso('Licitação não encontrada.', 404);
    const [documentos, partes, itens, conflitos, requisitos, linhas, tarefas, propostas, fornecedores, itensProposta, avaliacoes] = await Promise.all([
      repo.buscar('documentos', { pregao_id: pregaoId }), repo.buscar('partes_documento', { pregao_id: pregaoId }),
      repo.buscar('itens', { pregao_id: pregaoId }, { ordem: 'numero' }), repo.buscar('conflitos', { pregao_id: pregaoId }),
      repo.buscar('requisitos', { pregao_id: pregaoId }, { ordem: 'codigo' }), repo.buscar('linhas_esqueleto', { pregao_id: pregaoId }, { ordem: 'codigo' }),
      repo.buscar('tarefas', { pregao_id: pregaoId }), repo.buscar('propostas', { pregao_id: pregaoId }), repo.buscar('fornecedores'),
      repo.buscar('itens_proposta', { pregao_id: pregaoId }), repo.buscar('avaliacoes', { pregao_id: pregaoId }),
    ]);
    const cobertura = {};
    for (const l of linhas.filter((x) => !x.so_agrupa)) {
      const k = l.item_numero ?? (l.lote ? `lote_${l.lote}` : 'geral');
      cobertura[k] = cobertura[k] || { linhas: 0, cobertas: 0 };
      cobertura[k].linhas += 1;
      if (requisitos.some((r) => r.linha_codigo === l.codigo)) cobertura[k].cobertas += 1;
    }
    const fornecedorPorId = Object.fromEntries(fornecedores.map((f) => [f.id, f]));
    return {
      pregao: { ...pregao, ausencia_reprova_efetiva: pregao.ausencia_reprova ?? config.ausenciaReprova,
        julgamento_por_lote_efetivo: julgamentoPorLote(pregao), julgamento_por_lote_detectado: detectadoPorLote(pregao),
        julgamento_evidencia: pregao.julgamento_fonte?.evidencias?.[0] ?? null, julgamento_encontrado: Boolean(pregao.julgamento_fonte?.modo) },
      documentos: documentos.map(({ analise, caminho, ...d }) => ({ ...d, lgpd: analise?.lgpd ?? null, paginas_sem_texto: analise?.paginas_sem_texto ?? [] })),
      partes, itens, conflitos,
      estrutura: estruturaDaLicitacao(pregao, itens, requisitos),
      requisitos: requisitos.map((r) => ({ ...r, fonte: fonteDoDocumento(documentos, r.origem?.documento_id) })),
      cobertura,
      tarefas: tarefas.map(({ payload, ...t }) => t),
      propostas: propostas.map((p) => {
        const doFornecedor = itensProposta.filter((i) => i.proposta_id === p.id);
        // Itens achados em todos os documentos da empresa (principal + complementos).
        const itensDaEmpresa = (prop) => { const raiz = prop.principal_id || prop.id; return itensProposta.filter((i) => { const d = propostas.find((x) => x.id === i.proposta_id); return d && (d.id === raiz || d.principal_id === raiz); }); };
        const nomeDoc = (prop) => documentos.find((d) => d.id === prop?.documento_id)?.nome_arquivo || null;
        return { ...p, json_bruto: undefined, fornecedor: fornecedorPorId[p.fornecedor_id] || null, itens: doFornecedor,
          documento_nome: nomeDoc(p), complementa: p.principal_id ? nomeDoc(propostas.find((x) => x.id === p.principal_id)) : null,
          lotes: conferirLotesDaProposta(pregao, itens, itensDaEmpresa(p), disputadosDe(p.principal_id ? propostas.find((x) => x.id === p.principal_id) : p)) };
      }),
      indicadores: {
        requisitos: requisitos.length,
        validados: requisitos.filter((r) => r.status_validacao === 'validado').length,
        fornecedores: new Set(propostas.map((p) => p.fornecedor_id)).size,
        atendidos: avaliacoes.filter((a) => a.status === STATUS.ATENDE).length,
        pontos_de_atencao: avaliacoes.filter((a) => [STATUS.NAO_ATENDE, STATUS.REVISAR, STATUS.VAGO, STATUS.PARCIAL].includes(a.status)).length + conflitos.length,
        tarefas_abertas: tarefas.filter((t) => t.status === 'pendente' || t.status === 'executando').length,
        tarefas_com_erro: tarefas.filter((t) => t.status === 'erro').length,
        // Faixa "próximo passo" no topo do pregão
        avaliadas: avaliacoes.length,
        a_revisar: avaliacoes.filter((a) => (a.revisao_status || 'pendente') === 'pendente' && a.status !== STATUS.ATENDE).length,
        empresas_sem_analise: (() => {
          const comAvaliacao = new Set(avaliacoes.map((a) => a.item_proposta_id));
          const lidas = propostas.filter((p) => p.status === 'extraida');
          const principal = (p) => p.principal_id || p.id;
          const empresas = new Set(lidas.filter((p) => itensProposta.some((ip) => ip.proposta_id === p.id)).map(principal));
          for (const p of lidas) if (itensProposta.some((ip) => ip.proposta_id === p.id && comAvaliacao.has(ip.id))) empresas.delete(principal(p));
          return empresas.size;
        })(),
      },
    };
  }

  // Resumo para o pop-up de carregamento.
  // Lote = tarefas criadas desde que o pregão saiu do estado "parado" (pregoes.lote_inicio).
  // Cada tipo de tarefa tem um peso; a leitura de um documento ainda em andamento reserva um peso
  // extra para as tarefas que ela vai criar (requisitos), para o percentual não "voltar".
  const NOME_TAREFA = {
    analisar_documento: 'Leitura do documento', e3_lote: 'Requisitos por item', e3b_capitulo: 'Requisitos gerais',
    analisar_proposta: 'Leitura da proposta', analisar_item_proposta: 'Análise do item', analisar_habilitacao: 'Habilitação', pesquisar_externo: 'Pesquisa na internet',
  };
  const PESO = { analisar_documento: 3, e3_lote: 1, e3b_capitulo: 1, analisar_proposta: 4, analisar_item_proposta: 4, analisar_habilitacao: 3, pesquisar_externo: 2 };
  const RESERVA_DOCUMENTO = 8;
  async function progressoPregao(pregaoId) {
    const [pregao, tarefas] = await Promise.all([repo.obter('pregoes', pregaoId), repo.buscar('tarefas', { pregao_id: pregaoId })]);
    const aberta = (t) => t.status === 'pendente' || t.status === 'executando';
    const abertas = tarefas.filter(aberta);
    const momento = (v) => new Date(v).getTime();
    const inicio = pregao?.lote_inicio
      ? momento(pregao.lote_inicio)
      : (abertas.length ? Math.min(...abertas.map((t) => momento(t.criado_em))) - 5 * 60 * 1000 : Date.now());
    const lote = tarefas.filter((t) => momento(t.criado_em) >= inicio);
    const pct = (t) => (['concluida', 'erro', 'cancelada'].includes(t.status) ? 100 : t.status === 'executando' ? (t.progresso?.percentual ?? 0) : 0);
    const ordem = { executando: 0, pendente: 1, erro: 2, cancelada: 3, concluida: 4 };
    const listar = () => lote
      .map((t) => ({
        id: t.id, tipo: t.tipo, status: t.status,
        titulo: t.payload?.rotulo || t.payload?.titulo || NOME_TAREFA[t.tipo] || t.tipo,
        percentual: pct(t),
        mensagem: t.status === 'pendente' ? 'Na fila' : t.status === 'erro' ? 'Erro' : t.status === 'concluida' ? 'Concluído' : t.status === 'cancelada' ? 'Cancelada' : (t.progresso?.mensagem ?? ''),
        erro: t.status === 'erro' ? String(t.erro || '').slice(0, 300) : null,
      }))
      .sort((x, y) => ordem[x.status] - ordem[y.status] || x.titulo.localeCompare(y.titulo, 'pt-BR', { numeric: true }));
    const resumo = {
      total: lote.length,
      concluidas: lote.filter((t) => t.status === 'concluida').length,
      erros: lote.filter((t) => t.status === 'erro').length,
      canceladas: lote.filter((t) => t.status === 'cancelada').length,
      inicio: new Date(inicio).toISOString(),
    };
    // Parado: devolve o resumo do último lote (o pop-up mostra "concluído" com a lista final).
    if (!abertas.length) return { ativo: false, percentual: 100, ...resumo, tarefas: listar() };
    let feito = 0; let total = 0;
    for (const t of lote) {
      const peso = PESO[t.tipo] ?? 1;
      total += peso; feito += (peso * pct(t)) / 100;
      if (t.tipo === 'analisar_documento' && aberta(t)) total += RESERVA_DOCUMENTO;
    }
    return { ativo: true, percentual: Math.min(99, Math.round((feito / Math.max(total, 1)) * 100)), ...resumo, tarefas: listar() };
  }

  async function especificacoesDaProposta(propostaId) {
    const itens = await repo.buscar('itens_proposta', { proposta_id: propostaId });
    const saida = [];
    for (const ip of itens) saida.push({ ...ip, especificacoes: await repo.buscar('especificacoes', { item_proposta_id: ip.id }, { ordem: 'codigo' }) });
    return saida;
  }

  async function checklist(pregaoId) {
    const documentos = await repo.buscar('documentos', { pregao_id: pregaoId });
    const [itens, requisitos, propostas, fornecedores, itensProposta, avaliacoes, depara, conflitos] = await Promise.all([
      repo.buscar('itens', { pregao_id: pregaoId }, { ordem: 'numero' }), repo.buscar('requisitos', { pregao_id: pregaoId }, { ordem: 'codigo' }),
      repo.buscar('propostas', { pregao_id: pregaoId }), repo.buscar('fornecedores'), repo.buscar('itens_proposta', { pregao_id: pregaoId }),
      repo.buscar('avaliacoes', { pregao_id: pregaoId }), repo.buscar('depara', { pregao_id: pregaoId }), repo.buscar('conflitos', { pregao_id: pregaoId }),
    ]);
    const reqPorId = Object.fromEntries(requisitos.map((r) => [r.id, r]));
    const fornPorId = Object.fromEntries(fornecedores.map((f) => [f.id, f]));
    const propPorId = Object.fromEntries(propostas.map((p) => [p.id, p]));
    // Documentos da mesma empresa: um quadro por item da empresa, com os campos somados dos documentos.
    const repr = representantes(agruparItens(propostas, itensProposta, itens));
    const disputaItem = (ip) => {
      const marcados = disputadosDe(propPorId[principalDe(propPorId[ip.proposta_id])]);
      return !marcados || marcados.has(normalizarNumeroItem(ip.item_numero, itens) || String(ip.item_numero));
    };
    return itensProposta.filter((x) => repr.has(x.id) && disputaItem(x)).map((ipOriginal) => {
      const doGrupo = repr.get(ipOriginal.id);
      const ip = mesclarCampos(doGrupo);
      const proposta = propPorId[principalDe(propPorId[ip.proposta_id])] || propPorId[ip.proposta_id];
      const propostasDoGrupo = [...new Set(doGrupo.map((x) => x.proposta_id))].map((id) => propPorId[id]).filter(Boolean);
      const item = itens.find((i) => i.numero === normalizarNumeroItem(ip.item_numero, itens));
      const linhas = avaliacoes.filter((a) => a.item_proposta_id === ip.id).map((a) => {
        const r = reqPorId[a.requisito_id] || {};
        const dp = depara.find((d) => d.requisito_id === a.requisito_id && d.item_proposta_id === ip.id);
        return {
          avaliacao_id: a.id, depara_id: dp?.id ?? null, requisito_codigo: r.codigo, secao: r.secao, atributo: r.atributo,
          escopo: escopoDoRequisito(r), faltante: Boolean(a.faltante), exigido: r.origem?.trecho, pagina_edital: r.origem?.pagina, fonte: fonteDoDocumento(documentos, r.origem?.documento_id), ofertado: a.evidencia?.trecho ?? null, ofertado_campos: a.evidencia?.fonte === 'campos_proposta', pagina_proposta: a.evidencia?.pagina ?? null, arquivo_proposta: a.evidencia?.arquivo ?? null,
          status: a.status, justificativa: a.justificativa, metodo: a.metodo, aliases: a.aliases, concordancia_ias: a.concordancia_ias,
          confianca_depara: dp?.confianca ?? null, obrigatorio: r.obrigatorio, revisao_status: a.revisao_status || 'pendente', revisao_parecer: a.revisao_parecer,
          documento_edital_id: r.origem?.documento_id ?? null,
          documento_proposta_id: a.evidencia?.trecho
            ? (documentos.find((d) => d.nome_arquivo === a.evidencia?.arquivo && propostasDoGrupo.some((p) => p.documento_id === d.id))?.id ?? (propostasDoGrupo.length === 1 ? propostasDoGrupo[0].documento_id : null))
            : null,
        };
      }).sort((x, y) => String(x.requisito_codigo).localeCompare(String(y.requisito_codigo), 'pt-BR', { numeric: true }));
      // Alerta de preço: compara com TODAS as estimativas (inclusive as que estão em conflito).
      const estimativas = [{ valor: Number(item?.valor_unitario_estimado), fonte: item?.fonte?.documento || 'tabela de itens' },
        ...conflitos.filter((c) => c.campo === `Valor unitário estimado do item ${ip.item_numero}`).flatMap((c) => c.valores)]
        .filter((e) => Number.isFinite(Number(e.valor)) && Number(e.valor) > 0);
      const unicas = [...new Map(estimativas.map((e) => [Number(e.valor).toFixed(2), e])).values()];
      const preco = Number(ip.valor_unitario);
      const alertas_preco = Number.isFinite(preco) && preco > 0
        ? unicas.filter((e) => preco > Number(e.valor)).map((e) => ({ ...e, percentual: Math.round((preco / Number(e.valor) - 1) * 1000) / 10 }))
        : [];
      return {
        item_proposta_id: ip.id, item: ip.item_numero, descricao_item: item?.descricao ?? null,
        quantidade_tr: item?.quantidade ?? null, quantidade_ofertada: ip.quantidade ?? null,
        item_encontrado_no_tr: Boolean(item),
        fornecedor: fornPorId[proposta?.fornecedor_id] || null, marca: ip.marca, fabricante: ip.fabricante, modelo: ip.modelo,
        valor_unitario: ip.valor_unitario, estimativas: unicas, alertas_preco,
        referencias_externas: propostasDoGrupo.flatMap((p) => p.referencias_externas || []),
        resumo: linhas.length ? resumir(linhas) : 'aguardando análise',
        aplicaveis: { gerais: linhas.filter((l) => l.escopo === 'geral').length, do_lote: linhas.filter((l) => l.escopo === 'lote').length, do_item: linhas.filter((l) => l.escopo === 'item').length },
        faltantes: linhas.filter((l) => l.faltante).length,
        contagem: linhas.reduce((c, l) => ({ ...c, [l.status]: (c[l.status] || 0) + 1 }), {}),
        linhas,
      };
    });
  }

  // Visão completa do fornecedor: TODOS os requisitos validados do pregão (gerais, todos os itens e habilitação),
  // cada um com um resultado. Item não ofertado aparece como NÃO OFERTADO; a conta fecha com o total validado.
  const GRAVIDADE = { [STATUS.NAO_ATENDE]: 7, [STATUS.REVISAR]: 6, [STATUS.VAGO]: 5, [STATUS.PARCIAL]: 4, [STATUS.NAO_COMPROVADO]: 3, [STATUS.VERIFICAR]: 2, [STATUS.ATENDE]: 1 };
  async function visaoCompleta(pregaoId) {
    const pregao = await repo.obter('pregoes', pregaoId);
    const porLote = julgamentoPorLote(pregao);
    const [documentos, itens, requisitos, propostas, fornecedores, itensProposta, avaliacoes] = await Promise.all([
      repo.buscar('documentos', { pregao_id: pregaoId }), repo.buscar('itens', { pregao_id: pregaoId }, { ordem: 'numero' }),
      repo.buscar('requisitos', { pregao_id: pregaoId, status_validacao: 'validado' }, { ordem: 'codigo' }),
      repo.buscar('propostas', { pregao_id: pregaoId }), repo.buscar('fornecedores'), repo.buscar('itens_proposta', { pregao_id: pregaoId }),
      repo.buscar('avaliacoes', { pregao_id: pregaoId }),
    ]);
    const fornPorId = Object.fromEntries(fornecedores.map((f) => [f.id, f]));
    const descricaoItem = Object.fromEntries(itens.map((i) => [i.numero, i.descricao]));
    const ordenar = (a, b) => String(a.requisito_codigo).localeCompare(String(b.requisito_codigo), 'pt-BR', { numeric: true });
    // Uma visão por EMPRESA: a proposta principal e os documentos complementares (prospecto, catálogo...).
    const propPorId = Object.fromEntries(propostas.map((p) => [p.id, p]));
    const principalReal = (p) => propPorId[principalDe(p)] || p;
    const doGrupo = (proposta) => itensProposta.filter((i) => propPorId[i.proposta_id] && principalReal(propPorId[i.proposta_id]).id === proposta.id);
    return propostas.filter((p) => principalReal(p).id === p.id && doGrupo(p).length).map((proposta) => {
      const meus = doGrupo(proposta);
      const docsDaEmpresa = propostas.filter((p) => principalReal(p).id === proposta.id).map((p) => documentos.find((d) => d.id === p.documento_id)).filter(Boolean);
      const documentosDaEmpresa = docsDaEmpresa.map((d) => d.nome_arquivo);
      // Evidência no PDF: qual documento da empresa tem o trecho (pelo nome gravado na avaliação).
      const docPorNome = Object.fromEntries(docsDaEmpresa.map((d) => [d.nome_arquivo, d.id]));
      const docPrincipal = documentos.find((d) => d.id === proposta.documento_id)?.id ?? null;
      const encontrados = new Set(meus.map((i) => normalizarNumeroItem(i.item_numero, itens)));
      // Itens marcados no envio: só eles contam como ofertados; marcado e não achado na proposta = informação faltante.
      const disputados = disputadosDe(proposta);
      const ofertados = disputados ? new Set([...encontrados].filter((n) => disputados.has(n))) : encontrados;
      const naoEncontrados = disputados ? [...disputados].filter((n) => !encontrados.has(n)) : [];
      // Lotes: cada item pertence a um lote (coluna "LOTE" do TR); sem lote, o item é o próprio lote.
      const loteDoItem = Object.fromEntries(itens.map((i) => [i.numero, String(i.lote || i.numero)]));
      const tamanhoDoGrupo = Object.values(loteDoItem).reduce((m, l) => ({ ...m, [l]: (m[l] || 0) + 1 }), {});
      const lotesDisputados = new Set([...ofertados, ...naoEncontrados].map((n) => loteDoItem[n]).filter(Boolean));
      const idsMeus = new Set(meus.map((i) => i.id));
      const minhas = avaliacoes.filter((a) => idsMeus.has(a.item_proposta_id));
      const linhas = requisitos.map((r) => {
        const base = {
          requisito_id: r.id, requisito_codigo: r.codigo, secao: r.secao, atributo: r.atributo, obrigatorio: r.obrigatorio,
          exigido: r.origem?.trecho, pagina_edital: r.origem?.pagina, documento_edital_id: r.origem?.documento_id ?? null, fonte: fonteDoDocumento(documentos, r.origem?.documento_id),
          grupo: r.categoria === 'HABILITACAO' ? 'habilitacao' : escopoDoRequisito(r) === 'item' ? `item_${r.item_numero}` : escopoDoRequisito(r) === 'lote' ? `lotecomum_${r.lote}` : 'geral',
          grupo_nome: r.categoria === 'HABILITACAO' ? 'Habilitação'
            : escopoDoRequisito(r) === 'item' ? `Item ${r.item_numero}${descricaoItem[r.item_numero] ? ` · ${descricaoItem[r.item_numero]}` : ''}${porLote && tamanhoDoGrupo[loteDoItem[normalizarNumeroItem(r.item_numero)]] > 1 ? ` (${nomeGrupo(loteDoItem[normalizarNumeroItem(r.item_numero)])})` : ''}`
            : escopoDoRequisito(r) === 'lote' ? `${nomeGrupo(r.lote)} · requisitos comuns` : 'Geral',
        };
        if (r.categoria !== 'HABILITACAO' && r.item_numero != null && naoEncontrados.includes(normalizarNumeroItem(r.item_numero))) {
          return { ...base, status: STATUS.NAO_COMPROVADO, avaliacao_id: null, faltante: true,
            justificativa: `A empresa marcou o item ${r.item_numero} como disputado, mas ele não foi encontrado na proposta. Confira a leitura em "Ver extração".` };
        }
        if (r.categoria !== 'HABILITACAO' && r.item_numero != null && !ofertados.has(normalizarNumeroItem(r.item_numero))) {
          const lote = loteDoItem[normalizarNumeroItem(r.item_numero)];
          const obrigatorio = porLote && lotesDisputados.has(lote);
          return { ...base, status: 'NÃO OFERTADO', avaliacao_id: null, faltante: false,
            justificativa: obrigatorio
              ? `O item ${r.item_numero} faz parte do ${nomeGrupo(lote)}, que o fornecedor disputa, e não foi ofertado (ver "Oferta completa do grupo").`
              : `O fornecedor não ofertou o item ${r.item_numero}.` };
        }
        if (r.categoria !== 'HABILITACAO' && escopoDoRequisito(r) === 'lote' && !lotesDisputados.has(String(r.lote))) {
          return { ...base, status: 'NÃO OFERTADO', justificativa: `O fornecedor não disputou o ${nomeGrupo(r.lote)}.`, avaliacao_id: null, faltante: false };
        }
        // Gerais (e comuns ao lote) avaliados em mais de um item: vale o resultado mais grave.
        const avs = minhas.filter((a) => a.requisito_id === r.id).sort((x, y) => (GRAVIDADE[y.status] ?? 0) - (GRAVIDADE[x.status] ?? 0));
        const a = avs[0];
        if (!a) return { ...base, status: 'AGUARDANDO ANÁLISE', justificativa: 'Clique em "Iniciar análise" para comparar este requisito.', avaliacao_id: null, faltante: false };
        return {
          ...base, avaliacao_id: a.id, status: a.status, justificativa: a.justificativa, metodo: a.metodo, aliases: a.aliases,
          ofertado: a.evidencia?.trecho ?? null, ofertado_campos: a.evidencia?.fonte === 'campos_proposta', pagina_proposta: a.evidencia?.pagina ?? null, arquivo_proposta: a.evidencia?.arquivo ?? null, faltante: Boolean(a.faltante),
          documento_proposta_id: a.evidencia?.trecho ? (docPorNome[a.evidencia?.arquivo] ?? (docsDaEmpresa.length === 1 ? docPrincipal : null)) : null,
          revisao_status: a.revisao_status || 'pendente', revisao_parecer: a.revisao_parecer, pesquisa_web: a.pesquisa_web ?? null,
        };
      }).sort((x, y) => {
        // Ordem: Geral, depois cada lote (comuns do lote antes dos itens dele), Habilitação por último.
        const num = (v) => String(v ?? '').padStart(4, '0');
        const ordemGrupo = (g) => {
          if (g === 'geral') return '0';
          if (g === 'habilitacao') return '9';
          if (g.startsWith('lotecomum_')) return `1-${num(g.slice(10))}-0`;
          const n = g.slice(5);
          return `1-${num(loteDoItem[n] ?? n)}-1-${num(n)}`;
        };
        return ordemGrupo(x.grupo).localeCompare(ordemGrupo(y.grupo), 'pt-BR', { numeric: true }) || ordenar(x, y);
      });
      // Grupos (lotes) disputados: uma linha por grupo, conferindo se TODOS os itens foram ofertados
      // e comparando o valor total ofertado no grupo com o estimado. Item sozinho não é grupo e não ganha essa linha.
      if (porLote) {
        for (const lote of [...lotesDisputados].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }))) {
          const doLote = itens.filter((i) => loteDoItem[i.numero] === lote);
          if (doLote.length < 2) continue;
          const faltam = doLote.filter((i) => !ofertados.has(i.numero));
          const valor = (lista, campo, qtd) => lista.reduce((s, i) => s + (Number(i[campo]) || 0) * (Number(i[qtd]) || 0), 0);
          const ofertadoLote = valor(meus.filter((ip) => loteDoItem[normalizarNumeroItem(ip.item_numero, itens)] === lote), 'valor_unitario', 'quantidade');
          const estimadoLote = valor(doLote, 'valor_unitario_estimado', 'quantidade');
          const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
          const preco = ofertadoLote && estimadoLote ? ` Valor total ofertado no grupo: ${brl(ofertadoLote)} (estimado: ${brl(estimadoLote)}${ofertadoLote > estimadoLote ? `, ${(((ofertadoLote / estimadoLote) - 1) * 100).toFixed(1).replace('.', ',')}% acima` : ''}).` : '';
          linhas.unshift({
            requisito_id: `lote-${lote}`, requisito_codigo: nomeGrupo(lote).toUpperCase().replace(' ', '-'), secao: nomeGrupo(lote), atributo: 'oferta_completa_do_grupo', obrigatorio: true,
            exigido: `Ofertar todos os itens do ${nomeGrupo(lote)} (${doLote.map((i) => `item ${i.numero}${i.descricao ? ` (${i.descricao})` : ''}`).join('; ')}).`,
            pagina_edital: null, fonte: { sigla: 'Edital', arquivo: 'critério de julgamento' }, grupo: `lote_${lote}`, grupo_nome: `${nomeGrupo(lote)} · oferta completa`,
            status: faltam.length ? STATUS.NAO_ATENDE : STATUS.ATENDE, avaliacao_id: null, faltante: false, metodo: 'regra',
            ofertado: `Itens ofertados no grupo: ${doLote.filter((i) => ofertados.has(i.numero)).map((i) => i.numero).join(', ') || 'nenhum'}`,
            justificativa: (faltam.length
              ? `Proposta incompleta para o ${nomeGrupo(lote)}: não foram ofertados o(s) item(ns) ${faltam.map((i) => i.numero).join(', ')}.`
              : `Todos os itens do ${nomeGrupo(lote)} foram ofertados.`) + preco,
          });
        }
      }
      const contagem = linhas.reduce((c, l) => ({ ...c, [l.status]: (c[l.status] || 0) + 1 }), {});
      const grupos = [...new Map(linhas.map((l) => [l.grupo, l.grupo_nome])).entries()].map(([chave, nome]) => ({
        chave, nome, total: linhas.filter((l) => l.grupo === chave).length,
        contagem: linhas.filter((l) => l.grupo === chave).reduce((c, l) => ({ ...c, [l.status]: (c[l.status] || 0) + 1 }), {}),
      }));
      const avaliadas = linhas.filter((l) => !['NÃO OFERTADO', 'AGUARDANDO ANÁLISE'].includes(l.status));
      return {
        proposta_id: proposta.id, fornecedor: fornPorId[proposta.fornecedor_id] || null, documentos: documentosDaEmpresa,
        itens_ofertados: [...ofertados].sort(), itens_disputados: disputados ? [...disputados] : null, itens_nao_encontrados: naoEncontrados, total: linhas.length, faltantes: linhas.filter((l) => l.faltante).length,
        resumo: avaliadas.length ? resumir(avaliadas) : 'aguardando análise', contagem, grupos, linhas, julgamento_por_lote: porLote,
      };
    });
  }

  // Ranking por item: para cada item do pregão, as empresas que o ofertaram, da mais próxima do edital à mais
  // distante (regras em nucleo/ranking.js). Usa a mesma visão do checklist, então revisões humanas valem aqui.
  async function rankingPorItem(pregaoId, { visoes: visoesProntas = null } = {}) {
    const pregao = await repo.obter('pregoes', pregaoId);
    if (!pregao) throw new ErroUso('Licitação não encontrada.', 404);
    const [visoes, itens, propostas, itensProposta] = await Promise.all([
      visoesProntas || visaoCompleta(pregaoId), repo.buscar('itens', { pregao_id: pregaoId }, { ordem: 'numero' }),
      repo.buscar('propostas', { pregao_id: pregaoId }), repo.buscar('itens_proposta', { pregao_id: pregaoId }),
    ]);
    const ofertas = agruparItens(propostas, itensProposta, itens); // "principal|item" -> itens lidos da empresa
    const norm = (n) => normalizarNumeroItem(n, itens) || String(n);
    const resultado = itens.map((item) => {
      const numero = item.numero;
      const lote = String(item.lote || numero);
      const linhasDoItem = (v) => v.linhas.filter((l) => l.grupo === 'geral' || l.grupo === `lotecomum_${lote}` || l.grupo === `lote_${lote}`
        || (l.grupo.startsWith('item_') && norm(l.grupo.slice(5)) === numero));
      const candidatas = visoes.filter((v) => v.itens_ofertados.includes(numero)).map((v) => {
        const lidos = ofertas.get(`${v.proposta_id}|${numero}`);
        const ip = lidos?.length ? mesclarCampos(lidos) : {};
        const hab = v.linhas.filter((l) => l.grupo === 'habilitacao');
        return {
          proposta_id: v.proposta_id, empresa: v.fornecedor ? { razao_social: v.fornecedor.razao_social, cnpj: v.fornecedor.cnpj } : null,
          marca: ip.marca ?? null, fabricante: ip.fabricante ?? null, modelo: ip.modelo ?? null,
          valor_unitario: ip.valor_unitario != null ? Number(ip.valor_unitario) : null, quantidade: ip.quantidade ?? null,
          ...pontuar(linhasDoItem(v)),
          habilitacao_nao_atende: hab.filter((l) => l.status === 'NÃO ATENDE').length,
        };
      });
      // Grupos de requisitos que contam para este item (a tela de comparação usa a mesma regra do ranking).
      const grupos = [...new Set(visoes.flatMap((v) => linhasDoItem(v).map((l) => l.grupo)))];
      return {
        numero, descricao: item.descricao, lote: item.lote ?? null, quantidade: item.quantidade ?? null,
        valor_estimado: item.valor_unitario_estimado != null ? Number(item.valor_unitario_estimado) : null,
        grupos, propostas: ordenarRanking(candidatas),
      };
    });
    return {
      pregao: { id: pregao.id, nome: pregao.nome, numero: pregao.numero, processo: pregao.processo, modalidade: pregao.modalidade ?? null, forma: pregao.forma ?? null },
      julgamento_por_lote: julgamentoPorLote(pregao),
      analisado: resultado.some((i) => i.propostas.some((p) => p.classe !== 'aguardando')),
      itens: resultado,
    };
  }

  // Análise da licitação: aderência de cada empresa, falhas em comum, itens em risco, preços e o histórico
  // das empresas nas outras licitações do sistema (mesmo CNPJ). O cálculo fica em nucleo/analise.js.
  const MAX_HISTORICO_POR_EMPRESA = 8;
  async function analiseDaLicitacao(pregaoId) {
    const pregao = await repo.obter('pregoes', pregaoId);
    if (!pregao) throw new ErroUso('Licitação não encontrada.', 404);
    const visoes = await visaoCompleta(pregaoId);
    const ranking = await rankingPorItem(pregaoId, { visoes });
    // Histórico: propostas principais da mesma empresa em outras licitações (as mais recentes primeiro).
    const visoesDe = new Map(); // pregao_id -> visaoCompleta (calculada uma vez só)
    const historico = new Map();
    for (const v of visoes) {
      const fornecedorId = v.fornecedor?.id;
      if (!fornecedorId) continue;
      const outras = (await repo.buscar('propostas', { fornecedor_id: fornecedorId }))
        .filter((p) => p.pregao_id !== pregaoId && !p.principal_id);
      const lista = [];
      for (const p of outras) {
        const outra = await repo.obter('pregoes', p.pregao_id);
        if (!outra) continue;
        lista.push({ proposta: p, pregao: outra });
      }
      lista.sort((a, b) => String(b.pregao.criado_em).localeCompare(String(a.pregao.criado_em)));
      const resumo = [];
      for (const { proposta, pregao: outra } of lista.slice(0, MAX_HISTORICO_POR_EMPRESA)) {
        try {
          if (!visoesDe.has(outra.id)) visoesDe.set(outra.id, await visaoCompleta(outra.id));
          const dela = visoesDe.get(outra.id).find((x) => x.proposta_id === proposta.id);
          if (!dela) continue;
          const p = pontuar(dela.linhas);
          resumo.push({ pregao_id: outra.id, nome: rotuloCurto(outra), aderencia: p.aderencia,
            falhas: dela.linhas.filter((l) => l.status === 'NÃO ATENDE' || l.status === 'NÃO COMPROVADO').map((l) => nomeAtributo(l.atributo)).filter(Boolean) });
        } catch { /* licitação antiga sem leitura completa: fica fora do histórico */ }
      }
      historico.set(fornecedorId, resumo);
    }
    return montarAnalise({
      pregao: { id: pregao.id, nome: pregao.nome, numero: pregao.numero, processo: pregao.processo, modalidade: pregao.modalidade ?? null, forma: pregao.forma ?? null },
      visoes, ranking: ranking.itens, historico,
    });
  }

  // Texto de recusa ou de diligência de uma proposta, montado a partir dos resultados (sem IA).
  async function gerarTexto(propostaId, { tipo = 'recusa', incluir_pendencias: incluirPendencias = false } = {}) {
    if (!['recusa', 'diligencia'].includes(tipo)) throw new ErroUso('Tipo de texto inválido (recusa ou diligencia).');
    const informada = await repo.obter('propostas', propostaId);
    if (!informada) throw new ErroUso('Proposta não encontrada.', 404);
    // Complemento (prospecto, catálogo): o texto é sempre da empresa, montado a partir da proposta principal.
    const proposta = (informada.principal_id && await repo.obter('propostas', informada.principal_id)) || informada;
    propostaId = proposta.id;
    const pregao = await repo.obter('pregoes', proposta.pregao_id);
    const fornecedorVisao = (await visaoCompleta(proposta.pregao_id)).find((f) => f.proposta_id === propostaId);
    if (!fornecedorVisao) throw new ErroUso('A proposta ainda não foi extraída.');
    if (fornecedorVisao.linhas.every((l) => l.status === 'AGUARDANDO ANÁLISE' || l.status === 'NÃO OFERTADO')) throw new ErroUso('Rode a análise antes de gerar o texto.');
    const itensPregao = await repo.buscar('itens', { pregao_id: proposta.pregao_id });
    const propostasDoPregao = await repo.buscar('propostas', { pregao_id: proposta.pregao_id });
    const daEmpresa = propostasDoPregao.filter((p) => principalDe(p) === propostaId);
    const itensDaEmpresa = (await repo.buscar('itens_proposta', { pregao_id: proposta.pregao_id })).filter((ip) => daEmpresa.some((p) => p.id === ip.proposta_id));
    const marcados = disputadosDe(proposta);
    const itensOfertados = [...agruparItens(daEmpresa, itensDaEmpresa, itensPregao).values()].map(mesclarCampos)
      .filter((ip) => !marcados || marcados.has(normalizarNumeroItem(ip.item_numero, itensPregao) || String(ip.item_numero))).map((ip) => {
      const numero = normalizarNumeroItem(ip.item_numero, itensPregao);
      return { numero, descricao: itensPregao.find((x) => x.numero === numero)?.descricao, marca: ip.marca, modelo: ip.modelo, quantidade: ip.quantidade, valor_unitario: ip.valor_unitario };
    });
    const gerado = montarTexto({ pregao, fornecedorVisao, itensOfertados, tipo, incluirPendencias: Boolean(incluirPendencias), local: config.localTextos });
    return { ...gerado, texto: semTravessao(gerado.texto) };
  }

  // Reescreve o texto com linguagem mais fluida (ia-forte, texto mascarado). Recusa a nova versão
  // se algum requisito citado sumir — a IA só melhora a redação, não muda o conteúdo.
  const PROMPT_REDACAO = carregarPrompt('redacao_texto');
  async function melhorarTextoComIA(propostaId, { texto, codigos = [] }) {
    if (!roteador) throw new ErroUso('IA indisponível.');
    if (!texto?.trim()) throw new ErroUso('Gere o texto antes de pedir a melhoria.');
    const proposta = await repo.obter('propostas', propostaId);
    if (!proposta) throw new ErroUso('Proposta não encontrada.', 404);
    try {
      const r = await roteador.executar({
        tarefa: 'redacao_texto', pregaoId: proposta.pregao_id, rota: config.rotas.e6_texto_livre, dados: 'proposta',
        montar: async ({ nuvem }) => ({ mascarado: nuvem, mensagens: [
          { role: 'system', content: PROMPT_REDACAO.texto },
          { role: 'user', content: JSON.stringify({ texto: nuvem ? mascarar(texto) : texto }) },
        ] }),
        validar: (json) => {
          if (typeof json?.texto !== 'string' || json.texto.length < 200) return ['falta o campo "texto"'];
          const sumiram = codigos.filter((c) => !json.texto.includes(`[${c}]`));
          return sumiram.length ? [`os requisitos ${sumiram.join(', ')} sumiram do texto; mantenha todos os códigos entre colchetes`] : [];
        },
      });
      return { texto: semTravessao(r.json.texto), alias: r.alias };
    } catch (erro) {
      throw new ErroUso(`A IA não conseguiu melhorar o texto sem perder conteúdo. O texto original foi mantido. (${erro.message})`, 502);
    }
  }

  async function baixarTextoDoc(texto, tipo) {
    return textoParaDoc(String(texto || ''), tipo === 'diligencia' ? 'Solicitação de diligência' : 'Motivos da recusa');
  }

  async function exportarVisaoCompletaCsv(pregaoId) {
    const dados = await visaoCompleta(pregaoId);
    const esc = celulaCsv;
    const saida = [['Fornecedor', 'CNPJ', 'Grupo', 'Requisito', 'Origem', 'Pág.', 'Exigido (Edital / TR)', 'Ofertado (proposta)', 'Status', 'Faltante', 'Justificativa', 'Revisão'].map(esc).join(';')];
    for (const f of dados) {
      for (const l of f.linhas) {
        saida.push([f.fornecedor?.razao_social, f.fornecedor?.cnpj, l.grupo_nome, l.requisito_codigo, l.fonte?.sigla, l.pagina_edital, l.exigido, l.ofertado,
          l.status, l.faltante ? 'sim' : '', l.justificativa, l.revisao_status].map(esc).join(';'));
      }
    }
    return `\uFEFF${saida.join('\r\n')}`;
  }

  async function exportarCsv(pregaoId) {
    const dados = await checklist(pregaoId);
    const esc = celulaCsv;
    const linhas = [['Item', 'Fornecedor', 'CNPJ', 'Requisito', 'Seção', 'Exigido (edital)', 'Pág. edital', 'Ofertado (proposta)', 'Pág. proposta', 'Status sugerido', 'Justificativa', 'Método', 'Revisão', 'Parecer'].map(esc).join(';')];
    for (const g of dados) {
      for (const l of g.linhas) {
        linhas.push([g.item, g.fornecedor?.razao_social, g.fornecedor?.cnpj, l.requisito_codigo, l.secao, l.exigido, l.pagina_edital, l.ofertado, l.pagina_proposta,
          l.status, l.justificativa, `${l.metodo}${l.aliases?.length ? ` (${l.aliases.join(', ')})` : ''}`, l.revisao_status, l.revisao_parecer].map(esc).join(';'));
      }
    }
    return `\uFEFF${linhas.join('\r\n')}`; // BOM para o Excel abrir com acentos
  }

  // ---------------------------------------------------------------- edições humanas
  const TIPOS_REQUISITO = ['numerico', 'faixa', 'booleano', 'opcao', 'norma', 'condicional', 'texto_livre', 'verificacao_externa', 'campos_proposta'];
  const numeroOuNulo = (v, campo) => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(String(v).replace(',', '.'));
    if (!Number.isFinite(n)) throw new ErroUso(`"${campo}" precisa ser um número.`);
    return n;
  };
  // Edição humana de um requisito. Confere os campos antes de gravar, para a régua da análise não ficar inconsistente.
  async function atualizarRequisito(id, patch, usuario) {
    const atual = await repo.obter('requisitos', id);
    if (!atual) throw new ErroUso('Requisito não encontrado.', 404);
    const permitidos = ['status_validacao', 'atributo', 'tipo', 'operador', 'valor', 'valor_min', 'valor_max', 'unidade', 'opcoes', 'obrigatorio', 'condicao'];
    const limpo = Object.fromEntries(Object.entries(patch).filter(([k]) => permitidos.includes(k)));
    if (limpo.status_validacao && !['pendente', 'validado', 'rejeitado'].includes(limpo.status_validacao)) throw new ErroUso('Situação inválida.');
    const editouRegra = Object.keys(limpo).some((k) => k !== 'status_validacao');
    if (editouRegra) {
      const final = { ...atual, ...limpo };
      if (!TIPOS_REQUISITO.includes(final.tipo)) throw new ErroUso('Tipo de requisito inválido.');
      if ('atributo' in limpo) {
        limpo.atributo = String(limpo.atributo || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
        if (!limpo.atributo) throw new ErroUso('Informe o atributo.');
      }
      if ('valor_min' in limpo) limpo.valor_min = numeroOuNulo(limpo.valor_min, 'Mínimo');
      if ('valor_max' in limpo) limpo.valor_max = numeroOuNulo(limpo.valor_max, 'Máximo');
      if (final.tipo === 'numerico') {
        limpo.valor = numeroOuNulo(final.valor, 'Valor');
        if (limpo.valor === null) throw new ErroUso('Requisito numérico precisa de um valor.');
        if (!['>=', '<=', '=', '>', '<'].includes(final.operador)) throw new ErroUso('Escolha o operador (>=, <=, =, >, <).');
      }
      if (final.tipo === 'faixa') {
        const min = 'valor_min' in limpo ? limpo.valor_min : numeroOuNulo(atual.valor_min, 'Mínimo');
        const max = 'valor_max' in limpo ? limpo.valor_max : numeroOuNulo(atual.valor_max, 'Máximo');
        if (min === null || max === null) throw new ErroUso('Faixa precisa de mínimo e máximo.');
        if (min > max) throw new ErroUso('O mínimo não pode ser maior que o máximo.');
      }
      if ('opcoes' in limpo) {
        const lista = Array.isArray(limpo.opcoes) ? limpo.opcoes : String(limpo.opcoes || '').split(/[;,]/);
        limpo.opcoes = lista.map((o) => String(o).trim()).filter(Boolean);
        if (!limpo.opcoes.length) limpo.opcoes = null;
      }
      if (['opcao', 'campos_proposta'].includes(final.tipo) && !(limpo.opcoes ?? atual.opcoes)?.length) throw new ErroUso('Informe as opções permitidas.');
      if ('obrigatorio' in limpo) limpo.obrigatorio = Boolean(limpo.obrigatorio);
      // Quem editou conferiu: o requisito já fica validado, e o registro mostra que foi ajuste humano.
      limpo.status_validacao = limpo.status_validacao || 'validado';
      limpo.extraido_por = `${atual.extraido_por || 'IA'} · editado por ${usuario?.email || 'usuário'}`;
    }
    const salvo = await repo.atualizar('requisitos', id, limpo);
    const verbo = limpo.status_validacao === 'validado' ? (editouRegra ? 'corrigido e validado' : 'validado') : limpo.status_validacao === 'rejeitado' ? 'rejeitado' : limpo.status_validacao === 'pendente' ? 'voltou para pendente' : 'editado';
    await anotar(atual.pregao_id, 'requisito_alterado', `Requisito ${atual.codigo} ${verbo}.`, editouRegra ? { antes: Object.fromEntries(Object.keys(limpo).map((k) => [k, atual[k] ?? null])), depois: limpo } : null);
    return salvo;
  }
  // "Validar todos desta aba": geral, lote_N (comuns + itens do lote), número do item ou habilitação.
  async function validarTodos(pregaoId, aba) {
    const [reqs, itens] = await Promise.all([repo.buscar('requisitos', { pregao_id: pregaoId, status_validacao: 'pendente' }), repo.buscar('itens', { pregao_id: pregaoId })]);
    const loteDoItem = Object.fromEntries(itens.map((i) => [i.numero, String(i.lote || i.numero)]));
    const tecnico = (r) => r.categoria !== 'HABILITACAO';
    const filtro = aba === undefined || aba === null ? () => true
      : aba === 'habilitacao' ? (r) => r.categoria === 'HABILITACAO'
      : aba === 'geral' ? (r) => tecnico(r) && r.item_numero == null && !r.lote
      : String(aba).startsWith('lote_') ? (r) => tecnico(r) && (String(r.lote) === String(aba).slice(5) || (r.item_numero != null && loteDoItem[r.item_numero] === String(aba).slice(5)))
      : (r) => tecnico(r) && r.item_numero === String(aba);
    const alvo = reqs.filter(filtro);
    for (const r of alvo) await repo.atualizar('requisitos', r.id, { status_validacao: 'validado' });
    if (alvo.length) await anotar(pregaoId, 'requisitos_validados', `${alvo.length} requisito(s) validados de uma vez${aba ? ` (aba ${aba})` : ''}.`);
    return { validados: alvo.length };
  }
  // Critério do pregão para informação ausente na proposta. Mudar exige rodar a análise de novo.
  async function definirCriterioAusencia(pregaoId, ausenciaReprova) {
    if (!(await repo.obter('pregoes', pregaoId))) throw new ErroUso('Licitação não encontrada.', 404);
    return repo.atualizar('pregoes', pregaoId, { ausencia_reprova: Boolean(ausenciaReprova), atualizado_em: new Date().toISOString() });
  }
  async function aplicarRevisao(atual, { status, parecer }, usuario) {
    return repo.atualizar('avaliacoes', atual.id, {
      status: status || atual.status, revisao_status: status && status !== atual.status ? 'corrigido' : 'confirmado',
      // Sem parecer novo (atalho de teclado, lote), mantém o que já estava escrito.
      revisao_parecer: parecer !== undefined ? parecer : (atual.revisao_parecer ?? null), revisao_usuario: usuario.id, revisao_em: new Date().toISOString(),
    });
  }
  async function descreverLinha(av) {
    const [req, ip] = await Promise.all([repo.obter('requisitos', av.requisito_id), repo.obter('itens_proposta', av.item_proposta_id)]);
    const prop = ip && await repo.obter('propostas', ip.proposta_id);
    return { codigo: req?.codigo || 'requisito', empresa: prop ? await nomeEmpresa(prop.fornecedor_id) : 'empresa', item: ip?.item_numero ?? null };
  }
  async function revisarAvaliacao(id, { status, parecer }, usuario) {
    if (status && !Object.values(STATUS).includes(status)) throw new ErroUso('Status inválido.');
    const atual = await repo.obter('avaliacoes', id);
    if (!atual) throw new ErroUso('Avaliação não encontrada.', 404);
    const salvo = await aplicarRevisao(atual, { status, parecer }, usuario);
    const d = await descreverLinha(atual);
    await anotar(atual.pregao_id, 'linha_revisada', status && status !== atual.status
      ? `${d.codigo} (${d.empresa}${d.item ? `, item ${d.item}` : ''}): ${atual.status} → ${status}.${parecer ? ` Parecer: ${parecer}` : ''}`
      : `${d.codigo} (${d.empresa}${d.item ? `, item ${d.item}` : ''}): ${atual.status} confirmado.${parecer ? ` Parecer: ${parecer}` : ''}`,
    { status_antes: atual.status, status_depois: status || atual.status, parecer: parecer ?? null });
    return salvo;
  }
  // Revisão em lote: confirma o status sugerido (sem status) ou troca todas as linhas escolhidas para um status.
  async function revisarLote(pregaoId, { ids, status, parecer }, usuario) {
    if (!Array.isArray(ids) || !ids.length) throw new ErroUso('Escolha ao menos uma linha.');
    if (ids.length > 500) throw new ErroUso('No máximo 500 linhas por vez.');
    if (status && !Object.values(STATUS).includes(status)) throw new ErroUso('Status inválido.');
    const linhas = [];
    for (const id of ids) {
      const a = await repo.obter('avaliacoes', id);
      if (!a || a.pregao_id !== pregaoId) throw new ErroUso('Alguma linha escolhida não pertence a esta licitação.', 404);
      linhas.push(a);
    }
    for (const a of linhas) await aplicarRevisao(a, { status, parecer }, usuario);
    const trocadas = status ? linhas.filter((a) => a.status !== status).length : 0;
    await anotar(pregaoId, 'revisao_em_lote', status
      ? `${linhas.length} linha(s) revisadas de uma vez como ${status} (${trocadas} mudaram de status).${parecer ? ` Parecer: ${parecer}` : ''}`
      : `${linhas.length} linha(s) confirmadas de uma vez com o status sugerido.${parecer ? ` Parecer: ${parecer}` : ''}`,
    { ids, status: status || null });
    return { revisadas: linhas.length, mudaram: trocadas };
  }
  async function corrigirDepara(id, especificacaoId, usuario) {
    const dp = await repo.obter('depara', id);
    if (!dp) throw new ErroUso('Par não encontrado.', 404);
    const req = await repo.obter('requisitos', dp.requisito_id);
    const nova = especificacaoId ? await repo.obter('especificacoes', especificacaoId) : null;
    const antiga = dp.especificacao_id ? await repo.obter('especificacoes', dp.especificacao_id) : null;
    const reg = (spec, corresponde) => repo.inserir('exemplos_treino', { pregao_id: dp.pregao_id, dados: {
      requisito: { secao: req.secao, atributo: req.atributo, trecho: req.origem?.trecho },
      especificacao: { secao: spec.secao_declarada, atributo: spec.atributo_declarado, trecho: spec.origem?.trecho },
      corresponde, validado_por: usuario.email } });
    if (antiga && antiga.id !== nova?.id) await reg(antiga, false); // par recusado também ensina a rede
    if (nova) await reg(nova, true);
    const salvo = await repo.atualizar('depara', id, { especificacao_id: nova?.id ?? null, metodo: 'humano', validado_por: usuario.id, confianca: 1 });
    await anotar(dp.pregao_id ?? req?.pregao_id, 'depara_corrigido', `De-para corrigido à mão: ${req?.codigo || 'requisito'} agora ligado a "${nova?.atributo || nova?.texto || 'nenhuma especificação'}"${antiga ? ` (antes: "${antiga.atributo || antiga.texto}")` : ''}.`);
    return salvo;
  }
  async function exportarTreinoJsonl() {
    return (await repo.buscar('exemplos_treino')).map((e) => JSON.stringify(e.dados)).join('\n');
  }
  async function painelIA(pregaoId) {
    const todas = await repo.buscar('execucoes_ia', {});
    const ex = pregaoId ? todas.filter((e) => e.pregao_id === pregaoId) : todas;
    // Custo estimado por licitação e por tarefa (preços em PRECOS_IA no .env).
    const licitacoes = Object.fromEntries((await repo.buscar('pregoes', {})).map((p) => [p.id, p]));
    const custos = resumirCustos(todas, config.precosIa, (id) => (licitacoes[id] ? rotuloCurto(licitacoes[id]) : 'Licitação excluída'));
    const custosDaSelecao = pregaoId ? resumirCustos(ex, config.precosIa).por_tarefa : custos.por_tarefa;
    const porAlias = {};
    for (const e of ex) {
      const p = porAlias[e.alias] || (porAlias[e.alias] = { alias: e.alias, chamadas: 0, ok: 0, erros: 0, invalidas: 0, puladas: 0, tokens: 0, latencia_ms: 0 });
      // "pulado" = a IA nem foi chamada (pausa ou cota); não conta como chamada nem entra na média de tempo.
      if (e.status === 'pulado') { p.puladas += 1; continue; }
      p.chamadas += 1; p.tokens += e.tokens || 0; p.latencia_ms += e.latencia_ms || 0;
      if (e.status === 'ok') p.ok += 1; else if (e.status === 'invalido') p.invalidas += 1; else p.erros += 1;
      p.hoje = (p.hoje || 0) + (Date.now() - new Date(e.criado_em) < 86400000 ? 1 : 0);
    }
    // Quem está por trás de cada frente: o modelo que de fato respondeu (o New API devolve o nome real).
    const ordenadas = [...ex].sort((a, b) => String(a.criado_em).localeCompare(String(b.criado_em)));
    const nomeAmigavel = (m) => {
      const t = String(m || '').toLowerCase();
      if (t.includes('deepseek')) return 'DeepSeek';
      if (/claude|sonnet|haiku|opus/.test(t)) return 'Claude';
      if (t.includes('gemini')) return 'Gemini';
      if (t.includes('qwen')) return 'Qwen (Ollama)';
      if (/gpt-|\bo\d/.test(t)) return 'GPT (OpenAI)';
      return m || null;
    };
    // Sem crédito: a última chamada do alias nas últimas 2 horas foi recusada por falta de crédito.
    const semCredito = (alias) => {
      const ultima = [...ordenadas].reverse().find((e) => e.alias === alias && e.status !== 'pulado');
      return ultima && ultima.status === 'erro' && SEM_CREDITO.test(String(ultima.erro || '')) && Date.now() - new Date(ultima.criado_em) < 7200000 ? ultima : null;
    };
    const frentes = ['ia-leve', 'ia-media', 'ia-forte'].map((alias) => {
      const doAlias = ordenadas.filter((e) => e.alias === alias && e.modelo && e.modelo !== alias);
      const modelo = doAlias.at(-1)?.modelo || null;
      const configuradaNuvem = config.aliasesNuvem.includes(alias);
      const respondeuNuvem = MODELO_DE_NUVEM.test(String(modelo || ''));
      const nuvem = configuradaNuvem || respondeuNuvem;
      const soPublicos = config.aliasesSoPublicos.includes(alias);
      const gratuita = !nuvem || (alias === 'ia-leve' && /gemini/i.test(String(modelo || 'gemini')));
      return {
        alias, modelo, nome: nomeAmigavel(modelo), nuvem, so_publicos: soPublicos, pago: !gratuita,
        descricao: [
          nomeAmigavel(modelo) || (alias === 'ia-leve' ? 'Gemini Flash-Lite' : alias === 'ia-forte' ? 'IA forte' : (configuradaNuvem ? 'IA na nuvem' : 'IA local')),
          gratuita ? (nuvem ? 'gratuito (com limites)' : 'gratuito, no seu computador') : 'pago',
          soPublicos ? 'só documentos públicos' : nuvem ? 'propostas só mascaradas' : 'propostas não saem do computador',
        ].join(' · '),
        // PERIGO: respondeu com modelo de nuvem, mas o .env diz que é local
        alerta: respondeuNuvem && !configuradaNuvem
          ? `A ${alias} está respondendo com "${modelo}" (nuvem), mas não está em ALIASES_NUVEM no .env. Por segurança o sistema já passou a mascarar as propostas para ela; corrija o .env para ficar permanente.`
          : semCredito(alias)
            ? `A ${alias} está SEM CRÉDITO no provedor (última recusa em ${new Date(semCredito(alias).criado_em).toLocaleString('pt-BR')}). As tarefas dela estão indo para a reserva, que é mais fraca. Ponha crédito no painel de cobrança do provedor (OpenAI: platform.openai.com > Billing).`
            : null,
      };
    });
    return {
      por_alias: Object.values(porAlias).map((p) => ({ ...p, latencia_media_ms: p.chamadas ? Math.round(p.latencia_ms / p.chamadas) : 0 })),
      frentes,
      pagas: frentes.filter((f) => f.pago).map((f) => f.alias),
      ultimas: ex.slice(-60).reverse(),
      custos: { por_licitacao: custos.por_licitacao.slice(0, 30), por_tarefa: custosDaSelecao, precos_configurados: custos.precos_configurados, pregao_id: pregaoId || null },
    };
  }

  return {
    garantirAdmin, entrar, usuarioDoToken, criarUsuario, criarPregao, enviarDocumento, enviarProposta, excluirProposta, editarProposta, pesquisarNaWeb, excluirDocumento, cancelarProcessamento, rankingPorItem, paginaEvidencia, arquivoDocumento, historicoDoPregao, revisarLote, editarLicitacao, analiseDaLicitacao, iniciarAnalise, reprocessarErros,
    painelPregao, progressoPregao, definirCriterioAusencia, definirJulgamento, visaoCompleta, exportarVisaoCompletaCsv, gerarTexto, melhorarTextoComIA, baixarTextoDoc, especificacoesDaProposta, checklist, exportarCsv, atualizarRequisito, validarTodos, revisarAvaliacao, corrigirDepara,
    exportarTreinoJsonl, painelIA,
    listarPregoes: listarPregoesDo, excluirUsuario, situacaoEmail, testarEmail, cadastrarSe, esqueciSenha, redefinirComLink, emailAtivo, pendencias, decidirCadastro, sair, trocarMinhaSenha, listarUsuarios, atualizarUsuario, redefinirSenha, exigirPregao, exigirRegistro, ehAdmin,
    excluirPregao: (id) => repo.remover('pregoes', { id }),
  };
}
