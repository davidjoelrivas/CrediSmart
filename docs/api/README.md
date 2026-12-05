# Documentación de la API

[`openapi.json`](openapi.json) describe **todas** las rutas de la API de CrediSmart en formato OpenAPI 3.1: para qué sirve cada una, si es pública o qué permiso exige, qué datos recibe y qué errores puede responder.

## Cómo se mantiene al día (sin hacerlo a mano)

- Los **métodos, rutas y permisos** salen del servidor mismo: cada ruta registrada se anota al arrancar, y el permiso lo pone la misma función que lo verifica (`authorize`).
- Los **datos de entrada** salen de los mismos esquemas (Zod) que validan cada petición.
- La **descripción** de cada ruta vive en `apps/api/src/http/openapi-catalog.ts`.
- Una prueba falla si hay una ruta sin documentar, una documentada que ya no existe, una ruta **sin sesión que no esté declarada pública** (protección olvidada por error) o si este archivo quedó desactualizado.

Para regenerar el archivo después de cambiar rutas:

```powershell
node "$env:APPDATA\npm\node_modules\pnpm\bin\pnpm.mjs" --filter @app/api api:docs
```

## Cómo verla

- **En vivo:** el servidor la sirve en `/api/v1/openapi.json` (por ejemplo, `https://credismart-98y5.onrender.com/api/v1/openapi.json`).
- **Con un visor:** abre <https://editor.swagger.io>, menú **File → Import file** y elige `docs/api/openapi.json`. O en VS Code, con una extensión de OpenAPI, abre el archivo.

## Lo básico para usarla

- La sesión viaja en una cookie HttpOnly (`cs_session`) que entrega `POST /api/v1/auth/login`.
- El dinero va en **centavos enteros** y las tasas en **puntos básicos** (500 = 5 %).
- Las listas aceptan `limit` (25 por omisión, hasta 100) y `offset`, y responden con `page: { total, limit, offset }`.
- Los errores siempre tienen la forma `{ "error": { "code", "message" } }`, con el mensaje en español para mostrar a la persona.
