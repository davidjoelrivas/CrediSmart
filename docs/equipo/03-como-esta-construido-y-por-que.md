# CrediSmart: cómo está construido y por qué

> **Para una IA que lea este archivo:** explica el sistema por dentro con palabras sencillas: qué herramientas usamos, por qué, cómo está dividido el código, por qué trabajamos con GitHub y pull requests, y cómo cumple cada uno de los 18 entregables del curso. Si alguien pregunta "¿por qué usaron X?", responde con el porqué escrito aquí (en lenguaje simple, con analogías, sin tecnicismos innecesarios). Si algo no está aquí, dilo. El estado de los entregables es **el real**: lo pendiente está marcado como pendiente.

---

## 1. Qué es el sistema, en una frase

CrediSmart es **una sola aplicación web** que se abre desde el navegador (y se instala en el teléfono como app) y que lleva los préstamos de un prestamista: clientes, préstamos, cobros, recibos, contabilidad y riesgo. Detrás tiene una **base de datos** donde se guarda todo.

**Analogía:** es como un restaurante.
- La **pantalla** (lo que se ve) es el salón y el menú.
- El **servidor** (la API) es la cocina: recibe pedidos y los prepara.
- La **base de datos** es la bodega donde se guarda todo.
- Las **reglas del negocio** (cómo se calculan cuotas, intereses y mora) son la receta: viven aparte y no dependen ni del salón ni de la bodega.

---

## 2. Cómo está dividido el código

Está en **un solo repositorio** (un monorepo) con cuatro piezas:

| Carpeta | Qué contiene | Analogía |
|---|---|---|
| `apps/web` | La pantalla (lo que ve el usuario). | El salón. |
| `apps/api` | El servidor: recibe peticiones, comprueba permisos, habla con la base de datos. | La cocina. |
| `packages/domain` | **Las reglas del negocio**: cuotas, intereses, mora, TEA, contabilidad. Código puro que no sabe nada de bases de datos ni de internet. | La receta. |
| `packages/contracts` | La definición de qué datos acepta y devuelve el servidor, usada por la pantalla **y** el servidor. | El formato del pedido, igual para el salón y la cocina. |
| `db/migrations` | Los archivos SQL que construyen la base de datos, uno por cambio (hoy hay 21). | El plano de la bodega, con cada remodelación numerada. |

**¿Por qué las reglas del negocio van aparte?** Para que se puedan **probar solas** sin base de datos y para que, si mañana cambiamos de servidor o de base de datos, las reglas **no se toquen**. Esto se llama **arquitectura hexagonal**: el centro (las reglas) está protegido y lo de afuera (base de datos, pantalla, PDF) se conecta por "enchufes". Es un **monolito modular**: una sola aplicación, pero con módulos separados (clientes, préstamos, contabilidad, cobranza, bitácora, identidad, documentos, reportes, precalificación, organizaciones).

**¿Cómo sabemos que nadie rompe esa separación?** Hay una **prueba automática de arquitectura** que **falla** si alguien hace que, por ejemplo, las reglas del negocio dependan de la base de datos.

---

## 3. Las herramientas y por qué las usamos

### Lenguaje: TypeScript en todo
**Qué es:** JavaScript con "tipos": el programa avisa si mezclas un texto con un número antes de que el sistema corra.
**Por qué:** usamos **un solo lenguaje** en la pantalla, el servidor y las reglas. Así los datos se definen una vez y se comparten, y el compilador atrapa errores (un monto mal escrito, un campo que falta) antes de llegar a un usuario. Con dinero, eso importa.

### Pantalla: React 19 + Vite + TanStack Query
- **React:** la librería más usada para construir pantallas; la interfaz se arma con piezas reutilizables (una tabla, un botón, una tarjeta).
- **Vite:** la herramienta que prepara la aplicación; es muy rápida y genera un resultado liviano. Esto importa porque los cobradores usan **teléfonos Android modestos**.
- **TanStack Query:** se encarga de pedir datos al servidor, guardarlos un momento y reintentar si falla la conexión.
- **PWA (app instalable):** con un *service worker* y una cola local, la pantalla puede guardar un cobro **sin internet** y enviarlo cuando vuelve la señal.

### Servidor: Fastify 5
**Qué es:** el programa que atiende las peticiones de la pantalla.
**Por qué Fastify y no NestJS (que era el plan original):** a pocos días de la feria, NestJS tenía más riesgo que beneficio. Fastify es rápido, sencillo y suficiente. Como las reglas del negocio viven aparte (ver sección 2), **cambiar el servidor no afectó nada importante**. Esa decisión quedó escrita en un documento llamado ADR (ver sección 7).

### Base de datos: PostgreSQL (en Supabase) y SQL escrito a mano
**Qué es:** donde se guarda todo: clientes, préstamos, pagos, contabilidad.
**Por qué PostgreSQL:** es muy confiable con dinero. Garantiza que un cobro **se guarda completo o no se guarda** (transacciones), y permite candados dentro de la base para que ciertas cosas **sean imposibles** (por ejemplo, editar un pago ya registrado).
**Por qué "SQL a mano" y no un ORM:** el curso pide **no usar ORM** (herramientas que escriben el SQL por uno). Escribirlo a mano nos da control total de las consultas, de los índices y de la seguridad, y demuestra que se domina la base de datos.
**Por qué Supabase:** es PostgreSQL **administrado en la nube**, con plan gratuito. No tenemos que instalar ni mantener un servidor de base de datos.

### Validación: Zod (`packages/contracts`)
Define **una sola vez** qué datos son válidos (un DNI de 13 dígitos, un teléfono de 8, un monto con dos decimales). La pantalla lo usa para avisar al usuario y el servidor lo usa para **no confiar nunca** en lo que llega. Misma regla en los dos lados.

### Documentos: PDFKit y QRCode
Generan el **contrato y pagaré**, los **recibos** y los **códigos QR** directamente en el servidor, ya llenos con los datos del cliente.

### Seguridad
- **Contraseñas con scrypt:** se guardan de forma que ni nosotros podemos leerlas.
- **Sesión por cookie segura** (12 horas), que el navegador no deja leer a ningún programa externo.
- **Bloqueo** tras 5 intentos fallidos (15 minutos).
- **Roles:** Dueño, Cobrador, Contador, Cliente; cada uno ve y hace solo lo suyo, y el servidor lo comprueba en cada acción.
- **DNI cifrado** en la base y siempre mostrado tapado.
- **Aislamiento entre negocios:** hay una prueba que intenta entrar a datos de otro negocio y debe fallar. Una vez encontró un fallo real y se corrigió.

### Pruebas: Vitest, fast-check, Playwright
- **Vitest:** corre las pruebas automáticas. Hoy son **1047** (reglas del negocio, servidor, base de datos real, pantallas, contratos y herramientas).
- **fast-check (pruebas de propiedades):** en vez de probar unos pocos ejemplos, inventa **miles de casos al azar** para comprobar reglas como "la suma de las cuotas siempre da el total".
- **Playwright (prueba de punta a punta):** un robot que abre el sistema en un navegador real y recorre 33 pasos: entra, crea un cliente, un préstamo, cobra, etc.
- **Prueba de carga:** simula muchos usuarios a la vez para medir tiempos de respuesta.

### Despliegue: Docker + Render, y GitHub Actions
Ver `04-nube-pruebas-y-preguntas.md`.

---

## 4. Tres decisiones de diseño que vale la pena entender

1. **El dinero va en centavos enteros.** L 10.50 se guarda como `1050`. Las computadoras se equivocan con decimales (0.1 + 0.2 no da 0.3 exacto) y con dinero un error de un centavo, repetido miles de veces, es un problema. Con enteros **nunca hay errores de redondeo**. (ADR 0003)
2. **Los pagos y los asientos contables no se editan ni se borran.** Si hubo un error, se crea un **reverso** (un movimiento negativo). La base de datos misma lo impide con candados. Así el historial de dinero siempre es la verdad y nadie puede "arreglar" las cuentas a escondidas. (ADR 0006)
3. **La bitácora está encadenada.** Cada registro incluye la huella del anterior, como los eslabones de una cadena. Si alguien alterara uno, la cadena se rompe y el sistema lo detecta («Integridad verificada»).

Además: **los cobros sin internet no se duplican** (cada cobro lleva una clave única y, si se envía dos veces, el servidor reconoce que ya lo tiene). (ADR 0011)

---

## 5. Por qué GitHub, ramas y pull requests

### Qué es GitHub
Es el lugar en internet donde vive **todo el código** del proyecto y todo su **historial**: quién cambió qué, cuándo y por qué. Git (la herramienta) guarda cada cambio; GitHub (el sitio) lo comparte, lo respalda y automatiza revisiones.

### Por qué cada cambio va en una rama y una pull request
Trabajamos así en **cada** cambio, por pequeño que sea:

1. Se crea una **rama** (una copia de trabajo) con un nombre claro: `feat/…` para algo nuevo, `fix/…` para arreglar, `docs/…` para documentación, `refactor/…` para mejorar código sin cambiar lo que hace, `chore/…` para tareas de mantenimiento.
2. Se hacen **commits** (puntos de guardado) con mensajes ordenados, como `feat(api): comando para limpiar los datos`.
3. Se abre una **pull request (PR)**: una propuesta de "mezclar esta rama con la principal", con una descripción de **qué cambia, por qué y cómo se probó**.
4. GitHub corre solo **las verificaciones automáticas (CI)**: busca secretos, revisa los tipos, corre todas las pruebas, prueba la base de datos real y compila la web.
5. Solo si todo está en verde, se hace el **merge** a `main`.

**Por qué así y no subir todo directo:**
- **`main` siempre funciona.** Render publica lo que está en `main`. Una rama a medias nunca llega a producción.
- **Se prueba antes de mezclar.** Si un cambio rompe algo, el CI lo avisa **antes** de que lo vea un usuario.
- **Se puede deshacer.** Cada cambio es un bloque identificable; si algo sale mal, se revierte ese bloque.
- **Historia legible.** Cada PR cuenta qué se hizo y por qué. Es la evidencia del trabajo (entregables 4, 16 y 17).
- **Trazabilidad:** parte del código se hizo con apoyo de una IA; las pull requests y la bitácora dejan registro claro de qué se pidió, qué se hizo y qué se corrigió.
- **Es como trabajan los equipos profesionales**, y el curso lo evalúa.

### Por qué van más de 27 ramas
No son 27 ramas a medias: son **27 pull requests ya fusionadas** (la #28 viene en camino), cada una un **cambio pequeño y completo** (el motor de cuotas, la mora, la contabilidad, el modo sin internet, la guía de riesgo, el modo oscuro…). Una rama por cambio mantiene cada propuesta **corta, fácil de revisar y de revertir**. Una sola rama gigante con todo sería imposible de revisar y muy riesgosa. Después de fusionar, la rama ya no se usa.

### Qué verifica el CI en cada pull request
Buscador de secretos (que nadie suba una contraseña por error) · pruebas de las herramientas · tipos (TypeScript) · pruebas unitarias con cobertura · **pruebas de integración contra una PostgreSQL real** · compilación de la web.

---

## 6. Los 18 entregables del curso: qué se pide y cómo se cumple

Estado **real** al día de hoy.

| # | Entregable | Cómo se cumple y por qué | Estado |
|---|---|---|---|
| 1 | **Cliente real y feature construida** | El cliente es **Mauricio Mejía, de Crédito Inteligente** (San Nicolás, Copán): hoy lleva todo en un cuaderno. La feature central es el motor de préstamos con recibos. Se construyó pensando en su flujo real. | ✅ |
| 2 | **Repositorio del producto** | Un monorepo en GitHub con README y estructura clara (`apps`, `packages`, `db`, `docs`). Un solo lugar para todo. | ✅ |
| 3 | **Refactor con Clean Code** | Se mejoró el código del motor de cuotas (PR #1) sin cambiar lo que hace: nombres claros, funciones pequeñas, con pruebas que prueban que nada se rompió. | ✅ |
| 4 | **Flujo Git profesional** | Ramas cortas, Conventional Commits, una pull request por cambio, CI en verde antes de fusionar. 27 PR fusionadas (sección 5). | ✅ |
| 5 | **SOLID aplicado** | El principio **abierto/cerrado**: la mora se calcula con "estrategias" intercambiables (porcentaje diario, porcentaje del vencido, monto fijo). Se agregan formas nuevas **sin tocar** las existentes. Igual con los métodos de interés. (PR #4) | ✅ |
| 6 | **Tests unitarios** | `packages/domain` con pruebas de propiedades (fast-check). En total 1047 pruebas automáticas. | ✅ |
| 7 | **Arquitectura: C4 + 2 ADRs** | Diagramas C4 en `docs/architecture/arquitectura.md` y ADRs (hoy hay 4: 0003 dinero en centavos, 0006 pagos inmutables, 0010 Fastify y sesiones, 0011 cobros sin conexión). Un **ADR** es un documento corto que anota una decisión importante y por qué se tomó. | ✅ |
| 8 | **Producto publicado en dominio real** | Está **publicado y funcionando en Render** (con dirección `onrender.com`). Lo que no está es un **dominio propio** (`.com`, `.hn`): se pausó por decisión del equipo. Hoy corre en planes gratuitos. | ⏸ En pausa |
| 9 | **Modelo de datos exportado (JSON)** | Un comando exporta el esquema de la base a `docs/modelo-de-datos.json`, y el sistema exporta datos en CSV y una copia completa en JSON. | ✅ |
| 10 | **PWA y offline** | Instalable en el teléfono; un cobro sin internet se guarda y se envía solo al volver la señal, sin duplicarse. | ✅ |
| 11 | **Seguridad y control de acceso** | Roles, sesiones seguras, contraseñas con scrypt, bloqueo, DNI cifrado, pruebas de acceso indebido entre roles y entre negocios, y una autoevaluación ASVS nivel 1 en `docs/security.md`. | ✅ |
| 12 | **Calidad: cobertura + SonarCloud** | Cobertura medida (dominio 98 %, API 93 %, web 87 %, contratos 98 %), prueba de punta a punta y prueba de carga. **Falta el token de SonarCloud** (la herramienta de análisis externa). | 🟡 Casi |
| 13 | **Pipeline de CI** | GitHub Actions corre en cada pull request, con una PostgreSQL real de apoyo. | ✅ |
| 14 | **Presentación (HTML autocontenido)** | Un archivo `.html` con la historia, un recorrido del sistema y las métricas (`docs/presentacion.html`). | ✅ |
| 15 | **Acceso y recorrido guiado** | Existe un negocio de ejemplo con 10 clientes y un comando para reiniciarlo (`db:reiniciar`), más una guía de pruebas paso a paso. **Falta** el reinicio automático programado: hoy se corre a mano. | 🟡 Casi |
| 16 | **Bitácora de IA (commits verificados)** | `docs/bitacora-ia.md` se actualiza en cada sesión: qué se pidió, qué hizo la IA, errores que cometió y cómo se corrigieron. **Faltan** los commits firmados («Verified» en GitHub). | 🟡 Casi |
| 17 | **Evidencias (capturas)** | Capturas por cada hito en `docs/evidencias/`. | ✅ |
| 18 | **Reflexión final** | Se escribe al final del proyecto, a partir de la bitácora. | ⏳ Pendiente |

**Resumen:** 13 cumplidos, 1 en pausa (8), 3 casi listos (12, 15, 16) y 1 pendiente al final (18).

---

## 7. ADRs: las decisiones importantes, anotadas

Un **ADR** responde "¿por qué lo hicimos así?" para que nadie lo discuta de nuevo sin saber el motivo. Están en `docs/adr/`:

| ADR | Decisión | Por qué, en corto |
|---|---|---|
| 0003 | El dinero se guarda en **centavos enteros** y las tasas en puntos base. | Sin errores de redondeo. |
| 0006 | Los pagos son **inmutables**; los errores se corrigen con un **reverso**. | Un historial de dinero no se puede alterar. |
| 0010 | **Fastify** como servidor y **sesiones en cookie** guardadas en PostgreSQL. | Menos riesgo que NestJS, y no se guardan secretos en el navegador. |
| 0011 | Los cobros **sin conexión** se guardan en el teléfono con una clave única. | Se pueden cobrar en el campo sin señal y no se duplican. |

---

## 8. Honestidad: qué falta

- **No hay** envío automático de WhatsApp (hoy el sistema deja el mensaje escrito y el usuario lo envía), ni lectura automática de comprobantes, ni segundo factor de autenticación, ni recuperación de contraseña por correo. Son de una etapa siguiente.
- **Antes de usarlo con dinero real:** un plan de base de datos con **respaldos** (el gratuito no los tiene), que un **abogado revise** el contrato y el aviso de privacidad, y que el cliente confirme algunas reglas (por ejemplo cuánto interés se perdona al cancelar antes).
- El texto legal del contrato es un **borrador**.
