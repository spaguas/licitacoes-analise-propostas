// Catálogo de objetos de UMA extração (edital + TR de uma licitação).
// Não existe lista de produtos predefinida: o catálogo nasce das linhas oficiais de aquisição.
//
// Fluxo:
//  1) só linhas do tipo AQUISICAO criam objetos; componentes e características de um conjunto
//     ficam registrados como ignorados (não criam itens adicionais);
//  2) ocorrências com a mesma chave de identidade são agrupadas (edital e TR juntos);
//  3) reconciliação local: divergências de nome e de numeração são resolvidas quando as
//     evidências concordam; quando não concordam, os candidatos ficam SEPARADOS, cada um com o
//     seu catalog_id, e marcados como PENDENTE para revisão humana.
import {
  RECONCILIACAO,
  chaveDeIdentidade,
  gerarItemId,
  lerChave,
  limparCodigo,
  normalizarNome,
  rotuloOficial,
  semelhancaNomes,
} from '../../../shared/item-identity.js';

export const TIPO_LINHA = Object.freeze({ AQUISICAO: 'AQUISICAO', COMPONENTE: 'COMPONENTE', CARACTERISTICA: 'CARACTERISTICA' });
export const MOTIVO = Object.freeze({
  MESMO_NUMERO_NOMES_DIFERENTES: 'MESMO_NUMERO_NOMES_DIFERENTES',
  NUMERACAO_DIVERGENTE: 'NUMERACAO_DIVERGENTE',
  GRUPO_AMBIGUO: 'GRUPO_AMBIGUO',
  NOME_AMBIGUO: 'NOME_AMBIGUO',
  NOMES_PARECIDOS: 'NOMES_PARECIDOS',
});

export const LIMIARES_PADRAO = Object.freeze({ conciliar: 0.75, duvida: 0.45 });

// Ordem de preferência do nome oficial: o edital (planilha de itens) vence o TR.
const PRIORIDADE_DOC = { EDITAL: 0, TR: 1 };

function validarLinha(linha, i) {
  const erros = [];
  if (!linha || typeof linha !== 'object') return [`linha ${i}: formato inválido`];
  if (!Object.values(TIPO_LINHA).includes(linha.tipo)) erros.push(`linha ${i}: tipo desconhecido (${linha.tipo})`);
  if (!limparCodigo(linha.numero) && !normalizarNome(linha.nome)) erros.push(`linha ${i}: sem número e sem nome`);
  if (!linha.documento) erros.push(`linha ${i}: sem documento de origem`);
  return erros;
}

function novaEntrada(oc) {
  return {
    numero_oficial: limparCodigo(oc.numero),
    lote_oficial: limparCodigo(oc.lote),
    nomes: [oc.nome],
    nome_oficial: oc.nome,
    evidencias: [oc],
    documentos: new Set([oc.documento]),
    reconciliation_status: RECONCILIACAO.CONCILIADO,
    motivo: null,
    conflito_id: null,
    absorvidas: [],
  };
}

function absorver(destino, origem, observacao) {
  destino.evidencias.push(...origem.evidencias);
  for (const d of origem.documentos) destino.documentos.add(d);
  destino.nomes.push(...origem.nomes);
  destino.absorvidas.push(observacao);
}

function escolherNomeOficial(entrada) {
  const ordenadas = [...entrada.evidencias].sort(
    (a, b) => (PRIORIDADE_DOC[a.documento] ?? 9) - (PRIORIDADE_DOC[b.documento] ?? 9) || (a.pagina ?? 0) - (b.pagina ?? 0),
  );
  return ordenadas[0]?.nome ?? entrada.nomes[0];
}

function semelhancaEntradas(a, b) {
  let melhor = 0;
  for (const x of a.nomes) for (const y of b.nomes) melhor = Math.max(melhor, semelhancaNomes(x, y));
  return melhor;
}

function compartilhamDocumento(a, b) {
  for (const d of a.documentos) if (b.documentos.has(d)) return true;
  return false;
}

// Agrupa as ocorrências de uma mesma chave em blocos de nomes compatíveis.
function agruparPorNome(ocorrencias, limiar) {
  const blocos = [];
  for (const oc of ocorrencias) {
    const bloco = blocos.find((b) => b.some((x) => semelhancaNomes(x.nome, oc.nome) >= limiar));
    if (bloco) bloco.push(oc);
    else blocos.push([oc]);
  }
  return blocos;
}

export function montarCatalogo({ extracao_id, linhas = [], limiares = LIMIARES_PADRAO } = {}) {
  if (!extracao_id) throw new Error('montarCatalogo: extracao_id é obrigatório.');
  const erros = linhas.flatMap((l, i) => validarLinha(l, i));
  if (erros.length) {
    const e = new Error(`Linhas inválidas: ${erros.join('; ')}`);
    e.detalhes = erros;
    throw e;
  }

  const ignoradas = [];
  const porChave = new Map();
  linhas.forEach((linha, ordem) => {
    if (linha.tipo !== TIPO_LINHA.AQUISICAO) {
      ignoradas.push({ ...linha, ordem, motivo: 'Componente ou característica de um conjunto: não cria item.' });
      return;
    }
    const oc = { ...linha, ordem };
    const chave = chaveDeIdentidade(oc);
    if (!porChave.has(chave)) porChave.set(chave, []);
    porChave.get(chave).push(oc);
  });

  // 2) mesma chave: um bloco de nomes compatíveis vira uma entrada; vários blocos viram candidatos.
  let entradas = [];
  let proximoConflito = 1;
  const conflitos = [];
  const abrirConflito = (motivo, participantes) => {
    // Se algum participante já está em outro conflito, os conflitos se juntam num só.
    const existentes = [...new Set(participantes.map((p) => p.conflito_id).filter(Boolean))];
    let conflito = conflitos.find((c) => c.conflito_id === existentes[0]);
    if (!conflito) {
      conflito = { conflito_id: `cf_${String(proximoConflito++).padStart(3, '0')}`, motivo, participantes: new Set() };
      conflitos.push(conflito);
    }
    for (const outroId of existentes.slice(1)) {
      const outro = conflitos.find((c) => c.conflito_id === outroId);
      for (const p of outro.participantes) participantes.push(p);
      conflitos.splice(conflitos.indexOf(outro), 1);
    }
    for (const p of participantes) {
      p.reconciliation_status = RECONCILIACAO.PENDENTE;
      p.motivo = p.motivo ?? motivo;
      p.conflito_id = conflito.conflito_id;
      conflito.participantes.add(p);
    }
  };
  const pendente = (e) => e.reconciliation_status === RECONCILIACAO.PENDENTE;

  for (const [chave, ocorrencias] of porChave) {
    const blocos = agruparPorNome(ocorrencias, limiares.conciliar);
    const novas = blocos.map((bloco) => {
      const e = novaEntrada(bloco[0]);
      e.chave = chave;
      for (const oc of bloco.slice(1)) absorver(e, novaEntrada(oc), { de: 'mesma chave', nome: oc.nome, documento: oc.documento });
      return e;
    });
    if (novas.length > 1 && lerChave(chave).tipo === 'NUMERO') abrirConflito(MOTIVO.MESMO_NUMERO_NOMES_DIFERENTES, novas);
    entradas.push(...novas);
  }

  // 3) reconciliação local entre chaves diferentes.
  const remover = new Set();
  const ativos = () => entradas.filter((e) => !remover.has(e));

  // 3a) item numerado sem grupo x mesmo número dentro de um grupo (ex.: TR omite o grupo).
  for (const solto of ativos().filter((e) => e.numero_oficial && !e.lote_oficial)) {
    const candidatos = ativos().filter((e) => e !== solto && e.lote_oficial && e.numero_oficial === solto.numero_oficial);
    if (!candidatos.length) continue;
    const parecidos = candidatos.filter((c) => semelhancaEntradas(c, solto) >= limiares.conciliar);
    const duvidosos = candidatos.filter((c) => semelhancaEntradas(c, solto) >= limiares.duvida);
    if (parecidos.length === 1 && duvidosos.length === 1 && !pendente(solto)) {
      absorver(parecidos[0], solto, { de: 'grupo omitido', numero: solto.numero_oficial });
      remover.add(solto);
    } else if (duvidosos.length) {
      abrirConflito(MOTIVO.GRUPO_AMBIGUO, [solto, ...duvidosos]);
    }
  }

  // 3b) item sem número x itens numerados (ex.: TR descreve o item só pelo nome).
  for (const semNumero of ativos().filter((e) => !e.numero_oficial)) {
    const numerados = ativos().filter(
      (e) => e.numero_oficial && (!semNumero.lote_oficial || e.lote_oficial === semNumero.lote_oficial),
    );
    const fortes = numerados.filter((e) => semelhancaEntradas(e, semNumero) >= limiares.conciliar);
    const duvidosos = numerados.filter((e) => {
      const s = semelhancaEntradas(e, semNumero);
      return s >= limiares.duvida && s < limiares.conciliar;
    });
    if (fortes.length === 1 && !duvidosos.length && !pendente(semNumero)) {
      absorver(fortes[0], semNumero, { de: 'sem número', nome: semNumero.nome_oficial });
      remover.add(semNumero);
    } else if (fortes.length + duvidosos.length > 0) {
      abrirConflito(MOTIVO.NOME_AMBIGUO, [semNumero, ...fortes, ...duvidosos]);
    }
  }

  // 3c) itens sem número com nomes parecidos, mas não iguais.
  const semNumero = ativos().filter((e) => !e.numero_oficial);
  for (let i = 0; i < semNumero.length; i++) {
    for (let j = i + 1; j < semNumero.length; j++) {
      const [a, b] = [semNumero[i], semNumero[j]];
      if (remover.has(a) || remover.has(b) || a.lote_oficial !== b.lote_oficial) continue;
      const s = semelhancaEntradas(a, b);
      if (s >= limiares.conciliar && !compartilhamDocumento(a, b) && !pendente(a) && !pendente(b)) {
        absorver(a, b, { de: 'nome parecido', nome: b.nome_oficial });
        remover.add(b);
      } else if (s >= limiares.duvida && !compartilhamDocumento(a, b)) {
        abrirConflito(MOTIVO.NOMES_PARECIDOS, [a, b]);
      }
    }
  }

  // 3d) mesmo nome, números diferentes no mesmo grupo.
  //     Se os dois números aparecem num mesmo documento, são itens distintos (ex.: cota principal e
  //     cota reservada). Se cada número só aparece num documento diferente, a numeração diverge.
  const numerados = ativos().filter((e) => e.numero_oficial);
  for (let i = 0; i < numerados.length; i++) {
    for (let j = i + 1; j < numerados.length; j++) {
      const [a, b] = [numerados[i], numerados[j]];
      if (a.lote_oficial !== b.lote_oficial || a.numero_oficial === b.numero_oficial) continue;
      if (semelhancaEntradas(a, b) < limiares.conciliar) continue;
      if (!compartilhamDocumento(a, b)) abrirConflito(MOTIVO.NUMERACAO_DIVERGENTE, [a, b]);
    }
  }

  entradas = ativos();
  entradas.sort((a, b) => Math.min(...a.evidencias.map((x) => x.ordem)) - Math.min(...b.evidencias.map((x) => x.ordem)));

  const itens = entradas.map((e, i) => {
    const catalog_id = `${extracao_id}#${String(i + 1).padStart(3, '0')}`;
    const nome_oficial = escolherNomeOficial(e);
    const item = {
      catalog_id,
      item_id: gerarItemId(extracao_id, e.chave, normalizarNome(nome_oficial)),
      chave: e.chave,
      numero_oficial: e.numero_oficial,
      lote_oficial: e.lote_oficial,
      nome_oficial,
      variantes_de_nome: [...new Set(e.nomes)].filter((n) => n !== nome_oficial),
      documentos: [...e.documentos].sort(),
      evidencias: e.evidencias.map(({ documento, pagina, trecho, nome, numero, lote }) => ({ documento, pagina, trecho, nome, numero, lote })),
      reconciliation_status: e.reconciliation_status,
      motivo: e.motivo,
      conflito_id: e.conflito_id,
      reconciliacoes_automaticas: e.absorvidas,
    };
    item.rotulo = rotuloOficial(item);
    e.catalog_id = catalog_id;
    return item;
  });

  const ids = new Set(itens.map((i) => i.item_id));
  if (ids.size !== itens.length) throw new Error('Colisão de item_id no catálogo: revise a extração.');

  return {
    extracao_id,
    itens,
    ignoradas,
    conflitos: conflitos
      .map((c) => ({
        conflito_id: c.conflito_id,
        motivo: c.motivo,
        catalog_ids: [...c.participantes].filter((p) => !remover.has(p)).map((p) => p.catalog_id).sort(),
      }))
      .filter((c) => c.catalog_ids.length > 0),
    historico: [],
  };
}

export function buscarPorItemId(catalogo, itemId) {
  return catalogo.itens.find((i) => i.item_id === itemId) ?? null;
}

export function buscarPorCatalogId(catalogo, catalogId) {
  return catalogo.itens.find((i) => i.catalog_id === catalogId) ?? null;
}

// O que a IA recebe: só o item_id e uma descrição de contexto. A resposta da IA traz o item_id
// e o backend recupera nome e número oficiais por ele.
export function itensParaIA(catalogo) {
  return catalogo.itens.map((i) => ({ item_id: i.item_id, descricao: i.nome_oficial }));
}

export function rotuloDoItem(catalogo, itemId) {
  const item = buscarPorItemId(catalogo, itemId);
  if (!item) return null;
  return { item_id: item.item_id, catalog_id: item.catalog_id, numero_oficial: item.numero_oficial, lote_oficial: item.lote_oficial, nome_oficial: item.nome_oficial, rotulo: item.rotulo };
}

export function pendentes(catalogo) {
  return catalogo.itens.filter((i) => i.reconciliation_status === RECONCILIACAO.PENDENTE);
}
