// Roteador das três frentes de IA (ia-leve, ia-media, ia-forte), todas acessadas pelo New API.
//  - limite de chamadas simultâneas, por minuto e por dia em cada alias;
//  - erro 429, 5xx ou falha de rede: espera e tenta de novo na mesma IA; se repetir, pausa o alias e passa para a reserva;
//  - tempo esgotado: só aquela tarefa vai para a reserva (o alias não é pausado);
//  - DIVISÃO DE CARGA: na rota, "ia-forte|ia-media" quer dizer "divida entre as duas": cada tarefa vai para a
//    que estiver menos ocupada (empate: alterna) e a outra vira a reserva. Ex.: "ia-leve,ia-media|ia-forte";
//  - cota do Gemini gratuito: limite por minuto cheio = pula para a próxima da rota (não fica esperando);
//    cota diária estourada (429 "per day") = a ia-leve fica em pausa longa e tudo segue pela reserva;
//  - JSON inválido ou reprovado na validação: nova tentativa e, depois, escalonamento;
//  - TRAVA DE DADOS: proposta nunca vai para alias "só público" (Gemini gratuito) e só vai
//    mascarada para aliases de nuvem.

import { ErroCancelado, foiCancelado, sinalComTempo, verificarCancelado } from '../nucleo/cancelamento.js';

export class ErroIA extends Error {
  constructor(mensagem, detalhes = []) { super(mensagem); this.detalhes = detalhes; }
}
export class ErroRegraDeDados extends Error {}

// "ia-leve, ia-media|ia-forte" -> ['ia-leve', 'ia-media', 'ia-forte'] (todos os aliases citados na rota, sem repetir).
export const aliasesDaRota = (rota) => [...new Set((rota || []).flatMap((e) => String(e).split('|')).map((a) => a.trim()).filter(Boolean))];
// Cota DIÁRIA estourada (Gemini: "GenerateRequestsPerDay...", "per day"); a de minuto passa sozinha.
const COTA_DIARIA = /per.?day|daily|por dia|requests? per day/i;
// Conta do provedor sem crédito (OpenAI: "You have no credits remaining", insufficient_quota). Não passa sozinho:
// alguém precisa pôr crédito. Tentar de novo só atrasa a análise, então a IA fica de fora por um bom tempo.
export const SEM_CREDITO = /no credits|insufficient[_ ]quota|exceeded your current quota|credit balance|billing|payment required|saldo insuficiente|sem cr[eé]dito/i;

// ------------------------------------------------------------ cliente HTTP do New API
export function criarClienteNewApi({ url, token, fetchImpl = globalThis.fetch }) {
  // Alguns modelos (ex.: GPT com raciocínio) recusam temperature, response_format ou reasoning_effort.
  // Quando o provedor recusa um parâmetro, repetimos sem ele e lembramos disso para aquele alias.
  const semParametro = new Map(); // alias -> Set('temperature' | 'response_format' | 'reasoning_effort')
  const PARAM_RECUSADO = /(temperature|response_format|reasoning_effort)[\s\S]{0,120}(unsupported|not supported|does not support|invalid|unrecognized|unknown|não suport)|(unsupported|not supported|does not support|invalid|unrecognized|unknown)[\s\S]{0,120}(temperature|response_format|reasoning_effort)/i;

  // raciocinio: 'low' | 'medium' | 'high' | null. Em modelos com raciocínio, "low" gasta bem menos tokens escondidos.
  async function enviar(alias, mensagens, timeoutMs, raciocinio = null) {
    const corpo = { model: alias, messages: mensagens, temperature: 0, response_format: { type: 'json_object' } };
    if (raciocinio) corpo.reasoning_effort = raciocinio;
    for (const p of semParametro.get(alias) || []) delete corpo[p];
    try {
      return await fetchImpl(`${url.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(corpo),
        signal: sinalComTempo(timeoutMs),
      });
    } catch (erro) {
      if (foiCancelado()) throw new ErroCancelado(); // usuário cancelou o processamento
      // Tempo esgotado = ESTA chamada foi longa demais (comum em modelos com raciocínio), não que a IA caiu.
      // Por isso não pausa o alias: só esta tarefa passa para a reserva; as outras continuam usando a IA.
      if (erro.name === 'TimeoutError') {
        const e = new Error(`tempo esgotado (${Math.round(timeoutMs / 1000)} s)`);
        e.tempoEsgotado = true;
        throw e;
      }
      const e = new Error(`falha de rede: ${erro.message}`);
      e.transitorio = true;
      throw e;
    }
  }

  return async function chat(alias, mensagens, { timeoutMs, raciocinio = null }) {
    const inicio = Date.now();
    let resposta = await enviar(alias, mensagens, timeoutMs, raciocinio);
    let corpo = await resposta.json().catch(() => ({}));
    for (let tentativa = 0; resposta.status === 400 && tentativa < 2; tentativa += 1) {
      const msg = String(corpo?.error?.message || '');
      if (!PARAM_RECUSADO.test(msg)) break;
      const lista = semParametro.get(alias) || new Set();
      const antes = lista.size;
      if (/temperature/i.test(msg)) lista.add('temperature');
      if (/response_format/i.test(msg)) lista.add('response_format');
      if (/reasoning_effort/i.test(msg)) lista.add('reasoning_effort');
      if (lista.size === antes) break;
      semParametro.set(alias, lista);
      console.warn(`[ia] ${alias} recusou ${[...lista].join(' e ')}; repetindo sem esse(s) parâmetro(s).`);
      resposta = await enviar(alias, mensagens, timeoutMs, raciocinio);
      corpo = await resposta.json().catch(() => ({}));
    }
    if (!resposta.ok) {
      const e = new Error(corpo?.error?.message || `HTTP ${resposta.status}`);
      e.status = resposta.status;
      e.transitorio = resposta.status === 429 || resposta.status >= 500;
      const aguarde = Number(resposta.headers?.get?.('retry-after'));
      if (aguarde > 0) e.aguardarMs = aguarde * 1000; // o provedor diz quanto esperar
      throw e;
    }
    return {
      conteudo: corpo.choices?.[0]?.message?.content ?? '',
      // "length" = o modelo parou no limite de tokens de saída (em modelos com raciocínio, o raciocínio também conta).
      fimPor: corpo.choices?.[0]?.finish_reason ?? null,
      modelo: corpo.model || alias,
      tokens: corpo.usage?.total_tokens ?? null,
      uso: lerUso(corpo.usage),
      latenciaMs: Date.now() - inicio,
    };
  };
}

// Tokens separados (o custo de entrada, saída e raciocínio é diferente; o cache sai mais barato).
export function lerUso(u) {
  if (!u) return null;
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
  return {
    entrada: n(u.prompt_tokens ?? u.input_tokens),
    saida: n(u.completion_tokens ?? u.output_tokens),
    raciocinio: n(u.completion_tokens_details?.reasoning_tokens ?? u.output_tokens_details?.reasoning_tokens),
    cache: n(u.prompt_tokens_details?.cached_tokens ?? u.input_tokens_details?.cached_tokens),
  };
}

// Tira o "pensamento" de modelos como o Qwen e cercas ```json antes de interpretar.
export function lerJson(texto) {
  const limpo = String(texto)
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```(?:json)?/gi, '')
    .trim();
  const inicio = limpo.search(/[[{]/);
  if (inicio < 0) throw new Error('resposta sem JSON');
  return JSON.parse(limpo.slice(inicio));
}

// ------------------------------------------------------------ roteador
class Limitador {
  constructor({ simultaneas = 1, porMinuto = 0, porDia = 0 }) {
    Object.assign(this, { simultaneas, porMinuto, porDia, ativas: 0, esperando: 0, minuto: [], dia: [], pausaAte: 0 });
  }
  emPausa(agora) { return this.pausaAte > agora; }
  minutoCheio(agora) {
    this.minuto = this.minuto.filter((t) => agora - t < 60000);
    return this.porMinuto > 0 && this.minuto.length >= this.porMinuto;
  }
  // Ocupação: chamadas em andamento + na fila, divididas pelas vagas simultâneas da IA.
  carga() { return (this.ativas + this.esperando) / Math.max(1, this.simultaneas); }
  cotaDiariaEsgotada(agora) {
    this.dia = this.dia.filter((t) => agora - t < 86400000);
    return this.porDia > 0 && this.dia.length >= this.porDia;
  }
  async entrar() {
    this.esperando += 1;
    try { await this.#aguardarVaga(); } finally { this.esperando -= 1; }
  }
  async #aguardarVaga() {
    for (;;) {
      verificarCancelado(); // cancelada enquanto esperava vaga na IA
      const agora = Date.now();
      this.minuto = this.minuto.filter((t) => agora - t < 60000);
      const livreMinuto = !this.porMinuto || this.minuto.length < this.porMinuto;
      if (this.ativas < this.simultaneas && livreMinuto) {
        this.ativas += 1; this.minuto.push(agora); this.dia.push(agora);
        return;
      }
      const espera = livreMinuto ? 200 : Math.max(200, 60000 - (agora - this.minuto[0]));
      await new Promise((r) => setTimeout(r, Math.min(espera, 5000)));
    }
  }
  sair() { this.ativas -= 1; }
}

// Modelos de nuvem reconhecidos pelo nome que o New API devolve (ex.: "deepseek-flash", "claude-sonnet-5-5").
export const MODELO_DE_NUVEM = /deepseek|gpt-|\bo\d|claude|sonnet|haiku|opus|gemini|grok|mistral-(large|medium|small)|command-r/i;

export function criarRoteador({ chat, limites, aliasesSoPublicos, aliasesNuvem, pausaAposErroMs, tentativasJson, retentativasTemporarias = 1, esperaRetentativaMs = 5000, pausaCotaDiariaMs = 3600000, raciocinio = null, registrar = async () => {} }) {
  // raciocinio = { esforco: 'low', aliases: ['ia-forte'], tarefas: ['e6_confirmacao', ...] }: só nessas IAs e tarefas.
  const esforcoPara = (alias, tarefa) => (raciocinio?.esforco && raciocinio.aliases?.includes(alias) && raciocinio.tarefas?.includes(tarefa) ? raciocinio.esforco : null);
  // Rede de segurança: se um alias configurado como LOCAL responder com um modelo de NUVEM,
  // ele passa a ser tratado como nuvem (propostas mascaradas) até a API reiniciar.
  const nuvemDetectada = new Set();
  const avisadoSemCredito = new Set(); // avisa no log uma vez por alias
  const ehNuvem = (alias) => aliasesNuvem.includes(alias) || nuvemDetectada.has(alias);
  const observarModelo = (alias, modelo) => {
    if (!aliasesNuvem.includes(alias) && !nuvemDetectada.has(alias) && MODELO_DE_NUVEM.test(String(modelo || ''))) {
      nuvemDetectada.add(alias);
      console.warn(`[segurança] ${alias} respondeu com "${modelo}" (nuvem), mas não está em ALIASES_NUVEM. Propostas para ${alias} passam a ir mascaradas. Corrija o .env.`);
    }
  };
  const limitadores = Object.fromEntries(Object.entries(limites).map(([alias, l]) => [alias, new Limitador(l)]));

  // Ordem real de tentativa para esta chamada. Grupo "a|b": primeiro a menos ocupada (sem pausa/cota),
  // empate alterna entre elas; as demais do grupo ficam logo atrás, como reserva.
  const vez = new Map(); // grupo -> contador para alternar no empate
  function ordenarRota(rota) {
    const agora = Date.now();
    const indisponivel = (a) => { const l = limitadores[a]; return !l || l.emPausa(agora) || l.cotaDiariaEsgotada(agora); };
    const ordem = [];
    for (const entrada of rota) {
      const grupo = String(entrada).split('|').map((a) => a.trim()).filter(Boolean);
      if (grupo.length > 1) {
        const n = vez.get(entrada) || 0;
        vez.set(entrada, n + 1);
        const giro = grupo.map((a, i) => ({ a, i: (i - n % grupo.length + grupo.length) % grupo.length }));
        giro.sort((x, y) => (indisponivel(x.a) - indisponivel(y.a))
          || ((limitadores[x.a]?.carga() ?? 99) - (limitadores[y.a]?.carga() ?? 99))
          || x.i - y.i);
        ordem.push(...giro.map((g) => g.a));
      } else ordem.push(...grupo);
    }
    return [...new Set(ordem)];
  }

  function validarRota(tarefa, rota, dados) {
    if (dados === 'proposta') {
      const proibidos = aliasesDaRota(rota).filter((a) => aliasesSoPublicos.includes(a));
      if (proibidos.length) throw new ErroRegraDeDados(`Tarefa "${tarefa}" lida com proposta e não pode usar ${proibidos.join(', ')} (só documentos públicos).`);
    }
  }

  async function executar({ tarefa, rota, dados = 'publico', montar, validar = () => [], pregaoId = null }) {
    validarRota(tarefa, rota, dados);
    const falhas = [];
    // Tarefa que nem chegou a chamar a IA também fica registrada (status "pulado"), para aparecer no painel.
    const pular = async (alias, motivo) => {
      falhas.push(`${alias}: ${motivo}`);
      await registrar({ pregaoId, tarefa, alias, status: 'pulado', erro: motivo });
    };
    const ordem = ordenarRota(rota);
    for (const [posicao, alias] of ordem.entries()) {
      verificarCancelado();
      const lim = limitadores[alias];
      if (!lim) { await pular(alias, 'alias sem configuração'); continue; }
      const agora = Date.now();
      if (lim.emPausa(agora)) { await pular(alias, `em pausa após erro (volta em ${Math.ceil((lim.pausaAte - agora) / 1000)} s)`); continue; }
      if (lim.cotaDiariaEsgotada(agora)) { await pular(alias, 'cota diária esgotada'); continue; }
      // Limite por minuto cheio (Gemini gratuito): se houver outra IA na rota, segue para ela em vez de esperar.
      if (lim.minutoCheio(agora) && posicao < ordem.length - 1) { await pular(alias, 'limite por minuto atingido'); continue; }

      const nuvem = ehNuvem(alias);
      const { mensagens, mascarado } = await montar({ alias, nuvem });
      if (dados === 'proposta' && nuvem && !mascarado) {
        throw new ErroRegraDeDados(`Tarefa "${tarefa}": proposta sem mascaramento não pode ir para ${alias}.`);
      }

      let temporariasRestantes = retentativasTemporarias;
      for (let tentativa = 1; tentativa <= tentativasJson; tentativa += 1) {
        await lim.entrar();
        let resposta;
        try {
          resposta = await chat(alias, mensagens, { timeoutMs: limites[alias].timeoutMs, raciocinio: esforcoPara(alias, tarefa) });
        } catch (erro) {
          lim.sair();
          if (erro.cancelado) throw erro; // cancelado: não registra erro nem passa para a reserva
          await registrar({ pregaoId, tarefa, alias, status: 'erro', erro: erro.status ? `HTTP ${erro.status}: ${erro.message}` : erro.message });
          falhas.push(`${alias}: ${erro.message}`);
          if (SEM_CREDITO.test(erro.message)) {
            lim.pausaAte = Date.now() + pausaCotaDiariaMs;
            if (!avisadoSemCredito.has(alias)) {
              avisadoSemCredito.add(alias);
              console.warn(`[ia] ${alias}: a conta do provedor está SEM CRÉDITO. Fica fora por ${Math.round(pausaCotaDiariaMs / 60000)} min e as tarefas seguem pela reserva. Ponha crédito no provedor (ex.: platform.openai.com > Billing).`);
            }
            break;
          }
          if (erro.status === 429 && COTA_DIARIA.test(erro.message)) {
            // Cota do dia acabou no provedor: nem adianta tentar de novo agora.
            lim.pausaAte = Date.now() + Math.max(erro.aguardarMs ?? 0, pausaCotaDiariaMs);
            console.warn(`[ia] ${alias}: cota diária do provedor esgotada; em pausa por ${Math.round((lim.pausaAte - Date.now()) / 60000)} min, tarefas seguem pela reserva.`);
            break;
          }
          if (erro.transitorio && temporariasRestantes > 0) {
            // Erro passageiro (limite por minuto, instabilidade): espera um pouco e tenta de novo na MESMA IA,
            // em vez de entregar a tarefa logo para a reserva.
            temporariasRestantes -= 1;
            await new Promise((r) => setTimeout(r, Math.min(erro.aguardarMs ?? esperaRetentativaMs, 30000)));
            tentativa -= 1; // não gasta tentativa de JSON
            continue;
          }
          // Só pausa o alias quando o erro se repetiu (provedor fora do ar ou cota estourada).
          if (erro.transitorio) lim.pausaAte = Date.now() + Math.max(erro.aguardarMs ?? 0, pausaAposErroMs);
          break; // vai para a reserva
        }
        lim.sair();
        if (resposta.fimPor === 'length') {
          // Resposta cortada no limite de tokens: repetir na mesma IA daria o mesmo corte. Vai direto para a reserva.
          const msg = 'resposta cortada: limite de tokens de saída atingido (max_completion_tokens no New API, se houver, ou limite do modelo)';
          observarModelo(alias, resposta.modelo);
          await registrar({ pregaoId, tarefa, alias, modelo: resposta.modelo, tokens: resposta.tokens, uso: resposta.uso, latenciaMs: resposta.latenciaMs, status: 'invalido', erro: msg });
          falhas.push(`${alias}: ${msg}`);
          break;
        }
        let json; let erros;
        try { json = lerJson(resposta.conteudo); erros = validar(json); } catch (e) { erros = [e.message]; }
        observarModelo(alias, resposta.modelo);
        await registrar({ pregaoId, tarefa, alias, modelo: resposta.modelo, tokens: resposta.tokens, uso: resposta.uso, latenciaMs: resposta.latenciaMs, status: erros.length ? 'invalido' : 'ok', erro: erros.slice(0, 5).join(' | ') || null });
        if (!erros.length) return { json, alias, modelo: resposta.modelo };
        falhas.push(`${alias} (tentativa ${tentativa}): ${erros.slice(0, 3).join(' | ')}`);
        mensagens.push({ role: 'assistant', content: resposta.conteudo });
        mensagens.push({ role: 'user', content: `A resposta não passou na validação: ${erros.slice(0, 8).join(' | ')}. Corrija e responda só com o JSON.` });
      }
    }
    throw new ErroIA(`Nenhuma IA concluiu a tarefa "${tarefa}".`, falhas);
  }

  return { executar, validarRota, ordenarRota, nuvemDetectada: () => [...nuvemDetectada] };
}

// ------------------------------------------------------------------ pesquisa na internet
// Responses API do New API (/v1/responses) com a ferramenta web_search: o modelo pesquisa e responde
// citando as fontes. Usada só sob demanda, nas linhas VERIFICAR EXTERNAMENTE (modelo x ficha técnica).
// Só vão para a pesquisa marca, modelo e o texto público do edital: nenhum dado pessoal da proposta.
// A OpenAI chama a ferramenta de "web_search"; a DeepSeek, de "deepseek_web_search" (mesmo formato de resposta).
export function ferramentaDePesquisa({ ferramenta, url, alias, modelo }) {
  if (ferramenta) return ferramenta;
  return /deepseek/i.test(`${url} ${modelo || ''}`) || alias === 'ia-media' ? 'deepseek_web_search' : 'web_search';
}

export function criarClientePesquisaWeb({ url, token, ferramenta = '', modelo = '', fetchImpl = globalThis.fetch }) {
  return async function pesquisar(alias, { instrucoes, entrada, timeoutMs = 300000 }) {
    const tipo = ferramentaDePesquisa({ ferramenta, url, alias, modelo });
    const inicio = Date.now();
    let resposta;
    try {
      resposta = await fetchImpl(`${url.replace(/\/$/, '')}/responses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ model: modelo || alias, instructions: instrucoes, input: entrada, tools: [{ type: tipo }] }),
        signal: sinalComTempo(timeoutMs),
      });
    } catch (erro) {
      if (foiCancelado()) throw new ErroCancelado();
      throw new Error(erro.name === 'TimeoutError' ? `tempo esgotado (${Math.round(timeoutMs / 1000)} s)` : `falha de rede: ${erro.message}`);
    }
    const corpo = await resposta.json().catch(() => ({}));
    if (!resposta.ok) {
      const msg = corpo?.error?.message || corpo?.message || `HTTP ${resposta.status}`;
      if (/max_completion_tokens/i.test(msg)) {
        // O canal do New API injeta max_completion_tokens (Parameter Override); a Responses API só aceita max_output_tokens.
        throw new Error(`O canal da ${alias} no New API acrescenta "max_completion_tokens" (Parameter Override), que a pesquisa na internet não aceita. No New API, apague o Parameter Override do canal ou use um canal só para a pesquisa (PESQUISA_WEB_ALIAS). Detalhe: ${msg}`);
      }
      if ([404, 405].includes(resposta.status) || /invalid url|no route|不支持/i.test(msg)) {
        throw new Error(`O New API não aceitou a pesquisa na internet (/v1/responses): ${msg}. Atualize o New API, confira o tipo do canal da ${alias} ou chame o provedor direto (PESQUISA_WEB_URL e PESQUISA_WEB_TOKEN).`);
      }
      throw new Error(`HTTP ${resposta.status}: ${msg}`);
    }
    // A DeepSeek pode responder 200 com status "failed": confere o status em vez de confiar só no HTTP.
    if (corpo.status === 'failed') throw new Error(`a pesquisa falhou no provedor: ${corpo.error?.message || corpo.error?.code || 'sem detalhe'}`);
    // Texto final e fontes citadas (anotações url_citation).
    let texto = typeof corpo.output_text === 'string' ? corpo.output_text : '';
    const fontes = [];
    for (const item of corpo.output || []) {
      if (item.type !== 'message') continue;
      for (const c of item.content || []) {
        if (c.type === 'output_text') {
          if (!corpo.output_text) texto += c.text || '';
          for (const a of c.annotations || []) if (a.type === 'url_citation' && a.url) fontes.push({ titulo: a.title || a.url, url: a.url });
        }
      }
    }
    const pesquisou = (corpo.output || []).some((i) => i.type === 'web_search_call');
    return { conteudo: texto, fontes, pesquisou, modelo: corpo.model || alias, tokens: corpo.usage?.total_tokens ?? null, latenciaMs: Date.now() - inicio };
  };
}
