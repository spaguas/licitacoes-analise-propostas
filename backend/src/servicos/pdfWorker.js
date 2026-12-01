// Cliente do pdf-worker (serviço interno em Python que lê os PDFs).
import { config } from '../config.js';
import { ErroCancelado, foiCancelado, sinalComTempo } from '../nucleo/cancelamento.js';

async function enviar(rota, pdf) {
  let r;
  try {
    r = await fetch(`${config.pdfWorkerUrl}${rota}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/pdf' },
      body: pdf,
      signal: sinalComTempo(config.pdfWorkerTimeoutMs), // tempo limite ou "Cancelar processamento"
    });
  } catch (erro) {
    if (foiCancelado()) throw new ErroCancelado();
    if (erro.name === 'TimeoutError') {
      throw new Error(`A leitura do PDF passou de ${Math.round(config.pdfWorkerTimeoutMs / 1000)} s e foi interrompida. `
        + 'PDF grande ou computador ocupado: clique em "Tentar de novo" (a segunda leitura é mais rápida) ou aumente PDF_WORKER_TIMEOUT_SEGUNDOS no .env.');
    }
    throw new Error(`Não foi possível falar com o leitor de PDF (container pdf-worker parado?): ${erro.message}`);
  }
  const corpo = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(corpo.erro || `pdf-worker respondeu HTTP ${r.status}`);
  return corpo;
}

// Evidência: PNG da página com o trecho destacado (o pdf-worker desenha a página e pinta o trecho).
async function paginaDestacada(pdf, numero, trecho) {
  const consulta = new URLSearchParams({ numero: String(numero || 1), trecho: String(trecho || '').slice(0, 600) });
  let r;
  try {
    r = await fetch(`${config.pdfWorkerUrl}/pagina?${consulta}`, {
      method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: pdf, signal: AbortSignal.timeout(60000),
    });
  } catch (erro) {
    throw new Error(`Não foi possível falar com o leitor de PDF: ${erro.message}`);
  }
  if (!r.ok) {
    const corpo = await r.json().catch(() => ({}));
    throw new Error(corpo.erro || `leitor de PDF respondeu ${r.status}`);
  }
  return {
    png: Buffer.from(await r.arrayBuffer()), encontrado: r.headers.get('x-encontrado') === '1',
    pagina: Number(r.headers.get('x-pagina')) || 1, total: Number(r.headers.get('x-total-paginas')) || 1,
    destaque: r.headers.get('x-destaque') || null,
  };
}

export const pdfWorker = {
  analisarEdital: (pdf) => enviar('/analisar-edital', pdf),
  analisarProposta: (pdf) => enviar('/analisar-proposta', pdf),
  paginaDestacada,
};
