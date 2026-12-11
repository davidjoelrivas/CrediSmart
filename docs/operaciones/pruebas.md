# Pruebas de CrediSmart

Todas las pruebas se corren desde la carpeta del proyecto. En Windows, si `pnpm` no responde, usa `node "$env:APPDATA\npm\node_modules\pnpm\bin\pnpm.mjs"` en lugar de `pnpm`.

## Resumen de lo que hay (8 de diciembre de 2026)

| Tipo | Cantidad | Qué comprueba | Cómo se corre |
|---|---|---|---|
| Dominio | 295 | Cuotas, intereses, mora, pagos, contabilidad, TEA y precalificación, incluidas pruebas de propiedades (fast-check) | `pnpm --filter @app/domain test` |
| API (unitarias) | 617 | Casos de uso y rutas con adaptadores en memoria; acceso indebido entre roles y organizaciones; arquitectura hexagonal | `pnpm --filter @app/api test` |
| Integración | 154 | La API y la base con **PostgreSQL real**: migraciones, restricciones, concurrencia, inmutabilidad y la carga del negocio de ejemplo | `pnpm --filter @app/api test:integration` |
| Web | 359 | Pantallas y flujos con un servidor simulado; auditoría de accesibilidad (axe-core) de las pantallas principales | `pnpm --filter @app/web test` |
| Contratos | 24 | Validación de las solicitudes de la API | `pnpm --filter @app/contracts test` |
| Herramientas | 15 | El buscador de secretos, la unión de los reportes de cobertura y el generador de la presentación | `pnpm test:tools` |
| **Total** | **1464** | | |
| E2E | 1 recorrido | Todo el sistema en un navegador real | `pnpm e2e` |
| Carga | 1 prueba | Tiempo de respuesta con muchos usuarios | `pnpm load` |

Las pruebas de integración necesitan un PostgreSQL **local** (`postgres://postgres@127.0.0.1:5432`). Por seguridad se niegan a correr contra cualquier otro servidor.

## Recorrido E2E (`e2e/smoke.mjs`)

Abre un navegador de verdad (Chrome o Edge) y recorre 44 pasos. Sin iniciar sesión: la portada con la calculadora «¿Cuánto te costaría?» y el ranking de confianza, y una casa comercial que pide acceso diciendo qué tipo de negocio es. Como el dueño y como un cliente: ver en «Mi sistema» que el catálogo está apagado (y que su API responde 403), iniciar sesión, abrir cada pantalla, activar la verificación en dos pasos y entrar con el código de la app y con uno de respaldo (que solo sirve una vez), asignar un cliente a un cobrador y comprobar que el cobrador solo ve su cartera (y no el tablero), poner el logo y el color del negocio y sacar un recibo con su marca, emitir una constancia de pagos, comprobarla sin iniciar sesión y anularla, registrar capital, crear un cliente con referencia y documento, aprobar un préstamo con fiador, subir el contrato firmado, desembolsar, cobrar y abrir el recibo, registrar un contacto con promesa, dar acceso al portal, descargar contrato y recibo como cliente, avisar un pago con comprobante, pedir un préstamo y aprobarlo, liquidar y bajar la constancia de cancelación, descargar la copia JSON y verificar que la bitácora sigue íntegra.

```powershell
# 1. Con el servidor local corriendo y la demo cargada:
$env:E2E_PASSWORD = "la-clave-de-la-demo"
node e2e/smoke.mjs
```

Arranca el servidor local con `LOGIN_RATE_LIMIT=1000 GLOBAL_RATE_LIMIT=100000` (el recorrido inicia sesión muchas veces por minuto y, con el límite normal, el sistema responde 429; el flujo «Pruebas completas» de GitHub ya lo hace). Variables opcionales: `E2E_COLLECTOR` (un cobrador de la demo; por defecto `cobrador@credismart.app`), `E2E_BASE_URL` (por defecto `http://localhost:3200`), `E2E_OWNER`, `E2E_BROWSER` (ruta de Chrome o Edge) y `E2E_SHOTS` (carpeta para guardar capturas). Con `E2E_PLATFORM_ADMIN` y `E2E_PLATFORM_PASSWORD` (una cuenta de administrador de plataforma de la base de pruebas) también recorre el soporte de cuentas y **la casa comercial de punta a punta**: la plataforma la verifica, nace con el catálogo encendido, agrega un artículo con costo y existencias (sin mercadería no se puede vender; registra una entrada), lo vende a plazos con prima, lo entrega sin sacar dinero de caja (se comprueba el asiento: L 18,000 en ventas a plazos y L 3,000 de prima en caja, la bodega baja a cero y la ganancia es L 5,000) y cobra la primera cuota. También recorre **la empresa con planilla**: la plataforma la verifica y nace con la planilla encendida, registra un colaborador con su código de empleado, le da un crédito y saca su contrato, abre la planilla, baja el CSV para Recursos Humanos, la aplica y comprueba que aplicarla otra vez no cobra nada. El flujo «Pruebas completas» de GitHub crea esa cuenta y la usa. Esa cuenta debe empezar **sin** la verificación en dos pasos (el paso de plataforma la activa sola, porque es obligatoria); si ya la tiene, quítala antes con `pnpm --filter @app/api users:reset-two-factor --email <cuenta>` o indica la clave de su app en `E2E_PLATFORM_TOTP_SECRET`. Lo mismo vale para la cuenta del dueño: el E2E activa y desactiva sus dos pasos, y si una corrida se corta a la mitad hay que quitarlos con ese mismo comando.

> **Crea datos** (un cliente nuevo, préstamos y pagos con nombres únicos). Úsalo solo contra una base de pruebas o la demo, **nunca contra datos reales**. Se puede repetir sin limpiar.

## Prueba de carga (`scripts/load-test.mjs`)

Varios usuarios simultáneos piden el tablero, las listas y la cobranza durante unos segundos; mide mediana, p95, p99 y errores. Solo **lee** datos.

```powershell
$env:LOAD_PASSWORD = "la-clave-de-la-demo"
node scripts/load-test.mjs --seconds 15 --concurrency 20
```

El sistema limita las solicitudes por minuto para protegerse. Para medir la capacidad real, arranca el servidor de pruebas con `GLOBAL_RATE_LIMIT=100000`. Contra producción verás respuestas 429 («limitadas»); eso es la protección funcionando, no un error.

**Resultado de referencia** (servidor y PostgreSQL en la misma computadora, datos de demostración, 20 usuarios a la vez durante 12 s):

| Medida | Resultado |
|---|---|
| Solicitudes por segundo | ~826 |
| Mediana / p95 / p99 | 23 ms / 47 ms / 56 ms |
| Errores | 0 % |

En producción (Render gratis + Supabase gratis) los tiempos serán mayores por la distancia a la base y porque el servicio se duerme tras un rato sin uso (la primera carga puede tardar hasta 1 minuto). Mauricio es un solo usuario, así que la capacidad sobra con mucho margen.

## En GitHub

- **Acciones fijadas por huella:** las acciones de los flujos (`actions/checkout`, `setup-node`, `pnpm/action-setup`, `upload-artifact` y la de SonarCloud) van fijadas por el SHA de un commit, con su versión en un comentario, para que nadie pueda cambiar lo que corre con nuestros permisos moviendo una etiqueta. Una prueba (`scripts/workflows-pinned.test.mjs`) falla si una queda con etiqueta suelta, y Dependabot (mensual) abre una pull request para actualizar cada huella.
- **CI** (cada pull request y cada cambio a `main`): búsqueda de secretos, pruebas de las herramientas, tipos, pruebas unitarias con cobertura, pruebas de integración contra PostgreSQL y compilación de la web.
- **SonarCloud:** hoy analiza en **modo automático** (no hay `SONAR_TOKEN` en GitHub, por eso el paso del CI sale «skipped»): en ese modo **no lee `sonar-project.properties`**. Lo que se excluye se configura en SonarCloud → el proyecto → *Administration → Analysis Scope → Source File Exclusions*; ahí está `db/migrations/**`, porque son scripts de PostgreSQL y Sonar les aplica una regla de Oracle (`plsql:CharVarchar`: pide VARCHAR2 en lugar de `char(64)`) que no corresponde. Las migraciones ya aplicadas no se pueden editar (el migrador compara su checksum).
- **Pruebas completas (manual):** en la pestaña *Actions* → *Pruebas completas (manual)* → *Run workflow*. Levanta un PostgreSQL temporal, carga la demo, corre el E2E y la prueba de carga, y guarda las capturas. No toca producción. *(Este flujo reproduce los mismos pasos que se probaron en la computadora local; la primera corrida en GitHub puede pedir algún ajuste.)*
