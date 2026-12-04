// Rede neural de similaridade do de-para (embeddings): transforma cada requisito e cada especificação
// em um vetor e compara pelo cosseno.
//
// De onde vêm os vetores (EMBEDDINGS_VIA no .env):
//   newapi  (padrão) -> pelo New API, no apelido EMBEDDINGS_ALIAS (ex.: ia-embeddings -> text-embedding-3-small).
//                       O texto é MASCARADO antes de sair (trechos de proposta vão para a nuvem).
//   ollama            -> bge-m3 num Ollama local (legado).
//   nenhum            -> só n-gramas de caracteres.
// Se a rede neural não responder, usa n-gramas (mais fraco, mas o sistema continua funcionando).
import { vetorNgramas } from '../nucleo/texto.js';
import { mascarar } from '../nucleo/lgpd.js';
import { ErroCancelado, foiCancelado, sinalComTempo } from '../nucleo/cancelamento.js';

const LOTE = 128; // textos por chamada ao New API

export function criarEmbedder({
  via = 'ollama', newApi = null, alias = 'ia-embeddings', timeoutMs = 60000,
  ollamaUrl, modelo, fetchImpl = globalThis.fetch,
}) {
  let ollamaDisponivel = null; // Ollama: descobre na primeira chamada
  let avisouFalhaNuvem = false;

  async function viaOllama(textos) {
    const r = await fetchImpl(`${ollamaUrl.replace(/\/$/, '')}/api/embed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: modelo, input: textos }),
      signal: sinalComTempo(timeoutMs),
    });
    if (!r.ok) throw new Error(`Ollama HTTP ${r.status}`);
    return (await r.json()).embeddings;
  }

  async function viaNewApi(textos) {
    const vetores = [];
    for (let i = 0; i < textos.length; i += LOTE) {
      // Texto vazio é recusado pela API de embeddings: manda um espaço no lugar.
      const parte = textos.slice(i, i + LOTE).map((t) => mascarar(String(t || '')).trim() || ' ');
      const r = await fetchImpl(`${newApi.url.replace(/\/$/, '')}/embeddings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${newApi.token}` },
        body: JSON.stringify({ model: alias, input: parte }),
        signal: sinalComTempo(timeoutMs),
      });
      const corpo = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`New API HTTP ${r.status}: ${corpo?.error?.message || corpo?.message || 'erro'}`);
      const dados = [...(corpo.data || [])].sort((a, b) => a.index - b.index);
      if (dados.length !== parte.length) throw new Error(`New API devolveu ${dados.length} vetores para ${parte.length} textos`);
      vetores.push(...dados.map((d) => d.embedding));
    }
    return vetores;
  }

  let semCreditoAte = 0;
  return {
    async vetores(textos) {
      if (via === 'newapi' && newApi?.token && Date.now() >= semCreditoAte) {
        try {
          const v = await viaNewApi(textos);
          if (avisouFalhaNuvem) { console.log('[de-para] rede neural (New API) voltou a responder.'); avisouFalhaNuvem = false; }
          return { tipo: 'embeddings_nuvem', vetores: v };
        } catch (erro) {
          if (foiCancelado()) throw new ErroCancelado();
          // Tenta de novo na próxima comparação (não desliga de vez, como no Ollama).
          if (!avisouFalhaNuvem) console.warn(`[de-para] rede neural pelo New API (${alias}) falhou: ${erro.message}. Usando n-gramas por enquanto.`);
          avisouFalhaNuvem = true;
          // Sem crédito no provedor: nem tenta de novo por 1 hora (cada tentativa só atrasa a análise).
          if (/no credits|insufficient[_ ]quota|exceeded your current quota|billing/i.test(erro.message)) semCreditoAte = Date.now() + 3600000;
        }
      } else if (via === 'ollama' && ollamaUrl && ollamaDisponivel !== false) {
        try {
          const v = await viaOllama(textos);
          ollamaDisponivel = true;
          return { tipo: 'embeddings', vetores: v };
        } catch (erro) {
          if (ollamaDisponivel === null) console.warn(`[de-para] Ollama indisponível (${erro.message}); usando n-gramas.`);
          ollamaDisponivel = false;
        }
      }
      return { tipo: 'ngramas', vetores: textos.map(vetorNgramas) };
    },
  };
}
