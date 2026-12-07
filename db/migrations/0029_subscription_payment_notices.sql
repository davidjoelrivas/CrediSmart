-- 0029_subscription_payment_notices: pagar la suscripción por transferencia.
-- El prestamista paga a una de las cuentas de CrediSmart (las registra el administrador de plataforma en payment_accounts, como las de
-- cualquier negocio) y AVISA su pago aquí: referencia, fecha y, si quiere, la foto o el PDF del comprobante. El administrador lo compara
-- con su banco y lo confirma (la factura queda pagada) o lo rechaza con un motivo. Es el puente hasta que exista el cobro con tarjeta.
-- Una factura tiene a lo sumo un aviso pendiente: no se amontonan avisos mientras se revisa.
CREATE TABLE subscription_payment_notices (
  id                   uuid          PRIMARY KEY,
  organization_id      uuid          NOT NULL REFERENCES organizations (id),
  invoice_id           uuid          NOT NULL REFERENCES subscription_invoices (id),
  reported_by          uuid          NOT NULL REFERENCES users (id),
  amount               bigint        NOT NULL,
  method               varchar(10)   NOT NULL,
  reference            varchar(80)   NOT NULL,
  paid_on              date          NOT NULL,
  note                 varchar(300)  NULL,
  voucher              bytea         NULL,
  voucher_filename     varchar(120)  NULL,
  voucher_content_type varchar(20)   NULL,
  status               varchar(10)   NOT NULL DEFAULT 'PENDING',
  decided_by           uuid          NULL REFERENCES users (id),
  decided_on           date          NULL,
  decision_note        varchar(300)  NULL,
  created_at           timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT ck_notices_amount CHECK (amount > 0),
  CONSTRAINT ck_notices_method CHECK (method IN ('TRANSFER', 'DEPOSIT')),
  CONSTRAINT ck_notices_status CHECK (status IN ('PENDING', 'CONFIRMED', 'REJECTED')),
  CONSTRAINT ck_notices_decision CHECK (
    (status = 'PENDING' AND decided_by IS NULL AND decided_on IS NULL)
    OR (status <> 'PENDING' AND decided_by IS NOT NULL AND decided_on IS NOT NULL)
  ),
  CONSTRAINT ck_notices_rejection CHECK (status <> 'REJECTED' OR decision_note IS NOT NULL),
  CONSTRAINT ck_notices_voucher CHECK ((voucher IS NULL) = (voucher_filename IS NULL AND voucher_content_type IS NULL))
);
CREATE UNIQUE INDEX uq_notices_pending_invoice ON subscription_payment_notices (invoice_id) WHERE status = 'PENDING';
CREATE INDEX ix_notices_organization ON subscription_payment_notices (organization_id, created_at DESC);
CREATE INDEX ix_notices_status ON subscription_payment_notices (status, created_at DESC);

-- Misma regla de seguridad que el resto de las tablas (ver 0005 y 0019): nadie entra directo; solo el servidor.
ALTER TABLE subscription_payment_notices ENABLE ROW LEVEL SECURITY;
CREATE POLICY subscription_payment_notices_sin_acceso_directo ON subscription_payment_notices AS PERMISSIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
