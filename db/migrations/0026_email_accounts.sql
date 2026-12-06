-- 0026_email_accounts: correo de cada cuenta, recuperar la contraseña por correo y avisos por correo.
-- 1) users.email_verified_at: el correo se comprobó (con un código o al restablecer la contraseña desde un enlace).
--    Solo a correos comprobados se envían avisos.
-- 2) users.email_notifications: la persona puede apagar los avisos por correo (la campana sigue igual).
-- 3) password_reset_tokens: enlaces de un solo uso para elegir una contraseña nueva. Se guarda solo el resumen (hash) del
--    enlace, nunca el enlace mismo; vence a los 30 minutos.
-- 4) email_verification_codes: código de 6 dígitos para comprobar un correo. Se guarda su resumen; vence a los 15 minutos y
--    admite pocos intentos.
-- Si no hay proveedor de correo configurado, estas tablas quedan vacías y el sistema funciona igual que antes.

ALTER TABLE users ADD COLUMN email_verified_at timestamptz NULL;
ALTER TABLE users ADD COLUMN email_notifications boolean NOT NULL DEFAULT true;

CREATE TABLE password_reset_tokens (
  id          uuid          PRIMARY KEY,
  user_id     uuid          NOT NULL REFERENCES users (id),
  token_hash  char(64)      NOT NULL,
  expires_at  timestamptz   NOT NULL,
  used_at     timestamptz   NULL,
  created_at  timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT uq_password_reset_tokens_hash UNIQUE (token_hash),
  CONSTRAINT ck_password_reset_tokens_expiry CHECK (expires_at > created_at)
);
CREATE INDEX ix_password_reset_tokens_user ON password_reset_tokens (user_id) WHERE used_at IS NULL;

CREATE TABLE email_verification_codes (
  id          uuid          PRIMARY KEY,
  user_id     uuid          NOT NULL REFERENCES users (id),
  email       varchar(190)  NOT NULL,
  code_hash   char(64)      NOT NULL,
  attempts    integer       NOT NULL DEFAULT 0,
  expires_at  timestamptz   NOT NULL,
  used_at     timestamptz   NULL,
  created_at  timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT ck_email_verification_codes_attempts CHECK (attempts >= 0),
  CONSTRAINT ck_email_verification_codes_expiry CHECK (expires_at > created_at)
);
-- Una persona tiene a lo sumo un código pendiente: pedir otro reemplaza al anterior.
CREATE UNIQUE INDEX uq_email_verification_codes_pending ON email_verification_codes (user_id) WHERE used_at IS NULL;

-- Misma regla de seguridad que el resto de las tablas (ver 0005 y 0019): nadie entra directo; solo el servidor.
ALTER TABLE password_reset_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_verification_codes ENABLE ROW LEVEL SECURITY;
CREATE POLICY password_reset_tokens_sin_acceso_directo ON password_reset_tokens AS PERMISSIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
CREATE POLICY email_verification_codes_sin_acceso_directo ON email_verification_codes AS PERMISSIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
