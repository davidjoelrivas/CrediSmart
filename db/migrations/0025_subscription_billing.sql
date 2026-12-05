-- 0025_subscription_billing: facturación de la suscripción de los prestamistas.
-- 1) plan_prices: el precio mensual de cada plan, en centavos. Lo fija el administrador de plataforma; un plan sin fila
--    queda «por confirmar» y no se factura.
-- 2) subscription_invoices: una factura por prestamista y por mes. Se marca pagada (con método y referencia) o se anula
--    con motivo; nunca se borra. Una factura pendiente que pasó su fecha está vencida (se calcula al consultarla).
-- El cobro con tarjeta (pasarela de pago) no está aquí: el pago se registra a mano hasta que exista una pasarela.

CREATE TABLE plan_prices (
  plan           varchar(20)  PRIMARY KEY,
  monthly_price  bigint       NOT NULL,
  updated_by     uuid         NULL REFERENCES users (id),
  updated_at     timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT ck_plan_prices_plan CHECK (plan IN ('PRUEBA', 'BASICO', 'PROFESIONAL', 'EMPRESARIAL')),
  CONSTRAINT ck_plan_prices_amount CHECK (monthly_price >= 0)
);

CREATE TABLE subscription_invoices (
  id                 uuid          PRIMARY KEY,
  organization_id    uuid          NOT NULL REFERENCES organizations (id),
  period             char(7)       NOT NULL,
  plan               varchar(20)   NOT NULL,
  amount             bigint        NOT NULL,
  status             varchar(10)   NOT NULL DEFAULT 'PENDING',
  issued_on          date          NOT NULL,
  due_on             date          NOT NULL,
  paid_on            date          NULL,
  payment_method     varchar(20)   NULL,
  payment_reference  varchar(100)  NULL,
  void_reason        varchar(300)  NULL,
  recorded_by        uuid          NULL REFERENCES users (id),
  created_at         timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT uq_subscription_invoices_period UNIQUE (organization_id, period),
  CONSTRAINT ck_subscription_invoices_period CHECK (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  CONSTRAINT ck_subscription_invoices_plan CHECK (plan IN ('PRUEBA', 'BASICO', 'PROFESIONAL', 'EMPRESARIAL')),
  CONSTRAINT ck_subscription_invoices_amount CHECK (amount > 0),
  CONSTRAINT ck_subscription_invoices_status CHECK (status IN ('PENDING', 'PAID', 'VOID')),
  CONSTRAINT ck_subscription_invoices_dates CHECK (due_on >= issued_on),
  CONSTRAINT ck_subscription_invoices_method CHECK (payment_method IS NULL OR payment_method IN ('TRANSFER', 'CASH', 'CARD', 'OTHER')),
  -- Pagada ⇔ tiene fecha y método de pago; anulada ⇔ tiene motivo.
  CONSTRAINT ck_subscription_invoices_paid CHECK ((status = 'PAID') = (paid_on IS NOT NULL AND payment_method IS NOT NULL)),
  CONSTRAINT ck_subscription_invoices_void CHECK ((status = 'VOID') = (void_reason IS NOT NULL))
);
CREATE INDEX ix_subscription_invoices_status ON subscription_invoices (status, due_on);

-- Misma regla de seguridad que el resto de las tablas (ver 0005 y 0019): nadie entra directo; solo el servidor.
ALTER TABLE plan_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription_invoices ENABLE ROW LEVEL SECURITY;
CREATE POLICY plan_prices_sin_acceso_directo ON plan_prices AS PERMISSIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
CREATE POLICY subscription_invoices_sin_acceso_directo ON subscription_invoices AS PERMISSIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
