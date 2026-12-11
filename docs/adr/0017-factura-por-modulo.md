# ADR 0017: Factura de la suscripción por módulo

- **Estado:** aceptado (2026-12-11)
- **Decisores:** David (dueño técnico), con el análisis de la IA
- **Contexto de negocio:** desde la ADR 0013 cada negocio arma su sistema con un núcleo y módulos, cada uno con su precio, y «Arma tu sistema» suma el total. Pero la factura mensual seguía saliendo **por plan**, así que el precio que se le mostraba al negocio no era el que se le cobraba. Esta decisión cierra esa diferencia.

## Contexto

- Los planes (`PRUEBA`, `BASICO`, `PROFESIONAL`, `EMPRESARIAL`) fijan **límites** (préstamos abiertos y usuarios) y un precio de paquete.
- Los módulos (`TEAM`, `ACCOUNTING`, … `API`) fijan **qué funciones tiene** el negocio, y el núcleo (`CORE`) siempre va. Ambos tienen precio en `module_prices`.
- Hay negocios para los que conviene un paquete y otros para los que conviene pagar solo lo que usan. Esa decisión es de la plataforma, caso por caso, y no debe obligar a cambiar el plan (los límites no cambian).

## Decisión

1. **Cada negocio tiene un modo de cobro** (`organizations.billing_model`, migración 0038): `PLAN` (por omisión, igual que hasta hoy) o `MODULES` (núcleo más los módulos que tenga encendidos). La plataforma lo cambia (`PUT /platform/organizations/:id/billing-model`) y queda en la bitácora con el valor anterior y el nuevo.
2. **El cálculo es dominio puro** (`moduleSubscription` en `packages/domain/src/subscription.ts`): el núcleo va siempre y primero; cada módulo encendido suma su precio; si **alguna parte no tiene precio, no se factura** y se informa cuáles faltan. Una propiedad de fast-check comprueba que el total es la suma de las líneas y que el orden en que se enciendan los módulos no cambia nada.
3. **Una factura guarda su detalle** (`subscription_invoices.lines`, jsonb): la fotografía de cada línea (clave, nombre y centavos) del mes en que se emitió. Cambiar un precio o apagar un módulo después **no cambia facturas ya emitidas**. Un `CHECK` de la base exige que una factura por módulos lleve su detalle y que una por plan no lo lleve.
4. **Para facturar por módulos se necesita un plan** (el límite de uso sale del plan). Un piloto sin plan sigue sin facturarse, igual que antes.
5. **Emitir facturas** cuenta aparte a los negocios por módulos a los que les falta el precio de una parte (`unpriced`) y se lo dice a la plataforma, en lugar de callarlo como «sin facturar».
6. **El prestamista ve lo que paga:** «Mi suscripción» muestra su cobro mensual calculado con los precios de hoy y, si es por módulos, línea por línea. Cada factura emitida muestra su propio detalle.
7. **Sin cambios para lo que ya existe:** todos los negocios nacen y quedan en `PLAN`, así que ninguna factura existente ni futura cambia hasta que la plataforma lo decida.

## Consecuencias

- **A favor:** lo que «Arma tu sistema» promete es lo que se factura; la plataforma puede ofrecer paquete o a la medida sin tocar los límites; las facturas viejas son un registro que no se reescribe.
- **Limitaciones conocidas** (no se prometen):
  - No hay cobro automático con tarjeta: la suscripción se paga por transferencia y la plataforma la confirma, como antes.
  - No se prorratea: la factura del mes usa los módulos encendidos **el día en que se emite**.
  - Los precios por módulo son de la plataforma, iguales para todos: no hay descuentos por negocio.
- **Alternativa descartada:** reemplazar los planes por módulos. Los planes siguen siendo la forma de poner límites de uso; mezclar los dos conceptos obligaría a rehacer los límites.
