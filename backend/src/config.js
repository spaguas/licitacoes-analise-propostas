// Lê o arquivo .env (na raiz do projeto ou na pasta backend) sem biblioteca externa.
// Variáveis já definidas no ambiente (ex.: pelo Docker Compose) têm prioridade.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const aqui = path.dirname(fileURLToPath(import.meta.url));
for (const arquivo of [path.resolve(aqui, '../../.env'), path.resolve(aqui, '../.env')]) {
  if (!existsSync(arquivo)) continue;
  for (const linha of readFileSync(arquivo, 'utf8').split(/\r?\n/)) {
    const m = linha.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*(?:#.*)?$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}

const txt = (nome, padrao) => process.env[nome] ?? padrao;
const num = (nome, padrao) => (process.env[nome] !== undefined ? Number(process.env[nome]) : padrao);
// Corta comentário que tenha sobrado no valor ("ia-forte,ia-media   # comentário"): sem isso, o último alias
// da lista viraria "ia-media   # comentário", que não existe, e a IA de reserva nunca seria chamada.
const valor = (nome, padrao) => String(txt(nome, padrao)).split('#')[0].trim(); // sem comentário no fim da linha
const lista = (nome, padrao) => txt(nome, padrao).split('#')[0].split(',').map((s) => s.trim()).filter(Boolean);

// "ia-forte:1.25/10/0.125;ia-media:0.27/1.1" -> { 'ia-forte': { entrada: 1.25, saida: 10, cache: 0.125 }, ... }
export function lerPrecos(texto) {
  const precos = {};
  for (const parte of String(texto || '').split('#')[0].split(';')) {
    const [alias, valores] = parte.split(':').map((x) => x?.trim());
    if (!alias || !valores) continue;
    const [entrada, saida, cache] = valores.split('/').map((v) => Number(String(v).replace(',', '.')));
    if (Number.isFinite(entrada) && Number.isFinite(saida)) precos[alias] = { entrada, saida, cache: Number.isFinite(cache) ? cache : entrada };
  }
  return precos;
}

export const config = {
  ambiente: txt('NODE_ENV', 'development'),
  porta: num('API_PORTA', 3001),
  segredo: txt('APP_SECRET_KEY', 'troque-esta-chave'),
  origens: [...new Set([...lista('APP_ORIGENS_PERMITIDAS', 'http://localhost:5173'), String(process.env.APP_URL_PUBLICA || '').replace(/\/+$/, '')].filter(Boolean))],
  adminEmail: txt('ADMIN_EMAIL', 'admin@spaguas.sp.gov.br'),
  // E-mail (opcional). Sem SMTP_HOST, "esqueci a senha" e cadastros passam só pelo administrador, dentro do sistema.
  smtp: {
    host: txt('SMTP_HOST', ''),
    porta: num('SMTP_PORTA', 587),
    seguro: txt('SMTP_SEGURO', 'false') === 'true',          // true = TLS direto (porta 465); false = STARTTLS
    usuario: txt('SMTP_USUARIO', ''),
    senha: txt('SMTP_SENHA', ''),
    remetente: txt('SMTP_REMETENTE', ''),
    nomeRemetente: txt('SMTP_NOME_REMETENTE', 'SP Águas – Análise de Propostas'),
    ignorarCertificado: txt('SMTP_IGNORAR_CERTIFICADO', 'false') === 'true',
  },
  emailAvisosAdmin: txt('EMAIL_AVISOS_ADMIN', ''),
  // Monitor de segurança (menu Segurança)
  seguranca: {
    bloqueioAutomatico: txt('SEGURANCA_BLOQUEIO_AUTOMATICO', 'true') !== 'false',
    limiteEventos: num('SEGURANCA_LIMITE_EVENTOS', 3),      // eventos graves do mesmo IP em 15 min para bloquear
    minutosBloqueio: num('SEGURANCA_MINUTOS_BLOQUEIO', 60),
    ipsConfiaveis: txt('SEGURANCA_IPS_CONFIAVEIS', ''),     // nunca bloqueados automaticamente (separe por vírgula)
    diasHistorico: num('SEGURANCA_DIAS_HISTORICO', 90),
    avisoEmail: txt('SEGURANCA_AVISO_EMAIL', 'true') !== 'false',
  },            // quem recebe os avisos de cadastro
  urlPublica: txt('APP_URL_PUBLICA', 'http://localhost:8080'), // endereço usado nos links dos e-mails
  adminSenhaInicial: txt('ADMIN_SENHA_INICIAL', ''),
  databaseUrl: txt('DATABASE_URL', ''),
  uploadDir: txt('UPLOAD_DIR', path.resolve(aqui, '../../dados/uploads')),
  maxPdfMb: num('MAX_PDF_MB', 25),
  pdfWorkerUrl: txt('PDF_WORKER_URL', 'http://localhost:8001'),
  pdfWorkerTimeoutMs: num('PDF_WORKER_TIMEOUT_SEGUNDOS', 600) * 1000, // TR grande, com muitas tabelas, passa de 3 min em notebook

  newApi: { url: txt('NEWAPI_BASE_URL', 'http://localhost:3000/v1'), token: txt('NEWAPI_TOKEN', '') },
  aliasesSoPublicos: lista('ALIASES_SO_DOCUMENTOS_PUBLICOS', 'ia-leve'),
  aliasesNuvem: lista('ALIASES_NUVEM', 'ia-leve,ia-forte'),
  // Rotas: "a,b" = a principal e b reserva; "a|b" = divide a carga entre a e b (a outra vira reserva).
  rotas: {
    // Tarefas básicas (linhas curtas e diretas do TR, habilitação): Gemini gratuito; cota estourada -> ia-media -> ia-forte.
    basica: lista('ROTA_BASICA', 'ia-leve,ia-media,ia-forte'),
    e1a_partes: lista('ROTA_E1A_PARTES_EDITAL', 'ia-leve,ia-media'),
    e2_gerais: lista('ROTA_E2_METADADOS', 'ia-leve,ia-media'),
    // Tarefas pesadas: divididas entre a ia-forte e a ia-media, conforme a ocupação de cada uma.
    e3_requisitos: lista('ROTA_E3_REQUISITOS', 'ia-forte|ia-media'),
    e3b_texto_corrido: lista('ROTA_E3B_TEXTO_CORRIDO', 'ia-forte|ia-media'),
    e3b_habilitacao: lista('ROTA_E3B_HABILITACAO', 'ia-leve,ia-media,ia-forte'),
    e4_proposta: lista('ROTA_E4_PROPOSTA', 'ia-media|ia-forte'),
    e5_pares: lista('ROTA_E5_PARES_DUVIDOSOS', 'ia-forte|ia-media'),
    // Julgamento: já usa as duas ao mesmo tempo (principal + segunda opinião). Não divida: as duas opiniões
    // precisam vir de IAs diferentes para a divergência ter sentido.
    e6_texto_livre: lista('ROTA_E6_TEXTO_LIVRE', 'ia-forte,ia-media'),
    e6_segunda: lista('E6_SEGUNDA_OPINIAO', 'ia-media'),
    // Modo econômico (E6_MODO=sob_demanda): a triagem julga tudo; ROTA_E6_TEXTO_LIVRE só confirma o que não deu ATENDE.
    e6_triagem: lista('ROTA_E6_TRIAGEM', 'ia-media,ia-forte'),
  },
  limites: {
    'ia-leve': { simultaneas: num('LEVE_MAX_CONCURRENT', 2), porMinuto: num('LEVE_RPM', 10), porDia: num('LEVE_RPD', 1000), timeoutMs: num('TIMEOUT_LEVE_SEGUNDOS', 60) * 1000 },
    'ia-media': { simultaneas: num('MEDIA_MAX_CONCURRENT', 3), porMinuto: 0, porDia: 0, timeoutMs: num('TIMEOUT_MEDIA_SEGUNDOS', 300) * 1000 },
    'ia-forte': { simultaneas: num('FORTE_MAX_CONCURRENT', 3), porMinuto: 0, porDia: 0, timeoutMs: num('TIMEOUT_FORTE_SEGUNDOS', 300) * 1000 }, // modelos com raciocínio (GPT) demoram mais
  },
  pausaAposErroMs: num('PAUSA_APOS_ERRO_SEGUNDOS', 60) * 1000,
  // Erro temporário (429, 5xx, rede): tenta de novo na MESMA IA antes de passar para a reserva.
  retentativasTemporarias: num('RETENTATIVAS_ERRO_TEMPORARIO', 1),
  esperaRetentativaMs: num('ESPERA_RETENTATIVA_SEGUNDOS', 5) * 1000,
  pausaCotaDiariaMs: num('PAUSA_COTA_DIARIA_MINUTOS', 60) * 60000,
  // Linha "básica" do TR (vai para a ROTA_BASICA): curta e sem condição ("COR: preta", "GARANTIA: 12 meses").
  basicaMaxCaracteresLinha: num('BASICA_MAX_CARACTERES_LINHA', 140),
  basicaMaxCaracteresLote: num('BASICA_MAX_CARACTERES_LOTE', 1500),
  tentativasJson: num('TENTATIVAS_JSON_INVALIDO', 2),
  // ---- Economia de tokens
  // sob_demanda (padrão): no julgamento e na habilitação, a ROTA_E6_TRIAGEM (DeepSeek) julga tudo e a ia-forte
  // só confirma o que não deu ATENDE. sempre: as duas IAs julgam tudo, como antes.
  e6Modo: valor('E6_MODO', 'sob_demanda').toLowerCase() === 'sempre' ? 'sempre' : 'sob_demanda',
  // Esforço de raciocínio pedido à IA forte nas tarefas de conferência (low | medium | high | vazio = padrão do modelo).
  raciocinio: {
    esforco: valor('IA_RACIOCINIO_ESFORCO', 'low').toLowerCase() || null,
    aliases: lista('IA_RACIOCINIO_ALIASES', 'ia-forte'),
    tarefas: lista('IA_RACIOCINIO_TAREFAS', 'e5_pares,e6_principal,e6_confirmacao,e6b_habilitacao,e6b_habilitacao_confirmacao'),
  },
  // Habilitação: manda à IA só as páginas com sinais de habilitação (certidões, atestados, balanço, declarações).
  habilitacaoSoPaginasRelevantes: valor('HABILITACAO_SO_PAGINAS_RELEVANTES', 'true').toLowerCase() !== 'false',
  // Preço por 1 milhão de tokens (US$), para o custo estimado no painel "Uso das IAs".
  // Formato: alias:entrada/saida/cache;alias:... (ex.: ia-forte:1.25/10/0.125). Sem preço, o painel mostra só tokens.
  precosIa: lerPrecos(valor('PRECOS_IA', '')),
  e3LinhasPorLote: num('E3_LINHAS_POR_LOTE', 15),
  ollamaUrl: txt('OLLAMA_URL', 'http://localhost:11434'),
  embeddingsModelo: txt('EMBEDDINGS_MODELO', 'bge-m3'),
  // Rede neural do de-para: newapi (padrão, apelido EMBEDDINGS_ALIAS no New API), ollama (legado) ou nenhum.
  embeddingsVia: txt('EMBEDDINGS_VIA', 'newapi').toLowerCase(),
  embeddingsAlias: txt('EMBEDDINGS_ALIAS', 'ia-embeddings'),
  embeddingsTimeoutMs: num('TIMEOUT_EMBEDDINGS_SEGUNDOS', 60) * 1000,
  // Pesquisa na internet (sob demanda) para linhas VERIFICAR EXTERNAMENTE: Responses API + web_search pelo New API.
  pesquisaWeb: {
    ativa: txt('PESQUISA_WEB_ATIVA', 'true').toLowerCase() === 'true',
    alias: txt('PESQUISA_WEB_ALIAS', 'ia-forte'),
    // web_search (OpenAI) ou deepseek_web_search (DeepSeek). Vazio: escolhe pelo endereço/alias.
    ferramenta: txt('PESQUISA_WEB_FERRAMENTA', ''),
    // Opcional: chamar o provedor direto, sem passar pelo New API (ex.: https://api.deepseek.com).
    url: txt('PESQUISA_WEB_URL', ''),
    token: txt('PESQUISA_WEB_TOKEN', ''),
    modelo: txt('PESQUISA_WEB_MODELO', ''),
    timeoutMs: num('TIMEOUT_PESQUISA_WEB_SEGUNDOS', 420) * 1000,
  },
  limiarDepara: num('LIMIAR_DEPARA', 0.55),            // bge-m3 (Ollama)
  // text-embedding-3 dá notas de cosseno mais baixas que o bge-m3 para o mesmo par: limiares próprios.
  limiarDeparaNuvem: num('LIMIAR_DEPARA_NUVEM', 0.5),
  limiarSecaoNuvem: num('LIMIAR_SECAO_NUVEM', 0.45),
  localTextos: txt('LOCAL_TEXTOS', 'São Paulo'),
  ausenciaReprova: txt('AUSENCIA_COMO_NAO_ATENDE', 'false').toLowerCase() === 'true',
  capitulosGerais: lista('CAPITULOS_GERAIS_PALAVRAS', 'REQUISITOS DA CONTRATACAO,MODELO DE EXECUCAO,PREENCHIMENTO DA PROPOSTA'),
  capitulosHabilitacao: lista('CAPITULOS_HABILITACAO_PALAVRAS', 'HABILITACAO,CRITERIOS DE SELECAO'),
};
