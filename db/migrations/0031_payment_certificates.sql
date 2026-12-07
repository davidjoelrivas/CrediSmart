-- 0031_payment_certificates: constancia de pagos que controla el propio cliente.
-- En lugar de un historial compartido entre prestamistas (eso sería actividad de buró de crédito, regulada), cada prestamista puede emitir a
-- SU cliente una constancia con los hechos de cómo le ha pagado (cuotas a tiempo, con atraso, préstamos pagados) y un código de
-- verificación. El cliente decide a quién se la muestra: puede anularla cuando quiera y, si quiere, adjuntarla a su solicitud en el
-- mercado. Vale 90 días. Ninguna base se comparte entre prestamistas: la constancia es un papel con un código, no una consulta.
CREATE TABLE payment_certificates (
  id              uuid          PRIMARY KEY,
  organization_id uuid          NOT NULL REFERENCES organizations (id),
  borrower_id     uuid          NOT NULL REFERENCES borrowers (id),
  issued_by       uuid          NOT NULL REFERENCES users (id),
  code            varchar(16)   NOT NULL,
  borrower_label  varchar(60)   NOT NULL,
  stats           jsonb         NOT NULL,
  issued_on       date          NOT NULL,
  expires_on      date          NOT NULL,
  revoked_at      timestamptz   NULL,
  revoked_by      uuid          NULL REFERENCES users (id),
  created_at      timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT uq_payment_certificates_code UNIQUE (code),
  CONSTRAINT ck_payment_certificates_expiry CHECK (expires_on > issued_on),
  CONSTRAINT ck_payment_certificates_revocation CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
);
CREATE INDEX ix_payment_certificates_borrower ON payment_certificates (organization_id, borrower_id, issued_on DESC);

-- Lo que la persona adjunta a su solicitud del mercado (una constancia por solicitud).
CREATE TABLE credit_request_certificates (
  request_id     uuid         PRIMARY KEY REFERENCES credit_requests (id),
  certificate_id uuid         NOT NULL REFERENCES payment_certificates (id),
  attached_at    timestamptz  NOT NULL DEFAULT now()
);

-- Misma regla de seguridad que el resto de las tablas (ver 0005 y 0019): nadie entra directo; solo el servidor.
ALTER TABLE payment_certificates ENABLE ROW LEVEL SECURITY;
ALTER TABLE credit_request_certificates ENABLE ROW LEVEL SECURITY;
CREATE POLICY payment_certificates_sin_acceso_directo ON payment_certificates AS PERMISSIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
CREATE POLICY credit_request_certificates_sin_acceso_directo ON credit_request_certificates AS PERMISSIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
