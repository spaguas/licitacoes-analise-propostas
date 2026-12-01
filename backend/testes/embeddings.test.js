// Rede neural do de-para pelo New API (embeddings), com mascaramento e queda para n-gramas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarEmbedder } from '../src/ia/embeddings.js';

const newApi = { url: 'http://new-api:3000/v1', token: 'sk-teste' };
const resposta = (corpo, status = 200) => ({ ok: status < 400, status, json: async () => corpo });

test('New API: manda os textos mascarados no apelido ia-embeddings e devolve os vetores na ordem', async () => {
  const pedidos = [];
  const fetchImpl = async (url, op) => {
    const corpo = JSON.parse(op.body);
    pedidos.push({ url, auth: op.headers.Authorization, ...corpo });
    // devolve fora de ordem: o cliente reordena pelo index
    return resposta({ data: corpo.input.map((t, i) => ({ index: i, embedding: [i, t.length] })).reverse() });
  };
  const e = criarEmbedder({ via: 'newapi', newApi, alias: 'ia-embeddings', fetchImpl });
  const r = await e.vetores(['Potência 750 W', 'Contato: joao@empresa.com.br, CPF 123.456.789-00', '']);
  assert.equal(r.tipo, 'embeddings_nuvem');
  assert.deepEqual(r.vetores.map((v) => v[0]), [0, 1, 2]);
  assert.equal(pedidos[0].url, 'http://new-api:3000/v1/embeddings');
  assert.equal(pedidos[0].model, 'ia-embeddings');
  assert.equal(pedidos[0].auth, 'Bearer sk-teste');
  assert.doesNotMatch(pedidos[0].input[1], /joao@|123\.456/);
  assert.equal(pedidos[0].input[2], ' ', 'texto vazio vira espaço (a API recusa vazio)');
});

test('New API: muitos textos vão em lotes', async () => {
  let chamadas = 0;
  const fetchImpl = async (_u, op) => { chamadas += 1; const { input } = JSON.parse(op.body); return resposta({ data: input.map((_, i) => ({ index: i, embedding: [1] })) }); };
  const e = criarEmbedder({ via: 'newapi', newApi, fetchImpl });
  const r = await e.vetores(Array.from({ length: 300 }, (_, i) => `texto ${i}`));
  assert.equal(r.vetores.length, 300);
  assert.equal(chamadas, 3);
});

test('New API fora do ar: usa n-gramas e tenta a rede neural de novo na próxima comparação', async () => {
  let fora = true;
  const fetchImpl = async (_u, op) => {
    if (fora) return resposta({ error: { message: 'no available channel for model ia-embeddings' } }, 503);
    const { input } = JSON.parse(op.body); return resposta({ data: input.map((_, i) => ({ index: i, embedding: [1] })) });
  };
  const e = criarEmbedder({ via: 'newapi', newApi, fetchImpl });
  assert.equal((await e.vetores(['a'])).tipo, 'ngramas');
  fora = false;
  assert.equal((await e.vetores(['a'])).tipo, 'embeddings_nuvem');
});

test('sem token ou EMBEDDINGS_VIA=nenhum: n-gramas, sem chamar nada', async () => {
  const fetchImpl = async () => { throw new Error('não devia chamar'); };
  assert.equal((await criarEmbedder({ via: 'newapi', newApi: { url: 'x', token: '' }, fetchImpl }).vetores(['a'])).tipo, 'ngramas');
  assert.equal((await criarEmbedder({ via: 'nenhum', newApi, fetchImpl }).vetores(['a'])).tipo, 'ngramas');
});
