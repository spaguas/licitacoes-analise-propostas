-- Documentos da mesma empresa no mesmo pregão: o PDF complementar (prospecto, catálogo...) aponta
-- para a proposta principal. A análise, o checklist e o texto de recusa passam a ser por empresa.
ALTER TABLE propostas ADD COLUMN IF NOT EXISTS principal_id UUID REFERENCES propostas(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_propostas_principal ON propostas (principal_id);
