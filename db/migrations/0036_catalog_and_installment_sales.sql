-- 0036_catalog_and_installment_sales: catálogo de artículos y venta a plazos para casas comerciales (ADR 0015).
-- 1. `products`: los artículos del negocio con su precio. No es inventario: no lleva existencias ni costo.
-- 2. `installment_sales`: la venta a plazos que acompaña a un crédito (`loans`). El crédito es el plan de cuotas de siempre (mismo
--    motor, contrato, recibos y mora); aquí queda QUÉ se vendió, a qué precio, la prima y cuándo se entregó. Guarda el nombre y el
--    precio del artículo tal como se vendió, aunque después cambien en el catálogo.
--    Al entregar NO sale dinero de caja: el asiento es Dr Cartera (lo financiado) + Dr Caja o Bancos (la prima) / Cr Ventas a plazos
--    (4103, el precio). Los préstamos de dinero no cambian.
-- 3. El módulo `CATALOG` se puede encender o apagar como los demás (ADR 0013), y tener precio.
-- Todo es aditivo: ningún dato existente cambia.

CREATE TABLE products (
  id              uuid         PRIMARY KEY,
  organization_id uuid         NOT NULL REFERENCES organizations (id),
  name            varchar(120) NOT NULL,
  sku             varchar(40)  NULL,
  price_cents     bigint       NOT NULL,
  active          boolean      NOT NULL DEFAULT true,
  created_at      timestamptz  NOT NULL DEFAULT now(),
  updated_at      timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT uq_products_org_id UNIQUE (organization_id, id),
  CONSTRAINT ck_products_name CHECK (length(btrim(name)) BETWEEN 2 AND 120),
  CONSTRAINT ck_products_sku CHECK (sku IS NULL OR length(btrim(sku)) BETWEEN 1 AND 40),
  CONSTRAINT ck_products_price CHECK (price_cents > 0)
);
CREATE INDEX ix_products_org_name ON products (organization_id, active, name);
-- Un código interno no se repite dentro del mismo negocio (sin importar mayúsculas).
CREATE UNIQUE INDEX uq_products_org_sku ON products (organization_id, lower(sku)) WHERE sku IS NOT NULL;
CREATE TRIGGER trg_products_touch BEFORE UPDATE ON products
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE installment_sales (
  loan_id              uuid         PRIMARY KEY,
  organization_id      uuid         NOT NULL,
  product_id           uuid         NOT NULL,
  item_name            varchar(120) NOT NULL,
  price_cents          bigint       NOT NULL,
  down_payment_cents   bigint       NOT NULL,
  financed_cents       bigint       NOT NULL,
  delivered_on         date         NULL,
  down_payment_method  varchar(10)  NULL,
  created_at           timestamptz  NOT NULL DEFAULT now(),
  -- El crédito y el artículo tienen que ser del MISMO negocio (llaves compuestas, como en la migración 0009).
  CONSTRAINT fk_installment_sales_loan FOREIGN KEY (organization_id, loan_id) REFERENCES loans (organization_id, id),
  CONSTRAINT fk_installment_sales_product FOREIGN KEY (organization_id, product_id) REFERENCES products (organization_id, id),
  CONSTRAINT ck_installment_sales_price CHECK (price_cents > 0),
  CONSTRAINT ck_installment_sales_down_payment CHECK (down_payment_cents >= 0 AND down_payment_cents < price_cents),
  CONSTRAINT ck_installment_sales_amounts CHECK (financed_cents = price_cents - down_payment_cents),
  CONSTRAINT ck_installment_sales_method CHECK (down_payment_method IS NULL OR down_payment_method IN ('CASH', 'TRANSFER', 'DEPOSIT')),
  CONSTRAINT ck_installment_sales_delivery CHECK ((delivered_on IS NULL) = (down_payment_method IS NULL))
);
CREATE INDEX ix_installment_sales_org_product ON installment_sales (organization_id, product_id);

-- Misma regla de seguridad que el resto de las tablas: nadie entra directo; solo el servidor.
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
CREATE POLICY products_sin_acceso_directo ON products AS PERMISSIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
ALTER TABLE installment_sales ENABLE ROW LEVEL SECURITY;
CREATE POLICY installment_sales_sin_acceso_directo ON installment_sales AS PERMISSIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);

-- El módulo nuevo entra en las listas permitidas.
ALTER TABLE organizations DROP CONSTRAINT ck_organizations_disabled_modules;
ALTER TABLE organizations ADD CONSTRAINT ck_organizations_disabled_modules CHECK (
  disabled_modules <@ ARRAY['TEAM', 'ACCOUNTING', 'PRESCREENING', 'MARKETPLACE', 'CATALOG', 'BRANDING', 'API']::text[]
);
ALTER TABLE module_prices DROP CONSTRAINT ck_module_prices_module;
ALTER TABLE module_prices ADD CONSTRAINT ck_module_prices_module CHECK (
  module IN ('CORE', 'TEAM', 'ACCOUNTING', 'PRESCREENING', 'MARKETPLACE', 'CATALOG', 'BRANDING', 'API')
);

-- El catálogo es de quien vende artículos: los prestamistas y las empresas que prestan a su gente lo tienen apagado
-- (lo pueden pedir en «Mi sistema»). Las casas comerciales lo tienen encendido.
UPDATE organizations
   SET disabled_modules = array_append(disabled_modules, 'CATALOG')
 WHERE kind = 'LENDER'
   AND business_type <> 'COMMERCE'
   AND NOT ('CATALOG' = ANY (disabled_modules));
