-- 0037_payroll_deductions: planilla de deducciones para las empresas que prestan a sus colaboradores (ADR 0016).
-- 1. `borrowers.employee_code`: el código de empleado del colaborador, para que Recursos Humanos lo encuentre en su planilla.
--    Es opcional y no se repite dentro del mismo negocio (sin importar mayúsculas).
-- 2. `payroll_deductions`: cada crédito cobrado en una planilla. La llave es (negocio, día de pago, crédito): aplicar la misma
--    planilla dos veces no cobra dos veces. Cada fila apunta al pago que se registró (con su recibo y su asiento de siempre).
--    Es un historial: no se modifica ni se borra (como los pagos). Si un pago de planilla se revierte, el pago queda revertido y
--    esta fila sigue diciendo que se descontó en esa planilla.
-- 3. El módulo `PAYROLL` se puede encender o apagar como los demás (ADR 0013), y tener precio. Nace encendido solo para las
--    empresas que prestan a sus colaboradores.
-- Todo es aditivo: ningún dato existente cambia, salvo apagar el módulo nuevo para quien no es empresa.

ALTER TABLE borrowers ADD COLUMN employee_code varchar(30) NULL;
ALTER TABLE borrowers ADD CONSTRAINT ck_borrowers_employee_code CHECK (employee_code IS NULL OR length(btrim(employee_code)) BETWEEN 1 AND 30);
CREATE UNIQUE INDEX uq_borrowers_org_employee_code ON borrowers (organization_id, lower(employee_code)) WHERE employee_code IS NOT NULL;

-- Para que una deducción solo pueda apuntar a un pago del MISMO negocio (llave compuesta, como en la migración 0009).
ALTER TABLE payments ADD CONSTRAINT uq_payments_org_id UNIQUE (organization_id, id);

CREATE TABLE payroll_deductions (
  organization_id uuid        NOT NULL,
  pay_date        date        NOT NULL,
  loan_id         uuid        NOT NULL,
  payment_id      uuid        NOT NULL,
  -- Lo que se descontó y a qué fue: cuotas, capital, interés y mora (lo mismo que reparte el pago).
  installment_numbers integer[] NOT NULL,
  principal_cents bigint      NOT NULL,
  interest_cents  bigint      NOT NULL,
  late_fee_cents  bigint      NOT NULL,
  amount_cents    bigint      NOT NULL,
  applied_by      uuid        NOT NULL REFERENCES users (id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pk_payroll_deductions PRIMARY KEY (organization_id, pay_date, loan_id),
  CONSTRAINT uq_payroll_deductions_payment UNIQUE (payment_id),
  CONSTRAINT fk_payroll_deductions_loan FOREIGN KEY (organization_id, loan_id) REFERENCES loans (organization_id, id),
  CONSTRAINT fk_payroll_deductions_payment FOREIGN KEY (organization_id, payment_id) REFERENCES payments (organization_id, id),
  CONSTRAINT ck_payroll_deductions_amount CHECK (
    amount_cents > 0 AND principal_cents >= 0 AND interest_cents >= 0 AND late_fee_cents >= 0
    AND amount_cents = principal_cents + interest_cents + late_fee_cents
  ),
  CONSTRAINT ck_payroll_deductions_installments CHECK (cardinality(installment_numbers) BETWEEN 1 AND 360)
);
CREATE INDEX ix_payroll_deductions_org_date ON payroll_deductions (organization_id, pay_date DESC);
CREATE TRIGGER trg_payroll_deductions_immutable BEFORE UPDATE OR DELETE ON payroll_deductions
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();

-- Misma regla de seguridad que el resto de las tablas: nadie entra directo; solo el servidor.
ALTER TABLE payroll_deductions ENABLE ROW LEVEL SECURITY;
CREATE POLICY payroll_deductions_sin_acceso_directo ON payroll_deductions AS PERMISSIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);

-- El módulo nuevo entra en las listas permitidas.
ALTER TABLE organizations DROP CONSTRAINT ck_organizations_disabled_modules;
ALTER TABLE organizations ADD CONSTRAINT ck_organizations_disabled_modules CHECK (
  disabled_modules <@ ARRAY['TEAM', 'ACCOUNTING', 'PRESCREENING', 'MARKETPLACE', 'CATALOG', 'PAYROLL', 'BRANDING', 'API']::text[]
);
ALTER TABLE module_prices DROP CONSTRAINT ck_module_prices_module;
ALTER TABLE module_prices ADD CONSTRAINT ck_module_prices_module CHECK (
  module IN ('CORE', 'TEAM', 'ACCOUNTING', 'PRESCREENING', 'MARKETPLACE', 'CATALOG', 'PAYROLL', 'BRANDING', 'API')
);

-- La planilla es de quien presta a sus colaboradores: los prestamistas y las casas comerciales la tienen apagada (la pueden pedir
-- en «Mi sistema»). Las empresas la tienen encendida.
UPDATE organizations
   SET disabled_modules = array_append(disabled_modules, 'PAYROLL')
 WHERE kind = 'LENDER'
   AND business_type <> 'EMPLOYER'
   AND NOT ('PAYROLL' = ANY (disabled_modules));
