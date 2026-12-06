-- 0027_two_factor: verificación en dos pasos (app autenticadora, TOTP).
-- 1) two_factor_secrets: el secreto de la app autenticadora de cada cuenta, CIFRADO (AES-256-GCM, la misma llave de campos que
--    cifra el DNI). Mientras confirmed_at es NULL la persona está configurándola y todavía no se le exige. last_step guarda el
--    último periodo de 30 segundos aceptado: un mismo código no sirve dos veces.
-- 2) two_factor_backup_codes: códigos de respaldo de un solo uso para quien pierde el teléfono. Solo se guarda su resumen (hash).
-- 3) login_challenges: el «reto» que se crea al escribir bien la contraseña cuando la cuenta tiene dos pasos. La sesión no
--    existe hasta que se resuelve el reto (vence a los 5 minutos y admite pocos intentos). Solo se guarda el resumen del reto.
-- Una cuenta sin dos pasos sigue entrando como siempre: estas tablas solo se usan cuando la persona (o la plataforma) la activa.

CREATE TABLE two_factor_secrets (
  user_id           uuid          PRIMARY KEY REFERENCES users (id),
  secret_encrypted  bytea         NOT NULL,
  confirmed_at      timestamptz   NULL,
  last_step         bigint        NULL,
  created_at        timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT ck_two_factor_secrets_step CHECK (last_step IS NULL OR last_step >= 0)
);

CREATE TABLE two_factor_backup_codes (
  id          uuid          PRIMARY KEY,
  user_id     uuid          NOT NULL REFERENCES users (id),
  code_hash   char(64)      NOT NULL,
  used_at     timestamptz   NULL,
  created_at  timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT uq_two_factor_backup_codes_hash UNIQUE (user_id, code_hash)
);
CREATE INDEX ix_two_factor_backup_codes_user ON two_factor_backup_codes (user_id) WHERE used_at IS NULL;

CREATE TABLE login_challenges (
  id          uuid          PRIMARY KEY,
  user_id     uuid          NOT NULL REFERENCES users (id),
  token_hash  char(64)      NOT NULL,
  attempts    integer       NOT NULL DEFAULT 0,
  expires_at  timestamptz   NOT NULL,
  used_at     timestamptz   NULL,
  created_at  timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT uq_login_challenges_hash UNIQUE (token_hash),
  CONSTRAINT ck_login_challenges_attempts CHECK (attempts >= 0),
  CONSTRAINT ck_login_challenges_expiry CHECK (expires_at > created_at)
);
CREATE INDEX ix_login_challenges_user ON login_challenges (user_id) WHERE used_at IS NULL;

-- Misma regla de seguridad que el resto de las tablas (ver 0005 y 0019): nadie entra directo; solo el servidor.
ALTER TABLE two_factor_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE two_factor_backup_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE login_challenges ENABLE ROW LEVEL SECURITY;
CREATE POLICY two_factor_secrets_sin_acceso_directo ON two_factor_secrets AS PERMISSIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
CREATE POLICY two_factor_backup_codes_sin_acceso_directo ON two_factor_backup_codes AS PERMISSIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
CREATE POLICY login_challenges_sin_acceso_directo ON login_challenges AS PERMISSIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
