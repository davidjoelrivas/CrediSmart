import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findSecrets } from "./check-secrets.mjs";

// Los valores de estas pruebas son inventados a propósito: se arman por partes para que ningún escáner los tome por reales.
const fakeAws = "AKIA" + "ABCDEFGHIJKLMNOP";
const fakeGithub = "ghp_" + "a".repeat(36);
const fakeJwt = ["eyJ" + "a".repeat(30), "b".repeat(30), "c".repeat(30)].join(".");

describe("check-secrets", () => {
  it("detecta claves privadas, llaves de AWS, tokens de GitHub y JWT", () => {
    assert.equal(findSecrets("-----BEGIN RSA PRIVATE KEY-----").length, 1); // secret-scan: allow (ejemplo falso)
    assert.equal(findSecrets(`aws = ${fakeAws}`).length, 1);
    assert.equal(findSecrets(`token ${fakeGithub}`).length, 1);
    assert.equal(findSecrets(`const key = "${fakeJwt}"`).length, 1);
  });

  it("detecta una clave de API de CrediSmart pegada por error, pero no el prefijo suelto", () => {
    const fakeKey = "cs_live_" + "Ab1_-".repeat(6) + "Zq"; // 32 caracteres, como una de verdad (esta termina en letra)
    const endsInDash = "cs_live_" + "Ab1_".repeat(7) + "Zq1-"; // y una que termina en guion
    assert.equal(findSecrets(`curl -H "Authorization: Bearer ${fakeKey}"`).length, 1);
    assert.equal(findSecrets(`clave=${endsInDash}`).length, 1);
    assert.equal(findSecrets(`demasiado larga: ${fakeKey}extra`).length, 0);
    assert.equal(findSecrets("Las claves empiezan con cs_live_ y se muestran una sola vez").length, 0);
    assert.equal(findSecrets("cs_live_corta").length, 0);
  });

  it("detecta una contraseña real dentro de una dirección de base de datos", () => {
    assert.equal(findSecrets("DATABASE_URL=postgres://postgres:Qx9vT2mLpR7sWz@db.proyecto.supabase.co:5432/postgres").length, 1); // secret-scan: allow (ejemplo falso)
  });

  it("no se queja de direcciones locales ni de marcadores de lugar", () => {
    assert.equal(findSecrets("postgres://postgres@127.0.0.1:5432/postgres").length, 0);
    assert.equal(findSecrets("postgres://postgres:clave@localhost:5432/credit_smart").length, 0);
    assert.equal(findSecrets("postgres://usuario:clave@host:5432/base").length, 0);
    assert.equal(findSecrets("postgres://usuario:<tu-clave>@host:5432/base").length, 0);
    assert.equal(findSecrets("postgres://usuario:${PASSWORD}@host:5432/base").length, 0);
    assert.equal(findSecrets("DATABASE_URL=postgres://postgres.REFERENCIA:[YOUR-PASSWORD]@aws-0-REGION.pooler.supabase.com:5432/postgres").length, 0);
    assert.equal(findSecrets("parse(postgres://u:p@aws-0-us-east-1.pooler.supabase.com:5432/postgres)").length, 0);
    assert.equal(findSecrets("Lee una URL con la forma postgres://usuario:clave@host:puerto/base").length, 0);
  });

  it("detecta un secreto largo asignado, pero no contraseñas cortas de ejemplo", () => {
    assert.equal(findSecrets(`const apiKey = "${"A1b2C3d4".repeat(5)}";`).length, 1);
    assert.equal(findSecrets('const PASSWORD = "una-clave-nueva-456";').length, 0);
  });

  it("permite una línea marcada a propósito y reporta archivo y línea", () => {
    assert.equal(findSecrets(`aws = ${fakeAws} // secret-scan: allow`).length, 0);
    assert.deepEqual(findSecrets(`ok\naws = ${fakeAws}`, "ejemplo.txt"), [{ file: "ejemplo.txt", line: 2, rule: "llave de AWS" }]);
  });
});
