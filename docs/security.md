# Seguridad de CrediSmart

Este documento resume cómo está protegido el sistema, ordenado según el estándar **OWASP ASVS nivel 1** (la lista de revisión de seguridad de aplicaciones web más usada). Es una autoevaluación honesta: dice qué cumple, qué cumple a medias y qué falta. No es una auditoría externa.

**Leyenda:** ✅ cumple · 🟡 cumple en parte · ⬜ pendiente

## Resumen

| Área (ASVS) | Estado | En una frase |
|---|---|---|
| V2 Autenticación | 🟡 | Contraseñas con scrypt, bloqueo por intentos y límite por IP; falta segundo factor y recuperación por correo. |
| V3 Sesiones | ✅ | Sesión en cookie `HttpOnly`, guardada con huella (hash) en la base, caduca a las 12 horas y se cierra al cambiar la contraseña. |
| V4 Control de acceso | ✅ | Permisos por rol en cada ruta, verificación de propiedad y pruebas de acceso entre organizaciones. |
| V5 Validación | ✅ | Todo lo que entra se valida (Zod); SQL solo con parámetros; archivos por su contenido real. |
| V6 Criptografía | ✅ | DNI cifrado con AES-256-GCM; claves fuera del código. |
| V7 Errores y registros | ✅ | Bitácora encadenada e inalterable; errores sin detalles internos. |
| V8 Protección de datos | 🟡 | Datos personales enmascarados y sin caché; falta el plan de base con respaldos automáticos. |
| V9 Comunicaciones | ✅ | HTTPS en producción, HSTS y cabeceras de seguridad. |
| V10 Código malicioso | 🟡 | Dependencias fijadas, política de cadena de suministro de pnpm y búsqueda de secretos en cada cambio; falta un análisis automático de vulnerabilidades. |
| V12 Archivos | ✅ | Tipo comprobado por contenido, 2 MB máximo, aislado por organización. |
| V13 API | ✅ | Límite de solicitudes, validación estricta y protección contra CSRF. |
| V14 Configuración | ✅ | Secretos en variables de entorno, producción exige HTTPS. |

## Detalle

### V2 Autenticación
- Contraseñas con **scrypt** (función lenta pensada para guardar contraseñas). Mínimo 10 caracteres, se rechazan las contraseñas demasiado comunes (como una letra repetida) y no puede ser igual al correo.
- **Bloqueo de la cuenta** tras 5 intentos fallidos durante 15 minutos, y **límite de inicios de sesión por minuto y por dirección IP**.
- El mensaje de error es el mismo si el usuario no existe o la clave está mal («Credenciales incorrectas»).
- Cambiar la contraseña exige la actual y cierra las demás sesiones. El dueño puede **restablecer la contraseña de otra persona**: se crea una provisional que se ve una sola vez, se cierran sus sesiones y queda en la bitácora (sin la contraseña).
- ✅ **Verificación en dos pasos (TOTP, RFC 6238):** con una app autenticadora; el secreto se guarda **cifrado** (AES-256-GCM, la misma llave de campos que el DNI) y cada código se acepta **una sola vez** (también si dos solicitudes llegan a la vez). Con la contraseña correcta no nace la sesión: se crea un **reto** que vence a los 5 minutos y admite 5 intentos, y los códigos equivocados cuentan para el bloqueo de la cuenta igual que las contraseñas equivocadas. Hay 10 **códigos de respaldo** de un solo uso (se guarda solo su resumen). **Obligatoria para el administrador de plataforma**: sin ella el servidor bloquea todo menos configurarla. Desactivarla exige contraseña y un código; quien perdió su teléfono se la pide al dueño (equipo), a la plataforma o al operador (`users:reset-two-factor`), y queda en la bitácora.
- ✅ **Recuperación por correo:** enlace de un solo uso (ver más abajo); además, el dueño o el comando `users:reset-password`.

### V3 Sesiones
- El identificador de sesión es aleatorio; en la base solo se guarda su **huella**, no el valor.
- Cookie `HttpOnly` (el JavaScript de la página no puede leerla), `SameSite=Lax` y `Secure` en producción.
- Duración máxima de 12 horas. Cambiar la contraseña, restablecerla o cerrar sesión la invalida.

### V4 Control de acceso
- Cada ruta declara el **permiso** que exige (por ejemplo `loans:approve`) y el rol se vuelve a leer en cada solicitud: quitar un permiso surte efecto al instante.
- Roles: dueño, cobrador, contador y cliente. El cliente solo ve su propio préstamo, recibo, contrato, constancia y comprobantes; para lo ajeno, el recurso «no existe» (404).
- **Constancia de pagos:** el código tiene 12 caracteres (unos 59 bits), la verificación pública tiene límite de intentos por dirección y solo devuelve el nombre de pila con la inicial, el prestamista y los hechos; el cliente puede anularla en cualquier momento. **Logo del prestamista:** solo PNG o JPEG de hasta 256 KB, reconocidos por su contenido (no por lo que diga el navegador); no se admiten SVG ni PDF; se sirve con `nosniff`. **Avisos de pago de la suscripción:** el comprobante se valida como cualquier archivo (tipo real y 2 MB) y solo lo ve la plataforma.
- **Cartera del cobrador:** el cobrador ve y toca solo los clientes que el dueño le asignó (y sus préstamos, cobros, recibos, contactos, ruta, avisos de pago y archivos). Lo demás responde 404, igual que lo de otro negocio; un cliente sin cobrador lo ve solo quien ve todo. El cobrador no ve el tablero del negocio (capital, ingresos y clientes de los demás). Asignar y reasignar son del dueño y quedan en la bitácora.
- **Aislamiento entre organizaciones:** toda consulta lleva la organización; hay pruebas automáticas de acceso cruzado en préstamos, clientes, archivos, pedidos y cuentas. Una de esas pruebas encontró un fallo real el 28 de noviembre y se corrigió.
- Las decisiones sobre personas (aprobar, rechazar, castigar) son siempre de una persona con permiso, nunca automáticas.
- La **guía de riesgo** usa solo cómo ha pagado la persona en el negocio (nunca edad, sexo, lugar ni nada personal), enseña sus motivos y sus reglas, y no decide nada. El cliente no ve la suya.

### V5 Validación y codificación
- Los campos numéricos solo admiten números y no pasan de su longitud (DNI de 13 dígitos, teléfono de 8, RTN de 14, montos con dos decimales), **en la pantalla y también en el servidor**: quien salte la pantalla igual recibe un rechazo.
- **Zod** valida cada entrada de la API; los montos viajan en centavos enteros y nunca se confía en cálculos del navegador.
- **SQL escrito a mano pero solo con parámetros** (`$1`, `$2`…). Una prueba de arquitectura falla si alguien arma una consulta concatenando valores.
- Los archivos CSV exportados neutralizan las fórmulas (inyección de CSV).
- React escapa lo que se muestra; la política de contenido (CSP) bloquea scripts de otros orígenes. Solo se permite compilar **WebAssembly** (`'wasm-unsafe-eval'`) para el lector de comprobantes, que corre en el navegador y se sirve de este mismo sitio; **no** se permite `eval()`, `new Function()` ni scripts en línea (una prueba lo comprueba).

### V6 Criptografía
- El **DNI** (de clientes y fiadores) se guarda cifrado con **AES-256-GCM** y se busca por una huella HMAC; el número completo nunca sale en listados, exportaciones ni la copia JSON.
- Las llaves viven en variables de entorno y cada entorno tiene las suyas.
- El código de verificación de los recibos es aleatorio y no adivinable.

### V7 Errores y registros
- La **bitácora** es una cadena: cada registro incluye la huella del anterior y la base impide editarlo o borrarlo. La pantalla dice «integridad verificada».
- Los errores devuelven un mensaje en español sin pila de llamadas ni datos internos. Los registros del servidor no guardan datos personales.

### V8 Protección de datos
- Todas las respuestas de la API van con `Cache-Control: no-store`.
- Aviso de privacidad público y consentimiento por cliente.
- La **copia completa en JSON** y los CSV salen con el documento enmascarado.
- La **conciliación bancaria** lee el CSV del banco en el momento y **no lo guarda**; solo la ven el dueño y el contador.
- La **ubicación al cobrar** es opcional: quien cobra decide en cada cobro si la comparte (la casilla nunca viene marcada), se guarda junto al pago, que no se puede editar, y solo la ve el dueño. No sale en el portal del cliente, ni en el detalle que ve el cobrador, ni en la bitácora.
- 🟡 **Respaldos:** el plan gratuito de Supabase no hace copias automáticas. Antes de usar datos reales hay que pasar a un plan con respaldos (ver `docs/operaciones/supabase.md`).

### V9 Comunicaciones
- En producción se exige `https://`; HSTS activado; cabeceras de **helmet** (CSP, `frame-ancestors 'none'`, `nosniff`, etc.).

### V10 Código malicioso y dependencias
- Dependencias fijadas en `pnpm-lock.yaml` y política de cadena de suministro de pnpm.
- `scripts/check-secrets.mjs` busca claves privadas, tokens y contraseñas en la dirección de la base **en cada cambio** (CI), con pruebas propias.
- ⬜ Análisis automático de vulnerabilidades de dependencias (por ejemplo, avisos de Dependabot): pendiente de activar en GitHub.

### V12 Archivos
- Solo JPG, PNG y PDF, **comprobados por sus primeros bytes** (no por lo que declare el navegador); máximo 2 MB; el nombre se limpia.
- Se sirven con el tipo real y `X-Content-Type-Options: nosniff`.
- Cada archivo pertenece a una organización, y los comprobantes de pago solo los ve quien los subió y el personal.
- ⬜ No se escanean con antivirus (los archivos se guardan como bytes y nunca se ejecutan).

### V13 API
- **Claves de API para otros sistemas:** de solo lectura (solo rutas GET `/api/v1/integration/*`), de 192 bits aleatorios con prefijo `cs_live_`; se muestran una sola vez y de ellas solo se guarda el **resumen SHA-256** (la base y la bitácora nunca tienen la clave). Se reconocen con `Authorization: Bearer`; toda falla responde igual (no se dice si existe, está revocada o el negocio está suspendido). Cada clave tiene su propio límite (60 por minuto), se revoca al instante, deja de servir si el negocio se suspende, y entrega lo mínimo (DNI enmascarado, sin teléfono ni dirección). Una clave no abre rutas de la aplicación ni una sesión abre las de integración. El buscador de secretos detecta una clave pegada por error. Máximo 5 activas por negocio.
- Límite de solicitudes por minuto (global y, más estricto, para el inicio de sesión y las rutas sensibles).
- **Protección contra CSRF:** las escrituras deben venir del propio sistema (`Origin` y `Sec-Fetch-Site`), además de la cookie `SameSite`.
- Cobros idempotentes: una clave única evita registrar el mismo pago dos veces.

### V14 Configuración
- Ningún secreto en el código ni en el repositorio; `.env` no se sube y hay un ejemplo (`.env.example`).
- Las pruebas de integración se niegan a correr contra un servidor que no sea local, para no tocar producción por error.
- Las cuentas de la demostración usan una clave simple **a propósito**; la cuenta real de Mauricio debe tener una clave fuerte.

### Red de confianza (2026-12-10, ADR 0012)
- **Cruce de DNI sin descifrar:** las alertas y la identidad se buscan por el resumen HMAC del DNI (la misma llave para todas las organizaciones); el DNI se guarda cifrado (AES-256-GCM) y solo se muestran los últimos 4 dígitos.
- **Lo que ve otro negocio:** cuántas alertas abiertas tiene un DNI y la fecha de la más reciente. No ve quién reportó, ni el monto, ni el nombre.
- **Fotos de identidad:** tipo comprobado por contenido (solo JPEG/PNG), máximo 2 MB, se sirven sin caché (`no-store`) y solo al administrador de plataforma (403 para cualquier otro rol); se borran al eliminar la cuenta.
- **Abuso del reporte:** solo préstamos castigados o con más de 90 días de atraso y con consentimiento; disputa revisada por una persona, nota obligatoria, vencimiento a 2 años, resolución automática al pagar y todo en la bitácora.
- **Tablas nuevas** (`default_alerts`, `alert_acknowledgements`, `applicant_identities`, `lender_ratings`) con seguridad por fila activada y sin políticas, igual que las demás.
- **Pendiente legal:** que un abogado confirme si compartir alertas entre negocios requiere algo más (registro, aviso o autorización).

### Módulos del negocio (2026-12-10, ADR 0013)
- **Apagar un módulo quita permisos:**
  - Los permisos de cada solicitud son los del rol menos los de los módulos apagados. Lo apagado responde 403 en la API, no solo desaparece del menú.
  - Las claves de API se rechazan si el módulo API está apagado.
- **Quién cambia qué:**
  - Encender o apagar módulos, cambiar el tipo de negocio y fijar precios es solo del administrador de plataforma.
  - El dueño solo puede pedir un módulo.
  - Todo queda en la bitácora.
- **Tabla nueva** `module_prices` con seguridad por fila activada y una política que niega el acceso directo.

### Factura por módulo (2026-12-11, ADR 0017)
- **Solo la plataforma cambia el modo de cobro** de un negocio (`PUT /platform/organizations/:id/billing-model`, con permiso `platform:manage`); queda en la bitácora con el valor anterior y el nuevo. El dueño solo lo ve.
- **La factura es un registro que no se reescribe:** guarda el detalle del mes (`lines`) y un `CHECK` de la base impide una factura por módulos sin detalle o una por plan con detalle. Cambiar precios o módulos después no altera facturas emitidas.
- **Sin dinero a medias:** si a una parte le falta precio no se emite la factura y se informa; nunca se factura un total incompleto.
- Sin tablas nuevas: dos columnas en `organizations` y `subscription_invoices` (migración 0038).

### Existencias y costo de lo vendido (2026-12-11, ADR 0018)
- **Solo el dueño** (`catalog:manage`) registra entradas y ajustes; el reporte de costo y margen y el historial se leen con `catalog:read` (hoy también solo el dueño). Con el módulo de catálogo apagado, todo responde 403.
- **Las existencias no pueden ser negativas** ni con entregas simultáneas: la resta es un solo `UPDATE` condicionado y hay un `CHECK` en la base.
- **El historial es inmutable** (`stock_movements`, mismo trigger que los pagos), con seguridad por fila y una política que niega el acceso directo. Un ajuste exige motivo y cada movimiento queda también en la bitácora.
- **Aislamiento entre negocios:** el artículo, sus movimientos y el reporte se buscan siempre con el negocio de la sesión (404 si es ajeno); llaves compuestas impiden ligar un movimiento a un crédito o artículo de otro negocio.
- El costo es un dato comercial sensible: no sale en la API de solo lectura ni en el portal del cliente.

### Solicitud detallada y costo del mercado (2026-12-10, ADR 0014)
- **Datos mínimos y por rangos:** el perfil de quien pide un crédito guarda rangos (ingreso, antigüedad), no el sueldo exacto, el empleador ni nada que identifique. El negocio lo ve sin nombre, teléfono ni DNI, igual que el resto de la solicitud.
- **Validación en las dos puntas:** el perfil se valida con Zod al recibirlo y otra vez al leerlo de la base; un `jsonb` que no cumple el esquema se trata como ausente. La base exige que sea un objeto (`CHECK jsonb_typeof`).
- **Quién ve qué:** una solicitud de dinero solo la ven prestamistas y una de artículo solo casas comerciales; ofertar sobre una de otra clase responde 404 (no revela que existe).
- **Calculadora pública:** `GET /public/market-cost` solo devuelve mínimo, mediana y máximo calculados sobre al menos 3 ofertas; nunca negocios, ofertas sueltas ni personas. Tiene un límite de 60 solicitudes por minuto y entradas acotadas (monto, cuotas y frecuencia validados).
- **Borrador en el navegador:** lo que la persona escribe en la portada se guarda en `sessionStorage` (se borra al cerrar la pestaña o al publicar), no en el servidor.
- **Sin tablas nuevas:** la migración 0035 solo agrega columnas a `credit_requests`, que ya tiene seguridad por fila activada.

### Catálogo y venta a plazos (2026-12-10, ADR 0015)
- **Tablas nuevas** `products` e `installment_sales` con seguridad por fila activada y una política que niega el acceso directo, igual que las demás.
- **Aislamiento entre negocios en la base:** la venta se enlaza con llaves foráneas compuestas `(organization_id, id)` al crédito y al artículo. Una venta no puede apuntar al artículo ni al crédito de otro negocio, aunque el código fallara. Al guardar, el `ON CONFLICT` solo actualiza si el negocio coincide.
- **Montos verificados dos veces:** el dominio y los `CHECK` de la base exigen que lo financiado sea el precio menos la prima, que la prima no cubra todo y que la fecha de entrega y la forma de cobro vayan juntas.
- **El dinero no se inventa:** desembolsar una venta responde 409 (sacaría efectivo que nunca salió) y entregar un préstamo de dinero responde 404. Entregar dos veces responde 409.
- **Permisos:** ver el catálogo pide `catalog:read`; agregar, cambiar y vender piden `catalog:manage` (solo el dueño); entregar pide `loans:disburse`. Con el módulo apagado todo responde 403. Todo queda en la bitácora (artículo creado o cambiado con su precio anterior, venta y entrega).

### Planilla de deducciones (2026-12-11, ADR 0016)
- **Tabla nueva** `payroll_deductions`, con seguridad por fila activada y una política que niega el acceso directo, igual que las demás. Es **inmutable**: tiene el mismo trigger que los pagos, que rechaza modificar o borrar.
- **Aislamiento entre negocios en la base:** la deducción se enlaza con llaves foráneas compuestas `(organization_id, id)` al crédito y al pago. No puede apuntar al crédito ni al pago de otro negocio, aunque el código fallara.
- **Sin cobro doble:** la llave `(negocio, día de pago, crédito)` impide descontar dos veces el mismo crédito en la misma planilla. Cada crédito se lee bloqueado (`FOR UPDATE`) antes de revisar si ya se descontó, así que dos personas que aplican a la vez no cobran dos veces; una prueba de integración lo comprueba. Toda la planilla va en una sola transacción.
- **Montos verificados en la base:** el monto de cada deducción debe ser igual a su capital + interés + mora y mayor que cero (`CHECK`).
- **Permisos:** ver la planilla y bajar el CSV piden `payroll:read` (dueño y contador). Aplicarla pide `payroll:apply` (solo el dueño, porque registra pagos) y tiene un límite de 10 por minuto. Con el módulo apagado todo responde 403. Aplicarla queda en la bitácora, y cada pago lleva su propia entrada.
- **CSV para Recursos Humanos:** usa la misma protección contra inyección de fórmulas que la exportación de datos y no lleva DNI ni teléfonos (solo código de empleado, nombre, crédito y montos).
- **Código de empleado:** texto corto validado (letras, números y `. _ / -`), único por negocio sin importar mayúsculas (índice único en la base).

## Cómo se comprueba
- **Pruebas automáticas** de acceso indebido en cada ruta sensible (`apps/api/src/http/app.test.ts` y `app.integration.test.ts`).
- **Prueba de arquitectura** (`apps/api/src/architecture.test.ts`): capas separadas y SQL siempre con parámetros.
- **Búsqueda de secretos** en cada pull request.
- **Recorrido E2E** en un navegador real (`e2e/smoke.mjs`) y **prueba de carga** (`scripts/load-test.mjs`): ver `docs/operaciones/pruebas.md`.

## Pendientes de seguridad antes de datos reales
1. Plan de base de datos con **respaldos automáticos** y probar una restauración.
2. Que un **abogado revise** el contrato, el aviso de privacidad y el tope legal de tasas.
3. **Clave fuerte** para la cuenta de Mauricio y cambiar las claves que se compartieron durante el desarrollo.
4. Activar el aviso de vulnerabilidades de dependencias en GitHub.
5. Más adelante (R2): segundo factor y recuperación por correo.
