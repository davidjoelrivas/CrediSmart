-- 0039_inventory_and_cost: existencias y costo de lo vendido para las casas comerciales (ADR 0018).
-- 1. `products` gana tres datos opcionales: si el negocio lleva existencias de ese artículo (`track_stock`), cuántas hay
--    (`stock_units`, nunca negativas) y lo que le cuesta (`cost_cents`, null = no lo sabe).
-- 2. `stock_movements`: el historial de cada entrada, salida y ajuste. Es inmutable (se corrige con otro movimiento, como los pagos);
--    `products.stock_units` es la suma de ese historial.
-- 3. `installment_sales` guarda, al entregar, el costo con el que salió el artículo y si se descontó de las existencias, para que el
--    margen de una venta no cambie aunque después cambie el costo del artículo.
-- Todo es aditivo: ningún artículo ni venta existente cambia (nadie lleva existencias hasta que lo pide).

ALTER TABLE products
  ADD COLUMN track_stock boolean NOT NULL DEFAULT false,
  ADD COLUMN stock_units integer NOT NULL DEFAULT 0,
  ADD COLUMN cost_cents  bigint  NULL,
  ADD CONSTRAINT ck_products_stock CHECK (stock_units >= 0),
  ADD CONSTRAINT ck_products_cost CHECK (cost_cents IS NULL OR cost_cents >= 0);

ALTER TABLE installment_sales
  ADD COLUMN cost_cents       bigint  NULL,
  ADD COLUMN stock_discounted boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT ck_installment_sales_cost CHECK (cost_cents IS NULL OR cost_cents >= 0),
  -- Solo una venta entregada pudo descontar existencias o fijar un costo.
  ADD CONSTRAINT ck_installment_sales_inventory_delivered CHECK (delivered_on IS NOT NULL OR (cost_cents IS NULL AND NOT stock_discounted));

CREATE TABLE stock_movements (
  id              uuid         PRIMARY KEY,
  organization_id uuid         NOT NULL,
  product_id      uuid         NOT NULL,
  kind            varchar(10)  NOT NULL,
  units           integer      NOT NULL,
  loan_id         uuid         NULL,
  note            varchar(200) NULL,
  actor_id        uuid         NULL,
  occurred_on     date         NOT NULL,
  created_at      timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT fk_stock_movements_product FOREIGN KEY (organization_id, product_id) REFERENCES products (organization_id, id),
  CONSTRAINT fk_stock_movements_loan FOREIGN KEY (organization_id, loan_id) REFERENCES loans (organization_id, id),
  CONSTRAINT ck_stock_movements_kind CHECK (kind IN ('RECEIPT', 'SALE', 'ADJUSTMENT')),
  -- Una entrada suma, una venta resta y un ajuste puede ser de cualquier signo, pero no cero.
  CONSTRAINT ck_stock_movements_units CHECK (
    (kind = 'RECEIPT' AND units > 0) OR (kind = 'SALE' AND units < 0) OR (kind = 'ADJUSTMENT' AND units <> 0)
  ),
  -- Una venta nombra su crédito; lo demás no.
  CONSTRAINT ck_stock_movements_loan CHECK ((kind = 'SALE') = (loan_id IS NOT NULL)),
  -- Un ajuste siempre dice por qué.
  CONSTRAINT ck_stock_movements_note CHECK (kind <> 'ADJUSTMENT' OR (note IS NOT NULL AND length(btrim(note)) >= 3)),
  -- Un crédito descuenta su artículo una sola vez.
  CONSTRAINT uq_stock_movements_sale UNIQUE (organization_id, loan_id)
);
CREATE INDEX ix_stock_movements_product ON stock_movements (organization_id, product_id, created_at DESC);
CREATE TRIGGER trg_stock_movements_immutable BEFORE UPDATE OR DELETE ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();

-- Misma regla de seguridad que el resto de las tablas: nadie entra directo; solo el servidor.
ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY;
CREATE POLICY stock_movements_sin_acceso_directo ON stock_movements AS PERMISSIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
