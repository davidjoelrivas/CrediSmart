import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { MUESTRAS } from "./comprobantes-de-muestra.mjs";

const carpeta = resolve(dirname(fileURLToPath(import.meta.url)), "../docs/muestras/comprobantes");

describe("comprobantes de muestra", () => {
  it("cada muestra tiene su imagen y su respuesta esperada, y lo esperado coincide con lo que el script dibuja", () => {
    const esperado = JSON.parse(readFileSync(resolve(carpeta, "esperado.json"), "utf8"));
    assert.equal(MUESTRAS.length, 8);
    assert.deepEqual(Object.keys(esperado), MUESTRAS.map((muestra) => muestra.archivo));
    for (const muestra of MUESTRAS) {
      assert.ok(existsSync(resolve(carpeta, muestra.archivo)), `falta la imagen ${muestra.archivo}`);
      assert.equal(esperado[muestra.archivo].amountCents, muestra.amountCents);
      assert.equal(esperado[muestra.archivo].paidOn, muestra.paidOn);
      assert.equal(esperado[muestra.archivo].reference, muestra.reference);
    }
  });

  it("los datos esperados son reales: el monto en centavos aparece escrito en el dibujo y la fecha no es del futuro ni anterior a 2020", () => {
    for (const muestra of MUESTRAS) {
      const [lempiras, centavos] = (muestra.amountCents / 100).toFixed(2).split(".");
      const escritoConComa = Number(lempiras).toLocaleString("en-US");
      const escritoConEspacio = escritoConComa.replace(",", " ");
      assert.ok(muestra.html.includes(`${escritoConComa}.${centavos}`) || muestra.html.includes(`${escritoConEspacio}.${centavos}`), `el monto de ${muestra.archivo} no está en su dibujo`);
      assert.ok(muestra.html.includes(muestra.reference), `la referencia de ${muestra.archivo} no está en su dibujo`);
      assert.ok(muestra.paidOn >= "2020-01-01" && muestra.paidOn <= "2026-12-06");
    }
  });
});
