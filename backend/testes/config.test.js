// Configuração de acesso pela rede: o endereço público (APP_URL_PUBLICA) passa a ser origem aceita pela API,
// sem duplicar e sem barra no fim; sem ele, fica só a origem do npm run dev.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const origens = (env) => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e',
  "const { config } = await import('./src/config.js'); console.log(JSON.stringify(config.origens));"],
{ cwd: new URL('..', import.meta.url).pathname, env: { PATH: process.env.PATH, ...env } }).toString());

test('acesso pela rede: o endereço público é aceito pela API', () => {
  // variáveis do ambiente têm prioridade sobre o .env do projeto: o teste não depende da máquina
  const base = { APP_ORIGENS_PERMITIDAS: 'http://localhost:5173' };
  assert.deepEqual(origens({ ...base, APP_URL_PUBLICA: '' }), ['http://localhost:5173']);
  assert.deepEqual(origens({ ...base, APP_URL_PUBLICA: 'http://10.0.0.25:8090/' }), ['http://localhost:5173', 'http://10.0.0.25:8090']);
  assert.deepEqual(
    origens({ APP_URL_PUBLICA: 'http://10.0.0.25:8090', APP_ORIGENS_PERMITIDAS: 'http://10.0.0.25:8090,http://localhost:5173' }),
    ['http://10.0.0.25:8090', 'http://localhost:5173'],
    'sem duplicar quando já está na lista',
  );
});
