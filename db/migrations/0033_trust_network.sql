-- 0033_trust_network: la red de confianza de la plataforma. Solo agrega tablas y una columna; no cambia nada de lo que ya existe.
--
-- 1. default_alerts: la ALERTA DE INCUMPLIMIENTO. El dueño de un negocio reporta un préstamo castigado o con más de 90 días de atraso
--    (la regla vive en packages/domain/src/trust.ts). La alerta se guarda por la HUELLA del DNI (national_id_hash, la misma llave en
--    todos los negocios), así cualquier negocio sabe si un DNI tiene una alerta sin descifrarlo y sin ver datos del otro negocio.
--    Se resuelve sola cuando el préstamo se paga, vence a los dos años y la persona puede disputarla (la revisa la plataforma).
-- 2. alert_acknowledgements: cuando un negocio registra a alguien con una alerta activa, debe escribir por qué sigue. Queda aquí.
-- 3. applicant_identities: la identidad de quien pide crédito en el mercado. Un DNI = una cuenta (UNIQUE sobre la huella). El DNI
--    va cifrado como en borrowers; la foto del DNI y la selfie solo las ve la plataforma para verificarla.
-- 4. lender_ratings: las estrellas que pone quien recibió un préstamo por el mercado (una por solicitud).
-- 5. organizations.show_in_ranking: el negocio puede pedir no aparecer en el ranking público.

ALTER TABLE organizations ADD COLUMN show_in_ranking boolean NOT NULL DEFAULT true;

CREATE TABLE default_alerts (
  id               uuid          PRIMARY KEY,
  national_id_hash char(64)      NOT NULL,
  organization_id  uuid          NOT NULL REFERENCES organizations (id),
  loan_id          uuid          NOT NULL,
  borrower_id      uuid          NOT NULL,
  amount_due       bigint        NOT NULL,
  days_overdue     integer       NOT NULL,
  status           varchar(10)   NOT NULL DEFAULT 'ACTIVE',
  reported_by      uuid          NOT NULL REFERENCES users (id),
  reported_at      timestamptz   NOT NULL DEFAULT now(),
  expires_on       date          NOT NULL,
  closed_at        timestamptz   NULL,
  dispute_reason   varchar(500)  NULL,
  disputed_at      timestamptz   NULL,
  review_note      varchar(500)  NULL,
  reviewed_by      uuid          NULL REFERENCES users (id),
  CONSTRAINT fk_default_alerts_loan FOREIGN KEY (organization_id, loan_id) REFERENCES loans (organization_id, id),
  CONSTRAINT fk_default_alerts_borrower FOREIGN KEY (organization_id, borrower_id) REFERENCES borrowers (organization_id, id),
  CONSTRAINT ck_default_alerts_status CHECK (status IN ('ACTIVE', 'DISPUTED', 'RESOLVED', 'REMOVED', 'EXPIRED')),
  CONSTRAINT ck_default_alerts_amount CHECK (amount_due > 0),
  CONSTRAINT ck_default_alerts_days CHECK (days_overdue >= 0),
  CONSTRAINT ck_default_alerts_hash CHECK (national_id_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT ck_default_alerts_closed CHECK ((status IN ('ACTIVE', 'DISPUTED')) = (closed_at IS NULL)),
  CONSTRAINT ck_default_alerts_dispute CHECK ((dispute_reason IS NULL) = (disputed_at IS NULL))
);
-- Un préstamo no puede tener dos alertas abiertas a la vez.
CREATE UNIQUE INDEX uq_default_alerts_open_loan ON default_alerts (loan_id) WHERE status IN ('ACTIVE', 'DISPUTED');
CREATE INDEX ix_default_alerts_hash ON default_alerts (national_id_hash) WHERE status IN ('ACTIVE', 'DISPUTED');
CREATE INDEX ix_default_alerts_organization ON default_alerts (organization_id, reported_at DESC);

CREATE TABLE alert_acknowledgements (
  id               uuid          PRIMARY KEY,
  organization_id  uuid          NOT NULL REFERENCES organizations (id),
  national_id_hash char(64)      NOT NULL,
  acknowledged_by  uuid          NOT NULL REFERENCES users (id),
  reason           varchar(300)  NOT NULL,
  created_at       timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT ck_alert_ack_reason CHECK (length(btrim(reason)) >= 5)
);
CREATE INDEX ix_alert_ack_organization ON alert_acknowledgements (organization_id, created_at DESC);

CREATE TABLE applicant_identities (
  user_id           uuid          PRIMARY KEY REFERENCES users (id),
  national_id_hash  char(64)      NOT NULL,
  national_id_enc   bytea         NOT NULL,
  document_photo    bytea         NULL,
  document_type     varchar(12)   NULL,
  selfie_photo      bytea         NULL,
  selfie_type       varchar(12)   NULL,
  status            varchar(10)   NOT NULL DEFAULT 'PENDING',
  submitted_at      timestamptz   NOT NULL DEFAULT now(),
  reviewed_at       timestamptz   NULL,
  reviewed_by       uuid          NULL REFERENCES users (id),
  review_note       varchar(300)  NULL,
  CONSTRAINT uq_applicant_identities_hash UNIQUE (national_id_hash),
  CONSTRAINT ck_applicant_identities_status CHECK (status IN ('PENDING', 'VERIFIED', 'REJECTED')),
  CONSTRAINT ck_applicant_identities_hash CHECK (national_id_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT ck_applicant_identities_types CHECK (
    (document_type IS NULL OR document_type IN ('image/jpeg', 'image/png')) AND (selfie_type IS NULL OR selfie_type IN ('image/jpeg', 'image/png'))
  ),
  CONSTRAINT ck_applicant_identities_photos CHECK (
    (octet_length(document_photo) IS NULL OR octet_length(document_photo) <= 2097152) AND (octet_length(selfie_photo) IS NULL OR octet_length(selfie_photo) <= 2097152)
  ),
  CONSTRAINT ck_applicant_identities_review CHECK ((status = 'PENDING') = (reviewed_at IS NULL))
);
CREATE INDEX ix_applicant_identities_pending ON applicant_identities (submitted_at) WHERE status = 'PENDING';

CREATE TABLE lender_ratings (
  request_id      uuid          PRIMARY KEY REFERENCES credit_requests (id),
  organization_id uuid          NOT NULL REFERENCES organizations (id),
  stars           smallint      NOT NULL,
  created_at      timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT ck_lender_ratings_stars CHECK (stars BETWEEN 1 AND 5)
);
CREATE INDEX ix_lender_ratings_organization ON lender_ratings (organization_id);

-- Misma regla de seguridad que el resto de las tablas (ver 0005 y 0019): nadie entra directo; solo el servidor.
ALTER TABLE default_alerts ENABLE ROW LEVEL SECURITY;
CREATE POLICY default_alerts_sin_acceso_directo ON default_alerts AS PERMISSIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
ALTER TABLE alert_acknowledgements ENABLE ROW LEVEL SECURITY;
CREATE POLICY alert_acknowledgements_sin_acceso_directo ON alert_acknowledgements AS PERMISSIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
ALTER TABLE applicant_identities ENABLE ROW LEVEL SECURITY;
CREATE POLICY applicant_identities_sin_acceso_directo ON applicant_identities AS PERMISSIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
ALTER TABLE lender_ratings ENABLE ROW LEVEL SECURITY;
CREATE POLICY lender_ratings_sin_acceso_directo ON lender_ratings AS PERMISSIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
