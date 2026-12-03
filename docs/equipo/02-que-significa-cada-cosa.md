# CrediSmart: qué significa cada cosa (con los 10 clientes de ejemplo)

> **Para una IA que lea este archivo:** aquí se explica qué es cada pantalla, cada número y cada término del sistema, usando los datos reales del negocio de ejemplo (corte: **1 de diciembre de 2026**). Si alguien pregunta "¿qué significa X?" o "¿por qué sale este número?", responde con la explicación y el ejemplo de aquí. Para el paso a paso de uso, mira `01-guia-de-uso.md`; para el porqué técnico, `03-como-esta-construido-y-por-que.md`. Todos los montos son en lempiras (L). No inventes cifras que no estén aquí.

---

## 1. El negocio de ejemplo, en una mirada

> **Ojo con las fechas:** las cifras de este archivo son las del **1 de diciembre de 2026**, el día en que se cargó el ejemplo. El sistema usa la fecha real de hoy, así que **cada día que pasa** los atrasos de Pedro y Gloria crecen (más días de atraso, más mora, más "vencido") y también pueden aparecer cuotas nuevas vencidas. Los **montos de las cuotas, los intereses y las TEA no cambian**. Si una cifra del Tablero no coincide exactamente con este archivo, casi siempre es por eso.

Un prestamista (**Crédito Inteligente**) empezó el **1 de octubre de 2026** con **L 500,000**: L 350,000 en el banco y L 150,000 en efectivo. De octubre a noviembre fue prestando a 10 personas. Hoy es 1 de diciembre.

| # | Cliente | Préstamo | Qué nos enseña |
|---|---|---|---|
| 1 | **Luis Enrique Ordóñez** | PR-0001 · L 2,500 · 4 cuotas semanales | Cliente ideal: **ya pagó todo**, siempre a tiempo. Estado **Pagado**. |
| 2 | **Pedro Antonio Zelaya** | PR-0002 · L 6,000 · 6 cuotas semanales | **En mora**: debe 2 cuotas, hay llamadas, visita y una **promesa de pago incumplida**. |
| 3 | **Gloria Isabel Sandoval** | PR-0003 · L 12,000 · 4 cuotas mensuales | **En mora** por una cuota, pero **avisó una transferencia** que está por revisar. |
| 4 | **Carlos Alberto Reyes** | PR-0004 · L 5,000 · 8 cuotas semanales | **Va bien**: 3 cuotas pagadas a tiempo, la 4 vence el 2 de dic. |
| 5 | **Ana Patricia Mejía** | PR-0005 · L 20,000 · 6 cuotas mensuales | **Préstamo grande**, paga solo interés cada mes; el **mayor deudor**. |
| 6 | **José Ramón Aguilar** | PR-0006 · L 10,000 · 4 cuotas quincenales | Va bien y **pidió una prórroga** de 7 días, que se le dio. |
| 7 | **Marvin Josué Villalta** | PR-0007 · L 4,000 · 4 cuotas semanales | Se atrasó 2 días pero **dentro de la gracia**; pagó la 3.ª cuota hoy. |
| 8 | **Rosa Elena Castellanos** | PR-0008 · L 8,000 · 6 cuotas quincenales | **Aprobada**, falta que firme y recoja el dinero (**Pendiente de firma**). |
| 9 | **Daniela Suyapa Cruz** | (sin préstamo) | Hizo un **pedido** hoy de L 7,500; está **por revisar**. |
| 10 | **Wilmer Antonio Ponce** | (sin préstamo) | Pidió L 30,000 y el dueño lo **rechazó con explicación**. |

Los clientes entran al portal con su **número de teléfono** (el de cada uno está en la lista que imprimió el comando de reinicio).

---

## 2. Tablero: la foto del negocio

Es lo primero que ve el dueño. Cada tarjeta responde una pregunta.

### Capital total: L 500,806.84
**Pregunta:** ¿cuánto vale hoy mi negocio?
**Es:** el dinero que tengo en **caja y bancos** más el que **tengo prestado** (porque me lo deben, sigue siendo mío).
**Ejemplo:** L 453,135.35 (caja y bancos) + L 47,671.49 (prestado) = **L 500,806.84**.
**Idea clave:** empecé con L 500,000. Hoy tengo **L 806.84 más**: esa es la ganancia por intereses. Prestar dinero **no** cambia el capital total, solo lo mueve de lugar: sale de la caja y pasa a "prestado". Solo cambia por **aportes o retiros del dueño** y por **ganancias o pérdidas**.

### Caja y bancos más lo prestado
Es la explicación de arriba, debajo del número.
- **Caja** = dinero en efectivo: L 125,425.00.
- **Bancos** = dinero en cuentas: L 327,710.35.
- **Prestado** = el capital que los clientes todavía no han devuelto: L 47,671.49.

### Intereses ganados: L 806.84
**Es:** los intereses que **ya se cobraron** (los que se deben pero no se han pagado todavía no cuentan).
**Ejemplo:** Luis pagó L 125 de interés en total; Pedro, L 150 (2 cuotas de L 75); José, L 250; Marvin, L 150; Carlos, L 131.84. Suma: **L 806.84**.
Debajo dice **Mora cobrada L 0.00**: la mora es una multa por atraso; hasta hoy nadie ha pagado su mora, por eso es cero.

### Cobrado este mes: L 1,050.00
**Es:** todo el dinero recibido **desde el día 1 del mes**. Como hoy es 1 de diciembre, solo cuenta el pago de Marvin de hoy (L 1,050).

### Vencido por cobrar: L 5,641.60 · "2 préstamos en mora"
**Es:** lo que **ya debió pagarse y no se pagó**.
**Ejemplo:** Pedro debe L 2,170.43 (dos cuotas vencidas más su mora) + Gloria debe L 3,471.17 (una cuota más su mora) = **L 5,641.60**.

### De un vistazo / Préstamos activos: 6
Un resumen corto: caja y bancos, prestado y cuántos préstamos están **Activos** (ya entregados y con cuotas por pagar). Hay 6 activos (Pedro, Gloria, Carlos, Ana, José y Marvin), 1 pagado (Luis) y 1 pendiente de firma (Rosa).

### Capital en riesgo a más de 7 días: 33.56 %
**Es:** de **todo el dinero que tengo prestado**, qué porcentaje está en préstamos con **más de 7 días de atraso**.
**Ejemplo:** Pedro (13 días) y Gloria (11 días) tienen L 16,000 de capital pendiente. L 16,000 ÷ L 47,671.49 = **33.56 %**.
**Cómo leerlo:** menos de **5 % se considera sano**. 33.56 % es alto: aquí se nota que dos clientes están fallando. Es **la medida de riesgo más importante** del negocio. (Hay otra igual pero a más de 30 días: hoy es 0 %, porque nadie pasa de 13 días.)

### Mayor deudor: Ana Patricia, L 20,000 (3.99 %)
**Es:** la persona a la que más le he prestado, y qué parte de mi capital total es: L 20,000 ÷ L 500,806.84 = **3.99 %**.
**Para qué sirve:** no poner todos los huevos en la misma canasta. Si una sola persona fuera el 40 % de mi capital y no pagara, quebraría el negocio. En Configuración puedo poner un máximo (por ejemplo 30 %) y el tablero avisa si se pasa.

### Liquidez: "Tu caja cubre 685 días de desembolsos"
**Es:** cuánto tiempo podría seguir prestando al ritmo de los últimos 90 días **solo con el dinero de la caja**.
**Ejemplo:** en 90 días se entregaron L 59,500 (unos L 661 diarios). Con L 453,135 en caja alcanza para unos 685 días. Si fuera 3 días, me quedaría sin dinero para prestar casi de inmediato.

### Más atrasados / Próximos 7 días / Últimos pagos
- **Más atrasados:** a quién cobrar primero. Hoy: Pedro (13 días, debe L 2,170.43) y Gloria (11 días, debe L 3,471.17).
- **Próximos 7 días:** qué cuotas vencen esta semana: Pedro (cuota 5, 2 dic), Carlos (cuota 4, 2 dic), Ana (cuota 1, 2 dic) y Marvin (cuota 4, 8 dic).
- **Últimos pagos:** los últimos cobros registrados.

### Disponible para prestar: L 445,135.35
No es una tarjeta del Tablero: se ve al crear un **Nuevo préstamo**. Es lo que **realmente puedo prestar hoy**: caja y bancos (L 453,135.35) **menos lo ya prometido** en préstamos aprobados que todavía no se entregan (Rosa, L 8,000). Si intento prestar más de eso, el sistema no me deja.

---

## 3. Préstamos: las partes de un préstamo

**Un préstamo** es dinero que le entrego a un cliente y que me devuelve en **cuotas**, con **interés**.

### Estados
| Estado | Significa | Ejemplo |
|---|---|---|
| **Pendiente de firma** | Aprobado, pero aún no se entrega el dinero. | Rosa (PR-0008) |
| **Activo** | Dinero entregado, el cliente está pagando. | Carlos, Ana, José, Marvin |
| **En mora** | Activo, pero con cuotas vencidas sin pagar. | Pedro, Gloria |
| **Pagado** | Pagó todo. | Luis (PR-0001) |
| **Castigado** | Ya no se espera cobrar; sale de la cartera y se registra la pérdida. | (ninguno hoy) |

### Cuota = capital + interés (+ mora si se atrasa)
- **Capital:** la parte que devuelve del dinero prestado.
- **Interés:** lo que cobro por prestar.
- **Mora:** una multa por pagar tarde (más abajo).

**Ejemplo (Luis):** pidió L 2,500 en 4 cuotas semanales. Cada cuota fue de **L 656.25** = L 625 de capital + L 31.25 de interés. Al final pagó L 2,625: los L 2,500 prestados más **L 125 de interés**.

### Frecuencia
Cada cuánto paga: **semanal**, **quincenal** o **mensual**. Luis y Pedro pagan cada semana; José, cada 15 días; Gloria y Ana, cada mes.

### Tasa y "forma de calcular el interés"
La **tasa** es el porcentaje (por ejemplo 5 % mensual). La **forma de calcular** cambia cuánto interés se paga en cada cuota:

| Forma | Cómo funciona | Ejemplo |
|---|---|---|
| **Interés fijo** | El interés es siempre el mismo, calculado sobre el capital original. Cuotas iguales y fáciles de entender. | **Pedro**: L 6,000 al 5 %, 6 cuotas semanales → cada cuota **L 1,075** (L 1,000 de capital + L 75 de interés), todas iguales. |
| **Sobre saldo** | El interés se calcula sobre lo que **todavía se debe**, así que baja cuota a cuota. Cuota nivelada. | **Gloria**: L 12,000 al 4 % mensual → cuota 1: L 2,825.88 de capital + **L 480** de interés. Cuota 2: capital L 2,938.92 + interés **L 366.96**. El interés baja; la cuota total es siempre **L 3,305.88**. |
| **Solo interés** | Cada cuota paga únicamente interés; el capital se devuelve **al final**. | **Ana**: L 20,000 al 3 % mensual → paga **L 600** al mes (5 meses) y en la cuota 6 paga L 20,000 + L 600. Total a pagar: **L 23,600**. |

### TEA (Tasa Efectiva Anual)
**Es:** lo que realmente cuesta el préstamo si lo miraras durante un año completo, considerando cada cuánto se paga. Es el **costo real**, y por eso es la cifra más honesta para comparar préstamos.
**Por qué algunas salen tan altas:** pagar **cada semana** y devolver capital rápido hace que el interés pese mucho más. **Luis** (5 % mensual, interés fijo, cuotas semanales) tiene TEA **178.05 %**. **Ana** (3 % mensual, solo interés) tiene **42.98 %**. **Gloria** (4 % mensual sobre saldo) tiene **59.41 %**.
**Para qué sirve:** el sistema la muestra **antes de aprobar** para que el prestamista y el cliente sepan el costo real. Si el prestamista configuró un **tope legal** y la TEA lo supera, el sistema obliga a escribir un motivo.

### Mora y días de gracia
- **Días de gracia:** los días que el cliente puede retrasarse **sin que se cobre mora**. **Marvin** pagó su cuota 2 con 2 días de atraso, dentro de su gracia de 3 días: **no tuvo mora**.
- **Mora:** una multa por atraso, configurada en cada préstamo. Hay dos formas en el ejemplo:
  - **Porcentaje diario** (Pedro): 0.10 % diario sobre lo vencido, después de 2 días de gracia. Resultado: L 13.98 en su cuota 3 y L 6.45 en la cuota 4.
  - **Porcentaje del vencido** (Gloria): 5 % de lo vencido, después de 3 días de gracia: 5 % de L 3,305.88 = **L 165.29**.

### Cómo se reparte un pago
El sistema paga **siempre en este orden**: primero la **mora**, luego el **interés**, al final el **capital**; y en las cuotas **más viejas primero**. Esto evita discusiones y nadie lo decide a mano.

### Prórroga
Correr la fecha de una cuota (y las siguientes) unos días. **No cambia cuánto se debe**, solo **cuándo**. **José** pidió 7 días: su cuota 2 pasó del 7 al **14 de diciembre**. Queda anotado con un motivo.

### Liquidación anticipada (¿Cuánto para cancelar?)
Cuánto debe pagar hoy un cliente para cerrar el préstamo ya: capital pendiente + interés vencido + interés de la cuota en curso (solo los días que lleva) + mora. **El interés de las cuotas futuras se perdona.** (Esta regla es provisional: el prestamista debe confirmarla.)

### Castigar
Marcar un préstamo como **pérdida** cuando ya no se espera cobrar. Sale de la cartera y Contabilidad muestra la pérdida. Pide motivo.

### Fiador
Una persona que se compromete a pagar si el cliente no lo hace. Sale en el contrato y pagaré.

### Contrato y pagaré
PDF ya lleno con los datos del cliente y el plan de cuotas. El texto legal es un **borrador**: debe revisarlo un abogado antes de usarlo con dinero real.

---

## 4. Solicitudes, Pedidos y Pagos reportados: no son lo mismo

Se confunden fácil. Aquí la diferencia:

| | **Solicitud** | **Pedido de cliente** | **Pago reportado** |
|---|---|---|---|
| **Quién lo hace** | Una persona que **todavía no es cliente**. | Un **cliente** con acceso al portal. | Un **cliente** con un préstamo. |
| **Dónde** | Enlace público (sin contraseña). | Su portal → **Pedir un préstamo**. | Su portal → **Reportar un pago**. |
| **Qué es** | 5 preguntas de filtro. El sistema orienta (*aplica / revisar / no aplica*) y explica por qué. | "Quiero L X en N cuotas." | "Ya pagué L X, esta es mi referencia." |
| **Quién decide** | El prestamista (si contradice al sistema, escribe una nota). | El prestamista: **Aprobar** o **Rechazar** (con motivo que el cliente lee). | El prestamista: **Aprobar y registrar el pago** o **Rechazar**. |
| **Mueve dinero?** | No. | No (aprobar no entrega dinero). | **No hasta aprobar.** |

**Ejemplos con nuestros clientes:**
- **Daniela** pidió L 7,500 en 6 cuotas quincenales para su pulpería. Está **por revisar**.
- **Wilmer** pidió L 30,000 en 12 cuotas para comprar una camioneta. El dueño **lo rechazó** y le escribió: *«Por ser cliente nuevo, el primer préstamo es de hasta L 10,000. Vuelve a pedir ese monto y lo revisamos.»* Esa regla la puso **la persona**, no el sistema: el sistema solo muestra la situación y el nivel de riesgo.
- **Rosa** pidió L 8,000, se **aprobó** y de ahí nació el préstamo PR-0008, que espera su firma.
- **Gloria** reportó una transferencia de **L 3,305.88** (referencia BAC-774120) por su cuota vencida. En **Pagos reportados** aparece **Pendiente**: hasta que el prestamista la **apruebe**, su préstamo sigue en mora.

**Control de capital:** un pedido (o préstamo) que no cabe en lo **disponible para prestar** no se puede aprobar. Al cliente solo se le dice que no se puede, **sin mostrar el capital** del prestamista.

---

## 5. Cobranza, ruta y promesas

- **Cobranza:** la lista de **préstamos atrasados**, del más urgente al menos urgente, para trabajar el cobro. Hoy: Pedro (13 días) y Gloria (11 días).
- **Registrar contacto:** cada llamada, mensaje o visita queda anotada (medio, qué pasó, nota). No se puede editar ni borrar.
- **Promesa de pago:** cuando el cliente dice "pago el día tal". El sistema la compara con los pagos reales:
  - **Pendiente:** todavía no llega la fecha.
  - **Cumplida:** sí pagó.
  - **Incumplida:** pasó la fecha y no pagó.
- **Ejemplo (Pedro):** el 24 de noviembre dijo por teléfono que pagaría L 1,300 el 28. **No pagó** → promesa **incumplida**. El 1 de diciembre lo visitaron en su taller y prometió L 2,600 para el 4 → promesa **pendiente**.
- **Mi ruta de hoy:** la lista de a quién ver hoy y en qué orden: primero quien prometió pagar hoy, luego los más atrasados, al final los que vencen hoy. Con botones para llamar, escribir y abrir la dirección en el mapa. Solo informa.
- **Recordar por WhatsApp:** abre WhatsApp con un mensaje de cobro ya escrito.
- **Ubicación al cobrar:** al registrar un pago se puede guardar (opcional, siempre con permiso del navegador) dónde se cobró. Solo el dueño lo ve. Sirve para comprobar que el cobro fue en persona.

---

## 6. Guía de riesgo

En la ficha de cada cliente. Es una **orientación**, no una decisión.
- Niveles: **Sin historial suficiente**, **Riesgo bajo**, **medio** o **alto**.
- Se calcula **solo con su historial de pagos** (atrasos, mora, cuotas incumplidas), con los motivos y cifras a la vista. Un cliente con menos de 3 cuotas vencidas sale **Sin historial suficiente**.
- **Ejemplo:** Daniela y Wilmer aparecen como *Sin historial suficiente* (son clientes nuevos). **Pedro** sale **Riesgo alto**, con estos motivos: «Paga tarde con mucha frecuencia» (50 % de sus cuotas vencidas se pagaron tarde o siguen sin pagar; el límite es 40 %), «Tiene atraso hoy» (13 días) y, a su favor, «2 de 4 cuotas vencidas se pagaron a tiempo».
- **Mejora al pagar:** cuando un cliente se pone al día, su atraso de hoy desaparece de los motivos.
- El **cliente nunca ve** su propia guía.
- **Por qué existe:** que la decisión no sea solo "me cae bien" o "me cae mal", sino con datos. Pero **siempre decide una persona**.

---

## 7. Recibos, QR y comprobantes

- **Recibo:** cada pago genera un PDF con folio (**REC-000001**), el desglose de cómo se aplicó el pago y un **código QR**.
- **QR:** al escanearlo abre una página pública que dice **«Recibo auténtico»** con monto y fecha. Así nadie puede falsificar un recibo.
- **Recibo anulado:** si el pago se revierte, el recibo queda **Anulado**.
- **Comprobante:** la foto del depósito o transferencia que el cliente adjunta al avisar su pago.
- **Constancia de cancelación:** documento que dice que el cliente ya no debe nada (solo en préstamos pagados). **Luis** tendría una.

---

## 8. Contabilidad: dónde está el dinero y qué cuadra

### Partida doble, en sencillo
Cada movimiento de dinero se anota **dos veces**, en dos lados que siempre suman lo mismo: **de dónde salió y a dónde fue**.
- **Aporte de capital L 350,000 al banco:** el banco sube L 350,000 y el capital del dueño sube L 350,000.
- **Entregar a Luis L 2,500 en efectivo:** la caja baja L 2,500 y "préstamos por cobrar" sube L 2,500.
- **Cobrarle una cuota:** la caja sube; "préstamos por cobrar" baja por el capital; y el interés se anota como **ganancia**.

Si todo se anotó bien, **los dos lados cuadran**. Por eso arriba de Contabilidad dice **«La contabilidad cuadra»**. Si no cuadrara, algo está mal. El dueño no necesita saber contabilidad: el sistema lo hace solo.

### La regla de oro
**Lo que tengo** (caja + bancos + prestado) **=** **lo que es mío** (capital + ganancias). Hoy: L 500,806.84 = L 500,000 de capital + L 806.84 de ganancias.

### Los reportes
- **Resumen:** dónde está el dinero y el estado de resultados (qué gané y qué perdí).
- **Salud de la cartera:** explicación de dónde está el dinero y cuánto está en riesgo.
- **Libro diario:** cada movimiento en orden, con sus dos lados.
- **Balance de comprobación:** la prueba de que todo cuadra.

### Nada se borra: se corrige con un reverso
Un pago equivocado **no se edita ni se borra**: se crea otro movimiento con monto **negativo** (un **reverso**) que lo cancela, con su motivo. Así el historial siempre dice la verdad.

---

## 9. Bitácora y seguridad

- **Bitácora:** el historial de **todo lo importante** (quién hizo qué y cuándo), en frases. No se puede editar.
- **Integridad verificada:** cada registro lleva la "huella" del anterior, como una cadena. Si alguien cambiara uno, la cadena se rompería y el sistema lo detecta.
- **DNI tapado:** el DNI completo se guarda **cifrado** y siempre se muestra tapado (`****-****-12345`).
- **Aviso de privacidad:** cada cliente lo acepta al registrarse; sin él no se guarda.
- **Roles:** cada persona ve solo lo que le toca (Dueño, Cobrador, Contador, Cliente).
- **Bloqueo:** 5 contraseñas malas seguidas bloquean la cuenta un rato.

---

## 10. Conciliación bancaria

Comparar el **estado de cuenta del banco** (CSV) con lo **registrado** en CrediSmart.
- **Ya registrado:** esa entrada de dinero ya tiene su pago.
- **Aviso por aprobar:** coincide con un pago reportado por un cliente que falta aprobar. Hay botón **Aprobar pago**.
- **Dudoso:** podría ser de alguien, pero no se sabe seguro.
- **Sin explicar:** dinero que entró y nadie sabe de quién es.
- Solo lee: **no guarda el archivo**, y subirlo dos veces no duplica nada.
- **Ejemplo:** si el banco muestra una transferencia de L 3,305.88, la conciliación la relaciona con el aviso de Gloria y propone aprobarlo.

---

## 11. Sin internet (modo offline)

Si se cae el internet al cobrar, el cobro se guarda en el teléfono y se envía solo al volver la conexión. Cada cobro lleva una **clave única**, así que aunque se reenvíe **no se duplica**. Por eso el sistema se puede instalar en el teléfono como app (PWA).

---

## 12. Cuatro números para recordar

Si alguien solo recuerda cuatro cosas del Tablero:
1. **Capital total** (L 500,806.84): lo que vale el negocio hoy.
2. **Intereses ganados** (L 806.84): lo que he ganado.
3. **Vencido por cobrar** (L 5,641.60): lo que debería tener y no me han pagado.
4. **Capital en riesgo a más de 7 días** (33.56 %): qué tan sano está lo prestado (menos de 5 % es sano).
