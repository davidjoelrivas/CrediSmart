// Copia a public/ocr lo que necesita el lector de comprobantes (Tesseract): el trabajador, el motor y el idioma.
// Todo se sirve desde este mismo sitio (nada se descarga de otro dominio: la política de seguridad solo deja cargar de aquí) y se
// lee en el navegador de la persona. Los archivos salen de node_modules (versiones fijadas en package.json), no se guardan en git.
import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const target = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "ocr");
const packageDir = (name) => dirname(require.resolve(`${name}/package.json`));

const tesseract = packageDir("tesseract.js");
const core = packageDir("tesseract.js-core");
const spanish = packageDir("@tesseract.js-data/spa");

const files = [
  [join(tesseract, "dist", "worker.min.js"), "worker.min.js"],
  // Tres motores: del más rápido (SIMD relajado: teléfonos y computadoras recientes) al común (equipos viejos); el lector elige el mejor que el
  // navegador soporte. Solo se descarga el elegido.
  [join(core, "tesseract-core-relaxedsimd-lstm.wasm.js"), "tesseract-core-relaxedsimd-lstm.wasm.js"],
  [join(core, "tesseract-core-simd-lstm.wasm.js"), "tesseract-core-simd-lstm.wasm.js"],
  [join(core, "tesseract-core-lstm.wasm.js"), "tesseract-core-lstm.wasm.js"],
  [join(spanish, "4.0.0_best_int", "spa.traineddata.gz"), join("lang", "spa.traineddata.gz")],
];

rmSync(target, { recursive: true, force: true });
mkdirSync(join(target, "lang"), { recursive: true });
for (const [from, name] of files) {
  if (!existsSync(from)) {
    throw new Error(`Falta ${from}: corre «pnpm install» antes de construir.`);
  }
  copyFileSync(from, join(target, name));
}
console.log(`OCR: ${files.length} archivos copiados a public/ocr`);
