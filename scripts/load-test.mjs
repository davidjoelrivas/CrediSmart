/**
 * Prueba de carga sencilla, sin dependencias: varios "usuarios" a la vez piden pantallas del sistema durante unos segundos
 * y se mide cuánto tardan (mediana, p95, p99), cuántas respuestas por segundo salen y cuántas fallan.
 *
 * Uso (con el servidor corriendo):
 *   LOAD_PASSWORD=... node scripts/load-test.mjs --url http://localhost:3200 --seconds 20 --concurrency 20
 *
 * Opciones (también como variables LOAD_*):
 *   --url          dirección del sistema            (LOAD_URL, por defecto http://localhost:3200)
 *   --user         usuario con permisos de lectura  (LOAD_USER, por defecto admin@credismart.app)
 *   --password     su contraseña                    (LOAD_PASSWORD, obligatoria)
 *   --seconds      duración                         (por defecto 15)
 *   --concurrency  usuarios simultáneos             (por defecto 10)
 *   --max-p95      falla si el p95 pasa de estos ms (por defecto 1500)
 *   --max-errors   falla si el % de errores pasa de esto (por defecto 1)
 *
 * IMPORTANTE: el sistema limita cuántas solicitudes por minuto acepta cada dirección (para protegerse). Para medir la capacidad real,
 * arranca el servidor de pruebas con GLOBAL_RATE_LIMIT alto (por ejemplo 100000); contra producción verás respuestas 429, que cuentan como "limitadas",
 * no como errores. Solo lee datos: no crea ni cambia nada.
 */
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    url: { type: "string" },
    user: { type: "string" },
    password: { type: "string" },
    seconds: { type: "string" },
    concurrency: { type: "string" },
    "max-p95": { type: "string" },
    "max-errors": { type: "string" },
  },
});

const base = (values.url ?? process.env.LOAD_URL ?? "http://localhost:3200").replace(/\/+$/, "");
const user = values.user ?? process.env.LOAD_USER ?? "admin@credismart.app";
const password = values.password ?? process.env.LOAD_PASSWORD;
const seconds = Number(values.seconds ?? 15);
const concurrency = Number(values.concurrency ?? 10);
const maxP95 = Number(values["max-p95"] ?? 1500);
const maxErrorPercent = Number(values["max-errors"] ?? 1);

// La dirección la pone quien corre la prueba; aun así se exige que sea una dirección http o https válida.
let target;
try {
  target = new URL(base);
} catch {
  target = null;
}
if (!target || !["http:", "https:"].includes(target.protocol)) {
  console.error("La dirección (--url o LOAD_URL) debe ser una URL http o https válida.");
  process.exit(2);
}
if (!password) {
  console.error("Falta la contraseña: usa --password o LOAD_PASSWORD.");
  process.exit(2);
}
if (!(seconds > 0) || !(concurrency > 0)) {
  console.error("--seconds y --concurrency deben ser números positivos.");
  process.exit(2);
}

const login = await fetch(`${base}/api/v1/auth/login`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ login: user, password }),
});
if (!login.ok) {
  console.error(`No se pudo iniciar sesión (${login.status}). Revisa el usuario y la contraseña.`);
  process.exit(2);
}
const cookie = (login.headers.getSetCookie?.() ?? []).map((value) => value.split(";")[0]).join("; ");
if (!cookie) {
  console.error("El servidor no devolvió la cookie de sesión.");
  process.exit(2);
}

// Lo que más hace una persona en el sistema: ver el tablero, las listas y la cobranza.
const PAGES = ["/api/v1/dashboard", "/api/v1/loans", "/api/v1/borrowers", "/api/v1/contacts", "/api/v1/payment-reports", "/api/v1/accounting/report", "/api/v1/health"];

const timings = [];
const statuses = new Map();
let failures = 0;
const stopAt = Date.now() + seconds * 1000;

async function worker(index) {
  let turn = index;
  while (Date.now() < stopAt) {
    const path = PAGES[turn++ % PAGES.length];
    const started = performance.now();
    try {
      const response = await fetch(base + path, { headers: { cookie } });
      await response.arrayBuffer();
      timings.push(performance.now() - started);
      statuses.set(response.status, (statuses.get(response.status) ?? 0) + 1);
      // 429 = el servidor se protegió de tanto pedido (no es un fallo del sistema); 5xx y 4xx inesperados sí lo son.
      if (response.status >= 500 || (response.status >= 400 && response.status !== 429)) {
        failures += 1;
      }
    } catch {
      failures += 1;
      statuses.set("sin respuesta", (statuses.get("sin respuesta") ?? 0) + 1);
    }
  }
}

console.log(`Probando ${base} durante ${seconds} s con ${concurrency} usuarios a la vez…`);
const started = Date.now();
await Promise.all(Array.from({ length: concurrency }, (_, index) => worker(index)));
const elapsed = (Date.now() - started) / 1000;

timings.sort((a, b) => a - b);
const at = (fraction) => (timings.length === 0 ? 0 : timings[Math.min(timings.length - 1, Math.floor(timings.length * fraction))]);
const total = timings.length + [...statuses].filter(([status]) => status === "sin respuesta").reduce((sum, [, count]) => sum + count, 0);
const limited = statuses.get(429) ?? 0;
const errorPercent = total === 0 ? 100 : (failures / total) * 100;

console.log(`\nSolicitudes: ${total} (${(total / elapsed).toFixed(1)} por segundo)`);
console.log(`Tiempo de respuesta: mediana ${at(0.5).toFixed(0)} ms · p95 ${at(0.95).toFixed(0)} ms · p99 ${at(0.99).toFixed(0)} ms · máximo ${(timings.at(-1) ?? 0).toFixed(0)} ms`);
console.log(`Respuestas: ${[...statuses].map(([status, count]) => `${status}: ${count}`).join(" · ")}`);
console.log(`Limitadas por el servidor (429): ${limited} · Errores: ${failures} (${errorPercent.toFixed(2)} %)`);

const problems = [];
if (errorPercent > maxErrorPercent) problems.push(`demasiados errores (${errorPercent.toFixed(2)} % > ${maxErrorPercent} %)`);
if (at(0.95) > maxP95) problems.push(`p95 demasiado alto (${at(0.95).toFixed(0)} ms > ${maxP95} ms)`);
if (limited > total * 0.5) problems.push("más de la mitad de las solicitudes fueron limitadas: sube GLOBAL_RATE_LIMIT del servidor de pruebas para medir la capacidad real");
if (problems.length > 0) {
  console.log(`\nRESULTADO: NO PASA. ${problems.join("; ")}.`);
  process.exit(1);
}
console.log("\nRESULTADO: PASA.");
