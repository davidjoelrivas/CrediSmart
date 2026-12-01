-- 0016_loan_requests: pedidos de préstamo que un cliente hace desde su portal.
-- Un pedido no mueve dinero ni crea el préstamo: solo le avisa al prestamista qué necesita el cliente.
-- La decisión (aprobar o rechazar) siempre la toma una persona y queda registrada con su fecha y, si se rechaza, su motivo.

CREATE TABLE loan_requests (
  id                uuid         PRIMARY KEY,
  organization_id   uuid         NOT NULL REFERENCES organizations (id),
  borrower_id       uuid         NOT NULL,
  requested_by      uuid         NOT NULL REFERENCES users (id),
  amount            bigint       NOT NULL,
  installments      integer      NOT NULL,
  payment_frequency varchar(10)  NOT NULL,
  purpose           varchar(300) NULL,
  status            varchar(20)  NOT NULL DEFAULT 'PENDING',
  decided_by        uuid         NULL REFERENCES users (id),
  decided_on        date         NULL,
  decision_note     varchar(300) NULL,
  created_at        timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT fk_loan_requests_borrower_same_org FOREIGN KEY (organization_id, borrower_id) REFERENCES borrowers (organization_id, id),
  CONSTRAINT ck_loan_requests_amount CHECK (amount > 0),
  CONSTRAINT ck_loan_requests_installments CHECK (installments BETWEEN 1 AND 52),
  CONSTRAINT ck_loan_requests_frequency CHECK (payment_frequency IN ('WEEKLY', 'BIWEEKLY', 'MONTHLY')),
  CONSTRAINT ck_loan_requests_status CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')),
  -- Un pedido pendiente o cancelado por el cliente no tiene decisión; uno aprobado o rechazado dice quién y cuándo decidió.
  CONSTRAINT ck_loan_requests_decided CHECK (
    (status IN ('PENDING', 'CANCELLED') AND decided_by IS NULL AND decided_on IS NULL)
    OR (status IN ('APPROVED', 'REJECTED') AND decided_by IS NOT NULL AND decided_on IS NOT NULL)
  ),
  CONSTRAINT ck_loan_requests_reject_note CHECK (status <> 'REJECTED' OR decision_note IS NOT NULL)
);
CREATE INDEX ix_loan_requests_org_status ON loan_requests (organization_id, status, created_at DESC);
CREATE INDEX ix_loan_requests_requester ON loan_requests (organization_id, requested_by, created_at DESC);

ALTER TABLE loan_requests ENABLE ROW LEVEL SECURITY;
