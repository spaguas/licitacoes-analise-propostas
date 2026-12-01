-- Modalidade da licitação (Lei 14.133, art. 28) e forma (eletrônica ou presencial).
-- As licitações já cadastradas eram todas pregões eletrônicos.
ALTER TABLE pregoes ADD COLUMN IF NOT EXISTS modalidade TEXT;
ALTER TABLE pregoes ADD COLUMN IF NOT EXISTS forma TEXT;
UPDATE pregoes SET modalidade = 'pregao', forma = COALESCE(forma, 'eletronica') WHERE modalidade IS NULL;
