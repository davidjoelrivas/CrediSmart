-- 0017_organization_settings: datos del prestamista y valores iniciales de sus préstamos.
-- Los datos legales (RTN, permiso municipal, dirección y teléfono) salen impresos en el contrato y en los recibos.
-- Los valores iniciales (tasa, cuotas, mora…) solo adelantan lo que se escribe al crear un préstamo: cada préstamo
-- sigue teniendo sus propias condiciones y nada cambia en los que ya existen.
-- El tope legal de la tasa ya existía (legal_apr_cap_bp); ahora el dueño lo puede cambiar desde la pantalla.

ALTER TABLE organizations
  ADD COLUMN rtn           varchar(20)  NULL,
  ADD COLUMN permit_number varchar(60)  NULL,
  ADD COLUMN address       varchar(300) NULL,
  ADD COLUMN phone         varchar(30)  NULL,
  ADD COLUMN loan_defaults jsonb        NULL,
  ADD CONSTRAINT ck_organizations_loan_defaults CHECK (loan_defaults IS NULL OR jsonb_typeof(loan_defaults) = 'object');
