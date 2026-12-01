// Modalidades de licitação (Lei 14.133/2021, art. 28) e quem conduz cada uma (art. 8º e art. 31).
// Este arquivo existe igual em frontend/src/modalidades.js (o teste testes/modalidades.test.js confere).
// Sem modalidade definida, o sistema usa os termos genéricos: "Licitação" e "agente de contratação".

export const MODALIDADES = {
  pregao: {
    nome: 'Pregão', feminino: false, sigla: { eletronica: 'PE', presencial: 'PP' },
    titulo: 'Pregoeiro(a)', o: 'o(a) pregoeiro(a)', ao: 'ao(à) pregoeiro(a)', pelo: 'pelo(a) pregoeiro(a)', do: 'do(a) pregoeiro(a)',
    fundamento: 'art. 8º, § 5º',
  },
  concorrencia: {
    nome: 'Concorrência', feminino: true,
    titulo: 'Agente de contratação / Comissão de contratação',
    o: 'o(a) agente de contratação ou a comissão de contratação',
    ao: 'ao(à) agente de contratação ou à comissão de contratação',
    pelo: 'pelo(a) agente de contratação ou pela comissão de contratação',
    do: 'do(a) agente de contratação ou da comissão de contratação',
    fundamento: 'art. 8º, caput e § 2º',
  },
  concurso: {
    nome: 'Concurso', feminino: false,
    titulo: 'Comissão julgadora', o: 'a comissão julgadora', ao: 'à comissão julgadora', pelo: 'pela comissão julgadora', do: 'da comissão julgadora',
    fundamento: 'art. 30',
  },
  leilao: {
    nome: 'Leilão', feminino: false,
    titulo: 'Leiloeiro(a)', o: 'o(a) leiloeiro(a)', ao: 'ao(à) leiloeiro(a)', pelo: 'pelo(a) leiloeiro(a)', do: 'do(a) leiloeiro(a)',
    fundamento: 'art. 31',
  },
  dialogo_competitivo: {
    nome: 'Diálogo competitivo', feminino: false,
    titulo: 'Comissão de contratação', o: 'a comissão de contratação', ao: 'à comissão de contratação', pelo: 'pela comissão de contratação', do: 'da comissão de contratação',
    fundamento: 'art. 32, § 1º, XI',
  },
};

const GENERICO = {
  nome: 'Licitação', feminino: true,
  titulo: 'Agente de contratação / Pregoeiro(a)', o: 'o(a) agente de contratação', ao: 'ao(à) agente de contratação/pregoeiro(a)',
  pelo: 'pelo(a) agente de contratação/pregoeiro(a)', do: 'do(a) agente de contratação/pregoeiro(a)',
};

export const FORMAS = { eletronica: 'Eletrônica', presencial: 'Presencial' };

export const modalidadeValida = (m) => m == null || m === '' || Object.hasOwn(MODALIDADES, m);
export const formaValida = (f) => f == null || f === '' || Object.hasOwn(FORMAS, f);

const dados = (lic) => MODALIDADES[lic?.modalidade] || GENERICO;

// "Pregão Eletrônico", "Concorrência Eletrônica", "Leilão Presencial"; sem modalidade: "Licitação".
export function nomeModalidade(lic) {
  const m = MODALIDADES[lic?.modalidade];
  if (!m) return GENERICO.nome;
  if (!lic.forma || !FORMAS[lic.forma]) return m.nome;
  const forma = lic.forma === 'eletronica' ? (m.feminino ? 'Eletrônica' : 'Eletrônico') : 'Presencial';
  return `${m.nome} ${forma}`;
}

// "Pregão Eletrônico nº 71/2026"; sem número, o nome que a pessoa deu.
export const identificacao = (lic) => (lic?.numero ? `${nomeModalidade(lic)} nº ${lic.numero}` : lic?.nome || nomeModalidade(lic));

// Rótulo curto para listas e cabeçalhos: "PE 71/2026" (só o pregão tem sigla de uso corrente) ou "Concorrência 12/2026".
export function rotuloCurto(lic) {
  if (!lic?.numero) return lic?.nome || nomeModalidade(lic);
  const sigla = MODALIDADES[lic.modalidade]?.sigla?.[lic.forma];
  return sigla ? `${sigla} ${lic.numero}` : `${nomeModalidade(lic)} ${lic.numero}`;
}

// Quem conduz a licitação, já com o artigo certo: condutor(lic).o / .ao / .pelo / .do / .titulo
export const condutor = (lic) => dados(lic);
