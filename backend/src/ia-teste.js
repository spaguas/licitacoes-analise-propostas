// Testa as três frentes de IA pelo New API, com o token que já está no .env (não precisa digitar nada).
//   docker compose exec api node src/ia-teste.js
// Mostra, para cada apelido, o modelo que respondeu, o tempo e o resultado. Útil depois de trocar
// um canal no New API (por exemplo, a ia-forte do Claude para o GPT) e na homologação.
import { config } from './config.js';
import { criarClienteNewApi } from './ia/roteador.js';

if (!config.newApi.token) { console.error('NEWAPI_TOKEN vazio no .env. Rode o definir-token.ps1.'); process.exit(1); }
const chat = criarClienteNewApi(config.newApi);
const pergunta = [
  { role: 'system', content: 'Responda SOMENTE com JSON no formato {"ok": true, "texto": "..."}.' },
  { role: 'user', content: 'Diga, em até cinco palavras, o que é um pregão eletrônico.' },
];
let falhas = 0;
for (const alias of ['ia-leve', 'ia-media', 'ia-forte']) {
  const inicio = Date.now();
  try {
    const r = await chat(alias, pergunta, { timeoutMs: config.limites?.[alias]?.timeoutMs || 180000 });
    const segundos = ((Date.now() - inicio) / 1000).toFixed(1);
    console.log(`OK    ${alias.padEnd(9)} modelo: ${String(r.modelo || '?').padEnd(28)} ${segundos} s  ${String(r.conteudo || '').replace(/\s+/g, ' ').slice(0, 70)}`);
  } catch (erro) {
    falhas += 1;
    console.log(`ERRO  ${alias.padEnd(9)} ${erro.message}`);
  }
}
if (falhas) console.log('\nDica: "No available channel" = o canal não está no mesmo grupo do token ou está desligado no New API.');
process.exitCode = falhas ? 1 : 0;
