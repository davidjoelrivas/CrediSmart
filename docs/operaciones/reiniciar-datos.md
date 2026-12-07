# Reiniciar los datos y cargar un negocio de ejemplo

Sirve para que quien prueba el sistema (el equipo, el ingeniero que lo revisa, la persona que lo presenta) tenga siempre
un negocio **realista y limpio**, y no los restos de pruebas anteriores. Es un comando de operaciones: corre en una
terminal, no existe ningún botón en el sistema que lo haga.

## Qué hace

1. Muestra qué hay hoy (clientes, préstamos, pagos, asientos) y **se niega a seguir** si la base tiene más de un
   negocio (organización): así nunca se borran datos de otro.
2. Guarda una **copia de todo lo que había** en la carpeta `backups/` (no se sube a GitHub).
3. **Borra** clientes, préstamos, pagos, recibos, contabilidad, bitácora, pedidos, archivos y las cuentas de clientes del
   portal. Todo en una sola transacción: si algo falla, no se borra nada.
4. **Conserva** el negocio (nombre y configuración, incluido su color de marca y su logo) y las cuentas del personal (dueño,
   cobrador, contador, administrador de plataforma) **con sus mismas contraseñas**. También conserva **lo de la plataforma**: los
   precios de los planes, las solicitudes de acceso de prestamistas y las cuentas de banco donde CrediSmart cobra la suscripción
   (las cuentas de banco del propio prestamista sí se borran: son parte de su negocio). Las sesiones abiertas se cierran: hay que
   volver a entrar.
5. Carga un negocio de ejemplo **usando los mismos casos de uso que usa el sistema** (no inserta filas a mano): la
   contabilidad cuadra, la bitácora queda encadenada y los recibos existen.

## Cómo se corre

Primero sin `--yes`: solo muestra lo que se borraría y no cambia nada.

```powershell
cd C:\Users\DAVID\Desktop\dev\CrediSmart
node "$env:APPDATA\npm\node_modules\pnpm\bin\pnpm.mjs" --filter @app/api db:reiniciar
```

Para ejecutarlo de verdad:

```powershell
node "$env:APPDATA\npm\node_modules\pnpm\bin\pnpm.mjs" --filter @app/api db:reiniciar --yes
```

Si solo se quiere dejar el negocio en cero, sin el ejemplo: agregar `--vacio`.

Contra producción hace falta tener en el entorno (el archivo `.env`) la conexión a Supabase (`DATABASE_URL` y
`DATABASE_PASSWORD`) y las dos llaves de cifrado (`FIELD_ENCRYPTION_KEY` y `FIELD_HASH_KEY`), exactamente las mismas
que usa el servicio en Render: con otras llaves los datos cifrados no se podrían leer. **Es irreversible** salvo por la copia
de `backups/`; por eso exige `--yes` y se niega a correr con más de una organización.

## El negocio de ejemplo

Cuenta la historia de **octubre a noviembre de 2026, con corte el 1 de diciembre de 2026** (el comando se niega si hoy es
antes de esa fecha, porque no se puede contar una historia que todavía no pasó).

- **Capital:** L 500,000: L 350,000 en banco y L 150,000 en efectivo, aportados al empezar.
- **Diez clientes** que piden desde el portal (cada uno con su acceso y una contraseña provisional que el comando muestra
  **una sola vez**). El prestamista aprueba, rechaza o deja pendiente, como lo haría una persona.
- **Situaciones variadas:** uno ya pagó todo; cuatro van al día (uno con prórroga concedida, otro que pagó dentro de la
  gracia, otro que paga solo interés cada mes); dos están en mora (uno con una promesa de pago incumplida, otro con una
  transferencia avisada por revisar); uno pidió más de lo que su historia permite y se le rechazó con explicación;
  uno fue aprobado y espera firma y entrega del dinero; otro tiene un pedido nuevo por revisar.
- **Lo prestado nunca pasa del capital:** unos L 59,500 entregados y L 8,000 comprometidos; sobra caja de sobra y el
  control de capital sigue activo.
- **Lo que se construyó después también trae datos:** dos **constancias de pagos** emitidas (la de Luis Enrique, que pagó todo, y la
  de Carlos Alberto, que va al día; se verifican en `/constancia/<código>`), el **color de la marca** del negocio (si todavía no
  había elegido uno; si ya lo había elegido, se respeta el suyo; el logo lo sube el dueño) y una **clave de API de solo lectura**
  llamada «Contabilidad (ejemplo)», que se muestra **una sola vez** (después solo queda su resumen). Si no la anotas, se revoca en
  Configuración y se crea otra.
- Al terminar imprime el capital, la caja, lo disponible para prestar y los accesos de cada cliente.

## Cómo se comprobó

- `escenario.integration.test.ts` (10 pruebas, contra una base de PostgreSQL aparte): limpia sin tocar al personal ni a lo de la
  plataforma (precios, solicitudes, cuenta donde se cobra), se niega con dos organizaciones, las constancias y la clave de API del
  ejemplo funcionan, carga el escenario, la contabilidad cuadra, la bitácora verifica, los recibos
  existen, ningún préstamo excede el capital y lo prometido coincide con lo que se imprime.
- Corrida completa en la base local y revisión en un navegador real: tablero, préstamos, pedidos, ruta, cobranza,
  bitácora y contabilidad coinciden con lo cargado.
- No se ha corrido contra producción desde el desarrollo: eso lo hace la persona dueña del negocio, con el comando de
  arriba.

## Después de correrlo

1. Entrar con el usuario del personal de siempre (se cerraron las sesiones).
2. Revisar el **Tablero**: capital total ≈ L 500,806.84, 6 préstamos activos, 2 en mora, 1 pagado.
3. Revisar **Contabilidad**: debe decir «La contabilidad cuadra».
4. Revisar **Bitácora**: debe decir «Integridad verificada».
5. Entrar al portal con un cliente de los que imprimió el comando.
