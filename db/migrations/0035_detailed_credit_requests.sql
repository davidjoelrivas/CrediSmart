-- 0035_detailed_credit_requests: la solicitud detallada del mercado (asistente de 4 pasos).
--
--  - kind: dinero (MONEY) o un artículo a plazos (ITEM). El artículo solo les llega a las casas comerciales; el dinero, a los prestamistas.
--  - item_description: qué artículo (obligatorio si es un artículo, vacío si es dinero).
--  - profile: la situación de la persona por rangos (para qué, cómo obtiene ingresos, desde cuándo, ingreso aproximado, otras
--    deudas, dependientes y si puede presentar un fiador). La forma la valida la aplicación (Zod); la base exige que sea un objeto.
-- Todo es aditivo: las solicitudes que ya existen quedan como dinero y sin perfil.

ALTER TABLE credit_requests
  ADD COLUMN kind varchar(5) NOT NULL DEFAULT 'MONEY',
  ADD COLUMN item_description varchar(160) NULL,
  ADD COLUMN profile jsonb NULL,
  ADD CONSTRAINT ck_credit_requests_kind CHECK (kind IN ('MONEY', 'ITEM')),
  ADD CONSTRAINT ck_credit_requests_item CHECK ((kind = 'ITEM') = (item_description IS NOT NULL)),
  ADD CONSTRAINT ck_credit_requests_profile CHECK (profile IS NULL OR jsonb_typeof(profile) = 'object');

-- Lo que más se consulta: las solicitudes abiertas de un departamento y de un tipo.
CREATE INDEX ix_credit_requests_zone_kind ON credit_requests (department, kind, status, created_at);
