// Anexos de especificação técnica (um por objeto) ligados aos itens do edital.
// O número do anexo nem sempre é confiável (no TR 262101 há dois "Anexo XV" e dois "Anexo XIX"), então a
// ligação usa, nesta ordem de peso: o nome do objeto, a quantidade e o número do anexo da tabela de itens.
// Quando a ligação não é certa, ela não é feita: o anexo vira pendência para uma pessoa resolver.

const VAZIAS = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E', 'COM', 'PARA', 'A', 'O', 'EM', 'TIPO']);

function tokens(texto) {
  return String(texto ?? '')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '').toUpperCase()
    .replace(/([A-Z])(\d)/g, '$1 $2').replace(/(\d)([A-Z])/g, '$1 $2') // "500GB" -> "500 GB", "CR2032" -> "CR 2032"
    .split(/[^A-Z0-9]+/).filter((t) => t && !VAZIAS.has(t));
}

// Parecença entre dois nomes (0 a 1): palavras em comum sobre o nome menor.
export function parecenca(a, b) {
  const ta = new Set(tokens(a)); const tb = new Set(tokens(b));
  if (!ta.size || !tb.size) return 0;
  let comuns = 0;
  for (const t of ta) if (tb.has(t)) comuns += 1;
  return comuns / Math.min(ta.size, tb.size);
}

const LIMIAR_NOME = 0.5; // pelo menos metade das palavras do nome menor em comum
const FOLGA_AMBIGUA = 0.15;

// anexos: [{ romano, nome, objeto, quantidade, pagina, linhas }]
// itens:  [{ numero, descricao, quantidade, anexo? }]  (anexo = número do anexo na tabela de itens, se houver)
export function ligarAnexosAosItens(anexos, itens) {
  const nota = (anexo, item) => {
    const nome = Math.max(parecenca(anexo.nome, item.descricao), parecenca(anexo.objeto, item.descricao));
    const mesmaQtd = anexo.quantidade != null && item.quantidade != null && Number(anexo.quantidade) === Number(item.quantidade);
    const mesmoNumero = item.anexo && String(item.anexo).toUpperCase() === String(anexo.romano).toUpperCase();
    return { nome, mesmaQtd, mesmoNumero, total: nome * 3 + (mesmaQtd ? 1 : 0) + (mesmoNumero ? 0.5 : 0) };
  };
  const pares = [];
  for (const [ia, anexo] of anexos.entries()) {
    for (const item of itens) {
      const n = nota(anexo, item);
      if (n.nome >= LIMIAR_NOME || (n.mesmoNumero && n.mesmaQtd)) pares.push({ ia, item, ...n });
    }
  }
  // Ligação gulosa pela maior nota: cada anexo vai para um item e cada item recebe um anexo.
  pares.sort((x, y) => y.total - x.total);
  const ligados = new Map(); const itensUsados = new Set(); const ambiguos = new Set();
  for (const p of pares) {
    if (ligados.has(p.ia) || itensUsados.has(p.item.numero) || ambiguos.has(p.ia)) continue;
    // Outro item quase empatado e ainda livre: não dá para decidir sozinho.
    const rival = pares.find((q) => q.ia === p.ia && q.item.numero !== p.item.numero && !itensUsados.has(q.item.numero) && p.total - q.total < FOLGA_AMBIGUA);
    if (rival) { ambiguos.add(p.ia); continue; }
    ligados.set(p.ia, p);
    itensUsados.add(p.item.numero);
  }
  const ligacoes = [...ligados.entries()].map(([ia, p]) => {
    const anexo = anexos[ia];
    const avisos = [];
    if (p.item.anexo && !p.mesmoNumero) avisos.push(`a tabela de itens indica o Anexo ${p.item.anexo} para o item ${p.item.numero}, mas a especificação deste objeto está no Anexo ${anexo.romano}`);
    if (anexo.quantidade != null && p.item.quantidade != null && !p.mesmaQtd) avisos.push(`a quantidade do anexo (${anexo.quantidade}) é diferente da tabela de itens (${p.item.quantidade})`);
    return { anexo, item: p.item, avisos };
  });
  return {
    ligacoes,
    semItem: anexos.map((anexo, ia) => ({ anexo, ia })).filter((x) => !ligados.has(x.ia)).map((x) => ({ anexo: x.anexo, ambiguo: ambiguos.has(x.ia) })),
    itensSemAnexo: anexos.length ? itens.filter((i) => !itensUsados.has(i.numero)) : [],
  };
}

// Conflitos (pendências na Etapa 01) que a ligação gerou, para uma pessoa conferir.
export function conflitosDosAnexos(resultado, nomeArquivo) {
  const saida = [];
  for (const l of resultado.ligacoes) {
    for (const aviso of l.avisos) {
      saida.push({ campo: `Anexo de especificação do item ${l.item.numero}`, valores: [
        { valor: `Ligado ao Anexo ${l.anexo.romano} (${l.anexo.nome}) pelo nome do objeto`, fonte: `${nomeArquivo}, p. ${l.anexo.pagina}` },
        { valor: `Atenção: ${aviso}`, fonte: 'tabela de itens' }] });
    }
  }
  for (const { anexo, ambiguo } of resultado.semItem) {
    saida.push({ campo: `Anexo ${anexo.romano} sem item correspondente`, valores: [
      { valor: `${anexo.nome}: ${ambiguo ? 'serve para mais de um item; escolha qual' : 'nenhum item do edital tem esse nome'}`, fonte: `${nomeArquivo}, p. ${anexo.pagina}` },
      { valor: 'As exigências deste anexo não foram extraídas até que ele seja ligado a um item.', fonte: 'sistema' }] });
  }
  for (const item of resultado.itensSemAnexo) {
    saida.push({ campo: `Item ${item.numero} sem anexo de especificação`, valores: [
      { valor: `${item.descricao}: nenhum anexo de especificação técnica foi encontrado para este item`, fonte: nomeArquivo },
      { valor: 'Sem anexo, o item não tem exigências técnicas para conferir nas propostas.', fonte: 'sistema' }] });
  }
  return saida;
}
