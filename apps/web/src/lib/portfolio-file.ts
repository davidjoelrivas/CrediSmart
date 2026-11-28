import type { Frequency, InterestMethod, PortfolioRowRequest } from "@app/contracts";
import { parseLempiras, parsePercentToBp } from "./money-input";

/** Divide un texto CSV en filas de celdas. Entiende comillas, comillas dobles escapadas y saltos de línea dentro de comillas. */
export function parseCsv(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const input = text.replace(/^﻿/, "");

  for (let index = 0; index < input.length; index++) {
    const char = input[index]!;
    if (quoted) {
      if (char === '"' && input[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === delimiter) {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[index + 1] === "\n") index += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** Excel en español guarda con punto y coma; en inglés, con coma. Se elige el que más aparece en la primera línea. */
export function detectDelimiter(text: string): string {
  const firstLine = text.replace(/^﻿/, "").split(/\r?\n/, 1)[0] ?? "";
  const counts: Array<[string, number]> = [";", ",", "\t"].map((delimiter) => [delimiter, firstLine.split(delimiter).length - 1]);
  return counts.sort((a, b) => b[1] - a[1])[0]![0];
}

/** Otros nombres con los que la gente suele titular cada columna. */
const ALIASES: Record<string, string[]> = {
  nombre: ["nombre", "cliente", "nombre_completo"],
  dni: ["dni", "identidad", "numero_de_identidad"],
  telefono: ["telefono", "celular", "tel"],
  monto: ["monto", "monto_prestado", "capital", "prestamo"],
  tasa_porcentaje: ["tasa_porcentaje", "tasa", "tasa_de_interes", "interes"],
  periodo_tasa: ["periodo_tasa", "periodo_de_la_tasa", "tasa_por"],
  frecuencia_pago: ["frecuencia_pago", "frecuencia", "frecuencia_de_pago"],
  cuotas: ["cuotas", "numero_de_cuotas", "plazo"],
  fecha_inicio: ["fecha_inicio", "fecha", "fecha_de_inicio", "inicio"],
  metodo_interes: ["metodo_interes", "metodo", "metodo_de_interes"],
  pagos: ["pagos", "abonos", "pagos_realizados"],
};

const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");

export const TEMPLATE_COLUMNS = [
  "nombre",
  "dni",
  "telefono",
  "monto",
  "tasa_porcentaje",
  "periodo_tasa",
  "frecuencia_pago",
  "cuotas",
  "fecha_inicio",
  "metodo_interes",
  "pagos",
] as const;

/** Archivo de ejemplo para descargar: una fila con un pago y otra todavía sin pagos. */
export function templateCsv(): string {
  const lines = [
    TEMPLATE_COLUMNS.join(";"),
    "María Fernanda López;0801-1990-12345;9988-7766;10000;5;mensual;quincenal;4;2026-11-01;fijo;2026-11-15:2750",
    "Carlos Alberto Reyes;0501-1985-00077;3300-1122;5000;4;mensual;semanal;8;2026-11-10;saldo;",
  ];
  // El BOM hace que Excel muestre bien las tildes.
  return `﻿${lines.join("\r\n")}\r\n`;
}

const FREQUENCIES: Record<string, Frequency> = {
  semanal: "WEEKLY",
  semanales: "WEEKLY",
  quincenal: "BIWEEKLY",
  quincenales: "BIWEEKLY",
  mensual: "MONTHLY",
  mensuales: "MONTHLY",
};

const METHODS: Record<string, InterestMethod> = {
  fijo: "FLAT",
  interes_fijo: "FLAT",
  saldo: "DECLINING",
  sobre_saldo: "DECLINING",
  solo_interes: "INTEREST_ONLY",
};

/** 2026-11-15 o 15/11/2026 → 2026-11-15; null si no es una fecha. */
export function parseDate(value: string): string | null {
  const text = value.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (iso) return text;
  const local = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
  if (local) {
    return `${local[3]}-${local[2]!.padStart(2, "0")}-${local[1]!.padStart(2, "0")}`;
  }
  return null;
}

export interface ParsedPortfolio {
  rows: PortfolioRowRequest[];
  /** Filas que no se pudieron ni leer (formato): se muestran para corregirlas antes de enviar. */
  problems: Array<{ line: number; message: string }>;
}

/** Convierte el archivo del usuario en filas listas para enviar. La validación de negocio la hace el servidor. */
export function parsePortfolioFile(text: string): ParsedPortfolio {
  const table = parseCsv(text, detectDelimiter(text)).filter((cells) => cells.some((cell) => cell.trim() !== ""));
  if (table.length === 0) {
    return { rows: [], problems: [{ line: 1, message: "El archivo está vacío" }] };
  }
  const header = table[0]!.map(normalize);
  const indexOf = (column: string) => header.findIndex((name) => (ALIASES[column] ?? [column]).includes(name));
  const missing = TEMPLATE_COLUMNS.filter((column) => column !== "pagos" && column !== "telefono" && column !== "metodo_interes" && indexOf(column) === -1);
  if (missing.length > 0) {
    return { rows: [], problems: [{ line: 1, message: `Faltan columnas: ${missing.join(", ")}. Descarga la plantilla para ver el formato.` }] };
  }
  const col = (cells: string[], name: string) => cells[indexOf(name)]?.trim() ?? "";

  const rows: PortfolioRowRequest[] = [];
  const problems: ParsedPortfolio["problems"] = [];
  table.slice(1).forEach((cells, index) => {
    const line = index + 2;
    const fail = (message: string) => problems.push({ line, message });

    const principal = parseLempiras(col(cells, "monto"));
    const rateBp = parsePercentToBp(col(cells, "tasa_porcentaje"));
    const ratePeriod = FREQUENCIES[normalize(col(cells, "periodo_tasa"))];
    const paymentFrequency = FREQUENCIES[normalize(col(cells, "frecuencia_pago"))];
    const installments = Number(col(cells, "cuotas"));
    const startDate = parseDate(col(cells, "fecha_inicio"));
    const methodText = normalize(col(cells, "metodo_interes"));
    const interestMethod = methodText === "" ? "FLAT" : METHODS[methodText];

    if (principal === null) return fail(`Monto inválido: "${col(cells, "monto")}"`);
    if (rateBp === null) return fail(`Tasa inválida: "${col(cells, "tasa_porcentaje")}"`);
    if (!ratePeriod) return fail(`Periodo de la tasa inválido: "${col(cells, "periodo_tasa")}" (usa semanal, quincenal o mensual)`);
    if (!paymentFrequency) return fail(`Frecuencia de pago inválida: "${col(cells, "frecuencia_pago")}" (usa semanal, quincenal o mensual)`);
    if (!Number.isInteger(installments) || installments < 1) return fail(`Número de cuotas inválido: "${col(cells, "cuotas")}"`);
    if (!startDate) return fail(`Fecha de inicio inválida: "${col(cells, "fecha_inicio")}" (usa AAAA-MM-DD o DD/MM/AAAA)`);
    if (!interestMethod) return fail(`Método de interés inválido: "${col(cells, "metodo_interes")}" (usa fijo, saldo o solo_interes)`);

    const payments: PortfolioRowRequest["payments"] = [];
    const paymentsText = col(cells, "pagos");
    for (const piece of paymentsText === "" ? [] : paymentsText.split("|")) {
      const [dateText, amountText] = piece.split(":");
      const date = parseDate(dateText ?? "");
      const amount = parseLempiras(amountText ?? "");
      if (!date || amount === null) {
        return fail(`Pago inválido: "${piece.trim()}" (formato FECHA:MONTO, separados por |)`);
      }
      payments.push({ date, amountCents: amount });
    }

    rows.push({
      line,
      fullName: col(cells, "nombre"),
      nationalId: col(cells, "dni"),
      phone: col(cells, "telefono") || undefined,
      principalCents: principal,
      rateBp,
      ratePeriod,
      paymentFrequency,
      installments,
      interestMethod,
      startDate,
      payments,
    });
  });
  return { rows, problems };
}

/** Texto CSV de una tabla, listo para descargar y abrir en Excel. */
export function toCsv(header: string[], body: Array<Array<string | number>>): string {
  const escape = (cell: string | number) => {
    const text = String(cell);
    return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return `﻿${[header, ...body].map((line) => line.map(escape).join(";")).join("\r\n")}\r\n`;
}

/** Descarga un texto como archivo desde el navegador. */
export function downloadText(filename: string, content: string, type = "text/csv;charset=utf-8"): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
