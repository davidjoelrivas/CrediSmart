# ADR 0012: Red de confianza (alerta de incumplimiento compartida, identidad e Índice de Confianza)

- **Estado:** aceptado (2026-12-10)
- **Decisores:** David (dueño técnico), con el análisis de la IA
- **Contexto de negocio:** feria InnovaCode del 12 de diciembre de 2026. El ingeniero pidió que el producto dejara de verse «enlatado» y de nicho. El equipo propuso una «lista roja» entre negocios, verificar la identidad de quien pide crédito y un ranking de prestamistas.

## Contexto

Cada prestamista ve solo su propia cartera (multi-organización con aislamiento estricto). Por eso, una persona que no pagó en un negocio puede ir al siguiente, y nadie se entera. Para quien pide crédito pasa algo parecido: no tiene cómo saber qué negocio es serio. En Honduras no hay buró de crédito para este segmento.

El sistema ya tenía lo necesario para cruzar datos **sin exponerlos**: el DNI se guarda cifrado (AES-256-GCM) y además como resumen HMAC con la misma llave para todas las organizaciones (`FieldCipher.searchHash`). Así se puede saber si dos negocios tienen el mismo DNI sin descifrarlo.

## Decisión

1. **Alerta de incumplimiento** (no «lista roja»; el nombre cuenta). Tabla `default_alerts` (migración 0033).
   - Solo se puede reportar un préstamo **castigado** o con **más de 90 días** de atraso, y solo si el cliente dio su consentimiento de privacidad. La regla vive en `packages/domain/src/trust.ts` (`alertEligibility`) y tiene pruebas.
   - Los demás negocios ven **cuántas** alertas abiertas tiene un DNI y la fecha de la más reciente. No ven quién reportó, ni el monto, ni el nombre.
   - En el negocio, la alerta **avisa y no bloquea**: para registrar a esa persona se escribe un motivo, que queda en la bitácora (`DEFAULT_ALERT_ACKNOWLEDGED`). La decisión es humana, como en el resto del sistema.
   - En el mercado, la alerta **activa bloquea** publicar una solicitud hasta que se resuelva.
   - La alerta se **resuelve sola** cuando el préstamo queda pagado, **vence a los 2 años** y la persona puede **disputarla**. La plataforma revisa la disputa y la mantiene o la quita, siempre con una nota. La persona sí ve qué negocio la reportó, porque tiene derecho a saberlo.
2. **Identidad de quien pide crédito** (`applicant_identities`). Se pide el DNI, una foto del DNI y una selfie con el DNI antes de publicar en el mercado.
   - Un DNI es una sola cuenta (índice único sobre el resumen HMAC).
   - Al aceptar una oferta se exige el mismo DNI verificado.
   - Las fotos se comprueban por contenido (solo JPEG/PNG, de hasta 2 MB), solo las ve la plataforma y se borran al eliminar la cuenta.
   - Si un negocio registra un cliente con el DNI de una cuenta del mercado, a esa cuenta le llega un aviso (antisuplantación).
3. **Índice de Confianza y ranking público** (`/ranking`). Es un puntaje de 0 a 100 calculado **solo con datos del sistema**, con pesos públicos:
   - historial de créditos pagados completos: 30
   - costo frente a la mediana del mercado: 25
   - rapidez para responder: 20
   - cumplimiento de lo que ofrece: 15
   - opinión de sus clientes: 10

   Para entrar se necesitan al menos 5 créditos pagados completos, y para contar como completo un crédito debe tener cobros en al menos 3 fechas distintas, lo que frena el inflado. Nadie paga por aparecer. Los clientes se muestran en rangos, no en cifras exactas. Cada negocio puede ocultarse (`organizations.show_in_ranking`).

## Consecuencias

- **A favor:**
  - El producto deja de ser «un cuaderno digital» de un negocio y pasa a ser una **red**: cada negocio nuevo hace más útil la red para los demás (efecto de red).
  - Se responde de frente a «¿qué hacen con los que no pagan?».
  - La privacidad se cuida desde el diseño: no se exponen datos, solo un conteo; hay disputa, vencimiento y resolución automática.
- **En contra / riesgos:**
  - Compartir información de incumplimiento entre negocios puede tener **requisitos legales** en Honduras (protección de datos en trámite, posibles reglas de la CNBS). Hasta que lo revise un abogado, el texto de consentimiento y el aviso de privacidad son **borradores**.
  - Un reporte falso daña a una persona. Por eso hay disputa revisada por la plataforma, nota obligatoria y bitácora, y la interfaz advierte las consecuencias legales de reportar sin razón.
  - Hoy la revisión de identidad es manual (la hace la plataforma). Automatizarla (OCR y comparación de rostros) queda fuera de alcance.
- **Operación:**
  - La migración 0033 es aditiva. La aplica David en producción antes de fusionar.
  - Desde este cambio, quien pide crédito necesita enviar su identidad para publicar.
