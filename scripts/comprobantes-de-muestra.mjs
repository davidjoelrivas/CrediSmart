/**
 * Comprobantes de muestra para probar el lector (OCR) sin usar los de una persona real.
 *
 * Genera ocho imágenes de comprobantes INVENTADOS (bancos, cuentas, nombres y números ficticios) con distintos estilos: aplicación de
 * transferencia, boleta de depósito, ticket angosto, billetera móvil, foto torcida y con ruido, texto gris claro, montos grandes. Sirven
 * para tres cosas: probar el lector en el navegador (súbelas en «Reportar un pago»), medir cuánto acierta el lector con
 * `--leer`, y detectar si un cambio del lector empeora algo.
 *
 * Uso (desde la raíz del repositorio):
 *   node scripts/comprobantes-de-muestra.mjs            genera las imágenes y `esperado.json` en docs/muestras/comprobantes/
 *   node scripts/comprobantes-de-muestra.mjs --leer     lee cada imagen con Tesseract y compara con lo esperado (tarda ~1 minuto)
 *
 * Para generar necesita un navegador instalado (Edge o Chrome). Si no lo encuentra, indica la ruta en la variable BROWSER_PATH.
 * Para `--leer` hace falta haber corrido `pnpm install` (el lector está en apps/web), la carpeta apps/web/public/ocr (la crea `pnpm --filter
 * @app/web build` o `dev`) y Node 22.18 o más nuevo. Con VER_TEXTO=1 muestra también el texto crudo que leyó Tesseract.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, "..");
const carpeta = resolve(raiz, "docs/muestras/comprobantes");

/** `amountCents`, `paidOn` y `reference` son lo que el lector DEBE sugerir; el resto es el dibujo del comprobante. */
export const MUESTRAS = [
  {
    archivo: "01-transferencia-app.png",
    descripcion: "Pantalla de una aplicación bancaria: transferencia exitosa, monto con coma de miles y saldo al final.",
    amountCents: 235000, paidOn: "2026-12-03", reference: "7741209",
    html: `<div style="width:620px;padding:36px;font:28px/1.7 Arial;color:#12263a"><b style="font-size:34px;color:#0b5394">Banco Ejemplo</b><br>Transferencia exitosa<hr>Fecha: 03/12/2026<br>Monto: L 2,350.00<br>Número de referencia: 7741209<br>Cuenta origen: ****4821<br>Saldo disponible: L 18,420.15</div>`,
  },
  {
    archivo: "02-boleta-deposito.png",
    descripcion: "Boleta de depósito de ventanilla: fecha con año primero, «Lps.» y número de transacción.",
    amountCents: 120000, paidOn: "2026-12-04", reference: "55120987",
    html: `<div style="width:640px;padding:34px;font:27px/1.7 'Times New Roman';color:#222;background:#fffdf3"><b style="font-size:32px">COOPERATIVA EJEMPLO</b><br>BOLETA DE DEPÓSITO<hr>Fecha 2026-12-04<br>Valor depositado Lps. 1,200.00<br>No. de transacción 55120987<br>Cajero 07</div>`,
  },
  {
    archivo: "03-fecha-en-letras.png",
    descripcion: "Fecha escrita con el mes en letras, una comisión aparte y el monto como «Total transferido».",
    amountCents: 500000, paidOn: "2026-12-05", reference: "TRX-889900",
    html: `<div style="width:640px;padding:34px;font:27px/1.7 Verdana;color:#1b1b1b"><b style="font-size:31px">Financiera Muestra</b><br>Comprobante de transferencia<hr>5 de diciembre de 2026<br>Total transferido: L. 5,000.00<br>Comisión: L 15.00<br>Operación: TRX-889900</div>`,
  },
  {
    archivo: "04-billetera-movil.png",
    descripcion: "Billetera móvil: «Pago enviado», fecha con mes abreviado y código de confirmación.",
    amountCents: 80000, paidOn: "2026-12-06", reference: "658420",
    html: `<div style="width:560px;padding:34px;font:28px/1.7 'Trebuchet MS';color:#fff;background:#2b2d6e"><b style="font-size:32px">Billetera Ejemplo</b><br>Pago enviado<br><span style="font-size:44px">L 800.00</span><br>06 dic 2026, 10:42 AM<br>Confirmación: 658420</div>`,
  },
  {
    archivo: "05-ticket-angosto.png",
    descripcion: "Ticket estrecho de letra monoespaciada, como el de un cajero automático.",
    amountCents: 150000, paidOn: "2026-11-28", reference: "30091275",
    html: `<div style="width:380px;padding:26px;font:24px/1.55 'Courier New',monospace;color:#111;background:#fafafa">CAJERO AUTOMATICO<br>BANCO EJEMPLO<br>--------------------<br>FECHA 28/11/2026<br>HORA 14:05<br>TRANSFERENCIA<br>MONTO L 1,500.00<br>REFERENCIA 30091275<br>SALDO L 4,220.80<br>--------------------</div>`,
  },
  {
    archivo: "06-foto-torcida.jpg",
    descripcion: "Foto de un comprobante impreso, con una pequeña inclinación y ruido, guardada como JPG.",
    amountCents: 320000, paidOn: "2026-12-02", reference: "90417733",
    html: `<div style="width:700px;padding:44px 40px;font:28px/1.7 Georgia;color:#222;background:#f4f1e8;transform:rotate(-1.6deg);margin:34px;box-shadow:0 0 24px #0005"><b style="font-size:32px">BANCO MUESTRA DEL OCCIDENTE</b><br>Recibo de transferencia<hr>Fecha: 02/12/2026<br>Monto transferido: L 3,200.00<br>Referencia: 90417733<br>Saldo: L 10,845.10</div>`,
    ruido: true,
  },
  {
    archivo: "07-texto-gris-claro.png",
    descripcion: "Captura con letra gris sobre blanco (poco contraste) y los datos en columnas.",
    amountCents: 45050, paidOn: "2026-12-01", reference: "20481156",
    html: `<div style="width:640px;padding:34px;font:27px/1.8 Arial;color:#666"><b style="font-size:31px;color:#444">Banco Ejemplo Móvil</b><br>Detalle del movimiento<hr><table style="font:inherit;width:100%"><tr><td>Fecha</td><td align=right>01/12/2026</td></tr><tr><td>Monto</td><td align=right>L 450.50</td></tr><tr><td>Referencia</td><td align=right>20481156</td></tr><tr><td>Comisión</td><td align=right>L 0.00</td></tr></table></div>`,
  },
  {
    archivo: "08-monto-grande.png",
    descripcion: "Monto grande con espacio entre miles y la palabra «Referencia» sola en una línea.",
    amountCents: 1250000, paidOn: "2026-11-30", reference: "11203948",
    html: `<div style="width:640px;padding:34px;font:28px/1.7 Arial;color:#10241f"><b style="font-size:32px">Banco de Muestra</b><br>Depósito en cuenta<hr>Fecha: 30/11/2026<br>Monto: L 12 500.00<br>Referencia<br>11203948<br>Disponible: L 31 000.00</div>`,
  },
];

async function generar() {
  const { chromium } = createRequire(resolve(raiz, "package.json"))("playwright-core");
  const candidatos = [process.env.BROWSER_PATH, "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome", "/usr/bin/chromium"];
  const executablePath = candidatos.find((ruta) => ruta && existsSync(ruta));
  if (!executablePath) throw new Error("No encontré un navegador. Indica su ruta en la variable BROWSER_PATH.");
  mkdirSync(carpeta, { recursive: true });
  const browser = await chromium.launch({ executablePath });
  try {
    for (const muestra of MUESTRAS) {
      const page = await (await browser.newContext({ viewport: { width: 760, height: 560 }, deviceScaleFactor: 2 })).newPage();
      const ruido = muestra.ruido
        ? `<svg style="position:fixed;inset:0;width:100%;height:100%;mix-blend-mode:multiply;opacity:.35" xmlns="http://www.w3.org/2000/svg"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="1.4" numOctaves="2" seed="7"/><feColorMatrix values="0 0 0 0 .3  0 0 0 0 .3  0 0 0 0 .3  0 0 0 .9 0"/></filter><rect width="100%" height="100%" filter="url(#n)"/></svg>`
        : "";
      await page.setContent(`<body style="margin:0;background:#fff">${muestra.html}${ruido}</body>`);
      const esJpg = muestra.archivo.endsWith(".jpg");
      const imagen = await page.locator("body > div").first().screenshot(esJpg ? { type: "jpeg", quality: 72 } : { type: "png" });
      writeFileSync(resolve(carpeta, muestra.archivo), imagen);
      await page.context().close();
    }
  } finally {
    await browser.close();
  }
  const esperado = Object.fromEntries(MUESTRAS.map(({ archivo, descripcion, amountCents, paidOn, reference }) => [archivo, { descripcion, amountCents, paidOn, reference }]));
  writeFileSync(resolve(carpeta, "esperado.json"), `${JSON.stringify(esperado, null, 2)}\n`);
  console.log(`Listo: ${MUESTRAS.length} imágenes y esperado.json en ${carpeta}`);
}

async function leer() {
  const web = createRequire(resolve(raiz, "apps/web/package.json"));
  const { createWorker } = await import(pathToFileURL(web.resolve("tesseract.js")).href);
  // El interpretador de texto es TypeScript sin tipos especiales: Node (22.18 o más) lo importa directo, igual que lo usa la aplicación.
  const { parseVoucher } = await import(pathToFileURL(resolve(raiz, "apps/web/src/lib/voucher-parser.ts")).href);
  const esperado = JSON.parse(readFileSync(resolve(carpeta, "esperado.json"), "utf8"));
  const lang = resolve(raiz, "apps/web/public/ocr/lang");
  const worker = await createWorker("spa", 1, { langPath: lang, gzip: true, cachePath: resolve(raiz, "apps/web/node_modules/.cache/ocr") });
  let aciertos = 0;
  let total = 0;
  try {
    for (const [archivo, dato] of Object.entries(esperado)) {
      const { data } = await worker.recognize(readFileSync(resolve(carpeta, archivo)));
      const sugerido = parseVoucher(data.text, new Date().toISOString().slice(0, 10));
      const resultado = [
        ["monto", sugerido.amountCents, dato.amountCents],
        ["fecha", sugerido.paidOn, dato.paidOn],
        ["referencia", sugerido.reference, dato.reference],
      ];
      console.log(`\n${archivo}`);
      for (const [campo, leido, correcto] of resultado) {
        total += 1;
        const bien = leido === correcto;
        aciertos += bien ? 1 : 0;
        console.log(`  ${bien ? "✓" : "✗"} ${campo}: ${leido ?? "(vacío)"}${bien ? "" : `  (debía ser ${correcto})`}`);
      }
      if (process.env.VER_TEXTO) console.log(data.text.replace(/^/gm, "    | "));
    }
  } finally {
    await worker.terminate();
  }
  console.log(`\nAciertos: ${aciertos} de ${total}`);
  process.exitCode = aciertos === total ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await (process.argv.includes("--leer") ? leer() : generar());
}
