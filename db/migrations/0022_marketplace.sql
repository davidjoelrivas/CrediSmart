-- 0022_marketplace: el mercado de ofertas de crédito.
--
-- Una persona (solicitante) publica qué necesita; los prestamistas verificados de su departamento reciben un aviso y
-- responden con una oferta; el solicitante compara y elige una. Solo entonces sus datos pasan al prestamista elegido.
--
--  - credit_requests: lo que publica el solicitante. Solo una abierta por persona. Caduca a los 7 días.
--  - credit_offers:   la respuesta de un prestamista. La tasa efectiva anual y el total los calcula el sistema, nunca el prestamista.
--  - notifications:   avisos dentro del sistema (la campana).
-- Todo es aditivo: el código anterior sigue funcionando mientras se despliega el nuevo.

-- Los prestamistas que existían antes de esta migración no tenían departamento; el piloto (Crédito Inteligente) opera en Copán.
UPDATE organizations SET department = 'Copán' WHERE slug = 'credito-inteligente' AND department IS NULL;

CREATE TABLE credit_requests (
  id                 uuid          PRIMARY KEY,
  applicant_user_id  uuid          NOT NULL REFERENCES users (id),
  amount             bigint        NOT NULL,
  installments       integer       NOT NULL,
  payment_frequency  varchar(10)   NOT NULL,
  purpose            varchar(300)  NULL,
  department         varchar(60)   NOT NULL,
  municipality       varchar(80)   NULL,
  status             varchar(10)   NOT NULL DEFAULT 'OPEN',
  consent_at         timestamptz   NOT NULL,
  consent_version    varchar(20)   NOT NULL,
  created_at         timestamptz   NOT NULL DEFAULT now(),
  expires_at         timestamptz   NOT NULL,
  accepted_offer_id  uuid          NULL,
  accepted_on        date          NULL,
  CONSTRAINT ck_credit_requests_amount CHECK (amount > 0),
  CONSTRAINT ck_credit_requests_installments CHECK (installments BETWEEN 1 AND 52),
  CONSTRAINT ck_credit_requests_frequency CHECK (payment_frequency IN ('WEEKLY', 'BIWEEKLY', 'MONTHLY')),
  CONSTRAINT ck_credit_requests_status CHECK (status IN ('OPEN', 'ACCEPTED', 'EXPIRED', 'CANCELLED')),
  CONSTRAINT ck_credit_requests_accepted CHECK ((status = 'ACCEPTED') = (accepted_offer_id IS NOT NULL))
);
-- Una persona solo puede tener una solicitud abierta a la vez.
CREATE UNIQUE INDEX uq_credit_requests_one_open ON credit_requests (applicant_user_id) WHERE status = 'OPEN';
CREATE INDEX ix_credit_requests_zone ON credit_requests (department, status, created_at);

CREATE TABLE credit_offers (
  id                     uuid          PRIMARY KEY,
  request_id             uuid          NOT NULL REFERENCES credit_requests (id),
  lender_organization_id uuid          NOT NULL REFERENCES organizations (id),
  offered_by             uuid          NOT NULL REFERENCES users (id),
  rate_bp                integer       NOT NULL,
  rate_period            varchar(10)   NOT NULL,
  interest_method        varchar(15)   NOT NULL,
  installments           integer       NOT NULL,
  payment_frequency      varchar(10)   NOT NULL,
  apr_bp                 bigint        NOT NULL,
  first_installment      bigint        NOT NULL,
  total_to_pay           bigint        NOT NULL,
  requirements           varchar(300)  NULL,
  status                 varchar(10)   NOT NULL DEFAULT 'SENT',
  created_at             timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT uq_credit_offers_one_per_lender UNIQUE (request_id, lender_organization_id),
  CONSTRAINT ck_credit_offers_rate CHECK (rate_bp > 0),
  CONSTRAINT ck_credit_offers_installments CHECK (installments BETWEEN 1 AND 52),
  CONSTRAINT ck_credit_offers_rate_period CHECK (rate_period IN ('WEEKLY', 'BIWEEKLY', 'MONTHLY')),
  CONSTRAINT ck_credit_offers_frequency CHECK (payment_frequency IN ('WEEKLY', 'BIWEEKLY', 'MONTHLY')),
  CONSTRAINT ck_credit_offers_method CHECK (interest_method IN ('FLAT', 'DECLINING', 'INTEREST_ONLY')),
  CONSTRAINT ck_credit_offers_status CHECK (status IN ('SENT', 'ACCEPTED', 'DECLINED', 'WITHDRAWN'))
);
CREATE INDEX ix_credit_offers_lender ON credit_offers (lender_organization_id, status);
ALTER TABLE credit_requests ADD CONSTRAINT fk_credit_requests_accepted_offer FOREIGN KEY (accepted_offer_id) REFERENCES credit_offers (id);

CREATE TABLE notifications (
  id          uuid          PRIMARY KEY,
  user_id     uuid          NOT NULL REFERENCES users (id),
  kind        varchar(30)   NOT NULL,
  title       varchar(160)  NOT NULL,
  body        varchar(400)  NULL,
  link        varchar(200)  NULL,
  read_at     timestamptz   NULL,
  created_at  timestamptz   NOT NULL DEFAULT now()
);
CREATE INDEX ix_notifications_user ON notifications (user_id, created_at DESC);

-- Misma regla de seguridad que el resto de las tablas (ver 0005 y 0019): nadie entra directo; solo el servidor.
ALTER TABLE credit_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE credit_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY credit_requests_sin_acceso_directo ON credit_requests AS PERMISSIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
CREATE POLICY credit_offers_sin_acceso_directo ON credit_offers AS PERMISSIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
CREATE POLICY notifications_sin_acceso_directo ON notifications AS PERMISSIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
