import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarRoteador, ErroRegraDeDados, lerJson } from '../src/ia/roteador.js';

const limites = { 'ia-leve': { simultaneas: 2, porMinuto: 10, porDia: 1000, timeoutMs: 1000 }, 'ia-media': { simultaneas: 1, timeoutMs: 1000 }, 'ia-forte': { simultaneas: 3, timeoutMs: 1000 } };
const base = { limites, aliasesSoPublicos: ['ia-leve'], aliasesNuvem: ['ia-leve', 'ia-forte'], pausaAposErroMs: 60000, tentativasJson: 2, esperaRetentativaMs: 0 };
const montarSimples = async ({ nuvem }) => ({ mensagens: [{ role: 'user', content: 'x' }], mascarado: nuvem });

test('proposta nunca vai para a IA gratuita (rota recusada)', async () => {
  const r = criarRoteador({ ...base, chat: async () => ({ conteudo: '{}' }) });
  assert.throws(() => r.validarRota('e4', ['ia-leve', 'ia-media'], 'proposta'), ErroRegraDeDados);
  await assert.rejects(r.executar({ tarefa: 'e4', rota: ['ia-leve'], dados: 'proposta', montar: montarSimples }), ErroRegraDeDados);
});

test('proposta sem mascaramento não vai para a nuvem', async () => {
  const r = criarRoteador({ ...base, chat: async () => ({ conteudo: '{}' }) });
  await assert.rejects(r.executar({ tarefa: 'e6', rota: ['ia-forte'], dados: 'proposta', montar: async () => ({ mensagens: [], mascarado: false }) }), ErroRegraDeDados);
});

test('erro 429 coloca o alias em pausa e a tarefa vai para a reserva', async () => {
  const chamados = [];
  const chat = async (alias) => {
    chamados.push(alias);
    if (alias === 'ia-leve') { const e = new Error('limite'); e.status = 429; e.transitorio = true; throw e; }
    return { conteudo: '{"ok":true}', modelo: alias };
  };
  const r = criarRoteador({ ...base, chat });
  const res = await r.executar({ tarefa: 'e2', rota: ['ia-leve', 'ia-media'], montar: montarSimples });
  assert.equal(res.alias, 'ia-media');
  const res2 = await r.executar({ tarefa: 'e2', rota: ['ia-leve', 'ia-media'], montar: montarSimples });
  assert.equal(res2.alias, 'ia-media');
  assert.deepEqual(chamados, ['ia-leve', 'ia-leve', 'ia-media', 'ia-media'], 'tenta de novo uma vez; depois, em pausa, a ia-leve nem é chamada');
});

test('erro 429 passageiro: a segunda tentativa na mesma IA resolve e a reserva não é usada', async () => {
  const chamados = [];
  let falhou = false;
  const chat = async (alias) => {
    chamados.push(alias);
    if (alias === 'ia-forte' && !falhou) { falhou = true; const e = new Error('limite'); e.status = 429; e.transitorio = true; throw e; }
    return { conteudo: '{"ok":true}', modelo: alias };
  };
  const r = criarRoteador({ ...base, chat });
  const res = await r.executar({ tarefa: 'e3', rota: ['ia-forte', 'ia-media'], montar: montarSimples });
  assert.equal(res.alias, 'ia-forte');
  assert.deepEqual(chamados, ['ia-forte', 'ia-forte']);
});

test('tempo esgotado numa chamada não pausa a ia-forte para as outras tarefas', async () => {
  const chamados = [];
  let primeira = true;
  const chat = async (alias) => {
    chamados.push(alias);
    if (alias === 'ia-forte' && primeira) { primeira = false; const e = new Error('tempo esgotado'); e.tempoEsgotado = true; throw e; }
    return { conteudo: '{"ok":true}', modelo: alias };
  };
  const r = criarRoteador({ ...base, chat });
  const res1 = await r.executar({ tarefa: 'e6', rota: ['ia-forte', 'ia-media'], montar: montarSimples });
  assert.equal(res1.alias, 'ia-media', 'a chamada lenta vai para a reserva');
  const res2 = await r.executar({ tarefa: 'e6', rota: ['ia-forte', 'ia-media'], montar: montarSimples });
  assert.equal(res2.alias, 'ia-forte', 'a próxima tarefa volta a usar a ia-forte');
  assert.deepEqual(chamados, ['ia-forte', 'ia-media', 'ia-forte']);
});

test('JSON reprovado duas vezes escala para a próxima IA', async () => {
  const chamados = [];
  const chat = async (alias) => { chamados.push(alias); return { conteudo: alias === 'ia-media' ? '{"x":1}' : '{"x":2}', modelo: alias }; };
  const r = criarRoteador({ ...base, chat });
  const res = await r.executar({ tarefa: 'e3', rota: ['ia-media', 'ia-forte'], montar: montarSimples, validar: (j) => (j.x === 2 ? [] : ['x deve ser 2']) });
  assert.equal(res.alias, 'ia-forte');
  assert.deepEqual(chamados, ['ia-media', 'ia-media', 'ia-forte']);
});

test('lê JSON mesmo com bloco de pensamento do Qwen e cercas de código', () => {
  assert.deepEqual(lerJson('<think>pensando...</think>\n```json\n{"a":1}\n```'), { a: 1 });
});

test('rede de segurança: ia-media "local" que responde com DeepSeek passa a receber propostas mascaradas', async () => {
  const pedidos = [];
  const chat = async (alias) => ({ conteudo: '{"ok":true}', modelo: alias === 'ia-media' ? 'deepseek-flash' : alias });
  const r = criarRoteador({ ...base, chat }); // base: ia-media NÃO está em aliasesNuvem (configurada como local)
  const montar = async ({ nuvem }) => { pedidos.push(nuvem); return { mensagens: [{ role: 'user', content: 'x' }], mascarado: nuvem }; };
  await r.executar({ tarefa: 'e3', rota: ['ia-media'], dados: 'publico', montar }); // documento público: revela o modelo
  assert.deepEqual(r.nuvemDetectada(), ['ia-media']);
  await r.executar({ tarefa: 'e4', rota: ['ia-media'], dados: 'proposta', montar });
  assert.deepEqual(pedidos, [false, true], 'a proposta precisa ir mascarada depois da detecção');
});

test('Qwen local continua sendo local (sem falso alarme)', async () => {
  const r = criarRoteador({ ...base, chat: async () => ({ conteudo: '{"ok":true}', modelo: 'qwen3.5:4b' }) });
  await r.executar({ tarefa: 'e3', rota: ['ia-media'], montar: montarSimples });
  assert.deepEqual(r.nuvemDetectada(), []);
});

test('cliente New API: modelo que recusa temperature/response_format (ex.: GPT com raciocínio) é chamado de novo sem eles', async () => {
  const { criarClienteNewApi } = await import('../src/ia/roteador.js');
  const corpos = [];
  const fetchImpl = async (_u, o) => {
    const c = JSON.parse(o.body); corpos.push(c);
    const resp = (status, obj) => ({ status, ok: status < 400, json: async () => obj });
    if ('temperature' in c) return resp(400, { error: { message: "Unsupported value: 'temperature' does not support 0 with this model." } });
    return resp(200, { model: 'gpt-6.1-sol', choices: [{ message: { content: '{"ok":true}' } }], usage: { total_tokens: 10 } });
  };
  const chat = criarClienteNewApi({ url: 'http://x/v1', token: 't', fetchImpl });
  const r = await chat('ia-forte', [{ role: 'user', content: 'x' }], { timeoutMs: 1000 });
  assert.equal(r.modelo, 'gpt-6.1-sol');
  assert.equal(corpos.length, 2);
  assert.ok(!('temperature' in corpos[1]) && corpos[1].response_format, 'só o parâmetro recusado sai');
  await chat('ia-forte', [{ role: 'user', content: 'y' }], { timeoutMs: 1000 });
  assert.equal(corpos.length, 3, 'na segunda chamada já vai sem temperature, sem nova recusa');
  // erro 400 de outro tipo não é repetido
  const ruim = criarClienteNewApi({ url: 'http://x/v1', token: 't', fetchImpl: async () => ({ status: 400, ok: false, json: async () => ({ error: { message: 'context length exceeded' } }) }) });
  await assert.rejects(ruim('ia-forte', [], { timeoutMs: 1000 }), /context length/);
});

test('cliente New API: recusa de response_format (json_object) e de temperature na mesma chamada, como a OpenAI responde', async () => {
  const { criarClienteNewApi } = await import('../src/ia/roteador.js');
  const corpos = [];
  const resp = (status, obj) => ({ status, ok: status < 400, json: async () => obj });
  const fetchImpl = async (_u, o) => {
    const c = JSON.parse(o.body); corpos.push(c);
    if ('response_format' in c) return resp(400, { error: { message: "Invalid parameter: 'response_format' of type 'json_object' is not supported with this model." } });
    if ('temperature' in c) return resp(400, { error: { message: "Unsupported parameter: 'temperature' is not supported with this model. (request id: 2026111701)" } });
    return resp(200, { model: 'gpt-6.1-sol', choices: [{ message: { content: '{"ok":true}' } }], usage: { total_tokens: 12 } });
  };
  const chat = criarClienteNewApi({ url: 'http://x/v1', token: 't', fetchImpl });
  const r = await chat('ia-forte', [{ role: 'user', content: 'x' }], { timeoutMs: 1000 });
  assert.equal(r.conteudo, '{"ok":true}');
  assert.equal(corpos.length, 3, 'tira um parâmetro de cada vez e só repete o necessário');
  assert.ok(!('temperature' in corpos[2]) && !('response_format' in corpos[2]));
  // as outras frentes continuam recebendo os dois parâmetros (a memória é por apelido)
  await chat('ia-media', [{ role: 'user', content: 'y' }], { timeoutMs: 1000 }).catch(() => {});
  assert.ok('temperature' in corpos[3] && 'response_format' in corpos[3]);
});


test('divisão de carga "ia-forte|ia-media": tarefas simultâneas vão para as duas, conforme a ocupação', async () => {
  const lims = { 'ia-forte': { simultaneas: 2, timeoutMs: 1000 }, 'ia-media': { simultaneas: 2, timeoutMs: 1000 } };
  const usados = [];
  const chat = async (alias) => { usados.push(alias); await new Promise((r) => setTimeout(r, 30)); return { conteudo: '{"ok":true}', modelo: alias }; };
  const r = criarRoteador({ ...base, limites: lims, aliasesNuvem: ['ia-forte', 'ia-media'], chat });
  const res = await Promise.all(Array.from({ length: 4 }, () => r.executar({ tarefa: 'e3', rota: ['ia-forte|ia-media'], montar: montarSimples })));
  const conta = (a) => res.filter((x) => x.alias === a).length;
  assert.equal(conta('ia-forte'), 2);
  assert.equal(conta('ia-media'), 2);
});

test('divisão de carga: quando uma das duas falha, a outra do grupo é a reserva', async () => {
  const chat = async (alias) => { if (alias === 'ia-forte') { const e = new Error('modelo não encontrado'); e.status = 404; throw e; } return { conteudo: '{"ok":true}', modelo: alias }; };
  const r = criarRoteador({ ...base, aliasesNuvem: ['ia-forte', 'ia-media'], chat });
  for (let i = 0; i < 3; i += 1) assert.equal((await r.executar({ tarefa: 'e3', rota: ['ia-forte|ia-media'], montar: montarSimples })).alias, 'ia-media');
});

test('Gemini com limite por minuto cheio: a tarefa segue para a ia-media em vez de esperar', async () => {
  const lims = { ...limites, 'ia-leve': { simultaneas: 2, porMinuto: 2, porDia: 1000, timeoutMs: 1000 } };
  const r = criarRoteador({ ...base, limites: lims, chat: async (alias) => ({ conteudo: '{"ok":true}', modelo: alias }) });
  const rota = ['ia-leve', 'ia-media', 'ia-forte'];
  const aliases = [];
  for (let i = 0; i < 4; i += 1) aliases.push((await r.executar({ tarefa: 'basica', rota, montar: montarSimples })).alias);
  assert.deepEqual(aliases, ['ia-leve', 'ia-leve', 'ia-media', 'ia-media']);
});

test('Gemini com cota diária estourada (429 per day): pausa longa e tudo vai para a ia-media, sem nova tentativa', async () => {
  const chamados = [];
  const chat = async (alias) => {
    chamados.push(alias);
    if (alias === 'ia-leve') { const e = new Error('Quota exceeded for metric: generate_content_free_tier_requests, limit: GenerateRequestsPerDayPerProjectPerModel'); e.status = 429; e.transitorio = true; throw e; }
    return { conteudo: '{"ok":true}', modelo: alias };
  };
  const r = criarRoteador({ ...base, chat });
  const rota = ['ia-leve', 'ia-media', 'ia-forte'];
  assert.equal((await r.executar({ tarefa: 'basica', rota, montar: montarSimples })).alias, 'ia-media');
  assert.equal((await r.executar({ tarefa: 'basica', rota, montar: montarSimples })).alias, 'ia-media');
  assert.deepEqual(chamados, ['ia-leve', 'ia-media', 'ia-media']);
});

test('trava de dados vale também dentro de grupo: "ia-leve|ia-media" é recusado para proposta', () => {
  const r = criarRoteador({ ...base, chat: async () => ({ conteudo: '{}' }) });
  assert.throws(() => r.validarRota('e4', ['ia-leve|ia-media'], 'proposta'), ErroRegraDeDados);
});

test('resposta cortada no limite de tokens (finish_reason length): vai direto para a reserva, sem repetir na mesma IA', async () => {
  const chamados = [];
  const registros = [];
  const chat = async (alias) => {
    chamados.push(alias);
    return alias === 'ia-forte' ? { conteudo: '{"requisitos": [{"linha_id": "L1"', fimPor: 'length', modelo: 'gpt-6.2-sol' } : { conteudo: '{"ok":true}', modelo: alias };
  };
  const r = criarRoteador({ ...base, chat, registrar: async (e) => registros.push(e) });
  const res = await r.executar({ tarefa: 'e3', rota: ['ia-forte', 'ia-media'], montar: montarSimples });
  assert.equal(res.alias, 'ia-media');
  assert.deepEqual(chamados, ['ia-forte', 'ia-media']);
  assert.match(registros[0].erro, /limite de tokens de saída/);
});
