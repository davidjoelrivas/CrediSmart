import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("la presentación se genera completa: 20 diapositivas, todas las capturas y el código de verificación del curso", () => {
  execFileSync(process.execPath, [join(root, "scripts", "build-presentation.mjs")], { cwd: root });
  const html = readFileSync(join(root, "docs", "presentacion.html"), "utf8");

  assert.equal((html.match(/<section class="slide/g) ?? []).length, 20);
  assert.equal((html.match(/<section class="slide[^"]*active/g) ?? []).length, 1, "solo la primera empieza visible");
  assert.ok((html.match(/LEARN-CAP-00A9235F/g) ?? []).length >= 3, "el código de verificación del curso no puede faltar");
  // Cada captura quedó incrustada (el archivo se abre sin internet).
  assert.equal((html.match(/<img class="shot"[^>]+src="data:image\/png;base64,/g) ?? []).length, (html.match(/<img class="shot"/g) ?? []).length);
  assert.doesNotMatch(html, /src="https?:/, "nada se carga de internet");
});
