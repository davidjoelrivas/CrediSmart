-- 0020_platform_and_lender_applications: CrediSmart pasa de «un negocio» a «muchos prestamistas».
--
-- 1. Cada negocio dice qué es (`kind`): un prestamista (LENDER) o la propia plataforma (PLATFORM), donde viven los
--    administradores de plataforma. También guarda si está verificado, suspendido o pendiente, y dónde opera.
-- 2. Los administradores de plataforma (PLATFORM_ADMIN) y, más adelante, las personas que piden crédito (APPLICANT)
--    son usuarios nuevos del mismo sistema de cuentas.
-- 3. `lender_applications`: lo que llega cuando un prestamista pide acceso desde la portada pública. No pertenece a
--    ningún negocio todavía: el negocio nace cuando un administrador de plataforma verifica la solicitud.
--
-- Todo es aditivo: el código anterior sigue funcionando mientras se despliega el nuevo.

-- ---------- Negocios ----------
ALTER TABLE organizations
  ADD COLUMN kind varchar(10) NOT NULL DEFAULT 'LENDER',
  ADD COLUMN verification_status varchar(12) NOT NULL DEFAULT 'VERIFIED',
  ADD COLUMN department varchar(60) NULL,
  ADD COLUMN municipality varchar(80) NULL,
  ADD CONSTRAINT ck_organizations_kind CHECK (kind IN ('LENDER', 'PLATFORM')),
  ADD CONSTRAINT ck_organizations_verification CHECK (verification_status IN ('PENDING', 'VERIFIED', 'SUSPENDED'));

-- El negocio «plataforma»: aquí viven quienes administran CrediSmart. No presta ni tiene clientes.
INSERT INTO organizations (id, name, slug, kind, verification_status)
VALUES ('01900000-0000-7000-8000-0000000000a1', 'CrediSmart (plataforma)', 'plataforma', 'PLATFORM', 'VERIFIED')
ON CONFLICT (id) DO NOTHING;

-- ---------- Cuentas ----------
ALTER TABLE users DROP CONSTRAINT ck_users_role;
ALTER TABLE users ADD CONSTRAINT ck_users_role
  CHECK (role IN ('OWNER', 'COLLECTOR', 'ACCOUNTANT', 'CLIENT', 'PLATFORM_ADMIN', 'APPLICANT'));

-- ---------- Solicitudes de acceso de prestamistas ----------
CREATE TABLE lender_applications (
  id                uuid          PRIMARY KEY,
  business_name     varchar(160)  NOT NULL,
  owner_name        varchar(160)  NOT NULL,
  email             varchar(190)  NOT NULL,
  phone             varchar(30)   NOT NULL,
  rtn               varchar(20)   NULL,
  permit_number     varchar(60)   NULL,
  department        varchar(60)   NOT NULL,
  municipality      varchar(80)   NULL,
  portfolio_size    varchar(30)   NULL,
  notes             varchar(1000) NULL,
  status            varchar(12)   NOT NULL DEFAULT 'REQUESTED',
  reviewed_by       uuid          NULL REFERENCES users (id),
  reviewed_on       date          NULL,
  review_note       varchar(500)  NULL,
  organization_id   uuid          NULL REFERENCES organizations (id),
  accepted_terms_at timestamptz   NOT NULL,
  created_at        timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT ck_lender_applications_status CHECK (status IN ('REQUESTED', 'IN_REVIEW', 'VERIFIED', 'REJECTED')),
  CONSTRAINT ck_lender_applications_decided CHECK (
    (status IN ('REQUESTED', 'IN_REVIEW') AND reviewed_by IS NULL AND organization_id IS NULL)
    OR (status = 'VERIFIED' AND reviewed_by IS NOT NULL AND reviewed_on IS NOT NULL AND organization_id IS NOT NULL)
    OR (status = 'REJECTED' AND reviewed_by IS NOT NULL AND reviewed_on IS NOT NULL AND review_note IS NOT NULL)
  )
);
CREATE INDEX ix_lender_applications_status ON lender_applications (status, created_at);
CREATE INDEX ix_lender_applications_email ON lender_applications (lower(email));

-- Misma regla de seguridad que el resto de las tablas (ver 0005 y 0019): nadie entra directo; solo el servidor.
ALTER TABLE lender_applications ENABLE ROW LEVEL SECURITY;
CREATE POLICY lender_applications_sin_acceso_directo ON lender_applications AS PERMISSIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
