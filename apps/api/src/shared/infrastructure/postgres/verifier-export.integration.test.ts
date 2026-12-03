import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedOrganization, testDatabaseConfig } from "../../../testing/postgres/test-database";
import { createPool } from "./connection";
import { exportarEsquemaResumido } from "./verifier-export";

let pool: Pool;

beforeAll(() => {
  pool = createPool(testDatabaseConfig());
});

afterAll(async () => {
  await pool.end();
});

describe("exportarEsquemaResumido", () => {
  it("describe el esquema real en el formato resumido: tablas, columnas, llaves, índices y relaciones", async () => {
    await seedOrganization(pool);
    const esquema = await exportarEsquemaResumido(pool, new Date("2026-12-03T10:00:00.000Z"));

    expect(esquema.motor).toBe("postgres");
    expect(esquema.generado_at).toBe("2026-12-03T10:00:00Z");
    const nombres = esquema.tablas.map((tabla) => tabla.nombre);
    expect(nombres).toEqual(expect.arrayContaining(["borrowers", "loans", "payments", "journal_lines", "users"]));

    // Toda tabla tiene llave primaria y al menos un índice.
    expect(esquema.tablas.every((tabla) => tabla.columnas.some((columna) => columna.pk))).toBe(true);
    expect(esquema.tablas.every((tabla) => tabla.indices.length > 0)).toBe(true);

    const prestamos = esquema.tablas.find((tabla) => tabla.nombre === "loans")!;
    expect(prestamos.columnas.find((columna) => columna.nombre === "principal")).toEqual({ nombre: "principal", tipo: "bigint", pk: false, nulo: false });
    expect(prestamos.columnas.find((columna) => columna.nombre === "id")).toMatchObject({ pk: true, nulo: false });
    expect(prestamos.relaciones).toContainEqual({ columna: "borrower_id", referencia: "borrowers.id" });
  });

  it("no repite una relación que declaran dos llaves y cuenta las filas reales", async () => {
    await seedOrganization(pool);
    const esquema = await exportarEsquemaResumido(pool);
    const prestamos = esquema.tablas.find((tabla) => tabla.nombre === "loans")!;
    const claves = prestamos.relaciones.map((relacion) => `${relacion.columna}->${relacion.referencia}`);

    expect(new Set(claves).size).toBe(claves.length);
    const organizaciones = esquema.tablas.find((tabla) => tabla.nombre === "organizations")!;
    expect(organizaciones.filas).toBeGreaterThanOrEqual(1);
  });
});
