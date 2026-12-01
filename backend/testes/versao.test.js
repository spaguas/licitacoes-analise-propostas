// /api/versao: pública, usada pelo rodapé e pelo atualizar.ps1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VERSAO } from '../src/versao.js';

test('backend e frontend estão na mesma versão', () => {
  const fe = readFileSync(new URL('../../frontend/src/versao.js', import.meta.url), 'utf8');
  assert.match(fe, new RegExp(`VERSAO = '${VERSAO}'`));
});

test('GET /api/versao responde sem login', async () => {
  process.env.UPLOAD_DIR = (await import('node:fs')).mkdtempSync((await import('node:path')).join((await import('node:os')).tmpdir(), 'ver-'));
  const { config } = await import('../src/config.js');
  const { montar } = await import('../src/servidor.js');
  const { criarRepositorioMemoria } = await import('../src/db/repositorio.js');
  const { criarServidorHttp } = await import('../src/http/rotas.js');
  const s = await montar({ repo: criarRepositorioMemoria(), chat: async () => ({ conteudo: '{}' }), pdfWorker: {}, embedder: { vetores: async () => ({ tipo: 'ngramas', vetores: [] }) },
    cfg: { ...config, adminEmail: 'admin@spaguas.sp.gov.br', adminSenhaInicial: 'SenhaAdmin123' } });
  const srv = criarServidorHttp({ app: s.app, config, seguranca: s.seguranca }).listen(0);
  try {
    const r = await fetch(`http://localhost:${srv.address().port}/api/versao`);
    assert.equal(r.status, 200);
    const corpo = await r.json();
    assert.equal(corpo.versao, VERSAO);
    assert.ok(corpo.iniciado_em);
  } finally { srv.close(); s.orquestrador?.parar?.(); }
});
