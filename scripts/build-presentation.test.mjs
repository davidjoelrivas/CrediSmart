import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("la presentación se genera completa: 23 diapositivas, todas las capturas y el código de verificación del curso", () => {
  execFileSync(process.execPath, [join(root, "scripts", "build-presentation.mjs")], { cwd: root });
  const html = readFileSync(join(root, "docs", "presentacion.html"), "utf8");

  assert.equal((html.match(/<section class="slide/g) ?? []).length, 23);
  assert.equal((html.match(/<section class="slide[^"]*active/g) ?? []).length, 1, "solo la primera empieza visible");
  assert.ok((html.match(/LEARN-CAP-00A9235F/g) ?? []).length >= 3, "el código de verificación del curso no puede faltar");
  // Cada captura quedó incrustada (el archivo se abre sin internet).
  assert.equal((html.match(/<img class="shot"[^>]+src="data:image\/png;base64,/g) ?? []).length, (html.match(/<img class="shot"/g) ?? []).length);
  assert.doesNotMatch(html, /src="https?:/, "nada se carga de internet");
});

test("cumple lo que pide el entregable 14: un solo archivo, 8 secciones, 3 visuales, 700 palabras, responsive y enlaces", () => {
  const html = readFileSync(join(root, "docs", "presentacion.html"), "utf8");

  // Las 8 secciones, cada una con su identificador y su título.
  const secciones = { problema: /problema/i, solucion: /soluci/i, funcionalidades: /funcionalidades/i, arquitectura: /arquitectura/i, tecnologias: /tecnolog/i, manual: /manual de uso paso a paso/i, cliente: /cliente/i, autor: /autor/i };
  for (const [id, titulo] of Object.entries(secciones)) {
    const match = html.match(new RegExp(`<section class="slide[^"]*" id="${id}">\\s*<h2>([^<]+)</h2>`));
    assert.ok(match, `falta la sección «${id}»`);
    assert.match(match[1], titulo);
  }

  // Autocontenido: nada de CSS ni JS de terceros.
  assert.doesNotMatch(html, /<link[^>]+href=/i);
  assert.doesNotMatch(html, /<script[^>]+src=/i);
  assert.doesNotMatch(html, /@import|url\(\s*["']?https?:/i);
  assert.match(html, /<meta name="viewport"/);

  // Al menos 3 visuales embebidos y 700 palabras de contenido real (sin estilos, scripts ni imágenes).
  assert.ok((html.match(/src="data:image\//g) ?? []).length >= 3);
  const texto = html.replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " ");
  assert.ok(texto.split(/\s+/).filter(Boolean).length >= 700);

  // Enlaces al producto en vivo y al repositorio.
  assert.match(html, /<a href="https:\/\/credismart-98y5\.onrender\.com">/);
  assert.match(html, /<a href="https:\/\/github\.com\/davidjoelrivas\/CrediSmart">/);
});
