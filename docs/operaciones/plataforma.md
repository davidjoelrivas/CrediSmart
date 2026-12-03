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

## Lo que todavía NO existe

Documentos adjuntos en la solicitud (por ahora se piden fuera del sistema), avisos automáticos por correo, cobro de suscripciones y límites de plan, y el mercado de ofertas para quien pide crédito. La página «Necesito un crédito» lo dice con claridad.
