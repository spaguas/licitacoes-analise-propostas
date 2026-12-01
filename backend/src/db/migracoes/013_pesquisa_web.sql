-- Resultado da pesquisa na internet para linhas VERIFICAR EXTERNAMENTE (modelo declarado x ficha técnica).
-- Guarda o que foi achado, as fontes e o status anterior, para a revisão humana conferir.
ALTER TABLE avaliacoes ADD COLUMN IF NOT EXISTS pesquisa_web JSONB;
