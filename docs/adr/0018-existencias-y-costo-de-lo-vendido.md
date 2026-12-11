# ADR 0018: Existencias y costo de lo vendido para casas comerciales

- **Estado:** aceptado (2026-12-11)
- **Decisores:** David (dueño técnico), con el análisis de la IA
- **Contexto de negocio:** la ADR 0015 dejó el catálogo y la venta a plazos «sin inventario ni costo de lo vendido», y lo dijo como limitación. Una casa comercial real necesita saber dos cosas: si tiene el artículo antes de venderlo y cuánto gana con lo que entrega.

## Contexto

- El catálogo guardaba nombre, código y precio. Se podía vender un artículo que ya no había, y la «utilidad» era el precio de venta, no la ganancia.
- No todos los negocios llevan control de bodega: algunos solo quieren vender y otros ya lo llevan en otro sistema. Obligar a todos sería un cambio de hábito que no pidieron.
- Las existencias tienen una condición dura que el dinero también tiene: nunca pueden ser negativas, ni siquiera si dos personas entregan al mismo tiempo.

## Decisión

1. **Es opcional por artículo** (migración 0039): `products.track_stock` (por omisión `false`), `stock_units` y `cost_cents` (null = no se sabe). Un artículo sin control de existencias se vende sin límite, igual que antes. Nada existente cambia.
2. **Sin existencias no se vende.** Si el artículo lleva control, se puede registrar una venta solo si hay unidades **disponibles**: lo que hay en bodega menos las ventas ya registradas que todavía no se entregan (`availableUnits`, dominio puro). Así una venta pendiente aparta su unidad y no se venden dos refrigeradoras de una sola.
3. **Entregar descuenta una unidad**, en la misma transacción que activa el crédito y asienta la venta. La resta es un solo `UPDATE … WHERE stock_units + cambio >= 0`: la base evalúa la condición bajo el bloqueo de la fila, así que dos entregas simultáneas de la última unidad no pasan de cero (una prueba de integración lo comprueba) y la que pierde recibe un 409 sin dejar nada a medias. `CHECK (stock_units >= 0)` es la última defensa.
4. **Entradas y ajustes a mano** (`POST /catalog/products/:id/stock`): una **entrada** suma; un **ajuste** suma o resta y **exige un motivo**. Las salidas por venta las hace solo el sistema al entregar. Solo el dueño (`catalog:manage`).
5. **Historial inmutable** (`stock_movements`): cada entrada, ajuste y venta queda con quién, cuándo y, si es una venta, el crédito que la causó. No se modifica ni se borra (el mismo trigger que los pagos); un error se corrige con otro movimiento. `products.stock_units` es la suma de ese historial. Un crédito descuenta su artículo una sola vez (`UNIQUE (organización, crédito)`). Todo movimiento de existencias queda además en la bitácora general (`STOCK_MOVED`).
6. **El costo de una venta es el de ese día.** Al entregar, la venta guarda el costo que tenía el artículo (`installment_sales.cost_cents`). Cambiar el costo después no altera el margen de lo ya entregado, igual que cambiar el precio no altera una venta hecha.
7. **Reporte de costo y margen** (`GET /catalog/report`, dominio puro `summarizeMargin`): por artículo, unidades entregadas, ingresos, costo, ganancia, margen y valor de la bodega al costo. **El margen solo cuenta lo que tiene costo conocido.** Una unidad vendida sin costo no se trata como costo cero (inflaría la ganancia): se informa aparte como «sin costo». Una propiedad de fast-check cubre las sumas.
8. **Ejemplo:** `db:mercado` da costo y existencias a la casa comercial de ejemplo (una unidad con 12 en bodega por artículo) y deja el celular sin costo a propósito, para mostrar cómo se informa.

## Consecuencias

- **A favor:** la casa comercial no vende lo que no tiene, sabe cuánto gana y cuánto vale su bodega, con un historial que no se reescribe. Lo que no quiera controlar, no lo controla.
- **Limitaciones conocidas** (no se prometen):
  - **No hay asiento contable de inventario ni de costo de ventas.** El costo y el margen son un **reporte**; el balance no tiene la cuenta de inventario ni se registran compras a proveedores. La contabilidad de la venta sigue como en la ADR 0015.
  - **El margen es sobre el precio de venta de lo entregado**, no sobre lo ya cobrado en cuotas (la venta es a plazos).
  - Una unidad por venta (cada crédito es un artículo), sin lotes, series ni varias bodegas.
  - Sin costo promedio ni método PEPS: el costo es el último que el negocio escribió en el artículo.
  - Sin factura fiscal.
- **Alternativa descartada:** descontar las existencias al registrar la venta y no al entregar. Un cliente que nunca firma dejaría la bodega vacía sin que el artículo haya salido; por eso la venta pendiente solo **aparta** la unidad y la entrega la descuenta.
