import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

/**
 * Cada acción de los flujos de GitHub debe ir fijada por la huella (SHA) de un commit, no por una etiqueta como «@v7»: una etiqueta se
 * puede mover, y quien controla esa acción podría cambiar lo que corre con nuestros permisos. Dependabot mantiene las huellas al día
 * (mira .github/dependabot.yml) y el comentario al final de la línea dice a qué versión corresponde.
 */
const directory = ".github/workflows";

test("todas las acciones de los flujos están fijadas por su SHA, con la versión en un comentario", () => {
  const unpinned = [];
  let found = 0;
  for (const file of readdirSync(directory).filter((name) => name.endsWith(".yml"))) {
    readFileSync(`${directory}/${file}`, "utf8")
      .split(/\r?\n/)
      .forEach((line, index) => {
        const match = /\buses:\s*(\S+)@(\S+)(.*)$/.exec(line);
        if (!match || match[1].startsWith("./")) return;
        found += 1;
        const [, action, ref, rest] = match;
        if (!/^[0-9a-f]{40}$/.test(ref) || !/#\s*v\d/.test(rest)) {
          unpinned.push(`${file}:${index + 1} ${action}@${ref}`);
        }
      });
  }
  assert.ok(found > 0, "no se encontró ninguna acción: ¿cambió la carpeta de los flujos?");
  assert.deepEqual(unpinned, []);
});
