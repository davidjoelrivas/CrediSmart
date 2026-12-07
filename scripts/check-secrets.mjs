/**
 * Busca secretos que nunca deben quedar en el repositorio: claves privadas, llaves de servicios, contraseñas dentro de direcciones
 * de base de datos y tokens. Revisa solo los archivos que Git rastrea. Sin dependencias.
 *
 * Uso:  node scripts/check-secrets.mjs        (sale con código 1 si encuentra algo)
 *
 * Es una red de seguridad simple, no reemplaza buenas prácticas: los secretos viven en variables de entorno, nunca en el código.
 * Si una coincidencia es un ejemplo falso a propósito, se puede permitir agregando "secret-scan: allow" en esa misma línea.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const RULES = [
  { name: "clave privada", pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/ },
  { name: "llave de AWS", pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "token de GitHub", pattern: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
  { name: "token de Slack", pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}/ },
  // Las claves pueden terminar en «-» o «_», por eso no se usa \b: se pide que no haya más caracteres de clave antes ni después.
  { name: "clave de API de CrediSmart (cs_live_)", pattern: /(?<![A-Za-z0-9_-])cs_live_[A-Za-z0-9_-]{32}(?![A-Za-z0-9_-])/ },
  { name: "llave de API (sk-)", pattern: /\bsk-[A-Za-z0-9_-]{24,}/ },
  { name: "JWT (por ejemplo, llave de Supabase)", pattern: /\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/ },
  {
    name: "contraseña dentro de una dirección de base de datos",
    pattern: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s:@/'"`]+:([^\s@/'"`]+)@(?!(?:localhost|127\.0\.0\.1|\[::1\]|host\b|HOST\b|servidor\b|example\b))/,
    // Los marcadores de lugar ([YOUR-PASSWORD], <...>, ${...}, ****, "clave") y las contraseñas de menos de 8 caracteres
    // (ejemplos como "p") no son secretos.
    ignoreMatch: (match) => (match[1] ?? "").length < 8 || /^(?:\[.*\]|clave|contrase|password|pass|secret|usuario|\*+|<.*>|\$\{.*\}|xxx+|tu[-_]|su[-_])/i.test(match[1] ?? ""),
  },
  {
    name: "asignación de un secreto largo",
    pattern: /\b(?:api[_-]?key|secret|token|password|passwd|clave)\b["']?\s*[:=]\s*["']([A-Za-z0-9+/_=-]{32,})["']/i,
  },
];

const SKIP_FILES = /(?:^|\/)(?:pnpm-lock\.yaml|.*\.(?:png|jpe?g|gif|webp|ico|pdf|woff2?|ttf|zip|gz))$/i;
const ALLOW_MARK = "secret-scan: allow";

/** Revisa un texto y devuelve lo que parece un secreto, con su línea. */
export function findSecrets(text, file = "(texto)") {
  const found = [];
  text.split(/\r?\n/).forEach((line, index) => {
    if (line.includes(ALLOW_MARK) || line.length > 4000) {
      return;
    }
    for (const rule of RULES) {
      const match = rule.pattern.exec(line);
      if (match && !rule.ignoreMatch?.(match)) {
        found.push({ file, line: index + 1, rule: rule.name });
      }
    }
  });
  return found;
}

function trackedFiles() {
  return execFileSync("git", ["ls-files", "-z"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    .split("\0")
    .filter((file) => file && !SKIP_FILES.test(file));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const findings = [];
  for (const file of trackedFiles()) {
    let text;
    try {
      text = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    findings.push(...findSecrets(text, file));
  }
  if (findings.length > 0) {
    console.error("Posibles secretos en el repositorio:");
    for (const item of findings) {
      console.error(`  ${item.file}:${item.line}  ${item.rule}`);
    }
    console.error("\nSi es un secreto de verdad, cámbialo YA (rota la clave) y quítalo del repositorio. Si es un ejemplo falso, agrega «secret-scan: allow» en esa línea.");
    process.exit(1);
  }
  console.log("Sin secretos a la vista.");
}
