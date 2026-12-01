// Cancelamento de tarefas. O orquestrador roda cada tarefa com um "sinal" (AbortSignal) guardado no contexto
// assíncrono; o leitor de PDF e as chamadas de IA usam esse sinal, então "Cancelar processamento" interrompe
// a chamada em andamento na hora, sem precisar passar o sinal por todas as etapas.
import { AsyncLocalStorage } from 'node:async_hooks';

const contexto = new AsyncLocalStorage();

export class ErroCancelado extends Error {
  constructor() { super('cancelado pelo usuário'); this.cancelado = true; }
}

export const rodarComSinal = (sinal, fn) => contexto.run({ sinal }, fn);
export const sinalAtual = () => contexto.getStore()?.sinal ?? null;
export const foiCancelado = () => Boolean(sinalAtual()?.aborted);

// Sinal para um fetch: tempo limite + cancelamento da tarefa (o que vier primeiro).
export function sinalComTempo(ms) {
  const tempo = AbortSignal.timeout(ms);
  const s = sinalAtual();
  return s ? AbortSignal.any([s, tempo]) : tempo;
}

export function verificarCancelado() {
  if (foiCancelado()) throw new ErroCancelado();
}
