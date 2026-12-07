-- 0032_api_keys: claves de API para que otros sistemas (un programa de contabilidad, una hoja que se actualiza sola) lean los datos del
-- prestamista. De solo lectura.
-- La clave se muestra UNA sola vez, al crearla. Aquí solo se guarda su resumen SHA-256 (key_hash): como la contraseña, nadie puede
-- recuperar la clave original, ni siquiera quien administra la base de datos. Una clave es larga y aleatoria (más de 190 bits), por eso basta
-- un resumen rápido; el prefijo (key_prefix) solo sirve para que el dueño reconozca cuál es cuál en la lista.
CREATE TABLE api_keys (
  id              uuid          PRIMARY KEY,
  organization_id uuid          NOT NULL REFERENCES organizations (id),
  name            varchar(60)   NOT NULL,
  key_prefix      varchar(16)   NOT NULL,
  key_hash        char(64)      NOT NULL,
  created_by      uuid          NOT NULL REFERENCES users (id),
  created_at      timestamptz   NOT NULL DEFAULT now(),
  last_used_at    timestamptz   NULL,
  revoked_at      timestamptz   NULL,
  revoked_by      uuid          NULL REFERENCES users (id),
  CONSTRAINT uq_api_keys_hash UNIQUE (key_hash),
  CONSTRAINT ck_api_keys_hash CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT ck_api_keys_name CHECK (length(btrim(name)) >= 2),
  CONSTRAINT ck_api_keys_revocation CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
);
CREATE INDEX ix_api_keys_organization ON api_keys (organization_id, created_at DESC);

-- Misma regla de seguridad que el resto de las tablas (ver 0005 y 0019): nadie entra directo; solo el servidor.
ALTER TABLE api_keys ENABLE ROW LEVEL SECURITY;
CREATE POLICY api_keys_sin_acceso_directo ON api_keys AS PERMISSIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
