# ADR 0013: Tipo de negocio, vocabulario, marca propia y módulos («Arma tu sistema»)

- **Estado:** aceptado (2026-12-10)
- **Decisores:** David (dueño técnico), con el análisis de la IA
- **Contexto de negocio:** feria InnovaCode del 12 de diciembre de 2026. El ingeniero dijo que el sistema se ve «enlatado» y de nicho: parece hecho solo para un prestamista. El plan de 24 horas (`docs/investigacion/PLAN-24H-PLATAFORMA-DE-CREDITO.md`, bloques B1 y B2) lo convierte en una plataforma de crédito para varios tipos de negocio.

## Contexto

El motor de cuotas, mora, recibos y contabilidad sirve igual para un prestamista, una casa comercial que vende a plazos o una empresa que presta a sus colaboradores. Lo que cambia entre ellos son las **palabras** («préstamo» o «venta a plazos», «cliente» o «colaborador»), la **marca** que ven sus clientes y las **partes** que usan. Un prestamista que trabaja solo no necesita «Equipo»; una casa comercial no necesita el mercado de solicitudes.

Hasta ahora todos los negocios tenían todas las funciones y se cobraba por plan (límite de préstamos y usuarios).

## Decisión

1. **Tipo de negocio** en `organizations.business_type`: `LENDER`, `COMMERCE` o `EMPLOYER` (migración 0034, con `CHECK`).
   - Es una columna aparte de `kind` (`LENDER` o `PLATFORM`), así que ninguna consulta que filtra por `kind = 'LENDER'` cambia.
   - Se elige al pedir acceso (`lender_applications.business_type`) y la plataforma lo puede cambiar.
2. **Vocabulario** en `packages/contracts/src/business.ts` (`VOCABULARY`, `vocabularyOf`). El menú y los títulos principales usan las palabras del tipo. **Los datos y el código no cambian**: es la misma tabla `loans` para todos.
3. **Marca propia:** nombre comercial (`organizations.display_name`), además del logo y el color de la ADR anterior. El panel, el portal y la entrada del cliente muestran el nombre del negocio. CrediSmart firma abajo: «Con tecnología de CrediSmart».
4. **Módulos** que se encienden o se apagan:
   - `TEAM`, `ACCOUNTING`, `PRESCREENING`, `MARKETPLACE`, `BRANDING` y `API`.
   - El **núcleo** siempre va: clientes, créditos, cobros con recibo, mora, tablero, portal y red de confianza.
   - Se guardan los **apagados** (`disabled_modules text[]`, vacío por defecto). Así, todo negocio que ya existe queda con todo encendido, sin migrar datos.
5. **Apagar un módulo quita permisos, no solo el menú.**
   - Los permisos efectivos de una persona son los de su rol **menos** los de los módulos apagados (`effectivePermissions` en `identity/domain/user.ts`). Se calculan en `AuthenticateSession` en cada solicitud.
   - La API responde **403** a lo apagado. Las claves de API dejan de funcionar si se apaga `API`.
   - Sin `TEAM`, los cobradores y contadores del negocio no tienen permisos.
   - Sin `BRANDING`, no se muestran el nombre comercial, el logo ni el color.
   - **Los datos nunca se borran:** al volver a encender, todo está ahí.
6. **Precios por módulo** en `module_prices`, en centavos de dólar. Sin precio, el módulo sale como «a confirmar».
   - Los fija la plataforma.
   - El público los ve en «Arma tu sistema» (`/planes`) y el negocio en «Mi sistema», con el total al mes.
   - El negocio **pide** un módulo con un botón. La plataforma recibe un aviso y lo enciende una persona.
7. Todo cambio queda en la bitácora (`MODULE_REQUESTED`, `LENDER_MODULES_CHANGED`, `LENDER_BUSINESS_TYPE_CHANGED`, `MODULE_PRICE_CHANGED`, `BUSINESS_NAME_CHANGED`).

## Consecuencias

- **A favor:**
  - El mismo producto se presenta a tres tipos de negocio sin duplicar código.
  - El precio refleja lo que se usa.
  - Apagar un módulo es una regla del servidor, no un menú escondido, y lo cubren pruebas (`business-profile.test.ts`, `effective-permissions.test.ts`).
- **En contra y línea de corte:**
  - Las facturas mensuales salían por plan en esta decisión; la ADR 0017 agrega el cobro por módulos (núcleo más lo encendido) como modo que elige la plataforma por negocio.
  - El remitente del correo se completó el 2026-12-11:
    - A la **clientela** de un negocio se le escribe en su nombre: «Muebles Paz (vía CrediSmart)», con su nombre arriba y «Con tecnología de CrediSmart» al pie. Sin el módulo de marca propia se usa su nombre legal.
    - Al personal, a quien pide crédito en el mercado y a la plataforma les sigue escribiendo CrediSmart, que es con quien tratan. Así, una factura de la suscripción nunca sale a nombre del negocio.
    - La dirección no cambia: Brevo solo envía desde remitentes verificados.
    - El nombre se limpia (sin saltos de línea, comillas ni `<>`, hasta 60 caracteres), para que nadie pueda alterar el encabezado «De:».
  - El vocabulario cubre el menú y los títulos principales, no cada frase del sistema.
- **Migración 0034:** aditiva y con valores por defecto. Se aplica en producción **antes** de fusionar, como las demás.
