# ADR 0015: Catálogo y venta a plazos para casas comerciales

- **Estado:** aceptado (2026-12-10)
- **Decisores:** David (dueño técnico), con el análisis de la IA
- **Contexto de negocio:** feria InnovaCode del 12 de diciembre de 2026, bloque B6 del plan de 24 horas (`docs/investigacion/PLAN-24H-PLATAFORMA-DE-CREDITO.md`). Desde la ADR 0013 una casa comercial puede usar CrediSmart, y desde la ADR 0014 le llegan solicitudes de artículos. Faltaba poder registrar lo que vende y venderlo a plazos.

## Contexto

- Una casa comercial (electrodomésticos, motos, celulares) no presta dinero: entrega un artículo y cobra el precio en cuotas, casi siempre con una **prima** (pago inicial) y muchas veces **sin interés**.
- Usar el préstamo de dinero tal cual tiene dos problemas:
  - **Contabilidad equivocada:** «desembolsar» saca efectivo de caja, y en una venta no sale dinero.
  - **Capital mal medido:** el control de capital frenaría una venta por «falta de caja», cuando vender no usa caja.
- El motor de cuotas, el contrato, los recibos, la mora, la cobranza y el portal ya resuelven el cobro. Duplicarlos sería deuda.

## Decisión

1. **Una venta a plazos es un crédito más, con un acompañante** (migración 0036):
   - **`products`:** el catálogo de cada negocio, con nombre, código opcional (único por negocio sin importar mayúsculas), precio en centavos y si está activo.
   - **`installment_sales`:** una fila por crédito (`loan_id` es la llave). Guarda el artículo y el precio **con el que se vendió** (cambiar el precio del catálogo no toca ventas hechas), la prima, lo financiado, la fecha de entrega y cómo se cobró la prima.
   - El crédito (`loans`) no cambia: usa el mismo plan de cuotas, contrato, recibos, mora, cobranza, portal y red de confianza.
2. **Reglas en el dominio** (`packages/domain/src/installment-sale.ts`):
   - Financiado = precio − prima.
   - Precio > 0 y prima ≥ 0.
   - Si la prima cubre todo el precio, se rechaza: «eso es una venta de contado, no a plazos».
   - La base repite las reglas con `CHECK` (`financed = price − down`, `down < price`, y fecha de entrega y forma de cobro van juntas).
3. **Vender** (`POST /catalog/sales`):
   - Crea el crédito por lo financiado con la misma aprobación de siempre (tope legal y TEA con confirmación y motivo, límite del plan, auditoría `LOAN_APPROVED` con `sale: true`).
   - Queda pendiente de entrega. **No exige capital disponible**, porque no sale dinero.
   - La tasa por omisión en la pantalla es 0 %.
4. **Entregar el artículo** (`POST /loans/:id/deliver`, en lugar de «Desembolsar»):
   - Activa el crédito y registra el asiento de la venta: **Dr Cartera (lo financiado) + Dr Caja o Bancos (la prima, si hay) / Cr 4103 Ventas a plazos (el precio)**.
   - Cuadra siempre (el trigger de la base lo garantiza), y el estado de resultados muestra la línea «Ventas a plazos».
   - **Desembolsar una venta responde 409**, porque sacaría dinero que nunca salió. **Entregar un préstamo de dinero responde 404.**
5. **Capital:** lo comprometido en créditos aprobados sin entregar **no cuenta las ventas por entregar**. Una venta no le quita capacidad de préstamo al negocio.
6. **Contrato:** el PDF de una venta se titula «Contrato de venta a plazos».
   - Trae una cláusula con el artículo, el precio y la prima.
   - Dice «no devenga interés (0 %)» cuando la tasa es 0.
   - El pagaré es por el **saldo financiado**.
7. **Módulo `CATALOG`** (ADR 0013): permisos `catalog:read` y `catalog:manage`, precio sugerido US$ 8 al mes.
   - Lo tienen encendido las casas comerciales.
   - Los prestamistas y las empresas nacen con él **apagado**, para que no les aparezca en el menú (`defaultDisabledModules`). La migración lo apaga en los negocios no comerciales que ya existían, y la plataforma lo enciende si alguien lo pide.
8. **Ejemplo:** `db:mercado` da a Comercial La Económica:
   - un catálogo de 5 artículos
   - 7 ventas pagadas completas (su historial para el ranking)
   - una venta entregada a mitad de pago y otra por entregar
   - Si la casa comercial ya estaba cargada sin catálogo, el comando le agrega solo eso.

## Consecuencias

- **A favor:**
  - Una casa comercial opera de punta a punta con el mismo rigor que un prestamista: plan, contrato, recibos, mora, contabilidad que cuadra e historial.
  - Cero duplicación del motor financiero.
- **Limitaciones conocidas** (no se prometen):
  - **Sin inventario en esta decisión:** las existencias, el costo y el margen llegaron después, en la ADR 0018 (opcionales por artículo). Todavía no hay asiento contable de inventario.
  - **La prima no lleva recibo propio:** queda en el asiento y en la bitácora.
  - **No hay devolución ni recuperación del artículo.** Si el cliente deja de pagar, se castiga el crédito con su motivo, igual que un préstamo.
  - **El contrato no es una factura fiscal (SAR).** Su texto es un borrador que debe revisar un abogado, igual que el del préstamo.
  - **El interés se reconoce al cobrarlo**, igual que en los préstamos (ADR 0008 planificada: base efectivo).
- **Alternativa descartada:** un tipo de crédito nuevo dentro de `loans` con su propio ciclo de vida. Tocaba el corazón probado del sistema dos días antes de la feria; la tabla acompañante logra lo mismo sin riesgo para los préstamos existentes.
