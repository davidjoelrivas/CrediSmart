# CrediSmart: guía de uso paso a paso

> **Para una IA que lea este archivo:** esto es el manual de uso de CrediSmart, escrito en primera persona por quien lo maneja. Responde en español, con pasos cortos y usando los nombres exactos de los menús y botones tal como aparecen aquí. Para saber qué significa cada número o término, mira `02-que-significa-cada-cosa.md`. Para saber por qué el sistema funciona así, mira `03-como-esta-construido-y-por-que.md`. Si algo no está escrito aquí, dilo: no inventes botones.

CrediSmart es el sistema con el que un prestamista (en nuestro caso, **Mauricio Mejía, de Crédito Inteligente**) lleva sus préstamos: a quién le prestó, cuánto le debe, quién se atrasó, cuánto ha ganado y cuánto dinero tiene. Reemplaza el cuaderno y la calculadora.

Los datos que ves en el sistema son **un negocio de ejemplo con 10 clientes**, con fechas de octubre a diciembre de 2026 y corte el **1 de diciembre de 2026**. Puedes practicar con ellos o agregar los tuyos.

---

## 1. Entrar al sistema

1. Abro la dirección del sistema en el navegador (computadora o teléfono). Está en Render; si estaba dormido, la primera vez tarda hasta 1 minuto.
2. Escribo mi **Correo o teléfono** y mi **Contraseña**, y pulso **Entrar**.
3. Si me equivoco 5 veces seguidas, la cuenta se bloquea un rato por seguridad. Espero y vuelvo a intentar.
4. Cuando termino, abajo a la izquierda pulso **Cerrar sesión** (en el teléfono está dentro del menú ☰). La sesión también se cierra sola a las 12 horas.

**Quién soy determina lo que veo.** Hay 4 tipos de usuario:

| Usuario | Qué puede hacer |
|---|---|
| **Dueño** (por ejemplo `admin@credismart.app`) | Todo: aprobar, entregar dinero, revertir, ver contabilidad, configurar. |
| **Cobrador** (`cobrador@credismart.app`) | Cobrar, registrar clientes y anotar contactos de cobranza. No aprueba, no entrega dinero, no revierte, no ve contabilidad. |
| **Contador** (`contador@credismart.app`) | Solo consulta: cartera, contabilidad, bitácora y exportar. No cambia nada. |
| **Cliente** (el portal) | Ve solo lo suyo: sus préstamos, sus cuotas, dónde pagar. Avisa pagos y pide préstamos. |

Las contraseñas del personal me las da David. **Para practicar entro como Dueño**, porque ve todas las opciones.

**Cambiar mi contraseña:** abajo a la izquierda, **Cambiar contraseña**.
**Modo claro u oscuro:** botón **Modo oscuro / Modo claro** en el menú. Se recuerda en mi navegador.
**En el teléfono:** arriba hay un botón ☰ que abre el menú con todas las opciones.

Si algo sale mal, el sistema muestra un **aviso rojo en español** que explica el motivo. Lo leo antes de volver a intentar.

---

## 2. Tablero (la pantalla de inicio)

Es la foto del negocio hoy. Aquí **no hago nada**, solo miro. Lo que dice cada tarjeta está explicado en `02-que-significa-cada-cosa.md`.

- **Recalcular mora:** pone al día la mora de todos los préstamos. El sistema ya lo hace solo cada hora; el botón es para forzarlo.
- **Nuevo cliente** y **Nuevo préstamo:** atajos a esas pantallas.
- **Ver cobranza** (en la tarjeta de atrasados) abre la lista de cobro.
- **Ver el detalle en Contabilidad** abre la explicación de dónde está el dinero.
- Si configuré límites de alerta, abajo del título pueden salir avisos amarillos. **Cambiar mis límites** me lleva a Configuración.

---

## 3. Poner el capital con el que se presta

Sin capital no se puede prestar: el sistema no deja entregar un préstamo si en caja y bancos no alcanza.

1. Menú **Contabilidad**.
2. Botón **Aporte o retiro de capital**.
3. Elijo **Aporte** (meter dinero) o **Retiro** (sacar), el monto, **En caja** (efectivo) o **En banco**, y una nota.
4. **Registrar.**

Veo el monto reflejado en *Efectivo en caja* o *En bancos*, y el **Capital total** del Tablero cambia. Este es el único camino por el que el capital sube o baja "a propósito".

---

## 4. Clientes

### Agregar un cliente nuevo
1. Menú **Clientes** → botón **Nuevo cliente**.
2. Escribo **Nombre**, **DNI** (13 dígitos; el campo solo acepta números y pone los guiones solo, ejemplo `0801-1990-12345`), **Teléfono** (8 dígitos, ejemplo `99887766`) y **Dirección**.
3. Marco la casilla del **aviso de privacidad**. Es obligatoria: sin ella no se guarda.
4. **Guardar.**

El cliente aparece en la lista con el DNI tapado (`****-****-12345`). Es normal: por seguridad el DNI completo no se muestra. Si registro otro cliente con el mismo DNI, el sistema lo rechaza.

### Buscar y abrir un cliente
En **Clientes** hay búsqueda por **Nombre** y filtro por **Estado**. Hago clic en un cliente para abrir su ficha.

### En la ficha del cliente
- **Editar:** corrijo datos. **Guardar cambios** / **Cancelar**.
- **Guía de riesgo:** una orientación (*Sin historial suficiente*, *Riesgo bajo*, *medio* o *alto*) con los motivos y cifras. Se calcula solo con su historial de pagos y **no decide nada**: la decisión es mía. El desplegable **¿Cómo se calcula?** muestra las reglas exactas.
- **Agregar referencia:** nombre, teléfono y relación de una persona que lo conoce (máximo 5). **Quitar** la borra.
- **Subir archivo:** guardo fotos o PDF de sus documentos (DNI frente, reverso, domicilio u otro). Las fotos grandes del teléfono se reducen solas. Máximo 2 MB. **Quitar** pide confirmación.
- **Dar acceso al portal:** le crea su acceso. Aparece su usuario y una **contraseña provisional que se muestra una sola vez**: la copio y se la doy al cliente. Él puede cambiarla.

---

## 5. Solicitudes (precalificación por enlace público)

Una persona que todavía no es cliente puede llenar 5 preguntas desde un enlace público: `…/aplicar/credito-inteligente`, sin iniciar sesión.

1. Menú **Solicitudes**: veo las que llegaron, con el resultado del sistema (**aplica / revisar / no aplica**) y **por qué**.
2. Abro una y reviso. Marco los puntos de la **Entrevista** (se guarda al marcar; no bloquea la decisión).
3. Decido con uno de los botones: **Continuar con esta persona**, **Descartar**, o **Registrar como cliente**.
4. **Importante:** si decido en contra de lo que sugirió el sistema, me obliga a escribir una nota. La decisión sobre una persona siempre es humana.
5. **Registrar solicitud por chat** sirve para anotar a alguien que escribió por WhatsApp.

---

## 6. Pedidos de clientes (los que piden desde su portal)

Cuando un cliente ya tiene acceso al portal, puede **pedir un préstamo** él mismo. Esos pedidos llegan aquí.

1. Menú **Pedidos de clientes**. Por defecto veo **Por revisar**; la pestaña **Todos** muestra también los ya decididos.
2. Cada fila dice quién pide, cuánto, en cuántas cuotas y cada cuánto, para qué, y **su situación hoy** (cuántos préstamos activos tiene, si va atrasado y su nivel de riesgo).
3. Decido:
   - **Aprobar:** acepto el pedido (aún no se entrega dinero).
   - **Rechazar:** exige escribir un **motivo**, que el cliente leerá en su portal.
4. En un pedido aprobado, **Crear préstamo** abre el formulario de nuevo préstamo ya llenado con lo que el cliente pidió. Yo ajusto tasa y condiciones.
5. Hay un botón **WhatsApp** para escribirle al cliente.
6. El cliente puede **Retirar** su pedido mientras nadie lo haya revisado.

**Control de capital:** no puedo aprobar un pedido si el monto no cabe en lo que tengo disponible para prestar. Y al cliente nunca se le muestra cuánto capital tiene el prestamista.

---

## 7. Préstamos

### Ver los préstamos
Menú **Préstamos**. Hay pestañas **Todos / Activos / En mora / Pendientes de firma / Pagados**. Cada fila muestra código (PR-0001…), cliente, estado, monto, lo que **Debe**, la **Próxima cuota** y la **Tasa anual efectiva**. Clic en una fila para abrir el detalle.

### Simulador (probar sin guardar)
**Préstamos → Simulador** (o menú **Simulador**). Pongo monto, tasa, cuotas y frecuencia y veo el plan de cuotas, el total y la **TEA**. **No guarda nada**; sirve para decirle a una persona cómo quedaría.

### Crear un préstamo nuevo
1. **Préstamos → Nuevo préstamo** (o el botón del Tablero).
2. Arriba veo **«Disponible para prestar: L …»**. Si el monto no cabe, sale un aviso rojo y el botón queda apagado. Si no hay nada disponible, sale un enlace para registrar un aporte.
3. **1. ¿A quién se le presta?** Elijo el cliente.
4. **2. Condiciones y mora:**
   - **Monto del préstamo** (solo números, hasta dos decimales).
   - **Tasa de interés** (% por periodo, normalmente mensual).
   - **Frecuencia de pago:** semanal, quincenal o mensual.
   - **Número de cuotas.**
   - **Forma de calcular el interés:** *Interés fijo* (siempre sobre el capital original), *Sobre saldo* (el interés baja a medida que se paga) o *Solo interés* (solo se paga interés y el capital va al final).
   - **Fecha de inicio.**
   - **Mora por atraso:** cómo se castiga el atraso (porcentaje de lo vencido, por día, o monto fijo) y los **días de gracia**.
5. Abajo aparece la **simulación**: cuotas con fechas, total a pagar y **TEA**. Si la TEA pasa el tope legal configurado, me obliga a escribir un motivo.
6. Pulso **Aprobar préstamo**. Queda en estado **Pendiente de firma**. **Aprobar no entrega el dinero.**

### Dentro de un préstamo (el detalle)
Arriba veo las tarjetas de resumen y, según el estado, estos botones:

| Botón | Qué hace |
|---|---|
| **Contrato y pagaré** | Abre el PDF ya lleno con los datos del cliente y el plan. (El texto legal es un borrador que debe revisar un abogado.) |
| **Desembolsar** → **Confirmar desembolso** | Entrega el dinero (efectivo o transferencia). El préstamo pasa a **Activo**. Si caja y bancos no alcanzan, lo rechaza y dice cuánto hay. |
| **Registrar pago** | Cobra una cuota (ver abajo). |
| **¿Cuánto para cancelar?** | Muestra cuánto debe pagar hoy para cerrar el préstamo completo. **Cobrar L … y cerrar préstamo** lo cobra y lo deja **Pagado**. |
| **Prórroga** | Corre las fechas de una cuota y las siguientes. **Dar prórroga**. |
| **Castigar** | Para un préstamo que ya no se va a cobrar. **Castigar préstamo**. Pide motivo y confirmación. |
| **Agregar fiador** | Anoto al fiador (nombre, DNI, teléfono). Sale en el contrato. |
| **Constancia de cancelación** | Solo si ya está pagado por completo: PDF que dice que no debe nada. |
| **Revertir** (en la tabla de pagos) | Corrige un pago equivocado (ver más abajo). |

También hay **Contrato firmado → Subir archivo**, para guardar la foto o PDF del contrato ya firmado.

### Registrar un pago (cobrar una cuota)
1. En el préstamo activo: **Registrar pago**.
2. El monto ya viene con la cuota que toca. Elijo la forma (efectivo, transferencia, depósito) y la fecha; en transferencia anoto la referencia.
3. Opcional: casilla **«Guardar mi ubicación en este cobro»**. Nunca viene marcada. Si la marco, el navegador me pide permiso; si lo niego, el cobro se registra igual.
4. **Registrar pago.**
5. Sale **Pago registrado** y un **recibo en PDF** con número (REC-000001…) y un **código QR**. Si lo escaneo con el teléfono, abre una página pública que dice **«Recibo auténtico»**. Sirve para comprobar que el recibo no es falso.
6. Puedo mandarlo por WhatsApp con **Enviar por WhatsApp**.
7. El sistema reparte el pago solo: primero **mora**, luego **interés**, luego **capital**, empezando por las cuotas más viejas. No puedo cobrar más de lo que se debe.
8. **Sin internet:** si se cae la conexión, dice «Cobro guardado sin conexión» y se envía solo al volver el internet, sin duplicarse.

### Revertir un pago equivocado
En la tabla **Pagos y recibos** → **Revertir** (solo el Dueño) → escribo el motivo. El pago original **no se borra**: se crea un **reverso** con monto negativo y el recibo queda **Anulado**. A propósito: el historial de dinero no se edita, se corrige con otro registro.

---

## 8. Cobranza y Mi ruta de hoy

### Cobranza
Menú **Cobranza**: los préstamos atrasados, del más urgente al menos urgente.
- **Recordar por WhatsApp:** abre WhatsApp con el mensaje de cobro ya escrito.
- **Registrar contacto:** anoto cada intento de cobro:
  - **¿Cómo lo contactaste?** Llamada, WhatsApp, visita u otro.
  - **¿Qué pasó?** *No contestó*, *Hablamos*, *Prometió pagar* o *Se negó a pagar*.
  - Si **prometió pagar**, indico **cuándo** y **cuánto**, y escribo una nota. **Guardar contacto.**
- La columna **Último contacto** muestra la promesa: **pendiente** (aún no llega la fecha), **cumplida** (pagó lo prometido, el sistema lo comprueba con los pagos reales) o **incumplida** (pasó la fecha y no pagó).
- Los contactos **no se editan ni se borran**: si me equivoqué, agrego otro.

### Mi ruta de hoy
Menú **Mi ruta de hoy**: a quién ver hoy y en qué orden. Primero quienes **prometieron pagar hoy**, luego los **más atrasados**, al final los que **vencen hoy**. Cada fila trae **Llamar**, **WhatsApp** y la dirección como enlace al mapa. Solo informa: para cobrar entro al préstamo. Cuando registro el pago de una cuota, ese cliente deja de aparecer.

---

## 9. Pagos reportados (cuando el cliente avisa que pagó)

Un cliente que pagó por transferencia o depósito lo avisa desde su portal. Un aviso **no mueve dinero** hasta que yo lo apruebo.

1. Menú **Pagos reportados**. Veo monto, forma, referencia, fecha y nota.
2. **Ver comprobante** / **Ver foto o PDF** abre la foto que adjuntó.
3. Reviso en mi banco que el dinero llegó. Después:
   - **Aprobar y registrar el pago:** se crea el pago real, con su recibo.
   - **Rechazar:** exige una nota que el cliente puede leer.

---

## 10. Contabilidad

Menú **Contabilidad**. Arriba dice si **la contabilidad cuadra**. Tiene pestañas:
- **Resumen:** lo que tengo (caja, bancos, prestado), lo que es mío (capital y ganancias) y el estado de resultados.
- **Salud de la cartera:** dónde está mi dinero y cuánto está en riesgo.
- **Libro diario:** cada movimiento de dinero, en orden. Los filtros **Desde / Hasta** eligen el periodo.
- **Balance de comprobación:** comprueba que todo cuadra.

También aquí está **Aporte o retiro de capital** (sección 3). Nada se edita: los errores se corrigen con un reverso.

---

## 11. Conciliación bancaria

Menú **Conciliación** (Dueño y Contador). Sirve para comparar el estado de cuenta del banco con lo que está registrado.
1. **Elegir archivo CSV** con el estado de cuenta que descargo del banco (hasta 3,000 filas y 400 KB).
2. Veo un resumen y cada entrada con su resultado: **Ya registrado**, **Aviso por aprobar** (con botón **Aprobar pago**), **Dudoso** o **Sin explicar**. Las salidas de dinero no se revisan.
3. **No guarda el archivo.** Si lo subo dos veces no duplica nada.

---

## 12. Importar y exportar

- **Importar cartera** (menú): paso los préstamos del cuaderno al sistema. Descargo la **plantilla CSV**, la lleno y la subo. **Revisar** muestra cada fila sin guardar nada y marca errores. **Importar** guarda **todo o nada**.
- **Exportar datos** (menú): descargo **clientes**, **préstamos** y **pagos** en CSV (abren en Excel), y **Descargar copia completa (JSON)** como respaldo. El DNI sale tapado.

---

## 13. Bitácora

Menú **Bitácora**: el historial de todo lo importante (quién, qué y cuándo), escrito en frases. Arriba dice **«Integridad verificada»**: cada registro está encadenado al anterior y, si alguien alterara uno, se detecta. No se puede editar.

---

## 14. Equipo y Configuración (solo Dueño)

### Equipo
- **Crear usuario:** nombre, correo, rol y contraseña inicial (mínimo 10 caracteres).
- **Restablecer contraseña** (de otra persona): **Crear contraseña provisional**; aparece **una sola vez** (**Copiar**) y esa persona queda sin sesiones abiertas.
- **Cuentas para recibir pagos:** **Agregar cuenta** (banco, titular, número). Las activas se muestran al cliente en su portal como **Dónde pagar**. También se pueden **Desactivar**.

### Configuración
- Datos del negocio (nombre, RTN de 14 dígitos, permiso municipal, dirección, teléfono): salen en contratos y recibos.
- **Tope legal** de la tasa (opcional): si un préstamo lo supera, exige un motivo.
- **Valores iniciales:** con qué tasa y cuotas se abre un préstamo nuevo.
- **Alertas del tablero:** «Máximo en una sola persona» (%) y «Días mínimos de caja». Si se pasan, el Tablero avisa. Son avisos: no bloquean nada.
- **Guardar cambios.**

---

## 15. El portal del cliente (lo que ve y hace el cliente)

Para probarlo: en la ficha de un cliente pulso **Dar acceso al portal**, copio el usuario y la contraseña, y entro en otra ventana (o en el teléfono). El usuario de un cliente es **su número de teléfono**.

El cliente puede:
- Ver **solo lo suyo**: préstamos, cuotas y pagos.
- **Dónde pagar:** las cuentas del prestamista, con botón **Copiar**.
- **Reportar un pago:** monto, forma, fecha, referencia y foto del comprobante → **Avisar mi pago**.
- **Pedir un préstamo:** monto, cuotas y frecuencia → **Enviar pedido**.
- **Descargar contrato**, bajar sus recibos y, si ya pagó todo, **Constancia de cancelación**.
- **Ver mi comprobante** de lo que subió.

El cliente **nunca** ve su guía de riesgo ni cuánto capital tiene el prestamista.

---

## 16. Ejercicio completo para practicar (de cero a cobrar)

Con esto repaso todo el sistema. Entro como **Dueño**.

1. **Clientes → Nuevo cliente:** registro a «Prueba Uno», DNI `0801-1990-12345`, teléfono `99887766`.
2. **Dar acceso al portal** y copio la contraseña provisional.
3. **Préstamos → Nuevo préstamo:** cliente «Prueba Uno», monto `3000`, tasa `5`, `4` cuotas, frecuencia semanal, interés fijo, fecha de hoy → **Aprobar préstamo**.
4. En el préstamo: **Contrato y pagaré** (veo el PDF) → **Desembolsar** → **Confirmar desembolso**. Estado **Activo**.
5. **Registrar pago** de la primera cuota → **Registrar pago**. Veo el recibo, escaneo el QR.
6. Entro al **Tablero**: el **Cobrado este mes** y los **Intereses ganados** subieron.
7. Entro al portal como Prueba Uno: **Reportar un pago** de la segunda cuota. Vuelvo como Dueño → **Pagos reportados** → **Aprobar y registrar el pago**.
8. En **Bitácora** veo cada paso escrito en una frase.
9. En **Contabilidad** compruebo que **la contabilidad cuadra**.

Para practicar la mora: creo un préstamo con **fecha de inicio de hace 40 días**, lo desembolso y voy a **Cobranza**.

---

## 17. Si algo falla

Anoto: qué pantalla, qué hice, qué esperaba y qué pasó (con captura si puedo). Con eso se corrige rápido.
