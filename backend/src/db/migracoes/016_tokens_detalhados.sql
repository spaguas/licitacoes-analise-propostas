-- Tokens separados por tipo (entrada, saída, raciocínio e cache), para o custo estimado por licitação.
ALTER TABLE execucoes_ia ADD COLUMN IF NOT EXISTS tokens_entrada INTEGER;
ALTER TABLE execucoes_ia ADD COLUMN IF NOT EXISTS tokens_saida INTEGER;
ALTER TABLE execucoes_ia ADD COLUMN IF NOT EXISTS tokens_raciocinio INTEGER;
ALTER TABLE execucoes_ia ADD COLUMN IF NOT EXISTS tokens_cache INTEGER;
