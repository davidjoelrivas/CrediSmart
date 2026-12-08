# Guía de pruebas manuales de CrediSmart

Para probar el sistema de principio a fin con datos nuevos, paso a paso. Sirve para quien prueba por primera vez y para ensayar la demostración.

> Usa siempre la **organización de demostración** (datos ficticios). Nunca metas aquí datos de clientes reales.

## 0. Antes de empezar

- **Dirección:** la del sistema en Render (si estaba dormido, tarda hasta 1 minuto en abrir la primera vez).
- **Usuarios** (todos con la misma clave de demostración):

| Usuario | Rol | Qué puede hacer |
|---|---|---|
| `admin@credismart.app` | Dueño | Todo |
| `dueno@credismart.app` | Dueño | Todo |
| `cobrador@credismart.app` | Cobrador | Cobrar, registrar clientes y contactos de cobranza, solo de **su cartera** (los clientes que el dueño le asigna). No aprueba, no desembolsa, no revierte, no ve contabilidad ni el tablero |
| `contador@credismart.app` | Contador | Solo consulta: cartera, contabilidad, bitácora y exportación. No escribe nada |

- Empieza con el usuario **admin**. Los otros roles se prueban al final (paso 15).
- Si algo sale mal, el sistema muestra un aviso rojo que explica el motivo en español.

---

## 1. Poner el capital con el que se presta

> **Por qué:** el sistema calcula "lo que tienes" a partir del capital que registras. Si intentas desembolsar un préstamo y caja y bancos no alcanzan, el sistema **lo rechaza** y te dice cuánto tienes. Registra primero el aporte de capital.

1. Menú **Contabilidad**.
2. Botón **Aporte o retiro de capital**.
3. Elige **Aporte**, monto `100000`, **En caja**, y pulsa **Registrar**.
4. **Qué debes ver:** el tablero de Contabilidad muestra *Efectivo en caja L 100,000.00*. En **Tablero** el *Capital total* también es L 100,000.00.

## 2. Registrar un cliente

1. Menú **Clientes** → **Nuevo cliente**.
2. Nombre, DNI (13 dígitos, ejemplo `0801-1990-12345`), teléfono (8 dígitos, ejemplo `99887766`) y dirección.
3. Marca la casilla del **aviso de privacidad** (es obligatoria: sin ella no se guarda).
4. **Guardar.**
5. **Qué debes ver:** el cliente aparece en la lista con el DNI enmascarado (`****-****-12345`). Es normal: por seguridad el DNI completo nunca se muestra.
6. **Prueba extra:** vuelve a registrar el mismo DNI. El sistema debe **rechazarlo** (no se permiten duplicados).

## 3. Crear un préstamo

1. Menú **Préstamos** → **Nuevo préstamo**.
2. **1. ¿A quién se le presta?** Elige el cliente.
3. **2. Condiciones y mora:**
   - **Monto del préstamo:** por ejemplo `10000`.
   - **Tasa de interés:** por ejemplo `5` (% por el periodo que elijas, normalmente mensual).
   - **Frecuencia de pago:** semanal, quincenal o mensual.
   - **Número de cuotas:** por ejemplo `4`.
   - **Forma de calcular el interés:** *Interés fijo* (siempre sobre el capital original), *Sobre saldo* (el interés baja a medida que se paga, cuota nivelada) o *Solo interés* (se paga solo el interés y el capital al final).
   - **Fecha de inicio:** hoy. (Para probar mora, pon una fecha de hace 40 días.)
   - **Mora por atraso:** cómo se castiga el atraso (porcentaje de lo vencido, por día, o monto fijo) y los **días de gracia**.
4. Abajo aparece la **simulación**: el plan de cuotas con fechas, el total a pagar y la **tasa efectiva anual (TEA)**, que es lo que realmente cuesta el préstamo.
5. **Aprobar préstamo.**
6. **Qué debes ver:** estado **Pendiente de firma**. Aprobar *no entrega el dinero*.

> Si la TEA supera el tope legal configurado, el sistema te obliga a escribir un motivo. Queda en la bitácora.

## 4. Contrato y entrega del dinero

1. En el préstamo, botón **Contrato y pagaré**: abre un PDF **ya lleno** con los datos del cliente y el plan. *(El texto legal es un borrador: debe revisarlo un abogado.)*
2. Botón **Desembolsar** → elige efectivo o transferencia → **Desembolsar**.
3. **Qué debes ver:** estado **Activo**. El capital en caja baja y el *prestado* sube (Tablero).

## 5. Cobrar una cuota y dar el recibo

1. En el préstamo activo: **Registrar pago**.
2. El monto ya viene con la cuota que toca. Elige la forma (efectivo, transferencia, depósito) y la fecha. En transferencia puedes anotar la referencia.
3. **Registrar.**
4. **Qué debes ver:** *Pago registrado* y un **recibo en PDF** con número (REC-000001…) y un **código QR**.
5. **Escanea el QR con el teléfono:** abre una página pública que dice **«Recibo auténtico»** con el monto y la fecha. Así cualquiera comprueba que el recibo no es falso.
6. **Enviar por WhatsApp** deja el mensaje escrito con los datos del recibo.
7. **Cómo se reparte un pago:** primero paga la **mora**, luego el **interés** y al final el **capital**, en las cuotas más antiguas primero. Se ve en el detalle de las cuotas.
8. **Prueba extra:** intenta cobrar *más de lo que se debe*. El sistema debe rechazarlo con un mensaje claro.

## 6. Un cliente atrasado: mora y cobranza

1. Para tener un préstamo atrasado, crea uno con **fecha de inicio de hace 40 días** y desembólsalo (pasos 3 y 4).
2. Menú **Cobranza**: aparecen los préstamos atrasados, del más urgente al menos urgente.
3. **Recordar por WhatsApp:** abre WhatsApp con el mensaje de cobro ya escrito.
4. **Registrar contacto** (aquí se anota cada intento de cobro):
   - **¿Cómo lo contactaste?** Llamada, WhatsApp, visita u otro medio.
   - **¿Qué pasó?** *No contestó*, *Hablamos*, *Prometió pagar* o *Se negó a pagar*.
   - Si **prometió pagar**, indica **cuándo** y **cuánto**. Escribe una nota con sus palabras. **Guardar contacto.**
5. **Qué debes ver:** en Cobranza, la columna **Último contacto** muestra la fecha, el medio y la promesa con su estado:
   - **Promesa pendiente:** todavía no llega la fecha.
   - **Promesa cumplida:** pagó lo prometido a tiempo (el sistema lo comprueba con los pagos reales: cuenta cualquier pago desde el día del contacto hasta la fecha prometida).
   - **Promesa incumplida:** pasó la fecha y no pagó.
6. En el detalle del préstamo, la tarjeta **Contactos de cobranza** guarda todo el historial. **No se puede editar ni borrar**: si hubo un error se agrega otro contacto.
7. El botón **Recalcular mora** (Tablero) pone al día la mora de todos los préstamos. También se calcula sola cada hora.

## 7. Liquidación anticipada («¿cuánto debo para cancelar hoy?»)

1. En un préstamo activo: botón **¿Cuánto para cancelar?**.
2. El sistema muestra el desglose: capital pendiente + interés vencido + interés de la cuota en curso (proporcional a los días) + mora. **El interés de las cuotas futuras se perdona.**
3. El botón **Cobrar L … y cerrar préstamo** cobra ese monto y cierra el préstamo (**Pagado**). Si el monto cambió mientras mirabas, el sistema avisa y no cobra.
4. *(La regla de cuánto interés perdonar es provisional: Mauricio debe confirmarla.)*

## 8. Prórroga de cuotas

1. En un préstamo activo: **Prórroga**.
2. Elige desde qué cuota, cuántos días correr (1 a 90) y si se **perdona la mora** pendiente. Escribe el **motivo** (obligatorio).
3. **Qué debes ver:** las fechas de esa cuota y las siguientes se corren. **No cambia lo que se debe**, solo cuándo se paga. Queda en la bitácora.

## 9. Revertir un pago equivocado

1. En el préstamo, tabla **Pagos y recibos** → **Revertir** (solo el dueño).
2. Escribe el motivo.
3. **Qué debes ver:** el pago original **no se borra**: se crea un **reverso** con monto negativo y el recibo queda **Anulado**. Es a propósito: el historial de dinero no se puede alterar, solo corregir con otro registro.

## 10. Solicitud de préstamo (precalificación)

1. Abre en el teléfono `…/aplicar/credito-inteligente` (sin iniciar sesión).
2. Llena el nombre, el teléfono, acepta el aviso (hay un enlace al **aviso de privacidad**) y responde las 5 preguntas.
3. En el sistema, menú **Solicitudes**: aparece la nueva con el resultado **aplica / revisar / no aplica** y **por qué**.
4. Decide tú. **Si decides en contra del resultado del sistema, te obliga a escribir una nota.** La decisión sobre una persona siempre es humana.

## 11. Portal del cliente y pago reportado

1. Menú **Clientes** → abre un cliente → **Dar acceso al portal**. Aparece su usuario y una **contraseña provisional que se muestra una sola vez**: cópiala.
2. En otra ventana (o en el teléfono) entra con esos datos. El cliente ve **solo lo suyo**: préstamos, cuotas, pagos.
3. En un préstamo suyo: **Reportar un pago**. Monto, forma, fecha y referencia. **Avisar mi pago.**
4. Como dueño, menú **Pagos reportados**: aparece pendiente. Un reporte **no mueve dinero** hasta que alguien lo aprueba.
   - **Aprobar:** se registra el pago real con su recibo.
   - **Rechazar:** exige una nota que el cliente puede leer.

## 12. Importar la cartera del cuaderno

1. Menú **Importar cartera**.
2. Descarga la **plantilla CSV**, llénala con los préstamos vivos (cliente, monto, condiciones y pagos ya recibidos) y súbela.
3. **Revisar:** muestra cada fila (capital que sigue prestado, atraso, si el cliente ya existe) **sin guardar nada**. Si hay errores, dice la fila y el motivo.
4. **Importar** guarda **todo o nada**.

## 13. Contabilidad

1. Menú **Contabilidad**: libro diario, balance de comprobación, estado de resultados y balance general.
2. Pestañas para cambiar de reporte; filtro **Desde / Hasta** para elegir el periodo.
3. **La regla de oro:** lo que tienes (caja + bancos + prestado) = lo que es tuyo (capital + utilidad). Si cuadra, se ve como *balanceado*.
4. Aportes y retiros de capital se registran aquí (paso 1).

## 14. Exportar tus datos y bitácora

1. Menú **Exportar datos**: tres descargas en **CSV** (abre en Excel o Google Sheets): **clientes**, **préstamos** y **pagos**. El DNI sale enmascarado.
2. Menú **Bitácora**: el historial de todo lo importante (quién, qué y cuándo). Arriba dice **«integridad verificada»**: cada registro está encadenado al anterior, y si alguien altera uno, se detecta.

## 15. Probar los otros roles

Cierra sesión y entra con cada usuario:

- **Cobrador:** ve Clientes, Préstamos, Cobranza, Mi ruta de hoy, Solicitudes y Simulador, **solo de su cartera** (no ve el Tablero). Puede cobrar y registrar contactos. **No** debe ver Contabilidad, Importar, Exportar, Bitácora ni Equipo, y no puede aprobar, desembolsar ni revertir.
- **Contador:** ve Contabilidad, Bitácora, Exportar y los listados (incluida Cobranza), pero **no puede cambiar nada**: no ve el botón de registrar contactos ni de cobrar.
- Menú **Equipo** (dueño): crear usuarios nuevos. La contraseña inicial debe tener al menos 10 caracteres.
- **Cambiar contraseña** (abajo a la izquierda) está disponible para cualquiera.

## 16. Sin internet (modo sin conexión)

1. Abre un préstamo activo con el sistema en línea.
2. Apaga el internet del equipo (o activa *Sin conexión* en las herramientas del navegador).
3. **Registrar pago** → **Registrar**: dice **«Cobro guardado sin conexión»**.
4. Vuelve a prender el internet: el cobro se envía solo y **no se duplica** (cada cobro lleva una clave única).

---

## 17. Funciones nuevas (30 de noviembre)

Entra como **dueño**.

1. **Cuentas para recibir pagos.** *Equipo → Agregar cuenta*: banco, titular y número. Debe aparecer «Visible al cliente». Prueba *Desactivar*: pasa a «Desactivada».
2. **Referencias.** Abre un cliente → *Agregar referencia* (nombre, teléfono, relación). Máximo 5. *Quitar* la borra.
3. **Control de caja.** Aprueba un préstamo mayor a lo que tienes en caja y bancos y pulsa *Desembolsar → Confirmar*: debe decir «No hay dinero suficiente» y cuánto tienes. Registra capital en *Contabilidad* y vuelve a intentar.
4. **Fiador.** En un préstamo pendiente de firma o activo → *Agregar fiador* (nombre, DNI, teléfono). El DNI sale enmascarado. Abre *Contrato y pagaré*: debe traer el bloque «Fiador» y su firma.
5. **Entrevista.** *Solicitudes* → abre una → marca los puntos de «Entrevista». Se guarda al marcar; cierra y vuelve a abrir para comprobarlo. No bloquea la decisión.
6. **Portal.** Da acceso al portal a un cliente, entra como ese cliente: debe ver **Dónde pagar** (con *Copiar*), *Descargar contrato* y el número de cada recibo como enlace al PDF.
7. **Documentos del cliente.** En la ficha de un cliente → *Subir archivo* (elige el tipo: DNI frente, reverso, domicilio u otro). Prueba con una foto grande del teléfono: se reduce sola y queda. Un archivo que no sea foto ni PDF se rechaza con un mensaje. *Quitar* pide confirmación.
8. **Contrato firmado.** En un préstamo → tarjeta «Contrato firmado» → *Subir archivo* con la foto o el PDF firmado. Solo el dueño sube y quita; el cobrador lo ve.
9. **Comprobante de pago.** Entra como cliente → *Reportar un pago* → adjunta la foto del comprobante. El personal lo ve como «Ver comprobante» en *Pagos reportados*, antes de aprobar. Un comprobante no se puede quitar.
10. **Bitácora.** Debe registrar «Cuenta de pago agregada», «Referencia agregada», «Fiador agregado», «Entrevista actualizada», «Archivo subido» y «Archivo quitado».

## 18. Funciones del cierre de R1 (30 de noviembre, noche)

Entra como **dueño** (salvo que se diga otro rol).

1. **Configuración.** Menú *Configuración*: escribe el nombre, RTN (14 dígitos), permiso municipal, dirección y teléfono → *Guardar cambios*. Abre el contrato o un recibo en PDF de un préstamo: debe salir esa información.
2. **Tope legal.** En *Configuración* pon un tope (por ejemplo 60) y guarda. En *Simulador* simula un préstamo con TEA mayor: debe avisar que supera el tope. Déjalo vacío para quitarlo.
3. **Valores iniciales.** Activa «Usar mis propios valores iniciales», cambia la tasa y las cuotas, guarda y abre *Nuevo préstamo*: debe abrir con esos valores.
4. **Pedidos de clientes.** Entra como cliente (portal) → *Pedir un préstamo* (monto, cuotas, frecuencia) → *Enviar pedido*. Como dueño, menú *Pedidos de clientes*: aparece con su situación; *Aprobar* o *Rechazar* (el rechazo exige motivo, que el cliente lee). En uno aprobado, *Crear préstamo* abre el formulario con lo pedido. El cliente puede *Retirar* un pedido que nadie ha revisado.
5. **Castigar.** En un préstamo activo → *Castigar*: pide motivo y confirmar. Después el préstamo queda «Castigado», sale de la cartera y *Contabilidad* muestra la pérdida.
6. **Constancia de cancelación.** En un préstamo pagado por completo → *Constancia de cancelación* (PDF). El cliente la baja desde su portal.
7. **Tablero.** En «Salud de la cartera» aparecen el **mayor deudor** (y qué parte de tu capital es) y la **liquidez** (cuántos días de desembolsos cubre tu caja).
8. **Restablecer contraseña.** *Equipo* → *Restablecer contraseña* de otra persona: aparece una provisional **una sola vez** y esa persona queda sin sesiones abiertas. (No lo hagas con tu propia cuenta: ahí usa *Cambiar contraseña*.)
9. **Copia completa.** *Exportar datos* → *Descargar copia completa (JSON)*. Ábrela: el dinero va en centavos y los documentos de identidad salen enmascarados.
10. **Bitácora.** Debe registrar «Configuración actualizada», «Pedido de préstamo…», «Préstamo castigado», «Constancia generada» y «Contraseña restablecida».

## 19. Guía de riesgo y conciliación bancaria (1 de diciembre)

Entra como **dueño**.

1. **Guía de riesgo.** Menú *Clientes* → abre un cliente. Entre los datos y las referencias aparece **Guía de riesgo**: el nivel (*Sin historial suficiente*, *Riesgo bajo*, *medio* o *alto*), los motivos con cifras (✓ a favor, ! en contra, • datos) y el desplegable **¿Cómo se calcula?** con las reglas exactas. Un cliente con menos de 3 cuotas vencidas sale «sin historial».
2. **La guía mejora al pagar.** En un cliente con una cuota vencida (riesgo medio por atraso), registra el pago de esa cuota y vuelve a abrir su ficha: el atraso de hoy desaparece de los motivos.
3. **En los pedidos.** Menú *Pedidos de clientes*: junto a «Su situación hoy» aparece el nivel y el motivo principal. El cliente, en su portal, **nunca** ve su propia guía.
4. **Conciliación.** Menú *Conciliación* (dueño y contador; el cobrador no la ve) → *Elegir archivo CSV* y sube el estado de cuenta que bajas de tu banco. Si no tienes uno a mano, crea un archivo `banco.csv` con estas líneas:
   - `Fecha,Descripción,Débito,Crédito`
   - `03/12/2026,TRANSFERENCIA MARIA LOPEZ,,"2,750.00"`
   - `04/12/2026,COMISION,25.00,`
5. Debe aparecer el resumen (entradas, ya registradas, avisos por aprobar, sin explicar) y cada entrada con su resultado: **Ya registrado**, **Aviso por aprobar** (con el botón *Aprobar pago*), **Dudoso** o **Sin explicar**. Las salidas (débitos) no se revisan.
6. **Repetir no duplica.** Aprueba un aviso desde ahí y sube el mismo archivo otra vez: esa entrada ahora sale **Ya registrado**. Del archivo no se guarda nada.
7. **Archivos con tildes.** Los de algunos bancos vienen en otra codificación; deben leerse igual (por ejemplo, «Crédito» y «Débito» como títulos).
8. **Límites.** Hasta 3,000 filas y 400 KB por archivo. Si te pasas, el sistema lo dice en español y no deja nada a medias: baja del banco un periodo más corto.

## 20. Ruta del día, ubicación al cobrar y alertas (1 de diciembre, tarde)

Entra como **dueño** (el cobrador ve «Mi ruta de hoy» y cobra, pero no ve las ubicaciones).

1. **Ruta del día.** Menú *Mi ruta de hoy*. Debe listar los préstamos con algo vencido o que vence hoy, en este orden: primero quien prometió pagar hoy, luego los atrasados (el de más días primero) y al final los que vencen hoy. Cada fila trae *Llamar*, *WhatsApp* y la dirección como enlace al mapa. Registra el pago de una cuota y vuelve a abrirla: ese cliente ya no aparece.
2. **Ubicación al cobrar.** En un préstamo → *Registrar pago*. Abajo hay una casilla **«Guardar mi ubicación en este cobro (opcional)»**, que **nunca viene marcada**. Márcala y registra el pago: el navegador te pregunta si permites la ubicación. Si dices que no, el cobro se registra igual y avisa que no se pudo leer.
3. **Verla.** Como dueño, en la tabla de pagos de ese préstamo aparece **«Ver dónde se cobró»**, que abre el mapa. Un pago hecho sin marcar la casilla no la tiene. El cobrador y el cliente **no** ven ese enlace.
4. **Alertas.** *Configuración* → **Alertas del tablero**: escribe «Máximo en una sola persona» (por ejemplo 30) y «Días mínimos de caja» (por ejemplo 7) → *Guardar cambios*. Abre el *Tablero*: si se pasan, salen avisos amarillos con la explicación. Vacía los dos campos, guarda, y los avisos desaparecen.
5. **Son avisos, no bloqueos.** Con los límites pasados, aún puedes aprobar préstamos y cobrar.

## 21. Cambios de uso (1 de diciembre, noche)

Entra como **dueño**.

1. **Capital.** *Contabilidad* → anota un aporte de capital de `200000`. Luego *Nuevo préstamo*: arriba del botón dice **«Disponible para prestar: L 200,000.00»**. Escribe un monto de `1000000`: aparece un aviso rojo y *Aprobar préstamo* queda apagado. Con `150000` sí deja aprobar. Después, intenta otro de `100000`: el disponible ya descuenta lo prometido.
2. **Capital agotado.** Entrega ese préstamo hasta que el disponible llegue a cero: en *Nuevo préstamo* sale «No hay capital disponible para prestar» con un enlace para registrar un aporte, y **ni un lempira** se deja aprobar.
3. **Pedidos de clientes.** Como cliente, pide un monto mayor a lo que tiene el prestamista: se niega con un mensaje que **no muestra cuánto capital tiene**. Como dueño, no puedes dar el visto bueno a un pedido que ya no cabe.
4. **Bitácora.** Menú *Bitácora*: cada evento dice qué pasó en una frase, por ejemplo «Se aportaron L 100,000.00 al capital, a la caja (efectivo), con fecha 30 nov 2026.», sin códigos.
5. **Campos numéricos.** En *Nuevo cliente*: el DNI solo acepta números y se corta en 13 dígitos (se escribe `0801-1990-12345`); el teléfono, en 8. En *Nuevo préstamo*: el monto no acepta letras («ocho mil» no entra) y limita a dos decimales; las cuotas y la tasa solo números.
6. **Tablero.** Ahora muestra lo esencial: capital, intereses, cobrado del mes, vencido, un resumen «De un vistazo», más atrasados, próximos 7 días y últimos pagos. El detalle explicado de *dónde está tu dinero* y la *salud de la cartera* está en *Contabilidad → Salud de la cartera*, junto al libro diario y el balance de comprobación.
7. **Teléfono.** En el navegador, F12 → modo dispositivo (o abre desde el celular): arriba hay una barra con el botón de menú (☰). Al tocarlo se abre un cajón con **todas** las opciones, y abajo: cambiar contraseña, modo oscuro y cerrar sesión. Se cierra solo al elegir una pantalla, con Esc o tocando afuera. En la computadora, con la ventana baja, el menú se desplaza y el pie con tu cuenta nunca se sale.
8. **Modo claro/oscuro.** El botón «Modo oscuro / Modo claro» está en el menú (y en el inicio de sesión). Se recuerda al volver a entrar. Si nunca lo tocas, sigue el modo de tu dispositivo.

## 22. Colores del modo oscuro (1 de diciembre, noche)

1. Activa el **modo oscuro** con el botón del menú. El botón verde **«Nuevo préstamo»** debe leerse (texto oscuro sobre el verde), y los botones rojos también.
2. El **menú lateral** es oscuro y sobrio: las opciones en gris verdoso suave, el nombre de tu cuenta en blanco, y la opción donde estás va resaltada con una marca verde a la izquierda.
3. Cambia entre claro y oscuro varias veces y recarga la página: se mantiene lo que elegiste.
4. La paleta y su explicación están en `docs/paleta-de-colores.md`.

## 23. Portada pública, solicitar acceso y administrador de plataforma (3 de diciembre)

1. **Portada.** Cierra sesión y abre la dirección del sistema. Debe verse la **portada con dos puertas**: «Soy prestamista» y «Necesito un crédito», con el aviso de que CrediSmart no presta dinero. Ya no te manda directo al inicio de sesión; ese está en **Iniciar sesión** (arriba a la derecha).
2. **Planes.** Menú **Planes**: cuatro planes (Prueba, Básico, Profesional, Empresarial) y un aviso que dice que hoy no hay cobro ni límites automáticos y que los precios están «a confirmar».
3. **Necesito un crédito.** Ofrece **Crear mi cuenta** y **Ya tengo cuenta** para comparar ofertas, y dice que hoy está en piloto con pocos prestamistas. También ofrece entrar al portal si ya tienes un prestamista.
4. **Solicitar acceso.** **Soy prestamista → Solicitar acceso**: llena el negocio, tu nombre, un correo, un teléfono (solo números), el departamento y acepta las condiciones. Al enviar dice «¡Recibimos tu solicitud!» y aclara que no es una aprobación. Si envías la misma solicitud con el mismo correo, el sistema lo rechaza.
5. **Administrador de plataforma.** Entra con la cuenta de administrador (ver `docs/operaciones/plataforma.md`): llegas directo a **Plataforma** y solo ves esa opción en el menú. Abre **Revisar** en la solicitud: aparecen los datos del negocio.
6. **Verificar.** Pulsa **Verificar y crear su espacio**: aparece el correo de acceso, una **contraseña provisional (se muestra una sola vez)** y la dirección `/l/<negocio>`. Cópialo.
7. **Primer ingreso del prestamista.** Cierra sesión y entra con ese correo y esa contraseña: ves un tablero vacío, solo suyo. En su menú **no** aparece Plataforma.
8. **El administrador no ve la cartera.** Como administrador, intenta abrir `/clientes` o `/prestamos`: el sistema no te deja (no tiene esos permisos).
9. **Rechazar.** Con otra solicitud, **Rechazar** exige escribir el motivo.
10. **Suspender.** **Plataforma → Prestamistas → Suspender** a un prestamista: ya no puede iniciar sesión ni usar su sesión abierta. **Reactivar** lo devuelve.
11. **Dirección del prestamista.** Abre `/l/<negocio>` sin sesión: muestra el nombre del negocio, «Pedir un préstamo» y «Ya soy cliente: entrar».

## 24. Un cliente de dos prestamistas (4 de diciembre)

1. Con dos prestamistas verificados (ver sección 23), registra un cliente en cada uno con **el mismo teléfono** (por ejemplo `99887766`) y dale acceso al portal a ambos. Antes esto daba error; ahora funciona.
2. Abre `/l/<primer-prestamista>` sin sesión: muestra el nombre del negocio. Toca **Ya soy cliente: entrar**: el inicio de sesión dice «Entras a …».
3. Entra con el teléfono y la contraseña provisional de **ese** cliente: ves solo lo de ese prestamista.
4. Cierra sesión y haz lo mismo con `/l/<segundo-prestamista>`: entras a la cuenta del otro prestamista, no a la anterior.
5. En el inicio de sesión general (`/login`), escribe ese teléfono repetido: el sistema **no te deja entrar** (no adivina de qué negocio eres) y debes usar la dirección de tu prestamista. Un teléfono que existe en un solo negocio entra igual que siempre.
6. Dentro del mismo prestamista, registrar dos cuentas con el mismo teléfono sigue rechazándose.

## 25. El mercado de ofertas (5 de diciembre)

Necesitas al menos dos prestamistas verificados **del mismo departamento** (ver sección 23; el departamento sale de su solicitud) y capital registrado en cada uno. El comando `db:mercado --yes` los deja armados en una base de pruebas (ver `docs/operaciones/plataforma.md`).

1. **Crear cuenta de solicitante.** En la portada, **Necesito un crédito → Crear mi cuenta** (`/credito/registro`): nombre, teléfono (solo números), contraseña de 10 o más caracteres y aceptar las condiciones. Al terminar dice «¡Tu cuenta está lista!».
2. **Entrar.** **Entrar** lleva a `/login?negocio=plataforma` y dice «Entras como solicitante de crédito». Con tu teléfono y contraseña llegas a **Mi solicitud de crédito**. No hay menú de gestión: solo lo tuyo.
3. **Publicar.** Escribe cuánto necesitas (por ejemplo 15,000), cuotas, cada cuánto pagarías, tu departamento y marca el consentimiento. Al publicar aparece «Todavía no hay ofertas». No puedes tener dos solicitudes abiertas a la vez.
4. **Aviso al prestamista.** Entra como dueño de un prestamista del **mismo departamento**: la campana del menú muestra un aviso. Uno de **otro** departamento no recibe nada.
5. **Ver la solicitud.** Menú **Mercado**: ves monto, cuotas, para qué y la zona. **No** ves el nombre, el teléfono ni el DNI de la persona.
6. **Hacer una oferta.** **Hacer una oferta**: elige tasa, si es sobre el monto o sobre saldo, cuotas y requisitos. Al enviar, la persona recibe un aviso. Solo puedes ofertar una vez por solicitud; **Retirar oferta** la quita.
7. **Comparar.** Como solicitante verás una tarjeta por oferta, ordenada por **costo real al año (TEA)**, con la primera cuota y el total a pagar. La etiqueta «La más baja» marca la de menor TEA: una tasa mensual más baja **no** siempre es la más barata.
8. **Elegir.** **Elegir esta oferta** pide tu DNI, tu dirección y aceptar entregarlos a **ese** prestamista. Si el prestamista ya no tiene capital o fue suspendido, el sistema lo explica sin revelar su capital.
9. **Traspaso.** El prestamista elegido recibe un aviso y ve el pedido en **Pedidos de clientes** con los datos de la persona; las otras ofertas quedan como «No elegida». El solicitante ve «Elegiste a …».
10. **Cancelar y caducar.** **Cancelar mi solicitud** la cierra y permite publicar otra. Una solicitud sin respuesta caduca a los 7 días.
11. **Teléfono.** En el teléfono, la barra de arriba del solicitante muestra la campana, **Contraseña** y **Salir**.

## 26. Cuentas: recuperar contraseña, copia y eliminación (5 de diciembre)

1. **Olvidó su contraseña (solicitante o dueño de prestamista).** Entra como administrador de plataforma → **Plataforma → Cuentas**, escribe el nombre, teléfono, correo o negocio y pulsa **Buscar**. Solo aparecen solicitantes y dueños (nunca otros administradores, personal ni clientes).
2. **Restablecer.** **Restablecer contraseña** muestra una provisional **una sola vez**: cópiala y entrégala por un medio seguro después de confirmar que es la persona. Con ella la persona entra y debe cambiarla desde **Contraseña**. Lo que tenía abierto se cierra y, si estaba bloqueada por intentos fallidos, queda libre.
3. **Constancia.** En la bitácora de la plataforma queda «ACCOUNT_PASSWORD_RESET» sin la contraseña.
4. **Suspender a un solicitante.** **Suspender** cierra sus sesiones, cancela su solicitud abierta (los prestamistas dejan de verla) y no lo deja entrar; **Reactivar** lo devuelve. Un dueño de prestamista no tiene este botón: a un prestamista se le suspende en la pestaña **Prestamistas**.
5. **Descargar mis datos.** Entra como solicitante: abajo, **Mi cuenta y mis datos → Descargar mis datos** baja un archivo con tu perfil, tus solicitudes con las ofertas que recibiste y tus avisos. No trae contraseñas.
6. **Eliminar mi cuenta.** **Eliminar mi cuenta** pide tu contraseña. Con una equivocada no pasa nada. Con la correcta: se cancela tu solicitud, se borran tu nombre, teléfono y avisos, se cierra la sesión y ya no se puede entrar. El mismo teléfono se puede usar para crear una cuenta nueva.
7. **Lo que ya entregaste.** Si habías elegido una oferta, tu ficha de cliente **sigue** en el prestamista: es de él.

## 27. Mercado completo: corregir ofertas, perfil y seguimiento (5 de diciembre)

1. **Corregir una oferta.** Como dueño de un prestamista, en **Mercado**, una solicitud donde ya ofertaste muestra **Corregir oferta** y **Retirar oferta**. **Corregir oferta** abre la ventana con tus condiciones actuales; cambia la tasa y pulsa **Guardar corrección**. La persona recibe un aviso («… corrigió su oferta») y la oferta muestra **Corregida el …**. El sistema vuelve a calcular la TEA y respeta tu tope de tasa.
2. **Volver a ofertar.** Si retiraste tu oferta, la solicitud vuelve a mostrar **Hacer una oferta**: se envía de nuevo (queda marcada como corregida). Mientras tu oferta está enviada, no puedes mandar una segunda: se corrige la que existe.
3. **Cuándo ya no se corrige.** Si la persona canceló, eligió otra oferta o la solicitud caducó, corregir dice que la oferta ya no está vigente.
4. **Perfil del prestamista.** Como solicitante, cada oferta dice el municipio y el departamento del prestamista y **desde cuándo está en CrediSmart**.
5. **Seguimiento del pedido.** Después de elegir una oferta, tu solicitud dice **Estado de tu pedido**: «está revisando tu pedido». Cuando el prestamista lo aprueba en **Pedidos de clientes**, cambia a «aprobó tu pedido: te contactará para firmar el contrato y entregarte el dinero» con la fecha; si lo rechaza, muestra **el motivo** y que puedes publicar una solicitud nueva.
6. Las solicitudes aceptadas **antes** de esta versión no tienen seguimiento (no se guardaba qué pedido se creó): solo dicen a quién elegiste.

## 28. Plataforma que se opera: planes, métricas y moderación (5 de diciembre)

1. **Plan del prestamista.** Como administrador de plataforma, **Plataforma → Prestamistas**: cada uno tiene un selector de **Plan**. Los que ya existían están en «Piloto (sin límites)»; los que se verifican desde ahora empiezan en **Prueba**. Cambiarlo queda en la bitácora.
2. **Lo ve el dueño.** Como dueño, **Configuración** muestra **Tu plan** con cuánto usa: préstamos abiertos (por firmar o activos) y usuarios del equipo. Lo que está lleno se marca en rojo.
3. **Límite de usuarios.** Con el plan **Prueba** (1 usuario), en **Equipo** intenta crear un cobrador: el sistema lo impide y dice «Tu plan Prueba permite hasta 1 usuario…». Sube el plan a **Básico** y vuelve a intentar: ahora sí.
4. **Límite de préstamos.** En **Prueba** (3 préstamos abiertos), el cuarto préstamo nuevo se rechaza con el mismo tipo de mensaje. Importar una cartera que no cabe en el plan avisa ya en la vista previa. Lo que ya existe sigue funcionando: cobros, recibos y reportes no se bloquean.
5. **Métricas.** **Plataforma → Mercado**: prestamistas verificados, personas que buscan crédito, % de solicitudes con oferta, % que terminó en una elección, TEA promedio ofrecida y elegida, tiempo hasta la primera oferta, y **oferta y demanda por departamento** (marca «Sin prestamistas: nadie responde» donde hay solicitudes y ningún prestamista). Son solo números: no aparece ningún nombre.
6. **Moderación.** Abajo, **Solicitudes abiertas** muestra quién publicó cada una y su texto. **Cerrar** pide un motivo (mínimo 5 letras). La persona recibe el motivo en su campana, los prestamistas dejan de verla y puede publicar otra. Queda en la bitácora.

## 29. Diseño adaptable, barra superior e instalar la app (5 de diciembre)

1. **Barra superior.** En cualquier tamaño, arriba a la derecha están la **campana**, el **modo claro/oscuro** y tu **cuenta** (un círculo con tus iniciales y tu nombre). El menú de la izquierda solo tiene las pantallas.
2. **Tu cuenta.** Al tocarla aparece tu nombre y tu rol, **Cambiar contraseña** y **Cerrar sesión** (en rojo). Se cierra al tocar fuera o con Escape.
3. **Avisos.** La campana abre la lista hacia abajo, sin salirse de la pantalla; cada aviso dice cuándo llegó («hace 5 min», «hace 3 h» o la fecha). Se cierra al tocar fuera o con Escape.
4. **Teléfono (menos de 560 px).** El menú se abre con ☰ como un cajón. La cuenta y los avisos ocupan el ancho de la pantalla. Los números del tablero van de dos en dos. Las pestañas (por ejemplo, en Plataforma) se desplazan de lado. Nada se sale por los costados.
5. **Tableta.** Los números van 2 y 2 y las tablas del tablero, una debajo de otra, sin cortarse.
6. **Instalar la app.** En Chrome o Edge (computadora o Android), cuando el navegador lo permite aparece **Instalar la app** dentro del menú de tu cuenta; también sirve el ícono de instalar de la barra de direcciones. En iPhone: **Compartir → Agregar a inicio**. Una vez instalada se abre en su propia ventana, con el ícono de CrediSmart.

## 30. Listas por páginas (5 de diciembre)

1. **Préstamos, Clientes, Bitácora, Pedidos de clientes, Solicitudes, Pagos reportados**, y en Plataforma **Solicitudes, Prestamistas** y **Mercado → Solicitudes abiertas**, y el **Mercado** del prestamista muestran **25 por página**.
2. Abajo de la lista aparece «1–25 de N» con **Anterior** y **Siguiente** (solo si hay más de una página). Al pasar de página, la pantalla vuelve arriba.
3. Al cambiar de pestaña o de filtro (por ejemplo, de «Todos» a «Activos»), la lista vuelve a la primera página.
4. **Cobranza** sigue mostrando a todos los atrasados juntos (sus totales los necesitan) y el tablero no cambia: ya muestra solo un resumen.
5. Buscar un cliente cuenta solo los que coinciden: «1–3 de 3».

## 31. Facturación de la suscripción (5 de diciembre)

1. **Precios.** Como administrador de plataforma, **Plataforma → Facturación → Precio mensual de cada plan**: escribe, por ejemplo, Básico 500 y deja vacío Prueba (queda «por confirmar»). **Guardar precios**. Abre `/planes` sin sesión: Básico dice «L 500.00 al mes» y los demás «Precio: a confirmar».
2. **Emitir.** **Emitir las facturas de un mes** (el mes actual por omisión): dice cuántas facturas nuevas, cuántas ya estaban y cuántas no se facturan (piloto o plan sin precio). Emitir otra vez el mismo mes **no duplica**. No deja emitir un mes futuro.
3. **Aviso.** El dueño de un prestamista facturado recibe en la campana «Factura de diciembre de 2026: L 500.00».
4. **Lo que ve el prestamista.** Como dueño, **Configuración → Mi suscripción**: su plan y precio, el saldo pendiente y sus últimas facturas. Un prestamista piloto lee «por ahora no se te factura».
5. **Cobrar.** En **Facturas**, **Registrar pago**: fecha (no futura), cómo pagó y referencia. Pasa a «Pagada» y no se puede cobrar dos veces. Queda en la bitácora.
6. **Anular.** **Anular** exige un motivo; una anulada ya no se cobra.
7. **Vencidas.** Una factura pendiente que pasó su fecha (10 días después de emitida) aparece como **Vencida** para el administrador y para el dueño. **Nadie se suspende solo**: el administrador decide en «Prestamistas».

## 32. Correo: recuperar la contraseña y avisos (5 de diciembre)

Solo con el correo encendido (variables de Brevo en el servidor). Sin ellas, «¿Olvidaste tu contraseña?» no aparece y «Mi correo» dice que el envío todavía no está activo.

1. **Mi correo.** Entra con cualquier cuenta, abre el menú de la cuenta (arriba a la derecha) → **Mi correo**. Escribe un correo tuyo → **Enviarme un código**. Llega un correo con 6 dígitos (revisa spam). Escríbelo → **Comprobar**: aparece «Comprobado». Un código equivocado lo rechaza; después de 5 intentos hay que pedir otro.
2. **Avisos por correo.** Con el correo comprobado, marca **Recibir mis avisos también por correo**. Provoca un aviso (por ejemplo, que un prestamista haga una oferta a tu solicitud): llega a la campana **y** al correo, con un botón que abre CrediSmart. Desmárcalo y ya no llegan por correo.
3. **¿Olvidaste tu contraseña?** Cierra sesión. En el inicio de sesión, **¿Olvidaste tu contraseña?** → tu correo → **Enviarme el enlace**. Con un correo que no existe la pantalla dice exactamente lo mismo (no delata quién está registrado). Abre el enlace del correo, elige una contraseña nueva: la vieja deja de servir, se cierran las sesiones abiertas y llega un correo avisando del cambio. El mismo enlace no sirve dos veces, ni después de 30 minutos.

## 33. Verificación en dos pasos (6 de diciembre)

Necesitas una app autenticadora en el teléfono (Google Authenticator, Microsoft Authenticator, Authy, 1Password o Bitwarden). No necesita correo ni ninguna cuenta externa.

1. **Activarla.** Entra con una cuenta de dueño, abre el menú de la cuenta → **Mi seguridad** → **Empezar**. Escanea el código QR con la app (o escribe la clave a mano) y escribe el código de 6 dígitos → **Activar**. Aparecen **10 códigos de respaldo**: cópialos o descárgalos, marca «Ya guardé…» y **Listo**. No se vuelven a mostrar.
2. **Entrar con ella.** Cierra sesión y entra de nuevo: después de la contraseña pide el **código de verificación**. Un código equivocado lo rechaza; con 5 equivocados la cuenta se bloquea 15 minutos. El código de la app cambia cada 30 segundos y **no sirve dos veces** (si acabas de usar uno, espera al siguiente).
3. **Código de respaldo.** Vuelve a entrar y, en lugar del código de la app, escribe uno de los de respaldo (con o sin guion). Entra; ese código ya no sirve. En **Mi seguridad** ves cuántos te quedan y puedes crear otros nuevos (los anteriores dejan de servir).
4. **Desactivarla** (solo si tu rol no la exige): **Mi seguridad → Desactivar**, con tu contraseña y un código.
5. **Administrador de plataforma.** Entra con la cuenta de plataforma: antes de ver nada aparece **«Activa la verificación en dos pasos»**. Sin activarla no se puede usar nada más. Una vez activa, **no** se puede desactivar.
6. **Perdió su teléfono.** Con la cuenta del dueño: **Equipo** → en la fila de alguien con «Activada» → **Quitar dos pasos** → confirmar. Esa persona queda sin sesiones y entra solo con su contraseña. Desde **Plataforma → Cuentas** la plataforma hace lo mismo con un dueño o solicitante. En la **Bitácora** queda anotado.

## 34. Cartera de cada cobrador (6 de diciembre)

Necesitas el dueño y un cobrador (en la demo: `cobrador@credismart.app`). Si cargaste el escenario con `db:reiniciar`, el cobrador ya tiene 6 de los 10 clientes y los otros 4 están sin cobrador.

1. **Asignar.** Como dueño: **Clientes**. Cada fila dice quién cobra («Sin cobrador» si nadie). Marca varios clientes → **Asignar a un cobrador** → elige a la persona → **Guardar**. También se cambia de uno en uno desde la ficha del cliente (**Cobrador → Cambiar**). El filtro **Cartera** muestra solo los de un cobrador o los «Sin cobrador».
2. **Lo que ve el cobrador.** Entra como cobrador: empieza en **Mi ruta de hoy** (no hay Tablero). En **Clientes**, **Préstamos** y **Cobranza** solo salen los de su cartera. Pega en la barra de direcciones el enlace de un cliente que no es suyo: dice que no existe. Si registra un cliente nuevo, queda en su cartera.
3. **Pasar la cartera.** Como dueño: **Equipo** → en la fila del cobrador, **Pasar su cartera** → elige a otro (o «Sin cobrador»). Todos sus clientes cambian de golpe; el cobrador anterior ya no los ve. En la **Bitácora** queda «PORTFOLIO_REASSIGNED».
4. **Resultados.** Como dueño o contador: **Cobranza**, al final, **Resultados por cobrador**: clientes, préstamos activos, lo que deben, lo atrasado y lo cobrado en el mes (cambia el mes con el selector). «Sin cobrador» junta lo que nadie tiene asignado, así las filas suman el negocio.

## 35. Pagar la suscripción por transferencia (6 de diciembre)

Necesitas el administrador de plataforma y un prestamista con plan de precio mayor que cero y una factura emitida (Plataforma → Facturación → Emitir las facturas del mes).

1. **Cuentas.** Como administrador: Facturación → **Cuentas de CrediSmart para recibir pagos** → Agregar cuenta (banco, titular, número).
2. **Avisar.** Como dueño del prestamista: Configuración → **Mi suscripción**. Aparece **Cómo pagar** con la cuenta y su botón *Copiar número*. En la factura pendiente toca **Ya pagué**: fecha, número de la transferencia y, si quieres, la foto del comprobante → **Avisar mi pago**. La factura muestra «Aviso por revisar» y ya no ofrece avisar otra vez.
3. **Revisar.** Como administrador: la campana avisa y en Facturación → **Avisos de pago por revisar** ves el aviso con su comprobante («Ver comprobante»). **Confirmar pago**: la factura queda pagada y el dueño recibe «Tu pago fue confirmado». O **Rechazar** con un motivo: el dueño lo lee y puede avisar de nuevo.

## 36. Marca del prestamista (6 de diciembre)

1. Como dueño: Configuración → **Marca de tu negocio**. Elige un color (si es muy claro, el sistema lo rechaza porque el texto blanco no se leería) y **Guardar color**. Sube tu logo (PNG o JPG): un SVG o un PDF se rechazan.
2. Abre `/l/tu-direccion` (sin iniciar sesión, por ejemplo en una ventana privada): sale tu logo y tu color; también en el inicio de sesión de ese enlace.
3. Registra un cobro y baja el recibo en PDF: lleva tu logo y tu color. Igual el contrato y la constancia de cancelación.
4. **Usar el de CrediSmart** y **Quitar el logo** vuelven todo a como estaba.

## 37. Constancia de pagos (6 de diciembre)

1. Como dueño: la ficha de un cliente con cuotas vencidas o un préstamo pagado → **Constancia de pagos → Emitir constancia**. Sale un código de 12 caracteres. Un cliente sin historial da un aviso claro.
2. **Ver e imprimir** abre `/constancia/<código>`: nombre de pila con inicial, quién la emitió y los hechos; sin DNI ni teléfono. Ábrela sin iniciar sesión: funciona igual.
3. Dale acceso al portal a ese cliente: en **Mis constancias de pagos** ve su código y puede **Anular**; el enlace público pasa a «Constancia anulada».
4. Como solicitante del mercado, con una solicitud abierta: escribe el código en **¿Tienes una constancia de pagos?** → **Adjuntar**. Un prestamista de la zona la ve en el Mercado (hechos y quién la emitió, nunca el nombre). **Quitar mi constancia** la retira.

## 38. Claves de API para otros sistemas (7 de diciembre)

1. Como dueño: Configuración → **Conexión con otros sistemas** → **Crear clave** → nombre «Prueba» → **Crear clave**. Sale la clave completa (`cs_live_…`) **una sola vez**; **Copiar un ejemplo para probarla** copia un comando `curl` listo. Marca «Ya guardé la clave» y **Listo**: la clave ya no aparece en ninguna parte, solo su comienzo.
2. Pega el comando en una terminal: devuelve el resumen del negocio en JSON. Prueba también `/api/v1/integration/loans` y `/api/v1/integration/borrowers`: los clientes salen sin teléfono ni dirección y con el DNI enmascarado.
3. Con la misma clave pide `/api/v1/loans`: responde **401** (la clave no abre la aplicación). Sin la clave, o con una inventada: **401** con el mismo mensaje.
4. En la lista, **Revocar** → confirma. Repite el comando: ahora responde **401**. La Bitácora muestra «API_KEY_CREATED» y «API_KEY_REVOKED» (sin la clave).
5. Crea 5 claves: el botón **Crear clave** se desactiva hasta que revoques una.

## 39. Lectura de comprobantes (7 de diciembre)

1. Como cliente del portal: **Reportar un pago** → adjunta la **foto** de un comprobante de transferencia (JPG o PNG) → **Leer el comprobante**. La primera vez dice «Preparando el lector…» (descarga unos 6 MB) y luego «Leyendo… %».
2. Aparece «Esto es lo que leí en la foto. Revísalo: puede tener errores» con monto, fecha y referencia. **Nada se llenó todavía.** **Usar estos datos** los pasa al formulario (y puedes corregirlos); **Descartar** no cambia nada.
3. Con una foto borrosa o un PDF: dice que no pudo leer datos claros (o que un PDF no se lee) y puedes escribirlos tú.
4. Como dueño: Configuración → **Mi suscripción** → **Ya pagué** → adjunta la foto: igual, y además avisa si el monto leído no es el de la factura.
5. Apaga el internet después de la primera lectura: sigue leyendo, porque la lectura es en tu equipo (la foto no se envía a ningún servidor para leerla).

## Qué mirar para saber que todo está bien

- El **Tablero** siempre cuadra: *Capital total = caja y bancos + prestado*.
- Cada pago tiene su **recibo** y el QR lo confirma.
- Nada de dinero se borra: se corrige con un registro nuevo.
- La **Bitácora** muestra «integridad verificada».
- Los usuarios sin permiso **no ven** las opciones prohibidas, y si insisten, el sistema responde que no tienen acceso.

## Si algo falla

Anota: qué pantalla, qué hiciste, qué esperabas y qué pasó (con captura si puedes). Con eso se corrige rápido.
