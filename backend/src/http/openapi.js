// Documentação da API no padrão OpenAPI 3, servida em GET /api/openapi.json e mostrada pelo Swagger na aba API do menu Ajuda › FAQ (só administrador).
// A lista de rotas vem do próprio rotas.js: aqui fica só a descrição de cada uma. O teste openapi.test.js
// falha se uma rota nova não for descrita aqui (ou se sobrar descrição de rota que não existe mais).
import { ESQUEMAS_TABELAS } from './openapi-esquemas.js';

const ref = (nome) => ({ $ref: `#/components/schemas/${nome}` });
const lista = (itens) => ({ type: 'array', items: itens });
const obj = (properties, required = [], extra = {}) => ({ type: 'object', properties, ...(required.length ? { required } : {}), ...extra });
const txt = (description, extra = {}) => ({ type: 'string', description, ...extra });
const int = (description) => ({ type: 'integer', description });
const bool = (description) => ({ type: 'boolean', description });
const livre = (description) => ({ type: 'object', additionalProperties: true, description });

const STATUS_AVALIACAO = ['ATENDE', 'NÃO ATENDE', 'PARCIAL', 'NÃO COMPROVADO', 'VAGO', 'VERIFICAR EXTERNAMENTE', 'REVISAR'];
const MODALIDADES = ['pregao', 'concorrencia', 'concurso', 'leilao', 'dialogo_competitivo'];
const TIPOS_REQUISITO = ['numerico', 'faixa', 'booleano', 'opcao', 'norma', 'condicional', 'texto_livre', 'verificacao_externa', 'campos_proposta'];

// ------------------------------------------------------------------ esquemas próprios da API
const ESQUEMAS_API = {
  Erro: obj({ erro: txt('Mensagem para mostrar ao usuário.') }, ['erro'], { example: { erro: 'Sessão expirada. Entre novamente.' } }),
  Ok: obj({ ok: { type: 'boolean', example: true } }, ['ok']),
  Mensagem: obj({ ok: { type: 'boolean' }, mensagem: txt('Texto para mostrar ao usuário.') }),
  Usuario: obj({
    id: { type: 'string', format: 'uuid' },
    nome: txt('Nome completo.'),
    email: txt('E-mail de acesso.', { format: 'email' }),
    perfil: txt('Perfil gravado no banco: admin (Administrador) ou licitante (Equipe).', { enum: ['admin', 'licitante'] }),
    perfil_nome: txt('Perfil como aparece na tela.', { enum: ['Administrador', 'Equipe'] }),
    ativo: bool('Falso: o acesso foi desativado pelo administrador.'),
    trocar_senha: bool('Verdadeiro: entrou com senha temporária e precisa trocá-la antes de usar o sistema.'),
    ultimo_acesso: { type: 'string', format: 'date-time', nullable: true },
    criado_em: { type: 'string', format: 'date-time' },
    aprovacao: txt('Situação do cadastro feito pela própria pessoa.', { enum: ['pendente', 'aprovado', 'recusado'] }),
  }, ['id', 'nome', 'email', 'perfil', 'ativo']),
  Sessao: obj({
    token: txt('Token da sessão (64 caracteres hexadecimais), válido por 12 horas. Envie no cabeçalho Authorization: Bearer <token>.', { example: '3f1c…(64 caracteres)' }),
    usuario: ref('Usuario'),
  }, ['token', 'usuario']),
  SenhaTemporaria: obj({
    usuario: ref('Usuario'),
    senha_temporaria: txt('Senha temporária, mostrada uma única vez ao administrador.', { example: 'Ab3k-Xy7m-Q2pz' }),
  }, ['usuario', 'senha_temporaria']),
  ...ESQUEMAS_TABELAS,
};
// A listagem de licitações acrescenta dois campos à linha da tabela.
ESQUEMAS_API.LicitacaoNaLista = {
  allOf: [ref('Licitacao'), obj({ criado_por_nome: txt('Nome de quem cadastrou.', { nullable: true }), pode_excluir: bool('Verdadeiro para quem criou e para administradores.') })],
};

// ------------------------------------------------------------------ corpos que se repetem
const LINHA_CHECKLIST = 'Linha do checklist (requisito x item ofertado) com status, justificativa, evidência e revisão humana.';
const arquivoPdf = { type: 'string', format: 'binary', description: 'Arquivo PDF.' };

// ------------------------------------------------------------------ descrição de cada rota
// tag, resumo, descricao, corpo (esquema JSON), form (multipart), consulta (parâmetros ?x=), resposta (esquema) ou arquivo (tipo)
const ROTAS = {
  // ---------------------------------------------------------------- sessão
  'GET /api/saude': { tag: 'Sessão', resumo: 'Confere se a API está no ar', resposta: obj({ status: { type: 'string', example: 'ok' } }) },
  'POST /api/login': {
    tag: 'Sessão', resumo: 'Entrar (gera o token da sessão)',
    descricao: 'Depois de 5 senhas erradas seguidas, o e-mail fica bloqueado por 15 minutos (429). No Swagger, o token devolvido é guardado sozinho: as próximas chamadas já vão autenticadas.',
    corpo: obj({ email: txt('E-mail de acesso.', { format: 'email', example: 'admin@spaguas.sp.gov.br' }), senha: txt('Senha.', { format: 'password' }) }, ['email', 'senha']),
    resposta: ref('Sessao'), erros: [401, 403, 429],
  },
  'POST /api/sair': { tag: 'Sessão', resumo: 'Sair (encerra a sessão do token enviado)', resposta: ref('Ok') },
  'POST /api/cadastro': {
    tag: 'Sessão', resumo: 'Pedir cadastro', descricao: 'A pessoa só entra depois que um administrador aprovar. Limite de 5 pedidos por hora por IP.',
    corpo: obj({ nome: txt('Nome completo.'), email: txt('E-mail.', { format: 'email' }), senha: txt('Senha (8 a 128 caracteres, com letras e números, sem conter o e-mail).', { format: 'password' }) }, ['nome', 'email', 'senha']),
    resposta: ref('Mensagem'), erros: [429],
  },
  'POST /api/esqueci-senha': {
    tag: 'Sessão', resumo: 'Pedir link para criar nova senha',
    descricao: 'A resposta é a mesma exista ou não o e-mail (não revela quem tem cadastro). Sem e-mail configurado, o pedido vai para o administrador.',
    corpo: obj({ email: txt('E-mail de acesso.', { format: 'email' }) }, ['email']), resposta: ref('Mensagem'), erros: [429],
  },
  'POST /api/redefinir-senha': {
    tag: 'Sessão', resumo: 'Criar nova senha com o link do e-mail',
    corpo: obj({ token: txt('Código do link recebido por e-mail (64 caracteres hexadecimais).'), nova: txt('Nova senha.', { format: 'password' }) }, ['token', 'nova']),
    resposta: ref('Mensagem'), erros: [429],
  },
  'GET /api/eu': { tag: 'Sessão', resumo: 'Usuário da sessão atual', resposta: ref('Usuario') },
  'GET /api/versao': { tag: 'Sessão', resumo: 'Versão da API em execução', descricao: 'Usada pelo rodapé e pelo atualizar.ps1.', resposta: obj({ versao: txt('Versão.', { example: '2026-12-03-v23' }), iniciado_em: { type: 'string', format: 'date-time' } }) },
  'POST /api/eu/senha': {
    tag: 'Sessão', resumo: 'Trocar a própria senha',
    corpo: obj({ atual: txt('Senha atual (ou a temporária).', { format: 'password' }), nova: txt('Nova senha.', { format: 'password' }) }, ['atual', 'nova']),
    resposta: ref('Ok'),
  },

  // ---------------------------------------------------------------- usuários
  'GET /api/usuarios': { tag: 'Usuários', resumo: 'Listar usuários aprovados', resposta: lista({ allOf: [ref('Usuario'), obj({ pregoes_criados: int('Quantas licitações a pessoa cadastrou.') })] }) },
  'POST /api/usuarios': {
    tag: 'Usuários', resumo: 'Criar usuário (gera senha temporária)',
    corpo: obj({ nome: txt('Nome completo.'), email: txt('E-mail.', { format: 'email' }), perfil: txt('Perfil.', { enum: ['licitante', 'admin'], default: 'licitante' }) }, ['nome', 'email']),
    resposta: ref('SenhaTemporaria'),
  },
  'PATCH /api/usuarios/:id': {
    tag: 'Usuários', resumo: 'Alterar nome, perfil ou ativo', descricao: 'Envie só os campos que mudam. O sistema não deixa ficar sem nenhum administrador ativo.',
    corpo: obj({ nome: txt('Nome.'), perfil: txt('Perfil.', { enum: ['licitante', 'admin'] }), ativo: bool('Falso desativa o acesso e derruba as sessões abertas.') }),
    resposta: ref('Usuario'),
  },
  'POST /api/usuarios/:id/redefinir-senha': { tag: 'Usuários', resumo: 'Gerar nova senha temporária', resposta: ref('SenhaTemporaria') },
  'DELETE /api/usuarios/:id': {
    tag: 'Usuários', resumo: 'Excluir usuário', descricao: 'As licitações da pessoa passam para o administrador que excluiu.',
    resposta: obj({ ok: { type: 'boolean' }, email: txt('E-mail excluído.'), nome: txt('Nome excluído.'), pregoes_transferidos: int('Licitações que mudaram de dono.') }),
  },
  'GET /api/pendencias': {
    tag: 'Usuários', resumo: 'Cadastros e pedidos de senha esperando o administrador',
    resposta: obj({ cadastros: lista(ref('Usuario')), pedidos_senha: lista(obj({ id: { type: 'string', format: 'uuid' }, pedido_em: { type: 'string', format: 'date-time' }, usuario: ref('Usuario') })), total: int('Total de pendências.') }),
  },
  'GET /api/email/situacao': { tag: 'Usuários', resumo: 'Situação do envio de e-mail', resposta: livre('ativo, últimos envios e e-mail que recebe os avisos (avisos_para).') },
  'POST /api/email/teste': {
    tag: 'Usuários', resumo: 'Enviar e-mail de teste', corpo: obj({ para: txt('Destino. Sem ele, vai para o e-mail de quem pediu.', { format: 'email' }) }),
    resposta: ref('Mensagem'), erros: [502],
  },
  'POST /api/usuarios/:id/aprovar': { tag: 'Usuários', resumo: 'Aprovar cadastro (entra como Equipe)', resposta: ref('Usuario') },
  'POST /api/usuarios/:id/recusar': { tag: 'Usuários', resumo: 'Recusar cadastro', resposta: ref('Usuario') },

  // ---------------------------------------------------------------- licitações
  'GET /api/pregoes': { tag: 'Licitações', resumo: 'Listar licitações (mais recente primeiro)', resposta: lista(ref('LicitacaoNaLista')) },
  'POST /api/pregoes': {
    tag: 'Licitações', resumo: 'Cadastrar licitação', descricao: 'Modalidade e forma podem ficar em branco: o sistema lê do título do edital.',
    corpo: obj({ nome: txt('Nome para identificar na tela.', { example: 'Pregão 54/2026 · Mobiliário' }), modalidade: txt('Modalidade.', { enum: MODALIDADES, nullable: true }), forma: txt('Forma.', { enum: ['eletronica', 'presencial'], nullable: true }) }, ['nome']),
    resposta: ref('Licitacao'),
  },
  'GET /api/pregoes/:id': {
    tag: 'Licitações', resumo: 'Painel da licitação',
    descricao: 'Tudo o que a tela da licitação mostra: dados, documentos, partes, itens, conflitos, requisitos, cobertura, tarefas e propostas.',
    resposta: obj({
      pregao: ref('Licitacao'), documentos: lista(ref('Documento')), partes: lista(ref('ParteDocumento')), itens: lista(ref('Item')), conflitos: lista(ref('Conflito')),
      estrutura: livre('Grupos e itens como o edital organiza.'), requisitos: lista(ref('Requisito')), cobertura: livre('Quantos requisitos cada item tem.'),
      tarefas: lista(ref('Tarefa')), propostas: lista(ref('Proposta')), pode_excluir: bool('Verdadeiro para quem criou e para administradores.'),
    }),
  },
  'PATCH /api/pregoes/:id': {
    tag: 'Licitações', resumo: 'Corrigir dados da licitação', descricao: 'Envie só os campos que mudam. Cada mudança vai para o histórico.',
    corpo: obj({ nome: txt('Nome.'), modalidade: txt('Modalidade.', { enum: MODALIDADES, nullable: true }), forma: txt('Forma.', { enum: ['eletronica', 'presencial'], nullable: true }), numero: txt('Número (até 40 caracteres).', { nullable: true }), processo: txt('Processo SEI (até 60 caracteres).', { nullable: true }) }),
    resposta: ref('Licitacao'),
  },
  'DELETE /api/pregoes/:id': { tag: 'Licitações', resumo: 'Excluir licitação', descricao: 'Só quem criou ou um administrador. Apaga em cascata documentos, requisitos, propostas e resultados.', resposta: ref('Ok') },
  'POST /api/pregoes/:id/documentos': {
    tag: 'Documentos', resumo: 'Enviar edital, TR ou anexos', descricao: 'Cada PDF entra na fila de leitura. O mesmo PDF enviado de novo não duplica.',
    form: obj({ papel: txt('Papel dos arquivos.', { enum: ['edital', 'tr', 'anexo'], default: 'edital' }), arquivos: lista(arquivoPdf) }, ['arquivos']),
    resposta: lista(ref('Documento')), erros: [413],
  },
  'POST /api/pregoes/:id/propostas': {
    tag: 'Propostas', resumo: 'Enviar proposta de uma empresa',
    descricao: 'Se a empresa já enviou documento nesta licitação, informe modo = complementar (soma aos anteriores) ou substituir (com substitui_id); sem isso a resposta é 409.',
    form: obj({
      arquivo: arquivoPdf, cnpj: txt('CNPJ da empresa (14 caracteres, com ou sem pontuação).'), razao_social: txt('Razão social.'),
      modo: txt('Quando a empresa já enviou documento.', { enum: ['complementar', 'substituir'] }), substitui_id: txt('Proposta que o novo PDF substitui (modo substituir).', { format: 'uuid' }),
      itens_disputados: txt('Itens que a empresa disputa: lista JSON ["1","2"] ou separada por vírgula. Vazio: todos.'),
    }, ['arquivo', 'cnpj']),
    resposta: ref('Proposta'), erros: [409, 413],
  },
  'POST /api/pregoes/:id/requisitos/validar-todos': {
    tag: 'Requisitos', resumo: 'Validar de uma vez os requisitos pendentes',
    corpo: obj({ item_numero: txt('Aba: número do item, "geral", "habilitacao" ou "lote_<código>". Sem ele, valida todos.', { nullable: true }) }),
    resposta: obj({ validados: int('Quantos requisitos foram validados.') }),
  },
  'POST /api/pregoes/:id/analisar': { tag: 'Análise', resumo: 'Iniciar a análise das propostas', resposta: obj({ agendadas: int('Tarefas colocadas na fila.') }) },
  'PATCH /api/pregoes/:id/julgamento': {
    tag: 'Análise', resumo: 'Definir julgamento por item ou por grupo',
    corpo: obj({ por_lote: { type: 'boolean', nullable: true, description: 'Verdadeiro: por grupo. Falso: por item. Nulo: volta ao que foi lido do edital.' } }),
    resposta: ref('Licitacao'),
  },
  'PATCH /api/pregoes/:id/criterio-ausencia': {
    tag: 'Análise', resumo: 'Informação ausente na proposta reprova?', descricao: 'Mudar exige rodar a análise de novo.',
    corpo: obj({ ausencia_reprova: bool('Verdadeiro: ausência vira NÃO ATENDE. Falso: vira NÃO COMPROVADO.') }, ['ausencia_reprova']), resposta: ref('Licitacao'),
  },
  'GET /api/pregoes/:id/ranking': {
    tag: 'Análise', resumo: 'Ranking por item',
    resposta: obj({ pregao: livre('id, nome, número, processo, modalidade e forma.'), julgamento_por_lote: { type: 'boolean' }, analisado: bool('Verdadeiro quando já há resultado.'), itens: lista(livre('Item com as empresas que o ofertaram, da mais próxima do edital à mais distante.')) }),
  },
  'GET /api/pregoes/:id/analise': { tag: 'Análise', resumo: 'Análise da licitação', descricao: 'Aderência de cada empresa, falhas em comum, itens em risco, preços e histórico das empresas em outras licitações.', resposta: livre('Resultado de nucleo/analise.js.') },
  'POST /api/pregoes/:id/cancelar': { tag: 'Análise', resumo: 'Parar o processamento em andamento', resposta: obj({ canceladas: int('Tarefas canceladas.') }) },
  'POST /api/pregoes/:id/reprocessar-erros': { tag: 'Análise', resumo: 'Tentar de novo as tarefas que deram erro', resposta: obj({ reagendadas: int('Tarefas colocadas de novo na fila.') }) },
  'GET /api/pregoes/:id/checklist': {
    tag: 'Análise', resumo: 'Checklist por item ofertado',
    resposta: lista(obj({
      item_proposta_id: { type: 'string', format: 'uuid' }, item: txt('Número do item.'), descricao_item: txt('Descrição no TR.', { nullable: true }),
      fornecedor: ref('Fornecedor'), marca: txt('Marca.', { nullable: true }), modelo: txt('Modelo.', { nullable: true }), valor_unitario: { type: 'number', nullable: true },
      resumo: txt('Resumo do resultado.'), faltantes: int('Requisitos sem resposta na proposta.'), contagem: livre('Quantidade de linhas por status.'),
      linhas: lista(livre(LINHA_CHECKLIST)),
    })),
  },
  'GET /api/pregoes/:id/visao-completa': {
    tag: 'Análise', resumo: 'Visão completa por empresa', descricao: 'Todos os requisitos validados (gerais, itens e habilitação), cada um com um resultado. Item não ofertado aparece como NÃO OFERTADO.',
    resposta: lista(obj({
      proposta_id: { type: 'string', format: 'uuid' }, fornecedor: ref('Fornecedor'), itens_ofertados: lista({ type: 'string' }), total: int('Total de linhas.'),
      resumo: txt('Resumo.'), contagem: livre('Linhas por status.'), grupos: lista(livre('Grupo com total e contagem.')), linhas: lista(livre(LINHA_CHECKLIST)),
    })),
  },
  'GET /api/pregoes/:id/progresso': {
    tag: 'Análise', resumo: 'Progresso do processamento',
    resposta: obj({ ativo: bool('Verdadeiro enquanto há tarefas na fila.'), percentual: int('0 a 100.'), total: int('Tarefas do lote.'), concluidas: int('Concluídas.'), erros: int('Com erro.'), tarefas: lista(livre('Tarefa com tipo, título e situação.')) }),
  },
  'GET /api/pregoes/:id/visao-completa.csv': { tag: 'Exportações', resumo: 'Baixar a visão completa em CSV', arquivo: 'text/csv' },
  'GET /api/pregoes/:id/checklist.csv': { tag: 'Exportações', resumo: 'Baixar o checklist em CSV', arquivo: 'text/csv' },
  'GET /api/pregoes/:id/historico': { tag: 'Licitações', resumo: 'Histórico da licitação (até 1.000 registros, mais recente primeiro)', resposta: lista(ref('Historico')) },
  'POST /api/pregoes/:id/avaliacoes/revisar-lote': {
    tag: 'Análise', resumo: 'Revisar várias linhas do checklist de uma vez', descricao: 'Sem status, confirma o status sugerido pela IA. Com status, troca todas as linhas escolhidas.',
    corpo: obj({ ids: { ...lista({ type: 'string', format: 'uuid' }), maxItems: 500, description: 'Linhas (avaliacoes.id), até 500.' }, status: txt('Novo status.', { enum: STATUS_AVALIACAO }), parecer: txt('Parecer do revisor.') }, ['ids']),
    resposta: obj({ revisadas: int('Linhas revisadas.'), mudaram: int('Linhas que mudaram de status.') }),
  },

  // ---------------------------------------------------------------- documentos
  'GET /api/documentos/:id/pagina': {
    tag: 'Documentos', resumo: 'Página do PDF com o trecho destacado (PNG)',
    descricao: 'Cabeçalhos da resposta: X-Encontrado (1 ou 0), X-Pagina, X-Total-Paginas e X-Destaque.',
    consulta: [{ name: 'n', schema: { type: 'integer', minimum: 1, default: 1 }, description: 'Número da página.' }, { name: 'trecho', schema: { type: 'string' }, description: 'Texto a destacar.' }],
    arquivo: 'image/png', erros: [503],
  },
  'GET /api/documentos/:id/pdf': { tag: 'Documentos', resumo: 'Abrir o PDF original', arquivo: 'application/pdf' },
  'DELETE /api/documentos/:id': {
    tag: 'Documentos', resumo: 'Excluir edital, TR ou anexo', descricao: 'A fase preparatória recomeça com os documentos que sobraram.',
    resposta: obj({ excluido: txt('Nome do arquivo excluído.'), relidos: int('Documentos que voltaram para a fila de leitura.') }),
  },

  // ---------------------------------------------------------------- propostas
  'POST /api/propostas/:id/pesquisa-web': {
    tag: 'Propostas', resumo: 'Pesquisar na internet o que a proposta não comprovou', descricao: 'Só funciona com PESQUISA_WEB_ATIVA=true no .env.',
    corpo: obj({ avaliacao_ids: { ...lista({ type: 'string', format: 'uuid' }), description: 'Linhas a pesquisar. Vazio: todas as da empresa.' } }),
    resposta: obj({ agendadas: int('Pesquisas colocadas na fila.') }),
  },
  'PATCH /api/propostas/:id': {
    tag: 'Propostas', resumo: 'Corrigir dados da proposta', descricao: 'Mudar CNPJ ou o número de um item ofertado apaga os resultados daquela empresa (resultados_apagados).',
    corpo: obj({
      cnpj: txt('CNPJ.'), razao_social: txt('Razão social.', { nullable: true }), itens_disputados: { ...lista({ type: 'string' }), nullable: true, description: 'Itens disputados.' },
      garantia_meses: { type: 'integer', nullable: true }, prazo_entrega_dias: { type: 'integer', nullable: true }, validade_dias: { type: 'integer', nullable: true },
      itens: lista(obj({ id: { type: 'string', format: 'uuid', description: 'itens_proposta.id' }, item_numero: txt('Número do item.'), marca: txt('Marca.'), fabricante: txt('Fabricante.'), modelo: txt('Modelo.'), quantidade: { type: 'number' }, valor_unitario: { type: 'number' } }, ['id'])),
    }),
    resposta: obj({ ok: { type: 'boolean' }, resultados_apagados: bool('Verdadeiro quando a análise da empresa precisa rodar de novo.') }), erros: [409],
  },
  'DELETE /api/propostas/:id': {
    tag: 'Propostas', resumo: 'Excluir documento da empresa (ou a empresa inteira)',
    consulta: [{ name: 'empresa', schema: { type: 'string', enum: ['1'] }, description: '1: apaga todos os documentos da empresa nesta licitação.' }],
    resposta: obj({ excluidas: int('Documentos apagados.'), restantes: int('Documentos que ficaram.') }),
  },
  'GET /api/propostas/:id/especificacoes': {
    tag: 'Propostas', resumo: 'Itens ofertados e características declaradas',
    resposta: lista({ allOf: [ref('ItemOfertado'), obj({ especificacoes: lista(ref('Especificacao')) })] }),
  },
  'POST /api/propostas/:id/texto': {
    tag: 'Propostas', resumo: 'Gerar texto de recusa ou de diligência',
    corpo: obj({ tipo: txt('Tipo de texto.', { enum: ['recusa', 'diligencia'], default: 'recusa' }), incluir_pendencias: { type: 'boolean', default: false, description: 'Inclui também o que está pendente de revisão.' } }),
    resposta: livre('texto e os dados usados para montá-lo.'),
  },
  'POST /api/propostas/:id/texto/ia': {
    tag: 'Propostas', resumo: 'Melhorar a redação do texto com a IA', descricao: 'Os códigos dos requisitos entre colchetes precisam continuar no texto.',
    corpo: obj({ texto: txt('Texto gerado.'), codigos: { ...lista({ type: 'string' }), description: 'Códigos que não podem sumir.' } }, ['texto']),
    resposta: obj({ texto: txt('Texto melhorado.'), alias: txt('IA que respondeu.') }),
  },
  'PATCH /api/requisitos/:id': {
    tag: 'Requisitos', resumo: 'Validar, rejeitar ou corrigir um requisito', descricao: 'Corrigir a regra já valida o requisito.',
    corpo: obj({
      status_validacao: txt('Situação.', { enum: ['pendente', 'validado', 'rejeitado'] }), atributo: txt('Característica avaliada.'), tipo: txt('Tipo.', { enum: TIPOS_REQUISITO }),
      operador: txt('Operador (requisito numérico).', { enum: ['>=', '<=', '=', '>', '<'] }), valor: {}, valor_min: { type: 'number' }, valor_max: { type: 'number' }, unidade: txt('Unidade.'),
      opcoes: lista({ type: 'string' }), obrigatorio: { type: 'boolean' }, condicao: txt('Condição (requisito condicional).'),
    }),
    resposta: ref('Requisito'),
  },
  'PATCH /api/avaliacoes/:id': {
    tag: 'Análise', resumo: 'Revisar uma linha do checklist', descricao: 'Sem status, confirma o sugerido pela IA. Com status diferente, marca a linha como corrigida.',
    corpo: obj({ status: txt('Novo status.', { enum: STATUS_AVALIACAO }), parecer: txt('Parecer do revisor.') }), resposta: ref('Avaliacao'),
  },
  'PATCH /api/depara/:id': {
    tag: 'Análise', resumo: 'Corrigir o de-para (qual especificação responde ao requisito)',
    corpo: obj({ especificacao_id: { type: 'string', format: 'uuid', nullable: true, description: 'Especificação certa. Nulo: a proposta não responde a este requisito.' } }),
    resposta: ref('Depara'),
  },
  'POST /api/texto.doc': {
    tag: 'Exportações', resumo: 'Baixar o texto em .doc (abre no Word)',
    corpo: obj({ texto: txt('Texto.'), tipo: txt('Define o título e o nome do arquivo.', { enum: ['recusa', 'diligencia'] }) }, ['texto']),
    arquivo: 'application/msword',
  },

  // ---------------------------------------------------------------- segurança
  'GET /api/seguranca/resumo': { tag: 'Segurança', resumo: 'Resumo do monitor de segurança', resposta: livre('Contagens das últimas 24 h, IPs mais suspeitos, bloqueios ativos e situação do bloqueio automático.') },
  'GET /api/seguranca/eventos': {
    tag: 'Segurança', resumo: 'Eventos de segurança (mais recente primeiro)',
    consulta: [
      { name: 'tipo', schema: { type: 'string', enum: ['login_ok', 'login_falhou', 'forca_bruta', 'injecao', 'varredura', 'acesso_indevido', 'acesso_negado', 'limite_excedido', 'token_invalido', 'ip_bloqueado', 'auditoria'] } },
      { name: 'gravidade', schema: { type: 'string', enum: ['info', 'baixa', 'media', 'alta'] } },
      { name: 'ip', schema: { type: 'string' } },
      { name: 'limite', schema: { type: 'integer', default: 300 } },
    ],
    resposta: lista(ref('EventoSeguranca')),
  },
  'GET /api/seguranca/eventos.csv': { tag: 'Exportações', resumo: 'Baixar os eventos de segurança em CSV (até 2.000)', arquivo: 'text/csv' },
  'POST /api/seguranca/bloqueios': {
    tag: 'Segurança', resumo: 'Bloquear um IP',
    corpo: obj({ ip: txt('IPv4 ou IPv6.', { example: '203.0.113.7' }), minutos: { type: 'integer', minimum: 5, default: 60, description: 'Duração (5 minutos a 1 ano).' }, motivo: txt('Motivo (até 200 caracteres).') }, ['ip']),
    resposta: ref('BloqueioIp'),
  },
  'POST /api/seguranca/bloqueios/:id/desbloquear': { tag: 'Segurança', resumo: 'Desbloquear um IP', resposta: ref('BloqueioIp') },

  // ---------------------------------------------------------------- IA
  'GET /api/treino.jsonl': { tag: 'IA', resumo: 'Baixar os exemplos de treino (correções humanas) em JSONL', arquivo: 'application/jsonl' },
  // ---------------------------------------------------------------- documentação
  'GET /api/openapi.json': {
    tag: 'Documentação', resumo: 'Esta documentação, no formato OpenAPI 3 (JSON). Só administrador',
    descricao: 'É o arquivo que o Swagger lê. Pode ser importado no Postman, no Insomnia ou em geradores de cliente. É montado na hora a partir das rotas da API, então sempre corresponde à versão que está no ar.',
    resposta: livre('Documento OpenAPI 3.0.'),
  },
  'GET /api/ia/painel': {
    tag: 'IA', resumo: 'Painel das IAs: chamadas, tokens e custos',
    consulta: [{ name: 'pregao', schema: { type: 'string', format: 'uuid' }, description: 'Filtra os custos de uma licitação.' }],
    resposta: obj({ por_alias: lista(livre('Chamadas, erros, tokens e latência média de cada IA.')), frentes: lista(livre('Situação de cada IA.')), pagas: lista({ type: 'string' }), ultimas: lista(ref('ExecucaoIa')), custos: livre('Custo por licitação e por tarefa.') }),
  },
};

const TAGS = [
  ['Sessão', 'Entrar, sair, cadastro e senha. Comece por POST /api/login.'],
  ['Usuários', 'Gestão de usuários e e-mail. Só administrador.'],
  ['Licitações', 'Cadastro, painel e histórico das licitações.'],
  ['Documentos', 'Edital, TR, anexos e a evidência no PDF.'],
  ['Requisitos', 'Validação dos requisitos extraídos.'],
  ['Propostas', 'Propostas das empresas, textos de recusa e diligência.'],
  ['Análise', 'Processamento, checklist, revisão humana e ranking.'],
  ['Exportações', 'Arquivos CSV e .doc.'],
  ['Segurança', 'Monitor de segurança e bloqueio de IP. Só administrador.'],
  ['IA', 'Uso das IAs e exemplos de treino. Só administrador.'],
  ['Documentação', 'O arquivo OpenAPI desta página.'],
];

const NOME_ACESSO = {
  publica: 'Pública (sem login).',
  senha: 'Precisa de login (funciona também com senha temporária).',
  logado: 'Precisa de login.',
  admin: 'Só administrador.',
};
const ERROS = {
  400: 'Pedido inválido (a mensagem diz o que corrigir).', 401: 'Sem sessão ou sessão expirada.', 403: 'Sem permissão (ou precisa trocar a senha temporária).',
  404: 'Não encontrado.', 409: 'Conflito com o que já existe.', 413: 'Envio acima do limite de tamanho.', 429: 'Muitas tentativas. Espere e tente de novo.',
  502: 'O serviço externo (e-mail) falhou.', 503: 'O leitor de PDF não está disponível.',
};

export const chaveRota = (metodo, padrao) => `${metodo} ${padrao}`;
export const ROTAS_DOCUMENTADAS = Object.keys(ROTAS);

// rotas: [{ metodo, padrao, acesso }] tirado do rotas.js
export function gerarOpenApi({ rotas, versao }) {
  const paths = {};
  for (const { metodo, padrao, acesso } of rotas) {
    const d = ROTAS[chaveRota(metodo, padrao)];
    if (!d) continue; // o teste avisa
    const caminho = padrao.replace(/:([a-z_]+)/g, '{$1}');
    const params = [...padrao.matchAll(/:([a-z_]+)/g)].map(([, n]) => ({ name: n, in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }));
    for (const q of d.consulta || []) params.push({ in: 'query', required: false, ...q });
    const respostas = {};
    respostas[200] = d.arquivo
      ? { description: 'Arquivo.', content: { [d.arquivo]: { schema: { type: 'string', format: 'binary' } } } }
      : { description: 'Sucesso.', content: { 'application/json': { schema: d.resposta || {} } } };
    const codigos = new Set([400, ...(d.erros || [])]);
    if (acesso !== 'publica') codigos.add(401);
    if (acesso === 'admin' || acesso === 'logado') codigos.add(403);
    if (params.some((p) => p.in === 'path')) codigos.add(404);
    for (const c of [...codigos].sort()) respostas[c] = { description: ERROS[c], content: { 'application/json': { schema: ref('Erro') } } };
    const op = {
      tags: [d.tag], summary: d.resumo,
      description: [d.descricao, `**Acesso:** ${NOME_ACESSO[acesso]}`].filter(Boolean).join('\n\n'),
      operationId: `${metodo.toLowerCase()}${caminho.replace(/[^a-zA-Z0-9]+(.)?/g, (_, c) => (c ? c.toUpperCase() : ''))}`,
      ...(params.length ? { parameters: params } : {}),
      responses: respostas,
      ...(acesso === 'publica' ? { security: [] } : {}),
    };
    if (d.corpo) op.requestBody = { required: true, content: { 'application/json': { schema: d.corpo } } };
    if (d.form) op.requestBody = { required: true, content: { 'multipart/form-data': { schema: d.form } } };
    (paths[caminho] ||= {})[metodo.toLowerCase()] = op;
  }
  return {
    openapi: '3.0.3',
    info: {
      title: 'API do Sistema de Análise de Propostas de Licitação · SP Águas',
      version: versao,
      description: [
        'API usada pela tela do sistema. Todas as respostas são JSON, menos os arquivos (CSV, PDF, PNG e .doc).',
        '**Como testar:** abra uma rota, clique em *Try it out*, preencha os campos e clique em *Execute*. Dentro do sistema (menu **Ajuda › FAQ**, aba **API (Swagger)**, só para administrador), as chamadas já usam a sua sessão.',
        'Para entrar com outro usuário, execute **Sessão › POST /api/login**: o token devolvido passa a ser usado nas chamadas seguintes desta página. Também é possível colar um token em **Authorize**.',
        'Erros vêm sempre no formato `{ "erro": "mensagem" }`. Os códigos (`{id}`) são UUID; qualquer outro valor responde 404.',
        '**Cuidado:** as chamadas daqui mexem nos dados de verdade do ambiente aberto. Para testar à vontade, use o ambiente de homologação.',
      ].join('\n\n'),
    },
    servers: [{ url: '/', description: 'Este servidor' }],
    tags: TAGS.map(([name, description]) => ({ name, description })),
    security: [{ sessao: [] }],
    paths,
    components: {
      securitySchemes: {
        sessao: { type: 'http', scheme: 'bearer', bearerFormat: 'token de 64 caracteres hexadecimais', description: 'Token devolvido por POST /api/login.' },
      },
      schemas: ESQUEMAS_API,
    },
  };
}
