-- 0034_business_type_and_modules: cada negocio dice qué es y arma su sistema con módulos (ADR 0013).
-- 1. `organizations.business_type`: prestamista (LENDER), casa comercial (COMMERCE) o empresa que presta a sus colaboradores
--    (EMPLOYER). Es distinto de `kind` (LENDER o PLATFORM), que dice si la organización es un negocio o la plataforma; así ninguna
--    consulta que ya filtra por `kind = 'LENDER'` cambia. Cambia las palabras que se ven (préstamo, venta a plazos, crédito).
-- 2. `organizations.display_name`: el nombre comercial que se ve en el panel y en el portal («Juan Créditos»). Si está vacío se usa
--    `name`.
-- 3. `organizations.disabled_modules`: los módulos APAGADOS. Se guarda lo apagado y no lo encendido para que todos los negocios
--    que ya existen sigan con todo encendido (no se rompe nada). Un módulo apagado quita sus permisos en la API (403), no solo
--    lo esconde del menú.
-- 4. `lender_applications.business_type`: el tipo que eligió quien pide acceso; al verificarlo pasa a su negocio.
-- 5. `module_prices`: el precio mensual (en centavos de dólar) del núcleo y de cada módulo. Lo fija la plataforma; sin fila, el
--    precio queda «a confirmar».

ALTER TABLE organizations
  ADD COLUMN business_type varchar(10) NOT NULL DEFAULT 'LENDER',
  ADD COLUMN display_name varchar(80) NULL,
  ADD COLUMN disabled_modules text[] NOT NULL DEFAULT '{}',
  ADD CONSTRAINT ck_organizations_business_type CHECK (business_type IN ('LENDER', 'COMMERCE', 'EMPLOYER')),
  ADD CONSTRAINT ck_organizations_display_name CHECK (display_name IS NULL OR length(btrim(display_name)) BETWEEN 2 AND 80),
  ADD CONSTRAINT ck_organizations_disabled_modules CHECK (
    disabled_modules <@ ARRAY['TEAM', 'ACCOUNTING', 'PRESCREENING', 'MARKETPLACE', 'BRANDING', 'API']::text[]
  );

ALTER TABLE lender_applications
  ADD COLUMN business_type varchar(10) NOT NULL DEFAULT 'LENDER',
  ADD CONSTRAINT ck_lender_applications_business_type CHECK (business_type IN ('LENDER', 'COMMERCE', 'EMPLOYER'));

CREATE TABLE module_prices (
  module         varchar(20)  PRIMARY KEY,
  monthly_price  bigint       NOT NULL,
  updated_by     uuid         NULL REFERENCES users (id),
  updated_at     timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT ck_module_prices_module CHECK (module IN ('CORE', 'TEAM', 'ACCOUNTING', 'PRESCREENING', 'MARKETPLACE', 'BRANDING', 'API')),
  CONSTRAINT ck_module_prices_amount CHECK (monthly_price >= 0)
);

-- Misma regla de seguridad que el resto de las tablas: nadie entra directo; solo el servidor.
ALTER TABLE module_prices ENABLE ROW LEVEL SECURITY;
CREATE POLICY module_prices_sin_acceso_directo ON module_prices AS PERMISSIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
