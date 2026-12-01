// Quem está fazendo a ação (usuário logado) durante a requisição, sem passar o usuário por todas as funções.
// O roteador HTTP roda cada rota com rodarComUsuario; o histórico do pregão lê usuarioAtual().
import { AsyncLocalStorage } from 'node:async_hooks';

const contexto = new AsyncLocalStorage();
export const rodarComUsuario = (usuario, fn) => contexto.run({ usuario }, fn);
export const usuarioAtual = () => contexto.getStore()?.usuario ?? null;
