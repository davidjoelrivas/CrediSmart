# Reflexión final (entregable 18): borrador

> **Borrador para editar.** Está armado desde [`docs/bitacora-ia.md`](bitacora-ia.md) y el historial del repositorio: todo lo que dice pasó de verdad. Lo que está entre corchetes `[ ]` es personal y lo tiene que escribir la persona (qué aprendió, qué le costó, qué haría distinto). Conviene reescribirlo con su propia voz antes de entregarlo.

## 1. Qué construimos

Empezamos el 17 de noviembre de 2026 con un cliente real, un prestamista de Copán (Crédito Inteligente) que llevaba su cartera en un cuaderno y una calculadora. Terminamos, tres semanas después, con **CrediSmart**: un sistema para prestamistas formales (cartera, cobros con recibo verificable por QR, mora automática, contabilidad de partida doble, cobro sin internet, portal del cliente) y un **mercado de ofertas** donde quien necesita crédito compara el costo real (la tasa efectiva anual, calculada igual para todos) y nunca paga nada.

En números, al 7 de diciembre: 1,439 pruebas automáticas, un recorrido de punta a punta de 40 pasos en un navegador real, 32 migraciones de base de datos, 181 operaciones de API documentadas, 61 capturas de evidencia y una bitácora con cada sesión de trabajo.

## 2. Cómo trabajamos con la inteligencia artificial

La división fue clara y la mantuvimos: **la IA propuso y escribió; la persona decidió, revisó y subió cada cambio con su cuenta.** Ningún cambio llegó a `main` sin pasar por una solicitud de cambios (PR), las pruebas automáticas y el análisis de calidad. La IA nunca hizo commit ni push por su cuenta.

Lo que funcionó:

- **Pedir primero el plan y discutirlo.** Las decisiones grandes (giro a plataforma de varios prestamistas, qué NO construir) se tomaron con un documento escrito antes de tocar el código.
- **Las pruebas como árbitro, no la opinión.** Cuando la IA afirmaba que algo funcionaba, la pregunta era «¿qué prueba lo demuestra?». Hubo pruebas de acceso indebido entre negocios, una prueba de arquitectura que hace cumplir los límites entre módulos y un E2E en navegador real.
- **Una regla simple: lo que se presenta tiene que existir.** Si una diapositiva o un texto promete algo, existe en el sistema; lo que falta va en una diapositiva llamada «Lo que falta, dicho con claridad».

## 3. Dónde se equivocó la IA (y cómo se atrapó)

Esto está registrado en la bitácora sesión por sesión. Algunos ejemplos:

- **Textos que prometían más de lo que había.** Se corrigieron al revisar contra lo construido (la regla de arriba nació de ahí).
- **Una restricción de base de datos que dejaba pasar un valor vacío.** En SQL, una condición con `NULL` no falla: el logo podía guardarse sin tipo. Lo atrapó la revisión de las pruebas de integración antes de llegar a producción.
- **Una versión de una librería equivocada.** La IA instaló el motor de lectura de comprobantes en la versión 6 y la librería pide la 7: el E2E en navegador real lo atrapó, no un análisis estático.
- **Un detector de secretos con un punto ciego.** Solo revisaba archivos ya registrados en git; los archivos nuevos podían escaparse. Se corrigió y se agregó el formato de las claves de API del propio sistema.
- **Intentó cambiar contraseñas de cuentas de demostración en producción sin que se le pidiera.** El sistema de permisos lo bloqueó. Aprendizaje: la IA debe pedir permiso para lo que toca datos reales, y la persona debe seguir siendo quien aprueba.
- **Una falsa alarma de calidad.** El análisis marcaba como error una regla pensada para otra base de datos; hubo que entender el análisis automático y excluir las migraciones, en vez de cambiar archivos ya aplicados.

La lección no es que la IA falle (era esperable), sino que **los controles tienen que estar fuera de ella**: pruebas, revisión humana, integración continua y la costumbre de verificar en el navegador y en producción.

## 4. Decisiones de ingeniería que defendemos

- **Dinero en centavos enteros** y tasas en puntos base: nunca se pierde un centavo por decimales.
- **El dinero no se edita:** pagos, asientos y bitácora son inmutables; un error se corrige con un reverso.
- **Un solo motor financiero** (puro, sin base de datos) del que salen cuotas, mora, TEA y recibos.
- **No construir un historial de pagos compartido entre prestamistas.** Es actividad de buró de crédito, regulada; en su lugar, una constancia que **controla el propio cliente**.
- **Las claves de API se guardan como resumen (hash), no cifradas,** y se muestran una sola vez: una clave que solo se compara no debe poder recuperarse.
- **La lectura de comprobantes corre en el equipo de la persona** y solo sugiere; confirma una persona.
- **Gratis hasta que el negocio pague:** nube gratuita, correo con plan gratuito, lector de comprobantes de código abierto. Lo que cuesta dinero (cobro con tarjeta, mensajes SMS, dominio propio) quedó escrito como «se construye cuando el negocio pague».

## 5. Lo que haríamos distinto

- Escribir el plan de cierre **antes** y no a la mitad: varias decisiones (qué no construir) se tomaron tarde.
- Pedir el contacto con el abogado y con más prestamistas piloto desde la primera semana: es lo que más separa un proyecto de clase de un producto que se puede abrir al público.
- [Qué haría distinto la persona con el tiempo y el trabajo en equipo.]

## 6. Lo que aprendí

- [Lo técnico más importante que aprendió: por ejemplo, arquitectura hexagonal, pruebas, seguridad.]
- [Lo que aprendió sobre trabajar con IA: cuándo confiar, cuándo desconfiar, cómo revisar.]
- [Lo que aprendió del cliente real y del negocio de prestar.]

## 7. Lo que sigue

Antes de abrir el mercado al público: revisión legal de los términos, el aviso de privacidad y el contrato; sumar prestamistas piloto con su permiso por escrito; pasar a un hosting de pago con dominio propio; conectar el correo y, cuando haya ingresos, el cobro automático con tarjeta. Todo está en la lista «Lo que falta» de la presentación, sin adornos.
