# Muestras para probar el sistema

## Comprobantes de muestra (`comprobantes/`)

Ocho imágenes de comprobantes **inventados** (bancos, nombres y números ficticios) para probar el **lector de comprobantes**
(Reportar un pago → «Leer el comprobante») sin usar los de una persona real. Cada una tiene un estilo distinto: pantalla de
aplicación bancaria, boleta de depósito, fecha escrita con letras, billetera móvil, ticket de cajero, foto torcida con ruido (JPG),
letra gris de poco contraste y un monto grande con los miles separados por un espacio.

`esperado.json` dice qué monto, fecha y referencia debe sugerir el lector en cada una.

| Qué quieres hacer | Cómo |
|---|---|
| Probarlas a mano | Entra al portal de un cliente con préstamo, «Reportar un pago», sube una imagen y toca «Leer el comprobante». Compara con `esperado.json`. |
| Medir cuánto acierta el lector | `node scripts/comprobantes-de-muestra.mjs --leer` (tarda cerca de un minuto; necesita la carpeta `apps/web/public/ocr`, que crean `pnpm --filter @app/web dev` y `build`). Con `VER_TEXTO=1` muestra también lo que leyó Tesseract. |
| Volver a generarlas | `node scripts/comprobantes-de-muestra.mjs` (necesita Edge o Chrome instalado). |

Resultado al 7 de diciembre de 2026: **24 de 24** datos acertados (8 comprobantes × monto, fecha y referencia). Estas son imágenes
limpias hechas por computadora: una foto real de un teléfono, borrosa o con sombra, se lee peor. Por eso el lector **solo sugiere**
y la persona confirma antes de usar los datos.
