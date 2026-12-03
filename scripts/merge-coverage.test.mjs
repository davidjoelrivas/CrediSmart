import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeCoverage, parseLcov } from "./merge-coverage.mjs";

const REPORT_A = ["TN:", "SF:src\\a.ts", "FNF:2", "FNH:1", "LF:10", "LH:8", "BRF:4", "BRH:2", "end_of_record", ""].join("\n");
const REPORT_B = ["TN:", "SF:src/b.ts", "FNF:1", "FNH:1", "LF:10", "LH:10", "BRF:0", "BRH:0", "end_of_record", ""].join("\n");

test("lee un lcov y normaliza las rutas de Windows", () => {
  const [file] = parseLcov(REPORT_A);
  assert.equal(file.path, "src/a.ts");
  assert.deepEqual(file.lines, { total: 10, covered: 8 });
  assert.deepEqual(file.functions, { total: 2, covered: 1 });
  assert.deepEqual(file.branches, { total: 4, covered: 2 });
});

test("une paquetes: antepone la carpeta a cada ruta y suma los totales", () => {
  const { lcov, summary, fileCount } = mergeCoverage([
    { directory: "apps/api", text: REPORT_A },
    { directory: "packages/domain", text: REPORT_B },
  ]);
  assert.equal(fileCount, 2);
  assert.ok(lcov.includes("SF:apps/api/src/a.ts"));
  assert.ok(lcov.includes("SF:packages/domain/src/b.ts"));
  assert.deepEqual(summary.total.lines, { total: 20, covered: 18, skipped: 0, pct: 90 });
  assert.equal(summary.total.functions.pct, 66.67);
  assert.equal(summary["apps/api/src/a.ts"].lines.pct, 80);
});

test("un archivo sin ramas cuenta como 100 % en ramas, no como error", () => {
  const { summary } = mergeCoverage([{ directory: "packages/domain", text: REPORT_B }]);
  assert.equal(summary.total.branches.pct, 100);
});
