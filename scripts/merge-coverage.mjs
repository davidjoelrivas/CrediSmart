/**
 * Une los reportes de cobertura de los cuatro paquetes (domain, contracts, api, web) en uno solo, en la carpeta
 * `coverage/` de la raíz del repositorio:
 *   - coverage/lcov.info              todos los archivos, con su ruta desde la raíz
 *   - coverage/coverage-summary.json  totales y detalle por archivo (formato Istanbul)
 *
 * Uso:  pnpm -r test:coverage   y después   node scripts/merge-coverage.mjs
 * Los reportes por paquete (apps/api/coverage, etc.) siguen siendo los que lee SonarCloud; este es el resumen del repositorio.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const PACKAGES = ["packages/domain", "packages/contracts", "apps/api", "apps/web"];

const EMPTY = () => ({ total: 0, covered: 0 });

/** Lee un lcov.info y devuelve un registro por archivo: sus líneas, funciones y ramas (totales y cubiertas). */
export function parseLcov(text) {
  const files = [];
  let current = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("SF:")) {
      current = { path: line.slice(3).replace(/\\/g, "/"), raw: [], lines: EMPTY(), functions: EMPTY(), branches: EMPTY() };
      current.raw.push(line);
      continue;
    }
    if (!current) continue;
    current.raw.push(line);
    const [key, value] = [line.slice(0, line.indexOf(":")), line.slice(line.indexOf(":") + 1)];
    if (key === "LF") current.lines.total = Number(value);
    if (key === "LH") current.lines.covered = Number(value);
    if (key === "FNF") current.functions.total = Number(value);
    if (key === "FNH") current.functions.covered = Number(value);
    if (key === "BRF") current.branches.total = Number(value);
    if (key === "BRH") current.branches.covered = Number(value);
    if (line === "end_of_record") {
      files.push(current);
      current = null;
    }
  }
  return files;
}

const pct = ({ total, covered }) => (total === 0 ? 100 : Math.round((covered / total) * 10000) / 100);
const metric = ({ total, covered }) => ({ total, covered, skipped: 0, pct: pct({ total, covered }) });

/** Une los archivos de varios paquetes, anteponiendo a cada ruta la carpeta del paquete. */
export function mergeCoverage(reports) {
  const files = [];
  for (const { directory, text } of reports) {
    for (const file of parseLcov(text)) {
      const path = `${directory}/${file.path}`.replace(/\/+/g, "/");
      files.push({ ...file, path, raw: file.raw.map((row, index) => (index === 0 ? `SF:${path}` : row)) });
    }
  }
  files.sort((first, second) => first.path.localeCompare(second.path));

  const total = { lines: EMPTY(), functions: EMPTY(), branches: EMPTY() };
  for (const file of files) {
    for (const kind of ["lines", "functions", "branches"]) {
      total[kind].total += file[kind].total;
      total[kind].covered += file[kind].covered;
    }
  }
  const summary = {
    total: { lines: metric(total.lines), functions: metric(total.functions), branches: metric(total.branches) },
  };
  for (const file of files) {
    summary[file.path] = { lines: metric(file.lines), functions: metric(file.functions), branches: metric(file.branches) };
  }
  const lcov = `${files.map((file) => ["TN:", ...file.raw].join("\n")).join("\n")}\n`;
  return { lcov, summary, fileCount: files.length };
}

function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const reports = [];
  for (const directory of PACKAGES) {
    const path = join(root, directory, "coverage", "lcov.info");
    if (!existsSync(path)) {
      console.error(`Falta ${directory}/coverage/lcov.info. Primero corre: pnpm -r test:coverage`);
      process.exitCode = 1;
      return;
    }
    reports.push({ directory, text: readFileSync(path, "utf8") });
  }
  const { lcov, summary, fileCount } = mergeCoverage(reports);
  const target = join(root, "coverage");
  mkdirSync(target, { recursive: true });
  writeFileSync(join(target, "lcov.info"), lcov, "utf8");
  writeFileSync(join(target, "coverage-summary.json"), `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  const { lines, functions, branches } = summary.total;
  console.log(`Cobertura unida de ${fileCount} archivos → coverage/`);
  console.log(`  Líneas:     ${lines.pct} % (${lines.covered} de ${lines.total})`);
  console.log(`  Funciones:  ${functions.pct} % (${functions.covered} de ${functions.total})`);
  console.log(`  Ramas:      ${branches.pct} % (${branches.covered} de ${branches.total})`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
