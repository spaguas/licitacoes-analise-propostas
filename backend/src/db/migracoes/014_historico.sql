-- Histórico de alterações de cada pregão: quem fez o quê e quando (documentos, propostas, requisitos,
-- revisões do checklist, análise, cancelamentos). Útil em auditoria e recurso.
CREATE TABLE IF NOT EXISTS historico (
  id UUID PRIMARY KEY,
  pregao_id UUID NOT NULL REFERENCES pregoes(id) ON DELETE CASCADE,
  usuario_id UUID,
  usuario_nome TEXT,
  acao TEXT NOT NULL,
  descricao TEXT NOT NULL,
  detalhes JSONB,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS historico_pregao_idx ON historico (pregao_id, criado_em DESC);
