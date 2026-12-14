# Bitácora de uso de IA

Registro honesto de cómo se usó un asistente de IA (Claude Code, de Anthropic) en este proyecto: qué hizo la IA, qué decidió y revisó la persona, cómo se verificó el resultado y qué errores cometió la IA. Se agrega una entrada por cada sesión de trabajo importante.

**Reglas que se siguen:**

- La IA escribe código y documentación; **David (el autor) revisa y hace todos los commits y pushes** con su propia cuenta de GitHub. La IA no tiene acceso al repositorio remoto.
- Todo cambio se verifica con pruebas automáticas antes de darse por bueno.
- Ninguna decisión sobre aprobar o rechazar a una persona la toma el sistema: es siempre humana.
- Los commits todavía **no están firmados** (la configuración de firma está pendiente).

---

## 2026-11-17: Plan maestro y primera arquitectura

- **Objetivo:** definir qué construir para un prestamista real (Mauricio Mejía, "Crédito Inteligente", San Nicolás, Copán), con stack, arquitectura y alcance.
- **La IA hizo:** el documento maestro del proyecto (visión, reglas de negocio, arquitectura hexagonal, stack, mapa de entregables del curso), investigación de mercado y del marco legal de tasas de interés en Honduras.
- **David decidió:** el nombre del producto, que **no se puede usar un ORM** (única restricción real del curso) y que el sistema sea escalable y profesional.
- **Verificación:** David revisó el plan y lo aprobó por partes.
- **Nombre del producto:** la IA propuso "Abonia", que David rechazó; se eligió "Varas" y el 19 de noviembre David decidió el nombre definitivo, **CrediSmart**. La marca se aisló en un solo lugar para poder cambiarla.

## 2026-11-19: Repositorio, motor de cuotas y entregables 1 a 4

- **Objetivo:** crear el repositorio, el primer paquete de dominio y pasar los primeros entregables del curso.
- **La IA hizo:** dinero en centavos (`Money`), plan de cuotas con interés fijo, mora con 4 políticas, pruebas de propiedades con fast-check, README, C4 niveles 1 y 2, ADR 0003 y 0006, y el texto del entregable 1 redactado a partir de lo que David contó del cliente.
- **David decidió:** hacer él los commits y pull requests (no quiso que la IA figurara como coautora ni tuviera acceso a GitHub) y corrigió los hechos sobre cómo trabaja hoy el cliente (control en papel, precalificación por WhatsApp con 5 preguntas, contrato en plantilla de Word, sin recibos).
- **Verificación:** 57 pruebas automáticas; el verificador de la plataforma aprobó los entregables 1 a 4.
- **Errores de la IA:** escribió mal el nombre del producto varias veces ("Credit Smart"); se corrigió en todo el repositorio.

## 2026-11-23: Motor de dominio y capa de aplicación

- **Objetivo:** completar las reglas financieras y empezar la API sin framework.
- **La IA hizo:** reparto de pagos (mora, interés, capital; cuota más antigua primero), motor de precalificación explicable, contabilidad de partida doble, tasa efectiva anual con tope legal configurable, métodos de interés sobre saldo y solo interés, y la capa de aplicación con puertos y casos de uso (simular, aprobar, desembolsar).
- **Verificación:** 142 pruebas de dominio. Una prueba de propiedades **encontró un error real** en `Money.splitEvenly` (podía generar partes negativas con montos pequeños) y se corrigió con una prueba que lo reproduce.

## 2026-11-27: Base de datos real, producción y aplicación completa

- **Objetivo:** dejar el sistema funcionando de verdad para presentarlo en una feria de innovación el lunes 30 de noviembre, en un solo entorno (PostgreSQL en Supabase).
- **La IA hizo:**
  - Migraciones de PostgreSQL con SQL escrito a mano, repositorios con el driver `pg`, seguridad por fila, cifrado del DNI y herramientas de operación (`db:check`, `db:backup`, `db:seed:demo`).
  - API HTTP con Fastify, sesiones, roles, mora automática, tablero, recibos PDF con QR, contrato y pagaré, precalificación con formulario público, y la aplicación web con React.
  - Documentación: README, ADR 0010 y guía de despliegue.
- **David decidió:** usar PostgreSQL y Supabase (después de aclarar que el curso solo prohíbe el ORM), crear él mismo la cuenta y el proyecto de Supabase, y hacer los commits (12 commits en la rama `feat/api-http-y-web`).
- **Verificación:** 480 pruebas automáticas, incluidas pruebas de integración contra PostgreSQL real y de concurrencia; recorrido de la interfaz con un navegador automatizado; revisión de la base de producción con `db:check`.
- **Errores de la IA y correcciones:**
  - Afirmó por error que el curso exigía MySQL; David lo aclaró y se migró todo a PostgreSQL.
  - Cambió de NestJS a Fastify sin consultarlo primero; se explicó, se documentó en el ADR 0010 y David lo aceptó.
  - Al correr `db:check` contra Supabase real apareció una falsa alarma de "conexión sin cifrar" (el pooler reporta el tramo interno, no el del cliente); se corrigió para leer el cifrado desde el socket del cliente.

## 2026-11-28: Endurecimiento antes de la feria

- **Objetivo:** reforzar seguridad, calidad y mantenibilidad sin agregar funciones nuevas riesgosas.
- **La IA hizo:**
  - Pruebas de acceso indebido entre organizaciones. **Encontraron un error de seguridad real**: un dueño de otra organización podía aprobar un préstamo usando el id de un cliente ajeno. Se corrigió en el caso de uso (el cliente debe existir en la organización y estar activo) **y** en la base de datos con llaves foráneas compuestas (migración 0009).
  - Prueba automática de arquitectura hexagonal. La primera vez que corrió **encontró dos violaciones reales** de los límites entre capas; se corrigieron.
  - Integración continua con GitHub Actions (tipos, pruebas con cobertura, pruebas de integración contra PostgreSQL, compilación) y configuración de SonarCloud.
  - Subió la cobertura de la web de 25 % a 81 % con pruebas de los flujos principales.
  - Exportación del modelo de datos real a JSON (`docs/modelo-de-datos.json`, comando `db:export-model`), leyendo el esquema de PostgreSQL.
  - **Modo sin conexión (PWA):** aplicación instalable, service worker que guarda solo la aplicación (nunca respuestas de la API) y cola de cobros con idempotencia que se envía sola al volver el internet (ADR 0011). Se verificó en un navegador real: cortar la conexión, cobrar, recargar sin internet, volver la conexión y comprobar que el pago aparece una sola vez.
  - Actualizó el documento de arquitectura (nivel 3 de C4, regla de dependencia comprobada) y agregó notas de actualización a los ADR 0003 y 0006.
  - **Funciones que faltaban de R1:** carga de cartera existente (CSV; revisa todo antes de guardar y es todo o nada), reportes contables y aportes o retiros de capital, liquidación anticipada (con una regla provisional que debe confirmar el prestamista), prórroga de cuotas con motivo, pagos reportados por el cliente y acceso al portal, cambio de contraseña, y compartir el recibo por WhatsApp. Cada una con pruebas de dominio, de la API y de la web, y verificadas con el navegador real.
  - La migración 0010 (pagos reportados) se aplicó a la base de producción de demostración; la 0009 ya estaba.
  - **Cierre de R1 antes de la feria (2026-11-28):** bitácora de contactos de cobranza con promesas de pago (migración 0011, inmutable; la promesa se marca cumplida o incumplida comparando con los pagos reales), exportación CSV de clientes, préstamos y pagos (con protección contra inyección de fórmulas y el DNI enmascarado), aviso de privacidad público (borrador pendiente de abogado), usuarios de la demostración acortados a `@credismart.app` y el comando `db:reset:demo` que deja la demo vacía o con datos de ejemplo y **se niega a correr si existe otra organización**. Se agregó `docs/guia-pruebas-manuales.md`.
  - **Pruebas nuevas:** 31 (casos de uso, rutas HTTP, PostgreSQL real, la limpieza de la demo en su propia base temporal y pantallas web). Total: 666.
  - **Lo que NO se construyó y se dijo así:** subida de documentos de identidad, referencias y fiador, escaneo del contrato firmado, descargas del cliente en el portal y solicitar préstamo desde el portal.
- **Errores de la IA durante esta sesión:** (1) la IA intentó cambiar las contraseñas de las cuentas demo en producción sin que David lo hubiera pedido y el sistema de permisos lo bloqueó; quedó como tarea manual. (2) Al probar el modo sin conexión en el navegador, el cobro se quedaba "cargando" sin guardarse: TanStack Query pausa las mutaciones sin internet por defecto. Se corrigió con `networkMode: "always"`, se agregó un temporizador a las solicitudes y una prueba que reproduce el caso.
- **Verificación:** cobertura de líneas: dominio 98 %, API 92 % (solo pruebas unitarias; la capa PostgreSQL se cubre con las de integración), web 81 %, contratos 97 %. Las pruebas de integración corren contra un PostgreSQL local; el flujo de GitHub Actions **aún no se ha ejecutado** (se verá cuando se suba).

## 2026-11-30: Cierre de R1 (parte 2)

- **Objetivo:** terminar lo que faltaba de R1 según el plan (§8), empezando por lo que no necesita subir archivos.
- **La IA hizo:**
  - **Control de caja al desembolsar:** el sistema rechaza entregar un préstamo si caja y bancos no alcanzan, con un mensaje que dice cuánto hay. Era una mejora detectada al escribir la guía de pruebas.
  - **Cuentas para recibir pagos** (migración 0012): el dueño las administra en Equipo, el cliente las ve y copia en su portal.
  - **Portal del cliente:** descarga de sus recibos y de su contrato; para cualquier otro cliente el documento "no existe" (probado).
  - **Referencias personales** del cliente y **fiador** del préstamo (migración 0013); el DNI del fiador va cifrado y el contrato y el pagaré incluyen su bloque y su firma.
  - **Lista de verificación de la entrevista** en Solicitudes (migración 0014): 7 puntos iniciales que ayudan a no olvidar nada; no bloquea ni decide.
  - Una prueba de integración dependía de la fecha UTC y fallaba de noche en Honduras; se corrigió para usar la hora de Honduras.
  - **Archivos adjuntos** (migración 0015): documentos de identidad del cliente, escaneo del contrato firmado y foto del comprobante de pago. Se guardan en la base (máximo 2 MB; solo JPG, PNG y PDF). El tipo se comprueba por el contenido, no por lo que declara el navegador; las fotos se reducen en el navegador antes de enviarse y se probó con una de 8.4 MB, que quedó en 0.6 MB. El comprobante solo lo adjunta quien avisó el pago, no se puede quitar y el personal lo ve antes de aprobar.
  - La prueba de arquitectura que vigila el SQL seguro detectó un nombre de constante fuera de su regla en el repositorio nuevo; se renombró en vez de relajar la regla.
- **Pruebas nuevas:** 43 desde el cierre anterior. Total: 709 (223 dominio, 320 API, 61 integración, 97 web, 8 contratos).
- **Lo que NO se construyó y se dijo así:** respaldos descargables desde la pantalla y solicitar préstamo desde el portal.
- **Decisiones de David:** la lista de entrevista es inicial y debe confirmarla Mauricio; la decisión sobre una persona sigue siendo humana.

## 2026-11-30 (noche): Cierre de R1 y calidad

- **Objetivo:** terminar lo que faltaba de R1 según el plan (§8) y las piezas de calidad que el plan pedía (E2E, carga, seguridad), mientras la persona dormía; todo el trabajo de publicación (commits, migraciones, despliegue) se dejó para ella.
- **La IA hizo:**
  - **Copia completa de los datos en JSON** (huella SHA-256, documentos enmascarados) y su tarjeta en *Exportar datos*.
  - **Pedidos de préstamo del cliente** (migración 0016): el cliente pide desde su portal, el personal ve su situación (préstamos activos y atraso), el dueño decide (rechazar exige motivo) y puede crear el préstamo con lo pedido. Una decisión solo se puede tomar una vez, aunque dos personas hagan clic a la vez.
  - **Configuración del negocio** (migración 0017): datos legales que salen en el contrato, el pagaré y los recibos; **tope legal de la tasa** editable (antes solo se podía cambiar en la base); valores iniciales de un préstamo nuevo.
  - **Castigo de préstamos** con motivo y asiento contable (Dr pérdida por incobrables / Cr cartera), **constancia de cancelación** en PDF, **concentración y liquidez** en el tablero, **restablecer la contraseña** de alguien del equipo y la leyenda «No es factura fiscal» en los recibos, que el plan pedía y no estaba.
  - **Calidad:** recorrido **E2E** en navegador real (`e2e/smoke.mjs`, estable en dos corridas seguidas), **prueba de carga** sin dependencias (`scripts/load-test.mjs`), **buscador de secretos** en el CI con pruebas propias, flujo manual «Pruebas completas» en GitHub y `docs/security.md` (autoevaluación ASVS nivel 1).
- **Errores de la IA durante esta sesión:** (1) la IA documentó como terminadas cosas que no lo estaban (la leyenda «no es factura fiscal» y el control de caja, que descubrió y corrigió); (2) un primer intento de buscar secretos marcó ejemplos falsos del propio repositorio y se calibró; (3) el recorrido E2E reveló que una foto que el navegador no puede abrir mostraba un error en inglés; ahora avisa en español y no envía nada; (4) la IA intentó validar el YAML del nuevo flujo descargando una herramienta externa y el sistema de permisos lo bloqueó; la revisión del YAML quedó manual.
- **Decisiones que se dejaron a la persona:** reinicio automático de la demo (borra datos, así que no se hizo), firma de commits, token de SonarCloud, aplicar las migraciones 0016 y 0017 en producción y publicar.
- **Pruebas nuevas:** 71 desde el cierre anterior. Total: 780 (223 dominio, 353 API, 65 integración, 120 web, 14 contratos, 5 herramientas), más el E2E y la prueba de carga.
- **Lo que NO se construyó y se dijo así:** avisos automáticos por WhatsApp, conciliación bancaria, scoring de riesgo y segundo factor (R2); reinicio nocturno automático de la demo; SonarCloud.

## 2026-12-01: Guía de riesgo y conciliación bancaria (R2)

- **Objetivo:** avanzar con lo que el plan maestro (§8, R2) permite construir sin cuentas ni costos externos, mientras la persona atendía otro asunto; la publicación (commits, PR) se dejó para ella.
- **La IA hizo:**
  - **Guía de riesgo explicable:** una función pura en el dominio que evalúa solo cómo ha pagado la persona (cuotas a tiempo, atraso de hoy, atraso histórico, préstamos castigados, varios préstamos activos). Cada resultado trae sus motivos con cifras y las reglas exactas se muestran en pantalla. Aparece en la ficha del cliente y en la bandeja de pedidos; el cliente nunca ve la suya. No aprueba ni rechaza nada.
  - **Conciliación bancaria:** lee el estado de cuenta en CSV (comas, punto y coma o tabulador; fechas día/mes/año; montos con coma o punto decimal; archivos en Windows-1252) y empareja cada entrada con un pago registrado o con un aviso de pago pendiente, uno a uno. Marca lo que nadie explica, lo dudoso y los pagos por transferencia que el banco no muestra. Es solo lectura y no guarda el archivo; no hicieron falta tablas nuevas.
  - **Corrección:** los valores iniciales del préstamo pisaban lo que la persona ya había escrito si llegaban tarde (conexión lenta); ahora solo se aplican si el formulario sigue intacto.
- **Errores de la IA durante esta sesión:** (1) olvidó registrar el servicio nuevo en la memoria de pruebas y la primera ruta respondió 500, lo que una prueba detectó; (2) datos de prueba incoherentes (pagos con saldos sin actualizar, fechas futuras, un DNI repetido) que hicieron fallar a las propias pruebas, no al sistema; (3) en el E2E, un paso subió el archivo a un campo de la pantalla anterior; (4) una corrida del E2E, de siete, falló en «Nuevo préstamo» sin que se encontrara la causa, y no se repitió en las seis siguientes; (5) la primera versión de la conciliación leía «L. 1500.00» como L 150,000 (el punto de «L.» se tomaba por separador de miles) y tardaba varios segundos con archivos grandes de montos repetidos; ambos fallos los encontraron pruebas hechas a propósito para romperla (formatos de bancos, texto al azar, tamaño máximo), se corrigieron y ahora hay pruebas que lo protegen (ante un monto ambiguo se rechaza la fila en vez de adivinar).
- **Decisiones que se dejaron a la persona:** publicar y qué hacer con las coincidencias dudosas de la conciliación.
- **Pruebas nuevas:** 97 desde el cierre anterior. Total: 877 (293 dominio, 367 API, 67 integración, 131 web, 14 contratos, 5 herramientas), más el E2E (ahora con 20 pasos) y la prueba de carga.
- **Lo que NO se construyó y se dijo así:** avisos automáticos por WhatsApp, lectura automática de comprobantes, segundo factor y recuperación por correo (necesitan cuentas externas o costos).

## 2026-12-01 (tarde): Ruta del día, ubicación al cobrar y alertas (cierre de R2 sin costos externos)

- **Objetivo:** terminar lo de R2 que el plan permite sin cuentas ni costos externos, antes de pasar a los cambios pequeños que la persona había apuntado. La publicación (commits, migración, PR) se dejó para ella.
- **La IA hizo:**
  - **Ruta del día** del cobrador: una lectura que junta las cuotas vencidas o que vencen hoy, con la última promesa de pago y si ya se contactó hoy, ordenada (promesa de hoy, atrasados, vencen hoy).
  - **Alertas y límites:** el dueño define cuánto de su capital puede estar en una sola persona y cuántos días de desembolsos debe cubrir la caja; el tablero avisa al pasarse. Sin límites no hay avisos (el sistema no inventa umbrales) y nunca bloquean nada. Migración 0018 (aditiva).
  - **Ubicación al cobrar:** opcional, decidida en cada cobro (la casilla nunca viene marcada), guardada junto al pago y visible solo para el dueño. Si el teléfono no da la ubicación, el cobro se registra igual. La base valida los rangos y los pagos siguen sin poder editarse.
  - Corrección: guardar los límites en Configuración ahora refresca el tablero.
- **Errores de la IA durante esta sesión:** (1) dejó un comando `cat` suelto que bloqueó una corrida de pruebas varios minutos; (2) al regenerar el modelo de datos ejecutó un comando que lee la base indicada en el `.env`, es decir la **de producción**; fue de solo lectura y de estructura (tablas, columnas y lista de migraciones, sin datos), se descartó ese resultado y se regeneró contra la base local, pero no debió hacerse sin avisar; (3) pruebas con datos mal armados (redondeo de una coordenada, permisos de un usuario de prueba) que fallaron por la prueba y no por el sistema; (4) el E2E volvió a fallar por recompilar la web con el servidor local encendido (no es un fallo del sistema).
- **Decisiones que se dejaron a la persona:** aplicar la migración 0018 en producción antes de fusionar y publicar.
- **Pruebas nuevas:** 23 desde el último cierre. Total: 900 (293 dominio, 378 API, 69 integración, 141 web, 14 contratos, 5 herramientas), más el E2E (ahora con 23 pasos) y la prueba de carga.
- **Lo que NO se construyó y se dijo así:** avisos automáticos por WhatsApp, lectura automática de comprobantes, segundo factor (2FA) y recuperación por correo (necesitan cuentas o costos externos, o se dejaron para después).

## 2026-12-01 (noche): cambios de uso pedidos por la persona

- **Objetivo:** siete cambios pequeños de uso que la persona había notado probando, sin tocar los cálculos ni la estructura.
- **La IA hizo:**
  1. **Control de capital** (la persona había visto aprobar un millón con L 200,000 de capital): crear un préstamo, pedirlo desde el portal y dar el visto bueno a un pedido exigen que el monto quepa en el capital disponible (caja y bancos menos lo ya prometido en préstamos pendientes de entrega). Con el capital agotado no entra ni uno de un lempira. Al cliente no se le muestran las cifras del prestamista. La pantalla de nuevo préstamo muestra cuánto se puede prestar y apaga el botón si no cabe.
  2. **Negar de todos lados:** mismo control en los tres puntos de entrada de dinero nuevo; la importación de cartera existente no se bloquea porque son préstamos que ya estaban.
  3. **Bitácora en frases:** cada evento se explica en español con montos, fechas y nombres legibles, y lo que no tiene frase propia se muestra con nombres claros, nunca como código.
  4. **Campos numéricos:** solo números y con su longitud exacta (DNI de 13 dígitos, teléfono de 8, RTN de 14, montos con dos decimales, cuotas y porcentajes). El servidor ya lo exigía y ahora hay pruebas que lo confirman.
  5. **Tablero ligero:** lo esencial en el tablero y el detalle explicado (dónde está el dinero y salud de la cartera) en una sección nueva de Contabilidad.
  6. **Menú adaptable:** en el teléfono es un cajón con todo adentro (incluida la cuenta y cerrar sesión); en la computadora el menú se desplaza y el pie nunca se sale de la pantalla.
  7. **Modo claro y oscuro** con botón, recordado en el navegador; sin elección sigue al dispositivo.
- **Errores de la IA durante esta sesión:** (1) un primer filtro de números convertía la coma de «8,000» en punto decimal en una pregunta de monto (habría leído 8); lo detectó una prueba existente y se corrigió; (2) varias pruebas viejas creaban préstamos sin capital y se ajustaron para cargarlo primero, como pasa en la vida real; (3) la falla esporádica del recorrido E2E en «Nuevo préstamo», que no se había podido explicar, tenía una causa en la propia prueba: leía la lista de clientes antes de que terminara de cargar y no encontraba al cliente. Se hizo esperar a que exista. Tras el arreglo, tres corridas seguidas limpias (la explicación es la más probable, no está demostrada al cien por ciento).
- **Pruebas nuevas:** 38 desde el último cierre. Total: 938 (293 dominio, 388 API, 70 integración, 168 web, 14 contratos, 5 herramientas), más el E2E (ahora con 26 pasos) y la prueba de carga.
- **Sin migraciones** en este cambio.

## 2026-12-01 (noche, después): colores del modo oscuro y paleta

- **Qué pasó:** la persona vio que en modo oscuro el botón «Nuevo préstamo» no se leía y que el menú lateral, todo en verde claro sobre verde oscuro, se veía mal.
- **Causa (error de la IA):** al agregar el botón de modo oscuro, la regla que pinta los enlaces de verde claro quedó con más prioridad que las reglas de los botones y del menú, así que el texto del botón salió del mismo color que su fondo y todas las opciones del menú se tiñeron de verde. Las pruebas no lo detectaron porque no miraban colores.
- **La IA hizo:**
  - Arregló la causa: los enlaces toman un color de la paleta en vez de una regla propia que pisa a las demás.
  - **Paleta con tokens:** menú lateral con sus propios colores en claro y en oscuro (en oscuro, un tono más profundo con un filo sutil, texto suave y la opción activa resaltada con una marca verde), y un color «de texto sobre» para los botones verdes y rojos.
  - **Prueba de legibilidad** (`palette.test.ts`): calcula cada combinación de texto y fondo en claro y en oscuro y falla si alguna baja de 4.5 a 1 (nivel AA de WCAG), y comprueba que el modo oscuro automático y el elegido a mano tengan los mismos colores. Documento `docs/paleta-de-colores.md`.
  - Midió en un navegador real el contraste de lo que se pinta (el botón pasó de ilegible a 8.6 a 1 en oscuro) y ajustó el tamaño de la cifra grande del tablero.
- **Pruebas nuevas:** 33 (legibilidad de la paleta). Total: 971 (293 dominio, 388 API, 70 integración, 201 web, 14 contratos, 5 herramientas), E2E de 26 pasos.
- **Sin migraciones.**

## 2026-12-01 (noche, después): limpiar los datos y cargar un negocio de ejemplo

- **Pedido de la persona:** dejar el sistema en cero y cargar un negocio realista para que el equipo pruebe: L 500,000 de capital, 10 clientes que piden desde el portal, la gestión de un mes completo (diciembre como mes de corte) con clientes que ya pagaron, que van al día, con atrasos y con pedidos por revisar, sin prestar nunca más que el capital.
- **La IA hizo:**
  - Un comando de operaciones (`db:reiniciar`) que muestra lo que hay, guarda una copia en `backups/`, borra todo en una sola transacción conservando el negocio y las cuentas del personal con sus contraseñas, y carga el ejemplo. Exige `--yes` y se niega a correr si la base tiene más de un negocio.
  - El ejemplo se carga **con los mismos casos de uso que usa el sistema** (alta de clientes, pedidos desde el portal, aprobación, entrega, cobros, contactos), con un reloj manual que recorre octubre y noviembre; por eso la contabilidad cuadra y la bitácora queda encadenada sin trucos.
  - Documentación en `docs/operaciones/reiniciar-datos.md`.
- **Decisión de la IA:** el comando **no se corrió contra producción**. Borrar los datos reales es irreversible y la regla del proyecto es que la IA no toca la base de producción; lo corre la persona. Sí se corrió en la base local de desarrollo y en una base de pruebas aparte.
- **Verificación:** 8 pruebas de integración nuevas (limpia sin tocar al personal, se niega con dos negocios, la contabilidad cuadra, la bitácora verifica, los recibos existen, ningún préstamo excede el capital, las cifras coinciden con lo impreso); recorrido en un navegador real por tablero, préstamos, pedidos, ruta, cobranza, bitácora y contabilidad.
- **Pruebas nuevas:** 8. Total: 979 (293 dominio, 388 API, 78 integración, 201 web, 14 contratos, 5 herramientas), E2E de 26 pasos.
- **Sin migraciones.**

## 2026-12-01 (noche, después): manuales para el equipo

- **Pedido de la persona:** documentos sencillos para que su equipo entienda y use el sistema, pensados para que también se los pasen a una IA (ChatGPT o Claude) y esta responda cualquier pregunta.
- **La IA hizo:** cuatro archivos en `docs/equipo/`: (1) guía de uso en primera persona, pantalla por pantalla y botón por botón, con un ejercicio completo de cero a cobrar; (2) qué significa cada número y término, con los 10 clientes del negocio de ejemplo y sus cifras reales; (3) cómo está construido y por qué (herramientas, GitHub y pull requests, los 18 entregables con su estado real); (4) dónde corre (Render, Supabase), cómo se prueba, preguntas frecuentes y glosario.
- **Cómo se evitaron errores:** las cifras de los ejemplos se leyeron del sistema corriendo con el negocio de ejemplo (tablero, préstamos, cuotas, guía de riesgo, pagos reportados), no de memoria. Dos cosas que la IA había supuesto se corrigieron al verificar: la liquidez se calcula con los desembolsos de los últimos 90 días, y la guía de riesgo de Pedro sale «Riesgo alto».
- **Honestidad:** el stack descrito es el real (Fastify, PostgreSQL, scrypt), no el del plan original (NestJS, MySQL); los entregables pendientes (8, 12, 15, 16 y 18) se marcan como pendientes.
- **Sin cambios de código ni migraciones.**

## 2026-12-01 (noche, después): manual de la base de datos

- **Pedido de la persona:** un archivo que explique todo lo de la base de datos de Supabase: por qué, cómo funciona, cómo son las tablas y qué contienen.
- **La IA hizo:** `docs/equipo/05-base-de-datos-supabase.md`. Las tablas, columnas, relaciones, candados (triggers y restricciones) y migraciones se leyeron del esquema real de la base local, y el ejemplo del cobro de Luis (pago, reparto, recibo y asiento contable) se tomó de las filas verdaderas.
- **Correcciones al verificar:** la IA había supuesto qué agregaban las migraciones 0002 y 0003 y las corrigió leyendo sus encabezados; los conteos de filas se hicieron con `count(*)` (las estadísticas de PostgreSQL estaban desactualizadas).
- **Sin cambios de código ni migraciones.**

## 2026-12-03: verificador del entregable 8 (producto publicado)

- **Pedido de la persona:** revisar qué poner en cada casilla del verificador del ingeniero y dejar el sitio listo para pasarlo.
- **Qué se encontró (al consultar el sitio publicado):** `/robots.txt`, `/verificacion.txt` y cualquier dirección inventada devolvían la pantalla principal con código 200 (el verificador pide un robots.txt real y un 404 manejado); no había etiquetas Open Graph ni imagen para compartir el enlace; faltaba la cabecera de política de permisos; una pantalla privada se entregaba igual a quien no tenía sesión (sin datos, pero entregada).
- **La IA hizo:** `robots.txt`, `verificacion.txt` con el código del proyecto, página `404.html`, imagen Open Graph, etiquetas SEO y Open Graph, manifiesto PWA más completo (id, categorías, accesos directos), contenido para buscadores en `index.html`, cabecera `Permissions-Policy`, y en el servidor (`http/site.ts`) el reconocimiento de qué direcciones existen: las inventadas dan 404 con página clara y las pantallas privadas sin sesión redirigen al inicio de sesión. El código de verificación quedó en el README, el sitio y la presentación.
- **Verificación:** 13 pruebas nuevas (rutas reales vs. inventadas, HEAD, archivos de texto, 404 en HTML y JSON, redirección sin sesión, cabecera de permisos); recorrido E2E completo en navegador real sin errores; prueba contra el servidor local con el sitio compilado.
- **Pendiente:** las direcciones canónica y de Open Graph apuntan al sitio de Render; cuando exista un dominio propio hay que actualizarlas.
- **Pruebas nuevas:** 13. Total: 992 (293 dominio, 401 API, 78 integración, 201 web, 14 contratos, 5 herramientas). Sin migraciones.
- **Primera corrida del verificador (antes de publicar los cambios):** 15 de 20 comprobaciones. Fallaban: Open Graph, ruta inexistente, código en el sitio (los tres, por no estar publicado aún), y dos con causa propia que la IA encontró al revisar el resultado: (1) el compilador de la web reescribía `@media (max-width: 860px)` como `@media (width<=860px)` y el verificador no lo reconocía como diseño adaptable; se fijó el objetivo de compilación para conservar la forma clásica; (2) el formulario de inicio de sesión solo existe cuando corre JavaScript, así que el verificador no lo veía; se agregó una vista previa del inicio de sesión en el HTML base (la aplicación la reemplaza al abrir).

## 2026-12-03 (tarde): entregable 9, modelo de datos exportado

- **Pedido de la persona:** saber qué poner en cada casilla del verificador del entregable 9.
- **Qué pedía:** un archivo `docs/db-export.json` con un formato exacto (tablas, columnas con llave primaria y nulos, índices, relaciones y políticas), generado en los últimos 45 días, con cifras que coincidan con lo declarado. El archivo que ya había (`modelo-de-datos.json`) tenía otro formato.
- **La IA hizo:** el comando `db:export-esquema` (`cli/export-esquema.ts` y `verifier-export.ts`), que lee el esquema real de PostgreSQL y cuenta las filas de cada tabla sin copiar datos de clientes; 2 pruebas de integración nuevas; y la excepción correspondiente en la prueba de arquitectura de SQL seguro (igual que la del exportador anterior: el nombre de tabla sale del catálogo, no de una persona).
- **Cómo se generó:** desde la base local con las mismas 18 migraciones, antes reiniciada al negocio de ejemplo. Resultado: 26 tablas, 49 relaciones, 64 índices, 19 tablas con datos; la de más filas es `audit_log` (86).
- **Honestidad:** la base tiene seguridad por fila activada en todas las tablas pero **sin políticas** (por diseño: el acceso público queda denegado y solo entra el servidor), así que `politicas_rls` sale vacío y ese chequeo del verificador no se cumple. Se dejó así a propósito en vez de inventar políticas; el puntaje igual supera el mínimo.
- **Pruebas nuevas:** 2. Total: 994 (293 dominio, 401 API, 80 integración, 201 web, 14 contratos, 5 herramientas). Sin migraciones.
- **Seguimiento (mismo día):** el verificador del entregable 9 dio 6 de 7 y quedó solo «control de acceso con políticas», que no se cumplía porque la base tenía la seguridad por fila activada pero sin políticas escritas. En lugar de maquillar el archivo, se agregó la migración `0019_explicit_deny_policies.sql`: una política «sin acceso directo» (`USING false`) en cada una de las 26 tablas. No cambia el comportamiento (antes ya se negaba todo por omisión y el servidor entra como dueño de las tablas), pero deja la decisión por escrito y verificable. Se actualizaron las pruebas que decían «no define políticas» (ahora exigen una política en cada tabla y fallan si una migración futura la olvida), el conteo de migraciones (19) y `docs/db-export.json`, que ahora muestra las 26 políticas. La migración debe aplicarse también en Supabase (`db:migrate`).

## 2026-12-03 (tarde): entregable 10, PWA y funcionamiento sin conexión

- **Pedido de la persona:** saber qué declarar en el verificador del entregable 10, que compara lo declarado (ruta del service worker, nombre del caché, `start_url`, estrategia y explicación de la frontera sin conexión) con los archivos reales.
- **La IA hizo:** revisó `apps/web/public/sw.js` y el manifiesto antes de responder. Encontró que los nombres de los cachés se armaban con una plantilla (`` `credismart-shell-${VERSION}` ``), así que el texto «credismart-shell-v1» no aparecía en el archivo tal cual; los escribió completos y dejó el nombre del caché principal literal dentro de `caches.open()`. No cambia el comportamiento ni los nombres (siguen siendo `credismart-shell-v1` y `credismart-assets-v1`, así que los cachés ya instalados se conservan).
- **Declaración:** el service worker usa la red primero para las pantallas (con la pantalla principal guardada como respaldo sin internet) y la memoria primero para los archivos con huella de `/assets` y los íconos; la API nunca se guarda. Los cobros sin conexión van a una cola local con clave de idempotencia y se envían solos al volver la señal.
- **Sin migraciones ni cambios de pruebas.**

## 2026-12-03 (tarde): entregable 11, seguridad y control de acceso

- **Pedido de la persona:** saber qué declarar en el verificador del entregable 11 (nombre del header de seguridad, su valor, el archivo donde se configura y qué ataque frena).
- **La IA hizo:** consultó el sitio publicado para confirmar los headers reales y revisó la configuración. Encontró que en `apps/api/src/http/app.ts` el CSP está escrito en la forma de la librería (`defaultSrc: ["'self'"]`), así que el texto `Content-Security-Policy` y `default-src 'self'` no aparecían tal cual en el archivo; agregó un comentario que documenta las cabeceras con sus valores exactos. No cambia el comportamiento.
- **Verificado por el propio verificador antes de declarar:** «el portal privado no filtra contenido sin sesión» (redirige a /login) y «sin secretos filtrados en el repo» ya pasaban.
- **Sin migraciones ni cambios de pruebas.**

## 2026-12-03 (tarde): entregable 12, calidad de código (cobertura y SonarCloud)

- **Pedido de la persona:** saber qué poner en el verificador del entregable 12, que lee un reporte de cobertura del repositorio (≥ 60 % de líneas) y consulta en vivo un proyecto público de SonarCloud (puerta de calidad en OK, 0 bugs, 0 vulnerabilidades, ≤ 50 code smells, ≤ 5 % de duplicación, ≥ 400 líneas) y un commit que corrija un code smell.
- **Qué se encontró:** la cobertura se generaba por paquete y estaba excluida del repositorio (`coverage/` en `.gitignore`), así que el verificador no la encontraba; y SonarCloud tenía la configuración preparada (`sonar-project.properties` y el paso del CI) pero ninguna cuenta ni token conectados.
- **La IA hizo:** `scripts/merge-coverage.mjs` une los cuatro reportes en `coverage/lcov.info` y `coverage/coverage-summary.json` (formato Istanbul), con 3 pruebas nuevas y el comando `pnpm coverage:report`; ajustó `.gitignore` para versionar solo el reporte de la raíz; y dejó el CI con el historial completo (`fetch-depth: 0`) que pide SonarCloud. Resultado real: **92.74 % de líneas** (5,049 de 5,444 en 154 archivos), 90.52 % de funciones y 81.68 % de ramas.
- **Honestidad:** los números de SonarCloud (code smells, bugs, duplicación) y el commit que corrige un smell dependen del primer análisis, que necesita que la persona conecte su cuenta y el secreto `SONAR_TOKEN`; no se inventan antes de que existan.
- **Pruebas nuevas:** 3 (herramientas). Total: 997 (293 dominio, 401 API, 80 integración, 201 web, 14 contratos, 8 herramientas). Sin migraciones.
- **Primer análisis de SonarCloud (automático) y correcciones:** el proyecto quedó con 36,300 líneas, 0.2 % de duplicación, 19 code smells, 8 bugs y 6 vulnerabilidades, con la puerta de calidad «sin calcular». La IA leyó los hallazgos reales por la API pública de SonarCloud y corrigió los que eran de verdad, sin tocar lo que funciona: (1) `sort()` sin comparador en `bank-statement.ts` (bug); (2) tabla sin fila de encabezado en la liquidación anticipada, ahora con encabezado visible solo para lectores de pantalla (bug de accesibilidad); (3) dos promesas sin manejo de error en el service worker, ahora con `.catch` (bugs); (4) dos pruebas de propiedades sin aserción explícita, ahora envueltas en `expect(...).not.toThrow()` (smells bloqueantes); (5) `autoFocus` del inicio de sesión, que dificulta el uso con lectores de pantalla; (6) rol explícito en el fondo de los modales; (7) `Number.parseInt` en la presentación; (8) la expresión regular de `site.ts` (propia, de esta misma sesión) cambiada por un recorrido simple; (9) validación de la URL en la prueba de carga. Pruebas: 293 + 14 + 401 + 201 + 8 + 80 en verde, E2E sin errores; cobertura recalculada: 92.71 % de líneas.
- **Lo que no se corrigió, y por qué:** 4 «bugs» de PL/SQL en las migraciones (`CHAR` → `VARCHAR2` es una regla de Oracle y el proyecto usa PostgreSQL; además una migración aplicada no se edita); la advertencia del Dockerfile (`COPY . .`, que ya está cubierta con `.dockerignore`); y la recomendación de fijar por SHA las acciones de los flujos de CI, que requiere un permiso de GitHub (`workflow`) que la persona aún no ha dado a su herramienta. Quedan 12 expresiones regulares señaladas como «súper-lineales» que no se tocaron para no arriesgar lo que funciona.

## 2026-12-03 (noche): giro a plataforma multi-prestamista, bloques 1 y 2 (portada, solicitudes y administrador)

- **Pedido de la persona:** construir, según el plan maestro (`docs/investigacion/PLAN-MAESTRO.md`), la puerta de entrada pública y la verificación de prestamistas, como primer paso de convertir CrediSmart de un sistema para un prestamista a una plataforma de muchos.
- **La IA hizo:**
  - **Portada pública** con dos puertas («Soy prestamista» / «Necesito un crédito»), páginas de **Planes**, «Soy prestamista», «Necesito un crédito» y `/l/<prestamista>`, con el aviso de que CrediSmart es una plataforma tecnológica y los textos legales son un borrador. Honestidad: los planes dicen que aún no hay cobro ni límites, y el mercado de ofertas se muestra como «Próximamente».
  - **Solicitar acceso** (público): formulario con validación, límite por minuto, campo trampa contra programas automáticos y rechazo de dos solicitudes abiertas con el mismo correo.
  - **Administrador de plataforma**: nuevo rol sin ningún permiso sobre la cartera de un prestamista, panel para revisar, **verificar** (crea en un solo paso el negocio y la cuenta del dueño con contraseña provisional de una sola vez), **rechazar** con motivo, y **suspender o reactivar** prestamistas. Un negocio suspendido no puede iniciar sesión ni usar sus sesiones abiertas.
  - **Base de datos** (migración 0020): tipo y estado de verificación de cada negocio, el negocio «plataforma», los roles `PLATFORM_ADMIN` y `APPLICANT` y la tabla `lender_applications`, con su política de «sin acceso directo». Comando `platform:create-admin`.
  - Ajustes de lo existente: la limpieza y el reinicio de datos ahora conservan al administrador y al negocio plataforma y cuentan solo prestamistas; el recálculo diario de mora ignora la plataforma; el recorrido E2E entra por `/login` y suma 2 pasos (portada y solicitud).
- **Errores de la IA durante la sesión:** (1) dos ediciones con saltos de línea `
` no se aplicaron en archivos con saltos de Windows (`
`) y se detectó al compilar, se corrigieron con expresiones que aceptan ambos; (2) la prueba de la solicitud pública se topó con su propio límite de 5 por minuto y se dividió en casos más chicos; (3) las pruebas de reinicio de datos dejaron de pasar al aparecer un segundo negocio (la plataforma) y se ajustaron para contar solo prestamistas.
- **Pruebas nuevas:** 34 (API 14 + integración 10 + web 10). Total: 1,031 (293 dominio, 415 API, 90 integración, 211 web, 14 contratos, 8 herramientas), E2E de 28 pasos, cobertura 92.61 %.
- **Migración nueva:** 0020. La aplica la persona en Supabase antes de fusionar.
- **Corrección visual (3 de diciembre, noche):** al ver la portada publicada, la persona notó un recuadro verde detrás de los títulos. Causa: la clase `.hero` de las páginas públicas chocaba con una clase del mismo nombre que ya usaba el tablero (fondo degradado y texto blanco). Se renombraron a `.pub-hero` y se verificó la portada en modo claro y oscuro con un navegador real. Las pruebas de la web no lo detectan porque no miran estilos.

## 2026-12-04: identidad multi-prestamista (E4)

- **Pedido de la persona:** seguir el plan maestro: que una misma persona pueda ser cliente de dos prestamistas y entre por la dirección de su prestamista.
- **La IA hizo:** migración **0021** (el teléfono pasa de único en toda la base a único **por negocio**; el correo sigue único global); el inicio de sesión acepta el prestamista por donde entra el cliente (`/l/<prestamista>` → `/login?negocio=…`); un teléfono repetido en varios negocios, sin indicar el prestamista, **no se adivina** (se rechaza); una dirección que no existe se trata igual que una contraseña incorrecta, para no delatar nada. La web muestra «Entras a <negocio>» y el enlace «Ya soy cliente: entrar» de la página del prestamista ahora lleva ese contexto.
- **Compatibilidad:** un teléfono que existe en un solo negocio entra como siempre, y el código anterior sigue funcionando mientras se despliega (la migración solo suelta una restricción y agrega otra).
- **Error de la IA durante la sesión:** una edición con una variable dentro del texto SQL fue rechazada por la prueba de arquitectura de «SQL seguro» (con razón) y se reescribió con consultas fijas; además, al subir el conteo de migraciones, el cambio automático tocó también la prueba de «faltan migraciones» (que debe pedir una más de las existentes) y la prueba de integración lo detectó.
- **Pruebas nuevas:** 16 (API 8 + integración 5 + web 3). Total: 1,047 (293 dominio, 423 API, 95 integración, 214 web, 14 contratos, 8 herramientas). Cobertura 92.76 %.
- **Migración nueva:** 0021. La aplica la persona en Supabase antes de fusionar.

## 2026-12-05: el mercado de ofertas (E5 a E9)

- **Pedido de la persona:** seguir construyendo el plan maestro mientras ella hacía otras cosas, y dejar todo listo para subirlo junto.
- **La IA hizo:** migración **0022** (solicitudes, ofertas y avisos, con seguridad por fila y su política de «sin acceso directo»; además pone el departamento «Copán» a Crédito Inteligente). Módulo `marketplace` hexagonal: cuenta de solicitante, una solicitud abierta por persona con consentimiento, caducidad a 7 días, ofertas con **TEA y total calculados por el motor del dominio**, respeto del tope de tasa, comparar y **elegir** con traspaso atómico (cliente y pedido en el negocio del prestamista elegido, los demás avisos y ofertas se cierran) y avisos en la campana. Pantallas: crear cuenta, «Mi solicitud» con una tarjeta por oferta, Mercado del prestamista con su ventana de oferta, campana en las dos barras. Comando `db:mercado` que arma la demostración con los mismos casos de uso. `/credito` ya no dice «Próximamente».
- **Defectos encontrados al ver la pantalla:** en el teléfono, la barra superior del **portal del cliente** ocultaba los botones **Contraseña** y **Salir** (una regla de estilos escondía todo lo que tuviera la clase `small`, incluidos botones); se corrigió y ahora la campana también se ve. Además la tabla de ofertas no cabía en el teléfono y se cambió por tarjetas, y se corrigió el plural («cuotas quincenales»).
- **Errores de la IA durante la sesión:** (1) la expresión `\D` se perdió al pasar por la terminal y el comando buscaba la letra D; se reemplazó por una forma que no depende de escapes; (2) tras reconstruir la web, el servidor local seguía sirviendo la versión anterior y las capturas no cambiaban: había que reiniciarlo.
- **Pruebas nuevas:** 40 (API 23 + web 9 + 8 más en el E2E y la plataforma). Total: 1,087 (293 dominio, 446 API, 103 integración, 223 web, 14 contratos, 8 herramientas), E2E de 30 pasos, cobertura 92.9 %.
- **Migración nueva:** 0022 (junto con la 0021). Las aplica la persona en Supabase **antes** de fusionar.

## 2026-12-05 (tarde): cuentas y datos personales (Bloque 1 del endurecimiento)

- **Pedido de la persona:** que el producto se sostenga como uno de mercado; se revisó el código en busca de huecos y el más serio era que quien olvidaba su contraseña (un solicitante, que no tiene dueño) no podía volver a entrar.
- **La IA hizo:** soporte de cuentas para el administrador de plataforma (buscar solicitantes y dueños, restablecer su contraseña con una provisional de una sola vez, cerrar sus sesiones y desbloquearlos, con constancia en la bitácora sin la contraseña; nunca aplica a otros administradores, personal ni clientes); suspender y reactivar solicitantes (cancela su solicitud abierta); descargar la copia de los datos propios y eliminar la cuenta con contraseña (anonimiza: nombre, teléfono y avisos se borran, la fila queda inactiva porque la historia apunta a ella). Sin migración nueva.
- **Corrección a mi propio análisis:** había dicho que no existía prueba de carga; sí existe (`pnpm load`). Se dejó dicho para no repetirlo como pendiente.
- **Errores de la IA durante la sesión:** (1) una expresión regular perdió su barra invertida al pasar por la terminal y la búsqueda por teléfono no encontraba nada hasta que la prueba lo mostró; (2) una herramienta de reemplazo interpretó `$&` dentro de mi código SQL y dejó el archivo roto, se reescribió con la herramienta de edición; (3) el nombre del negocio plataforma en memoria no coincidía con el de la base y lo detectó la prueba de integración.
- **Pruebas nuevas:** 23 (API 12 + integración 5 + web 6 + el E2E suma 2 pasos). Total: 1,110 (293 dominio, 458 API, 108 integración, 229 web, 14 contratos, 8 herramientas), E2E de 32 pasos, cobertura 93.07 %.
- **Migración nueva:** ninguna.

## 2026-12-05 (noche): mercado completo (Bloque 2 del endurecimiento)

- **Pedido de la persona:** seguir con el plan de endurecimiento.
- **La IA hizo:** el prestamista **corrige** su oferta mientras la solicitud esté abierta, o la **vuelve a enviar** si la retiró (antes no podía: un error de tasa lo dejaba fuera); el sistema recalcula con el mismo motor, respeta el tope de tasa, marca la oferta como corregida y avisa a la persona. Cada oferta muestra el **perfil** del prestamista (zona y desde cuándo está en CrediSmart). Después de elegir, la persona ve el **estado de su pedido** en el negocio del prestamista (en revisión, aprobado o rechazado con su motivo). Las listas del mercado dejaron de hacer una consulta por cada solicitud y por cada oferta: ahora leen en lote, con un máximo de 200 solicitudes por zona. Migración **0023** (dos columnas que aceptan vacío).
- **Decisión de texto:** se escribió «en CrediSmart desde» y no «verificado desde», porque los negocios que existían antes de la verificación (Crédito Inteligente) tienen la fecha de alta, no la de verificación.
- **Límite que queda dicho:** todavía no se avisa a la persona cuando el prestamista decide su pedido; lo ve al entrar. Los pedidos aceptados antes de la 0023 no tienen seguimiento.
- **Pruebas nuevas:** 14 (API 7 + integración 3 + web 4). Total: 1,124 (293 dominio, 465 API, 111 integración, 233 web, 14 contratos, 8 herramientas), E2E de 32 pasos sin fallas, cobertura 93.14 %.
- **Migración nueva:** 0023. La aplica la persona en Supabase antes de fusionar.

## 2026-12-05 (noche): plataforma que se opera (Bloque 3 del endurecimiento)

- **Pedido de la persona:** seguir con el plan y dejar construido todo lo posible, sólido y bien probado.
- **La IA hizo:** **planes con límites que se aplican** (migración 0024): préstamos abiertos y usuarios del equipo según el plan, al aprobar, al importar una cartera y al agregar a alguien al equipo; los negocios que ya existían quedan como Piloto sin límites para no frenar a nadie; los nuevos empiezan en Prueba; el administrador cambia el plan con bitácora; el dueño ve su plan y cuánto usa en Configuración; la página de Planes ahora dice que los límites se aplican pero el cobro no es automático. **Métricas del mercado** para la plataforma (solo agregados): verificados, solicitantes, % con oferta, % que terminó en elección, TEA promedio ofrecida y elegida, horas hasta la primera oferta, pedidos aprobados o rechazados y oferta y demanda por departamento. **Moderación**: la plataforma ve las solicitudes y cierra una con un motivo que la persona recibe. **Dependabot** semanal para librerías y mensual para las acciones del CI.
- **Error que se evitó:** los errores de la API se traducen por su nombre; el error nuevo de plan habría salido como «error del servidor» (500). Se registró como 409 «PLAN_LIMIT» y una prueba lo comprueba.
- **Pruebas nuevas:** 17 (API 8 + integración 5 + web 4) y 1 paso más en el E2E. Total: 1,141 (293 dominio, 473 API, 116 integración, 237 web, 14 contratos, 8 herramientas), E2E de 33 pasos sin fallas, cobertura 93.23 %.
- **Migración nueva:** 0024. La aplica la persona en Supabase antes de fusionar.

## 2026-12-05 (noche): diseño adaptable, barra superior y accesibilidad (Bloque 4)

- **Pedido de la persona:** el panel de avisos se cortaba en el menú de la izquierda; quería que el sistema se adapte a cualquier tamaño, que funcione como app instalable (PWA) en escritorio y teléfono, y que la cuenta (cambiar contraseña, cerrar sesión) esté mejor ubicada.
- **La IA hizo:** **barra superior** en todas las pantallas con la campana, el modo claro/oscuro y un **menú de la cuenta** (iniciales, nombre, rol, Cambiar contraseña, Cerrar sesión e **Instalar la app** cuando el navegador lo permite); el menú de la izquierda quedó solo para navegar. La campana y el menú se cierran al tocar fuera o con Escape y no se salen de la pantalla; cada aviso dice cuándo llegó. **Diseño adaptable** revisado con capturas en 360, 390, 768, 1024, 1280 y 1440 px sin desbordes: números de dos en dos en el teléfono y 2 y 2 en tableta, tablas del tablero en una columna en tableta, pestañas que se desplazan de lado. **Accesibilidad automática** con axe-core en las pantallas principales: encontró y se corrigieron dos fallas reales (los títulos de Planes saltaban de nivel y el inicio de sesión no tenía región principal). Se corrigió «1 usuarios» → «1 usuario».
- **PWA:** ya tenía manifiesto, íconos (incluido el adaptable) y trabajador de fondo; se agregó la opción de instalar desde el menú.
- **Queda dicho:** la lista de préstamos se carga completa (cabe en los límites de los planes, hasta 300); paginarla queda para el plan Empresarial. La documentación OpenAPI de la API sigue pendiente.
- **Pruebas nuevas:** 9 web (8 de accesibilidad y 1 del menú de la cuenta); el paso del teléfono del E2E se reescribió para la barra nueva. Total: 1,150 (293 dominio, 473 API, 116 integración, 246 web, 14 contratos, 8 herramientas), E2E de 33 pasos sin fallas, cobertura 93.17 %.
- **Sin migración.** Nueva dependencia de desarrollo: axe-core (solo para pruebas; no va al sistema).

## 2026-12-05 (noche): presentación para la feria (Bloque 6)

- **Pedido de la persona:** seguir con el siguiente bloque y dejar el sistema casi terminado.
- **La IA hizo:** una presentación nueva de 18 diapositivas para el jurado (problema de los dos lados, solución, el momento clave «la tasa más baja no siempre es la más barata», cómo funciona el mercado, el prestamista, confianza, plataforma con métricas, modelo de negocio, a quién va dirigido, valor agregado, teléfono y PWA, calidad, arquitectura, IA, lo que falta, equipo y cierre). Se genera con `scripts/build-presentation.mjs` (una prueba vigila que tenga sus diapositivas, sus capturas y el código de verificación del curso). Ocho capturas nuevas (48 a 55) tomadas en una **base local limpia** con una historia de ejemplo hecha con las rutas reales de la API: Juan elige la oferta de 4 % sobre saldo (TEA 67.58 %) en vez de la de 3.5 % sobre el monto (TEA 112.29 %) y se ahorra L 507.68; el prestamista aprueba su pedido. Guion público de la demostración actualizado.
- **Honestidad:** la IA había escrito «empiezan gratis» y «usa el sistema con su cartera»; al revisar contra el sistema se corrigió: los precios de todos los planes están por confirmar y el piloto todavía no usa el sistema con dinero real. No se citan cifras de mercado sin fuente.
- **Detalle:** la primera tanda de capturas salió con los datos sobrantes de las pruebas automáticas (por eso la base limpia) y otra chocó con el límite de intentos de inicio de sesión (la protección funcionando); se subió el límite solo en ese servidor local.
- **Pruebas nuevas:** 1 (herramientas). Total: 1,151.

## 2026-12-05 (noche): listas por páginas

- **Pedido de la persona:** que todo lo que se lista desde la base de datos vaya por páginas, sin sobrecargar las pantallas (y sin tocar el tablero principal).
- **La IA hizo:** una sola forma de paginar para toda la API: cada lista acepta `limit` (25 por omisión, hasta 100) y `offset`, y responde también `page: { total, limit, offset }` (los clientes viejos de la API siguen funcionando). **En la base de datos** (solo se leen las filas de la página): préstamos (antes se cargaban todos con sus cuotas y se filtraban después), clientes (con el total de la búsqueda) y bitácora (la verificación de la cadena sigue completa). **Cortadas en el servidor** antes de enviarse: pedidos de clientes, solicitudes de precalificación, pagos reportados, solicitudes y prestamistas de la plataforma, moderación y el mercado del prestamista; el filtro «Por decidir» de la plataforma pasó del navegador al servidor. En la web, un componente común «1–25 de N · Anterior · Siguiente» que vuelve arriba al cambiar de página y a la primera página al cambiar de filtro.
- **Decisiones:** Cobranza (atrasados) y los contactos recientes no se paginan porque sus totales y la vista «último contacto» necesitan el conjunto (ya acotado); el tablero no cambia. Se eligieron 25 por página, no 50, para que la pantalla sea más liviana.
- **Errores de la IA durante la sesión:** (1) primero se paginó la lista de contactos y eso habría roto Cobranza, que la usa como mapa del último contacto; se revirtió; (2) el límite de 100 chocaba con la pantalla de Cobranza, que pide hasta 200 clientes; clientes mantiene su tope de 200; (3) otra expresión regular perdió sus barras invertidas al pasar por la terminal y se corrigió con el editor.
- **Pruebas nuevas:** 10 (API 5 + integración 3 + web 2). Total: 1,161 (293 dominio, 478 API, 119 integración, 248 web, 14 contratos, 9 herramientas), E2E de 33 pasos sin fallas, cobertura 93.01 %.
- **Sin migración.**

## 2026-12-05 (noche): documentación de la API (OpenAPI)

- **Pedido de la persona:** seguir con el plan: documentación de la API.
- **La IA hizo:** documentación **OpenAPI 3.1** de las 121 operaciones de la API, servida en vivo en `/api/v1/openapi.json` y guardada en `docs/api/openapi.json` (con su guía en `docs/api/README.md`). No se escribe a mano: el servidor anota cada ruta al registrarla, el permiso lo pone la misma función que lo verifica (`authorize`) y los datos de entrada salen de los mismos esquemas Zod que validan cada petición; solo la descripción vive en un catálogo. Una prueba falla si falta documentar una ruta, si sobra una, si el archivo quedó viejo o si hay una ruta **sin sesión que no esté declarada pública** (una protección olvidada por error saldría a la luz). Comando `api:docs` para regenerarla.
- **Error de la IA durante la sesión:** el comando de exportar usaba piezas de las pruebas desde código de producción; la prueba de arquitectura lo atrapó y se cambió (registrar las rutas no necesita servicios).
- **Pruebas nuevas:** 3. Total: 1,164 (293 dominio, 481 API, 119 integración, 248 web, 14 contratos, 9 herramientas), E2E de 33 pasos sin fallas, cobertura 93.05 %.
- **Sin migración.**

## 2026-12-05 (noche): facturación de la suscripción

- **Pedido de la persona:** seguir con el plan: cobro de la suscripción.
- **La IA hizo:** módulo `billing` (migración **0025**): el administrador fija el precio mensual de cada plan (vacío = por confirmar, y la página pública de Planes lo muestra); **emite las facturas del mes** (una por prestamista verificado con plan de precio mayor que cero, sin duplicar el mes, con aviso al dueño y vencimiento a 10 días); **registra el pago** con método y referencia o **anula** con motivo, todo con bitácora; las **vencidas** se marcan solas. El dueño ve su plan, precio, saldo y facturas en Configuración. Totales para el administrador (por cobrar, vencido, cobrado del mes). La base impide facturas duplicadas, pagadas sin método o anuladas sin motivo.
- **Honestidad:** no hay cobro automático con tarjeta: requiere una pasarela de pago (cuenta de comercio, decisión y costo del negocio). Tampoco se suspende a nadie automáticamente por una factura vencida: lo decide el administrador.
- **Errores de la IA durante la sesión:** la bitácora solo acepta valores simples y se le quiso guardar un objeto (lo atrapó el compilador); y una comparación de mes en SQL usó una función de texto sobre una fecha (lo atrapó la prueba contra PostgreSQL). También se corrigió antes de subir que un precio mal escrito no se tomara como «por confirmar».
- **Pruebas nuevas:** 18 (API 7 + integración 5 + web 6) y la pestaña en el E2E. Total: 1,182 (293 dominio, 488 API, 124 integración, 254 web, 14 contratos, 9 herramientas), E2E de 33 pasos sin fallas, cobertura 93.17 %.
- **Migración nueva:** 0025. La aplica la persona en Supabase antes de fusionar.

## 2026-12-05 (noche): correo (recuperar la contraseña y avisos por correo)

- **Pedido de la persona:** cerrar el plan con los avisos por correo y la recuperación de la contraseña por correo; antes, un plan de cierre para todo lo pendiente.
- **Investigación antes de construir:** Render gratis bloquea el envío por SMTP (puertos 25, 465 y 587) desde septiembre de 2025, así que se usa la **API web de Brevo** (HTTPS), que tiene capa gratuita y no exige dominio propio (con un remitente verificado; sin dominio, Brevo puede cambiar la dirección del remitente y algunos correos pueden ir a spam).
- **La IA hizo:** un puerto de correo **apagado por omisión** (sin `BREVO_API_KEY` y `MAIL_FROM_ADDRESS` el sistema funciona igual que antes) y su adaptador de Brevo, que nunca tumba la operación que envía el correo ni anota la dirección de la persona en los registros. Migración **0026**: **«¿Olvidaste tu contraseña?»** con un enlace de un solo uso que vence a los 30 minutos (se guarda solo el resumen del enlace; el código va después de «#», así no viaja al servidor como parte de la dirección; pedir otro anula el anterior; la respuesta es la misma exista o no la cuenta; al usarlo se cierran todas las sesiones, queda en la bitácora y llega un correo avisando del cambio). **«Mi correo»** en el menú de la cuenta: agregar o cambiar el correo con un código de 6 dígitos (15 minutos, 5 intentos, comparado en tiempo constante); así un solicitante que entra con su teléfono puede recuperar su contraseña solo. **Cada aviso de la campana sale también por correo** a quien tiene su correo comprobado y no apagó los avisos (solo a correos comprobados, para no escribirle a una dirección mal escrita). El servidor reconoce las pantallas nuevas (`/recuperar`, `/restablecer`) para que el enlace del correo no dé 404.
- **Error de la IA durante la sesión:** otra vez una expresión regular perdió su barra invertida al pasar por la terminal (el campo del código habría borrado la letra «D» en lugar de todo lo que no es dígito); se corrigió con el editor. Una prueba nueva buscaba la bitácora con un dato que la respuesta de `/auth/me` no trae; se corrigió la prueba.
- **Pruebas nuevas:** 27 (API 14 + integración 5 + web 8) y dos pasos del E2E. Total: 1,209 (293 dominio, 502 API, 129 integración, 262 web, 14 contratos, 9 herramientas), E2E de 34 pasos sin fallas, cobertura 93.3 %.
- **Migración nueva:** 0026. La aplica la persona en Supabase antes de fusionar. El correo se enciende después, con las variables de Brevo en Render.

## 2026-12-06: verificación en dos pasos (2FA)

- **Pedido de la persona:** seguir con el plan de cierre, construyendo lo más posible sin detenerse. Antes, arreglar que SonarCloud marcaba como «error» el `char(64)` de la migración 0026 (la regla es de Oracle y no aplica a PostgreSQL); se resolvió excluyendo las migraciones del análisis, porque la migración ya estaba aplicada y no se puede editar (el migrador compara su checksum).
- **La IA hizo:** verificación en dos pasos con **app autenticadora (TOTP, RFC 6238)** escrita con `node:crypto`, sin dependencias, y probada contra los vectores oficiales del estándar. Migración **0027**: el secreto se guarda **cifrado** (la misma llave de campos del DNI), 10 **códigos de respaldo** de un solo uso y los **retos de inicio de sesión**. Con la contraseña correcta ya no nace la sesión: se crea un reto (5 minutos, 5 intentos) y la sesión nace solo con el código; los códigos equivocados cuentan para el bloqueo de la cuenta; cada código de la app se acepta una sola vez, también si dos solicitudes llegan a la vez. **Obligatoria para el administrador de plataforma**: sin ella el servidor bloquea todo menos configurarla. Quien perdió su teléfono la pierde por mano del dueño (su equipo), de la plataforma o del operador (`users:reset-two-factor`), con bitácora y sesiones cerradas. La web trae «Mi seguridad» con código QR (librería `qrcode-generator`, sin dependencias), el segundo paso del inicio de sesión, la pantalla obligatoria del administrador y el botón «Quitar dos pasos» en Equipo y en Cuentas.
- **Errores de la IA durante la sesión:** las pruebas nuevas usaron la contraseña equivocada (la provisional del prestamista) y el plan de prueba con un solo usuario; se corrigieron. El primer E2E dejó un modal abierto que tapó los pasos siguientes (error del guion, no de la aplicación) y una corrida cortada a la mitad dejó al dueño local con los dos pasos activos: por eso existe el comando para quitarlos. Repetir el E2E tres veces seguidas llenó el límite de solicitudes (429); se reinició el servidor local.
- **Pruebas nuevas:** 59 (API 39 + integración 8 + web 12) y un paso del E2E. Total: 1,268 (293 dominio, 541 API, 137 integración, 274 web, 14 contratos, 9 herramientas), E2E de 35 pasos sin fallas, cobertura 93.4 %.
- **Migración nueva:** 0027. La aplica la persona en Supabase antes de fusionar. **El administrador de plataforma tendrá que activar los dos pasos la próxima vez que entre**: necesita una app autenticadora en el teléfono.

## 2026-12-06: cartera asignada a cada cobrador

- **Pedido de la persona:** seguir con el plan de cierre, construyendo lo más posible sin detenerse. Antes, dos aclaraciones sobre SonarCloud: el análisis es automático y no lee `sonar-project.properties`, así que las exclusiones se ponen en su página (*Administration → General settings → Analysis Scope → Source File Exclusions*); y el buscador de secretos solo revisa archivos que Git rastrea, así que una clave de ejemplo en una prueba nueva hizo fallar el CI (se marcó como ejemplo).
- **La IA hizo:** migración **0028** (`borrowers.collector_id`). Un cobrador ve y toca solo su cartera: clientes, préstamos, cobranza, ruta del día, cobros, recibos, contactos, avisos de pago, pedidos y archivos; lo ajeno responde 404, igual que entre negocios. La regla vive en un solo lugar (`PortfolioAccess`) y cada ruta la usa; las listas con páginas filtran en la base de datos. Un cliente que registra un cobrador nace en su cartera; uno sin cobrador lo ve solo el dueño. El dueño asigna (uno, varios o los deja sin cobrador) y pasa toda la cartera de un cobrador a otro; todo queda en la bitácora y solo se asigna a un cobrador activo del mismo negocio. **Resultados por cobrador** del mes (clientes, préstamos activos, saldo, atraso y cobrado) en Cobranza, con una fila «Sin cobrador» para que sumen el negocio. El escenario de ejemplo (`db:reiniciar`) deja 6 clientes con el cobrador y 4 sin asignar. En la web: filtro y casillas en Clientes, el cobrador en la ficha, «Pasar su cartera» en Equipo y los resultados en Cobranza.
- **Decisión que cambia algo existente:** el cobrador ya **no ve el tablero** del negocio (capital, ingresos, el mayor deudor y los próximos vencimientos eran de todo el negocio, incluidos clientes de otros cobradores); empieza en «Mi ruta de hoy». Los clientes que ya existen están sin cobrador: hasta que el dueño los asigne, un cobrador no verá nada.
- **Errores de la IA durante la sesión:** la prueba de arquitectura atrapó SQL armado con texto interpolado (se reescribió con parámetros fijos); varias pruebas viejas daban por hecho que el cobrador veía clientes que el dueño no le había asignado (se les asigna el cliente); un campo de código de pruebas con claves falsas; y una corrida del E2E se llenó el límite de inicios de sesión local (se arranca el servidor de pruebas con el límite alto, como ya hace el flujo de GitHub).
- **Pruebas nuevas:** 37 (API 17 + integración 5 + web 11 + contratos 4) y un paso del E2E. Total: 1,305 (293 dominio, 558 API, 142 integración, 285 web, 18 contratos, 9 herramientas), E2E de 36 pasos sin fallas, cobertura 93.6 %.
- **Migración nueva:** 0028 (una columna; sin tablas nuevas). La aplica la persona en Supabase antes de fusionar.

## 2026-12-06: acciones del CI fijadas por huella

- **Pedido de la persona:** seguir con el plan de cierre (bloque B, la parte que es archivo).
- **La IA hizo:** las 9 acciones de los dos flujos de GitHub (`checkout`, `setup-node`, `pnpm/action-setup`, `upload-artifact` y la de SonarCloud) pasaron de una etiqueta móvil (`@v7`) a la huella (SHA) del commit exacto, con la versión en un comentario; las huellas se sacaron de la API pública de GitHub, siguiendo las etiquetas anotadas hasta su commit. Una prueba nueva (`scripts/workflows-pinned.test.mjs`) falla si una acción vuelve a quedar con etiqueta suelta. Dependabot (mensual, ya configurado) actualiza cada huella con su pull request. También se corrigió un texto: con el filtro «Sin cobrador» y ningún cliente, la pantalla decía «Todos tus clientes tienen cobrador», que es falso si no hay clientes; ahora dice «No hay clientes sin cobrador».
- **Pruebas nuevas:** 1 (herramientas). Total: 1,306 (293 dominio, 558 API, 142 integración, 285 web, 18 contratos, 10 herramientas).
- **Sin migración.** Lo que sigue siendo de la persona en GitHub: correr «Pruebas completas (manual)», activar CodeQL y los commits firmados.

## 2026-12-06: pagar la suscripción por transferencia, marca del prestamista y constancia de pagos

- **Pedido de la persona:** construir más rápido, varios puntos del plan por entrega (faltaba poco para la feria); lo visual se deja para el final.
- **La IA hizo (tres bloques, migraciones 0029, 0030 y 0031):** (1) **Pagar la suscripción por transferencia:** el administrador registra las cuentas de CrediSmart (con el mismo módulo de cuentas de los negocios); el prestamista las ve, paga y avisa su pago con fecha, referencia y comprobante opcional; el administrador lo confirma (la factura queda pagada) o lo rechaza con motivo, y ambos lados reciben su aviso en la campana. Un solo aviso pendiente por factura. (2) **Marca del prestamista:** logo (solo PNG o JPEG, hasta 256 KB, reconocido por su contenido) y color (validado con el contraste WCAG contra texto blanco), que salen en `/l/…`, en el inicio de sesión de esa dirección y en el recibo, el contrato y la constancia de cancelación; un logo dañado no impide imprimir. (3) **Constancia de pagos que controla el cliente:** en lugar de un historial compartido (actividad de buró, regulada), el prestamista emite a su cliente un papel con los hechos de su historial y un código; el cliente la ve en su portal, la puede anular y, si quiere, la adjunta a su solicitud del mercado; cualquiera la comprueba en `/constancia/<código>` sin ver datos personales. Para encajar estos bloques sin romper lo anterior, el servidor reconoce `/constancia` como pantalla pública.
- **Cambio frente al plan:** el plan decía claves de terceros «guardadas cifradas» para C4; se aclarará al llegar a ese bloque (para una clave que solo se compara, lo correcto es guardar su resumen, no la clave).
- **Errores de la IA durante la sesión:** el SQL de una revisión de restricción (`CHECK`) pasaba con un valor nulo (en SQL, una condición con NULL no falla): se corrigió la migración 0030 antes de aplicarla a producción; la prueba de arquitectura atrapó un módulo que importaba la infraestructura de otro y SQL armado con texto; la auditoría de accesibilidad atrapó dos encabezados de tabla vacíos; el nombre del prestamista en memoria salía de otra fuente que en producción (se unificó); y varias pruebas usaron datos mal armados (códigos con otra longitud, un cliente sin teléfono para el portal).
- **Pruebas nuevas:** 58 (API 34 + integración 6 + web 15 + contratos 3) y dos pasos del E2E. Total: 1,364 (293 dominio, 592 API, 148 integración, 300 web, 21 contratos, 10 herramientas), E2E de 38 pasos sin fallas, cobertura 93.9 %.
- **Migraciones nuevas:** 0029, 0030 y 0031. Las aplica la persona en Supabase antes de fusionar.

## 2026-12-07: claves de API para otros sistemas y lectura de comprobantes

- **Pedido de la persona:** seguir con el plan de cierre, construyendo lo más posible por entrega (C4 y C5 juntos). Antes, la persona fusionó y probó el PR de los tres bloques anteriores: agregó su cuenta de banco real en Facturación.
- **La IA hizo:** (1) **Claves de API (migración 0032, tabla `api_keys`):** el dueño crea una clave por sistema en Configuración; es de solo lectura, se muestra una sola vez y se guarda solo su resumen SHA-256; rutas `/api/v1/integration/*` (préstamos, detalle, clientes, resumen y contabilidad) con límite de 60 por minuto **por clave**, autenticación aparte de la sesión (`authorizeApiKey`) y documentadas en el OpenAPI (esquema `Bearer`). (2) **Lectura de comprobantes (sin migración):** Tesseract.js 7 en el navegador, con el motor y el idioma español servidos desde este mismo sitio (`/ocr`, copiados de `node_modules` al construir), cargado solo cuando la persona toca «Leer el comprobante»; un analizador de texto puro (monto, fecha, referencia) con 24 pruebas; la persona confirma con «Usar estos datos».
- **Decisión frente al plan:** el plan decía claves «guardadas cifradas». Una clave que solo se compara se guarda como **resumen SHA-256** (como una contraseña), no cifrada: si se cifrara, quien tuviera la llave de cifrado podría recuperar todas las claves; con el resumen, ni la base ni la bitácora las tienen. La clave se muestra una sola vez. Un resumen rápido basta porque la clave tiene 192 bits aleatorios (no es una contraseña elegida por una persona). La API no entrega teléfonos, direcciones ni DNI completo.
- **Cambio de seguridad que se anota:** la política de contenido (CSP) ahora permite `'wasm-unsafe-eval'` y `worker-src 'self'`, necesarios para que el lector corra. No permite `eval()` ni scripts en línea; una prueba lo vigila. La dependencia `tesseract.js` trae un script de instalación (solo un mensaje de donaciones): se dejó **denegado** en `pnpm-workspace.yaml`. `pnpm audit` no encontró nada nuevo (queda una vulnerabilidad baja que ya existía, en una dependencia de `@fastify/static`).
- **Errores de la IA durante la sesión:** la primera versión instaló `tesseract.js-core` 6.1.2 (la etiqueta `latest` de npm la mostraba) y la web 7 pide el 7: el navegador pedía un motor que no existía y el E2E lo atrapó; se corrigió fijando 7.0.0 y copiando el motor «SIMD relajado». El E2E también atrapó que un texto solo-para-lectores en una tabla ensanchaba la pantalla del teléfono; se arregló en la hoja de estilos (las tablas contienen ese texto). Una expresión regular escrita desde la terminal perdió sus barras invertidas dos veces; se rehízo con la herramienta de edición. El detector de secretos aprendió el formato `cs_live_…`.
- **Pruebas nuevas:** 70 (API 22 + integración 4 + web 41 + contratos 2 + herramientas 1) y dos pasos del E2E (uno lee de verdad un comprobante dibujado en el navegador). Total: 1,434 (293 dominio, 614 API, 152 integración, 341 web, 23 contratos, 11 herramientas), E2E de 40 pasos sin fallas.
- **Migración nueva:** 0032. La aplica la persona en Supabase antes de fusionar.

## 2026-12-07 (tarde): pulido visual, kit de marca, evidencias y borradores

- **Pedido de la persona:** hoy es la feria; terminar lo que falta de construcción y dejarlo bien. La persona había fusionado y verificado el PR de las claves de API y la lectura de comprobantes (401 en la ruta nueva y el lector servido).
- **La IA hizo:** una revisión visual con capturas reales (portada, tablero, Configuración, inicio de sesión, teléfono, modo oscuro) y tres arreglos: el botón de modo oscuro de las páginas públicas casi no se leía (heredaba el color pálido del menú lateral), el texto de explicación de las tarjetas pegaba con los campos y las tablas del teléfono se cortaban sin avisar que se deslizan (ahora hay una sombra en la orilla). La portada muestra las funciones nuevas (seis tarjetas, todas existentes). Kit de marca en `docs/marca/` (símbolo, versión horizontal, sobre fondo oscuro, monocromo y reglas de uso; el símbolo ya existía y no se cambió) y una imagen para compartir el enlace con el logo. Seis capturas de evidencia nuevas (56 a 61). La presentación pasó a 20 diapositivas con las funciones nuevas y datos al día; se corrigieron afirmaciones que habían quedado viejas (los correos ya están construidos, la suscripción se paga por transferencia). El guion de la demostración trae un bloque opcional de 2 minutos con las funciones nuevas y una respuesta honesta de «qué falta». Borrador de la reflexión final con los errores reales de la IA; lo personal quedó entre corchetes para la persona.
- **Error de la IA:** al escribir el kit de marca, el README decía que el pie de página mostraba «Hecho con CrediSmart» cuando eso no existe; se detectó al releer contra el código y se quitó (la regla de siempre: lo que se afirma, existe).
- **Sin migración. Sin cambios de funcionamiento:** solo estilos, textos de la portada, documentos e imágenes.

## 2026-12-07 (noche): datos completos en el negocio de ejemplo y lector de comprobantes medido

- **Pedido de la persona:** dejarlo todo terminado, sin pendientes del lado de la IA; que el negocio de ejemplo lleve datos de todo lo construido.
- **La IA hizo:** (1) **El negocio de ejemplo (`db:reiniciar`) ahora trae datos de lo último que se construyó:** dos constancias de pagos emitidas (Luis Enrique, que pagó todo, y Carlos Alberto, que va al día), el color de la marca (solo si el negocio no había elegido uno; si ya tenía, se respeta) y una clave de API de solo lectura que se muestra una sola vez. Todo con los mismos casos de uso del sistema. (2) **Arreglo de un riesgo real al reiniciar:** `db:reiniciar` vaciaba TODAS las tablas menos las cuentas del personal, así que habría borrado también los precios de los planes, las solicitudes de acceso de prestamistas y la cuenta de banco donde CrediSmart cobra la suscripción. Ahora esas tres cosas (lo de la plataforma) se apartan y se devuelven; las cuentas de banco del propio prestamista sí se borran. Se ensayó con el comando real en una base local nueva, dos veces seguidas, y se comprobó que la plataforma sobrevive. (3) **Ocho comprobantes de muestra inventados** (`docs/muestras/comprobantes/`) con estilos distintos, y un script que los genera y mide al lector (`--leer`). La primera medición dio 23 de 24 datos: «L 12 500.00» (miles separados con un espacio) se leía como L 12.00; se corrigió el analizador y ahora acierta 24 de 24. Es una medición con imágenes hechas por computadora: una foto real de teléfono se lee peor, por eso el lector solo sugiere.
- **Error de la IA:** al agregar las líneas nuevas que imprime `db:reiniciar`, el reemplazo de texto falló en silencio y no se imprimían; lo atrapó el ensayo con el comando real (no las pruebas automáticas, que no revisan lo impreso). Se corrigió con la herramienta de edición. También, al correr dos tandas de pruebas de integración a la vez sobre la misma base, salieron 9 fallas que no eran reales (compartían la base); solas pasan las 154.
- **Pruebas nuevas:** 5 (integración 2, web 1, herramientas 2). Total: 1,439 (293 dominio, 614 API, 154 integración, 342 web, 23 contratos, 13 herramientas); E2E de 40 pasos sin fallas.
- **Sin migración.** Presentación regenerada con 1,439.

## 2026-12-08: rediseño completo (paleta «Marino y coral»), suscripción en dólares y bienvenida

- **Pedido de la persona:** el diseño no gustaba (fondo verde, paleta, poca vida). Se instalaron tres skills de diseño de texto plano (Emil Kowalski, Impeccable y taste-skill; sin sus scripts ni su programa descargable) en `.claude/skills/` y se hizo primero una vista previa interactiva con cinco paletas; la persona eligió **Marino y coral**. Pidió: mejor mensaje de venta, precios en dólares, inicio de sesión solo con correo, contraseña y recuperar, bienvenida al entrar, barra lateral sin barra visible, que se adapte a cualquier pantalla y que el menú y las ventanas dejen de salir demasiado arriba.
- **La IA hizo:** (1) **Paleta y tipografía** en `styles.css` (Bricolage Grotesque y Figtree alojadas en el sistema, con sus licencias OFL); (2) **portada nueva** con mensaje para el prestamista (cuaderno o Excel frente a CrediSmart) y para quien pide un crédito (por qué se siente seguro), planes con precio en dólares y movimiento corto (titular palabra por palabra, tarjetas con profundidad, barra de avance, Lenis solo en la portada); (3) **inicio de sesión** sin cifras ni textos de más; (4) **bienvenida** de dos segundos al iniciar sesión y saludo por la hora en el tablero; (5) **menú lateral** sin barra visible (se baja con la rueda); (6) **suscripción en dólares:** `formatUsd` y `formatUsdPrice` en contratos, avisos de factura y de pago en US$ (sin migración: hoy no hay precios ni facturas reales); (7) colores de recibos, correos, manifiesto, íconos, imagen para compartir y presentación.
- **Causa de lo del menú y la ventana «Mi correo» «muy arriba»:** la ventana vivía dentro de la barra superior, que tiene desenfoque de fondo (`backdrop-filter`); eso encierra a cualquier elemento `fixed` en esa barra de 56 px. Ahora `Modal` se dibuja en `<body>` (portal).
- **Decisión frente a lo pedido:** **no se usa GSAP**: su licencia gratuita exige que a los usuarios no se les cobre por usar el producto, y CrediSmart cobra suscripción. El mismo movimiento se hizo con CSS y Lenis (MIT).
- **Errores de la IA durante la sesión:** la bienvenida quedaba invisible encima de la pantalla y bloqueaba los clics (un temporizador cancelaba al otro al cambiar de fase); las pruebas unitarias no lo vieron y el recorrido E2E en navegador real sí (25 pasos fallaban). Corregido, con prueba. También: el servidor de prueba guarda el `index.html` al arrancar, así que hay que reiniciarlo después de compilar la web.
- **Pruebas nuevas:** 12 (web 11 + contratos 1). Total al cerrar: contratos 24, dominio 295, API 617, web 359, integración 154, herramientas 13; E2E completo correcto.

## 2026-12-10: red de confianza (alerta de incumplimiento, identidad, Índice de Confianza y ranking)

- **Pedido de la persona:** el ingeniero dijo que el sistema es robusto pero se ve «enlatado» y de nicho. El equipo propuso varias ideas, entre ellas una «lista roja» entre negocios, verificar identidad contra la suplantación y un ranking de prestamistas. La persona pidió un análisis, un plan de 24 horas y un pitch, y después pidió avanzar lo más posible en código, con pocos commits grandes.
- **La IA hizo (primer bloque, ADR 0012, migración 0033):**
  1. **Reglas en el dominio** (`packages/domain/src/trust.ts`): cuándo se puede reportar y el Índice de Confianza con pesos públicos. Con pruebas de propiedades.
  2. **Módulo `trust` en la API**, hexagonal, con repositorio en memoria y en Postgres:
     - alertas: reportar, quitar, disputar y revisar; se resuelven solas al pagar y vencen solas
     - identidad: enviar, revisar y ver las fotos solo la plataforma
     - ranking y estadísticas públicas
     - calificación del negocio
     - aviso a la cuenta del mercado cuando un negocio registra su DNI
  3. **Web:**
     - aviso al escribir un DNI con alerta, con motivo para seguir
     - tarjeta de la alerta en el préstamo
     - «Mi identidad» y disputa en el mercado
     - índice en cada oferta e identidad verificada en cada solicitud
     - pestaña «Confianza» en Plataforma
     - página pública `/ranking` y bloque en la portada con cifras reales
     - frases de la bitácora
  4. **Datos de ejemplo:** `db:reiniciar` carga un cliente castigado y reportado; `db:mercado` verifica la identidad del solicitante y da a los prestamistas de ejemplo créditos pagados desde septiembre (6 y 11), para que el ranking tenga números.
- **Decisiones (las tomó la persona sobre la recomendación de la IA):**
  - Se llama «alerta de incumplimiento», no «lista roja».
  - Avisa en el negocio y bloquea en el mercado.
  - Solo se reportan préstamos castigados o con más de 90 días de atraso, con consentimiento.
  - Hay disputa y vencimiento a 2 años.
  - El ranking muestra rangos, no cifras exactas.
- **Errores atrapados durante la sesión:**
  - Una fecha esperada no contaba el año bisiesto.
  - Se esperaba 400 donde el proyecto responde 422.
  - El aviso de «registraron un crédito con tu DNI» tomaba el nombre del negocio de una fuente equivocada.
  - La prueba de arquitectura atrapó SQL armado con `${}`; se cambió por dos consultas fijas.
  - **Riesgo real:** `db:mercado` iba a fallar en producción, porque publicar ahora exige identidad. Se corrigió y una prueba de integración lo cubre.
- **Pendiente legal:** que un abogado confirme las condiciones para compartir alertas entre negocios. El consentimiento es un borrador.
- **Migración nueva:** 0033 (aditiva). La aplica la persona en Supabase **antes** de fusionar.

## 2026-12-10 (segundo bloque): tipo de negocio, vocabulario, marca propia y módulos («Arma tu sistema»)

- **Pedido de la persona:** seguir con la siguiente construcción del plan de 24 horas, «como senior, como full stack». Ella sube los cambios después.
- **La IA hizo (ADR 0013, migración 0034):**
  1. **Tipo de negocio** (prestamista, casa comercial o empresa que presta a sus colaboradores):
     - se elige al pedir acceso y la plataforma lo puede cambiar
     - el menú y los títulos usan sus palabras («Ventas a plazos», «Colaboradores»)
  2. **Marca propia:** nombre comercial en el panel, el portal y la entrada del cliente, con «Con tecnología de CrediSmart» abajo.
  3. **Módulos** (equipo, contabilidad, precalificación, mercado, marca propia y API):
     - apagar uno quita sus permisos en el servidor (403) y lo saca del menú
     - los datos no se borran
     - «Mi sistema» en Configuración muestra lo encendido, el precio y un botón para pedir más
     - la plataforma enciende o apaga módulos y cambia el tipo desde Plataforma › Prestamistas
  4. **Precios por módulo** (Plataforma › Facturación):
     - «Arma tu sistema» en `/planes` suma el total en vivo
     - sin precio dice «a confirmar»
  5. Frases nuevas en la bitácora y documentación OpenAPI regenerada (205 operaciones).
- **Decisiones (del plan de 24 horas que aprobó la persona):**
  - Un solo producto con palabras distintas, no tres productos.
  - Se guardan los módulos **apagados**, para que nada cambie en los negocios que ya existen.
  - Encender un módulo lo hace una persona de la plataforma.
- **Errores atrapados durante la sesión:**
  - Un precio de módulo con letras se guardaba como 0. Ahora el botón no se deja usar y dice qué escribir.
  - Dos pruebas de integración comparaban objetos exactos que ganaron un campo.
  - Una respuesta 204 simulada con cuerpo hacía fallar la prueba, no el sistema.
- **Línea de corte:**
  - Las facturas siguen saliendo por plan.
  - El remitente del correo con el nombre del negocio no se hizo.
- **Pruebas nuevas:** 37:
  - API: 14
  - web: 14
  - integración: 5
  - contratos: 4
- **Total:** dominio 307, contratos 28, API 640, web 382, integración 165 y herramientas 16. El E2E no se corrió en esta sesión.
- **Migración nueva:** 0034 (aditiva). La aplica la persona en Supabase **antes** de fusionar.

## 2026-12-10 (tercer bloque): solicitud detallada, calculadora con ofertas reales y mercado de ejemplo ampliado

- **Pedido de la persona:** «sigamos construyendo, lo más sólido y consolidado posible». Ella sube los cambios por pull request después.
- **La IA hizo (ADR 0014, migración 0035):**
  1. **Dos clases de solicitud:** dinero o un artículo a plazos. La de dinero les llega a los prestamistas y la de artículo a las casas comerciales; las empresas no atienden el mercado y un negocio con el mercado apagado no recibe avisos.
  2. **Asistente de 4 pasos** para pedir crédito: qué necesita, para qué, su situación por rangos (sin sueldo exacto) y su zona. El negocio ve la situación y «Le falta: …» (identidad, constancia, fiador). Nada de eso aprueba ni rechaza a nadie.
  3. **«¿Cuánto te costaría?» en la portada:** con las condiciones de ofertas reales del mercado (mínimo 3), el mismo motor calcula el total, la cuota y la TEA para el monto de la persona. Con menos de 3 ofertas, lo dice y no inventa nada.
  4. **Compartir por WhatsApp** la solicitud (la persona) y el enlace propio (el negocio, en Configuración).
  5. **Mercado de ejemplo en dos partes:** `db:mercado` agrega una ampliación (Créditos El Roble, Comercial La Económica, María López pidiendo una refrigeradora y Ana Rodríguez pidiendo L 8,000) y carga solo la parte que falte. Con eso la calculadora de Copán tiene 3 ofertas reales.
  6. El motor de cuotas rechaza «solo interés» al 0 % con un motivo claro (antes salía un error confuso de la TEA). Al 0 % con interés fijo o sobre saldo funciona y da TEA 0.
- **Decisiones:**
  - La regla de a quién le llega cada solicitud vive en el dominio, no en la pantalla.
  - La calculadora usa ofertas reales del mercado, no una tasa promedio inventada.
  - El catálogo y la venta a plazos con su asiento contable (B6) quedan para después; en la presentación se dicen como «en piloto».
- **Comprobado en un navegador:** se cargó el mercado en una base local (nunca en producción) y se miró la calculadora (escritorio y teléfono) y la vista de la casa comercial. Se corrigieron dos detalles: montos que se partían entre «L» y la cifra, y «Para qué» repetido en la situación de la persona.
- **Errores atrapados durante la sesión:**
  - El E2E elegía el primer `select` del formulario de acceso, que desde el bloque anterior es el tipo de negocio; ahora busca «Departamento» por su nombre.
  - Las contraseñas del ejemplo llevaban tilde («María-…»); ahora salen sin tildes para escribirlas en vivo.
- **Pruebas nuevas:** 38:
  - dominio: 3
  - contratos: 5
  - API: 15
  - web: 10
  - integración: 5
- **Total:** dominio 310, contratos 33, API 655, web 392, integración 170. E2E de 40 pasos sin fallas (corrido en local con el asistente nuevo).
- **Migración nueva:** 0035 (aditiva). La aplica la persona en Supabase **antes** de fusionar.

## 2026-12-10 (cuarto bloque): catálogo y venta a plazos para casas comerciales

- **Pedido de la persona:** «sigamos con el plan de construcción, en lo que está pendiente… siempre sólido». Ella sube los cambios por pull request después.
- **Antes, en la misma sesión:** el CI del PR #70 falló porque una prueba con datos al azar generó «solo interés» al 0 %, que el motor ya rechaza a propósito. Se excluyó ese caso en la prueba (`fc.pre`) y la persona fusionó.
- **La IA hizo (ADR 0015, migración 0036):**
  1. **Catálogo** de la casa comercial: artículos con precio y código. Cambiar el precio no toca las ventas hechas.
  2. **Vender a plazos:** artículo, cliente, prima y cuotas (0 % por omisión). Es un crédito con el mismo plan, contrato, recibos, mora y portal; no hay un segundo motor.
  3. **«Entregar el artículo»** en lugar de «Desembolsar». No sale dinero: el asiento es Cartera + Caja/Bancos (prima) contra **4103 Ventas a plazos**, y cuadra. Desembolsar una venta responde 409. Las ventas por entregar no consumen capital.
  4. **Contrato de venta a plazos** en PDF, con el artículo, el precio y la prima; dice «no devenga interés» al 0 %.
  5. **Módulo CATALOG:** encendido para casas comerciales y apagado por omisión para prestamistas y empresas, para no llenarles el menú.
  6. **Pantallas:**
     - Catálogo (agregar, cambiar y desactivar artículos)
     - Vender a plazos (lo financiado se calcula con la prima y avisa si es de contado)
     - en el crédito, la tarjeta «Venta a plazos» y el botón de entrega
     - en contabilidad, la línea «Ventas a plazos»
     - frases nuevas en la bitácora
  7. **Ejemplo:** `db:mercado` da a Comercial La Económica 5 artículos, 7 ventas pagadas, una entregada a mitad de pago y otra por entregar. Si ya estaba cargada (como en producción), solo le agrega eso.
- **Decisiones:**
  - La venta es una tabla acompañante del crédito, no un tipo nuevo de préstamo: no se toca el corazón probado del sistema antes de la feria.
  - Sin inventario, costo de lo vendido, recibo propio de la prima ni factura SAR. Está escrito como limitación en la ADR, no se promete.
- **Errores atrapados durante la sesión:**
  - Las pruebas que listan módulos y precios esperaban 6 módulos.
  - Una prueba de integración usaba un estado de préstamo que no existe en la base.
  - Postgres revisa los `CHECK` del valor propuesto antes del `ON CONFLICT`, así que la prueba de «la entrega no cambia los montos» se reescribió con montos coherentes.
- **Pruebas nuevas:** 43:
  - dominio: 9
  - API: 17
  - web: 8
  - integración: 9, más las comprobaciones del ejemplo en el escenario
- **Total:** dominio 319, contratos 33, API 672, web 400, integración 179 y herramientas 16. El E2E no se corrió en esta sesión.
- **Migración nueva:** 0036 (aditiva). La aplica la persona en Supabase **antes** de fusionar.

## 2026-12-11: E2E de los bloques nuevos, dos rutas que daban 404 y correos a nombre del negocio

- **Pedido de la persona:** «sigamos el plan de construcción… como senior y como full stack… detenerte solo cuando sea necesario». Antes había fusionado el catálogo (PR #71) y comprobado producción.
- **La IA hizo:**
  1. **E2E de 42 pasos.** Agregó lo de los bloques nuevos:
     - la calculadora «¿Cuánto te costaría?» y el ranking en la portada
     - una casa comercial que pide acceso y dice su tipo de negocio
     - el catálogo apagado para el prestamista (fuera del menú, y su API responde 403)
     - la plataforma verifica a la casa comercial y esta nace con el catálogo encendido
     - la venta a plazos de punta a punta: artículo, venta con prima, entrega sin sacar dinero, el asiento comprobado (L 18,000 de ventas y L 3,000 de prima en caja) y el cobro de la primera cuota
     - El segundo inicio de sesión de la plataforma espera un código TOTP nuevo, porque el servidor rechaza reusar uno.
     - El flujo manual «Pruebas completas» de GitHub ahora crea el administrador de plataforma, para cubrir esos pasos.
  2. **Error real hallado por el E2E:** `/ranking` (bloque B4) y `/catalogo` (B6) respondían la página 404 del servidor al abrirlas directo o recargar, porque faltaban en la lista de rutas de `site.ts`.
     - Se corrigieron.
     - Se agregó una prueba que lee `App.tsx` y falla si alguna ruta de la web no está clasificada, para que no vuelva a pasar.
  3. **Correos a nombre del negocio** (lo que faltaba del bloque B1, ADR 0013):
     - El cliente de «Juan Créditos» recibe sus correos de «Juan Créditos (vía CrediSmart)»: código, recuperar contraseña y copias de los avisos.
     - El personal sigue recibiendo de CrediSmart.
     - El nombre se limpia para que no altere el encabezado del correo.
  4. En una venta a plazos, el enlace de regreso decía «← Préstamos». Ahora usa las palabras del negocio («← Ventas a plazos»).
  5. **Presentación y guion al día.** La presentación tenía una frase que ya era **falsa**: «no hay historial compartido entre prestamistas». Desde el bloque B3 la alerta sí se comparte, con consentimiento.
     - Se corrigió esa frase.
     - Se agregaron tres diapositivas: la casa comercial, «Arma tu sistema» y la red de confianza, esta con su advertencia legal.
     - Se actualizaron los números (1,628 pruebas, 42 pasos, 93 % de cobertura medida, 36 migraciones) y «Lo que falta»: el correo ya funciona; la planilla, la factura por módulo y el inventario no existen.
     - Quedan 26 diapositivas, revisadas una por una a 1366 × 768. Las que se desbordaban se recortaron.
     - Capturas nuevas 62 a 66, tomadas en la base local con datos de ejemplo.
     - El guion de la demostración trae los pasos de la casa comercial y de la alerta, y respuestas para «¿no es ilegal compartir quién no paga?».
- **Errores atrapados durante la sesión:**
  - Un pie de foto decía «a mitad de pago», pero la venta llevaba 2 de 8 cuotas: se corrigió.
  - La prueba de arquitectura «SQL seguro» rechazó un fragmento interpolado. Se renombró a la convención de columnas fijas (`*_COLUMNS`); no hizo falta agregar una excepción.
- **Pruebas nuevas:** 12:
  - API: 8 (rutas, remitente, correo del negocio, avisos)
  - integración: 1
  - E2E: 3 pasos más
- **Total:** dominio 319, contratos 33, API 680, web 400, integración 180 y herramientas 16. E2E de 42 pasos sin fallas y sin problemas de consola ni de red (corrido en local).
- **Sin migración.**


## 2026-12-11 (segundo bloque): planilla de deducciones para empresas (B7)

- **Pedido de la persona:** «continúe con el resto que falta de implementación según el plan establecido, como senior y como full stack». Lo que faltaba del plan de 24 horas era el bloque B7, que antes se había dejado fuera por tiempo.
- **La IA hizo (ADR 0016, migración 0037):**
  1. **Código de empleado** en cada colaborador: opcional, único por negocio sin importar mayúsculas (en el caso de uso, con un mensaje claro, y en un índice único de la base).
  2. **Qué se descuenta**, en el dominio puro: en cada día de pago, todo lo pendiente de las cuotas vencidas ese día o antes, nunca cuotas futuras. Una propiedad de fast-check comprueba que, al cobrarlo con el reparto de siempre, esas cuotas quedan en cero y las demás no cambian.
  3. **Pantalla «Planilla»:** fecha de pago con atajos (hoy, 15 y fin de mes), totales por aplicar y ya aplicado, una línea por colaborador ordenada por código de empleado, y el **CSV para Recursos Humanos** con su fila de total y protección contra fórmulas.
  4. **«Aplicar planilla»:** un pago por crédito con el mismo caso de uso de siempre (recibo con QR, asiento en Bancos y bitácora), todo en **una sola transacción**.
     - Para eso, `RegisterPayment` se partió en `execute` y `registerWithin`, igual que la aprobación en la venta a plazos.
     - Aplicarla dos veces no cobra de nuevo: la llave es (negocio, día de pago, crédito) y cada crédito se bloquea antes de revisarlo. Una prueba de integración aplica la misma planilla dos veces a la vez.
     - No se aplica antes del día de pago.
  5. **Cláusula del contrato** «Deducción por planilla» (borrador para el abogado) cuando el negocio usa la planilla. Las firmas pasan a la página siguiente si ya no caben.
  6. **Módulo PAYROLL** (US$ 15 sugerido): encendido para empresas y apagado para los demás tipos de negocio. Ver la planilla es del dueño y del contador; aplicarla, solo del dueño.
  7. **Ejemplo:** `db:mercado` tiene una tercera parte, **Cooperativa Empleados Copán** (plan Básico), con seis colaboradores con código de empleado, la planilla de la quincena anterior aplicada y la siguiente lista para aplicar en vivo. Si las otras dos partes ya estaban, solo carga esta.
  8. **E2E de 43 pasos:** una empresa verificada registra un colaborador con su código, le da un crédito, abre la planilla, baja el CSV, la aplica y comprueba que aplicarla otra vez no cobra nada.
  9. **Presentación de 27 diapositivas:** una nueva con las capturas 67 y 68. Los números quedan en 1,661 pruebas, 43 pasos y 37 migraciones, con 8 módulos. En «Lo que falta», la planilla se reemplaza por lo que de verdad falta: conectarla con el sistema de nómina de la empresa.
- **Decisiones:**
  - La planilla es una forma de **registrar pagos**, no un motor aparte: el reparto, los recibos y los asientos son los de siempre.
  - Aplicarla la decide una persona. Se descartó cobrar solo por la noche, porque cobraría sin confirmar que Recursos Humanos sí descontó.
  - Si un pago de planilla se revierte, la deducción sigue anotada y aplicar otra vez esa fecha no lo vuelve a cobrar. Lo pendiente se cobra en la planilla siguiente o con un pago normal.
  - No se conecta con sistemas de nómina, no descuenta montos parciales ni revisa el tope legal de deducción del salario. Está escrito como limitación en la ADR.
- **Errores atrapados durante la sesión:**
  - El ejemplo de la cooperativa chocó con el límite del plan Prueba (3 créditos abiertos): se le asignó el plan Básico.
  - Leer el colaborador sembrado en una prueba fallaba al descifrar un DNI hecho con bytes al azar. La planilla lee solo nombre y código (`collaboratorsByIds`), sin descifrar nada.
  - El E2E buscaba el campo «DNI» y encontraba también la casilla del consentimiento que lo menciona; se buscó por la etiqueta exacta.
  - Los atajos de fecha repetían la misma fecha a fin de mes; se filtraron.
  - Un texto prometía que «si Recursos Humanos descontó menos» bastaba un pago normal, pero la planilla se aplica completa. Se corrigió el procedimiento (revertir ese pago y registrar lo real) y se agregó la prueba que lo comprueba.
  - Dos pruebas web ajenas a la planilla fallaron por tiempo, una en cada corrida, con la cobertura y la máquina cargada. Pasan solas y en la corrida siguiente; quedan anotadas como inestables.
- **Pruebas nuevas:** 33:
  - dominio: 6
  - API: 18 (una comprueba que un pago de planilla revertido no se vuelve a cobrar al aplicarla otra vez)
  - web: 5
  - integración: 4
  - E2E: 1 paso más
- **Total:** dominio 325, contratos 33, API 698, web 405, integración 184 y herramientas 16 (1,661). E2E de 43 pasos sin fallas y sin problemas de consola ni de red (corrido en local). Cobertura de líneas del proyecto: 93 %.
- **Migración nueva:** 0037 (aditiva; apaga el módulo de planilla en los negocios que no son empresa). La aplica la persona en Supabase **antes** de fusionar.

## 2026-12-11 (tercer bloque): puesta en producción de la planilla y arreglo de `db:mercado`

- **Qué pasó:** después de fusionar la planilla (PR #73), la persona corrió `db:mercado --yes` en producción **antes** de aplicar la migración 0037. Falló dos veces, y cada vez dejó cosas a medias:
  - La solicitud de Créditos El Roble quedó pendiente, porque su aprobación chocó con la restricción vieja de módulos.
  - La cooperativa quedó verificada pero sin colaboradores, porque la columna `employee_code` todavía no existía.
  - Después, con la migración ya aplicada, el comando dijo que todo «ya estaba cargado», porque solo buscaba si existía alguna solicitud.
  - Además, Financiera Occidente y La Esperanza se habían cargado el 5 de diciembre sin historial, y por eso el ranking público salía vacío.
- **Cómo se encontró:** la IA revisó producción por la API pública, sin iniciar sesión (precios en `null`, 4 negocios verificados, 13 pagos y 1 crédito pagado) y de ahí dedujo el estado.
- **La IA hizo:**
  1. **`db:mercado` ahora completa lo que quedó a medias**, sin repetir nada:
     - verifica una solicitud pendiente
     - reutiliza un negocio ya verificado (su dueño recibe una contraseña provisional nueva) y le da su historial si no tiene créditos
     - no vuelve a crear a quien ya pide crédito ni sus ofertas
     - una parte se considera completa solo si sus negocios están verificados y con créditos
  2. La lógica de «qué ya estaba» salió del comando a `src/demo/lo-que-ya-estaba.ts`, para poder probarla.
  3. **Prueba de integración** que reproduce el estado de producción y comprueba que no queda nada duplicado: 5 negocios, 1 solicitud pendiente, 6 deducciones de planilla, 3 solicitantes, 4 ofertas y el ranking con 4 negocios.
  4. Antes de pedir que se corriera en producción, la IA lo probó en una base local con una copia del estado de producción.
- **Decisiones:** no se usó `db:reiniciar` en producción: se niega a correr con más de un negocio, y borraría los datos de prueba de Crédito Inteligente. La alerta de incumplimiento se muestra en el video, grabado en local.
- **Precios:** quedaron puestos en producción con un SQL (planes: 0, 25, 59 y 139 dólares; núcleo 15 y módulos de 5 a 15). Es un cambio de datos de la plataforma, no de código.
- **Lección:** el orden de siempre manda: migración, luego fusionar, luego los comandos de datos. Si un comando de datos se corta, hay que poder completarlo, no solo repetirlo.
- **Pruebas nuevas:** 3 de integración (el total pasa de 184 a 187).

## 2026-12-11 (cuarto bloque): factura de la suscripción por módulo

- **Qué se pidió:** cerrar la diferencia entre lo que «Arma tu sistema» le muestra al negocio (núcleo más módulos) y lo que la factura mensual realmente cobraba (solo el precio del plan).
- **La IA hizo:**
  1. **Dominio:** `moduleSubscription` (núcleo primero, suma de módulos encendidos, rechaza precios negativos o con decimales y devuelve qué partes no tienen precio) con una propiedad de fast-check.
  2. **Migración 0038** (aditiva): modo de cobro por negocio (`PLAN` por omisión o `MODULES`) y el detalle de cada factura (`lines`, jsonb) con un `CHECK` que impide una factura por módulos sin detalle o una por plan con detalle.
  3. **API:** `PUT /platform/organizations/:id/billing-model` (solo plataforma, con bitácora del valor anterior y el nuevo); la emisión de facturas calcula por módulos, no emite si falta un precio y cuenta aparte esos negocios (`unpriced`); «Mi suscripción» devuelve el cobro mensual con su detalle. OpenAPI regenerado.
  4. **Web:** selector «Cómo se le cobra la suscripción» en el sistema del negocio, con vista previa del total según los precios públicos; detalle por línea en las facturas de la plataforma y en la suscripción del negocio; el resultado de emitir facturas avisa cuántos negocios por módulos tienen partes sin precio; frase propia en la bitácora.
  5. **Pruebas de integración** contra PostgreSQL real: modo de cobro y módulos encendidos, detalle que viaja intacto, los tres rechazos del `CHECK` y lectura de precios. Las pruebas de migraciones e inspección pasan de 37 a 38.
  6. **Documentos:** ADR 0017, `docs/security.md`, ADR 0013 (nota), guion de demostración y presentación (27 diapositivas, 1,681 pruebas, 38 migraciones; la factura por módulo sale de «Lo que falta»).
- **Decisiones:** todos los negocios siguen en `PLAN`: ninguna factura existente ni futura cambia hasta que la plataforma lo decida. No se prorratea y no hay descuentos por negocio (no se prometen). Una factura por módulos nunca se emite con un total incompleto.
- **Pruebas nuevas:** dominio 6, API 4, web 3, integración 4. Totales: dominio 331, contratos 33, API 702, web 408, integración 191 y herramientas 16 (1,681).
- **Migración nueva:** 0038. La aplica la persona en Supabase **antes** de fusionar, porque el código lee las columnas nuevas.

## 2026-12-11 (quinto bloque): existencias y costo de lo vendido

- **Qué se pidió:** terminar lo que el catálogo dejó dicho como limitación (ADR 0015): una casa comercial no debe vender lo que no tiene y debe saber cuánto gana.
- **La IA hizo:**
  1. **Dominio:** `availableUnits`, `stockAfter`, `grossMarginCents` y `summarizeMargin`, con una propiedad de fast-check (una secuencia de movimientos nunca deja las existencias negativas y la suma es exacta). El margen solo cuenta lo que tiene costo conocido.
  2. **Migración 0039** (aditiva): costo, control y existencias por artículo; costo fijo y descuento por venta entregada; `stock_movements` inmutable con `CHECK`s de coherencia (una entrada suma, una venta resta y nombra su crédito, un ajuste dice por qué, un crédito descuenta una vez).
  3. **API:** entradas y ajustes, historial y reporte de margen; el descuento al entregar es un solo `UPDATE` condicionado, y vender se rechaza (409) sin existencias disponibles. Si la bodega se vació antes de entregar, la entrega falla completa: el crédito sigue pendiente y no se asienta nada.
  4. **Web:** costo y control en el artículo, columna de existencias con «Sin existencias», ventana de entradas/ajustes con historial, tarjeta «Costo y ganancia de lo vendido» y la pantalla de vender que solo ofrece lo entregable.
  5. **Pruebas de integración** contra PostgreSQL real: guardar un artículo no pisa las existencias, tres entregas simultáneas de la última unidad (solo una pasa), historial inmutable, rechazos de los `CHECK` y el resumen de lo vendido.
  6. **E2E:** el paso de la casa comercial ahora agrega un artículo con costo y existencias, comprueba que sin mercadería no se vende, registra una entrada, entrega y verifica bodega en cero y ganancia de L 5,000.
  7. **Datos de ejemplo** con costo y existencias (el celular sin costo a propósito) y documentos: ADR 0018, nota en la ADR 0015, `docs/security.md`, guion, `pruebas.md` y presentación.
- **Decisiones:** es opcional por artículo, para no obligar un cambio de hábito. La venta pendiente **aparta** la unidad y la entrega la **descuenta** (si descontara al vender, un cliente que nunca firma vaciaría la bodega). No hay asiento contable de inventario ni compras a proveedores: el margen es un reporte, y así queda dicho en el ADR y en la pantalla.
- **Pruebas nuevas:** dominio 10, API 7, web 6, integración 6. Totales: dominio 341, contratos 33, API 709, web 414, integración 197 y herramientas 16 (1,710). E2E de 43 pasos sin fallas y sin problemas de consola ni de red.
- **Migración nueva:** 0039. La aplica la persona en Supabase **antes** de fusionar, porque el código lee las columnas nuevas.

## 2026-12-11 (sexto bloque): cierre de construcción

- **Qué se pidió:** cerrar todo lo que faltara de construir, para quedar solo con el video y el pitch.
- **La IA hizo:**
  1. **Revisión de una carrera real en las existencias:** dos ventas simultáneas de la última unidad podían apartarla las dos (la comprobación de «hay existencias» no bloqueaba la fila). Ahora, dentro de una transacción, leer un artículo bloquea su fila (`FOR UPDATE`), igual que ya se hacía con los créditos. Una prueba de integración con PostgreSQL real lo demuestra: **falla sin el bloqueo y pasa con él**. Otras dos pruebas cubren la entrega doble de una misma venta y un ajuste que resta frente a una entrega.
  2. **E2E de 44 pasos:** nuevo paso de la factura por módulos. La plataforma fija precios y plan, elige «por módulos» desde la pantalla y emite las facturas; la de la casa comercial sale con su detalle por línea, cambiar un precio después no reescribe una factura ya emitida y el negocio ve lo que paga en Configuración.
  3. **Página de planes:** ahora dice que la factura puede salir por plan o por módulos.
- **Pruebas nuevas:** 3 de integración. Totales: dominio 341, contratos 33, API 709, web 414, integración 200 y herramientas 16 (1,713). E2E de 44 pasos sin fallas ni problemas de consola o red.
- **Migraciones nuevas:** ninguna.


## 2026-12-11 (séptimo bloque): carga de volumen para el video

- **Qué se pidió:** una carga grande de datos inventados (clientes, préstamos, recibos, todo el funcionamiento) y varias cuentas con contraseñas conocidas, para grabar el video con un sistema que se vea en uso, sin etiquetas de «demo».
- **La IA hizo:**
  1. **Comando `db:volumen`** (`demo/volumen.ts` y `cli/carga-volumen.ts`): reutiliza los mismos casos de uso del sistema (no escribe nada directo), con un reloj que se mueve día por día y un azar con semilla fija, así que da lo mismo cada vez.
  2. **Crédito Inteligente:** 120 clientes con préstamos de varios métodos y frecuencias, cobros con recibo en su fecha, atrasos, mora, llamadas y promesas, prórrogas, dos carteras de cobradores, avisos de pago (aprobados, rechazado y por revisar), pedidos del portal, constancias y un retiro del dueño.
  3. **Comercial La Económica:** artículos con costo y existencias, 45 ventas a plazos (entregadas, cobradas y por entregar) y un artículo agotado por conteo de bodega.
  4. **Cooperativa Empleados Copán:** 28 colaboradores con código de empleado y las planillas de las quincenas pasadas aplicadas; las vencidas desde la última quedan para aplicar «hoy» en vivo.
  5. **Plataforma:** planes de los negocios y facturas de septiembre a diciembre (pagadas, una vencida y las de diciembre pendientes; una casa comercial pasa a cobro por módulos en noviembre).
- **Decisiones:** **solo corre contra una base local** (se niega si `DATABASE_URL` no apunta a 127.0.0.1 o localhost) y pide `--yes`; no repite una carga ya hecha. No inventa funciones que el sistema no tiene. Los accesos se escriben en un archivo local que no se sube a git.
- **Pruebas nuevas:** 2 de API (el cargador sobre servicios en memoria). Sin migraciones.

## 2026-12-11 (octavo bloque): video promocional y un error en el balance general

- **Qué se pidió:** un video promocional de un minuto para abrir el pitch de INNOVACODE, con voz, música y pantallas reales del sistema.
- **La IA hizo:**
  1. **Video** (fuera del repositorio): pantallas reales capturadas del sistema con datos de ejemplo, composición en HyperFrames, locución local con Kokoro, música y efectos propios, 1920×1080 en MP4.
  2. **Corrección encontrada al revisar las pantallas:** con un retiro del dueño, el balance general decía «no cuadra». La cuenta 3102 (retiros) es de patrimonio con saldo deudor, su saldo sale negativo y el reporte lo sumaba en vez de restarlo. Los asientos siempre estuvieron bien; solo fallaba la suma del reporte. Una prueba nueva **falla sin el arreglo y pasa con él**.
- **Pruebas nuevas:** 1 de API (712 en total en la API). Sin migraciones.
