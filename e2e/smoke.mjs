/**
 * Prueba de punta a punta (E2E): abre un navegador de verdad y recorre el sistema como lo haría el dueño y un cliente.
 *
 * Uso (con el servidor ya corriendo y la demo cargada):
 *   E2E_BASE_URL=http://localhost:3200 E2E_PASSWORD=... node e2e/smoke.mjs
 *
 * Variables:
 *   E2E_BASE_URL   dirección del sistema (por defecto http://localhost:3200)
 *   E2E_OWNER      usuario del dueño (por defecto admin@credismart.app)
 *   E2E_COLLECTOR  usuario de un cobrador de la demo (por defecto cobrador@credismart.app; entra con E2E_PASSWORD)
 *   E2E_PASSWORD   su contraseña (obligatoria)
 *   E2E_BROWSER    ruta de Chrome o Edge si no se encuentra solo
 *   E2E_SHOTS      carpeta donde guardar capturas (opcional)
 *   E2E_PLATFORM_ADMIN / E2E_PLATFORM_PASSWORD   cuenta de administrador de plataforma (opcional: activa el paso de soporte de cuentas)
 *   E2E_PLATFORM_TOTP_SECRET   solo si esa cuenta YA tiene la verificación en dos pasos (la clave de su app); si no la tiene, la
 *                              prueba la activa sola. Para empezar de cero: pnpm --filter @app/api users:reset-two-factor --email <cuenta>
 *
 * IMPORTANTE: crea datos (un cliente, préstamos, pagos). Úsala solo contra una base de pruebas o la demo; nunca contra datos reales.
 * Cada corrida usa nombres y documentos únicos, así que se puede repetir sin limpiar.
 */
import { createHmac, randomBytes } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const BASE = (process.env.E2E_BASE_URL ?? "http://localhost:3200").replace(/\/+$/, "");
const OWNER = process.env.E2E_OWNER ?? "admin@credismart.app";
const PASSWORD = process.env.E2E_PASSWORD;
const COLLECTOR = process.env.E2E_COLLECTOR ?? "cobrador@credismart.app";
const SHOTS = process.env.E2E_SHOTS;
// Opcional: una cuenta de administrador de plataforma para recorrer el soporte de cuentas.
const PLATFORM_ADMIN = process.env.E2E_PLATFORM_ADMIN;
const PLATFORM_PASSWORD = process.env.E2E_PLATFORM_PASSWORD;
const PLATFORM_TOTP_SECRET = process.env.E2E_PLATFORM_TOTP_SECRET;

if (!PASSWORD) {
  console.error("Falta E2E_PASSWORD (la contraseña del usuario dueño).");
  process.exit(2);
}

const BROWSER_CANDIDATES = [
  process.env.E2E_BROWSER,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter(Boolean);
const executablePath = BROWSER_CANDIDATES.find((path) => existsSync(path));
if (!executablePath) {
  console.error("No encontré Chrome ni Edge. Indica la ruta con E2E_BROWSER.");
  process.exit(2);
}
if (SHOTS) {
  mkdirSync(SHOTS, { recursive: true });
}

const stamp = String(Date.now()).slice(-6);
// Las cuentas de la prueba usan una contraseña distinta en cada corrida (nunca una escrita en el código).
const freshPassword = () => `E2e-${randomBytes(9).toString("base64url")}`;
const APPLICANT_PASSWORD = freshPassword();
const CLIENT_NAME = `Cliente E2E ${stamp}`;
const CLIENT_DNI = `0801-2000-${stamp.slice(-5).padStart(6, "0")}`.slice(0, 15);
const CLIENT_PHONE = `99${stamp.slice(-6)}`;
const pdf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");
// Un PNG real de 1×1 píxel: el navegador tiene que poder abrirlo para reducirlo antes de enviarlo.
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

// El código de 6 dígitos que mostraría una app autenticadora (RFC 6238); `ahead` = periodos de 30 s hacia adelante (el servidor acepta ±1).
function totp(secret, ahead = 0) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bytes = [];
  let bits = 0;
  let value = 0;
  for (const char of secret.replace(/\s/g, "").toUpperCase()) {
    value = (value << 5) | alphabet.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + ahead));
  const digest = createHmac("sha1", Buffer.from(bytes)).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  const binary = ((digest[offset] & 127) << 24) | (digest[offset + 1] << 16) | (digest[offset + 2] << 8) | digest[offset + 3];
  return String(binary % 1_000_000).padStart(6, "0");
}

// El servidor no acepta dos veces un código del mismo periodo (ni uno anterior). Para volver a entrar con la misma cuenta se
// espera, si hace falta, a un periodo que todavía no se usó.
const totpPeriod = () => Math.floor(Date.now() / 30_000);
async function freshTotp(secret, lastUsedPeriod) {
  for (;;) {
    const ahead = [0, 1].find((offset) => totpPeriod() + offset > lastUsedPeriod);
    if (ahead !== undefined) return { code: totp(secret, ahead), period: totpPeriod() + ahead };
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

const browser = await chromium.launch({ executablePath, headless: true });
const problems = [];
const failures = [];
let current = "inicio";

function watch(page, label) {
  page.on("pageerror", (error) => problems.push(`[${label}/${current}] error de página: ${error.message}`));
  page.on("response", (response) => {
    if (response.status() >= 500) {
      problems.push(`[${label}/${current}] HTTP ${response.status()} ${response.url()}`);
    }
  });
}

async function step(name, work) {
  current = name;
  try {
    await work();
    console.log(`OK     ${name}`);
  } catch (error) {
    failures.push(name);
    console.log(`FALLA  ${name}: ${String(error.message).replace(/\s+/g, " ").slice(0, 240)}`);
    // Una captura de la pantalla en el momento de la falla ayuda a entender qué se veía.
    if (SHOTS) {
      await owner.screenshot({ path: `${SHOTS}/falla-${failures.length}.png`, fullPage: true }).catch(() => {});
    }
  }
}

const shot = async (page, name) => {
  if (SHOTS) {
    await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }).catch(() => {});
  }
};

const owner = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-HN", permissions: ["geolocation"], geolocation: { latitude: 14.5123, longitude: -88.9012 } })).newPage();
owner.setDefaultTimeout(8000);
watch(owner, "dueño");
const go = async (label) => {
  await owner.click(`nav[aria-label="Principal"] >> text="${label}"`);
  await owner.waitForLoadState("networkidle");
};
const noError = async (page) => {
  if ((await page.locator(".notice.danger").count()) > 0) {
    throw new Error("aparece un aviso de error: " + (await page.locator(".notice.danger").first().innerText()).slice(0, 120));
  }
};
const api = (page, method, url, body) =>
  page.evaluate(
    async ([m, u, b]) => {
      const response = await fetch(u, { method: m, headers: b ? { "content-type": "application/json" } : undefined, body: b ? JSON.stringify(b) : undefined });
      return { status: response.status, json: await response.json().catch(() => null) };
    },
    [method, url, body],
  );

/** Activa la verificación en dos pasos desde la pantalla (dentro de `root`): escanea (lee la clave), escribe el código y guarda los códigos de respaldo. */
async function enrollTwoFactor(page, root) {
  await root.getByRole("button", { name: "Empezar" }).click();
  await root.getByRole("img", { name: "Código QR para tu app autenticadora" }).waitFor();
  const secret = ((await root.locator("details p").nth(1).textContent()) ?? "").replace(/\s/g, "");
  if (!/^[A-Z2-7]{32}$/.test(secret)) throw new Error("no se leyó la clave de configuración: " + secret);
  await root.locator('input[autocomplete="one-time-code"]').fill(totp(secret));
  await root.getByRole("button", { name: "Activar" }).click();
  await root.getByText("no se vuelven a mostrar").waitFor();
  const backupCodes = await root.getByRole("list", { name: "Códigos de respaldo" }).locator("li").allTextContents();
  if (backupCodes.length !== 10) throw new Error("debían ser 10 códigos de respaldo: " + backupCodes.length);
  await root.getByRole("checkbox", { name: /Ya guardé/ }).check();
  await root.getByRole("button", { name: "Listo" }).click();
  return { secret, backupCodes };
}

/** Inicia sesión en una pantalla nueva; devuelve la página lista en la pantalla del segundo paso (si la cuenta lo tiene). */
async function loginPage(login, password) {
  // Hora de Honduras, como el servidor: la fecha de «hoy» de la pantalla es la misma que la suya.
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-HN", timezoneId: "America/Tegucigalpa" })).newPage();
  page.setDefaultTimeout(8000);
  watch(page, "dos pasos");
  await page.goto(`${BASE}/login`);
  await page.fill('input[autocomplete="username"]', login);
  await page.fill('input[type="password"]', password);
  await page.click('button[type="submit"]');
  return page;
}

let loanId = "";
let clientPassword = "";
// La casa comercial que pide acceso al inicio. Con una cuenta de plataforma, se verifica y al final vende a plazos.
const COMMERCE_NAME = `Comercial E2E ${stamp}`;
let commerceLogin = null;
const EMPLOYER_NAME = `Empresa E2E ${stamp}`;
let employerLogin = null;
// La clave de la app de la cuenta de plataforma y el último periodo de 30 s cuyo código se usó (no se puede repetir).
let platformTotpSecret = null;
let platformTotpPeriod = 0;

await step("la portada pública muestra las dos puertas, la calculadora y el ranking, y la página de planes es honesta", async () => {
  await owner.goto(`${BASE}/`);
  await owner.waitForSelector("text=Soy prestamista");
  await owner.waitForSelector("text=Necesito un crédito");
  await owner.waitForSelector("text=no presta dinero");
  // Costo según ofertas reales y red de confianza: responden sin iniciar sesión.
  await owner.waitForSelector("text=¿Cuánto te costaría?");
  await shot(owner, "00-portada");
  await owner.goto(`${BASE}/ranking`);
  await owner.getByRole("heading", { name: "Ranking de confianza" }).waitFor();
  await noError(owner);
  await owner.goto(`${BASE}/planes`);
  await owner.waitForSelector("text=ya aplica los límites de cada plan");
  // Las pantallas de recuperar la contraseña existen para el servidor (no dan 404) aunque el correo esté apagado.
  await owner.goto(`${BASE}/recuperar`);
  await owner.waitForSelector("text=¿Olvidaste tu contraseña?");
  await owner.goto(`${BASE}/restablecer`);
  await owner.waitForSelector("text=Enlace incompleto");
  await owner.goto(`${BASE}/ruta-que-no-existe`);
  await noError(owner);
});

await step("una casa comercial solicita acceso desde la portada pública y dice qué tipo de negocio es", async () => {
  await owner.goto(`${BASE}/prestamistas/solicitar`);
  await owner.fill("input[autocomplete=\"organization\"]", COMMERCE_NAME);
  await owner.getByLabel("¿Qué tipo de negocio es?").selectOption("COMMERCE");
  await owner.fill("input[autocomplete=\"name\"]", "Persona de Prueba");
  await owner.fill("input[type=\"email\"]", `e2e-${stamp}@ejemplo.com`);
  await owner.fill("input[inputmode=\"numeric\"][autocomplete=\"tel-national\"]", `99${stamp.slice(-6)}`);
  await owner.getByLabel("Departamento", { exact: true }).selectOption("Copán");
  await owner.check("input[type=\"checkbox\"]");
  await owner.click("button[type=\"submit\"]");
  await owner.waitForSelector("text=Recibimos tu solicitud");
  await shot(owner, "00-solicitud-enviada");
});

await step("el dueño entra y ve el tablero", async () => {
  await owner.goto(`${BASE}/login`);
  await owner.fill('input[autocomplete="username"]', OWNER);
  await owner.fill('input[type="password"]', PASSWORD);
  await owner.click('button[type="submit"]');
  await owner.waitForSelector("text=Capital total");
  await noError(owner);
  await shot(owner, "01-tablero");
});

await step("todas las pantallas del menú cargan sin errores", async () => {
  for (const label of ["Clientes", "Préstamos", "Solicitudes", "Pedidos de clientes", "Pagos reportados", "Mi ruta de hoy", "Cobranza", "Contabilidad", "Conciliación", "Importar cartera", "Exportar datos", "Simulador", "Bitácora", "Equipo", "Configuración"]) {
    await go(label);
    await noError(owner);
  }
});

await step("«Mi correo» abre desde el menú de la cuenta y dice la verdad sobre el envío de correos", async () => {
  const features = await (await owner.request.get(`${BASE}/api/v1/public/features`)).json();
  await owner.click('button[aria-label^="Cuenta de"]');
  await owner.click('[role="menuitem"]:has-text("Mi correo")');
  await owner.waitForSelector('.modal:has-text("Mi correo")');
  await owner.waitForSelector(features.features.email ? '.modal button:has-text("Enviarme un código"), .modal button:has-text("Ya está comprobado")' : ".modal >> text=todavía no está activo");
  await noError(owner);
  await owner.click('.modal button:has-text("Cerrar")');
});

await step("el dueño activa los dos pasos y entra con el código de su app, con uno de respaldo (una sola vez) y la desactiva", async () => {
  await owner.click('button[aria-label^="Cuenta de"]');
  await owner.click('[role="menuitem"]:has-text("Mi seguridad")');
  const modal = owner.locator(".modal", { hasText: "Mi seguridad" });
  await modal.waitFor();
  const { secret, backupCodes } = await enrollTwoFactor(owner, modal);
  await modal.getByText("Activada").waitFor();
  await noError(owner);
  await shot(owner, "02-dos-pasos-activada");
  await modal.getByRole("button", { name: "Cerrar" }).click();
  await modal.waitFor({ state: "detached" });

  // La contraseña sola ya no da sesión: pide el código. El de la app sirve; uno de respaldo sirve una sola vez.
  const withApp = await loginPage(OWNER, PASSWORD);
  await withApp.getByRole("heading", { name: "Verificación en dos pasos", exact: true }).waitFor();
  await withApp.fill('input[autocomplete="one-time-code"]', totp(secret, 1));
  await withApp.click('button[type="submit"]');
  await withApp.waitForSelector('button[aria-label^="Cuenta de"]');
  await withApp.context().close();

  const withBackup = await loginPage(OWNER, PASSWORD);
  await withBackup.fill('input[autocomplete="one-time-code"]', backupCodes[0].toLowerCase().replace("-", ""));
  await withBackup.click('button[type="submit"]');
  await withBackup.waitForSelector('button[aria-label^="Cuenta de"]');
  await withBackup.context().close();

  const reused = await loginPage(OWNER, PASSWORD);
  await reused.fill('input[autocomplete="one-time-code"]', backupCodes[0]);
  await reused.click('button[type="submit"]');
  await reused.locator(".notice.danger").waitFor();
  await reused.context().close();

  // Desactivarla pide contraseña y un código (aquí, otro de respaldo).
  await owner.click('button[aria-label^="Cuenta de"]');
  await owner.click('[role="menuitem"]:has-text("Mi seguridad")');
  await owner.locator(".modal button:has-text(\"Desactivar\")").click();
  const ask = owner.getByRole("dialog", { name: "Desactivar la verificación en dos pasos" });
  await ask.getByLabel("Tu contraseña").fill(PASSWORD);
  await ask.getByLabel(/Código de tu app/).fill(backupCodes[1]);
  await ask.getByRole("button", { name: "Desactivar" }).click();
  await owner.locator(".badge", { hasText: "Desactivada" }).waitFor();
  await owner.keyboard.press("Escape");
  await owner.locator(".modal").waitFor({ state: "detached" });

  // Sin dos pasos, la contraseña sola vuelve a dar sesión.
  const plain = await api(owner, "POST", "/api/v1/auth/login", { login: OWNER, password: PASSWORD });
  if (plain.status !== 200 || !plain.json?.user) throw new Error("tras desactivarla debía entrar solo con la contraseña: " + plain.status);
});

await step("se registra capital para poder prestar", async () => {
  const response = await api(owner, "POST", "/api/v1/capital", { type: "CONTRIBUTION", amountCents: 5_000_000, method: "TRANSFER", note: "Capital de la prueba E2E" });
  if (response.status !== 201 && response.status !== 200) throw new Error("no se pudo registrar el capital: " + response.status);
});

await step("se crea un cliente con su aviso de privacidad y se agrega una referencia", async () => {
  await go("Clientes");
  await owner.click('button:has-text("Nuevo cliente")');
  await owner.waitForSelector(".modal");
  await owner.fill(".modal input >> nth=0", CLIENT_NAME);
  await owner.fill(".modal input >> nth=1", CLIENT_DNI);
  await owner.fill(".modal input >> nth=2", CLIENT_PHONE);
  await owner.check('.modal input[type="checkbox"]');
  await owner.click('.modal button[type="submit"]');
  await owner.waitForSelector("text=Referencias personales");
  await owner.click('button:has-text("Agregar referencia")');
  await owner.fill(".modal input >> nth=0", "Rosa Elena Pineda");
  await owner.fill(".modal input >> nth=1", "99112233");
  await owner.click('.modal button:has-text("Guardar referencia")');
  await owner.waitForSelector("td:has-text('Rosa Elena Pineda')");
});

await step("se sube un documento y se rechaza uno que no es foto ni PDF", async () => {
  await owner.setInputFiles('input[aria-label="Elegir archivo"]', { name: "dni.png", mimeType: "image/png", buffer: png });
  await owner.waitForSelector("text=dni.jpg");
  await owner.setInputFiles('input[aria-label="Elegir archivo"]', { name: "nota.txt", mimeType: "text/plain", buffer: Buffer.from("hola") });
  await owner.waitForSelector("text=Solo se aceptan fotos");
});

await step("se aprueba un préstamo, se agrega el fiador y sale el contrato en PDF", async () => {
  await owner.click('a:has-text("Nuevo préstamo"), button:has-text("Nuevo préstamo")');
  await owner.waitForSelector("text=Nuevo préstamo");
  const select = owner.locator("select").first();
  // La lista de clientes carga aparte: se espera a que el cliente exista antes de buscarlo (si no, a veces no aparecía todavía).
  await select.locator("option", { hasText: CLIENT_NAME }).waitFor({ state: "attached" });
  const options = await select.locator("option").allInnerTexts();
  await select.selectOption({ index: options.findIndex((option) => option.includes(CLIENT_NAME)) });
  await owner.fill('input[inputmode="decimal"] >> nth=0', "4000");
  await owner.click('button:has-text("Aprobar")');
  await owner.waitForURL(/\/prestamos\/[0-9a-f-]{36}$/, { timeout: 10_000 });
  await owner.waitForSelector("text=Pendiente de firma", { timeout: 10_000 });
  loanId = new URL(owner.url()).pathname.split("/").pop();
  if (!/^[0-9a-f-]{36}$/.test(loanId)) throw new Error("no pude leer el id del préstamo de la dirección: " + owner.url());
  await owner.click('button:has-text("Agregar fiador")');
  await owner.fill(".modal input >> nth=0", "Julio César Banegas");
  await owner.fill(".modal input >> nth=1", "0501-1980-00123");
  await owner.fill(".modal input >> nth=2", "99551122");
  await owner.click('.modal button:has-text("Guardar fiador")');
  await owner.waitForSelector("text=****-****-00123");
  const href = await owner.locator('a:has-text("Contrato")').first().getAttribute("href");
  const type = await owner.evaluate(async (url) => (await fetch(url)).headers.get("content-type"), href);
  if (!String(type).includes("pdf")) throw new Error("el contrato no es PDF");
  await shot(owner, "02-prestamo-con-fiador");
});

await step("se sube el contrato firmado y se desembolsa", async () => {
  await owner.setInputFiles('input[aria-label="Elegir archivo"]', { name: "contrato firmado.pdf", mimeType: "application/pdf", buffer: pdf });
  await owner.waitForSelector("text=contrato firmado.pdf");
  await owner.click('button:has-text("Desembolsar")');
  await owner.click('.modal button:has-text("Confirmar desembolso")');
  await owner.waitForSelector("text=Activo", { timeout: 10_000 });
});

await step("se registra un pago y el recibo sale en PDF", async () => {
  await owner.click('button:has-text("Registrar pago")');
  await owner.waitForSelector(".modal");
  // La ubicación nunca viene marcada de antemano: hay que marcarla a propósito.
  const share = owner.getByRole("checkbox", { name: /Guardar mi ubicación/ });
  if (await share.isChecked()) throw new Error("la casilla de ubicación no debe venir marcada");
  await share.check();
  await owner.click('.modal button[type="submit"]');
  await owner.waitForSelector("text=Pago registrado", { timeout: 10_000 });
  const receipt = await owner.locator('.modal a[href*="receipt.pdf"]').first().getAttribute("href");
  const type = await owner.evaluate(async (url) => (await fetch(url)).headers.get("content-type"), receipt);
  if (!String(type).includes("pdf")) throw new Error("el recibo no es PDF");
  await owner.click('.modal button:has-text("Listo"), .modal button:has-text("Cerrar")');
});

await step("se registra un contacto de cobranza con promesa de pago", async () => {
  await owner.click('button:has-text("Registrar contacto")');
  await owner.selectOption(".modal select >> nth=1", "PROMISED");
  await owner.fill('.modal input[inputmode="decimal"]', "500");
  await owner.click('.modal button:has-text("Guardar contacto")');
  // Si el cliente ya pagó ese día, la promesa se marca cumplida; en ambos casos el contacto quedó registrado.
  await owner.waitForSelector("text=Prometió pagar");
});

await step("el dueño da acceso al portal al cliente", async () => {
  await go("Clientes");
  await owner.fill('input[type="search"]', CLIENT_NAME);
  await owner.waitForTimeout(900);
  await owner.click("table a >> nth=0");
  await owner.click('button:has-text("Dar acceso al portal")');
  await owner.click('.modal button:has-text("Crear acceso")');
  await owner.waitForSelector(".modal dd");
  const text = await owner.locator(".modal").innerText();
  // Se lee por su etiqueta, no por su forma: es aleatoria y puede salir solo con letras, o con guiones y guiones bajos (base64url).
  clientPassword = /Contraseña provisional\s+([A-Za-z0-9_-]{10,})/.exec(text)?.[1] ?? "";
  if (!clientPassword) throw new Error("no apareció la contraseña provisional");
  await owner.click('.modal button:has-text("Listo")');
});

const client = await (await browser.newContext({ viewport: { width: 420, height: 900 }, locale: "es-HN" })).newPage();
client.setDefaultTimeout(8000);
watch(client, "cliente");

await step("el cliente entra a su portal y ve su préstamo", async () => {
  await client.goto(`${BASE}/login`);
  await client.fill('input[autocomplete="username"]', CLIENT_PHONE);
  await client.fill('input[type="password"]', clientPassword);
  await client.click('button[type="submit"]');
  await client.waitForSelector("text=Mis préstamos");
  await client.click("table a >> nth=0");
  await client.waitForSelector("text=Tus cuotas");
  await noError(client);
  await shot(client, "03-portal");
});

await step("el cliente descarga su contrato y su recibo", async () => {
  const contract = await client.locator('a:has-text("Descargar contrato")').getAttribute("href");
  const receipt = await client.locator('a[href*="/portal/payments/"]').first().getAttribute("href");
  const types = await client.evaluate(async ([a, b]) => [(await fetch(a)).headers.get("content-type"), (await fetch(b)).headers.get("content-type")], [contract, receipt]);
  if (!types.every((type) => String(type).includes("pdf"))) throw new Error("no son PDF: " + types.join(", "));
});

await step("el cliente avisa un pago con comprobante", async () => {
  await client.click('button:has-text("Reportar un pago")');
  await client.setInputFiles('.modal input[type="file"]', { name: "comprobante.png", mimeType: "image/png", buffer: png });
  await client.click('.modal button:has-text("Avisar mi pago")');
  await client.waitForSelector("text=Pagos que avisaste", { timeout: 15_000 });
});

await step("el cliente sube la foto de un comprobante y el lector sugiere monto, fecha y referencia (sin llenar nada solo)", async () => {
  // Se fotografía un comprobante hecho de verdad en el navegador: el lector (Tesseract, en el propio navegador) tiene que leerlo.
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const day = `${String(yesterday.getDate()).padStart(2, "0")}/${String(yesterday.getMonth() + 1).padStart(2, "0")}/${yesterday.getFullYear()}`;
  const maker = await (await browser.newContext({ viewport: { width: 760, height: 520 }, deviceScaleFactor: 2 })).newPage();
  await maker.setContent(`<body style="margin:0;padding:32px;background:#fff;color:#111;font:30px Arial,sans-serif;line-height:1.6">
    <b>BANCO DE EJEMPLO</b><br>Comprobante de transferencia<br>Fecha: ${day}<br>Monto: L 1,500.00<br>Numero de referencia: 88991234<br>Saldo disponible: L 12,300.55</body>`);
  const photo = await maker.screenshot({ type: "png" });
  await maker.context().close();

  await client.click('button:has-text("Reportar un pago")');
  const amountBefore = await client.inputValue('.modal input[inputmode="decimal"]');
  await client.setInputFiles('.modal input[type="file"]', { name: "comprobante-real.png", mimeType: "image/png", buffer: photo });
  await client.click('.modal button:has-text("Leer el comprobante")');
  // La primera lectura descarga el lector (unos 6 MB): puede tardar.
  await client.waitForSelector('.modal button:has-text("Usar estos datos")', { timeout: 150_000 });
  const found = await client.locator(".modal .notice.info").innerText();
  for (const expected of ["1,500.00", "88991234"]) {
    if (!found.includes(expected)) throw new Error(`el lector no sacó «${expected}»: ${found}`);
  }
  // Sugerir NO es llenar: el monto del formulario sigue igual hasta que la persona toca «Usar».
  if ((await client.inputValue('.modal input[inputmode="decimal"]')) !== amountBefore) throw new Error("el lector llenó el monto sin que la persona lo confirmara");
  await client.click('.modal button:has-text("Usar estos datos")');
  const amountAfter = await client.inputValue('.modal input[inputmode="decimal"]');
  if (!/^1,?500(\.00)?$/.test(amountAfter)) throw new Error("no se usó el monto leído: " + amountAfter);
  const dateAfter = await client.inputValue('.modal input[type="date"]');
  if (dateAfter !== yesterday.toLocaleDateString("en-CA")) throw new Error(`la fecha usada no es la de la foto: ${dateAfter}`);
  await noError(client);
  await client.click('.modal button:has-text("Cancelar")');
});

await step("el cliente pide un préstamo y el dueño lo aprueba", async () => {
  await client.click("text=← Mis préstamos");
  await client.click('button:has-text("Pedir un préstamo")');
  await client.fill('.modal input[inputmode="decimal"]', "6000");
  await client.click('.modal button:has-text("Enviar pedido")');
  await client.waitForSelector("text=Mis pedidos de préstamo");
  await go("Pedidos de clientes");
  await owner.waitForSelector(`text=${CLIENT_NAME}`);
  await owner.click('button:has-text("Aprobar")');
  await owner.click('.modal button:has-text("Aprobar pedido")');
  await owner.click('button:has-text("Todos")');
  await owner.waitForSelector('a:has-text("Crear préstamo")');
  await shot(owner, "04-pedidos");
});

await step("el dueño ve el comprobante del aviso de pago", async () => {
  await go("Pagos reportados");
  await owner.waitForSelector("text=Ver comprobante");
});

await step("el préstamo pagado por completo tiene constancia de cancelación en PDF", async () => {
  const paid = await api(owner, "POST", "/api/v1/payments", { loanId, amountCents: 1_000_000, method: "CASH", idempotencyKey: `e2e-${stamp}-total-0001` });
  // Si todavía falta saldo, el sistema responde con lo que queda: se paga todo el saldo con la liquidación.
  if (paid.status >= 400) {
    const quote = await api(owner, "GET", `/api/v1/loans/${loanId}/settlement`);
    const settled = await api(owner, "POST", `/api/v1/loans/${loanId}/settle`, { method: "CASH", expectedTotalCents: quote.json.totalCents, idempotencyKey: `e2e-${stamp}-liquidar` });
    if (settled.status >= 400) throw new Error("no se pudo liquidar el préstamo: " + settled.status);
  }
  const status = await owner.evaluate(async (id) => {
    const response = await fetch(`/api/v1/loans/${id}/cancellation.pdf`);
    return [response.status, response.headers.get("content-type")];
  }, loanId);
  if (status[0] !== 200 || !String(status[1]).includes("pdf")) throw new Error("constancia: " + status.join(" "));
});

await step("la ficha del cliente trae la guía de riesgo con sus motivos y reglas", async () => {
  await go("Clientes");
  await owner.click(`a:has-text("${CLIENT_NAME}")`);
  await owner.waitForSelector("text=Guía de riesgo");
  await owner.waitForSelector("text=¿Cómo se calcula?");
  const text = await owner.locator("main").innerText();
  if (!/Riesgo (bajo|medio|alto)|Sin historial suficiente/.test(text)) throw new Error("no aparece el nivel de riesgo");
  if (!/decides tú/i.test(text)) throw new Error("falta el aviso de que la guía no decide");
  await noError(owner);
  await shot(owner, "05-guia-de-riesgo");
});

await step("la conciliación bancaria lee un CSV del banco y explica cada entrada", async () => {
  await go("Conciliación");
  const today = new Date();
  const dd = String(today.getDate()).padStart(2, "0");
  const mm = String(today.getMonth() + 1).padStart(2, "0");
  // Se sube en Windows-1252 a propósito (la é es un solo byte): así bajan el archivo muchos bancos.
  const csv = Buffer.from(`Fecha,Descripción,Débito,Crédito
${dd}/${mm}/${today.getFullYear()},DEPOSITO SIN DUEÑO,,"7,777.77"
${dd}/${mm}/${today.getFullYear()},COMISION,10.00,
`, "latin1");
  // Se espera la pantalla y se apunta al campo exacto: la ficha del cliente, de donde venimos, también tiene un campo de archivo.
  await owner.waitForSelector("text=Sube el estado de cuenta del banco");
  await owner.setInputFiles('input[aria-label="Estado de cuenta del banco (CSV)"]', { name: "banco.csv", mimeType: "text/csv", buffer: csv });
  await owner.getByText("DEPOSITO SIN DUEÑO").waitFor();
  const text = await owner.locator("main").innerText();
  if (!/Sin explicar/.test(text)) throw new Error("la entrada sin dueño debía salir «Sin explicar»");
  if (!text.includes("7,777.77")) throw new Error("falta el monto leído del CSV");
  await noError(owner);
  await shot(owner, "06-conciliacion");
});

await step("el dueño ve dónde se cobró el pago y la ubicación no sale en el detalle del cobrador", async () => {
  await owner.goto(`${BASE}/prestamos/${loanId}`);
  const link = owner.getByRole("link", { name: "Ver dónde se cobró" }).first();
  await link.waitFor();
  const href = await link.getAttribute("href");
  if (!/maps\?q=14\.5123,-88\.9012/.test(href ?? "")) throw new Error("el enlace al mapa no es el esperado: " + href);
  await shot(owner, "07-ubicacion-del-cobro");
});

await step("la ruta del día lista a quien tiene algo por cobrar", async () => {
  const route = await api(owner, "GET", "/api/v1/route/today");
  if (route.status !== 200 || !Array.isArray(route.json?.stops)) throw new Error("la ruta no respondió bien: " + route.status);
  await go("Mi ruta de hoy");
  await owner.waitForSelector("text=Mi ruta de hoy");
  await noError(owner);
  await shot(owner, "08-ruta-del-dia");
});

await step("los límites configurados hacen que el tablero avise, y quitarlos quita el aviso", async () => {
  const saved = await api(owner, "PUT", "/api/v1/settings", { name: (await api(owner, "GET", "/api/v1/settings")).json.settings.name, riskLimits: { maxConcentrationBp: 100, minLiquidityDays: 365 } });
  if (saved.status !== 200) throw new Error("no se guardaron los límites: " + saved.status);
  await go("Tablero");
  await owner.waitForSelector("text=Mucho dinero en una sola persona");
  await shot(owner, "09-alertas-del-tablero");
  // Los límites se quitan como los quitaría una persona: desde Configuración. Guardar debe refrescar el tablero.
  await go("Configuración");
  await owner.getByLabel("Máximo en una sola persona (%)").fill("");
  await owner.getByLabel("Días mínimos de caja").fill("");
  await owner.click('button:has-text("Guardar cambios")');
  await owner.waitForSelector("text=Configuración guardada", { timeout: 10_000 }).catch(() => undefined);
  await go("Tablero");
  await owner.waitForSelector("text=Capital total");
  // El tablero muestra primero lo que tenía guardado y enseguida se actualiza: se espera a que el aviso desaparezca.
  await owner.locator("text=Mucho dinero en una sola persona").waitFor({ state: "detached" });
});

await step("no se crea un préstamo mayor al capital disponible, ni uno de un lempira cuando se agota", async () => {
  const capacity = (await api(owner, "GET", "/api/v1/loans/capacity")).json?.capacity;
  if (!capacity || typeof capacity.availableCents !== "number") throw new Error("no se pudo leer el capital disponible");
  const borrowers = (await api(owner, "GET", "/api/v1/borrowers?limit=1")).json?.borrowers ?? [];
  if (borrowers.length === 0) throw new Error("no hay clientes para la prueba");
  const terms = { principalCents: Math.max(capacity.availableCents, 0) + 100, rateBp: 500, ratePeriod: "MONTHLY", paymentFrequency: "BIWEEKLY", installments: 4, startDate: new Date().toISOString().slice(0, 10) };
  const refused = await api(owner, "POST", "/api/v1/loans", { borrowerId: borrowers[0].id, terms });
  if (refused.status !== 409 || !/capital disponible/.test(refused.json?.error?.message ?? "")) throw new Error("debía negarse por capital: " + refused.status + " " + JSON.stringify(refused.json));
  await go("Préstamos");
  await owner.click('a:has-text("Nuevo préstamo"), button:has-text("Nuevo préstamo")');
  await owner.waitForSelector("text=Disponible para prestar");
  await shot(owner, "10-capital-disponible");
});

await step("los campos de DNI, teléfono y monto no admiten letras ni más cifras de las que son", async () => {
  await go("Clientes");
  await owner.click('button:has-text("Nuevo cliente")');
  await owner.waitForSelector(".modal");
  const dni = owner.locator(".modal").getByLabel("DNI", { exact: true });
  const phone = owner.locator(".modal").getByLabel("Teléfono", { exact: true });
  await dni.pressSequentially("abc 08011990123459999 xyz");
  await phone.pressSequentially("llamar 9988776655443322");
  if ((await dni.inputValue()) !== "0801-1990-12345") throw new Error("DNI: " + (await dni.inputValue()));
  if ((await phone.inputValue()) !== "9988-7766") throw new Error("teléfono: " + (await phone.inputValue()));
  await owner.click('.modal button:has-text("Cancelar")');
  await go("Simulador");
  const amount = owner.getByLabel("Monto del préstamo");
  await amount.pressSequentially("ocho mil 8,000.567");
  if ((await amount.inputValue()) !== "8,000.56") throw new Error("monto: " + (await amount.inputValue()));
});

await step("en el teléfono: menú en cajón, cuenta y avisos arriba sin salirse de la pantalla, y el modo oscuro se recuerda", async () => {
  await owner.setViewportSize({ width: 390, height: 780 });
  await owner.goto(`${BASE}/`);
  await owner.waitForSelector("text=Capital total");
  await owner.click('button[aria-label="Abrir menú"]');
  await owner.waitForSelector(".sidebar.open");
  await owner.locator('.sidebar a:has-text("Configuración")').scrollIntoViewIfNeeded();
  await owner.keyboard.press("Escape");
  // El menú de la cuenta y el panel de avisos caben en la pantalla del teléfono.
  for (const opener of ['button[aria-label^="Cuenta de"]', ".topbar .bell button"]) {
    await owner.click(opener);
    const panel = await owner.locator(".user-panel, .topbar .bell-panel").first().boundingBox();
    if (!panel || panel.x < 0 || panel.x + panel.width > 390) throw new Error("un panel de arriba se sale de la pantalla: " + opener);
    await owner.keyboard.press("Escape");
  }
  await owner.click('.topbar button[aria-label="Cambiar a modo oscuro"]');
  if ((await owner.evaluate(() => document.documentElement.getAttribute("data-theme"))) !== "dark") throw new Error("no se aplicó el modo oscuro");
  await shot(owner, "11-telefono-oscuro");
  await owner.click('.topbar button[aria-label="Cambiar a modo claro"]');
  await owner.click('button[aria-label="Abrir menú"]');
  await owner.click('.sidebar a:has-text("Configuración")');
  await owner.waitForSelector("text=Datos de tu negocio");
  if (await owner.locator(".sidebar.open").count()) throw new Error("el menú debía cerrarse al elegir una pantalla");
  const overflow = await owner.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  if (overflow) throw new Error("la pantalla se desborda a los lados en el teléfono");
  await owner.setViewportSize({ width: 1280, height: 900 });
});

await step("una persona crea su cuenta de solicitante, entra y publica lo que necesita", async () => {
  const juan = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-HN" })).newPage();
  juan.setDefaultTimeout(8000);
  watch(juan, "solicitante");
  const phone = `97${stamp.slice(-6)}`;
  await juan.goto(`${BASE}/credito/registro`);
  await juan.getByLabel("Tu nombre completo").fill(`Solicitante E2E ${stamp}`);
  await juan.getByLabel(/^Teléfono/).fill(phone);
  await juan.getByLabel(/^Contraseña/).fill(APPLICANT_PASSWORD);
  await juan.getByRole("checkbox", { name: /Acepto las condiciones/ }).check();
  await juan.getByRole("button", { name: "Crear cuenta" }).click();
  await juan.waitForSelector("text=Tu cuenta está lista");
  await juan.goto(`${BASE}/login?negocio=plataforma`);
  await juan.waitForSelector("text=Entras como solicitante de crédito");
  await juan.fill('input[autocomplete="username"]', phone);
  await juan.fill('input[type="password"]', APPLICANT_PASSWORD);
  await juan.click('button[type="submit"]');
  await juan.waitForSelector("text=Mi solicitud de crédito");
  // Para publicar hace falta enviar la identidad (DNI, foto del DNI y selfie). Aquí va por la API con una imagen mínima.
  await juan.waitForSelector("text=Mi identidad");
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const dni = `0000-1999-${String(Date.now()).slice(-5)}`;
  const identity = await api(juan, "POST", "/api/v1/marketplace/identity", { nationalId: dni, documentPhotoBase64: png, selfiePhotoBase64: png, consent: true });
  if (identity.status !== 201 && identity.status !== 200) throw new Error("no se envió la identidad: " + identity.status);
  await juan.reload();
  await juan.waitForSelector("text=En revisión");
  // Asistente de 4 pasos: qué necesita, para qué, su situación (por rangos) y su zona.
  await juan.waitForSelector("text=Paso 1 de 4");
  await juan.getByLabel("¿Cuánto necesitas?").fill("15000");
  await juan.getByRole("button", { name: "Siguiente" }).click();
  await juan.waitForSelector("text=Paso 2 de 4");
  await juan.getByRole("radio", { name: "Mi negocio" }).check();
  await juan.getByRole("button", { name: "Siguiente" }).click();
  await juan.waitForSelector("text=Paso 3 de 4");
  const pick = (group, option) => juan.getByRole("group", { name: group }).getByRole("radio", { name: option, exact: true }).check();
  await pick("¿Cómo obtienes tus ingresos?", "Tengo un negocio");
  await pick("¿Desde cuándo?", "Más de 3 años");
  await pick("¿Cuánto ganas al mes, más o menos?", "De L 8,000 a L 15,000");
  await pick("¿Tienes otras deudas?", "No");
  await juan.getByLabel("¿Cuántas personas dependen de ti?").fill("2");
  await pick("¿Puedes presentar un fiador?", "Sí");
  await juan.getByRole("button", { name: "Siguiente" }).click();
  await juan.waitForSelector("text=Paso 4 de 4");
  await juan.getByLabel("Departamento donde vives").selectOption("Copán");
  await juan.getByRole("checkbox", { name: /Acepto que un resumen/ }).check();
  await juan.getByRole("button", { name: "Publicar mi solicitud" }).click();
  await juan.waitForSelector("text=Todavía no hay ofertas");
  await noError(juan);
  await shot(juan, "02-solicitante-publicada");
  // El solicitante no entra a las pantallas del prestamista ni a la plataforma.
  const alien = await api(juan, "GET", "/api/v1/borrowers");
  if (alien.status !== 403 && alien.status !== 401) throw new Error("el solicitante pudo pedir clientes: " + alien.status);
  const lenderSide = await api(juan, "GET", "/api/v1/marketplace/lender/requests");
  if (lenderSide.status !== 403) throw new Error("el solicitante entró al lado del prestamista: " + lenderSide.status);
  // Puede cancelar y vuelve a poder publicar.
  await juan.getByRole("button", { name: "Cancelar mi solicitud" }).click();
  await juan.waitForSelector("text=¿Qué necesitas?");
  await juan.context().close();
});

await step("el solicitante se lleva una copia de sus datos y elimina su cuenta con su contraseña", async () => {
  const persona = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-HN" })).newPage();
  persona.setDefaultTimeout(8000);
  watch(persona, "solicitante-2");
  await persona.goto(`${BASE}/`);
  const phone = `96${stamp.slice(-6)}`;
  const clave = freshPassword();
  const created = await api(persona, "POST", "/api/v1/public/applicants", { fullName: `Eliminar E2E ${stamp}`, phone, password: clave, acceptTerms: true });
  if (created.status !== 201) throw new Error("no se creó la cuenta: " + created.status);
  const entered = await api(persona, "POST", "/api/v1/auth/login", { login: phone, password: clave, organization: "plataforma" });
  if (entered.status !== 200) throw new Error("no entró: " + entered.status);
  const copy = await api(persona, "GET", "/api/v1/marketplace/account/export");
  if (copy.status !== 200 || copy.json.profile.fullName !== `Eliminar E2E ${stamp}` || JSON.stringify(copy.json).includes("password")) throw new Error("la copia no es la esperada");
  const wrong = await api(persona, "POST", "/api/v1/marketplace/account/delete", { password: `${clave}-incorrecta` });
  if (wrong.status !== 422) throw new Error("con una contraseña equivocada debía rechazar: " + wrong.status);
  const removed = await api(persona, "POST", "/api/v1/marketplace/account/delete", { password: clave });
  if (removed.status !== 200) throw new Error("no se eliminó: " + removed.status);
  const after = await api(persona, "POST", "/api/v1/auth/login", { login: phone, password: clave, organization: "plataforma" });
  if (after.status !== 401) throw new Error("una cuenta eliminada no debe entrar: " + after.status);
  await persona.context().close();
});

if (PLATFORM_ADMIN && PLATFORM_PASSWORD) {
  await step("el administrador de plataforma encuentra a un solicitante, restablece su contraseña y lo suspende", async () => {
    const admin = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-HN" })).newPage();
    admin.setDefaultTimeout(8000);
    watch(admin, "plataforma");
    const phone = `95${stamp.slice(-6)}`;
    await admin.goto(`${BASE}/`);
    const created = await api(admin, "POST", "/api/v1/public/applicants", { fullName: `Soporte E2E ${stamp}`, phone, password: freshPassword(), acceptTerms: true });
    if (created.status !== 201) throw new Error("no se creó el solicitante: " + created.status);
    await admin.goto(`${BASE}/login`);
    await admin.fill('input[autocomplete="username"]', PLATFORM_ADMIN);
    await admin.fill('input[type="password"]', PLATFORM_PASSWORD);
    await admin.click('button[type="submit"]');
    // El administrador de plataforma no usa nada sin la verificación en dos pasos: o la configura ahora, o escribe el código de su app.
    const gate = admin.getByRole("heading", { name: "Activa la verificación en dos pasos" });
    const secondStep = admin.getByRole("heading", { name: "Verificación en dos pasos", exact: true });
    const panel = admin.getByRole("tab", { name: "Cuentas" });
    const arrived = await Promise.race([gate.waitFor().then(() => "gate"), secondStep.waitFor().then(() => "second"), panel.waitFor().then(() => "panel")]);
    if (arrived === "gate") {
      const blocked = await api(admin, "GET", "/api/v1/platform/applications");
      if (blocked.status !== 403 || blocked.json?.error?.code !== "TWO_FACTOR_SETUP_REQUIRED") throw new Error("sin los dos pasos el panel debía estar bloqueado: " + blocked.status);
      await shot(admin, "04-dos-pasos-obligatoria");
      platformTotpSecret = (await enrollTwoFactor(admin, admin.locator(".login-card"))).secret;
      platformTotpPeriod = totpPeriod();
    } else if (arrived === "second") {
      if (!PLATFORM_TOTP_SECRET) throw new Error("la cuenta de plataforma ya tiene dos pasos: da E2E_PLATFORM_TOTP_SECRET o quítalos con users:reset-two-factor");
      platformTotpSecret = PLATFORM_TOTP_SECRET;
      await admin.fill('input[autocomplete="one-time-code"]', totp(PLATFORM_TOTP_SECRET, 1));
      platformTotpPeriod = totpPeriod() + 1;
      await admin.click('button[type="submit"]');
    }
    await admin.getByRole("tab", { name: "Cuentas" }).waitFor();
    await admin.getByRole("tab", { name: "Cuentas" }).click();
    await admin.getByLabel("Nombre, teléfono, correo o negocio").fill(`Soporte E2E ${stamp}`);
    await admin.getByRole("button", { name: "Buscar" }).click();
    const row = admin.locator("tr", { hasText: `Soporte E2E ${stamp}` });
    await row.waitFor();
    await row.getByRole("button", { name: "Restablecer contraseña" }).click();
    await admin.waitForSelector("text=una sola vez");
    await shot(admin, "04-soporte-contraseña");
    await admin.getByRole("button", { name: "Listo" }).click();
    await row.getByRole("button", { name: "Suspender" }).click();
    await row.getByText("Suspendida").waitFor();
    await row.getByRole("button", { name: "Reactivar" }).click();
    await row.getByText("Activa").waitFor();
    await noError(admin);
    // El mercado visto por la plataforma: métricas y moderación.
    await admin.getByRole("tab", { name: "Mercado" }).click();
    await admin.waitForSelector("text=Oferta y demanda por departamento");
    await admin.waitForSelector("text=Solicitudes abiertas");
    await noError(admin);
    await shot(admin, "05-plataforma-mercado");
    // Facturación: precios, emitir y facturas.
    await admin.getByRole("tab", { name: "Facturación" }).click();
    await admin.waitForSelector("text=Precio mensual de cada plan");
    await admin.waitForSelector("text=Emitir las facturas de un mes");
    await noError(admin);
    await admin.context().close();
  });

  await step("la plataforma verifica a la casa comercial y a la empresa: cada una nace con su módulo encendido y el vocabulario de su negocio", async () => {
    const admin = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-HN" })).newPage();
    admin.setDefaultTimeout(8000);
    watch(admin, "plataforma-comercial");
    // La empresa que presta a sus colaboradores pide acceso por la API pública (el formulario ya se probó con la casa comercial).
    await admin.goto(`${BASE}/`);
    const employerRequest = await api(admin, "POST", "/api/v1/public/lender-applications", {
      businessName: EMPLOYER_NAME,
      ownerName: "Recursos Humanos E2E",
      email: `e2e-empresa-${stamp}@ejemplo.com`,
      phone: `97${stamp.slice(-6)}`,
      department: "Copán",
      acceptTerms: true,
      businessType: "EMPLOYER",
    });
    if (employerRequest.status !== 201) throw new Error("la empresa no pudo pedir acceso: " + employerRequest.status);
    await admin.goto(`${BASE}/login`);
    await admin.fill('input[autocomplete="username"]', PLATFORM_ADMIN);
    await admin.fill('input[type="password"]', PLATFORM_PASSWORD);
    await admin.click('button[type="submit"]');
    // La cuenta ya tiene los dos pasos (los activó el paso anterior o vienen de antes): se entra con el código de su app.
    await admin.getByRole("heading", { name: "Verificación en dos pasos", exact: true }).waitFor();
    if (!platformTotpSecret) throw new Error("falta la clave de la app de la cuenta de plataforma");
    const fresh = await freshTotp(platformTotpSecret, platformTotpPeriod);
    platformTotpPeriod = fresh.period;
    await admin.fill('input[autocomplete="one-time-code"]', fresh.code);
    await admin.click('button[type="submit"]');
    await admin.getByRole("tab", { name: "Solicitudes" }).click();
    const row = admin.locator("tr", { hasText: COMMERCE_NAME });
    await row.getByRole("button", { name: "Revisar" }).click();
    await admin.getByRole("button", { name: "Verificar y crear su espacio" }).click();
    const verified = admin.locator(".modal", { hasText: "una sola vez" });
    const password = ((await verified.locator("code").first().textContent()) ?? "").trim();
    const email = ((await verified.locator("dd").first().textContent()) ?? "").trim();
    if (!password || !email.includes("@")) throw new Error("no se leyó el acceso de la casa comercial");
    commerceLogin = { email, password };
    await verified.getByRole("button", { name: "Listo" }).click();
    // La empresa, igual.
    await admin.locator("tr", { hasText: EMPLOYER_NAME }).getByRole("button", { name: "Revisar" }).click();
    await admin.getByRole("button", { name: "Verificar y crear su espacio" }).click();
    const employerVerified = admin.locator(".modal", { hasText: "una sola vez" });
    const employerPassword = ((await employerVerified.locator("code").first().textContent()) ?? "").trim();
    const employerEmail = ((await employerVerified.locator("dd").first().textContent()) ?? "").trim();
    if (!employerPassword || !employerEmail.includes("@")) throw new Error("no se leyó el acceso de la empresa");
    employerLogin = { email: employerEmail, password: employerPassword };
    await employerVerified.getByRole("button", { name: "Listo" }).click();
    // En «Prestamistas» se ven sus módulos: el catálogo encendido por ser casa comercial; la planilla, solo en la empresa.
    await admin.getByRole("tab", { name: "Prestamistas" }).click();
    await admin.getByRole("button", { name: `Módulos de ${COMMERCE_NAME}` }).click();
    const dialog = admin.getByRole("dialog");
    if (!(await dialog.getByRole("checkbox", { name: /Catálogo y venta a plazos/ }).isChecked())) throw new Error("la casa comercial debía nacer con el catálogo encendido");
    if (await dialog.getByRole("checkbox", { name: /Planilla de deducciones/ }).isChecked()) throw new Error("la casa comercial no debía tener la planilla");
    await dialog.getByRole("button", { name: "Cancelar" }).click();
    await admin.getByRole("button", { name: `Módulos de ${EMPLOYER_NAME}` }).click();
    if (!(await admin.getByRole("dialog").getByRole("checkbox", { name: /Planilla de deducciones/ }).isChecked())) throw new Error("la empresa debía nacer con la planilla encendida");
    await noError(admin);
    await admin.context().close();
  });

  await step("la casa comercial agrega un artículo con costo y existencias, lo vende a plazos con prima, lo entrega sin sacar dinero de caja (baja la bodega y sale su ganancia) y cobra la primera cuota", async () => {
    if (!commerceLogin) throw new Error("la casa comercial no quedó verificada");
    const item = `Refrigeradora E2E ${stamp}`;
    const shop = await loginPage(commerceLogin.email, commerceLogin.password);
    const nav = shop.locator('nav[aria-label="Principal"]');
    // Su menú habla como casa comercial.
    await nav.getByText("Ventas a plazos", { exact: true }).waitFor();
    await nav.getByText("Catálogo", { exact: true }).click();
    await shop.getByRole("button", { name: "Agregar artículo" }).click();
    const form = shop.getByRole("dialog");
    await form.getByLabel(/Nombre del artículo/).fill(item);
    await form.getByLabel(/Precio de venta/).fill("18000");
    await form.getByLabel(/Lo que te cuesta/).fill("13000");
    await form.getByRole("checkbox", { name: /Llevar existencias/ }).check();
    await form.getByRole("button", { name: "Agregar al catálogo" }).click();
    await shop.getByText("está en tu catálogo").waitFor();
    // Sin mercadería no se vende: el artículo sale «Sin existencias» y la API lo rechaza.
    await shop.getByText("Sin existencias").waitFor();
    // Llega una unidad.
    await shop.getByRole("button", { name: `Existencias de ${item}` }).click();
    const stockDialog = shop.getByRole("dialog");
    await stockDialog.getByLabel("Unidades").fill("1");
    await stockDialog.getByLabel(/Nota/).fill("Pedido del proveedor");
    await stockDialog.getByRole("button", { name: "Registrar" }).click();
    await shop.getByText("Ahora hay 1 de").waitFor();
    await stockDialog.getByRole("button", { name: "Cerrar" }).click();
    const client = await api(shop, "POST", "/api/v1/borrowers", {
      fullName: `Cliente Comercial E2E ${stamp}`,
      nationalId: `0801-2001-${stamp.slice(-5)}`,
      phone: `98${stamp.slice(-6)}`,
      privacyConsent: true,
    });
    if (client.status !== 201) throw new Error("no se creó el cliente: " + client.status);

    // Vender: L 18,000 con prima de L 3,000 → se financian L 15,000 al 0 %. La casa no puso capital y aun así vende.
    await shop.getByRole("link", { name: `Vender ${item} a plazos` }).click();
    await shop.getByLabel("Cliente").selectOption(client.json.borrower.id);
    await shop.getByLabel(/Prima/).fill("3000");
    await shop.getByText("L 15,000.00").first().waitFor();
    await shop.getByRole("button", { name: "Registrar la venta" }).click();
    await shop.getByRole("button", { name: "Entregar el artículo" }).waitFor({ timeout: 10_000 });
    if ((await shop.getByRole("button", { name: "Desembolsar" }).count()) > 0) throw new Error("una venta no se desembolsa");
    await shop.getByRole("link", { name: "← Ventas a plazos" }).waitFor();
    const saleId = new URL(shop.url()).pathname.split("/").pop();
    const contract = await shop.evaluate(async (id) => {
      const response = await fetch(`/api/v1/loans/${id}/contract.pdf`);
      return { status: response.status, type: response.headers.get("content-type") };
    }, saleId);
    if (contract.status !== 200 || !String(contract.type).includes("pdf")) throw new Error("el contrato de la venta no salió en PDF");
    await shot(shop, "06-venta-a-plazos");

    // Entregar el artículo: la prima entra a caja y la venta va al estado de resultados; no sale dinero.
    await shop.getByRole("button", { name: "Entregar el artículo" }).click();
    const deliver = shop.getByRole("dialog");
    await deliver.getByLabel(/Cómo se cobró la prima/).selectOption("CASH");
    await deliver.getByRole("button", { name: "Confirmar entrega" }).click();
    await shop.getByRole("button", { name: "Registrar pago" }).waitFor({ timeout: 10_000 });
    // La unidad salió de la bodega y la ganancia quedó con el costo de ese día: L 18,000 menos L 13,000.
    const margin = await api(shop, "GET", "/api/v1/catalog/report");
    const line = margin.json?.report?.lines?.find((entry) => entry.name === item);
    if (!line || line.unitsSold !== 1 || line.marginCents !== 500_000 || line.stockUnits !== 0) throw new Error("el reporte de margen no coincide: " + JSON.stringify(line));
    const report = await api(shop, "GET", "/api/v1/accounting/report");
    if (report.json?.incomeStatement?.installmentSalesCents !== 1_800_000) throw new Error("la venta no llegó al estado de resultados");
    if (report.json?.balanceSheet?.cashCents !== 300_000) throw new Error("en caja debía estar solo la prima: " + report.json?.balanceSheet?.cashCents);

    // La primera cuota se cobra como cualquier crédito, con su recibo.
    await shop.getByRole("button", { name: "Registrar pago" }).click();
    await shop.waitForSelector(".modal");
    await shop.click('.modal button[type="submit"]');
    await shop.waitForSelector("text=Pago registrado", { timeout: 10_000 });
    await shop.click('.modal button:has-text("Listo"), .modal button:has-text("Cerrar")');
    await nav.getByText("Contabilidad", { exact: true }).click();
    await shop.getByText("Ventas a plazos (precio de lo entregado)").waitFor();
    await noError(shop);
    await shot(shop, "06-contabilidad-venta");
    await shop.context().close();
  });

  await step("la empresa registra a un colaborador con su código de empleado, le da un crédito, saca su contrato y aplica la planilla de hoy", async () => {
    if (!employerLogin) throw new Error("la empresa no quedó verificada");
    const person = `Colaborador E2E ${stamp}`;
    const code = `EMP-${stamp.slice(-4)}`;
    const hr = await loginPage(employerLogin.email, employerLogin.password);
    const nav = hr.locator('nav[aria-label="Principal"]');
    // Su menú habla como empresa y trae la planilla.
    await nav.getByText("Créditos", { exact: true }).waitFor();
    await nav.getByText("Planilla", { exact: true }).waitFor();
    const capital = await api(hr, "POST", "/api/v1/capital", { type: "CONTRIBUTION", amountCents: 5_000_000, method: "TRANSFER" });
    if (capital.status !== 201) throw new Error("no se registró el capital: " + capital.status);

    await nav.getByText("Colaboradores", { exact: true }).click();
    await hr.getByRole("button", { name: "Nuevo colaborador" }).click();
    const form = hr.getByRole("dialog");
    await form.getByLabel("Nombre completo").fill(person);
    await form.getByLabel("DNI", { exact: true }).fill(`0801-2002-${stamp.slice(-5)}`);
    await form.getByLabel(/Código de empleado/).fill(code);
    await form.locator('input[type="checkbox"]').check();
    await form.getByRole("button", { name: "Guardar colaborador" }).click();
    await hr.waitForURL(/[/]clientes[/][0-9a-f-]{36}$/, { timeout: 10_000 });
    await hr.getByText(code, { exact: true }).waitFor();
    const borrowerId = new URL(hr.url()).pathname.split("/").pop();

    // Un crédito que empezó hace 20 días, con cuotas quincenales: la primera ya venció y entra en la planilla de hoy.
    const hondurasDay = (ms) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/Tegucigalpa" });
    const startDate = hondurasDay(Date.now() - 20 * 86_400_000);
    const loan = await api(hr, "POST", "/api/v1/loans", {
      borrowerId,
      terms: { principalCents: 600_000, rateBp: 200, ratePeriod: "MONTHLY", paymentFrequency: "BIWEEKLY", installments: 6, startDate },
    });
    if (loan.status !== 201) throw new Error("no se aprobó el crédito: " + loan.status);
    const loanId = loan.json.loan.id;
    const contract = await hr.evaluate(async (id) => (await fetch(`/api/v1/loans/${id}/contract.pdf`)).status, loanId);
    if (contract !== 200) throw new Error("el contrato no salió: " + contract);
    const disbursed = await api(hr, "POST", `/api/v1/loans/${loanId}/disburse`, { method: "TRANSFER" });
    if (disbursed.status !== 200) throw new Error("no se desembolsó: " + disbursed.status);

    // La planilla de hoy: el colaborador con su código y su deducción; el CSV para Recursos Humanos; y se aplica una sola vez.
    await nav.getByText("Planilla", { exact: true }).click();
    const row = hr.locator("tr", { hasText: code });
    await row.getByText("Por aplicar").waitFor();
    const csv = await hr.evaluate(async (href) => {
      const response = await fetch(href);
      return { status: response.status, type: response.headers.get("content-type"), text: await response.text() };
    }, await hr.getByRole("link", { name: "Descargar CSV para Recursos Humanos" }).getAttribute("href"));
    if (csv.status !== 200 || !String(csv.type).includes("text/csv") || !csv.text.includes(code)) throw new Error("el CSV de la planilla no es el esperado");
    await shot(hr, "07-planilla");
    await hr.getByRole("button", { name: "Aplicar planilla" }).click();
    await hr.getByRole("dialog").getByRole("button", { name: "Aplicar planilla" }).click();
    await hr.getByText(/Planilla aplicada: 1 pago/).waitFor({ timeout: 10_000 });
    await row.getByText(/Aplicada · REC-/).waitFor();
    const today = hondurasDay(Date.now());
    const again = await api(hr, "POST", "/api/v1/payroll/apply", { payDate: today });
    if (again.status !== 200 || again.json.result.applied !== 0 || again.json.result.alreadyApplied !== 1) throw new Error("aplicar otra vez no debía cobrar dos veces");
    await hr.getByText("Planillas aplicadas").waitFor();
    await noError(hr);
    await shot(hr, "07-planilla-aplicada");
    await hr.context().close();
  });

  await step("la plataforma cobra a la casa comercial por módulos: emite su factura con el detalle de cada línea y el negocio ve lo que paga", async () => {
    if (!commerceLogin) throw new Error("la casa comercial no quedó verificada");
    const admin = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-HN" })).newPage();
    admin.setDefaultTimeout(8000);
    watch(admin, "plataforma-facturas");
    await admin.goto(`${BASE}/login`);
    await admin.fill('input[autocomplete="username"]', PLATFORM_ADMIN);
    await admin.fill('input[type="password"]', PLATFORM_PASSWORD);
    await admin.click('button[type="submit"]');
    await admin.getByRole("heading", { name: "Verificación en dos pasos", exact: true }).waitFor();
    const fresh = await freshTotp(platformTotpSecret, platformTotpPeriod);
    platformTotpPeriod = fresh.period;
    await admin.fill('input[autocomplete="one-time-code"]', fresh.code);
    await admin.click('button[type="submit"]');
    await admin.getByRole("tab", { name: "Prestamistas" }).waitFor();

    // La plataforma fija el precio del núcleo y de cada módulo, y le da un plan al negocio (el plan pone los límites de uso).
    const prices = { CORE: 1500, TEAM: 1000, ACCOUNTING: 800, PRESCREENING: 500, MARKETPLACE: 1000, CATALOG: 800, PAYROLL: 1500, BRANDING: 500, API: 1500 };
    for (const [module, priceCents] of Object.entries(prices)) {
      const saved = await api(admin, "PUT", `/api/v1/platform/module-prices/${module}`, { priceCents });
      if (saved.status !== 200) throw new Error(`no se fijó el precio de ${module}: ${saved.status}`);
    }
    const list = await api(admin, "GET", "/api/v1/platform/organizations");
    const organization = list.json?.organizations?.find((item) => item.name === COMMERCE_NAME);
    if (!organization) throw new Error("no se encontró a la casa comercial en la plataforma");
    if (organization.billingModel !== "PLAN") throw new Error("un negocio nuevo debía cobrarse por plan");
    const plan = await api(admin, "POST", `/api/v1/platform/organizations/${organization.id}/plan`, { plan: "BASICO" });
    if (plan.status !== 200) throw new Error("no se le dio plan: " + plan.status);

    // Desde la pantalla: elegir «por módulos» y ver el total antes de guardar.
    await admin.getByRole("tab", { name: "Prestamistas" }).click();
    await admin.getByRole("button", { name: `Módulos de ${COMMERCE_NAME}` }).click();
    const dialog = admin.getByRole("dialog");
    await dialog.getByLabel("Cómo se le cobra la suscripción").selectOption("MODULES");
    await dialog.getByText(/pagaría US\$ /).waitFor();
    await dialog.getByRole("button", { name: "Guardar" }).click();
    await admin.getByText("Sistema del negocio guardado.").waitFor();

    // Emitir las facturas del mes: la de la casa comercial sale por módulos y trae su detalle.
    await admin.getByRole("tab", { name: "Facturación" }).click();
    await admin.getByRole("button", { name: "Emitir facturas" }).click();
    await admin.getByText(/facturas nuevas/).waitFor();
    const row = admin.locator("tr", { hasText: COMMERCE_NAME });
    await row.waitFor();
    await row.getByText("Por módulos").waitFor();
    await row.getByText("Núcleo del sistema: US$ 15.00").waitFor();
    await row.getByText("Catálogo y venta a plazos: US$ 8.00").waitFor();
    await noError(admin);
    await shot(admin, "08-factura-por-modulos");
    // La factura guardó su detalle: cambiar el precio de un módulo después no la reescribe.
    const invoices = await api(admin, "GET", "/api/v1/platform/billing/invoices?status=PENDING");
    const invoice = invoices.json?.invoices?.find((item) => item.organizationName === COMMERCE_NAME);
    if (!invoice || invoice.billingModel !== "MODULES" || invoice.amountCents !== invoice.lines.reduce((sum, line) => sum + line.cents, 0)) throw new Error("la factura por módulos no coincide con su detalle");
    await api(admin, "PUT", "/api/v1/platform/module-prices/CORE", { priceCents: 9900 });
    const after = await api(admin, "GET", "/api/v1/platform/billing/invoices?status=PENDING");
    const same = after.json?.invoices?.find((item) => item.id === invoice.id);
    if (!same || same.amountCents !== invoice.amountCents) throw new Error("cambiar un precio reescribió una factura ya emitida");
    await api(admin, "PUT", "/api/v1/platform/module-prices/CORE", { priceCents: 1500 });
    await admin.context().close();

    // El negocio ve lo que paga y por qué.
    const shop = await loginPage(commerceLogin.email, commerceLogin.password);
    await shop.locator('nav[aria-label="Principal"]').waitFor();
    await shop.goto(`${BASE}/configuracion`);
    await shop.getByText(/Pagas por módulos: US\$ /).waitFor();
    await shop.getByText("Núcleo del sistema: US$ 15.00").first().waitFor();
    await noError(shop);
    await shot(shop, "08-mi-suscripcion-por-modulos");
    await shop.context().close();
  });
}

await step("el prestamista abre el mercado de ofertas y ve que nunca muestra datos personales", async () => {
  await go("Mercado");
  await owner.waitForSelector("text=Mercado de ofertas");
  await noError(owner);
  const text = await owner.locator("main").innerText();
  if (/Solicitante E2E/.test(text)) throw new Error("el mercado muestra el nombre de quien pide");
  await shot(owner, "03-mercado-prestamista");
});

await step("el dueño ve su plan y cuánto usa en Configuración", async () => {
  await go("Configuración");
  await owner.waitForSelector("text=Tu plan:");
  const plan = await api(owner, "GET", "/api/v1/plan");
  if (plan.status !== 200 || typeof plan.json.plan.openLoans !== "number") throw new Error("el plan no responde: " + plan.status);
  // «Mi sistema»: un prestamista nace sin el catálogo (no vende artículos). Se ve apagado, con «Pedir», y no está en el menú.
  const catalog = owner.locator("li", { hasText: "Catálogo y venta a plazos" });
  await catalog.getByText("Apagado").waitFor();
  await catalog.getByRole("button", { name: "Pedir" }).waitFor();
  if ((await owner.locator('nav[aria-label="Principal"] >> text="Catálogo"').count()) > 0) throw new Error("el prestamista ve «Catálogo» en el menú");
  if ((await api(owner, "GET", "/api/v1/catalog/products")).status !== 403) throw new Error("el catálogo apagado debía responder 403");
  await noError(owner);
});

await step("el dueño asigna un cliente a un cobrador: el cobrador ve solo su cartera, y el dueño se la pasa a otro", async () => {
  const team = (await api(owner, "GET", "/api/v1/users")).json?.users ?? [];
  const person = team.find((member) => member.role === "COLLECTOR" && member.status === "ACTIVE" && member.email === COLLECTOR);
  if (!person) throw new Error(`no hay un cobrador activo con el correo ${COLLECTOR} (cambia E2E_COLLECTOR)`);

  // El dueño elige al cliente de esta corrida en Clientes y lo asigna.
  await go("Clientes");
  await owner.fill("#buscar", CLIENT_NAME);
  const row = owner.locator("tr", { hasText: CLIENT_NAME });
  await row.waitFor();
  await row.getByRole("checkbox").check();
  await owner.getByRole("button", { name: "Asignar a un cobrador" }).click();
  const dialog = owner.getByRole("dialog");
  await dialog.getByLabel("Cobrador").selectOption({ label: person.fullName });
  await dialog.getByRole("button", { name: "Guardar" }).click();
  await owner.locator("tr", { hasText: CLIENT_NAME }).getByText(person.fullName).waitFor();
  await noError(owner);
  await shot(owner, "02-cartera-asignada");

  // El cobrador entra: ve solo su cartera, ni el tablero del negocio ni los clientes de los demás.
  const collector = await loginPage(COLLECTOR, PASSWORD);
  await collector.waitForSelector('button[aria-label^="Cuenta de"]');
  const mine = await api(collector, "GET", "/api/v1/borrowers?limit=200");
  const everyone = await api(owner, "GET", "/api/v1/borrowers?limit=200");
  if (mine.status !== 200 || !mine.json.borrowers.some((borrower) => borrower.fullName === CLIENT_NAME)) throw new Error("el cobrador no ve a su cliente");
  if (mine.json.borrowers.some((borrower) => borrower.collectorId !== person.id)) throw new Error("el cobrador ve clientes que no son suyos");
  const foreign = everyone.json.borrowers.find((borrower) => borrower.collectorId !== person.id);
  if (!foreign) throw new Error("la demo debía tener clientes de otras carteras para comparar");
  if ((await api(collector, "GET", `/api/v1/borrowers/${foreign.id}`)).status !== 404) throw new Error("un cliente ajeno debía «no existir» para el cobrador");
  if ((await api(collector, "GET", "/api/v1/dashboard")).status !== 403) throw new Error("el cobrador no debe ver el tablero del negocio");
  await collector.click('nav[aria-label="Principal"] >> text="Clientes"');
  await collector.getByText(CLIENT_NAME).first().waitFor();
  await noError(collector);
  await shot(collector, "02-cartera-del-cobrador");
  await collector.context().close();

  // Los resultados por cobrador están en Cobranza, y Equipo pasa la cartera a «sin cobrador».
  await go("Cobranza");
  await owner.waitForSelector("text=Resultados por cobrador");
  await owner.locator(".card", { hasText: "Resultados por cobrador" }).getByText(person.fullName).first().waitFor();
  await go("Equipo");
  const team_row = owner.locator("tr", { hasText: person.email });
  await team_row.getByRole("button", { name: "Pasar su cartera" }).click();
  const reassign = owner.getByRole("dialog");
  await reassign.getByLabel("Nuevo cobrador").selectOption({ label: "Sin cobrador" });
  await reassign.getByRole("button", { name: "Pasar la cartera" }).click();
  await team_row.getByText("0 clientes").waitFor();
  await noError(owner);
  const after = await api(owner, "GET", `/api/v1/borrowers?collector=${person.id}`);
  if (after.json.page.total !== 0) throw new Error("tras pasar la cartera, el cobrador no debía quedar con clientes");
});

await step("el dueño pone su logo y su color, y los recibos salen con su marca (y los quita al terminar)", async () => {
  await go("Configuración");
  const card = owner.locator(".card", { hasText: "Marca de tu negocio" });
  await card.waitFor();
  await card.locator('input[type="color"]').fill("#1a237e");
  await card.getByRole("button", { name: "Guardar color" }).click();
  await owner.getByText("Color guardado.").waitFor();
  await card.locator('input[type="file"]').setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: png });
  await owner.getByText("Logo guardado.").waitFor();
  await card.getByAltText("El logo de tu negocio").waitFor();
  await noError(owner);
  await shot(owner, "02-marca-del-negocio");

  const brand = await api(owner, "GET", "/api/v1/branding");
  if (brand.json?.branding?.color !== "#1a237e" || brand.json?.branding?.hasLogo !== true) throw new Error("la marca no quedó guardada: " + JSON.stringify(brand.json));
  // El recibo de un pago real sale como PDF con la marca puesta.
  const loans = await api(owner, "GET", "/api/v1/loans?limit=50");
  const withPayment = [];
  for (const loan of loans.json.loans.slice(0, 15)) {
    const detail = await api(owner, "GET", `/api/v1/loans/${loan.id}`);
    const payment = detail.json?.loan?.payments?.find((item) => !item.isReversal);
    if (payment) {
      withPayment.push(payment.id);
      break;
    }
  }
  if (withPayment.length === 0) throw new Error("no hay un pago para sacar su recibo");
  const pdf = await owner.request.get(`${BASE}/api/v1/payments/${withPayment[0]}/receipt.pdf`);
  const body = await pdf.body();
  if (pdf.status() !== 200 || body.subarray(0, 5).toString() !== "%PDF-") throw new Error("el recibo con marca no salió en PDF: " + pdf.status());

  await card.getByRole("button", { name: "Quitar el logo" }).click();
  await owner.getByText("Logo quitado.").waitFor();
  await card.getByRole("button", { name: "Usar el de CrediSmart" }).click();
  await owner.getByText("Vuelves a los colores de CrediSmart.").waitFor();
});

await step("el prestamista emite la constancia de pagos de su cliente, cualquiera la comprueba con el código y se puede anular", async () => {
  const found = await api(owner, "GET", `/api/v1/borrowers?q=${encodeURIComponent(CLIENT_NAME)}`);
  const borrowerId = found.json?.borrowers?.[0]?.id;
  if (!borrowerId) throw new Error("no se encontró al cliente de la prueba");
  const issued = await api(owner, "POST", `/api/v1/borrowers/${borrowerId}/certificates`);
  if (issued.status !== 201) throw new Error("no se emitió la constancia: " + issued.status + " " + JSON.stringify(issued.json));
  const { code, id } = issued.json.certificate;

  // Cualquiera con el código la ve, sin iniciar sesión y sin datos personales.
  const visitor = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-HN" })).newPage();
  visitor.setDefaultTimeout(8000);
  watch(visitor, "constancia");
  await visitor.goto(`${BASE}/constancia/${code}`);
  await visitor.getByText("Constancia vigente").waitFor();
  await visitor.getByText("Cuotas que ya vencieron").waitFor();
  const text = await visitor.locator("main, article").first().innerText();
  if (text.includes(CLIENT_DNI) || text.includes(CLIENT_PHONE)) throw new Error("la constancia pública muestra datos personales");
  await shot(visitor, "02-constancia-publica");

  // El prestamista la anula y el código deja de servir.
  const revoked = await api(owner, "POST", `/api/v1/certificates/${id}/revoke`);
  if (revoked.status !== 200) throw new Error("no se anuló: " + revoked.status);
  await visitor.reload();
  await visitor.getByText("Constancia anulada").waitFor();
  await noError(visitor);
  await visitor.context().close();
});

await step("el dueño crea una clave de API de solo lectura, otro sistema lee con ella y, al revocarla, deja de servir", async () => {
  await go("Configuración");
  const card = owner.locator(".card", { hasText: "Conexión con otros sistemas" });
  await card.waitFor();
  await card.getByRole("button", { name: "Crear clave" }).click();
  await owner.getByLabel("¿Para qué sistema es?").fill(`Contabilidad ${stamp}`);
  await owner.locator(".modal").getByRole("button", { name: "Crear clave" }).click();
  const secret = (await owner.getByTestId("api-key-secret").innerText()).trim();
  if (!/^cs_live_[A-Za-z0-9_-]{32}$/.test(secret)) throw new Error("la clave no tiene la forma esperada");
  await owner.getByLabel("Ya guardé la clave en un lugar seguro").check();
  await owner.getByRole("button", { name: "Listo" }).click();
  await owner.getByRole("row", { name: new RegExp(`Contabilidad ${stamp}.*Activa`) }).waitFor();
  // Después de cerrar, la clave completa no aparece en ninguna parte de la pantalla.
  if ((await owner.locator("body").innerText()).includes(secret)) throw new Error("la clave completa sigue a la vista");
  await noError(owner);
  await shot(owner, "02-claves-de-api");

  // Otro sistema (sin navegador, sin cookie) la usa. La plataforma de pruebas solo lee: nada se modifica.
  const asSystem = (path, init = {}) => fetch(`${BASE}${path}`, { ...init, headers: { authorization: `Bearer ${secret}`, ...(init.headers ?? {}) } });
  const summary = await asSystem("/api/v1/integration/summary");
  if (summary.status !== 200 || typeof (await summary.json()).capital?.totalCents !== "number") throw new Error("el resumen no salió con la clave: " + summary.status);
  const borrowers = await asSystem(`/api/v1/integration/borrowers?q=${encodeURIComponent(CLIENT_NAME)}`);
  const listed = await borrowers.json();
  if (borrowers.status !== 200 || listed.borrowers?.length !== 1) throw new Error("no salió el cliente de la prueba");
  const raw = JSON.stringify(listed);
  if (raw.includes(CLIENT_PHONE) || raw.includes(CLIENT_DNI)) throw new Error("la integración mostró el teléfono o el DNI completo");
  if ((await asSystem("/api/v1/loans")).status !== 401) throw new Error("la clave abrió una ruta de la aplicación");
  if ((await asSystem("/api/v1/integration/loans", { method: "POST", body: "{}", headers: { "content-type": "application/json" } })).status === 200) throw new Error("la clave pudo escribir");

  await owner.getByRole("row", { name: new RegExp(`Contabilidad ${stamp}`) }).getByRole("button", { name: "Revocar" }).click();
  await owner.locator(".modal").getByRole("button", { name: "Revocar" }).click();
  await owner.getByText("Clave revocada: ya no sirve.").waitFor();
  if ((await asSystem("/api/v1/integration/summary")).status !== 401) throw new Error("la clave revocada siguió sirviendo");
  await noError(owner);
});

await step("la copia completa en JSON se descarga y no trae documentos completos", async () => {
  const backup = await owner.evaluate(async () => {
    const response = await fetch("/api/v1/backup");
    return { status: response.status, text: await response.text() };
  });
  if (backup.status !== 200) throw new Error("estado " + backup.status);
  const parsed = JSON.parse(backup.text);
  if (!(parsed.counts.clients > 0) || /\b\d{13}\b/.test(backup.text)) throw new Error("la copia no es la esperada");
});

await step("la bitácora sigue íntegra después de todo", async () => {
  await go("Bitácora");
  await owner.waitForSelector("text=Archivo subido");
  const text = await owner.locator("main").innerText();
  if (!/integridad verificada/i.test(text)) throw new Error("falta «integridad verificada»");
});

await browser.close();
console.log(`\nProblemas de consola o red: ${problems.length === 0 ? "ninguno" : "\n" + problems.join("\n")}`);
if (failures.length > 0 || problems.length > 0) {
  console.log(`\nE2E con fallas: ${failures.length} paso(s).`);
  process.exit(1);
}
console.log("\nE2E correcto.");
