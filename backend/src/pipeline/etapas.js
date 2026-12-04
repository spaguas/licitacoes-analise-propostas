// Etapas do processamento. Cada função recebe uma tarefa do orquestrador.
//  analisar_documento     E0/E1/E2: lê o PDF no pdf-worker, grava partes, itens, conflitos e o esqueleto
//  e3_lote                E3: tipifica um lote de linhas do esqueleto (básico: ia-leve; senão divide ia-forte|ia-media)
//  e3b_capitulo           E3: requisitos gerais (ia-forte|ia-media) e habilitação (básica: ia-leve) em texto corrido
//  analisar_proposta      E4: extrai a proposta (ia-media; nuvem só com texto mascarado)
//  analisar_item_proposta E5 + E6: de-para e avaliação de um item de uma proposta
import { cosseno, localizarTrecho, normalizar, vetorNgramas } from '../nucleo/texto.js';
import { mascarar } from '../nucleo/lgpd.js';
import { avaliar, combinarPareceres, rotulosDosCamposDaProposta, STATUS } from '../nucleo/regras.js';
import { normalizarNumeroItem } from '../nucleo/normalizacao.js';
import { aplicaAoItem } from '../nucleo/aplicabilidade.js';
import { combinarDocumentos, grupoDoItem, mesclarCampos, principalDe } from '../nucleo/grupos.js';
import { detectarJulgamento } from '../nucleo/julgamento.js';
import { conflitosDosAnexos, ligarAnexosAosItens } from '../nucleo/anexos.js';
import { detectarAgrupamentos, nomeGrupo } from '../nucleo/agrupamentos.js';
import { linhasBasicas } from '../nucleo/dificuldade.js';
import { aliasesDaRota } from '../ia/roteador.js';
import { celulasNovas, limparRepeticoes, paginasDeHabilitacao, paraConfirmar } from '../nucleo/economia.js';
import { carregarPrompt, separarE3, separarE3b, validarE3, validarE3b, validarE3bTolerante, validarE3Tolerante, validarE4, validarE5, validarE6, validarPesquisaWeb } from '../ia/validacoes.js';
import { lerJson } from '../ia/roteador.js';

const PROMPTS = {
  e3: carregarPrompt('e3_tipificar_linhas'),
  e3b: carregarPrompt('e3b_texto_corrido'),
  e4: carregarPrompt('e4_proposta'),
  e5: carregarPrompt('e5_pares'),
  e6: carregarPrompt('e6_texto_livre'),
  e6b: carregarPrompt('e6b_habilitacao'),
  pw: carregarPrompt('pesquisa_web'),
};
const msgs = (prompt, dados) => [
  { role: 'system', content: prompt.texto },
  { role: 'user', content: JSON.stringify(dados) },
];
const fatiar = (lista, n) => Array.from({ length: Math.ceil(lista.length / n) }, (_, i) => lista.slice(i * n, i * n + n));
const slug = (t) => normalizar(t).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const LIMITE_CAPITULO = 12000;
const LIMITE_PROPOSTA = 14000;

function fatiarTexto(texto, limite) {
  const partes = []; let atual = '';
  for (const par of String(texto).split(/\n/)) {
    if ((atual + par).length > limite && atual) { partes.push(atual); atual = ''; }
    atual += `${par}\n`;
  }
  if (atual.trim()) partes.push(atual);
  return partes;
}

export function criarEtapas({ repo, roteador, pdfWorker, embedder, config, lerArquivo, pesquisaWeb = null }) {
  // ------------------------------------------------------------------ E0/E1/E2
  // Documento excluído (ou trocado) enquanto a tarefa rodava: ela termina sem gravar nada.
  const documentoExiste = async (id) => Boolean(id && await repo.obter('documentos', id));

  async function analisar_documento(tarefa, { agendar, progresso }) {
    const doc = await repo.obter('documentos', tarefa.payload.documento_id);
    if (!doc) return;
    const pdf = await lerArquivo(doc.caminho);
    await progresso(5, 'Lendo o PDF (texto, tabelas, anexos e marcadores de lista)');
    const a = await pdfWorker.analisarEdital(pdf);
    if (!(await documentoExiste(doc.id))) return;
    await progresso(70, `PDF lido: ${a.conversao.paginas.length} páginas. Gravando anexos, itens e conflitos`);
    const analise = {
      metadados: a.metadados,
      partes: a.partes,
      tabelas_itens: a.tabelas_itens,
      capitulos: a.capitulos,
      esqueleto: a.esqueleto,
      anexos_especificacao: a.anexos_especificacao || [],
      paginas: a.conversao.paginas.map((p) => ({ pagina: p.pagina, texto: p.texto })),
      paginas_sem_texto: a.conversao.paginas_sem_texto,
    };
    await repo.atualizar('documentos', doc.id, { analise, paginas: a.conversao.paginas.length, status: 'analisado' });

    await repo.remover('partes_documento', { documento_id: doc.id });
    for (const p of a.partes) {
      await repo.inserir('partes_documento', { documento_id: doc.id, pregao_id: doc.pregao_id, titulo: p.titulo, nome: p.nome, tipo: p.tipo, pagina_inicio: p.pagina_inicio, gera_requisitos: p.gera_requisitos });
    }

    if (doc.papel === 'edital') {
      const pregao = await repo.obter('pregoes', doc.pregao_id);
      const m = a.metadados;
      await repo.atualizar('pregoes', pregao.id, {
        modalidade: pregao.modalidade || m.modalidade || null, forma: pregao.forma || m.forma || null,
        numero: pregao.numero || m.numero, processo: pregao.processo || m.processo, uasg: pregao.uasg || m.uasg,
        orgao: pregao.orgao || m.orgao, criterio: pregao.criterio || m.criterio_julgamento,
        valor_total: pregao.valor_total ?? m.valor_total, validade_minima_dias: pregao.validade_minima_dias ?? m.validade_minima_proposta_dias,
        atualizado_em: new Date().toISOString(),
      });
    }

    await atualizarItensEConflitos(doc.pregao_id);
    await atualizarJulgamento(doc.pregao_id);
    await progresso(90, 'Preparando a extração de requisitos por item');

    // Requisitos técnicos por item: só do TR (ou do edital, se o TR estiver dentro dele).
    const docs = await repo.buscar('documentos', { pregao_id: doc.pregao_id });
    const temTr = docs.some((d) => d.papel === 'tr');
    const fonteDosItens = doc.papel === 'tr' || (doc.papel === 'edital' && !temTr);
    // Anexos de especificação técnica (um por objeto: "Anexo X - Fonte de alimentação ATX"): cada anexo ligado a um
    // item vira um bloco de linhas daquele item, igual aos blocos do esqueleto, e segue para a IA (E3).
    const blocosAnexos = (fonteDosItens || doc.papel === 'anexo') ? await blocosDosAnexos(doc.pregao_id, analise.anexos_especificacao) : {};
    const blocosEsqueleto = fonteDosItens && !a.esqueleto.sem_marcadores ? a.esqueleto.blocos : {};
    const blocos = { ...blocosEsqueleto };
    for (const [chave, bloco] of Object.entries(blocosAnexos)) {
      blocos[chave] = blocos[chave] ? { ...blocos[chave], linhas: [...blocos[chave].linhas, ...bloco.linhas] } : bloco;
    }
    if (Object.keys(blocos).length) {
      if (fonteDosItens && !a.esqueleto.sem_marcadores) {
        await repo.remover('linhas_esqueleto', { pregao_id: doc.pregao_id });
      } else {
        // Só as linhas de anexo que este documento vai regravar (as do esqueleto de outro documento ficam).
        const codigosNovos = new Set(Object.values(blocosAnexos).flatMap((b) => b.linhas.map((l) => l.id)));
        const prefixos = Object.values(blocosAnexos).map((b) => b.prefixo);
        for (const l of await repo.buscar('linhas_esqueleto', { pregao_id: doc.pregao_id })) {
          if (codigosNovos.has(l.codigo) || prefixos.some((pf) => l.codigo.startsWith(pf))) await repo.remover('linhas_esqueleto', { id: l.id });
        }
      }
      // Lote de cada item: do bloco do TR ("Lote 1 › Item 2") ou, se não houver, da tabela de itens.
      const loteDaTabela = Object.fromEntries((await repo.buscar('itens', { pregao_id: doc.pregao_id })).map((i) => [i.numero, i.lote ? String(i.lote) : null]));
      for (const [chaveBloco, bloco] of Object.entries(blocos)) {
        const loteBloco = bloco.lote ?? (bloco.item ? loteDaTabela[bloco.item] ?? null : null);
        for (const l of bloco.linhas) {
          await repo.inserir('linhas_esqueleto', { pregao_id: doc.pregao_id, codigo: l.id, item_numero: bloco.item, lote: loteBloco, secao: l.secao, nivel: l.nivel, texto: l.texto, pagina: l.pagina, pai: l.pai || null, so_agrupa: l.so_agrupa });
        }
        const validas = bloco.linhas.filter((l) => !l.so_agrupa).map((l) => l.id);
        const partes = fatiar(validas, config.e3LinhasPorLote); // pedaços de até N linhas por chamada de IA
        const nomeBloco = bloco.item ? `Item ${bloco.item} · ${bloco.descricao}` : bloco.lote ? `${nomeGrupo(bloco.lote)} · requisitos comuns` : 'gerais';
        for (const [i, parte] of partes.entries()) {
          const titulo = `Requisitos · ${nomeBloco} · parte ${i + 1} de ${partes.length}`;
          await agendar(doc.pregao_id, 'e3_lote', `${doc.id}:${chaveBloco}:${i}`, { documento_id: doc.id, item_numero: bloco.item, lote: loteBloco, descricao: bloco.descricao, codigos: parte, titulo });
        }
      }
    }
    // Sem marcadores de lista: a IA extrai os itens direto dos capítulos de especificação.
    const capitulos = a.capitulos || [];
    for (const cap of capitulos) {
      const titulo = normalizar(cap.titulo);
      // Com anexos de especificação por item, as exigências dos itens já vêm deles (sem duplicar pela IA de capítulo).
      const ehEspecificacao = fonteDosItens && a.esqueleto.sem_marcadores && !Object.keys(blocosAnexos).length && /ESPECIFICA|DESCRICAO DA SOLUCAO/.test(titulo);
      const ehGeral = config.capitulosGerais.some((p) => titulo.includes(normalizar(p)));
      const ehHabilitacao = doc.papel !== 'edital' && config.capitulosHabilitacao.some((p) => titulo.includes(normalizar(p)));
      if (ehEspecificacao || ehGeral) await agendar(doc.pregao_id, 'e3b_capitulo', `${doc.id}:${cap.titulo}:TECNICO`, { documento_id: doc.id, titulo: cap.titulo, categoria: 'TECNICO', rotulo: `Requisitos gerais · ${cap.titulo}` });
      if (ehHabilitacao) await agendar(doc.pregao_id, 'e3b_capitulo', `${doc.id}:${cap.titulo}:HABILITACAO`, { documento_id: doc.id, titulo: cap.titulo, categoria: 'HABILITACAO', rotulo: `Habilitação · ${cap.titulo}` });
    }
  }

  // Itens para ligar aos anexos: a tabela oficial (traz a coluna ANEXO) ou, sem ela, os itens já gravados.
  async function itensParaAnexos(pregaoId) {
    const docs = (await repo.buscar('documentos', { pregao_id: pregaoId })).filter((d) => d.analise && d.publico);
    const oficial = docs.find((d) => d.papel === 'tr' && d.analise.tabelas_itens?.length) || docs.find((d) => d.analise.tabelas_itens?.length);
    if (oficial) return oficial.analise.tabelas_itens[0].itens.map((i) => ({ numero: i.item, descricao: i.descricao, quantidade: i.quantidade, anexo: i.anexo || null }));
    return (await repo.buscar('itens', { pregao_id: pregaoId })).map((i) => ({ numero: i.numero, descricao: i.descricao, quantidade: i.quantidade, anexo: null }));
  }

  // Um bloco de linhas por anexo ligado a item: "item_10" com "POTÊNCIA: No mínimo 800W", "GARANTIA: No mínimo 12 meses"...
  // Código da linha: item_10-AX-L002 (item, anexo, linha), para o requisito mostrar de onde veio.
  async function blocosDosAnexos(pregaoId, anexos) {
    if (!anexos?.length) return {};
    const { ligacoes } = ligarAnexosAosItens(anexos, await itensParaAnexos(pregaoId));
    const blocos = {};
    for (const { anexo, item } of ligacoes) {
      const prefixo = `item_${item.numero}-A${anexo.romano}-`;
      blocos[`item_${item.numero}`] = {
        item: item.numero, lote: null, descricao: item.descricao, prefixo,
        linhas: anexo.linhas.filter((l) => String(l.texto || '').trim()).map((l, k) => ({
          id: `${prefixo}L${String(k + 1).padStart(3, '0')}`, secao: `Anexo ${anexo.romano} · ${l.secao || 'Especificações'}`,
          nivel: 1, texto: l.texto, pagina: l.pagina, so_agrupa: false,
        })),
      };
    }
    return blocos;
  }

  // Critério de julgamento (por item ou por lote), procurado no edital e no TR inteiros, com o trecho de prova.
  async function atualizarJulgamento(pregaoId) {
    const docs = (await repo.buscar('documentos', { pregao_id: pregaoId })).filter((d) => d.analise?.paginas);
    const paraLer = docs.map((d) => ({ papel: d.papel, nome_arquivo: d.nome_arquivo, paginas: d.analise.paginas }));
    const r = detectarJulgamento(paraLer);
    // Itens que precisam ser ofertados juntos (ex.: processador + placa-mãe), mesmo com o resto julgado por item.
    r.agrupamentos = detectarAgrupamentos(paraLer, (await repo.buscar('itens', { pregao_id: pregaoId })).map((i) => i.numero));
    await repo.atualizar('pregoes', pregaoId, { julgamento_fonte: r });
    if (r.conflito) {
      const nome = (m) => (m === 'lote' ? 'por lote' : 'por item');
      await repo.inserir('conflitos', { pregao_id: pregaoId, campo: 'Critério de julgamento', resolvido: false, valores: [
        { valor: nome(r.conflito.a_favor.modo), fonte: `${r.conflito.a_favor.arquivo}, p. ${r.conflito.a_favor.pagina}: "${r.conflito.a_favor.trecho}"` },
        { valor: nome(r.conflito.contra.modo), fonte: `${r.conflito.contra.arquivo}, p. ${r.conflito.contra.pagina}: "${r.conflito.contra.trecho}"` }] });
    }
  }

  async function atualizarItensEConflitos(pregaoId) {
    const docs = (await repo.buscar('documentos', { pregao_id: pregaoId })).filter((d) => d.analise && d.publico);
    const oficial = docs.find((d) => d.papel === 'tr' && d.analise.tabelas_itens?.length) || docs.find((d) => d.analise.tabelas_itens?.length);
    if (!oficial) return;
    const tabelaOficial = oficial.analise.tabelas_itens[0];
    for (const it of tabelaOficial.itens) {
      await repo.upsert('itens', ['pregao_id', 'numero'], {
        pregao_id: pregaoId, numero: it.item, lote: it.lote, descricao: it.descricao, unidade: it.unidade, quantidade: it.quantidade,
        valor_unitario_estimado: it.valor_unitario_estimado, codigos_catalogo: it.codigos_catalogo,
        fonte: { documento: oficial.nome_arquivo, pagina: tabelaOficial.pagina },
      });
    }
    // Agrupamentos do texto ("agrupamento constituído pelos itens 18 e 19"): itens sem lote na tabela recebem o lote G1, G2...
    // Assim a proposta que disputar o lote precisa ofertar todos os itens dele; os outros itens seguem isolados.
    const agrupamentos = detectarAgrupamentos(docs.map((d) => ({ papel: d.papel, nome_arquivo: d.nome_arquivo, paginas: d.analise.paginas })), tabelaOficial.itens.map((i) => i.item));
    for (const g of agrupamentos) {
      for (const numero of g.itens) {
        const it = tabelaOficial.itens.find((i) => i.item === numero);
        if (it && !it.lote) await repo.upsert('itens', ['pregao_id', 'numero'], { pregao_id: pregaoId, numero, lote: g.lote });
      }
    }

    // Conflitos: o mesmo valor aparece diferente em outro documento/tabela. O sistema registra e não escolhe.
    await repo.remover('conflitos', { pregao_id: pregaoId });
    const referencia = Object.fromEntries(tabelaOficial.itens.map((i) => [i.item, i]));
    for (const d of docs) {
      for (const tb of d.analise.tabelas_itens || []) {
        if (d.id === oficial.id && tb === tabelaOficial) continue;
        for (const it of tb.itens) {
          const ref = referencia[it.item];
          if (!ref || it.valor_unitario_estimado == null || ref.valor_unitario_estimado == null) continue;
          if (Math.abs(it.valor_unitario_estimado - ref.valor_unitario_estimado) > 0.009) {
            await repo.inserir('conflitos', { pregao_id: pregaoId, campo: `Valor unitário estimado do item ${it.item}`, resolvido: false, valores: [
              { valor: ref.valor_unitario_estimado, fonte: `${oficial.nome_arquivo}, p. ${tabelaOficial.pagina}` },
              { valor: it.valor_unitario_estimado, fonte: `${d.nome_arquivo}, p. ${tb.pagina}` }] });
          }
        }
      }
    }
    const somaOficial = tabelaOficial.itens.reduce((s, i) => s + (i.valor_total_estimado || 0), 0);
    const edital = docs.find((d) => d.papel === 'edital');
    const totalEdital = edital?.analise.metadados?.valor_total;
    if (somaOficial && totalEdital && Math.abs(somaOficial - totalEdital) > 0.009) {
      await repo.inserir('conflitos', { pregao_id: pregaoId, campo: 'Valor total da contratação', resolvido: false, valores: [
        { valor: Math.round(somaOficial * 100) / 100, fonte: `${oficial.nome_arquivo} (soma da tabela de itens)` },
        { valor: totalEdital, fonte: `${edital.nome_arquivo} (capa do edital)` }] });
    }
    // Anexos de especificação: número do anexo diferente da tabela, anexo sem item, item sem anexo.
    const itensAnx = await itensParaAnexos(pregaoId);
    for (const d of docs.filter((x) => x.analise.anexos_especificacao?.length)) {
      for (const c of conflitosDosAnexos(ligarAnexosAosItens(d.analise.anexos_especificacao, itensAnx), d.nome_arquivo)) {
        await repo.inserir('conflitos', { pregao_id: pregaoId, resolvido: false, ...c });
      }
    }
  }

  // ------------------------------------------------------------------ E3 (esqueleto)
  async function e3_lote(tarefa, { progresso }) {
    const { documento_id, item_numero, descricao, codigos, lote = null } = tarefa.payload;
    if (!(await documentoExiste(documento_id))) return;
    const todas = await repo.buscar('linhas_esqueleto', { pregao_id: tarefa.pregao_id });
    const porCodigo = Object.fromEntries(todas.map((l) => [l.codigo, l]));
    const linhas = codigos.map((c) => porCodigo[c]).filter((l) => l && String(l.texto || '').trim()) // linha vazia não é exigência
      .map((l) => ({ id: l.codigo, secao: l.secao, texto: l.texto, ...(l.pai ? { pai: porCodigo[l.pai]?.texto } : {}) }));
    await progresso(10, `IA transformando ${linhas.length} linhas do TR em requisitos`);
    // A IA tipifica as linhas. Requisito com erro é descartado (não derruba o lote); linha que ficar sem requisito
    // válido, ou o lote inteiro se nenhuma IA concluir, vira um requisito descritivo copiado da própria linha,
    // marcado para revisão na Etapa 02. Assim nenhuma exigência do TR some por falha da IA.
    // Lote básico (linhas curtas e diretas) começa no Gemini gratuito; o resto é dividido entre ia-forte e ia-media.
    const basico = linhasBasicas(linhas, { maxLinha: config.basicaMaxCaracteresLinha, maxLote: config.basicaMaxCaracteresLote });
    let r = null; let falhaIA = null;
    try {
      r = await roteador.executar({
        tarefa: basico ? 'e3_requisitos_basico' : 'e3_requisitos', pregaoId: tarefa.pregao_id, rota: basico ? config.rotas.basica : config.rotas.e3_requisitos, dados: 'publico',
        montar: async () => ({ mensagens: msgs(PROMPTS.e3, { item: item_numero ?? 'requisitos gerais', descricao, linhas }), mascarado: false }),
        validar: (json) => validarE3Tolerante(json, linhas),
      });
    } catch (erro) {
      falhaIA = erro;
    }
    if (!(await documentoExiste(documento_id))) return;
    const { validos, semRequisito } = r ? separarE3(r.json, linhas) : { validos: [], semRequisito: linhas.map((l) => l.id) };
    const copiados = semRequisito.map((id) => requisitoDaLinha(porCodigo[id]));
    await progresso(90, `Gravando ${validos.length + copiados.length} requisitos${r ? ` (${r.alias})` : ''}${copiados.length ? `, ${copiados.length} copiado(s) da linha para revisão` : ''}`);
    for (const c of codigos) await repo.remover('requisitos', { pregao_id: tarefa.pregao_id, linha_codigo: c });
    const contador = {};
    for (const q of [...validos, ...copiados]) {
      const l = porCodigo[q.linha_id];
      contador[q.linha_id] = (contador[q.linha_id] || 0) + 1;
      await repo.inserir('requisitos', {
        pregao_id: tarefa.pregao_id, item_numero: item_numero ?? null, lote: lote ?? null, codigo: `${q.linha_id}-${contador[q.linha_id]}`, linha_codigo: q.linha_id,
        categoria: 'TECNICO', secao: l.secao, atributo: q.atributo, tipo: q.tipo, operador: q.operador ?? null, valor: q.valor ?? null,
        valor_min: q.valor_min ?? null, valor_max: q.valor_max ?? null, unidade: q.unidade ?? null, opcoes: q.opcoes ?? null,
        condicao: q.condicao ?? null, obrigatorio: q.obrigatorio !== false,
        conflito: q.copiado ? (falhaIA ? `Nenhuma IA conseguiu tipificar esta linha (${String(falhaIA.message).slice(0, 120)}). Requisito copiado da linha: confira.` : 'A IA não tipificou esta linha. Requisito copiado da linha: confira.') : null,
        origem: { documento_id, pagina: l.pagina, trecho: q.trecho, linha: l.codigo, fonte: 'pagina' },
        // Pré-validado: o que a IA tipificou já entra validado (o pregoeiro pode rejeitar ou editar na Etapa 02).
        // Só a linha copiada sem IA fica pendente, porque precisa de conferência humana.
        status_validacao: q.copiado ? 'pendente' : 'validado', extraido_por: q.copiado ? 'cópia da linha (sem IA)' : `${r.alias} · ${PROMPTS.e3.versao}`,
      });
    }
  }

  // Requisito descritivo feito da própria linha do TR ("POTÊNCIA: No mínimo 800W"): o texto inteiro é o trecho literal.
  function requisitoDaLinha(linha) {
    const rotulo = String(linha.texto).includes(':') ? String(linha.texto).split(':')[0] : String(linha.texto).split(/\s+/).slice(0, 4).join(' ');
    const atributo = normalizar(rotulo).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'exigencia';
    return { linha_id: linha.codigo, atributo, tipo: 'texto_livre', trecho: linha.texto, obrigatorio: true, copiado: true };
  }

  // ------------------------------------------------------------------ E3 (texto corrido)
  async function e3b_capitulo(tarefa, { progresso }) {
    const { documento_id, titulo, categoria } = tarefa.payload;
    const loteDaTabela = Object.fromEntries((await repo.buscar('itens', { pregao_id: tarefa.pregao_id })).map((x) => [x.numero, x.lote ? String(x.lote) : null]));
    const doc = await repo.obter('documentos', documento_id);
    if (!doc?.analise) return;
    const cap = doc.analise.capitulos.find((c) => c.titulo === titulo);
    const linhaCodigo = `cap:${slug(titulo)}:${categoria}`;
    await repo.remover('requisitos', { pregao_id: tarefa.pregao_id, linha_codigo: linhaCodigo });
    let n = 0;
    const partes = fatiarTexto(cap.texto, LIMITE_CAPITULO);
    for (const [k, parte] of partes.entries()) {
      await progresso(10 + (80 * k) / partes.length, `IA lendo a parte ${k + 1} de ${partes.length} do capítulo`);
      const r = await roteador.executar({
        // Habilitação (lista padronizada de documentos) é tarefa básica; requisitos gerais técnicos vão para as pagas.
        tarefa: `e3b_${categoria.toLowerCase()}`, pregaoId: tarefa.pregao_id, rota: categoria === 'HABILITACAO' ? config.rotas.e3b_habilitacao : config.rotas.e3b_texto_corrido, dados: 'publico',
        montar: async () => ({ mensagens: msgs(PROMPTS.e3b, { categoria, titulo, texto: parte }), mascarado: false }),
        validar: (json) => validarE3bTolerante(json, parte),
      });
      if (!(await documentoExiste(documento_id))) return;
      const { validos, descartados } = separarE3b(r.json, parte);
      if (descartados.length) console.warn(`[e3b] ${titulo}: ${descartados.length} requisito(s) descartado(s) por erro da IA:`, descartados.slice(0, 3).flatMap((d) => d.erros).join(' | '));
      for (const q of validos) {
        n += 1;
        const pag = localizarTrecho(q.trecho, doc.analise.paginas.map((p) => ({ ...p, tipo: 'pagina' })));
        await repo.inserir('requisitos', {
          pregao_id: tarefa.pregao_id, item_numero: q.item ? String(q.item) : null, lote: q.lote ? String(q.lote).replace(/\D/g, '') || null : (q.item ? loteDaTabela[String(q.item)] ?? null : null), codigo: `${categoria === 'HABILITACAO' ? 'H' : 'G'}-${slug(titulo).slice(0, 12)}-${n}`,
          linha_codigo: linhaCodigo, categoria, secao: titulo, atributo: q.atributo, tipo: q.tipo, operador: q.operador ?? null, valor: q.valor ?? null,
          valor_min: q.valor_min ?? null, valor_max: q.valor_max ?? null, unidade: q.unidade ?? null, opcoes: q.opcoes ?? null, condicao: null,
          obrigatorio: q.obrigatorio !== false, conflito: q.conflito ?? null,
          origem: { documento_id, pagina: pag?.pagina ?? cap.pagina, trecho: q.trecho, capitulo: titulo, fonte: 'pagina' },
          status_validacao: q.conflito ? 'conflito' : 'validado', extraido_por: `${r.alias} · ${PROMPTS.e3b.versao}`, // pré-validado; conflito fica para revisão
        });
      }
    }
  }

  // ------------------------------------------------------------------ E4 (proposta)
  async function analisar_proposta(tarefa, { progresso }) {
    const proposta = await repo.obter('propostas', tarefa.payload.proposta_id);
    const doc = await repo.obter('documentos', proposta.documento_id);
    await progresso(5, 'Lendo o PDF da proposta (texto, tabelas e OCR)');
    const a = await pdfWorker.analisarProposta(await lerArquivo(doc.caminho));
    const paginas = a.conversao.paginas.map((p) => ({ pagina: p.pagina, texto: p.texto, tipo: 'pagina' }));
    const celulas = a.conversao.celulas.map((c) => ({ pagina: c.pagina, texto: c.texto, tipo: 'celula' }));
    await repo.atualizar('documentos', doc.id, { analise: { paginas, celulas, lgpd: a.lgpd, paginas_sem_texto: a.conversao.paginas_sem_texto }, paginas: paginas.length, status: 'analisado' });

    const itensDoPregao = await repo.buscar('itens', { pregao_id: tarefa.pregao_id });
    const itensDoEdital = itensDoPregao.map((x) => ({ numero: x.numero, descricao: x.descricao }));
    const secoes = [...new Set((await repo.buscar('requisitos', { pregao_id: tarefa.pregao_id })).map((r) => r.secao).filter(Boolean))];
    const original = [...paginas, ...celulas];
    const mascaradas = original.map((f) => ({ ...f, texto: mascarar(f.texto) }));
    // O que vai para a IA: páginas sem cabeçalho/rodapé repetidos e só as células que não estão iguais no texto.
    // A conferência dos trechos (validarE4) continua usando o texto completo.
    const enxutas = {
      original: limparRepeticoes(paginas).paginas,
      mascaradas: limparRepeticoes(mascaradas.filter((f) => f.tipo === 'pagina')).paginas,
    };

    // Propostas grandes (catálogos) são lidas em blocos de páginas para caber no contexto do modelo local.
    const blocos = []; let atual = [];
    for (const p of paginas) {
      if (atual.length && [...atual, p].reduce((s, x) => s + x.texto.length, 0) > LIMITE_PROPOSTA) { blocos.push(atual); atual = []; }
      atual.push(p);
    }
    if (atual.length) blocos.push(atual);

    const resultado = { fornecedor: {}, referencias_externas: [], itens: {} };
    let usado = '';
    await progresso(20, `PDF lido: ${paginas.length} páginas. Dados pessoais mascarados para a nuvem: ${Object.values(a.lgpd || {}).reduce((s, x) => s + x, 0)}`);
    for (const [b, bloco] of blocos.entries()) {
      const nums = new Set(bloco.map((p) => p.pagina));
      await progresso(20 + (70 * b) / blocos.length,
        `IA lendo as páginas ${bloco[0].pagina}–${bloco[bloco.length - 1].pagina} de ${paginas.length}${blocos.length > 1 ? ` (bloco ${b + 1} de ${blocos.length})` : ''}`);
      let fontesUsadas = original;
      const r = await roteador.executar({
        tarefa: 'e4_proposta', pregaoId: tarefa.pregao_id, rota: config.rotas.e4_proposta, dados: 'proposta',
        montar: async ({ nuvem }) => {
          fontesUsadas = nuvem ? mascaradas : original;
          const completas = fontesUsadas.filter((f) => f.tipo === 'pagina' && nums.has(f.pagina));
          const pg = (nuvem ? enxutas.mascaradas : enxutas.original).filter((f) => nums.has(f.pagina));
          const cel = [...new Set(celulasNovas(fontesUsadas.filter((f) => f.tipo === 'celula' && nums.has(f.pagina)), completas).map((f) => f.texto))];
          return { mensagens: msgs(PROMPTS.e4, { itens_do_edital: itensDoEdital, secoes_do_edital: secoes, texto: pg.map((p) => `[página ${p.pagina}]\n${p.texto}`).join('\n\n'), celulas: cel }), mascarado: nuvem };
        },
        validar: (json) => validarE4(json, fontesUsadas),
      });
      usado = r.alias;
      Object.assign(resultado.fornecedor, Object.fromEntries(Object.entries(r.json.fornecedor || {}).filter(([, v]) => v)));
      for (const k of ['validade_dias', 'prazo_entrega_dias', 'garantia_meses']) resultado[k] = resultado[k] ?? r.json[k] ?? null;
      resultado.referencias_externas.push(...(r.json.referencias_externas || []).filter((x) => x?.trecho));
      for (const it of r.json.itens || []) {
        const k = normalizarNumeroItem(it.item, itensDoPregao) || String(it.item);
        const alvo = resultado.itens[k] || (resultado.itens[k] = { item: k, especificacoes: [] });
        for (const c of ['marca', 'fabricante', 'modelo', 'quantidade', 'valor_unitario']) alvo[c] = alvo[c] ?? it[c] ?? null;
        alvo.especificacoes.push(...(it.especificacoes || []));
      }
    }

    const totalSpecs = Object.values(resultado.itens).reduce((s, it) => s + it.especificacoes.length, 0);
    await progresso(92, `Gravando ${totalSpecs} especificações de ${Object.keys(resultado.itens).length} item(ns)`);
    await repo.atualizar('propostas', proposta.id, {
      validade_dias: resultado.validade_dias, prazo_entrega_dias: resultado.prazo_entrega_dias, garantia_meses: resultado.garantia_meses,
      referencias_externas: resultado.referencias_externas, json_bruto: resultado, status: 'extraida', extraido_por: `${usado} · ${PROMPTS.e4.versao}`,
    });
    await repo.remover('itens_proposta', { proposta_id: proposta.id });
    for (const it of Object.values(resultado.itens)) {
      const ip = await repo.inserir('itens_proposta', {
        proposta_id: proposta.id, pregao_id: tarefa.pregao_id, item_numero: it.item, marca: it.marca, fabricante: it.fabricante, modelo: it.modelo,
        quantidade: it.quantidade, valor_unitario: it.valor_unitario,
      });
      for (const [i, e] of it.especificacoes.entries()) {
        const onde = localizarTrecho(e.trecho, original) || localizarTrecho(e.trecho, mascaradas);
        await repo.inserir('especificacoes', {
          item_proposta_id: ip.id, codigo: `E${String(i + 1).padStart(3, '0')}`, secao_declarada: e.secao_declarada ?? null,
          atributo_declarado: e.atributo_declarado ?? null, valor: e.valor ?? null, unidade: e.unidade ?? null, vago: !!e.vago,
          alternativas: e.alternativas ?? null, contradiz: e.contradiz ?? null, negado: !!e.negado, identificador_modelo: !!e.identificador_modelo,
          origem: { documento_id: doc.id, pagina: onde?.pagina ?? null, trecho: e.trecho, fonte: onde?.fonte ?? null },
        });
      }
    }
  }

  // ------------------------------------------------------------------ E5 + E6
  async function analisar_item_proposta(tarefa, { progresso }) {
    await progresso(5, 'Carregando requisitos validados e especificações ofertadas');
    const ipBase = await repo.obter('itens_proposta', tarefa.payload.item_proposta_id);
    const todos = await repo.buscar('requisitos', { pregao_id: ipBase.pregao_id, status_validacao: 'validado', categoria: 'TECNICO' });
    const itensDoPregao = await repo.buscar('itens', { pregao_id: ipBase.pregao_id });
    // Documentos da mesma empresa (proposta + prospecto/catálogo): o item é analisado com tudo o que ela enviou.
    // Campos comerciais vêm de quem os tiver; as especificações de todos os documentos se somam.
    const propostasDoPregao = await repo.buscar('propostas', { pregao_id: ipBase.pregao_id });
    const grupo = grupoDoItem(ipBase, propostasDoPregao, await repo.buscar('itens_proposta', { pregao_id: ipBase.pregao_id }), itensDoPregao);
    const ip = { ...mesclarCampos(grupo), id: ipBase.id, proposta_id: ipBase.proposta_id };
    const nomeDoc = Object.fromEntries((await repo.buscar('documentos', { pregao_id: ipBase.pregao_id })).map((d) => [d.id, d.nome_arquivo]));
    const arquivoDaSpec = (spec) => nomeDoc[spec?.origem?.documento_id] || null;
    const pregao = await repo.obter('pregoes', ip.pregao_id);
    const opcoesRegra = { ausenciaReprova: pregao?.ausencia_reprova ?? config.ausenciaReprova };
    const numeroDoItem = normalizarNumeroItem(ip.item_numero, itensDoPregao);
    const loteDoItem = Object.fromEntries(itensDoPregao.map((x) => [x.numero, x.lote ? String(x.lote) : x.numero]));
    const reqs = todos.filter((r) => aplicaAoItem(r, numeroDoItem, loteDoItem));
    const specs = (await Promise.all(grupo.map((x) => repo.buscar('especificacoes', { item_proposta_id: x.id })))).flat();
    const existentes = Object.fromEntries((await repo.buscar('depara', { item_proposta_id: ip.id })).map((d) => [d.requisito_id, d]));

    // E5: de-para em dois níveis (seção, depois atributo)
    await progresso(15, `De-para: ligando ${reqs.length} requisitos às ${specs.length} especificações`);
    const pares = await deparaDoisNiveis(reqs, specs);
    // Campos da proposta não dependem do de-para (são conferidos nos dados extraídos): não gastam chamada de IA.
    const duvidosos = pares.filter((p) => p.duvidoso && !existentes[p.req.id]?.validado_por && p.req.tipo !== 'campos_proposta' && !rotulosDosCamposDaProposta(p.req));
    if (duvidosos.length && specs.length) {
      await progresso(30, `IA conferindo ${duvidosos.length} pares de-para com pouca certeza`);
      try {
        const ids = new Set(duvidosos.map((p) => p.req.id));
        const r = await roteador.executar({
          tarefa: 'e5_pares', pregaoId: ip.pregao_id, rota: config.rotas.e5_pares, dados: 'proposta',
          montar: async ({ nuvem }) => ({
            mascarado: nuvem,
            mensagens: msgs(PROMPTS.e5, {
              requisitos: duvidosos.map((p) => ({ id: p.req.id, secao: p.req.secao, atributo: p.req.atributo, trecho: p.req.origem.trecho })),
              especificacoes: specs.map((s) => ({ id: s.id, secao_declarada: s.secao_declarada, atributo_declarado: s.atributo_declarado, valor: s.valor, trecho: nuvem ? mascarar(s.origem.trecho) : s.origem.trecho })),
            }),
          }),
          validar: (json) => validarE5(json, ids, new Set(specs.map((s) => s.id))),
        });
        for (const par of r.json.pares) {
          const p = pares.find((x) => x.req.id === par.requisito_id);
          p.spec = specs.find((s) => s.id === par.especificacao_id) || null;
          p.metodo = r.alias;
        }
      } catch (erro) {
        console.warn('[E5] pares duvidosos ficaram sem IA:', erro.message);
      }
    }
    for (const p of pares) {
      const humano = existentes[p.req.id];
      if (humano?.validado_por) { p.spec = specs.find((s) => s.id === humano.especificacao_id) || null; continue; }
      await repo.upsert('depara', ['requisito_id', 'item_proposta_id'], {
        pregao_id: ip.pregao_id, requisito_id: p.req.id, item_proposta_id: ip.id, especificacao_id: p.spec?.id ?? null,
        secao_casada: p.secao ?? null, confianca: Math.round(p.confianca * 1000) / 1000, metodo: p.metodo, validado_por: null,
      });
    }

    // E6: regras; o que for descritivo vai para as duas IAs
    await progresso(50, 'Comparando requisito × oferta pelas regras');
    const resultados = new Map();
    const paraIA = [];
    for (const p of pares) {
      let r;
      try { r = avaliar(p.req, p.spec, ip, opcoesRegra); } catch (erro) {
        // Um requisito com dado estranho vira REVISAR; nunca derruba a análise do item inteiro.
        r = { status: STATUS.REVISAR, justificativa: `Não foi possível comparar automaticamente (${erro.message}). Confira o requisito na Etapa 02.`, metodo: 'regra', precisa_ia: false };
      }
      if (r.precisa_ia) paraIA.push(p); else resultados.set(p.req.id, { ...r, aliases: [] });
    }
    if (paraIA.length) {
      // Contexto de cada seção da proposta vai uma vez só por chamada (antes ia repetido em cada requisito).
      const trechoDe = (spec, nuvem) => (nuvem ? mascarar(spec.origem.trecho) : spec.origem.trecho);
      const montarE6 = (lista) => async ({ nuvem }) => {
        const secoes = [...new Set(lista.map((p) => p.secao).filter(Boolean))];
        return {
          mascarado: nuvem,
          mensagens: msgs(PROMPTS.e6, {
            item_ofertado: { marca: ip.marca, fabricante: ip.fabricante, modelo: ip.modelo, quantidade: ip.quantidade, valor_unitario: ip.valor_unitario },
            contexto_das_secoes: Object.fromEntries(secoes.map((sec) => [sec, specs.filter((x) => x.secao_declarada === sec).map((x) => trechoDe(x, nuvem))])),
            avaliacoes: lista.map((p) => ({
              requisito_id: p.req.id, secao: p.req.secao, requisito: p.req.origem.trecho,
              especificacao: p.spec ? trechoDe(p.spec, nuvem) : null,
              secao_da_proposta: p.secao || null,
            })),
          }),
        };
      };
      const chamar = (rota, tarefaNome, lista) => roteador.executar({
        tarefa: tarefaNome, pregaoId: ip.pregao_id, rota, dados: 'proposta', montar: montarE6(lista), validar: (j) => validarE6(j, new Set(lista.map((p) => p.req.id))),
      })
        .then((r) => ({ alias: r.alias, porId: Object.fromEntries(r.json.avaliacoes.map((x) => [x.requisito_id, x])) }))
        .catch((erro) => { console.warn(`[E6] ${tarefaNome}:`, erro.message); return null; });

      if (config.e6Modo === 'sempre') {
        await progresso(60, `IA julgando ${paraIA.length} requisitos descritivos (com segunda opinião)`);
        const [principal, segunda] = await Promise.all([chamar(config.rotas.e6_texto_livre, 'e6_principal', paraIA), chamar(config.rotas.e6_segunda, 'e6_segunda_opiniao', paraIA)]);
        for (const p of paraIA) {
          const c = combinarPareceres(principal?.porId[p.req.id], segunda?.porId[p.req.id], { ...opcoesRegra, nomes: [principal?.alias, segunda?.alias] });
          resultados.set(p.req.id, { ...c, aliases: [principal?.alias, segunda?.alias].filter(Boolean) });
        }
      } else {
        // Modo econômico: a triagem julga tudo; a IA forte só confirma o que não saiu ATENDE.
        await progresso(60, `IA julgando ${paraIA.length} requisitos descritivos (triagem)`);
        const triagem = await chamar(config.rotas.e6_triagem, 'e6_triagem', paraIA);
        const idsConfirmar = new Set(paraConfirmar(paraIA.map((p) => p.req.id), triagem, aliasesDaRota(config.rotas.e6_texto_livre)[0]));
        const listaConfirmar = paraIA.filter((p) => idsConfirmar.has(p.req.id));
        let confirmacao = null;
        if (listaConfirmar.length) {
          await progresso(72, `IA forte conferindo ${listaConfirmar.length} de ${paraIA.length} requisito(s) que não deram ATENDE`);
          confirmacao = await chamar(config.rotas.e6_texto_livre, 'e6_confirmacao', listaConfirmar);
          if (confirmacao && triagem && confirmacao.alias === triagem.alias) confirmacao = { ...confirmacao, mesmaIA: true };
        }
        for (const p of paraIA) {
          const t = triagem?.porId[p.req.id];
          const c = idsConfirmar.has(p.req.id) ? confirmacao?.porId[p.req.id] : null;
          let r; let aliases;
          if (c && t && !confirmacao.mesmaIA) {
            r = combinarPareceres(c, t, { ...opcoesRegra, nomes: [confirmacao.alias, triagem.alias] });
            aliases = [confirmacao.alias, triagem.alias];
          } else if (c) {
            r = combinarPareceres(c, null, opcoesRegra); aliases = [confirmacao.alias];
          } else {
            r = combinarPareceres(t, null, opcoesRegra); aliases = [triagem?.alias].filter(Boolean);
          }
          resultados.set(p.req.id, { ...r, aliases });
        }
      }
    }
    // Mais de um documento com especificações: confere se eles dizem a mesma coisa.
    // Cada documento é ligado sozinho aos requisitos (sem IA); se um atende e outro não, sai NÃO ATENDE com os dois trechos.
    const documentosComSpecs = [...new Set(specs.map((x) => x.origem?.documento_id).filter(Boolean))];
    if (documentosComSpecs.length > 1) {
      await progresso(85, `Conferindo se os ${documentosComSpecs.length} documentos da empresa dizem a mesma coisa`);
      const paresPorDoc = [];
      for (const docId of documentosComSpecs) {
        paresPorDoc.push({ docId, pares: await deparaDoisNiveis(reqs, specs.filter((x) => x.origem?.documento_id === docId)) });
      }
      for (const p of pares) {
        const base = resultados.get(p.req.id);
        if (!base || base.evidencia_campos !== undefined || existentes[p.req.id]?.validado_por) continue;
        const candidatos = [];
        for (const { docId, pares: doDoc } of paresPorDoc) {
          const q = doDoc.find((x) => x.req.id === p.req.id);
          if (!q?.spec || q.duvidoso || q.spec.id === p.spec?.id) continue;
          let r;
          try { r = avaliar(p.req, q.spec, ip, opcoesRegra); } catch { continue; }
          if (!r.precisa_ia) candidatos.push({ r, spec: q.spec, documento: nomeDoc[docId] });
        }
        const c = combinarDocumentos(base, p.spec, arquivoDaSpec(p.spec), candidatos);
        if (c.r !== base) { resultados.set(p.req.id, { ...c.r, aliases: base.aliases || [] }); p.spec = c.spec; }
      }
    }

    await progresso(90, `Gravando o checklist (${pares.length} linhas)`);
    // Pesquisa na internet já feita para o mesmo modelo continua valendo quando a regra volta a dar VERIFICAR.
    const anteriores = Object.fromEntries((await repo.buscar('avaliacoes', { item_proposta_id: ip.id })).map((a) => [a.requisito_id, a]));
    const modeloAtual = ip.modelo || ip.marca || null;
    for (const p of pares) {
      let r = resultados.get(p.req.id);
      const pw = anteriores[p.req.id]?.pesquisa_web;
      if (r.status === STATUS.VERIFICAR && pw?.conclusiva && (pw.modelo_consultado ?? null) === modeloAtual) {
        r = { ...r, status: pw.status, justificativa: `Pesquisa na internet: ${pw.justificativa}`, metodo: 'pesquisa_web' };
      }
      await repo.upsert('avaliacoes', ['requisito_id', 'item_proposta_id'], {
        pregao_id: ip.pregao_id, requisito_id: p.req.id, item_proposta_id: ip.id, status: r.status, justificativa: r.justificativa,
        metodo: r.metodo, aliases: r.aliases, concordancia_ias: r.concordancia_ias ?? null, revisao_status: 'pendente', faltante: Boolean(r.faltante),
        // Campos da proposta: a evidência são os dados extraídos (marca, valor...), não um trecho de especificação.
        evidencia: r.evidencia_campos !== undefined
          ? (r.evidencia_campos ? { pagina: null, trecho: r.evidencia_campos, fonte: 'campos_proposta' } : null)
          : p.spec ? { pagina: p.spec.origem.pagina, trecho: p.spec.origem.trecho, especificacao: p.spec.codigo, arquivo: arquivoDaSpec(p.spec) } : null,
      });
    }
  }

  // ------------------------------------------------------------------ Habilitação (por proposta)
  // Cada exigência de habilitação validada é procurada no que o fornecedor enviou (proposta e anexos).
  async function analisar_habilitacao(tarefa, { progresso }) {
    const proposta = await repo.obter('propostas', tarefa.payload.proposta_id);
    const exigencias = (await repo.buscar('requisitos', { pregao_id: proposta.pregao_id, status_validacao: 'validado', categoria: 'HABILITACAO' }));
    if (!exigencias.length) return;
    // A empresa pode ter mandado mais de um PDF (proposta, prospecto, declarações): todos entram na busca.
    const daEmpresa = (await repo.buscar('propostas', { pregao_id: proposta.pregao_id })).filter((p) => principalDe(p) === proposta.id || p.id === proposta.id);
    // As avaliações de habilitação ficam presas a um item da empresa (de preferência da proposta principal).
    daEmpresa.sort((a, b) => (a.id === proposta.id ? -1 : b.id === proposta.id ? 1 : 0));
    const primeiroItem = (await Promise.all(daEmpresa.map((p) => repo.buscar('itens_proposta', { proposta_id: p.id })))).flat()[0];
    if (!primeiroItem) throw new Error('A proposta ainda não foi extraída (nenhum item encontrado).');
    const paginas = [];
    for (const p of daEmpresa) {
      const doc = p.documento_id && await repo.obter('documentos', p.documento_id);
      for (const pg of doc?.analise?.paginas || []) paginas.push({ ...pg, pagina: daEmpresa.length > 1 ? `${pg.pagina} de ${doc.nome_arquivo}` : pg.pagina });
    }
    const pregao = await repo.obter('pregoes', proposta.pregao_id);
    const opcoesRegra = { ausenciaReprova: pregao?.ausencia_reprova ?? config.ausenciaReprova };
    // Só as páginas com sinais de habilitação (certidões, atestados, balanço, declarações) vão para a IA,
    // sem cabeçalho/rodapé repetidos. Catálogos e fichas técnicas ficam de fora.
    const relevantes = config.habilitacaoSoPaginasRelevantes ? paginasDeHabilitacao(paginas, exigencias.map((r) => r.origem?.trecho || '')) : paginas;
    const enxutas = limparRepeticoes(relevantes).paginas;
    const blocos = fatiarTexto(enxutas.map((p) => `[página ${p.pagina}]\n${p.texto}`).join('\n\n'), LIMITE_PROPOSTA);
    const ORDEM = { 'ATENDE': 4, 'NÃO ATENDE': 3, 'VAGO': 2, 'NÃO COMPROVADO': 1 };
    const melhor = { principal: {}, segunda: {} };
    const usadoPor = { principal: null, segunda: null };
    const rodada = async (lista, rotas) => {
      const ids = new Set(lista.map((r) => r.id));
      for (const [b, bloco] of blocos.entries()) {
        await progresso(10 + (80 * b) / blocos.length, `IA procurando ${lista.length} exigência(s) de habilitação em ${relevantes.length} de ${paginas.length} página(s) (parte ${b + 1} de ${blocos.length})`);
        const montar = async ({ nuvem }) => ({
          mascarado: nuvem,
          mensagens: msgs(PROMPTS.e6b, { exigencias: lista.map((r) => ({ requisito_id: r.id, exigencia: r.origem?.trecho })), documento: nuvem ? mascarar(bloco) : bloco }),
        });
        const chamar = (rota, nome, alvo) => roteador.executar({ tarefa: nome, pregaoId: proposta.pregao_id, rota, dados: 'proposta', montar, validar: (j) => validarE6(j, ids) })
          .then((r) => {
            usadoPor[alvo] = usadoPor[alvo] || r.alias;
            for (const a of r.json.avaliacoes) {
              const atual = melhor[alvo][a.requisito_id];
              if (!atual || (ORDEM[a.status] ?? 0) > (ORDEM[atual.status] ?? 0)) melhor[alvo][a.requisito_id] = { ...a, alias: r.alias };
            }
          })
          .catch((erro) => console.warn(`[habilitação] ${nome}:`, erro.message));
        await Promise.all(rotas.map(([rota, nome, alvo]) => chamar(rota, nome, alvo)));
      }
    };
    if (config.e6Modo === 'sempre') {
      await rodada(exigencias, [[config.rotas.e6_texto_livre, 'e6b_habilitacao', 'principal'], [config.rotas.e6_segunda, 'e6b_habilitacao_2a', 'segunda']]);
    } else {
      // Modo econômico: a triagem procura tudo; a IA forte só confere as exigências que não saíram ATENDE.
      await rodada(exigencias, [[config.rotas.e6_triagem, 'e6b_habilitacao_triagem', 'segunda']]);
      const triagem = usadoPor.segunda ? { alias: usadoPor.segunda, porId: melhor.segunda } : null;
      const ids = new Set(paraConfirmar(exigencias.map((r) => r.id), triagem, aliasesDaRota(config.rotas.e6_texto_livre)[0]));
      const conferir = exigencias.filter((r) => ids.has(r.id));
      if (conferir.length) await rodada(conferir, [[config.rotas.e6_texto_livre, 'e6b_habilitacao_confirmacao', 'principal']]);
      // Sem confirmação (deu ATENDE na triagem, ou a mesma IA fez as duas), vale a triagem sozinha.
      for (const r of exigencias) {
        const confirmado = melhor.principal[r.id];
        if (!confirmado || confirmado.alias === melhor.segunda[r.id]?.alias) {
          melhor.principal[r.id] = confirmado || melhor.segunda[r.id];
          delete melhor.segunda[r.id];
        }
      }
    }
    await progresso(92, 'Gravando o resultado da habilitação');
    for (const r of exigencias) {
      const p = melhor.principal[r.id]; const s2 = melhor.segunda[r.id];
      const c = combinarPareceres(p, s2, { ...opcoesRegra, nomes: [p?.alias, s2?.alias] });
      await repo.upsert('avaliacoes', ['requisito_id', 'item_proposta_id'], {
        pregao_id: proposta.pregao_id, requisito_id: r.id, item_proposta_id: primeiroItem.id, status: c.status, justificativa: c.justificativa,
        metodo: 'ia', aliases: [p?.alias, s2?.alias].filter(Boolean), concordancia_ias: c.concordancia_ias ?? null, evidencia: null,
        revisao_status: 'pendente', faltante: Boolean(c.faltante),
      });
    }
  }

  async function deparaDoisNiveis(reqs, specs) {
    if (!specs.length) return reqs.map((req) => ({ req, spec: null, confianca: 0, duvidoso: false, metodo: 'sem_especificacoes' }));
    const secoesSpec = [...new Set(specs.map((s) => s.secao_declarada || ''))];
    const secoesReq = [...new Set(reqs.map((r) => r.secao || ''))];
    const textoReq = (r) => `${r.secao ?? ''} ${r.atributo.replace(/_/g, ' ')} ${r.origem.trecho}`;
    const textoSpec = (s) => `${s.secao_declarada ?? ''} ${(s.atributo_declarado ?? '').replace(/_/g, ' ')} ${s.valor ?? ''} ${s.origem.trecho}`;
    const emb = await embedder.vetores([...secoesReq, ...secoesSpec, ...reqs.map(textoReq), ...specs.map(textoSpec)]);
    const v = emb.vetores;
    const vSecReq = Object.fromEntries(secoesReq.map((s, i) => [s, v[i]]));
    const vSecSpec = Object.fromEntries(secoesSpec.map((s, i) => [s, v[secoesReq.length + i]]));
    const vReq = reqs.map((_, i) => v[secoesReq.length + secoesSpec.length + i]);
    const vSpec = specs.map((_, i) => v[secoesReq.length + secoesSpec.length + reqs.length + i]);
    const ngram = emb.tipo === 'ngramas';
    const nuvem = emb.tipo === 'embeddings_nuvem'; // text-embedding-3 (New API): escala de notas diferente do bge-m3
    const limiarSecao = ngram ? 0.3 : nuvem ? (config.limiarSecaoNuvem ?? 0.45) : 0.6;
    const limiar = ngram ? 0.15 : nuvem ? (config.limiarDeparaNuvem ?? 0.5) : config.limiarDepara;

    return reqs.map((req, i) => {
      const notas = secoesSpec.map((s) => ({ s, nota: cosseno(vSecReq[req.secao || ''] || vetorNgramas(''), vSecSpec[s]) }));
      const melhor = Math.max(...notas.map((n) => n.nota));
      const secoes = melhor >= limiarSecao ? notas.filter((n) => n.nota >= melhor - 0.05).map((n) => n.s) : null;
      const candidatos = specs.map((s, j) => ({ s, j })).filter(({ s }) => !secoes || secoes.includes(s.secao_declarada || ''));
      let best = null;
      for (const { s, j } of candidatos) {
        const nota = cosseno(vReq[i], vSpec[j]);
        if (!best || nota > best.nota) best = { s, nota };
      }
      const confianca = best?.nota ?? 0;
      const aceita = secoes ? confianca >= limiar || candidatos.length === 1 : confianca >= limiar * 2;
      return {
        req, spec: aceita ? best.s : null, confianca, secao: secoes?.[0] ?? null,
        duvidoso: !aceita && candidatos.length > 0, metodo: emb.tipo,
      };
    });
  }

  // ------------------------------------------------------------------ pesquisa na internet (sob demanda)
  // Uma linha VERIFICAR EXTERNAMENTE: a IA pesquisa a ficha técnica do modelo declarado e diz se atende.
  // Resultado conclusivo (ATENDE / NÃO ATENDE) só com fonte; a linha volta para revisão humana.
  async function pesquisar_externo(tarefa, { progresso }) {
    if (!pesquisaWeb) throw new Error('Pesquisa na internet desligada (PESQUISA_WEB_ATIVA=false ou NEWAPI_TOKEN vazio).');
    const av = await repo.obter('avaliacoes', tarefa.payload.avaliacao_id);
    if (!av) return; // a proposta foi excluída ou reanalisada
    const [req, ip] = await Promise.all([repo.obter('requisitos', av.requisito_id), repo.obter('itens_proposta', av.item_proposta_id)]);
    if (!req || !ip) return;
    const item = (await repo.buscar('itens', { pregao_id: ip.pregao_id })).find((i) => i.numero === ip.item_numero);
    const produto = {
      marca: ip.marca || null, fabricante: ip.fabricante || null, modelo: ip.modelo || null,
      trecho_da_proposta: av.evidencia?.trecho ? mascarar(av.evidencia.trecho) : null,
    };
    const base = { modelo_consultado: ip.modelo || ip.marca || null, status_anterior: av.status, justificativa_anterior: av.justificativa, pesquisado_em: new Date().toISOString() };
    if (!produto.marca && !produto.modelo && !produto.trecho_da_proposta) {
      await repo.atualizar('avaliacoes', av.id, { pesquisa_web: { ...base, aplicavel: false, conclusiva: false, status: STATUS.VERIFICAR, justificativa: 'A proposta não informa marca nem modelo para pesquisar.', fontes: [] } });
      return;
    }
    const alias = config.pesquisaWeb?.alias || 'ia-forte';
    await progresso(10, `Pesquisando ${[produto.marca, produto.modelo].filter(Boolean).join(' ') || 'o modelo'} na internet`);
    const entrada = JSON.stringify({
      requisito: { texto: req.origem?.trecho ?? null, atributo: req.atributo, tipo: req.tipo, operador: req.operador ?? null, valor: req.valor ?? null, unidade: req.unidade ?? null },
      item_do_edital: item?.descricao ?? null, produto_ofertado: produto,
    });
    let json = null; let erros = ['sem resposta']; let r = null;
    for (let tentativa = 1; tentativa <= 2 && erros.length; tentativa += 1) {
      const pedido = tentativa === 1 ? entrada : `${entrada}\n\nSua resposta anterior não passou na validação: ${erros.join(' | ')}. Responda só com o JSON pedido.`;
      try {
        r = await pesquisaWeb(alias, { instrucoes: PROMPTS.pw.texto, entrada: pedido, timeoutMs: config.pesquisaWeb?.timeoutMs });
      } catch (erro) {
        await repo.inserir('execucoes_ia', { pregao_id: ip.pregao_id, tarefa: 'pesquisa_web', alias, modelo: null, tokens: null, latencia_ms: null, status: 'erro', erro: erro.message });
        throw erro;
      }
      try {
        json = lerJson(r.conteudo);
        if (json && (!Array.isArray(json.fontes) || !json.fontes.length) && r.fontes.length) json.fontes = r.fontes; // fontes citadas pela própria ferramenta
        erros = validarPesquisaWeb(json);
      } catch (e) { erros = [e.message]; }
      await repo.inserir('execucoes_ia', { pregao_id: ip.pregao_id, tarefa: 'pesquisa_web', alias, modelo: r.modelo, tokens: r.tokens, latencia_ms: r.latenciaMs, status: erros.length ? 'invalido' : 'ok', erro: erros.join(' | ') || null });
    }
    if (erros.length) throw new Error(`A pesquisa não trouxe uma resposta válida: ${erros.join(' | ')}`);
    await progresso(90, 'Gravando o resultado da pesquisa');
    const vistas = new Set();
    const fontes = (json.fontes || []).filter((f) => /^https?:\/\//i.test(String(f?.url || '')) && !vistas.has(f.url) && vistas.add(f.url)).slice(0, 5)
      .map((f) => ({ titulo: String(f.titulo || f.url).slice(0, 200), url: f.url }));
    const conclusiva = json.aplicavel !== false && [STATUS.ATENDE, STATUS.NAO_ATENDE].includes(json.status) && fontes.length > 0;
    const pesquisa = {
      ...base, aplicavel: json.aplicavel !== false, conclusiva, status: json.status, valor_encontrado: json.valor_encontrado ?? null,
      modelo_identificado: json.modelo_identificado ?? null, justificativa: json.justificativa.trim(), fontes, modelo_ia: r.modelo, pesquisou: r.pesquisou,
    };
    await repo.atualizar('avaliacoes', av.id, conclusiva
      ? { pesquisa_web: pesquisa, status: json.status, justificativa: `Pesquisa na internet: ${pesquisa.justificativa}`, metodo: 'pesquisa_web', revisao_status: 'pendente' }
      : { pesquisa_web: pesquisa });
  }

  return { analisar_documento, e3_lote, e3b_capitulo, analisar_proposta, analisar_item_proposta, analisar_habilitacao, pesquisar_externo, atualizarItensEConflitos, deparaDoisNiveis };
}
