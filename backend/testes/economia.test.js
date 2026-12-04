// Economia de tokens: texto enxuto, julgamento com triagem + confirmação, habilitação só com páginas relevantes,
// raciocínio baixo na IA forte e custo estimado por licitação.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { celulasNovas, limparRepeticoes, paginasDeHabilitacao, paraConfirmar } from '../src/nucleo/economia.js';
import { custoDaChamada, resumirCustos } from '../src/nucleo/custos.js';
import { lerPrecos } from '../src/config.js';
import { criarClienteNewApi, criarRoteador } from '../src/ia/roteador.js';
import { criarRepositorioMemoria } from '../src/db/repositorio.js';
import { criarEtapas } from '../src/pipeline/etapas.js';
import { criarEmbedder } from '../src/ia/embeddings.js';

// ------------------------------------------------------------------ texto enxuto
test('cabeçalho/rodapé repetidos saem; conteúdo que só muda o número fica', () => {
  const paginas = [1, 2, 3, 4].map((i) => ({ pagina: i, texto: `SP ÁGUAS - Rua X, 100\nPágina ${i} de 4\nItem ${i}: potência 750 W\nFls. ${i}` }));
  const r = limparRepeticoes(paginas);
  assert.equal(r.paginas[0].texto, paginas[0].texto, 'a primeira página fica inteira');
  for (const i of [1, 2, 3]) assert.equal(r.paginas[i].texto, `Item ${i + 1}: potência 750 W`);
  assert.equal(r.removidas, 9);
  assert.equal(limparRepeticoes(paginas.slice(0, 2)).removidas, 0, 'com menos de 3 páginas não mexe');
});

test('células que já estão no texto da página não vão de novo', () => {
  const paginas = [{ pagina: 1, texto: 'Item Descrição Valor\n1 Notebook i7 16 GB R$ 5.000,00' }];
  const celulas = [{ pagina: 1, texto: 'Notebook i7 16 GB' }, { pagina: 1, texto: 'Notebook i7\n16 GB' }, { pagina: 1, texto: 'Garantia on-site\n36 meses' }, { pagina: 1, texto: 'Garantia on-site\n36 meses' }];
  assert.deepEqual(celulasNovas(celulas, paginas).map((c) => c.texto), ['Garantia on-site\n36 meses']);
});

test('habilitação: só páginas com sinais de habilitação; sem nenhuma, usa todas', () => {
  const paginas = [
    { pagina: 1, texto: 'Ficha técnica do notebook: processador, memória, tela 15,6 polegadas, peso 1,8 kg.' },
    { pagina: 2, texto: 'CERTIDÃO DE REGULARIDADE DO FGTS - CRF. Caixa Econômica Federal. Inscrição CNPJ 12.345.678/0001-90.' },
    { pagina: 3, texto: 'Balanço patrimonial do exercício de 2025. Índice de liquidez geral 1,8.' },
    { pagina: 4, texto: 'Catálogo de acessórios: mouse, teclado, mochila.' },
  ];
  const escolhidas = paginasDeHabilitacao(paginas, ['Certidão de regularidade perante o FGTS', 'Balanço patrimonial do último exercício']);
  assert.deepEqual(escolhidas.map((p) => p.pagina), [2, 3]);
  assert.equal(paginasDeHabilitacao([paginas[0], paginas[3]], ['Certidão do FGTS']).length, 2, 'nenhuma página relevante: manda todas');
});

test('confirmação: só o que não deu ATENDE; nada se a própria IA forte fez a triagem', () => {
  const triagem = { alias: 'ia-media', porId: { a: { status: 'ATENDE' }, b: { status: 'NÃO ATENDE' }, c: { status: 'NÃO COMPROVADO' } } };
  assert.deepEqual(paraConfirmar(['a', 'b', 'c', 'd'], triagem, 'ia-forte'), ['b', 'c', 'd']);
  assert.deepEqual(paraConfirmar(['a', 'b'], { ...triagem, alias: 'ia-forte' }, 'ia-forte'), []);
  assert.deepEqual(paraConfirmar(['a', 'b'], null, 'ia-forte'), ['a', 'b'], 'triagem falhou: a IA forte julga tudo');
});

// ------------------------------------------------------------------ julgamento (E6) e habilitação com IA de mentira
const embedder = criarEmbedder({ ollamaUrl: 'http://127.0.0.1:9', modelo: 'x', fetchImpl: async () => { throw new Error('sem ollama'); } });
const pedidoDe = (mensagens) => JSON.parse(mensagens.at(-1).content.slice(mensagens.at(-1).content.indexOf('{')));

function iaDeMentira(respostas) {
  const chamadas = [];
  return {
    chamadas,
    async executar({ tarefa, rota, montar }) {
      if (tarefa.startsWith('e5')) throw new Error('sem de-para por IA neste teste');
      const alias = String(rota[0]).split('|')[0];
      const { mensagens } = await montar({ alias, nuvem: true });
      const pedido = pedidoDe(mensagens);
      const ids = (pedido.avaliacoes || pedido.exigencias).map((a) => a.requisito_id);
      chamadas.push({ tarefa, alias, ids, pedido });
      return { alias, json: { avaliacoes: ids.map((id) => ({ requisito_id: id, status: respostas[tarefa]?.[id] ?? 'ATENDE', justificativa: `${tarefa} ${id}` })) } };
    },
  };
}

async function cenarioItem(e6Modo, respostas) {
  const repo = criarRepositorioMemoria();
  const config = { ausenciaReprova: false, limiarDepara: 0.6, e6Modo, habilitacaoSoPaginasRelevantes: true,
    rotas: { e5_pares: ['ia-forte'], e6_texto_livre: ['ia-forte', 'ia-media'], e6_segunda: ['ia-media'], e6_triagem: ['ia-media', 'ia-forte'] } };
  const ia = iaDeMentira(respostas);
  const etapas = criarEtapas({ repo, roteador: ia, pdfWorker: null, config, lerArquivo: null, embedder });
  const pregao = await repo.inserir('pregoes', { nome: 'Teste', status: 'parado' });
  await repo.inserir('itens', { pregao_id: pregao.id, numero: '1', descricao: 'Notebook' });
  const doc = await repo.inserir('documentos', { pregao_id: pregao.id, nome_arquivo: 'proposta.pdf', papel: 'proposta' });
  const proposta = await repo.inserir('propostas', { pregao_id: pregao.id, documento_id: doc.id, status: 'extraida' });
  const ip = await repo.inserir('itens_proposta', { proposta_id: proposta.id, pregao_id: pregao.id, item_numero: '1', marca: 'Marca', modelo: 'M1' });
  const textos = ['Garantia on-site de 36 meses com atendimento no local', 'Teclado ABNT2 com teclado numérico', 'Suporte técnico em português'];
  for (const [i, t] of textos.entries()) {
    await repo.inserir('especificacoes', { item_proposta_id: ip.id, codigo: `E00${i + 1}`, secao_declarada: 'GARANTIA E SUPORTE', atributo_declarado: `atributo_${i}`, valor: t, origem: { documento_id: doc.id, pagina: 1, trecho: t } });
  }
  const reqs = [];
  for (const [i, t] of ['Garantia on-site de 36 meses', 'Teclado padrão ABNT2', 'Suporte técnico em língua portuguesa'].entries()) {
    reqs.push(await repo.inserir('requisitos', { pregao_id: pregao.id, codigo: `I1-00${i + 1}`, item_numero: '1', categoria: 'TECNICO', status_validacao: 'validado', tipo: 'texto_livre', secao: 'GARANTIA E SUPORTE', atributo: `atributo_${i}`, obrigatorio: true, origem: { pagina: 10, trecho: t } }));
  }
  await etapas.analisar_item_proposta({ pregao_id: pregao.id, payload: { item_proposta_id: ip.id } }, { progresso: async () => {} });
  const av = Object.fromEntries((await repo.buscar('avaliacoes', { item_proposta_id: ip.id })).map((a) => [reqs.findIndex((r) => r.id === a.requisito_id), a]));
  return { ia, av, reqs };
}

test('julgamento econômico: triagem julga tudo, a IA forte só confirma o que não deu ATENDE', async () => {
  // A triagem responde ATENDE em tudo: a IA forte nem é chamada.
  const { ia, av, reqs } = await cenarioItem('sob_demanda', {});
  assert.deepEqual(ia.chamadas.map((c) => c.tarefa), ['e6_triagem']);
  assert.equal(ia.chamadas[0].ids.length, 3);
  assert.ok(Object.values(av).every((a) => a.status === 'ATENDE' && a.aliases.join() === 'ia-media'));
  // contexto da seção vai uma vez só, e não dentro de cada requisito
  const pedido = ia.chamadas[0].pedido;
  assert.deepEqual(Object.keys(pedido.contexto_das_secoes), ['GARANTIA E SUPORTE']);
  assert.equal(pedido.contexto_das_secoes['GARANTIA E SUPORTE'].length, 3);
  assert.ok(pedido.avaliacoes.every((a) => !('contexto_da_secao' in a)));
  assert.ok(reqs.length === 3);
});

test('julgamento econômico: confirmação concorda, discorda (REVISAR) e linhas ATENDE ficam só com a triagem', async () => {
  // A IA de mentira responde pelo texto do requisito (os ids só existem depois de criados).
  const respostasPorTexto = {
    e6_triagem: { 'Teclado padrão ABNT2': 'NÃO ATENDE', 'Suporte técnico em língua portuguesa': 'NÃO COMPROVADO' },
    e6_confirmacao: { 'Teclado padrão ABNT2': 'NÃO ATENDE', 'Suporte técnico em língua portuguesa': 'ATENDE' },
  };
  const chamadas = [];
  const ia = {
    async executar({ tarefa, rota, montar }) {
      if (tarefa.startsWith('e5')) throw new Error('sem de-para');
      const alias = String(rota[0]);
      const pedido = pedidoDe((await montar({ alias, nuvem: true })).mensagens);
      chamadas.push({ tarefa, n: pedido.avaliacoes.length });
      return { alias, json: { avaliacoes: pedido.avaliacoes.map((a) => ({ requisito_id: a.requisito_id, status: respostasPorTexto[tarefa]?.[a.requisito] ?? 'ATENDE', justificativa: tarefa })) } };
    },
  };
  const repo = criarRepositorioMemoria();
  const config = { ausenciaReprova: false, e6Modo: 'sob_demanda', rotas: { e5_pares: ['ia-forte'], e6_texto_livre: ['ia-forte', 'ia-media'], e6_segunda: ['ia-media'], e6_triagem: ['ia-media', 'ia-forte'] } };
  const etapas = criarEtapas({ repo, roteador: ia, pdfWorker: null, config, lerArquivo: null, embedder });
  const pregao = await repo.inserir('pregoes', { nome: 'Teste', status: 'parado' });
  await repo.inserir('itens', { pregao_id: pregao.id, numero: '1', descricao: 'Notebook' });
  const doc = await repo.inserir('documentos', { pregao_id: pregao.id, nome_arquivo: 'p.pdf' });
  const prop = await repo.inserir('propostas', { pregao_id: pregao.id, documento_id: doc.id, status: 'extraida' });
  const ip = await repo.inserir('itens_proposta', { proposta_id: prop.id, pregao_id: pregao.id, item_numero: '1' });
  await repo.inserir('especificacoes', { item_proposta_id: ip.id, codigo: 'E001', secao_declarada: 'GERAL', atributo_declarado: 'x', valor: 'y', origem: { documento_id: doc.id, pagina: 1, trecho: 'Garantia de 36 meses' } });
  const textos = ['Garantia on-site de 36 meses', 'Teclado padrão ABNT2', 'Suporte técnico em língua portuguesa'];
  const ids = [];
  for (const [i, t] of textos.entries()) {
    ids.push((await repo.inserir('requisitos', { pregao_id: pregao.id, codigo: `R${i}`, item_numero: '1', categoria: 'TECNICO', status_validacao: 'validado', tipo: 'texto_livre', secao: 'GERAL', atributo: `a${i}`, obrigatorio: true, origem: { trecho: t } })).id);
  }
  await etapas.analisar_item_proposta({ pregao_id: pregao.id, payload: { item_proposta_id: ip.id } }, { progresso: async () => {} });
  assert.deepEqual(chamadas, [{ tarefa: 'e6_triagem', n: 3 }, { tarefa: 'e6_confirmacao', n: 2 }], 'a IA forte vê só as 2 linhas que não deram ATENDE');
  const av = Object.fromEntries((await repo.buscar('avaliacoes', { item_proposta_id: ip.id })).map((a) => [ids.indexOf(a.requisito_id), a]));
  assert.equal(av[0].status, 'ATENDE');
  assert.deepEqual(av[0].aliases, ['ia-media']);
  assert.equal(av[1].status, 'NÃO ATENDE');
  assert.equal(av[1].concordancia_ias, true);
  assert.deepEqual(av[1].aliases, ['ia-forte', 'ia-media']);
  assert.equal(av[2].status, 'REVISAR', 'as duas IAs discordaram');
  assert.match(av[2].justificativa, /^ia-forte: .* \| ia-media: /);

  // Modo antigo (E6_MODO=sempre): as duas IAs julgam as 3 linhas.
  chamadas.length = 0;
  config.e6Modo = 'sempre';
  await etapas.analisar_item_proposta({ pregao_id: pregao.id, payload: { item_proposta_id: ip.id } }, { progresso: async () => {} });
  assert.deepEqual(chamadas.map((c) => c.n), [3, 3]);
  assert.deepEqual(chamadas.map((c) => c.tarefa).sort(), ['e6_principal', 'e6_segunda_opiniao']);
});

test('habilitação econômica: catálogo fica de fora e a IA forte só confere o que não deu ATENDE', async () => {
  const repo = criarRepositorioMemoria();
  const config = { ausenciaReprova: false, e6Modo: 'sob_demanda', habilitacaoSoPaginasRelevantes: true, rotas: { e6_texto_livre: ['ia-forte'], e6_segunda: ['ia-media'], e6_triagem: ['ia-media'] } };
  const chamadas = [];
  const ia = {
    async executar({ tarefa, rota, montar }) {
      const pedido = pedidoDe((await montar({ alias: rota[0], nuvem: true })).mensagens);
      chamadas.push({ tarefa, exigencias: pedido.exigencias.map((e) => e.exigencia), documento: pedido.documento });
      const status = (e) => (tarefa.includes('triagem') ? (/FGTS/.test(e.exigencia) ? 'ATENDE' : 'NÃO COMPROVADO') : 'NÃO COMPROVADO');
      return { alias: rota[0], json: { avaliacoes: pedido.exigencias.map((e) => ({ requisito_id: e.requisito_id, status: status(e), justificativa: tarefa })) } };
    },
  };
  const etapas = criarEtapas({ repo, roteador: ia, pdfWorker: null, config, lerArquivo: null, embedder });
  const pregao = await repo.inserir('pregoes', { nome: 'Teste', status: 'parado' });
  const doc = await repo.inserir('documentos', { pregao_id: pregao.id, nome_arquivo: 'proposta.pdf', analise: { paginas: [
    { pagina: 1, texto: 'Ficha técnica: processador 8 núcleos, memória 16 GB, tela 15,6 polegadas.' },
    { pagina: 2, texto: 'CERTIDÃO DE REGULARIDADE DO FGTS - CRF. Inscrição CNPJ 12.345.678/0001-90.' },
    { pagina: 3, texto: 'Balanço patrimonial do exercício de 2025. Índice de liquidez geral 1,8.' },
  ] } });
  const prop = await repo.inserir('propostas', { pregao_id: pregao.id, documento_id: doc.id, status: 'extraida' });
  await repo.inserir('itens_proposta', { proposta_id: prop.id, pregao_id: pregao.id, item_numero: '1' });
  for (const t of ['Certidão de regularidade do FGTS', 'Balanço patrimonial do último exercício']) {
    await repo.inserir('requisitos', { pregao_id: pregao.id, codigo: t.slice(0, 5), categoria: 'HABILITACAO', status_validacao: 'validado', obrigatorio: true, origem: { trecho: t } });
  }
  await etapas.analisar_habilitacao({ payload: { proposta_id: prop.id } }, { progresso: async () => {} });
  assert.deepEqual(chamadas.map((c) => c.tarefa), ['e6b_habilitacao_triagem', 'e6b_habilitacao_confirmacao']);
  assert.ok(!/Ficha técnica/.test(chamadas[0].documento), 'a página do catálogo não vai para a IA');
  assert.ok(/FGTS/.test(chamadas[0].documento) && /Balanço/.test(chamadas[0].documento));
  assert.deepEqual(chamadas[1].exigencias, ['Balanço patrimonial do último exercício'], 'a IA forte só confere o que não deu ATENDE');
  const avs = await repo.buscar('avaliacoes', {});
  const porTexto = Object.fromEntries(await Promise.all(avs.map(async (a) => [(await repo.obter('requisitos', a.requisito_id)).origem.trecho, a])));
  assert.equal(porTexto['Certidão de regularidade do FGTS'].status, 'ATENDE');
  assert.deepEqual(porTexto['Certidão de regularidade do FGTS'].aliases, ['ia-media']);
  assert.equal(porTexto['Balanço patrimonial do último exercício'].status, 'NÃO COMPROVADO');
  assert.equal(porTexto['Balanço patrimonial do último exercício'].concordancia_ias, true);
});

// ------------------------------------------------------------------ raciocínio baixo e tokens detalhados
test('reasoning_effort vai só para a IA e tarefas configuradas, e sai se o modelo recusar', async () => {
  const corpos = [];
  let recusar = true;
  const fetchImpl = async (_url, req) => {
    const corpo = JSON.parse(req.body);
    corpos.push(corpo);
    if (corpo.reasoning_effort && recusar) {
      return { ok: false, status: 400, headers: { get: () => null }, json: async () => ({ error: { message: 'Unrecognized request argument supplied: reasoning_effort' } }) };
    }
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ model: 'gpt-x', choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 1000, completion_tokens: 300, total_tokens: 1300, prompt_tokens_details: { cached_tokens: 200 }, completion_tokens_details: { reasoning_tokens: 250 } } }) };
  };
  const chat = criarClienteNewApi({ url: 'http://x/v1', token: 't', fetchImpl });
  const r = await chat('ia-forte', [{ role: 'user', content: 'oi' }], { timeoutMs: 1000, raciocinio: 'low' });
  assert.equal(corpos[0].reasoning_effort, 'low');
  assert.equal(corpos[1].reasoning_effort, undefined, 'recusado: repete sem o parâmetro');
  assert.deepEqual(r.uso, { entrada: 1000, saida: 300, raciocinio: 250, cache: 200 });
  await chat('ia-forte', [{ role: 'user', content: 'oi' }], { timeoutMs: 1000, raciocinio: 'low' });
  assert.equal(corpos[2].reasoning_effort, undefined, 'lembra que esta IA recusa');
  recusar = false;

  const opcoes = [];
  const registros = [];
  const roteador = criarRoteador({
    chat: async (alias, _m, o) => { opcoes.push({ alias, raciocinio: o.raciocinio }); return { conteudo: '{"a":1}', modelo: alias, tokens: 10, uso: { entrada: 8, saida: 2 }, latenciaMs: 1 }; },
    limites: { 'ia-forte': { maxConcorrentes: 1, timeoutMs: 1000 }, 'ia-media': { maxConcorrentes: 1, timeoutMs: 1000 } },
    aliasesSoPublicos: [], aliasesNuvem: [], pausaAposErroMs: 0, tentativasJson: 1,
    raciocinio: { esforco: 'low', aliases: ['ia-forte'], tarefas: ['e6_confirmacao'] },
    registrar: async (e) => registros.push(e),
  });
  const montar = async () => ({ mensagens: [{ role: 'user', content: 'x' }], mascarado: true });
  await roteador.executar({ tarefa: 'e6_confirmacao', rota: ['ia-forte'], montar });
  await roteador.executar({ tarefa: 'e4_proposta', rota: ['ia-forte'], montar });
  await roteador.executar({ tarefa: 'e6_confirmacao', rota: ['ia-media'], montar });
  assert.deepEqual(opcoes.map((o) => o.raciocinio), ['low', null, null]);
  assert.deepEqual(registros[0].uso, { entrada: 8, saida: 2 });
});

test('custo estimado por licitação e por tarefa', () => {
  const precos = lerPrecos('ia-forte:2/8/0,5; ia-media:0.3/1.2 # comentário');
  assert.deepEqual(precos, { 'ia-forte': { entrada: 2, saida: 8, cache: 0.5 }, 'ia-media': { entrada: 0.3, saida: 1.2, cache: 0.3 } });
  const e = (pregao_id, tarefa, alias, entrada, saida, cache = 0, extra = {}) => ({ pregao_id, tarefa, alias, tokens: entrada + saida, tokens_entrada: entrada, tokens_saida: saida, tokens_cache: cache, tokens_raciocinio: 0, status: 'ok', criado_em: '2026-12-02T10:00:00Z', ...extra });
  // 1M de entrada (200 mil em cache) + 500 mil de saída na ia-forte = 0,8*2 + 0,2*0,5 + 0,5*8 = 5,7
  assert.equal(custoDaChamada(e('p', 'e6', 'ia-forte', 1e6, 5e5, 2e5), precos), 5.7);
  assert.equal(custoDaChamada({ alias: 'ia-forte', tokens: 100 }, precos), null, 'chamada antiga, sem detalhe');
  const r = resumirCustos([
    e('p1', 'e6_confirmacao', 'ia-forte', 1e6, 5e5, 2e5), e('p1', 'e6_triagem', 'ia-media', 1e6, 1e5),
    { pregao_id: 'p1', tarefa: 'e4_proposta', alias: 'ia-forte', tokens: 5000, status: 'ok', criado_em: '2026-12-01T10:00:00Z' },
    e('p1', 'e6_triagem', 'ia-media', 0, 0, 0, { status: 'pulado' }),
  ], precos, (id) => `Licitação ${id}`);
  const l = r.por_licitacao[0];
  assert.equal(l.nome, 'Licitação p1');
  assert.equal(l.chamadas, 3, 'pulada não conta');
  assert.equal(l.custo, 5.7 + 0.42);
  assert.equal(l.sem_detalhe, 1);
  assert.equal(r.por_tarefa[0].tarefa, 'e6_confirmacao', 'a tarefa mais cara primeiro');
  assert.equal(r.precos_configurados, true);
});

test('conta sem crédito: vai direto para a reserva, sem repetir, e a IA fica de fora nas próximas tarefas', async () => {
  const tentativas = [];
  const roteador = criarRoteador({
    chat: async (alias) => {
      tentativas.push(alias);
      if (alias === 'ia-forte') { const e = new Error('You have no credits remaining. Add credits to continue using the API'); e.status = 429; e.transitorio = true; throw e; }
      return { conteudo: '{"ok":1}', modelo: alias, tokens: 1, latenciaMs: 1 };
    },
    limites: { 'ia-forte': { maxConcorrentes: 1, timeoutMs: 1000 }, 'ia-media': { maxConcorrentes: 1, timeoutMs: 1000 } },
    aliasesSoPublicos: [], aliasesNuvem: [], pausaAposErroMs: 0, tentativasJson: 1, retentativasTemporarias: 1, esperaRetentativaMs: 20000, pausaCotaDiariaMs: 3600000,
  });
  const montar = async () => ({ mensagens: [{ role: 'user', content: 'x' }], mascarado: true });
  const inicio = Date.now();
  const r1 = await roteador.executar({ tarefa: 'e3_requisitos', rota: ['ia-forte', 'ia-media'], montar });
  assert.equal(r1.alias, 'ia-media');
  assert.ok(Date.now() - inicio < 5000, 'não esperou para tentar de novo na mesma IA');
  const r2 = await roteador.executar({ tarefa: 'e3_requisitos', rota: ['ia-forte|ia-media'], montar });
  assert.equal(r2.alias, 'ia-media');
  assert.deepEqual(tentativas, ['ia-forte', 'ia-media', 'ia-media'], 'na segunda tarefa a ia-forte nem é chamada');
});
