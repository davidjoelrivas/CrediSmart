-- 0018: límites de exposición/liquidez del negocio y ubicación opcional al cobrar.
-- Solo agrega columnas opcionales: la versión anterior de la aplicación sigue funcionando mientras se aplica.

-- Límites que el dueño configura para recibir alertas en el tablero:
--   { "maxConcentrationBp": 3000, "minLiquidityDays": 7 }  (cualquiera de los dos puede faltar)
ALTER TABLE organizations ADD COLUMN risk_limits jsonb NULL;

-- Ubicación de quien cobró, solo si esa persona aceptó compartirla en ese cobro. Los pagos son inmutables
-- (la base rechaza UPDATE y DELETE), así que la ubicación se guarda al crear el pago y ya no cambia.
ALTER TABLE payments ADD COLUMN latitude numeric(9, 6) NULL;
ALTER TABLE payments ADD COLUMN longitude numeric(9, 6) NULL;
ALTER TABLE payments ADD COLUMN location_accuracy_m integer NULL;

ALTER TABLE payments ADD CONSTRAINT ck_payments_location_complete
  CHECK ((latitude IS NULL AND longitude IS NULL AND location_accuracy_m IS NULL)
      OR (latitude IS NOT NULL AND longitude IS NOT NULL));
ALTER TABLE payments ADD CONSTRAINT ck_payments_latitude CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90);
ALTER TABLE payments ADD CONSTRAINT ck_payments_longitude CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180);
ALTER TABLE payments ADD CONSTRAINT ck_payments_accuracy CHECK (location_accuracy_m IS NULL OR location_accuracy_m BETWEEN 0 AND 100000);
