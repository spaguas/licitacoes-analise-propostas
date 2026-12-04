// Ponto de entrada da API: monta banco, IAs, orquestrador e rotas.
import { criarEmail } from './servicos/email.js';
import { VERSAO } from './versao.js';
import { criarSeguranca } from './servicos/seguranca.js';
import { readFile } from 'node:fs/promises';
import { config } from './config.js';
import { criarRepositorio } from './db/repositorio.js';
import { migrar } from './db/migrar.js';
import { aliasesDaRota, criarClienteNewApi, criarClientePesquisaWeb, criarRoteador } from './ia/roteador.js';
import { criarEmbedder } from './ia/embeddings.js';
import { criarOrquestrador } from './pipeline/orquestrador.js';
import { criarEtapas } from './pipeline/etapas.js';
import { criarAplicacao } from './servicos/aplicacao.js';
import { criarServidorHttp } from './http/rotas.js';
import { pdfWorker as pdfWorkerPadrao } from './servicos/pdfWorker.js';

export async function montar({ repo, chat, pdfWorker = pdfWorkerPadrao, embedder, pesquisaWeb, cfg = config, emailServico = null } = {}) {
  repo = repo || (await criarRepositorio(cfg.databaseUrl));
  if (repo.tipo === 'postgres') await migrar(repo.pool);

  const roteador = criarRoteador({
    chat: chat || criarClienteNewApi(cfg.newApi),
    limites: cfg.limites,
    aliasesSoPublicos: cfg.aliasesSoPublicos,
    aliasesNuvem: cfg.aliasesNuvem,
    pausaAposErroMs: cfg.pausaAposErroMs,
    tentativasJson: cfg.tentativasJson,
    retentativasTemporarias: cfg.retentativasTemporarias,
    esperaRetentativaMs: cfg.esperaRetentativaMs,
    pausaCotaDiariaMs: cfg.pausaCotaDiariaMs,
    raciocinio: cfg.raciocinio,
    registrar: (e) => repo.inserir('execucoes_ia', {
      pregao_id: e.pregaoId, tarefa: e.tarefa, alias: e.alias, modelo: e.modelo ?? null, tokens: e.tokens ?? null,
      tokens_entrada: e.uso?.entrada ?? null, tokens_saida: e.uso?.saida ?? null, tokens_raciocinio: e.uso?.raciocinio ?? null, tokens_cache: e.uso?.cache ?? null,
      latencia_ms: e.latenciaMs ?? null, status: e.status, erro: e.erro ?? null,
    }),
  });
  // Recusa na hora de subir uma configuração que mandaria proposta para a IA gratuita.
  roteador.validarRota('e4_proposta', cfg.rotas.e4_proposta, 'proposta');
  roteador.validarRota('e5_pares', cfg.rotas.e5_pares, 'proposta');
  roteador.validarRota('e6_texto_livre', cfg.rotas.e6_texto_livre, 'proposta');
  roteador.validarRota('e6_segunda', cfg.rotas.e6_segunda, 'proposta');
  roteador.validarRota('e6_triagem', cfg.rotas.e6_triagem, 'proposta');
  // A habilitação usa as mesmas rotas do E6 (proposta: nunca para a IA gratuita).

  // Mostra no log qual IA faz cada etapa (docker compose logs api) e avisa de alias digitado errado no .env.
  const NOMES_ROTA = { basica: 'tarefas básicas', e3b_habilitacao: 'habilitação', e3_requisitos: 'requisitos por item', e3b_texto_corrido: 'requisitos gerais', e4_proposta: 'leitura da proposta', e5_pares: 'de-para duvidoso', e6_texto_livre: cfg.e6Modo === 'sempre' ? 'julgamento (principal)' : 'julgamento (confirma o que não deu ATENDE)', e6_segunda: 'julgamento (2ª opinião, modo sempre)', e6_triagem: 'julgamento (triagem, julga tudo)' };
  if (!chat) {
    for (const [chave, nome] of Object.entries(NOMES_ROTA)) {
      const rota = cfg.rotas[chave] || [];
      const desconhecidos = aliasesDaRota(rota).filter((a) => !cfg.limites[a]);
      const legivel = rota.map((e) => (e.includes('|') ? `[divide ${e.split('|').map((x) => x.trim()).join(' / ')}]` : e)).join(' → ');
      console.log(`[ia] ${nome}: ${legivel || '(vazia)'}`);
      if (desconhecidos.length) console.warn(`[ia] ATENÇÃO: ${desconhecidos.join(', ')} não existe (use ia-leve, ia-media ou ia-forte). Confira o .env.`);
    }
    const rede = cfg.embeddingsVia === 'newapi' ? `New API, apelido ${cfg.embeddingsAlias}` : cfg.embeddingsVia === 'ollama' ? `Ollama, ${cfg.embeddingsModelo}` : 'desligada (só n-gramas)';
    console.log(`[ia] rede neural do de-para: ${rede}`);
    console.log(`[ia] economia: julgamento ${cfg.e6Modo === 'sempre' ? 'com as duas IAs em todas as linhas' : 'com triagem e confirmação só do que não deu ATENDE'}; raciocínio da ${cfg.raciocinio.aliases.join(', ')}: ${cfg.raciocinio.esforco || 'padrão do modelo'}; habilitação: ${cfg.habilitacaoSoPaginasRelevantes ? 'só páginas relevantes' : 'todas as páginas'}`);
    console.log(`[ia] pesquisa na internet: ${cfg.pesquisaWeb.ativa ? `ligada (${cfg.pesquisaWeb.alias}, sob demanda)` : 'desligada'}`);
  }

  const orquestrador = criarOrquestrador({ repo });
  const etapas = criarEtapas({
    repo, roteador, pdfWorker, config: cfg, lerArquivo: (c) => readFile(c),
    pesquisaWeb: pesquisaWeb ?? (cfg.pesquisaWeb.ativa && (cfg.pesquisaWeb.token || cfg.newApi.token) ? criarClientePesquisaWeb({
      url: cfg.pesquisaWeb.url || cfg.newApi.url, token: cfg.pesquisaWeb.token || cfg.newApi.token,
      ferramenta: cfg.pesquisaWeb.ferramenta, modelo: cfg.pesquisaWeb.modelo,
    }) : null),
    embedder: embedder || criarEmbedder({
      via: cfg.embeddingsVia, newApi: cfg.newApi, alias: cfg.embeddingsAlias, timeoutMs: cfg.embeddingsTimeoutMs,
      ollamaUrl: cfg.ollamaUrl, modelo: cfg.embeddingsModelo,
    }),
  });
  for (const tipo of ['analisar_documento', 'e3_lote', 'e3b_capitulo', 'analisar_proposta', 'analisar_item_proposta', 'analisar_habilitacao', 'pesquisar_externo']) {
    orquestrador.registrar(tipo, etapas[tipo]);
  }
  const email = emailServico ?? criarEmail(cfg.smtp);
  if (email.ativo) console.log(`[e-mail] envio ativo: ${cfg.smtp.remetente} via ${cfg.smtp.host}:${cfg.smtp.porta}`);
  const app = criarAplicacao({ repo, orquestrador, config: cfg, roteador, email, pdfWorker });
  await app.garantirAdmin();
  const seguranca = criarSeguranca({ repo, config: cfg, email });
  await seguranca.limparAntigos().catch(() => {});
  return { repo, roteador, orquestrador, etapas, app, seguranca };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const { app, orquestrador, seguranca } = await montar();
  await orquestrador.iniciar();
  setInterval(() => seguranca.limparAntigos().catch(() => {}), 24 * 3600 * 1000).unref();
  criarServidorHttp({ app, config, seguranca }).listen(config.porta, () => console.log(`API ouvindo em http://localhost:${config.porta} · versão ${VERSAO}`));
}
