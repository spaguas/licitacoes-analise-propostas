-- Itens que a empresa declarou disputar no envio da proposta (números de item; grupo entra inteiro).
-- Vazio/nulo = todos os itens encontrados na proposta.
ALTER TABLE propostas ADD COLUMN IF NOT EXISTS itens_disputados JSONB;
