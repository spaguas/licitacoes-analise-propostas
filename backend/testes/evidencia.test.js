// Evidência no PDF: a API devolve a página com o trecho destacado (o desenho em si é do pdf-worker).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { criarRepositorioMemoria } from '../src/db/repositorio.js';
import { criarAplicacao } from '../src/servicos/aplicacao.js';

test('paginaEvidencia lê o PDF do documento e repassa página e trecho para o leitor', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'evid-'));
  const caminho = path.join(dir, 'tr.pdf');
  writeFileSync(caminho, '%PDF-1.4 conteudo');
  const repo = criarRepositorioMemoria();
  const pedidos = [];
  const pdfWorker = { paginaDestacada: async (pdf, numero, trecho) => { pedidos.push({ pdf: pdf.toString(), numero, trecho }); return { png: Buffer.from('PNG'), encontrado: true, pagina: numero, total: 41, destaque: '0.1,0.2,0.6,0.25' }; } };
  const app = criarAplicacao({ repo, orquestrador: { agendar: async () => {} }, config: { uploadDir: dir, rotas: {} }, pdfWorker });
  const doc = await repo.inserir('documentos', { pregao_id: 'g1', papel: 'tr', nome_arquivo: 'TR.pdf', caminho });
  const r = await app.paginaEvidencia(doc.id, { pagina: '8', trecho: 'embalagem original' });
  assert.equal(r.tipo, 'image/png');
  assert.equal(r.inline, true);
  assert.equal(r.cabecalhos['X-Encontrado'], '1');
  assert.equal(r.cabecalhos['X-Destaque'], '0.1,0.2,0.6,0.25', 'a área do trecho chega à tela para centralizar o zoom');
  assert.equal(r.cabecalhos['X-Total-Paginas'], '41');
  assert.deepEqual(pedidos[0], { pdf: '%PDF-1.4 conteudo', numero: 8, trecho: 'embalagem original' });
  const arquivo = await app.arquivoDocumento(doc.id);
  assert.equal(arquivo.tipo, 'application/pdf');
  await assert.rejects(app.paginaEvidencia('nao-existe', {}), /não encontrado/);
});
