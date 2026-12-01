// Lote e grupo são a mesma coisa: a tela usa só "Grupo". Item sozinho é item, não grupo.
// "G1" (achado no texto do TR) vira "Grupo 1"; um lote numerado da tabela ("2") vira "Grupo 2".
export const nomeGrupo = (lote) => `Grupo ${String(lote).replace(/^G(?=\d)/i, '')}`;
