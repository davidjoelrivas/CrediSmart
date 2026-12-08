import assert from "node:assert/strict";
import { test } from "node:test";
import { isLocalDatabase } from "./vista-previa-local.mjs";

test("la vista previa local solo acepta una base de esta computadora", () => {
  assert.equal(isLocalDatabase("postgres://postgres@127.0.0.1:5432/postgres"), true);
  assert.equal(isLocalDatabase("postgres://postgres@localhost:5432/postgres"), true);
  assert.equal(isLocalDatabase("postgres://postgres.abc:clave@aws-0-us-east-1.pooler.supabase.com:5432/postgres"), false);
  assert.equal(isLocalDatabase("no es una dirección"), false);
  assert.equal(isLocalDatabase(""), false);
});
