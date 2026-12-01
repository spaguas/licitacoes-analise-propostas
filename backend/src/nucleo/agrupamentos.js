// Itens que o edital ou o TR mandam ofertar juntos (lote/grupo), mesmo quando o resto é julgado por item.
// Ex. (TR 262101/2026, 8.1): "menor preço por item para os itens 1 a 17 e 20 a 23, e de menor preço global do lote
// para o agrupamento constituído pelos itens 18 – Processador e 19 – Placa-Mãe".
// Cada agrupamento achado vira um lote ("G1", "G2"...): quem disputar o lote precisa ofertar todos os itens dele.

const PADROES = [
  // "agrupamento/lote/grupo constituído|composto|formado pelos itens 18 – Processador e 19 – Placa-Mãe"
  /(?:agrupamento|lote|grupo)\s*(?:n?[º°.]?\s*\d+\s*)?,?\s*(?:constitu[íi]do|composto|formado|integrado)\s+pel[oa]s?\s+itens?\s+(.{1,160}?)(?=[,.;]\s|\s+conforme\b|\s+do\s+quadro\b|$)/gi,
  // "os itens 18 e 19 serão cotados/julgados/adquiridos conjuntamente | em conjunto | em lote | no mesmo lote"
  /itens?\s+([\d\s,ea]+?)\s+(?:ser[ãa]o|dever[ãa]o\s+ser)\s+(?:cotados|julgados|adquiridos|ofertados|licitados)\s+(?:conjuntamente|em\s+conjunto|em\s+lote|no\s+mesmo\s+lote|em\s+grupo)/gi,
  // "lote 1 (itens 18 e 19)" / "grupo único: itens 18 e 19"
  /(?:lote|grupo)\s*(?:n?[º°.]?\s*\d+|[úu]nico)?\s*[:(–-]\s*itens?\s+([\d\s,ea]+?\d)(?=\s*\)|[.;]|$)/gi,
];

// Números de item num trecho: "18 – Processador e 19 – Placa-Mãe" -> 18, 19; "1 a 3 e 7" -> 1, 2, 3, 7.
// Só número seguido de travessão/hífen com nome, de separador ("," "e") ou do fim conta: "4+4 pinos" não.
export function numerosDeItens(trecho) {
  const t = String(trecho).replace(/\s+/g, ' ');
  const numeros = [];
  for (const m of t.matchAll(/\b(\d{1,3})\s*a\s*(\d{1,3})\b/g)) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (b > a && b - a < 100) for (let n = a; n <= b; n += 1) numeros.push(String(n));
  }
  const semFaixas = t.replace(/\b\d{1,3}\s*a\s*\d{1,3}\b/g, ' ');
  for (const m of semFaixas.matchAll(/(?:^|[\s,(])(\d{1,3})(?=\s*(?:[–—-]\s*[A-Za-zÀ-ú]|,|\be\b|\)|$))/g)) numeros.push(String(Number(m[1])));
  return [...new Set(numeros)];
}

// documentos: [{ papel, nome_arquivo, paginas: [{ pagina, texto }] }]; numerosValidos: números de item do pregão.
export function detectarAgrupamentos(documentos, numerosValidos) {
  const validos = new Set((numerosValidos || []).map((n) => String(Number(n) || n)));
  const achados = [];
  for (const doc of documentos) {
    if (!['edital', 'tr'].includes(doc.papel)) continue;
    for (const p of doc.paginas || []) {
      const texto = String(p.texto || '').replace(/-\n/g, '-').replace(/\s+/g, ' ');
      for (const re of PADROES) {
        re.lastIndex = 0;
        for (const m of texto.matchAll(re)) {
          const itens = numerosDeItens(m[1]).filter((n) => !validos.size || validos.has(n));
          if (itens.length < 2) continue;
          const chave = [...itens].sort((a, b) => Number(a) - Number(b)).join(',');
          if (achados.some((a) => a.chave === chave)) continue;
          achados.push({ chave, itens: chave.split(','), arquivo: doc.nome_arquivo, documento: doc.papel, pagina: p.pagina, trecho: m[0].trim().slice(0, 240) });
        }
      }
    }
  }
  // Um item só pode estar em um agrupamento: vale o primeiro achado (edital antes do TR na lista de documentos).
  const usados = new Set();
  return achados.filter((a) => {
    if (a.itens.some((n) => usados.has(n))) return false;
    a.itens.forEach((n) => usados.add(n));
    return true;
  }).map(({ chave, ...a }, i) => ({ lote: `G${i + 1}`, ...a }));
}

// Nome que aparece para as pessoas: lote e grupo são a mesma coisa, e o sistema usa só "Grupo".
// "G1" (achado no texto) vira "Grupo 1"; um lote numerado da tabela ("2") vira "Grupo 2".
export const nomeGrupo = (lote) => `Grupo ${String(lote).replace(/^G(?=\d)/i, '')}`;
