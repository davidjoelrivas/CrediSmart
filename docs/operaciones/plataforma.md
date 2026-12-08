# Plataforma: administrador, prestamistas y solicitudes de acceso

Desde la migración 0020, CrediSmart distingue dos tipos de negocio:

- **Prestamista** (`LENDER`): un negocio que presta. Tiene su equipo, sus clientes, su cartera y su contabilidad, separados de los demás.
- **Plataforma** (`PLATFORM`): un solo negocio especial, `plataforma`, donde viven las personas que administran CrediSmart. No presta ni tiene clientes.

## Quién puede qué

| Cuenta | Puede | NO puede |
|---|---|---|
| **Administrador de plataforma** (`PLATFORM_ADMIN`) | Ver las solicitudes de acceso, **verificar o rechazar** prestamistas, ver la lista de prestamistas con conteos, **suspender y reactivar** | Ver la cartera, los clientes, los préstamos ni la contabilidad de ningún prestamista (hay pruebas que lo comprueban) |
| Dueño, cobrador, contador de un prestamista | Lo de siempre, solo dentro de su negocio | Entrar al panel de plataforma |
| Un prestamista **suspendido** | Nada: no puede iniciar sesión y sus sesiones abiertas dejan de servir. Sus datos quedan intactos | — |

## Crear el primer administrador de plataforma

Después de aplicar las migraciones (`pnpm --filter @app/api db:migrate`):

```powershell
$env:USER_PASSWORD = "una-clave-larga-y-segura-123"   # opcional; si no la pones, se genera una y se muestra una sola vez
node "$env:APPDATA\npm\node_modules\pnpm\bin\pnpm.mjs" --filter @app/api platform:create-admin --name "Tu nombre" --email tu@correo.com
```

Con esa cuenta entras a `/login` y llegas directo a **Plataforma**.

## El recorrido de un prestamista nuevo

1. En la portada pública, **Soy prestamista → Solicitar acceso** (`/prestamistas/solicitar`). Es un formulario sin sesión, con límite de 5 envíos por minuto por dirección y un campo trampa contra programas automáticos.
2. La solicitud aparece en **Plataforma → Solicitudes** como «Por revisar».
3. El administrador la abre, revisa los datos (y, por fuera del sistema, los documentos: RTN y permiso municipal) y pulsa **Verificar y crear su espacio**.
4. El sistema crea, en un solo paso, **el negocio** (con su dirección `/l/<nombre>`) y **la cuenta del dueño** con una contraseña provisional que se muestra **una sola vez**.
5. El administrador se la envía al prestamista por un medio seguro. Si rechaza, debe escribir el motivo.

> La verificación es una **revisión previa**, no una garantía: la legalidad de cada prestamista sigue siendo su responsabilidad.

## Soporte de cuentas

Mientras el sistema no envíe correos, **nadie puede recuperar su contraseña por su cuenta**; lo hace el administrador de plataforma en **Plataforma → Cuentas**:

- Busca por nombre, teléfono, correo o nombre del negocio. Solo muestra **solicitantes y dueños de prestamistas**, nunca a otros administradores, ni al personal ni a los clientes de nadie, y ningún dato de cartera.
- **Restablecer contraseña** genera una provisional que se muestra **una sola vez**, cierra todas las sesiones de esa cuenta y la desbloquea. Queda en la bitácora de la plataforma sin la contraseña. Antes de entregarla, confirma por otro medio que quien la pide es la persona.
- **Suspender / Reactivar** (solo solicitantes): suspender cierra sus sesiones y cancela su solicitud abierta. Sus datos no se borran.
- El **dueño** de un prestamista sigue restableciendo la contraseña de su propio equipo y clientes desde **Equipo**.

El solicitante, por su parte, puede **descargar una copia de sus datos** y **eliminar su cuenta** (con su contraseña) desde su pantalla. Eliminar borra su nombre, teléfono y avisos y cancela su solicitud abierta; la fila queda inactiva y anónima porque la historia (solicitudes, ofertas, bitácora) apunta a ella. Lo que ya entregó a un prestamista al elegir su oferta es de ese prestamista.

## El mercado de ofertas (migración 0022)

Quien necesita un crédito crea una cuenta gratuita de **solicitante** (vive en el negocio «plataforma», no en el de ningún prestamista), publica qué necesita y los prestamistas verificados **de su mismo departamento** responden con una oferta. Reglas:

- **Una sola solicitud abierta por persona**, con el consentimiento registrado (fecha y versión del texto). Caduca a los **7 días** (se marca al consultarla).
- Los prestamistas ven **solo un resumen**: monto, cuotas, para qué y la zona. Nunca el nombre, el teléfono ni el DNI.
- **Solo el dueño** del prestamista ofrece. Una oferta por prestamista y solicitud; se puede retirar. El **costo real al año (TEA)**, la primera cuota y el total los calcula el sistema con el mismo motor para todos; respeta el tope de tasa del prestamista si lo configuró.
- Al **elegir**, el solicitante entrega DNI y dirección **solo a ese prestamista**: se crea su cliente (o se reutiliza si el DNI ya existe) y su pedido en el negocio del prestamista, y el flujo sigue en **Pedidos de clientes**. Antes se comprueba que el prestamista tenga capital y esté activo, sin revelar cuánto capital tiene.
- El prestamista puede **corregir** su oferta mientras la solicitud siga abierta, o **volver a enviarla** si la retiró: el sistema recalcula todo, la marca como corregida (con fecha) y avisa a la persona. Una sola oferta por prestamista y solicitud.
- Cada oferta muestra el **perfil** del prestamista: municipio, departamento y desde cuándo está en CrediSmart.
- Después de elegir, la persona ve el **estado de su pedido** en el negocio del prestamista (en revisión, aprobado o rechazado con su motivo), solo lectura (migración 0023).
- Los **avisos** son dentro del sistema (la campana del menú): no dependen de correo ni WhatsApp. Todavía **no** se avisa a la persona cuando el prestamista aprueba o rechaza su pedido: lo ve al entrar.
- Las listas del mercado leen ofertas y prestamistas **en lote** (pocas consultas aunque haya muchas solicitudes) y una zona muestra como máximo las 200 solicitudes abiertas más recientes.
- Un prestamista necesita tener su **departamento** (viene de su solicitud). Si no lo tiene, no ve solicitudes.

### Cargar el mercado de ejemplo (demostración)

```powershell
node "$env:APPDATA\npm\node_modules\pnpm\bin\pnpm.mjs" --filter @app/api db:mercado --yes
```

Agrega, **sin borrar nada**, dos prestamistas del piloto (Financiera Occidente y Préstamos La Esperanza, en Copán) verificados por los mismos casos de uso del sistema y con capital, una solicitud pendiente de revisión (Inversiones Río Blanco), a «Juan Pérez» con su solicitud de L 15,000 y las dos ofertas. **No elige ninguna oferta ni oferta por Crédito Inteligente**: eso se hace en vivo. Muestra las contraseñas provisionales **una sola vez**. Si ya se cargó, no lo repite. Los nombres son inventados: no los presentes como negocios reales.

> **Orden:** si hace falta `db:reiniciar`, córrelo **antes**; se niega a correr cuando hay más de un prestamista.

## Planes de los prestamistas (migración 0024)

| Plan | Préstamos abiertos (por firmar o activos) | Usuarios del equipo |
|---|---|---|
| Piloto (sin plan) | sin tope | sin tope |
| Prueba | 3 | 1 |
| Básico | 50 | 2 |
| Profesional | 300 | 6 |
| Empresarial | sin tope | sin tope |

- Los valores viven en un solo lugar (`PLAN_LIMITS` en `packages/contracts`): los usan el servidor y la página de planes.
- Se aplican al **aprobar** un préstamo, al **importar** una cartera (todo el archivo debe caber) y al **agregar** a alguien al equipo. Nunca se bloquea lo que ya existe (cobros, recibos, reportes).
- Los negocios que existían antes de la 0024 quedan como **Piloto**; los que se verifican desde entonces empiezan en **Prueba**. El administrador lo cambia en **Plataforma → Prestamistas**, con constancia en la bitácora.
- Los **precios** los fija el administrador en **Plataforma → Facturación** (ver abajo); **no hay cobro automático con tarjeta**. Hoy todos los planes incluyen todas las funciones: solo cambian los límites.

## Facturación de la suscripción (migración 0025)

- **Los precios y las facturas de la suscripción están en dólares (US$).** Los préstamos y la contabilidad de cada negocio siguen en lempiras: las dos monedas nunca se mezclan en una misma cifra. El prestamista puede pagar en lempiras; lo anota en la nota de su aviso de pago y CrediSmart confirma el pago en su banco.
- Precios sugeridos (en la pantalla de Facturación se escriben en dólares): **Prueba 0 · Básico 25 · Profesional 59 · Empresarial 139**.
- El administrador fija el **precio mensual de cada plan** (vacío = «por confirmar», no se factura). Los precios se ven en la página pública de Planes.
- **Emitir las facturas de un mes** crea una factura por cada prestamista verificado con plan de precio mayor que cero; no duplica el mes; avisa a cada dueño en la campana. Vence a los **10 días**.
- **Registrar pago** (transferencia, efectivo, tarjeta u otro, con referencia) o **anular** con motivo; todo queda en la bitácora y las facturas nunca se borran.
- Las **vencidas** se marcan solas; **no hay suspensión automática**: el administrador decide.
- El dueño ve su plan, precio, saldo y facturas en **Configuración → Mi suscripción**.
- **No hay cobro automático con tarjeta**: necesita una cuenta de comercio con una pasarela de pago (decisión y costo del negocio). Cuando exista, se conecta sin rehacer la facturación.

## Métricas y moderación del mercado

En **Plataforma → Mercado** el administrador ve los números del mercado (solo conteos y promedios, ningún dato de una persona) y la oferta y demanda por departamento, y modera las solicitudes: puede **cerrar** una con un motivo que la persona recibe (por ejemplo, si escribió datos personales en el texto).

## Correo (migración 0026)

Con las variables de Brevo configuradas en el servidor (ver `despliegue.md`): en el inicio de sesión aparece **«¿Olvidaste tu contraseña?»** (enlace de un solo uso al correo de la cuenta, vence en 30 minutos); en el menú de la cuenta, **«Mi correo»** para agregar o cambiar el correo con un código de 6 dígitos; y **cada aviso de la campana sale también por correo** a quien tiene su correo comprobado y no apagó los avisos. Un solicitante que entra con su teléfono puede agregar su correo para recuperar su contraseña solo. Sin las variables, nada de esto aparece y el soporte de cuentas sigue como antes.

Sin dominio propio, Brevo puede mostrar otra dirección como remitente y algunos correos pueden caer en spam; con un dominio propio verificado en Brevo eso se resuelve.

## Verificación en dos pasos (migración 0027)

Cualquier persona puede activarla en el menú de su cuenta → **Mi seguridad**: escanea un código QR con una app autenticadora (Google Authenticator, Microsoft Authenticator, Authy, 1Password o Bitwarden), escribe el primer código de 6 dígitos y guarda sus **10 códigos de respaldo** (se muestran una sola vez; cada uno sirve una vez). Desde entonces, al iniciar sesión pide la contraseña y después el código. No cuesta nada ni usa cuentas externas.

- **Obligatoria para el administrador de plataforma.** Al entrar por primera vez, antes de ver nada, el sistema le muestra la pantalla para activarla; mientras no lo haga, el servidor rechaza todo lo demás (código `TWO_FACTOR_SETUP_REQUIRED`). No puede desactivarla.
- **Quien perdió su teléfono y sus códigos de respaldo:**
  - el **dueño** le quita los dos pasos a alguien de su equipo (**Equipo → Quitar dos pasos**);
  - la **plataforma** se los quita a un dueño o solicitante (**Cuentas → Quitar dos pasos**) después de confirmar que es esa persona;
  - si fuera un administrador de plataforma y no hay otro, el operador usa `pnpm --filter @app/api users:reset-two-factor --email <cuenta>`.

  En los tres casos se cierran las sesiones de esa persona y queda en la bitácora; quien está obligado a tenerlos (el administrador de plataforma) los configura de nuevo al volver a entrar.
- Un código equivocado cuenta para el bloqueo de la cuenta (5 intentos, 15 minutos), igual que una contraseña equivocada. Un código de la app solo sirve una vez.
- El secreto de la app se guarda cifrado con la misma llave de campos que el DNI (`FIELD_ENCRYPTION_KEY`): **si esa llave se pierde o cambia, los secretos guardados ya no se pueden leer** y habrá que quitar los dos pasos a quien los tenga.

## Pagar la suscripción por transferencia (migración 0029)

1. En **Plataforma → Facturación → Cuentas de CrediSmart para recibir pagos**, el administrador registra las cuentas de banco de CrediSmart.
2. El prestamista las ve en **Configuración → Mi suscripción → Cómo pagar**, transfiere o deposita y toca **Ya pagué** en la factura: escribe la fecha, el número de la transferencia o del depósito y, si quiere, sube la foto o el PDF del comprobante.
3. El administrador recibe un aviso en la campana y ve el aviso en **Facturación → Avisos de pago por revisar**. Lo compara con su banco y toca **Confirmar pago** (la factura queda pagada con esa referencia y el dueño recibe un aviso) o **Rechazar** con un motivo (el dueño lo lee y puede avisar de nuevo).

Nada se paga solo: un aviso no es un pago hasta que una persona lo confirma. Si la factura se anuló antes, confirmar no la paga.

## Marca del prestamista (migración 0030)

En **Configuración → Marca de tu negocio** el dueño sube su logo (PNG o JPG, hasta 256 KB; no se aceptan SVG ni PDF) y elige el color de su negocio (tiene que ser lo bastante oscuro para que el texto blanco se lea encima). Se ven en la página de sus clientes (`/l/su-direccion`), en el inicio de sesión de esa dirección y en los recibos, el contrato y la constancia de cancelación que imprime. Un logo dañado nunca impide imprimir.

## Constancia de pagos (migración 0031)

En la ficha de un cliente, el dueño toca **Emitir constancia**: se crea un papel con los hechos de cómo le ha pagado (cuotas vencidas, a tiempo, con atraso, sin pagar, mayor atraso y préstamos pagados) y un **código**. Vale 90 días; emitir otra anula la anterior. Necesita historial: sin una cuota vencida ni un préstamo pagado, no hay nada que constatar.

- **El cliente la controla:** la ve en su portal con el código, la comparte con quien quiera y la **anula** cuando quiera.
- **Cualquiera la comprueba** en `/constancia/<código>` sin iniciar sesión; ahí solo salen el nombre de pila con la inicial, el prestamista que la emitió y los hechos (ni DNI, ni teléfono, ni dirección).
- **En el mercado:** quien pide crédito puede adjuntarla a su solicitud abierta; los prestamistas ven los hechos y quién los emitió, **nunca su nombre**. Si la anula o vence, deja de verse.
- No es un historial compartido: cada constancia solo dice lo que ese prestamista sabe de su propio cliente. No es una calificación ni una recomendación, y el sistema no decide nada con ella.

## Conexión con otros sistemas: claves de API (migración 0032)

En **Configuración → Conexión con otros sistemas** el dueño toca **Crear clave**, le pone el nombre del sistema que la va a usar («Contabilidad») y el sistema le muestra la clave **una sola vez**: hay que copiarla y guardarla en ese momento. CrediSmart solo conserva su resumen SHA-256 (como una contraseña): si se pierde, no se recupera; se revoca y se crea otra. Cada negocio puede tener hasta 5 claves activas.

- **Cómo se usa:** el otro sistema envía `Authorization: Bearer cs_live_…` a las rutas `/api/v1/integration/*`: `loans` (por páginas, con filtro por estado o cliente), `loans/:id` (con su plan de cuotas y pagos), `borrowers`, `summary` (capital, ingresos, mora) y `accounting?from=&to=` (estado de resultados, balance y libro diario). Están descritas en `/api/v1/openapi.json`, sección «Integración».
- **Solo lectura:** ninguna ruta de integración modifica nada, y la clave no abre ninguna otra ruta de la aplicación (ni la sesión abre las de integración).
- **Lo mínimo:** los clientes salen con nombre, DNI enmascarado, estado y fecha de alta; sin teléfono, dirección ni cobrador.
- **Límite:** 60 peticiones por minuto por clave; una que se pasa recibe 429 sin afectar a las demás.
- **Revocar:** deja de servir al instante. Si la plataforma suspende el negocio, sus claves también dejan de servir. Crear y revocar quedan en la bitácora (con el nombre y el comienzo de la clave, nunca la clave); el «último uso» se ve en la lista.
- Una clave pegada por error en el código o en un chat la detecta el buscador de secretos de la revisión automática (`cs_live_…`).

## Lectura de comprobantes (sin migración)

Al **avisar un pago** (el prestamista su suscripción; el cliente un pago de su préstamo) y adjuntar la **foto** del comprobante, aparece **Leer el comprobante**. Saca de la foto el **monto, la fecha y la referencia** y los muestra como sugerencia; **no llena nada solo**: la persona los revisa y toca **Usar estos datos**. En la suscripción avisa además si el monto de la foto no es el de la factura.

- **Se lee en el propio equipo.** El lector (Tesseract, en WebAssembly) corre en el navegador y se sirve desde este mismo sitio (`/ocr`); la foto no se envía a ningún servidor para leerla. La primera vez descarga unos 6 MB (después queda guardado en el navegador) y no se descarga hasta que la persona lo pide.
- **Es una ayuda, no un dato confirmado.** Las fotos movidas, con sombras o muy pequeñas se leen mal: si no se reconoce nada claro, lo dice y pide escribir los datos. Un PDF no se lee. Lo que se avisa es lo que la persona confirmó, no lo que leyó el lector.
- Costo: ninguno (software libre, sin cuenta ni servicio externo).

## Lo que todavía NO existe

Documentos adjuntos en la solicitud (por ahora se piden fuera del sistema), el cobro automático con tarjeta de la suscripción, y el contrato entre solicitante y prestamista dentro del sistema (el traspaso crea el pedido; el contrato se hace entre las dos partes). Los textos legales son un borrador pendiente de revisión por un abogado.

## Cómo entra un cliente (desde la migración 0021)

Un mismo teléfono puede ser cliente de **varios prestamistas**: el teléfono es único **por negocio**, no en toda la base. Por eso cada cliente entra por la dirección de **su** prestamista:

- El prestamista comparte `/l/<su-direccion>` (o su código QR). Ahí el cliente toca **Ya soy cliente: entrar**, que lo lleva al inicio de sesión de ese negocio (`/login?negocio=<su-direccion>`) y le dice «Entras a …».
- Si el cliente usa la dirección general `/login` y su teléfono existe en **un solo** negocio, entra como siempre. Si existe en **más de uno**, el sistema **no adivina** y le pide usar la dirección de su prestamista.
- El **correo** (personal, dueños y administradores) sigue siendo único en toda la plataforma.
