# ADR 0014: Solicitud detallada, a quién le llega y cuánto cuesta un crédito según ofertas reales

- **Estado:** aceptado (2026-12-10)
- **Decisores:** David (dueño técnico), con el análisis de la IA
- **Contexto de negocio:** feria InnovaCode del 12 de diciembre de 2026, bloques B5 y B8 del plan de 24 horas (`docs/investigacion/PLAN-24H-PLATAFORMA-DE-CREDITO.md`). Después de la ADR 0013 hay casas comerciales en la plataforma, pero el mercado solo sabía de dinero. Además, la solicitud tenía tres datos (monto, plazo y zona), y el negocio no tenía con qué armar una oferta sensata.

## Contexto

- Quien pide un crédito no sabe cuánto le va a costar hasta que le ofrecen. La portada no le daba ninguna referencia.
- Un prestamista que recibe «L 15,000 en 6 cuotas» no sabe para qué es el dinero, si la persona tiene ingresos ni si tiene otras deudas.
- Una casa comercial no presta dinero: vende un artículo a plazos. Si le llegan solicitudes de dinero, el aviso es ruido.
- Pedir el sueldo exacto o datos sensibles en un formulario público es mala práctica y asusta a la persona.

## Decisión

1. **Dos clases de solicitud** (`credit_requests.kind`, migración 0035):
   - `MONEY` (dinero) y `ITEM` (un artículo a plazos, con `item_description` obligatoria).
   - Un `CHECK` exige que la descripción exista si y solo si es `ITEM`.
   - Las solicitudes viejas quedan como `MONEY` (valor por defecto); no se migra nada.
2. **A quién le llega** (`audienceOf` y `kindServedBy` en `marketplace/domain/credit-request.ts`):
   - `MONEY` va a negocios `LENDER`, `ITEM` va a `COMMERCE` y `EMPLOYER` no atiende el mercado.
   - Se respeta al avisar, al listar y al ofertar. Ofertar sobre una solicitud de otra clase responde 404, igual que si no existiera.
   - Un negocio con el módulo `MARKETPLACE` apagado no recibe el aviso.
3. **Perfil por rangos** (`credit_requests.profile`, `jsonb`, validado con Zod `applicantProfile`):
   - para qué es, cómo obtiene sus ingresos y desde cuándo, ingreso por **rango**, si tiene otras deudas (y cuánto paga, opcional), dependientes y si puede presentar fiador
   - nunca el sueldo exacto, el empleador ni nada que identifique
   - al leer, un perfil que no cumple el esquema se trata como ausente (no rompe la pantalla)
4. **Asistente de 4 pasos** en la web: qué necesita, para qué, su situación y su zona. Cada paso valida antes de seguir (`stepProblem`), y lo que escribió en la portada se recupera (borrador en `sessionStorage`, nunca en el servidor).
5. **«Le falta»:** el negocio ve qué le falta a la solicitud (identidad sin verificar, sin constancia de pagos, sin datos de su situación, sin fiador). **Orienta, no decide:** ninguna respuesta aprueba ni rechaza a nadie, ni ordena la lista.
6. **Costo según ofertas reales** (`GET /api/v1/public/market-cost`, público, 60 por minuto):
   - Toma las condiciones (tasa, periodo y método) de las ofertas no retiradas de los últimos 180 días (máximo 200), de la misma clase y del departamento.
   - Si en el departamento hay menos de 3, usa todo el país. Si aun así hay menos de 3 (`MIN_OFFERS_FOR_ESTIMATE`), **no estima** y lo dice.
   - Aplica esas condiciones al monto, cuotas y frecuencia de la persona **con el mismo motor de cuotas y TEA** del sistema, y devuelve mínimo, mediana y máximo del total, la cuota y la TEA.
   - Solo devuelve números agregados: ni negocios, ni ofertas sueltas, ni personas.
7. **Compartir por WhatsApp:** la persona comparte su solicitud y el negocio comparte su enlace propio (`/l/:slug`), con mensajes ya escritos.
8. **Mercado de ejemplo en dos partes** (`db:mercado`): la base de siempre y una **ampliación** (un prestamista y una casa comercial más, una persona que pide una refrigeradora y otra que pide dinero). El comando carga solo la parte que falte. Con las dos partes hay 3 ofertas reales de dinero en Copán y la calculadora muestra rangos.

## Consecuencias

- **A favor:**
  - La portada responde la primera pregunta de quien pide un crédito («¿cuánto me costaría?») con datos del propio mercado, no con una tasa inventada.
  - Los negocios reciben solo lo que atienden y con contexto para ofertar.
  - La regla de a quién le llega vive en el dominio y la cubren pruebas de API, de integración y del ejemplo.
- **En contra y línea de corte:**
  - La estimación es una referencia, no una oferta. Con pocas ofertas no hay estimación, y para artículos casi siempre será así al principio.
  - Elegir una oferta de una casa comercial crea el pedido en su negocio como cualquier otro. El **catálogo** de artículos y la entrega con su propio asiento contable (venta a plazos) no se hicieron: siguen en el plan como B6.
  - El motor acepta tasa 0 con interés fijo o sobre saldo (TEA 0). «Solo interés» al 0 % se rechaza con un motivo claro, porque daría cuotas de L 0. Las **ofertas** del mercado siguen exigiendo tasa mayor que 0 (`ck_credit_offers_rate`).
- **Migración 0035:** aditiva y con valores por defecto. Se aplica en producción **antes** de fusionar, como las demás.
