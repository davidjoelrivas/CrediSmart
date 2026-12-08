import { daysBetween, isValidIsoDate } from "./dates";

/**
 * Conciliación bancaria: leer el estado de cuenta (CSV) que baja el prestamista de su banco y emparejar cada
 * ENTRADA de dinero con un pago que ya está en el sistema o con un pago que el cliente avisó.
 *
 * Es una ayuda para revisar, no una decisión: no registra nada por sí sola. Todo lo que parece una coincidencia
 * se muestra con sus motivos y una persona confirma.
 */

export class InvalidBankStatementError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidBankStatementError";
  }
}

export const BANK_STATEMENT_LIMITS = { maxLines: 3000, maxChars: 400_000 } as const;

/** Tolerancias de fecha entre lo que dice el banco y lo que dice el sistema. */
export const RECONCILIATION_RULES = {
  /** Un pago ya registrado puede estar hasta estos días de diferencia de la fecha del banco. */
  registeredWindowDays: 5,
  /** Un pago avisado por el cliente: la fecha que él dice puede diferir un poco más (fines de semana, feriados). */
  reportedWindowDays: 7,
} as const;

export interface BankLine {
  /** Número de fila dentro del archivo (para que la persona la encuentre). */
  row: number;
  date: string;
  description: string;
  /** Siempre positivo: solo se guardan las entradas de dinero. */
  amountCents: number;
}

export interface ParsedBankStatement {
  credits: BankLine[];
  /** Salidas de dinero que se dejaron de lado a propósito. */
  debitsIgnored: number;
  skipped: Array<{ row: number; reason: string }>;
  firstDate: string | null;
  lastDate: string | null;
}

// ---------------------------------------------------------------------------------------------------------------
// Lectura del CSV
// ---------------------------------------------------------------------------------------------------------------

function plain(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

/** Parte el texto en filas y celdas respetando comillas (una celda puede traer comas o saltos de línea). */
function splitRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === delimiter) {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") {
        index += 1;
      }
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function detectDelimiter(text: string): string {
  const sample = text.split(/\r?\n/).filter((line) => line.trim().length > 0).slice(0, 25);
  let best = ",";
  let bestCount = -1;
  for (const delimiter of [",", ";", "\t", "|"]) {
    // Se cuentan solo los delimitadores fuera de comillas.
    const count = sample.reduce((sum, line) => {
      let quoted = false;
      let found = 0;
      for (const char of line) {
        if (char === '"') {
          quoted = !quoted;
        } else if (char === delimiter && !quoted) {
          found += 1;
        }
      }
      return sum + found;
    }, 0);
    if (count > bestCount) {
      best = delimiter;
      bestCount = count;
    }
  }
  return best;
}

const isDigit = (char: string): boolean => char >= "0" && char <= "9";

/** Quita lo que no es cifra al principio y al final, en una sola pasada (una expresión regular con «$» se vuelve lenta con textos largos). */
function trimNonDigits(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && !isDigit(value[start]!)) {
    start += 1;
  }
  while (end > start && !isDigit(value[end - 1]!)) {
    end -= 1;
  }
  return value.slice(start, end);
}

/** «1,234.50», «1.234,50», «L 1 234,50», «(500.00)», «500.00-», «500.00 DB» → centavos (negativo si es salida). */
export function parseAmountCents(raw: string): number | null {
  let text = raw.trim();
  if (text === "") {
    return null;
  }
  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }
  // Sin «\s*» delante: esa parte hacía que un texto largo de espacios se recorriera una y otra vez; el espacio sobrante se quita después.
  const suffix = /(CR|DB|DR)\.?$/i.exec(text);
  if (suffix) {
    negative = negative || /^D/i.test(suffix[1]!);
    text = text.slice(0, suffix.index).trimEnd();
  }
  if (/-\s*$/.test(text) || /^\s*-/.test(text)) {
    negative = true;
  }
  // Se quita todo lo que rodea al número («L.», «HNL», «Lps», un punto suelto al final) ANTES de mirar los separadores:
  // si no, el punto de «L.» se confundiría con un separador de miles y L 1,500 se leería como L 150,000.
  const cleaned = trimNonDigits(text).replace(/[^\d.,]/g, "");
  if (!/\d/.test(cleaned)) {
    return null;
  }
  const lastDot = cleaned.lastIndexOf(".");
  const lastComma = cleaned.lastIndexOf(",");
  let decimalSeparator: "." | "," | null = null;
  if (lastDot >= 0 && lastComma >= 0) {
    decimalSeparator = lastDot > lastComma ? "." : ",";
  } else if (lastDot >= 0 || lastComma >= 0) {
    const separator = lastDot >= 0 ? "." : ",";
    const occurrences = cleaned.split(separator).length - 1;
    const digitsAfter = cleaned.length - cleaned.lastIndexOf(separator) - 1;
    // «1,234» son mil doscientos treinta y cuatro; «1,23» y «1,5» son decimales; «1.234.567» son miles.
    // Varios separadores solo valen como miles (grupos de 3): «1.500.00» es ambiguo, y ante la duda se rechaza.
    if (occurrences > 1 && digitsAfter !== 3) {
      return null;
    }
    decimalSeparator = occurrences === 1 && digitsAfter !== 3 ? separator : null;
  }
  let integerPart = cleaned;
  let fraction = "";
  if (decimalSeparator) {
    const at = cleaned.lastIndexOf(decimalSeparator);
    integerPart = cleaned.slice(0, at);
    fraction = cleaned.slice(at + 1);
  }
  integerPart = integerPart.replace(/[.,]/g, "");
  if (fraction.length > 2 || !/^\d*$/.test(fraction) || !/^\d*$/.test(integerPart)) {
    return null;
  }
  const cents = Number(integerPart === "" ? "0" : integerPart) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents)) {
    return null;
  }
  return negative ? -cents : cents;
}

/** Fechas «2026-12-03», «03/12/2026», «3-12-26», «03.12.2026 14:05». En Honduras el día va primero. */
export function parseBankDate(raw: string): string | null {
  const text = raw.trim();
  const pad = (value: string) => value.padStart(2, "0");
  let iso: string | null = null;
  const year = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/.exec(text);
  if (year) {
    iso = `${year[1]}-${pad(year[2]!)}-${pad(year[3]!)}`;
  } else {
    const local = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?!\d)/.exec(text);
    if (local) {
      const first = Number(local[1]);
      const second = Number(local[2]);
      // Si el segundo número no puede ser mes (13 a 31), el formato es mes/día.
      const [day, month] = second > 12 && first <= 12 ? [local[2]!, local[1]!] : [local[1]!, local[2]!];
      const fullYear = local[3]!.length === 2 ? `20${local[3]}` : local[3]!;
      iso = `${fullYear}-${pad(month)}-${pad(day)}`;
    }
  }
  return iso !== null && isValidIsoDate(iso) ? iso : null;
}

type ColumnRole = "date" | "credit" | "debit" | "amount" | "balance" | "text";

const HEADER_WORDS: Array<{ role: Exclude<ColumnRole, "text">; words: string[] }> = [
  { role: "date", words: ["fecha", "date"] },
  { role: "balance", words: ["saldo", "balance"] },
  { role: "credit", words: ["credito", "creditos", "abono", "abonos", "deposito", "depositos", "ingreso", "ingresos", "entrada", "credit", "haber"] },
  { role: "debit", words: ["debito", "debitos", "cargo", "cargos", "retiro", "retiros", "egreso", "egresos", "salida", "debit", "debe"] },
  { role: "amount", words: ["monto", "importe", "amount", "valor"] },
];

function roleOfHeader(cell: string): ColumnRole {
  const name = plain(cell);
  if (name === "") {
    return "text";
  }
  // «Saldo» y «Fecha» ganan sobre palabras que pueden aparecer en otras (por ejemplo «Fecha valor» sigue siendo fecha).
  for (const { role, words } of HEADER_WORDS) {
    if (words.some((word) => name === word || name.startsWith(`${word} `))) {
      return role;
    }
  }
  return "text";
}

/**
 * Lee el CSV de un banco. Busca solo la fila de títulos (Fecha, Descripción, Crédito/Débito o Monto) y guarda
 * únicamente las entradas de dinero. Soporta separador coma, punto y coma, tabulador o barra vertical.
 */
export function parseBankStatement(input: string): ParsedBankStatement {
  const text = input.replace(/^﻿/, "");
  if (text.length > BANK_STATEMENT_LIMITS.maxChars) {
    throw new InvalidBankStatementError("El archivo es demasiado grande. Descarga del banco un periodo más corto (por ejemplo, un mes).");
  }
  if (text.trim() === "") {
    throw new InvalidBankStatementError("El archivo está vacío.");
  }
  const rows = splitRows(text, detectDelimiter(text));
  if (rows.length > BANK_STATEMENT_LIMITS.maxLines + 20) {
    throw new InvalidBankStatementError(`El archivo tiene demasiadas filas (máximo ${BANK_STATEMENT_LIMITS.maxLines}). Descarga un periodo más corto.`);
  }

  let headerIndex = -1;
  let roles: ColumnRole[] = [];
  for (let index = 0; index < Math.min(rows.length, 30); index++) {
    const candidate = rows[index]!.map(roleOfHeader);
    if (candidate.includes("date") && (candidate.includes("credit") || candidate.includes("amount"))) {
      headerIndex = index;
      roles = candidate;
      break;
    }
  }
  if (headerIndex < 0) {
    throw new InvalidBankStatementError("No encontré la fila de títulos. El archivo debe tener columnas como Fecha, Descripción y Crédito/Débito (o Monto).");
  }

  const dateColumn = roles.indexOf("date");
  const creditColumn = roles.indexOf("credit");
  const debitColumn = roles.indexOf("debit");
  const amountColumn = roles.indexOf("amount");
  const textColumns = roles.map((role, column) => (role === "text" ? column : -1)).filter((column) => column >= 0);

  const credits: BankLine[] = [];
  const skipped: ParsedBankStatement["skipped"] = [];
  let debitsIgnored = 0;

  for (let index = headerIndex + 1; index < rows.length; index++) {
    const cells = rows[index]!;
    if (cells.every((cell) => cell.trim() === "")) {
      continue;
    }
    const row = index + 1;
    const date = parseBankDate(cells[dateColumn] ?? "");
    if (date === null) {
      skipped.push({ row, reason: "no tiene una fecha válida" });
      continue;
    }
    let incoming: number | null = null;
    let outgoing = false;
    if (creditColumn >= 0) {
      const credit = parseAmountCents(cells[creditColumn] ?? "");
      incoming = credit !== null && credit > 0 ? credit : null;
      const debit = debitColumn >= 0 ? parseAmountCents(cells[debitColumn] ?? "") : null;
      outgoing = incoming === null && debit !== null && debit !== 0;
    } else {
      const amount = parseAmountCents(cells[amountColumn] ?? "");
      if (amount !== null && amount > 0) {
        incoming = amount;
      } else if (amount !== null && amount < 0) {
        outgoing = true;
      }
    }
    if (incoming === null) {
      if (outgoing) {
        debitsIgnored += 1;
      } else {
        skipped.push({ row, reason: "no tiene un monto que se pueda leer" });
      }
      continue;
    }
    credits.push({
      row,
      date,
      description: textColumns.map((column) => (cells[column] ?? "").trim()).filter((part) => part !== "").join(" "),
      amountCents: incoming,
    });
  }

  if (credits.length === 0 && debitsIgnored === 0) {
    throw new InvalidBankStatementError("No encontré movimientos en el archivo. Revisa que sea el estado de cuenta en CSV.");
  }
  const dates = credits.map((line) => line.date).sort((first, second) => first.localeCompare(second));
  return { credits, debitsIgnored, skipped, firstDate: dates[0] ?? null, lastDate: dates[dates.length - 1] ?? null };
}

// ---------------------------------------------------------------------------------------------------------------
// Emparejar
// ---------------------------------------------------------------------------------------------------------------

export interface ReconcilablePayment {
  id: string;
  amountCents: number;
  /** Fecha en que el sistema registró el cobro. */
  date: string;
  reference: string | null;
}

export type MatchKind =
  /** Ya está registrado como pago en el sistema. */
  | "REGISTERED"
  /** Coincide con un pago que el cliente avisó y que todavía nadie aprueba. */
  | "REPORTED"
  /** Entró dinero al banco que ningún pago explica. */
  | "UNEXPLAINED"
  /** Podría ser más de uno: la persona decide. */
  | "AMBIGUOUS";

export interface LineMatch {
  line: BankLine;
  kind: MatchKind;
  /** Id del pago registrado o del aviso de pago, según `kind`. */
  targetId: string | null;
  /** Por qué se emparejó (monto igual, referencia, fecha cercana). */
  reasons: string[];
  /** En una coincidencia dudosa, los ids posibles. */
  candidateIds: string[];
}

export interface ReconciliationOutcome {
  matches: LineMatch[];
  /** Pagos por transferencia o depósito dentro del periodo del estado de cuenta que el banco no muestra. */
  missingInBank: ReconcilablePayment[];
}

function alnum(text: string): string {
  return plain(text).replace(/[^a-z0-9]/g, "");
}

const MIN_REFERENCE_CHARS = 4;
/** Cuántos pagos posibles se listan, como máximo, en una coincidencia dudosa (no tiene sentido mostrar miles). */
const MAX_LISTED_CANDIDATES = 5;
/** Solo se mira el comienzo de la descripción del banco para buscar referencias. */
const MAX_DESCRIPTION_CHARS = 160;

/** Un pago o aviso ya preparado: la fecha como número de día y la referencia limpia, calculadas una sola vez. */
interface Prepared {
  payment: ReconcilablePayment;
  source: "REGISTERED" | "REPORTED";
  day: number;
  reference: string;
}

/** Una entrada del banco ya preparada. */
interface PreparedLine {
  line: BankLine;
  day: number;
  /** Todos los trozos de la descripción que podrían ser una referencia (solo de las longitudes que existen entre los pagos). */
  pieces: Set<string>;
  best: number;
}

function dayNumber(isoDate: string): number {
  return Math.round(Date.parse(isoDate) / 86_400_000);
}

function windowOf(source: Prepared["source"]): number {
  return source === "REGISTERED" ? RECONCILIATION_RULES.registeredWindowDays : RECONCILIATION_RULES.reportedWindowDays;
}

/** Puntaje de la pareja, o `null` si no es una coincidencia válida. Mismo monto es condición previa. */
function scoreOf(line: PreparedLine, candidate: Prepared): number | null {
  const gap = Math.abs(candidate.day - line.day);
  const window = windowOf(candidate.source);
  const referenceMatches = candidate.reference.length >= MIN_REFERENCE_CHARS && line.pieces.has(candidate.reference);
  if (gap > window && !referenceMatches) {
    return null;
  }
  let score = 10;
  if (referenceMatches) {
    score += 6;
  }
  if (gap === 0) {
    score += 3;
  } else if (gap <= window) {
    score += Math.max(0, 2 - Math.floor(gap / 2));
  }
  // A igualdad, un pago ya registrado vale más que uno solo avisado.
  return candidate.source === "REGISTERED" ? score + 1 : score;
}

function reasonsOf(line: PreparedLine, candidate: Prepared): string[] {
  const gap = Math.abs(candidate.day - line.day);
  const window = windowOf(candidate.source);
  const reasons = ["Mismo monto"];
  if (candidate.reference.length >= MIN_REFERENCE_CHARS && line.pieces.has(candidate.reference)) {
    reasons.push("La referencia aparece en la descripción del banco");
  }
  if (gap === 0) {
    reasons.push("Misma fecha");
  } else if (gap <= window) {
    reasons.push(`Fecha con ${gap} ${gap === 1 ? "día" : "días"} de diferencia`);
  } else {
    reasons.push(`Fecha con ${gap} días de diferencia, pero la referencia coincide`);
  }
  return reasons;
}

/**
 * Empareja cada entrada del banco con un pago registrado o avisado, uno a uno (un pago no explica dos entradas).
 * Si una entrada podría ser de dos pagos por igual, se marca como dudosa y no se consume ninguno.
 *
 * Está hecha para archivos grandes: los pagos se indexan por monto, los textos se preparan una sola vez y nunca
 * se guardan listas de candidatos por entrada.
 */
export function reconcileStatement(
  statement: ParsedBankStatement,
  registered: readonly ReconcilablePayment[],
  reported: readonly ReconcilablePayment[],
): ReconciliationOutcome {
  const byAmount = new Map<number, Prepared[]>();
  const referenceLengths = new Set<number>();
  const prepare = (payments: readonly ReconcilablePayment[], source: Prepared["source"]) => {
    for (const payment of payments) {
      const reference = payment.reference ? alnum(payment.reference) : "";
      if (reference.length >= MIN_REFERENCE_CHARS && reference.length <= MAX_DESCRIPTION_CHARS) {
        referenceLengths.add(reference.length);
      }
      const entry: Prepared = { payment, source, day: dayNumber(payment.date), reference };
      const bucket = byAmount.get(payment.amountCents);
      if (bucket) {
        bucket.push(entry);
      } else {
        byAmount.set(payment.amountCents, [entry]);
      }
    }
  };
  prepare(registered, "REGISTERED");
  prepare(reported, "REPORTED");

  const lines: PreparedLine[] = statement.credits.map((line) => {
    const description = alnum(line.description).slice(0, MAX_DESCRIPTION_CHARS);
    const pieces = new Set<string>();
    for (const length of referenceLengths) {
      for (let start = 0; start + length <= description.length; start++) {
        pieces.add(description.slice(start, start + length));
      }
    }
    return { line, day: dayNumber(line.date), pieces, best: 0 };
  });

  // Primero las entradas con la coincidencia más segura, para que un pago no se lo "robe" una entrada débil.
  for (const item of lines) {
    for (const candidate of byAmount.get(item.line.amountCents) ?? []) {
      item.best = Math.max(item.best, scoreOf(item, candidate) ?? 0);
    }
  }
  const order = [...lines].sort((a, b) => b.best - a.best || a.line.date.localeCompare(b.line.date) || a.line.row - b.line.row);

  const used = new Set<Prepared>();
  const usedRegistered = new Set<string>();
  const decided = new Map<number, LineMatch>();
  for (const item of order) {
    let bestScore = -1;
    let best: Prepared | null = null;
    let tied: Prepared[] = [];
    for (const candidate of byAmount.get(item.line.amountCents) ?? []) {
      if (used.has(candidate)) {
        continue;
      }
      const score = scoreOf(item, candidate);
      if (score === null) {
        continue;
      }
      if (score > bestScore) {
        bestScore = score;
        best = candidate;
        tied = [candidate];
      } else if (score === bestScore) {
        tied.push(candidate);
      }
    }
    if (!best) {
      decided.set(item.line.row, { line: item.line, kind: "UNEXPLAINED", targetId: null, reasons: [], candidateIds: [] });
    } else if (tied.length > 1) {
      decided.set(item.line.row, {
        line: item.line,
        kind: "AMBIGUOUS",
        targetId: null,
        reasons: ["Hay más de un pago posible con la misma coincidencia"],
        candidateIds: tied.slice(0, MAX_LISTED_CANDIDATES).map((candidate) => candidate.payment.id),
      });
    } else {
      used.add(best);
      if (best.source === "REGISTERED") {
        usedRegistered.add(best.payment.id);
      }
      decided.set(item.line.row, { line: item.line, kind: best.source, targetId: best.payment.id, reasons: reasonsOf(item, best), candidateIds: [] });
    }
  }

  const matches = statement.credits.map((line) => decided.get(line.row)!);
  // Los pagos de una coincidencia dudosa tampoco "faltan": solo hay que decidir cuál es.
  const doubtful = new Set([...decided.values()].flatMap((match) => match.candidateIds));
  const first = statement.firstDate;
  const last = statement.lastDate;
  const missingInBank =
    first === null || last === null
      ? []
      : registered.filter((payment) => !usedRegistered.has(payment.id) && !doubtful.has(payment.id) && payment.date >= first && payment.date <= last);
  return { matches, missingInBank };
}
