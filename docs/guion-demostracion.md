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
| ¿Cómo ganan dinero? | Suscripción del prestamista por plan (los límites ya se aplican en el sistema). Los precios se confirman con los pilotos; el cobro todavía no es automático. |
| ¿Qué pasa con los datos de la persona? | Los prestamistas ven solo un resumen. El DNI y la dirección llegan únicamente al que la persona elige, con su consentimiento. Puede descargar sus datos o eliminar su cuenta. |
| ¿Cómo saben que la TEA es justa? | La calcula el mismo motor que genera las cuotas y los recibos, con pruebas automáticas; el prestamista no la escribe. |
| ¿Por qué no usaron un ORM? | Es la restricción del curso; usamos PostgreSQL con SQL escrito a mano para controlar triggers, índices y seguridad por fila. |
| ¿Qué falta? | El cobro automático con tarjeta (hoy la suscripción se paga por transferencia y la plataforma la confirma), avisos por WhatsApp o SMS, un dominio propio y sumar más prestamistas piloto. Los correos (recuperar la contraseña y avisos) están construidos y se encienden al conectar el proveedor de correo. Y la revisión legal de un abogado. |
