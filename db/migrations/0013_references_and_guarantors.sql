-- 0013_references_and_guarantors: referencias personales del cliente y fiador de un préstamo.
-- Las referencias son personas que pueden confirmar quién es el cliente. El fiador responde por un préstamo concreto
-- (como máximo uno por préstamo). El DNI del fiador se guarda cifrado, igual que el de los clientes.

CREATE TABLE borrower_references (
  id              uuid         PRIMARY KEY,
  organization_id uuid         NOT NULL REFERENCES organizations (id),
  borrower_id     uuid         NOT NULL,
  full_name       varchar(200) NOT NULL,
  phone           varchar(20)  NOT NULL,
  relationship    varchar(60)  NULL,
  created_at      timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT fk_borrower_references_borrower_same_org FOREIGN KEY (organization_id, borrower_id) REFERENCES borrowers (organization_id, id),
  CONSTRAINT ck_borrower_references_name CHECK (length(btrim(full_name)) > 0),
  CONSTRAINT ck_borrower_references_phone CHECK (length(btrim(phone)) > 0)
);
CREATE INDEX ix_borrower_references_borrower ON borrower_references (organization_id, borrower_id, created_at);
ALTER TABLE borrower_references ENABLE ROW LEVEL SECURITY;

CREATE TABLE loan_guarantors (
  id              uuid         PRIMARY KEY,
  organization_id uuid         NOT NULL REFERENCES organizations (id),
  loan_id         uuid         NOT NULL,
  full_name       varchar(200) NOT NULL,
  national_id_enc bytea        NOT NULL,
  phone           varchar(20)  NOT NULL,
  address         varchar(300) NULL,
  relationship    varchar(60)  NULL,
  created_at      timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT fk_loan_guarantors_loan_same_org FOREIGN KEY (organization_id, loan_id) REFERENCES loans (organization_id, id),
  CONSTRAINT uq_loan_guarantors_loan UNIQUE (organization_id, loan_id),
  CONSTRAINT ck_loan_guarantors_name CHECK (length(btrim(full_name)) > 0),
  CONSTRAINT ck_loan_guarantors_phone CHECK (length(btrim(phone)) > 0)
);
ALTER TABLE loan_guarantors ENABLE ROW LEVEL SECURITY;
