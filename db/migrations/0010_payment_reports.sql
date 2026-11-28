-- 0010_payment_reports: pagos que el cliente avisa desde su portal ("ya pagué") y que el prestamista aprueba o rechaza.
-- Un reporte NO es un pago: no mueve dinero ni cambia saldos. Solo cuando una persona lo aprueba se registra el pago real.

-- Para poder apuntar a un préstamo "de la misma organización" con una llave compuesta (ver 0009).
ALTER TABLE loans ADD CONSTRAINT uq_loans_org_id UNIQUE (organization_id, id);

CREATE TABLE reported_payments (
  id              uuid         PRIMARY KEY,
  organization_id uuid         NOT NULL REFERENCES organizations (id),
  loan_id         uuid         NOT NULL,
  reported_by     uuid         NOT NULL REFERENCES users (id),
  amount          bigint       NOT NULL,
  method          varchar(20)  NOT NULL,
  reference       varchar(120) NULL,
  paid_on         date         NOT NULL,
  note            varchar(300) NULL,
  status          varchar(20)  NOT NULL DEFAULT 'PENDING',
  decided_by      varchar(64)  NULL,
  decided_on      date         NULL,
  decision_note   varchar(300) NULL,
  payment_id      uuid         NULL REFERENCES payments (id),
  created_at      timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT fk_reported_payments_loan_same_org FOREIGN KEY (organization_id, loan_id) REFERENCES loans (organization_id, id),
  CONSTRAINT ck_reported_payments_amount CHECK (amount > 0),
  CONSTRAINT ck_reported_payments_method CHECK (method IN ('CASH', 'TRANSFER', 'DEPOSIT')),
  CONSTRAINT ck_reported_payments_status CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  -- Un reporte decidido dice quién, cuándo y qué decidió; uno aprobado apunta a su pago real; uno rechazado lleva motivo.
  CONSTRAINT ck_reported_payments_decided CHECK (
    (status = 'PENDING' AND decided_by IS NULL AND payment_id IS NULL)
    OR (status = 'APPROVED' AND decided_by IS NOT NULL AND decided_on IS NOT NULL AND payment_id IS NOT NULL)
    OR (status = 'REJECTED' AND decided_by IS NOT NULL AND decided_on IS NOT NULL AND decision_note IS NOT NULL)
  )
);
CREATE INDEX ix_reported_payments_org_status ON reported_payments (organization_id, status, created_at DESC);
CREATE INDEX ix_reported_payments_loan ON reported_payments (loan_id);

ALTER TABLE reported_payments ENABLE ROW LEVEL SECURITY;
