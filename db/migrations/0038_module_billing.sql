-- 0038_module_billing: factura de la suscripción por módulo (ADR 0017).
-- 1) `organizations.billing_model`: cómo se cobra a cada negocio. PLAN = el precio de su plan (como hasta ahora, y por omisión,
--    así ningún negocio existente cambia). MODULES = el núcleo más los módulos que tenga encendidos («Arma tu sistema»).
-- 2) `subscription_invoices.billing_model` y `lines`: la factura guarda cómo se calculó y, si fue por módulos, el detalle con los
--    precios de ese momento. Cambiar un precio después no altera las facturas ya emitidas.
-- Solo agrega columnas con valor por omisión: se puede aplicar antes de desplegar el código nuevo.

ALTER TABLE organizations
  ADD COLUMN billing_model varchar(10) NOT NULL DEFAULT 'PLAN',
  ADD CONSTRAINT ck_organizations_billing_model CHECK (billing_model IN ('PLAN', 'MODULES'));

ALTER TABLE subscription_invoices
  ADD COLUMN billing_model varchar(10) NOT NULL DEFAULT 'PLAN',
  ADD COLUMN lines jsonb NULL,
  ADD CONSTRAINT ck_subscription_invoices_billing_model CHECK (billing_model IN ('PLAN', 'MODULES')),
  -- Una factura por módulos trae su detalle (una lista); una por plan, no.
  ADD CONSTRAINT ck_subscription_invoices_lines CHECK (
    (billing_model = 'MODULES' AND lines IS NOT NULL AND jsonb_typeof(lines) = 'array')
    OR (billing_model = 'PLAN' AND lines IS NULL)
  );
