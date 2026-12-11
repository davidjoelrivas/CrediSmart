# Guion de la demostración (feria, 5 minutos)

Siempre con **datos de ejemplo**. Nunca mostrar datos de clientes reales. La presentación está en [`presentacion.html`](presentacion.html) (se abre sin internet; flechas ← →).

## Antes de empezar (10 minutos antes)

1. Abre la dirección pública del sistema y **espera a que cargue**: el plan gratuito de la nube se duerme y puede tardar hasta 1 minuto.
2. Ten abiertas tres ventanas con la sesión iniciada (así no escribes contraseñas frente al público):
   - **Plataforma:** la cuenta de administrador de plataforma.
   - **Prestamista:** el dueño de un prestamista de ejemplo de Copán.
   - **Quien pide crédito:** una cuenta de solicitante (`/login?negocio=plataforma`).
3. Ten el teléfono a la mano para escanear un recibo.

## La historia en 6 pasos

**1. El problema (30 s).** «Del lado del prestamista: cuaderno, calculadora y sin recibos. Del lado de quien pide: no sabe cuánto le va a costar, porque cada uno anuncia la tasa a su manera.»

**2. Quien pide publica (40 s).** En la ventana del solicitante, publica cuánto necesita, en cuántas cuotas y su departamento, y acepta que un **resumen** lo vean prestamistas verificados. «Nadie ve todavía su nombre, su teléfono ni su DNI.»

**3. El prestamista responde (40 s).** En **Mercado**, el prestamista ve la solicitud sin datos personales y hace una oferta. «El costo real al año lo calcula el sistema, igual para todos.»

**4. Comparar y elegir (60 s).** De vuelta en el solicitante: las ofertas salen ordenadas por costo real. Señala que «3.5 % al mes» sobre el monto cuesta más que «4 % al mes» sobre saldo. Elige la más barata, entrega DNI y dirección **solo** a ese prestamista.

**5. Sigue el flujo de siempre (60 s).** El prestamista recibe el aviso y el pedido en **Pedidos de clientes**, lo aprueba, y el solicitante ve «aprobó tu pedido». Muestra un cobro con **recibo y QR**, y escanéalo: «Recibo auténtico».

**6. La plataforma (40 s).** En **Plataforma → Mercado**: % de solicitudes con oferta, % que terminó en elección, TEA ofrecida frente a elegida y oferta y demanda por departamento. «Quien pide nunca paga; el prestamista paga una suscripción según su plan.»

## Lo nuevo: casas comerciales, empresas con planilla y la red de confianza (3 minutos)

Requiere los datos de ejemplo de `db:reiniciar` (el negocio con la alerta) y de `db:mercado` (Comercial La Económica con su catálogo y la Cooperativa Empleados Copán con su planilla). Ten abiertas una cuarta ventana con la casa comercial (`ventas@comercial-laeconomica.com`) y una quinta con la cooperativa (`rrhh@cooperativa-copan.com`).

- **Antes de registrarse:** en la portada, **¿Cuánto te costaría?** calcula total, cuota y TEA con 3 ofertas reales del mercado. «Es una referencia, no una oferta.»
- **El ranking (`/ranking`):** negocios verificados ordenados por su Índice de Confianza, con los pesos a la vista. «Nadie paga por aparecer ni por subir.»
- **Arma tu sistema (`/planes`):** marca y desmarca módulos y el total cambia. En el negocio, **Configuración → Mi sistema** muestra qué tiene encendido. «Un módulo apagado lo bloquea el servidor, no solo el menú.»
- **La casa comercial:** su menú dice **Ventas a plazos**. En **Catálogo**, **Vender** una refrigeradora con prima a un cliente; el crédito queda «pendiente de entrega». **Entregar el artículo** (la prima en efectivo): «no salió dinero de caja». En **Contabilidad** aparece la línea **Ventas a plazos**.
- **La empresa que cobra por planilla:** entra con `rrhh@cooperativa-copan.com` (la contraseña provisional la imprime `db:mercado` al cargar la empresa). Su menú dice **Colaboradores** y **Créditos**. En **Planilla**, la del 30 de noviembre ya está aplicada, con un recibo por colaborador. Elige **15 dic**: salen los seis, con lo que se descuenta a cada uno por código de empleado; como es una fecha futura, se revisa y se manda el CSV, pero todavía no se aplica. Toca **Descargar CSV para Recursos Humanos**. Luego elige **Hoy** y toca **Aplicar planilla** (si la empresa se cargó entre el 1 y el 14 de diciembre, el 12 salen cinco: la cuota del sexto vence el 14): «un cobro por colaborador, cada uno con su recibo y su asiento, de una vez; si la aplico otra vez, no cobra de nuevo».
- **La alerta de incumplimiento:** en el negocio de ejemplo, **Clientes → Nuevo cliente** con el DNI **0000-1994-00111** (Kevin Josué, castigado y reportado; es ficticio). Aparece la alerta: un conteo, sin quién reportó ni el monto. «El sistema avisa y pide un motivo; decide una persona.»

## Si sobra tiempo: lo que el prestamista tiene además (2 minutos)

Cada punto es una pantalla que ya existe (ver [`guia-pruebas-manuales.md`](guia-pruebas-manuales.md) §34 a §39):

- **Su marca (§36):** en **Configuración → Marca de tu negocio** sube un logo y elige un color; muestra `/l/su-direccion` y un recibo con su marca. Quita el logo al terminar.
- **Cobradores con su cartera (§34):** en **Cobranza → Resultados por cobrador** se ve lo que logra cada uno; un cobrador solo ve sus clientes.
- **Constancia de pagos (§37):** (el negocio de ejemplo ya trae dos, de Luis Enrique y Carlos Alberto; el comando las imprime al reiniciar) en la ficha de un cliente con historial, **Emitir constancia**; abre `/constancia/<código>` sin iniciar sesión: «sin DNI ni teléfono; el cliente la puede anular».
- **Comprobante que se lee (§39):** en el portal de un cliente, **Reportar un pago**, sube la foto de una transferencia y toca **Leer el comprobante**. Di la verdad: «sugiere, la persona confirma; las fotos malas se leen mal; la foto no sale de su teléfono».
- **Conexión con la contabilidad (§38):** en **Configuración → Conexión con otros sistemas** crea una clave (se muestra una sola vez) y úsala con el ejemplo para copiar; revócala y vuelve a probar: deja de servir.

## Si preguntan…

| Pregunta | Respuesta honesta |
|---|---|
| ¿Ya se usa con dinero real? | Se construyó con el flujo real de un prestamista piloto en Copán. Antes de usarlo con dinero real y abrir el mercado al público, un abogado debe revisar las condiciones, el aviso de privacidad y el contrato. |
| ¿Cómo ganan dinero? | Suscripción mensual del negocio, en dólares: por plan (los límites ya se aplican) o armando su sistema con el núcleo y los módulos que use. Los precios se confirman con los pilotos; la plataforma elige por negocio si la factura sale por plan o por módulos (con el detalle línea por línea), y el cobro no es automático. |
| ¿No es ilegal compartir quién no paga? | La persona lo acepta, se le avisa, puede disputarlo, la alerta se quita al pagar y vence a los 2 años; el otro negocio ve un conteo, sin monto ni quién reportó. Se parece a una central de riesgo, así que un abogado debe validarlo antes de usarlo con datos reales. |
| ¿Y si el artículo se vende de contado? | No es una venta a plazos: la casa comercial lo cobra como siempre. CrediSmart lleva lo que se paga en cuotas y, si el negocio quiere, las existencias y la ganancia de cada artículo; no lleva compras a proveedores ni factura fiscal. |
| ¿Y si Recursos Humanos descontó menos? | La planilla se aplica completa. A quien se le descontó menos, se le revierte su pago (con motivo) y se registra lo que de verdad se descontó como un pago normal; aplicar otra vez esa fecha no lo vuelve a cobrar. El sistema no revisa el tope legal de deducción del salario: eso lo decide Recursos Humanos. |
| ¿Qué pasa con los datos de la persona? | Los prestamistas ven solo un resumen. El DNI y la dirección llegan únicamente al que la persona elige, con su consentimiento. Puede descargar sus datos o eliminar su cuenta. |
| ¿Cómo saben que la TEA es justa? | La calcula el mismo motor que genera las cuotas y los recibos, con pruebas automáticas; el prestamista no la escribe. |
| ¿Por qué no usaron un ORM? | Es la restricción del curso; usamos PostgreSQL con SQL escrito a mano para controlar triggers, índices y seguridad por fila. |
| ¿Qué falta? | El cobro automático con tarjeta (hoy la suscripción se paga por transferencia y la plataforma la confirma), conectar la planilla con el sistema de nómina de la empresa (hoy se intercambia un CSV), avisos por WhatsApp o SMS, un dominio propio y sumar más negocios piloto. Los correos (recuperar la contraseña y avisos) ya funcionan en producción. Y la revisión legal de un abogado. |
