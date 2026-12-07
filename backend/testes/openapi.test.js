// Documentação da API (Swagger): toda rota do rotas.js precisa estar descrita em openapi.js, e o documento
// gerado precisa ser válido o bastante para o Swagger abrir (referências que existem, tags conhecidas, ids únicos).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ROTAS_DOCUMENTADAS, chaveRota } from '../src/http/openapi.js';
import { VERSAO } from '../src/versao.js';

let srv; let base; let s;
before(async () => {
  process.env.UPLOAD_DIR = mkdtempSync(path.join(tmpdir(), 'openapi-'));
  const { config } = await import('../src/config.js');
  const { montar } = await import('../src/servidor.js');
  const { criarRepositorioMemoria } = await import('../src/db/repositorio.js');
  const { criarServidorHttp } = await import('../src/http/rotas.js');
  s = await montar({ repo: criarRepositorioMemoria(), chat: async () => ({ conteudo: '{}' }), pdfWorker: {},
    embedder: { vetores: async () => ({ tipo: 'ngramas', vetores: [] }) },
    cfg: { ...config, adminEmail: 'admin@spaguas.sp.gov.br', adminSenhaInicial: 'SenhaAdmin123' } });
  srv = criarServidorHttp({ app: s.app, config, seguranca: s.seguranca }).listen(0);
  base = `http://localhost:${srv.address().port}/api`;
});
after(() => { srv?.close(); s?.orquestrador?.parar?.(); });

const entrar = async (email, senha) => (await (await fetch(`${base}/login`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, senha }),
})).json()).token;
const buscarDoc = async (token) => fetch(`${base}/openapi.json`, token ? { headers: { Authorization: `Bearer ${token}` } } : {});

test('toda rota da API está descrita em openapi.js, e não sobra descrição de rota que não existe', () => {
  const reais = srv.listaRotas().map((r) => chaveRota(r.metodo, r.padrao));
  assert.ok(reais.length > 50, 'a lista de rotas veio vazia');
  const semDescricao = reais.filter((k) => !ROTAS_DOCUMENTADAS.includes(k));
  const sobrando = ROTAS_DOCUMENTADAS.filter((k) => !reais.includes(k));
  assert.deepEqual(semDescricao, [], `Descreva em backend/src/http/openapi.js: ${semDescricao.join(', ')}`);
  assert.deepEqual(sobrando, [], `Apague de backend/src/http/openapi.js (a rota não existe mais): ${sobrando.join(', ')}`);
});

test('GET /api/openapi.json exige login', async () => {
  assert.equal((await buscarDoc()).status, 401);
});

test('o documento gerado é OpenAPI 3 válido para o Swagger', async () => {
  const r = await buscarDoc(await entrar('admin@spaguas.sp.gov.br', 'SenhaAdmin123'));
  assert.equal(r.status, 200);
  const doc = await r.json();
  assert.equal(doc.openapi, '3.0.3');
  assert.equal(doc.info.version, VERSAO);

  const operacoes = Object.entries(doc.paths).flatMap(([caminho, ops]) => Object.entries(ops).map(([m, op]) => ({ caminho, m, op })));
  assert.equal(operacoes.length, srv.listaRotas().length, 'cada rota vira uma operação');

  const tags = new Set(doc.tags.map((t) => t.name));
  const ids = new Set();
  for (const { caminho, m, op } of operacoes) {
    const nome = `${m.toUpperCase()} ${caminho}`;
    assert.ok(op.summary, `${nome}: sem resumo`);
    assert.ok(op.tags.every((t) => tags.has(t)), `${nome}: tag ${op.tags} não está na lista de tags`);
    assert.ok(!ids.has(op.operationId), `${nome}: operationId repetido (${op.operationId})`);
    ids.add(op.operationId);
    assert.ok(op.responses['200'], `${nome}: sem resposta 200`);
    // todo {parametro} do caminho tem a descrição do parâmetro
    for (const [, n] of caminho.matchAll(/\{([a-z_]+)\}/g)) {
      assert.ok(op.parameters?.some((p) => p.in === 'path' && p.name === n), `${nome}: falta o parâmetro ${n}`);
    }
  }

  // todo $ref aponta para um esquema que existe
  const faltando = new Set();
  const percorrer = (v) => {
    if (Array.isArray(v)) return v.forEach(percorrer);
    if (v && typeof v === 'object') {
      if (typeof v.$ref === 'string') {
        const nomeEsquema = v.$ref.replace('#/components/schemas/', '');
        if (!doc.components.schemas[nomeEsquema]) faltando.add(v.$ref);
      }
      Object.values(v).forEach(percorrer);
    }
    return undefined;
  };
  percorrer(doc);
  assert.deepEqual([...faltando], [], 'referências para esquemas que não existem');

  // rotas públicas não pedem token; as outras pedem
  assert.deepEqual(doc.paths['/api/login'].post.security, []);
  assert.equal(doc.paths['/api/usuarios'].get.security, undefined);
  assert.match(doc.paths['/api/usuarios'].get.description, /Só administrador/);
});

test('só o administrador recebe a documentação; a Equipe recebe 403', async () => {
  const admin = await entrar('admin@spaguas.sp.gov.br', 'SenhaAdmin123');
  const criar = await fetch(`${base}/usuarios`, {
    method: 'POST', headers: { Authorization: `Bearer ${admin}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ nome: 'Equipe Teste', email: 'equipe.doc@exemplo.com', perfil: 'licitante' }),
  });
  const { senha_temporaria: temporaria } = await criar.json();
  const tk = await entrar('equipe.doc@exemplo.com', temporaria);
  await fetch(`${base}/eu/senha`, { method: 'POST', headers: { Authorization: `Bearer ${tk}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ atual: temporaria, nova: 'Licitacao2026Doc' }) });
  assert.equal((await buscarDoc(tk)).status, 403);
  assert.equal((await buscarDoc(admin)).status, 200);
});
