# CrediSmart: la base de datos (Supabase y PostgreSQL)

> **Para una IA que lea este archivo:** explica la base de datos de CrediSmart con palabras sencillas: qué es, por qué está en Supabase, cómo se conecta el sistema, qué tablas hay y qué guarda cada una, cómo se relacionan, qué candados tiene y cómo se cuida. Los nombres de tablas y columnas son los reales. Los ejemplos usan los datos del negocio de ejemplo (corte 1 de diciembre de 2026). Para el uso del sistema mira `01-guia-de-uso.md`; para el significado de los números, `02-que-significa-cada-cosa.md`; para el resto del stack, `03-como-esta-construido-y-por-que.md`. Si algo no está aquí, dilo: no inventes tablas ni columnas.

---

## 1. Qué es una base de datos (la idea en 30 segundos)

Imagina un **Excel con muchas hojas**. Cada hoja es una **tabla** (clientes, préstamos, pagos…). Cada columna es un dato (nombre, monto, fecha) y cada fila es un registro (un cliente, un pago). Una base de datos es eso, pero con tres superpoderes:

1. **Relaciones:** una fila apunta a otra. Un préstamo apunta al cliente al que se le prestó, sin copiar su nombre.
2. **Reglas que no se pueden saltar:** por ejemplo "un monto nunca puede ser negativo" o "un pago ya registrado no se puede editar". En un Excel cualquiera lo cambia; en la base de datos **se rechaza**.
3. **Seguridad y confiabilidad:** si algo falla a la mitad de un cobro, **no queda nada a medias**.

**Toda la información de CrediSmart vive aquí.** La pantalla y el servidor son solo "ventanas" para ver y cambiar esos datos. Si el servidor se cae, los datos siguen a salvo en la base.

---

## 2. Por qué PostgreSQL y por qué Supabase

### PostgreSQL (el motor)
Es el programa que guarda y organiza los datos. Lo elegimos porque:
- Es **muy confiable con dinero**: un cobro se guarda **completo o no se guarda** (a esto se le llama transacción).
- Permite poner **candados dentro de la base**: que un pago no se pueda editar, que la contabilidad siempre cuadre, que un monto no sea negativo. Aunque alguien cometa un error en el código, **la base lo rechaza**.
- Es gratuito, muy usado y está disponible en casi todos los servicios de hosting.
- (En el plan original se pensó en MySQL; se cambió a PostgreSQL por las razones de arriba.)

### Supabase (dónde está)
**Supabase es una empresa que presta bases de datos PostgreSQL en la nube.** Nosotros no instalamos ni mantenemos ningún servidor de base de datos: Supabase se encarga de que esté prendido, actualizado y accesible por internet.

**Por qué Supabase y no otra opción:**
- Tiene **plan gratuito**, suficiente para esta etapa de pruebas y evaluación.
- Es **PostgreSQL puro**: no nos ata a nada especial. Si mañana nos queremos ir a otro proveedor, nos llevamos los datos y el código sin cambiar nada.
- Tiene un panel web (el *Table Editor*) donde se pueden **ver** las tablas y sus datos.
- Se conecta fácil desde Render.

**Qué usamos de Supabase y qué no:** usamos **solo la base de datos**. No usamos su sistema de usuarios, su API automática ni su almacenamiento de archivos. El sistema de usuarios, las sesiones y los archivos los maneja CrediSmart. Eso nos da control total sobre la seguridad.

---

## 3. Cómo funciona: del navegador a la base de datos

```
 Navegador          Servidor en Render            Base de datos en Supabase
 (la pantalla)  →   (la API, Fastify)       →     (PostgreSQL)
  "registrar         comprueba que puedes          guarda el pago, el recibo,
   un pago"          hacerlo y calcula             el asiento contable y la
                                                   bitácora, todo junto
```

- **Solo el servidor habla con la base de datos.** La pantalla nunca se conecta directo. Así el servidor siempre comprueba permisos antes de tocar un dato.
- **Conexión:** el servidor se conecta con una **cadena de conexión** (la dirección y contraseña de la base) mediante el *Session pooler* de Supabase, y la conexión va **cifrada (SSL)**. Esa cadena vive solo en las variables de entorno de Render y en el `.env` local: **nunca en el repositorio**.
- **SQL escrito a mano, sin ORM.** El servidor le habla a la base en SQL (el idioma de las bases de datos) usando la librería `pg`. Un ORM es una herramienta que escribe el SQL por uno; el curso pide **no usarlo**, y escribirlo a mano nos da control total de las consultas, los índices y la seguridad.
- **Transacciones:** cada acción importante (registrar un pago, desembolsar un préstamo) se hace en **una sola transacción**: o se guardan todas sus partes, o no se guarda ninguna.

---

## 4. Las migraciones: cómo se construye y se cambia la base

Una **migración** es un archivo `.sql` que hace **un cambio** en la estructura de la base (crear una tabla, agregar una columna). Están en `db/migrations/`, numeradas, y se aplican **en orden**. Hoy hay **21**.

- Una tabla especial, **`schema_migrations`**, anota cuáles ya se aplicaron (con una huella para detectar si alguien modificó una migración vieja).
- Así **cualquier base nueva** (la de Supabase, la de un compañero, la de las pruebas automáticas) se construye **idéntica** corriendo las migraciones en orden.
- **Regla del proyecto:** nunca se edita una migración ya aplicada; los cambios nuevos van en una migración nueva.
- Quien despliega **aplica las migraciones en Supabase antes** de que Render publique el código nuevo.

| # | Qué agrega |
|---|---|
| 0001 | Base: organizaciones y clientes. |
| 0002 | Préstamos, saldos por cuota y numeración de los códigos (PR-0001…). |
| 0003 | Pagos, su reparto entre cuotas, recibos y numeración de folios. Aquí nace la regla de que los pagos son inmutables. |
| 0004 | Contabilidad (asientos y líneas) y bitácora encadenada. |
| 0005 | **Seguridad**: bloquear el acceso público a todas las tablas. |
| 0006 | Usuarios, roles y sesiones. |
| 0007 | La política de mora de cada préstamo. |
| 0008 | Solicitudes de precalificación (enlace público). |
| 0009 | Integridad entre negocios (la base impide mezclarlos). |
| 0010 | Pagos reportados por los clientes. |
| 0011 | Contactos de cobranza y promesas de pago. |
| 0012 | Cuentas donde el cliente puede pagar. |
| 0013 | Referencias del cliente y fiador del préstamo. |
| 0014 | Lista de verificación de la entrevista. |
| 0015 | Archivos adjuntos (fotos y PDF). |
| 0016 | Pedidos de préstamo de los clientes. |
| 0017 | Configuración del negocio (RTN, tope legal, valores iniciales). |
| 0018 | Límites de riesgo y ubicación al cobrar. |
| 0019 | Políticas escritas de «sin acceso directo» en cada tabla (la seguridad por fila ya negaba todo; ahora la regla se ve). |
| 0020 | Plataforma y prestamistas: tipo de negocio (prestamista o plataforma), estado de verificación, roles nuevos (administrador de plataforma y solicitante) y la tabla de **solicitudes de acceso de prestamistas**. |
| 0021 | El teléfono pasa a ser único **por negocio** (un mismo teléfono puede ser cliente de dos prestamistas); el correo sigue único en toda la base. |
| 0022 | **Mercado de ofertas**: las solicitudes de crédito de quienes lo necesitan, las ofertas de los prestamistas y los avisos (la campana). Además le pone departamento «Copán» a Crédito Inteligente. |
| 0023 | Seguimiento del mercado: en la solicitud aceptada se guarda **qué pedido** se creó en el negocio del prestamista (para que la persona vea si lo aprobaron o rechazaron), y en las ofertas la **fecha de corrección**. Solo agrega columnas que aceptan vacío. |
| 0024 | **Plan de cada prestamista** (Prueba, Básico, Profesional, Empresarial). Vacío = piloto sin límites (así quedan los negocios que ya existían). El sistema aplica sus límites de préstamos abiertos y de usuarios del equipo. |
| 0025 | **Facturación de la suscripción**: el precio mensual de cada plan (`plan_prices`) y las facturas mensuales de cada prestamista (`subscription_invoices`), que se pagan o se anulan con motivo, nunca se borran. |
| 0032 | **Claves de API**: las claves con las que otros sistemas leen los datos del negocio (`api_keys`). De la clave solo se guarda su resumen SHA-256 (nunca la clave), un prefijo para reconocerla, quién la creó, su último uso y si fue revocada. |
| 0031 | **Constancia de pagos que controla el cliente**: lo que un prestamista emite a su cliente con un código (`payment_certificates`: los hechos de cómo pagó, vigencia de 90 días, anulable) y la constancia que la persona adjunta a su solicitud del mercado (`credit_request_certificates`). Ninguna base se comparte entre prestamistas. |
| 0030 | **Marca del prestamista**: en `organizations`, el color (`brand_color`, validado) y el logo (`logo`, solo PNG o JPEG de hasta 256 KB). Sin tablas nuevas. |
| 0029 | **Pagar la suscripción por transferencia**: los avisos de pago de los prestamistas (`subscription_payment_notices`), con su comprobante opcional; un solo aviso pendiente por factura. |
| 0028 | **Cartera de cada cobrador**: en `borrowers`, el cobrador a cargo del cliente (`collector_id`, apunta a `users`; vacío = sin cobrador, solo lo ve el dueño). Sin tablas nuevas. |
| 0027 | **Verificación en dos pasos**: el secreto de la app autenticadora de cada cuenta, **cifrado** (`two_factor_secrets`), los **códigos de respaldo** de un solo uso (`two_factor_backup_codes`) y los **retos de inicio de sesión** (`login_challenges`) que se crean al escribir bien la contraseña de una cuenta con dos pasos. De los códigos de respaldo y de los retos solo se guarda su resumen (hash). |
| 0026 | **Correo de las cuentas**: en `users`, si el correo se comprobó (`email_verified_at`) y si la persona quiere avisos por correo (`email_notifications`); los **enlaces para recuperar la contraseña** (`password_reset_tokens`) y los **códigos para comprobar un correo** (`email_verification_codes`). De los enlaces y códigos solo se guarda su resumen (hash), nunca el valor. |

---

## 5. Las tablas: qué hay y qué guarda cada una

Son **40 tablas de datos** (más `schema_migrations`). Las agrupo por tema. Una **`*`** al lado de un dato significa que es obligatorio.

### 5.1 El negocio y las personas

| Tabla | Qué guarda | Datos principales |
|---|---|---|
| **`organizations`** | **El negocio** (Crédito Inteligente). Casi todo lo demás cuelga de aquí. | `name`, `kind` (`LENDER` o `PLATFORM`), `verification_status` (`PENDING`, `VERIFIED`, `SUSPENDED`), `department`, `municipality`, `currency` (moneda), `timezone`, `rtn`, `permit_number`, `address`, `phone`, `legal_apr_cap_bp` (tope legal de la tasa), `loan_defaults` (valores iniciales de un préstamo), `risk_limits` (límites de alerta). |
| **`users`** | **Las cuentas** que entran al sistema: dueño, cobrador, contador, **administrador de plataforma, solicitante** y los clientes del portal. | `role` (`OWNER`, `COLLECTOR`, `ACCOUNTANT`, `CLIENT`, `PLATFORM_ADMIN`, `APPLICANT`), `full_name`, `email`, `phone`, `password_hash` (la contraseña **cifrada**, nunca en texto), `status`, `failed_logins`, `locked_until` (bloqueo), `borrower_id` (si es un cliente, a quién corresponde). |
| **`sessions`** | **Las sesiones abiertas** (quién está dentro ahora). | `user_id`, `token_hash` (se guarda solo la huella del token), `expires_at`, `revoked_at`. |
| **`borrowers`** | **Los clientes** (a quienes se presta). | `full_name`, `national_id_enc` (el **DNI cifrado**), `national_id_hash` (una huella para buscar sin descifrar), `phone`, `address`, `status`, `privacy_consent_at` (cuándo aceptó el aviso de privacidad), `collector_id` (el cobrador a cargo: su cartera; vacío = sin cobrador). |
| **`borrower_references`** | Las **referencias** de cada cliente (máximo 5). | `borrower_id`, `full_name`, `phone`, `relationship`. |
| **`lender_applications`** | **Las solicitudes de acceso** que mandan los prestamistas desde la portada pública. No pertenecen a ningún negocio hasta que se verifican. | `business_name`, `owner_name`, `email`, `phone`, `rtn`, `permit_number`, `department`, `status` (`REQUESTED`, `IN_REVIEW`, `VERIFIED`, `REJECTED`), `reviewed_by`, `review_note`, `organization_id` (el negocio que nació al verificar). |

### 5.2 Préstamos y pagos

| Tabla | Qué guarda | Datos principales |
|---|---|---|
| **`loans`** | **Los préstamos.** | `code` (PR-0001…), `borrower_id`, `principal` (monto), `rate_bp` (tasa), `rate_period`, `payment_frequency`, `installments_count`, `interest_method`, `start_date`, `apr_bp` (la TEA), `status`, `approved_on`, `disbursed_on`, `closed_on`, `late_fee_policy` (cómo se cobra la mora), `grace_days`. |
| **`installments`** | **Las cuotas** de cada préstamo (una fila por cuota). | `loan_id`, `number`, `due_date`, `principal_due`, `interest_due`, `late_fee_due` (lo que **toca** pagar) y `principal_paid`, `interest_paid`, `late_fee_paid` (lo que **ya se pagó**). |
| **`payments`** | **Los pagos** (y sus reversos). **No se pueden editar ni borrar.** | `loan_id`, `amount`, `method` (`CASH`, `TRANSFER`, `DEPOSIT`), `reference`, `received_on`, `received_by`, `idempotency_key` (evita duplicados), `reverses_payment_id` y `reversal_reason` (si es un reverso), `latitude`/`longitude` (ubicación opcional). |
| **`payment_allocations`** | **Cómo se repartió cada pago**: cuánto fue a mora, a interés y a capital, en cada cuota. | `payment_id`, `installment_number`, `late_fee`, `interest`, `principal`. |
| **`receipts`** | **Los recibos** (uno por pago). | `payment_id`, `folio` (el número REC-000001), `verification_code` (lo que lleva el QR), `issued_on`. |
| **`reported_payments`** | **Los avisos de pago** que mandan los clientes (aún no son pagos reales). | `loan_id`, `reported_by`, `amount`, `method`, `reference`, `paid_on`, `status` (`PENDING`, `APPROVED`, `REJECTED`), `payment_id` (el pago real que nació al aprobar). |
| **`loan_requests`** | **Los pedidos de préstamo** que hacen los clientes desde su portal. | `borrower_id`, `amount`, `installments`, `payment_frequency`, `purpose`, `status` (`PENDING`, `APPROVED`, `REJECTED`, `CANCELLED`), `decided_by`, `decision_note`. |
| **`loan_guarantors`** | **El fiador** de un préstamo. | `loan_id`, `full_name`, `national_id_enc` (cifrado), `phone`, `relationship`. |
| **`payment_accounts`** | **Las cuentas bancarias** donde el prestamista recibe pagos (las que ve el cliente en «Dónde pagar»). | `bank_name`, `holder_name`, `account_number`, `account_type`, `active`. |

### 5.3 Cobranza

| Tabla | Qué guarda | Datos principales |
|---|---|---|
| **`collection_contacts`** | **Cada intento de cobro** (llamada, mensaje, visita) y las **promesas de pago**. **No se pueden editar ni borrar.** | `loan_id`, `contacted_by`, `channel` (`CALL`, `WHATSAPP`, `VISIT`, `OTHER`), `outcome` (`NO_ANSWER`, `SPOKE`, `PROMISED`, `REFUSED`), `note`, `promised_on`, `promised_amount`. |

### 5.4 Solicitudes (precalificación)

| Tabla | Qué guarda | Datos principales |
|---|---|---|
| **`prescreening_forms`** | **El formulario de las 5 preguntas** (versionado). | `version`, `definition` (las preguntas). |
| **`prescreening_submissions`** | **Las solicitudes** que llegan por el enlace público. | `applicant_name`, `phone`, `answers`, `outcome` (`APPLIES`, `REVIEW`, `NOT_APPLIES`), `score`, `reasons`, `status`, `decision`, `decision_note`, `contradicts_outcome` (si el humano contradijo al sistema). |
| **`interview_checklists`** | **La lista de verificación de la entrevista** de cada solicitud. | `submission_id`, `checked`. |

### 5.5 Contabilidad y bitácora

| Tabla | Qué guarda | Datos principales |
|---|---|---|
| **`journal_entries`** | **Los asientos contables** (el "libro diario"): un movimiento de dinero. **Inalterables.** | `entry_date`, `description`. |
| **`journal_lines`** | **Las líneas de cada asiento**: de dónde salió y a dónde fue el dinero. **Inalterables.** | `entry_id`, `account_code`, `debit` (débito), `credit` (crédito), `loan_id`. |
| **`audit_log`** | **La bitácora**: quién hizo qué y cuándo, **encadenada**. **Inalterable.** | `seq` (número de orden), `actor_id`, `action`, `entity`, `entity_id`, `event_on`, `details`, `prev_hash` y `row_hash` (los eslabones de la cadena). |
| **`audit_chain_heads`** | **El último eslabón** de la cadena de cada negocio (para poder encadenar el siguiente sin choques). | `last_seq`, `last_hash`. |

### 5.5b El mercado de ofertas (migración 0022)

| Tabla | Qué guarda | Datos principales |
|---|---|---|
| **`credit_requests`** | **Lo que publica quien necesita un crédito**: cuánto, en cuántas cuotas, para qué y en qué departamento. Sin DNI. Una sola abierta por persona. | `applicant_user_id`, `amount_cents`, `installments`, `department`, `status` (`OPEN`, `ACCEPTED`, `EXPIRED`, `CANCELLED`), `consent_at`, `consent_version`, `expires_at`, `accepted_offer_id`, `handoff_loan_request_id` (el pedido creado en el negocio del prestamista elegido). |
| **`credit_offers`** | **La oferta de un prestamista** a una solicitud, con el costo real al año y el total calculados por el sistema. Una por prestamista y solicitud. | `request_id`, `lender_organization_id`, `rate_bp`, `interest_method`, `apr_bp`, `first_installment_cents`, `total_to_pay_cents`, `status` (`SENT`, `ACCEPTED`, `DECLINED`, `WITHDRAWN`), `revised_at` (si el prestamista la corrigió). |
| **`notifications`** | **Los avisos de la campana** de cada persona. | `user_id`, `kind`, `title`, `link`, `read_at`. |

### 5.5c Facturación de la suscripción (migración 0025)

| Tabla | Qué guarda | Datos principales |
|---|---|---|
| **`plan_prices`** | **El precio mensual de cada plan**, en centavos. Un plan sin fila queda «por confirmar» y no se factura. | `plan`, `monthly_price`, `updated_by`. |
| **`subscription_invoices`** | **Las facturas mensuales** de cada prestamista: una por mes. Se pagan (con método y referencia) o se anulan con motivo. | `organization_id`, `period` (AAAA-MM), `plan`, `amount`, `status` (`PENDING`, `PAID`, `VOID`), `issued_on`, `due_on`, `paid_on`, `payment_method`, `void_reason`. |

### 5.5d Correo de las cuentas (migración 0026)

| Tabla | Qué guarda | Datos principales |
|---|---|---|
| **`password_reset_tokens`** | **Los enlaces de «¿Olvidaste tu contraseña?»**. Sirven una sola vez y vencen a los 30 minutos; pedir otro deja sin efecto el anterior. Se guarda solo el resumen del enlace. | `user_id`, `token_hash` (único), `expires_at`, `used_at`. |
| **`email_verification_codes`** | **Los códigos de 6 dígitos** para comprobar un correo. Vencen a los 15 minutos, admiten 5 intentos y cada persona tiene a lo sumo uno pendiente. Se guarda solo su resumen. | `user_id`, `email`, `code_hash`, `attempts`, `expires_at`, `used_at`. |

En **`users`** se agregan `email_verified_at` (el correo se comprobó con un código o con el enlace de recuperación; solo a correos comprobados se envían avisos) y `email_notifications` (la persona puede apagar los avisos por correo; la campana sigue igual).

### 5.5e Verificación en dos pasos (migración 0027)

| Tabla | Qué guarda | Datos principales |
|---|---|---|
| **`two_factor_secrets`** | **El secreto de la app autenticadora** de cada cuenta, **cifrado** con la llave de campos (como el DNI). Mientras `confirmed_at` está vacío la persona la está configurando y todavía no se le exige. | `user_id` (una fila por cuenta), `secret_encrypted`, `confirmed_at`, `last_step` (el último periodo de 30 segundos aceptado: un código no sirve dos veces). |
| **`two_factor_backup_codes`** | **Los 10 códigos de respaldo** de quien pierde el teléfono. Cada uno sirve una vez; se guarda solo su resumen. | `user_id`, `code_hash` (único por cuenta), `used_at`. |
| **`login_challenges`** | **El «reto»** que se crea al escribir bien la contraseña de una cuenta con dos pasos: sin resolverlo con el código no hay sesión. Vence a los 5 minutos y admite 5 intentos; se guarda solo su resumen. | `user_id`, `token_hash` (único), `attempts`, `expires_at`, `used_at`. |

### 5.5f Pagos de la suscripción, marca y constancias (migraciones 0029 a 0031)

| Tabla | Qué guarda | Datos principales |
|---|---|---|
| **`subscription_payment_notices`** | **El aviso «ya pagué»** de un prestamista sobre una factura de su suscripción. La plataforma lo confirma (la factura queda pagada) o lo rechaza con motivo. Una factura tiene a lo sumo un aviso pendiente. | `organization_id`, `invoice_id`, `amount`, `method` (`TRANSFER`, `DEPOSIT`), `reference`, `paid_on`, `voucher` (foto o PDF, opcional), `status` (`PENDING`, `CONFIRMED`, `REJECTED`), `decided_by`, `decision_note`. |
| **`payment_certificates`** | **La constancia de pagos** que un prestamista emite a su cliente, con un código de verificación. Es un papel con los hechos de cómo pagó; vale 90 días y se puede anular. | `organization_id`, `borrower_id`, `code` (único), `borrower_label` (nombre de pila e inicial), `stats` (los hechos), `issued_on`, `expires_on`, `revoked_at`. |
| **`credit_request_certificates`** | **La constancia que una persona adjunta** a su solicitud abierta del mercado (una por solicitud). | `request_id`, `certificate_id`. |

En **`organizations`** se agregan `brand_color` (el color del negocio, `#rrggbb`), `logo` y `logo_content_type` (solo PNG o JPEG, hasta 256 KB; la base lo hace cumplir).

### 5.5g Claves de API para otros sistemas (migración 0032)

| Tabla | Qué guarda | Datos principales |
|---|---|---|
| **`api_keys`** | **Las claves de API** que el dueño crea para que otro sistema (contabilidad, una hoja de cálculo) **lea** los datos del negocio. Son de solo lectura. La clave completa se muestra una sola vez y **no se guarda**: solo su resumen SHA-256, como una contraseña. | `organization_id`, `name` (para qué sistema), `key_prefix` (el comienzo, para reconocerla), `key_hash` (único, SHA-256), `created_by`, `last_used_at`, `revoked_at`, `revoked_by`. Un negocio puede tener hasta 5 activas. |

### 5.6 Archivos y contadores

| Tabla | Qué guarda | Datos principales |
|---|---|---|
| **`attachments`** | **Archivos**: fotos del DNI, contrato firmado, comprobantes de pago. Se guardan **dentro de la base**. | `owner_type` (`BORROWER`, `LOAN`, `PAYMENT_REPORT`), `kind`, `filename`, `content_type`, `size_bytes` (**máximo 2 MB**), `content`. Solo se aceptan **PDF, JPEG y PNG**. |
| **`loan_counters`** | El **contador** para numerar los préstamos (PR-0001, PR-0002…). | `last_number`. |
| **`receipt_counters`** | El **contador** para numerar los recibos (REC-000001…). | `last_number`. |

### Las cuentas contables que se usan
Los asientos usan un **plan de cuentas** corto, con códigos fijos:

| Código | Cuenta | Qué es |
|---|---|---|
| 1101 | Caja | Dinero en efectivo. |
| 1102 | Bancos | Dinero en cuentas bancarias. |
| 1201 | Cartera de préstamos | Capital prestado que me deben. |
| 3101 | Capital del propietario | Lo que el dueño aportó. |
| 3102 | Retiros del propietario | Lo que el dueño sacó. |
| 4101 | Ingresos por intereses | Intereses ganados. |
| 4102 | Ingresos por mora | Mora cobrada. |
| 5101 | Pérdida por incobrables | Préstamos castigados. |
| 5201 | Gastos operativos | Gastos del negocio. |

---

## 6. Cómo se relacionan las tablas

```
                         organizations  (el negocio: todo cuelga de aquí)
                               │
        ┌──────────────┬───────┼─────────────┬───────────────┐
      users        borrowers   │        payment_accounts   audit_log
   (cuentas)       (clientes)  │
        │              │       │
        │         borrower_references, loan_requests
        │              │
        └─ client ──► loans ◄──┴── loan_guarantors, collection_contacts, reported_payments
                         │
                    installments (cuotas)
                         │
                      payments ──► payment_allocations (cómo se repartió)
                         │  └────► receipts (el recibo)
                         │
                  journal_entries ──► journal_lines (el asiento contable)
```

Cómo leerlo: **un cliente tiene muchos préstamos; un préstamo tiene muchas cuotas y muchos pagos; un pago tiene su reparto, su recibo y su asiento contable.** Todo pertenece a un negocio (`organization_id`).

---

## 7. Cómo se guardan los datos (cosas que sorprenden)

- **El dinero va en centavos enteros.** L 656.25 se guarda como `65625`. Así no hay errores de redondeo. La pantalla lo convierte a lempiras al mostrarlo. (Por eso en la base verás números como `250000` para L 2,500.)
- **Las tasas van en "puntos base":** 1 punto base = 0.01 %. Un 5 % es `500` (columna `rate_bp`). Una TEA de 178.05 % es `17805` (`apr_bp`).
- **Los identificadores son `uuid`:** códigos largos y únicos (como `01a2337e-dadc-741a-…`) en vez de 1, 2, 3. No se pueden adivinar. Los códigos que ve la gente (PR-0001, REC-000001) son aparte.
- **Los estados se guardan en inglés** (`ACTIVE`, `PAID_OFF`…) y la pantalla los muestra en español:

| En la base | En la pantalla |
|---|---|
| `PENDING_SIGNATURE` | Pendiente de firma |
| `ACTIVE` | Activo |
| `PAID_OFF` | Pagado |
| `WRITTEN_OFF` | Castigado |
| `CANCELLED` | Cancelado |
| `FLAT` / `DECLINING` / `INTEREST_ONLY` | Interés fijo / Sobre saldo / Solo interés |
| `WEEKLY` / `BIWEEKLY` / `MONTHLY` | Semanal / Quincenal / Mensual |
| `OWNER` / `COLLECTOR` / `ACCOUNTANT` / `CLIENT` | Dueño / Cobrador / Contador / Cliente |

- **El DNI nunca se guarda en claro:** `national_id_enc` es el DNI **cifrado** (AES-256-GCM) y `national_id_hash` es una huella para buscar y detectar duplicados sin descifrar. Las llaves de cifrado están en el servidor, no en la base.
- **Las contraseñas nunca se guardan:** solo `password_hash`, el resultado de una operación de un solo sentido (scrypt). Ni nosotros podemos leerlas.

---

## 8. Los candados de la base (por qué es confiable)

La base misma impide cosas, **aunque el código se equivoque**:

| Candado | Qué impide | Dónde |
|---|---|---|
| **Inmutabilidad** | Editar o borrar un pago, un reparto, un recibo, un asiento contable, una línea de asiento, la bitácora o un contacto de cobranza. Un trigger lo rechaza. | `payments`, `payment_allocations`, `receipts`, `journal_entries`, `journal_lines`, `audit_log`, `collection_contacts` |
| **La contabilidad cuadra** | Un asiento donde débitos y créditos no sumen lo mismo. Se comprueba al terminar la transacción. | `journal_lines` |
| **Reverso válido** | Un pago normal siempre es positivo; un reverso siempre es negativo, con motivo, y apunta al pago que cancela. Un pago solo se puede revertir una vez. | `payments` |
| **Sin duplicados de cobro** | Registrar dos veces el mismo cobro (por ejemplo, al volver el internet). Cada cobro lleva una `idempotency_key` única. | `payments` |
| **Sin duplicados de cliente** | Dos clientes con el mismo DNI en un mismo negocio. | `borrowers` |
| **Valores válidos** | Montos negativos o cero, estados inventados, cuotas fuera de rango (1 a 52), archivos de más de 2 MB o de otro tipo, latitudes imposibles. | `CHECK` en cada tabla |
| **Rechazo con motivo** | Un pedido rechazado sin explicación; un pago reportado decidido sin fecha. | `loan_requests`, `reported_payments` |
| **No mezclar negocios** | Un préstamo de un negocio apuntando a un cliente de otro. Las llaves compuestas (`organization_id` + id) lo impiden. | `loans`, `users`, etc. |
| **Seguridad por fila (RLS)** | Que alguien de internet lea las tablas directo desde Supabase. Está activada en **todas** las tablas, cada una con su política escrita de «sin acceso directo»: para cualquier rol de internet, la respuesta es "negar todo". Solo el servidor (que se conecta como dueño) entra. | Las 26 tablas |

**Por qué importa:** en un Excel, quien quiere "arreglar" un pago lo edita y nadie se entera. Aquí **no se puede**: el error se corrige con un reverso, y todo queda en la bitácora.

---

## 9. Un cobro paso a paso: qué filas se crean

Ejemplo real del negocio de ejemplo: **el 19 de octubre de 2026, Luis pagó la cuota 1 de su préstamo PR-0001** (L 656.25 en efectivo). En **una sola transacción** se hace todo esto:

1. **`payments`:** nueva fila con `amount = 65625`, `method = CASH`, `received_on = 2026-10-19` y una `idempotency_key` única.
2. **`payment_allocations`:** cómo se repartió: `late_fee = 0`, `interest = 3125` (L 31.25), `principal = 62500` (L 625.00), para la cuota 1.
3. **`installments`:** la cuota 1 se actualiza: `interest_paid = 3125`, `principal_paid = 62500`. Queda saldada.
4. **`receipts`:** nuevo recibo con `folio = 1` (REC-000001) y su `verification_code` (lo que lleva el QR).
5. **`journal_entries` + `journal_lines`:** el asiento contable:

| Cuenta | Débito | Crédito |
|---|---|---|
| 1101 Caja | 656.25 | |
| 1201 Cartera de préstamos | | 625.00 |
| 4101 Ingresos por intereses | | 31.25 |

   Débitos (656.25) = créditos (625.00 + 31.25). **Cuadra.**
6. **`audit_log`:** una fila nueva en la bitácora, con la huella de la anterior (`prev_hash`) y la suya (`row_hash`).

Si cualquiera de esos pasos falla, **ninguno se guarda**. Y si ese pago estuvo mal, **no se edita**: se crea un reverso (un pago con monto negativo) y todo lo anterior se compensa.

---

## 10. La bitácora encadenada (cómo funciona por dentro)

Cada fila de `audit_log` guarda dos huellas:
- `prev_hash`: la huella de la fila anterior.
- `row_hash`: la huella calculada con **el contenido de esta fila + `prev_hash`**.

Así las filas forman una cadena: la fila 2 apunta a la 1, la 3 a la 2, etc. (por ejemplo, en la base local la fila 1 tiene `row_hash = c8337901…` y la fila 2 tiene `prev_hash = c8337901…`; en otra base las huellas serán distintas). Si alguien cambiara el contenido de una fila vieja, su huella ya no coincidiría y **toda la cadena posterior se rompería**. El sistema recalcula la cadena y por eso puede decir **«Integridad verificada»**.

---

## 11. El negocio de ejemplo, en números

Con los 10 clientes de ejemplo, la base contiene aproximadamente:

| Tabla | Filas |
|---|---|
| `borrowers` (clientes) | 10 |
| `users` | 14 en la base local (4 del personal + 10 clientes); en producción 15 (5 del personal + 10 clientes) |
| `loans` (préstamos) | 8 |
| `installments` (cuotas) | 42 |
| `payments` (pagos) | 13 |
| `receipts` (recibos) | 13 |
| `journal_entries` / `journal_lines` | 22 / 57 |
| `audit_log` (bitácora) | 86 |
| `loan_requests` (pedidos) | 10 |
| `collection_contacts` | 4 |
| `reported_payments` | 1 (el de Gloria) |
| `borrower_references` | 9 |

Es una base **muy pequeña** (unos 10 MB en una base local). Con esta cantidad de datos el tamaño no es problema para el plan gratuito; lo que más pesa para pasar a un plan de pago es la **falta de respaldos automáticos**.

---

## 12. Cuidados y límites (importante)

### Plan gratuito de Supabase
- **No hace respaldos automáticos.** Por eso existe el comando de **copia de seguridad** (`db:backup`, que guarda un archivo en la carpeta `backups/`, fuera de GitHub) y la descarga **Copia completa (JSON)** en *Exportar datos*.
- **Pausa el proyecto tras ~1 semana sin uso.** Hay que abrirlo en los días previos a una presentación.
- Antes de usarlo con dinero real de un cliente hay que pasar a un plan con respaldos y **cotizarlo con el cliente**.

### Las llaves de cifrado
`FIELD_ENCRYPTION_KEY` y `FIELD_HASH_KEY` protegen los DNI. **Si se pierden, los DNI cifrados no se pueden recuperar** (por eso hay que guardar una copia en un lugar seguro). Deben ser **las mismas** en Render y en cualquier computadora que se conecte a la base: con otras llaves, los DNI existentes no se pueden leer.

### Secretos
La contraseña de la base de datos y las llaves **nunca** se ponen en el código ni en GitHub: solo en el `.env` (que Git ignora) y en las variables de entorno de Render. Un buscador de secretos corre en cada pull request para evitar descuidos.

### Si abres el panel de Supabase (Table Editor)
- Sirve para **mirar** las tablas y los datos. **No edites ni borres filas a mano.** Aunque el panel lo permita, hacerlo se salta las reglas del sistema (cuentas que no cuadran, bitácora con cadena rota, etc.). Los pagos y asientos tienen candados que lo impiden, pero el resto de tablas no, y un cambio a mano no queda en la bitácora.
- Los cambios de datos se hacen desde el sistema (o con los comandos del proyecto), no desde el panel.

### Reiniciar los datos
El comando `db:reiniciar` **borra todos los datos** del negocio y recarga el ejemplo (conserva la organización, las cuentas del personal y lo de la plataforma: precios de los planes, solicitudes de prestamistas y la cuenta de banco donde se cobra la suscripción). Lo corre solo David, guarda antes una copia en `backups/` y se niega a correr si en la base hay más de un prestamista (la plataforma no cuenta). Por eso, si se necesita, se corre **antes** de `db:mercado`, el comando que **agrega** (no borra) los prestamistas de ejemplo, a Juan y sus ofertas para la demostración.

---

## 13. Preguntas frecuentes sobre la base de datos

**¿Por qué guardan los archivos (fotos y PDF) dentro de la base y no en otro servicio?** Para no depender de otro servicio ni de otra cuenta. Con un tope de 2 MB por archivo y fotos que el navegador reduce solas, la base los aguanta bien en esta etapa. Si algún día crecen, se pueden mover a un almacenamiento de archivos.

**¿Por qué hay una columna `organization_id` en casi todas las tablas?** Porque el sistema está pensado para que **más de un negocio** pueda usarlo sin ver los datos de otro. Cada fila dice a qué negocio pertenece, y el servidor siempre filtra por él. Una prueba automática intenta entrar a datos de otro negocio y debe fallar.

**¿Por qué los clientes están en `borrowers` y también en `users`?** `borrowers` es la **persona a la que se presta** (todos los clientes). `users` es la **cuenta para entrar** al sistema. Un cliente solo tiene fila en `users` si se le **dio acceso al portal**; esa fila apunta a su `borrower_id`.

**¿Dónde se guarda "cuánto debe" un cliente?** No se guarda como un número suelto: se **calcula** sumando lo que falta en cada cuota (`installments`: lo que toca pagar menos lo ya pagado). Así nunca queda desactualizado.

**¿Y el capital y la ganancia?** Tampoco hay una columna de "capital". Se calculan a partir de los asientos contables (`journal_lines`). Por eso el Tablero siempre coincide con Contabilidad.

**¿Qué pasa si se borra una fila a mano?** En las tablas inmutables, la base lo rechaza. En las demás se puede, y por eso **no se debe editar a mano**.

**¿Qué es `schema_migrations`?** La tabla que anota qué migraciones ya se aplicaron. Hoy dice 32 de 32.

**¿Cómo sabemos que la base está bien?** El comando `db:check` comprueba la conexión cifrada, que las 32 migraciones estén aplicadas y que la seguridad por fila esté activa en todas las tablas; debe terminar con «Todo en orden».

---

## 14. Glosario de base de datos

| Término | Significado corto |
|---|---|
| **Tabla** | Una "hoja" de la base: clientes, préstamos, pagos. |
| **Fila / registro** | Un elemento de la tabla: un cliente, un pago. |
| **Columna** | Un dato de cada fila: nombre, monto, fecha. |
| **Llave primaria (PK)** | El identificador único de cada fila (`id`). |
| **Llave foránea (FK)** | Una columna que apunta a otra tabla (`borrower_id` apunta a un cliente). |
| **SQL** | El idioma para hablarle a una base de datos. |
| **ORM** | Herramienta que escribe el SQL por uno. **Aquí no se usa.** |
| **Migración** | Un archivo que cambia la estructura de la base. |
| **Transacción** | Un grupo de cambios que se guardan todos o ninguno. |
| **Trigger** | Una regla automática de la base que se dispara al insertar, editar o borrar. |
| **`CHECK`** | Una regla de valores válidos en una columna. |
| **RLS** | Seguridad por fila: reglas de quién puede ver qué. Aquí está activada para bloquear el acceso público. |
| **Índice** | Un "índice del libro" que acelera las búsquedas. Hay 64 en la base. |
| **`uuid`** | Identificador largo y único, imposible de adivinar. |
| **Hash / huella** | El resultado de una operación de un solo sentido; sirve para comprobar sin guardar el original. |
| **Cifrado** | Guardar un dato de forma que solo se lee con una llave. |
| **Pooler** | Intermediario de Supabase que reparte las conexiones a la base. |
| **Respaldo (backup)** | Una copia de los datos para poder recuperarlos. |
