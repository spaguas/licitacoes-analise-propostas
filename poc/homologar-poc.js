#!/usr/bin/env node
// Homologação da POC do catálogo por edital e da identidade compartilhada de itens.
//
// Roda cada cenário de poc/cenarios/*.json pelo mesmo fluxo do sistema:
//   montar catálogo -> conferir requisitos da IA -> vincular documentos do fornecedor
//   -> revisão humana dos conflitos -> atualizar requisitos -> o que entra na análise
// e compara o resultado com o gabarito de cada cenário. Não chama IA nenhuma (as respostas da IA
// estão gravadas nos cenários) e não gasta tokens.
//
// Uso (na pasta do projeto):  node poc/homologar-poc.js [--saida docs/homologacao]
// Saída: resumo na tela + relatório .md e .json na pasta de saída. Código de saída 0 = HOMOLOGADO.
import { readdirSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizarNome } from '../shared/item-identity.js';
import { montarCatalogo, pendentes } from '../backend/src/catalogo/catalogo.js';
import { atualizarAposRevisao, normalizarRequisitos, requisitosParaAnalise } from '../backend/src/catalogo/requisitos.js';
import { resolverConflito } from '../backend/src/catalogo/revisao.js';
import { buscarPorNumeracao, vincularDocumentoFornecedor } from '../backend/src/catalogo/vinculos.js';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const SAIDA = args.includes('--saida') ? args[args.indexOf('--saida') + 1] : join(RAIZ, 'docs', 'homologacao');
const PASTA_CENARIOS = join(RAIZ, 'poc', 'cenarios');

function localizar(catalogo, ref) {
  const achados = catalogo.itens.filter((i) => {
    if ('numero' in ref && (i.numero_oficial ?? null) !== (ref.numero ?? null)) return false;
    if ('lote' in ref && (i.lote_oficial ?? null) !== (ref.lote ?? null)) return false;
    if ('nome' in ref) {
      const alvo = normalizarNome(ref.nome);
      if (![i.nome_oficial, ...i.variantes_de_nome].some((n) => normalizarNome(n) === alvo)) return false;
    }
    return true;
  });
  if (achados.length !== 1) throw new Error(`Referência ${JSON.stringify(ref)} encontrou ${achados.length} objetos no catálogo (o cenário precisa apontar um só).`);
  return achados[0];
}

const resumoItens = (c) => c.itens.map((i) => [i.lote_oficial, i.numero_oficial, i.reconciliation_status]);

function executar(cenario) {
  const verificacoes = [];
  const conferir = (nome, obtido, esperado) => {
    const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
    verificacoes.push({ nome, ok, obtido, esperado });
  };
  const E = cenario.esperado;

  // 1) catálogo
  let catalogo = montarCatalogo({ extracao_id: cenario.extracao_id, linhas: cenario.linhas });
  if (E.catalogo_inicial) {
    conferir('Catálogo: objetos e situação', resumoItens(catalogo), E.catalogo_inicial.itens);
    conferir('Catálogo: linhas que não criam item', catalogo.ignoradas.length, E.catalogo_inicial.ignoradas);
    conferir('Catálogo: conflitos para revisão', catalogo.conflitos.map((c) => c.motivo), E.catalogo_inicial.conflitos);
  }

  // 2) requisitos devolvidos pela IA (gravados no cenário)
  const brutos = (cenario.requisitos ?? []).map(({ item_ref, ...r }) => (item_ref ? { ...r, item_id: localizar(catalogo, item_ref).item_id } : r));
  let { aceitos: requisitos, rejeitados } = normalizarRequisitos(catalogo, brutos);
  if (E.requisitos) {
    conferir('Requisitos aceitos', requisitos.length, E.requisitos.aceitos);
    conferir('Requisitos recusados (motivo)', rejeitados.map((r) => r.motivos[0]), E.requisitos.rejeitados);
    conferir('Requisitos pré-validados', requisitos.filter((r) => r.validated).length, E.requisitos.validados);
    if (E.requisitos.rotulos) conferir('Rótulos vindos do catálogo', requisitos.map((r) => r.item_rotulo).filter(Boolean), E.requisitos.rotulos);
    if (E.requisitos.escopo_categoria) conferir('Escopo x categoria', requisitos.map((r) => [r.escopo, r.categoria]), E.requisitos.escopo_categoria);
  }
  const vazouPendente = requisitosParaAnalise(requisitos).some((r) => r.item_id && pendentes(catalogo).some((i) => i.item_id === r.item_id));
  conferir('Nenhum requisito de item PENDENTE entra na análise', vazouPendente, false);

  // 3) documentos do fornecedor
  if (cenario.fornecedor) {
    const f = cenario.fornecedor;
    const ids = [...(f.item_refs ?? []).map((ref) => localizar(catalogo, ref).item_id), ...(f.item_ids_literais ?? [])];
    const r = vincularDocumentoFornecedor(catalogo, { documento_id: f.documento_id, cnpj: f.cnpj, item_ids: ids });
    conferir('Vínculos aceitos (rótulo do catálogo)', r.vinculos.map((v) => v.rotulo), E.vinculos.aceitos);
    conferir('Vínculos recusados (motivo)', r.rejeitados.map((x) => x.motivo), E.vinculos.rejeitados);
  }
  for (const b of cenario.buscas ?? []) {
    const r = buscarPorNumeracao(catalogo, b.texto);
    conferir(`Busca "${b.texto}": vínculo automático`, r.encontrado, b.encontrado_ref ? localizar(catalogo, b.encontrado_ref).item_id : null);
    conferir(`Busca "${b.texto}": sugestões`, r.sugestoes.map((s) => s.rotulo), b.sugestoes);
  }

  // 4) revisão humana
  for (const rev of cenario.revisoes ?? []) {
    const conflito = catalogo.conflitos.find((c) => c.motivo === rev.motivo);
    if (!conflito) {
      conferir(`Revisão: conflito ${rev.motivo} existe`, false, true);
      continue;
    }
    const manter = rev.manter_ref ? localizar(catalogo, rev.manter_ref).catalog_id : null;
    const r = resolverConflito(catalogo, { conflito_id: conflito.conflito_id, decisao: rev.decisao, manter, usuario: rev.usuario, justificativa: rev.justificativa, quando: '2026-12-04T00:00:00Z' });
    catalogo = r.catalogo;
    requisitos = atualizarAposRevisao(catalogo, requisitos, r.mapaItemIds);
  }
  if (E.catalogo_final) {
    conferir('Catálogo após revisão', resumoItens(catalogo), E.catalogo_final.itens);
    conferir('Pendências após revisão', pendentes(catalogo).length, E.catalogo_final.pendentes);
    conferir('Revisões registradas no histórico', catalogo.historico.length, (cenario.revisoes ?? []).length);
  }
  if ('para_analise_final' in E) conferir('Requisitos que entram na análise', requisitosParaAnalise(requisitos).length, E.para_analise_final);
  if (E.rotulos_finais) conferir('Rótulos após revisão', requisitos.map((r) => r.item_rotulo).filter(Boolean), E.rotulos_finais);

  return { id: cenario.id, titulo: cenario.titulo, rf: cenario.rf, objetivo: cenario.objetivo, observacao: cenario.observacao ?? null, aprovado: verificacoes.every((v) => v.ok), verificacoes };
}

const arquivos = readdirSync(PASTA_CENARIOS).filter((f) => f.endsWith('.json')).sort();
const resultados = arquivos.map((f) => {
  const cenario = JSON.parse(readFileSync(join(PASTA_CENARIOS, f), 'utf8'));
  try {
    return executar(cenario);
  } catch (e) {
    return { id: cenario.id, titulo: cenario.titulo, rf: cenario.rf, objetivo: cenario.objetivo, aprovado: false, erro: e.message, verificacoes: [] };
  }
});

const totalVer = resultados.reduce((s, r) => s + r.verificacoes.length, 0);
const okVer = resultados.reduce((s, r) => s + r.verificacoes.filter((v) => v.ok).length, 0);
const aprovados = resultados.filter((r) => r.aprovado).length;
const homologado = aprovados === resultados.length && resultados.length > 0;
const rfs = [...new Set(resultados.flatMap((r) => r.rf))].sort();
const agora = new Date();
const local = Object.fromEntries(new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(agora).map((p) => [p.type, p.value]));
const carimbo = `${local.year}${local.month}${local.day}-${local.hour}${local.minute}`;

// Tela
console.log('== 3) POC: catálogo por edital e identidade de itens');
for (const r of resultados) {
  console.log(`${r.aprovado ? 'OK   ' : 'FALHA'} ${r.id} ${r.titulo} (${r.verificacoes.filter((v) => v.ok).length}/${r.verificacoes.length})`);
  if (r.erro) console.log(`      erro: ${r.erro}`);
  for (const v of r.verificacoes.filter((x) => !x.ok)) console.log(`      ${v.nome}: obtido ${JSON.stringify(v.obtido)}, esperado ${JSON.stringify(v.esperado)}`);
}
console.log(`POC: ${aprovados}/${resultados.length} cenários aprovados · ${okVer}/${totalVer} verificações · requisitos cobertos: ${rfs.join(', ')}`);
console.log(`RESULTADO POC: ${homologado ? 'HOMOLOGADO' : 'REPROVADO'}`);

// Relatórios
mkdirSync(SAIDA, { recursive: true });
const md = [
  '# Homologação da POC: catálogo por edital e identidade de itens',
  '',
  `Data: ${agora.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}  `,
  `Resultado: **${homologado ? 'HOMOLOGADO' : 'REPROVADO'}**  `,
  `Cenários aprovados: ${aprovados} de ${resultados.length} · Verificações: ${okVer} de ${totalVer}  `,
  `Requisitos do SRS cobertos: ${rfs.join(', ')}`,
  '',
  'Critério de aceite: todos os cenários aprovados, nenhum requisito de item PENDENTE na análise e nenhum vínculo fora do catálogo.',
  '',
  '| Cenário | Título | Requisitos (SRS) | Verificações | Resultado |',
  '|---|---|---|---|---|',
  ...resultados.map((r) => `| ${r.id} | ${r.titulo} | ${r.rf.join(', ')} | ${r.verificacoes.filter((v) => v.ok).length}/${r.verificacoes.length} | ${r.aprovado ? 'Aprovado' : 'Reprovado'} |`),
  '',
  ...resultados.flatMap((r) => [
    `## ${r.id}. ${r.titulo}`,
    '',
    r.objetivo,
    '',
    ...(r.erro ? [`Erro: ${r.erro}`, ''] : []),
    ...r.verificacoes.map((v) => `- [${v.ok ? 'x' : ' '}] ${v.nome}${v.ok ? '' : `: obtido \`${JSON.stringify(v.obtido)}\`, esperado \`${JSON.stringify(v.esperado)}\``}`),
    ...(r.observacao ? ['', `Observação: ${r.observacao}`] : []),
    '',
  ]),
].join('\n');
writeFileSync(join(SAIDA, `poc-catalogo-${carimbo}.md`), md);
writeFileSync(join(SAIDA, `poc-catalogo-${carimbo}.json`), JSON.stringify({ data: agora.toISOString(), homologado, aprovados, total: resultados.length, verificacoes: { ok: okVer, total: totalVer }, requisitos_cobertos: rfs, resultados }, null, 2));
console.log(`Relatório: ${join(SAIDA, `poc-catalogo-${carimbo}.md`)}`);
process.exit(homologado ? 0 : 1);
