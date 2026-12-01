-- 0012_payment_accounts: cuentas donde el prestamista recibe pagos por transferencia o billetera.
-- El cliente las ve en su portal para saber a dónde depositar. Una cuenta no se borra: se desactiva,
-- para conservar el historial de a dónde se pedía pagar.

CREATE TABLE payment_accounts (
  id              uuid         PRIMARY KEY,
  organization_id uuid         NOT NULL REFERENCES organizations (id),
  bank_name       varchar(80)  NOT NULL,
  holder_name     varchar(120) NOT NULL,
  account_number  varchar(40)  NOT NULL,
  account_type    varchar(20)  NOT NULL,
  active          boolean      NOT NULL DEFAULT true,
  created_at      timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT ck_payment_accounts_type CHECK (account_type IN ('SAVINGS', 'CHECKING', 'WALLET')),
  CONSTRAINT ck_payment_accounts_bank CHECK (length(btrim(bank_name)) > 0),
  CONSTRAINT ck_payment_accounts_holder CHECK (length(btrim(holder_name)) > 0),
  CONSTRAINT ck_payment_accounts_number CHECK (length(btrim(account_number)) > 0)
);
CREATE INDEX ix_payment_accounts_org ON payment_accounts (organization_id, active, created_at);

ALTER TABLE payment_accounts ENABLE ROW LEVEL SECURITY;
