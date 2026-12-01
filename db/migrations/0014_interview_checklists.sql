-- 0014_interview_checklists: lista de verificación de la entrevista de cada solicitud.
-- Guarda qué puntos de la entrevista ya se confirmaron (DNI visto, referencias llamadas…) antes de decidir.
-- Es una ayuda para la persona que decide; no bloquea ni decide nada por sí sola.

CREATE TABLE interview_checklists (
  submission_id   uuid        PRIMARY KEY REFERENCES prescreening_submissions (id),
  organization_id uuid        NOT NULL REFERENCES organizations (id),
  checked         jsonb       NOT NULL DEFAULT '[]'::jsonb,
  updated_by      uuid        NOT NULL REFERENCES users (id),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_interview_checklists_checked CHECK (jsonb_typeof(checked) = 'array')
);
CREATE INDEX ix_interview_checklists_org ON interview_checklists (organization_id);

ALTER TABLE interview_checklists ENABLE ROW LEVEL SECURITY;
