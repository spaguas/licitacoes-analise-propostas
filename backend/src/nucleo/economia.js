// Economia de tokens: o que vai para a IA sai mais enxuto, sem perder o que importa.
// Nada aqui chama IA. Os trechos citados pela IA continuam sendo conferidos contra o texto COMPLETO do PDF.

const normalizar = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// Só a numeração de página ("Página 3 de 20", "Pág. 3/20", "Fls. 12", "- 3 -") é comparada sem os números.
// Qualquer outra linha precisa ser idêntica: "Item 3: 750 W" e "Item 4: 750 W" são conteúdos diferentes.
const NUMERACAO = /^[-–\s]*(?:(?:p[aá]gina|p[aá]g\.?|folha|fls?\.?)\s*)?\d{1,4}(?:\s*(?:de|\/)\s*\d{1,4})?[-–\s]*$/i;
const chaveDaLinha = (l) => {
  const t = String(l || '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  return NUMERACAO.test(t) ? `#numeracao#${normalizar(t).replace(/\d+/g, '#')}` : normalizar(t);
};
const espacos = (t) => String(t || '').replace(/\s+/g, ' ').trim();

// Cabeçalho e rodapé repetidos (timbre, endereço, "Página 3 de 20"): a linha idêntica que aparece em boa
// parte das páginas fica só na primeira vez; a numeração de página sai das demais.
export function limparRepeticoes(paginas, { minimoPaginas = 3, fracao = 0.5, maxCaracteres = 160 } = {}) {
  if (paginas.length < minimoPaginas) return { paginas, removidas: 0 };
  const emQuantas = new Map();
  for (const p of paginas) {
    for (const k of new Set(String(p.texto || '').split('\n').map(chaveDaLinha).filter((k) => k && k.length <= maxCaracteres))) {
      emQuantas.set(k, (emQuantas.get(k) || 0) + 1);
    }
  }
  const limite = Math.max(minimoPaginas, Math.ceil(paginas.length * fracao));
  const repetidas = new Set([...emQuantas].filter(([, n]) => n >= limite).map(([k]) => k));
  if (!repetidas.size) return { paginas, removidas: 0 };
  const jaMostradas = new Set();
  let removidas = 0;
  const limpas = paginas.map((p) => {
    const linhas = String(p.texto || '').split('\n').filter((l) => {
      const k = chaveDaLinha(l);
      if (!repetidas.has(k)) return true;
      if (!jaMostradas.has(k)) { jaMostradas.add(k); return true; }
      removidas += 1;
      return false;
    });
    return { ...p, texto: linhas.join('\n') };
  });
  return { paginas: limpas, removidas };
}

// Células de tabela que já aparecem iguais no texto da página não precisam ir de novo.
export function celulasNovas(celulas, paginas) {
  const textoDa = new Map(paginas.map((p) => [String(p.pagina), espacos(p.texto)]));
  const vistas = new Set();
  return celulas.filter((c) => {
    const t = espacos(c.texto);
    if (!t || vistas.has(`${c.pagina}|${t}`)) return false;
    vistas.add(`${c.pagina}|${t}`);
    return !(textoDa.get(String(c.pagina)) || '').includes(t);
  });
}

// Vocabulário típico de documentos de habilitação (Lei 14.133, arts. 62 a 70).
const SINAIS_HABILITACAO = /certid|regularidade|fgts|inss|seguridade|trabalhist|cndt|receita federal|fazenda|tribut|falencia|recuperacao judicial|balanco|patrimonio liquido|demonstrac|indice|liquidez|atestado|capacidade tecnica|acervo|contrato social|estatuto|ato constitutivo|junta comercial|cnpj|inscricao|declara|procuracao|alvara|registro|crea|conselho regional|microempresa|me\/epp|habilitac|qualificacao/g;
const PALAVRAS_VAZIAS = new Set(['para', 'pela', 'pelo', 'como', 'deve', 'devera', 'deverao', 'sera', 'serao', 'conforme', 'empresa', 'licitante', 'documento', 'documentos', 'apresentar', 'apresentacao', 'comprovacao', 'comprovar', 'mediante', 'atraves', 'sobre', 'entre', 'quando', 'caso', 'outro', 'outra', 'outros', 'outras', 'todos', 'todas', 'mesmo', 'mesma', 'ainda', 'objeto', 'edital', 'termo', 'referencia', 'item', 'itens', 'acordo', 'forma', 'prazo', 'data', 'nome', 'sede', 'emitida', 'emitido', 'expedida', 'expedido', 'vigente', 'valida', 'valido']);

// Páginas da empresa que têm sinais de habilitação ou palavras das próprias exigências.
// Sem nenhuma página assim (PDF escaneado sem OCR, texto estranho), devolve todas: melhor gastar do que errar.
export function paginasDeHabilitacao(paginas, exigencias) {
  const palavras = new Set();
  for (const e of exigencias) {
    for (const w of normalizar(e).match(/[a-z]{5,}/g) || []) if (!PALAVRAS_VAZIAS.has(w)) palavras.add(w);
  }
  const escolhidas = paginas.filter((p) => {
    const t = normalizar(p.texto);
    const sinais = (t.match(SINAIS_HABILITACAO) || []).length;
    if (sinais >= 2) return true;
    let comuns = 0;
    for (const w of palavras) if (t.includes(w) && (comuns += 1) >= 3) break;
    return sinais >= 1 && comuns >= 1 || comuns >= 3;
  });
  return escolhidas.length ? escolhidas : paginas;
}

// Modo econômico do julgamento: quais linhas a IA forte precisa confirmar depois da triagem.
// Confirma tudo o que não saiu ATENDE (ou que a triagem não respondeu). Se a triagem já foi feita pela
// própria IA de confirmação (a DeepSeek falhou e a reserva assumiu), não há o que confirmar.
export function paraConfirmar(ids, triagem, aliasConfirmacao) {
  if (triagem && triagem.alias === aliasConfirmacao) return [];
  return ids.filter((id) => triagem?.porId?.[id]?.status !== 'ATENDE');
}
