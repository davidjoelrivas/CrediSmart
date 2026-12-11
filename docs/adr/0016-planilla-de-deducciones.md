# ADR 0016: Planilla de deducciones para empresas que prestan a sus colaboradores

- **Estado:** aceptado (2026-12-11)
- **Decisores:** David (dueño técnico), con el análisis de la IA
- **Contexto de negocio:** bloque B7 del plan de 24 horas (`docs/investigacion/PLAN-24H-PLATAFORMA-DE-CREDITO.md`). Desde la ADR 0013 una empresa puede usar CrediSmart con sus palabras («Colaboradores», «Créditos»). Le faltaba lo que la distingue: cobrar las cuotas descontándolas del salario.

## Contexto

- Una empresa (o una cooperativa de empleados) presta a sus colaboradores y cobra **por planilla**: en cada día de pago, Recursos Humanos descuenta la cuota del salario.
- Hoy eso se hace a mano: alguien revisa qué cuota vence, arma la lista para Recursos Humanos y después registra los pagos uno por uno. Con 50 colaboradores son 50 pagos, y es fácil cobrar dos veces o dejar a alguien fuera.
- El sistema ya tiene lo difícil: el plan de cuotas, el reparto mora → interés → capital, el recibo con QR, el asiento contable y la bitácora (`RegisterPayment`). No hay que duplicarlo.

## Decisión

1. **Código de empleado** (migración 0037): `borrowers.employee_code`, opcional, hasta 30 caracteres (letras, números, espacios y `. _ / -`).
   - No se repite dentro del mismo negocio, sin importar mayúsculas. La regla la cumple el caso de uso (mensaje claro, 409) y la repite un índice único de la base.
   - Se escribe al registrar o editar al colaborador, solo en negocios que usan la planilla.
2. **Qué se descuenta** (dominio puro, `packages/domain/src/payroll.ts`): en una fecha de pago, **todo lo pendiente de las cuotas que vencen ese día o antes** (mora, interés y capital).
   - Una cuota que vence después no se toca, aunque falte poco: la planilla cobra lo vencido y no adelanta.
   - Lo ya pagado (completo o en parte) no se vuelve a descontar.
   - Una propiedad de fast-check comprueba que lo descontado es la suma de lo pendiente vencido y que, al cobrarlo con el reparto de siempre, esas cuotas quedan en cero y las demás no cambian.
3. **Ver la planilla** (`GET /payroll?payDate=`): una línea por crédito, con código de empleado, colaborador, cuotas, desglose y si ya se aplicó (con el folio de su recibo). Va ordenada por código de empleado, como la lee Recursos Humanos. Se puede ver una fecha futura, para enviarla antes.
4. **Archivo para Recursos Humanos** (`GET /payroll/deductions.csv?payDate=`): el mismo contenido en CSV (UTF-8 con BOM para Excel), con su fila de total.
   - Usa la misma protección contra inyección de fórmulas que la exportación de datos: una celda que empieza con `= + - @` lleva un apóstrofo delante.
5. **Aplicar la planilla** (`POST /payroll/apply {payDate}`):
   - Por cada crédito activo con algo vencido, registra **un pago con el mismo caso de uso de siempre** (`RegisterPayment.registerWithin`).
   - Cada pago lleva su reparto, su recibo con QR, su asiento y su bitácora. Va **en Bancos** (método `TRANSFER`), porque es dinero que la empresa retiene del salario, no efectivo en mano.
   - La referencia del pago es «Planilla AAAA-MM-DD» y su fecha es el día de pago.
   - Además anota la deducción en **`payroll_deductions`**: negocio, fecha, crédito, pago, cuotas y desglose.
   - Se aplica solo el día de pago o después, nunca antes.
6. **Todo o nada.** Toda la planilla va en **una sola transacción**: si un pago falla, no queda ninguno.
   - Para eso, `RegisterPayment` se partió en `execute` (abre su transacción, como antes) y `registerWithin` (trabaja dentro de una ya abierta), igual que `ApproveLoan.approveWithin` en la venta a plazos.
7. **Idempotente y segura ante dos personas a la vez.** La llave de `payroll_deductions` es **(negocio, fecha de pago, crédito)**: aplicar otra vez la misma planilla no cobra dos veces y solo aplica lo que faltó.
   - Cada crédito se lee bloqueado (`FOR UPDATE`) antes de mirar si ya se descontó, y en orden fijo por código. Así, si dos personas aplican a la vez, la segunda espera y luego ve lo que la primera anotó. Una prueba de integración lo comprueba con dos aplicaciones simultáneas.
   - Cada pago lleva además la clave de idempotencia `payroll:{fecha}:{crédito}`.
8. **La deducción es un historial.** `payroll_deductions` no se modifica ni se borra: tiene el mismo trigger que los pagos y RLS con una política que niega el acceso directo.
   - Su monto debe ser igual a su desglose (`CHECK`).
   - Una deducción solo puede apuntar a un pago y a un crédito **del mismo negocio** (llaves foráneas compuestas, como en la migración 0009).
   - **Si un pago de planilla se revierte**, el pago queda revertido como cualquier otro, pero la deducción sigue diciendo que se descontó en esa planilla. Por eso aplicar otra vez esa fecha **no** lo vuelve a cobrar: lo pendiente se cobra en la planilla siguiente o con un pago normal.
9. **Contrato.** Si el negocio tiene la planilla encendida, el contrato lleva la cláusula **«Deducción por planilla»**:
   - El colaborador (con su código de empleado) autoriza que se descuente de su salario lo vencido en cada día de pago, nunca cuotas futuras, dentro de los límites de la ley laboral.
   - Si no se puede descontar o termina la relación laboral, paga directo en las mismas condiciones.
   - Es un **borrador** que debe revisar un abogado, como el resto del contrato.
   - De paso, las firmas pasan a la página siguiente si ya no caben, en lugar de quedar encima del texto.
10. **Módulo `PAYROLL`** (ADR 0013): permisos `payroll:read` (dueño y contador) y `payroll:apply` (solo el dueño, porque registra pagos). Precio sugerido: US$ 15 al mes.
    - Nace encendido para las empresas y apagado para prestamistas y casas comerciales. La migración lo apaga en los negocios existentes que no son empresa, y la plataforma lo enciende si alguien lo pide.
11. **Ejemplo:** `db:mercado` agrega una tercera parte, **Cooperativa Empleados Copán**, en plan Básico:
    - seis colaboradores con código de empleado y un crédito de 6 cuotas quincenales al 2 % mensual
    - la planilla de la quincena anterior ya aplicada, con seis recibos
    - la siguiente, lista para aplicar en vivo

## Consecuencias

- **A favor:**
  - Una empresa cobra una planilla de 50 colaboradores con un clic y obtiene 50 recibos, 50 asientos y el archivo para Recursos Humanos, sin poder cobrar dos veces.
  - Cero duplicación del motor financiero: la planilla es una forma de **registrar pagos**, no un sistema aparte.
- **Limitaciones conocidas** (no se prometen):
  - **No se conecta con el sistema de planillas de la empresa.** El intercambio es por CSV: Recursos Humanos descuenta con su propio sistema y la empresa aplica la planilla aquí.
  - **Siempre descuenta todo lo vencido.** No descuenta un monto parcial ni revisa el tope legal de deducción del salario; eso lo decide Recursos Humanos. La planilla se aplica completa: si a alguien se le descontó menos, se revierte su pago (con motivo) y lo que de verdad se descontó se registra como un pago normal.
  - **No hay calendario de planillas.** Se elige la fecha de pago, con atajos para hoy, el 15 y el fin de mes.
  - El texto de la cláusula es un borrador y **falta la validación legal** (Código del Trabajo).
- **Alternativa descartada:** marcar cada cuota con «se cobra por planilla» y un proceso nocturno que la cobre sola. Cobraría sin que nadie confirme que Recursos Humanos sí descontó, y el dinero no estaría en el banco. La decisión de aplicar sigue siendo de una persona.
