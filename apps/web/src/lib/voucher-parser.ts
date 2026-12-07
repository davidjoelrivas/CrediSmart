/**
 * Saca de un texto leído de la foto de un comprobante (transferencia, depósito) lo que se pide al avisar un pago: monto, fecha y número de
 * referencia. Es una AYUDA: el texto del OCR trae errores y los comprobantes de cada banco son distintos, así que solo se sugiere lo que
 * se puede reconocer con seguridad razonable y la persona revisa y confirma. Lo que no está claro se deja vacío en lugar de adivinarlo.
 */
export interface VoucherSuggestion {
  amountCents: number | null;
  /** AAAA-MM-DD */
  paidOn: string | null;
  reference: string | null;
}

const MONTHS: Record<string, number> = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12 };

/** Palabras que anuncian el monto de la operación, y las que anuncian cifras que NO son el monto. */
const AMOUNT_WORDS = /\b(monto|valor|importe|total|transferid[oa]|depositad[oa]|pagad[oa]|pago|cantidad|d[eé]bito|debito|transferencia|dep[oó]sito)\b/i;
const NOT_AMOUNT_WORDS = /\b(saldo|disponible|balance|comisi[oó]n|comision|impuesto|isv|cargo|fee|tasa|cambio|l[ií]mite)\b/i;
const CURRENCY = /(?:\bL\.?|\bLps?\.?|\bHNL\b|\bLempiras?\b)\s*$/i;

/** Los comprobantes impresos leídos por OCR confunden la letra O con el cero dentro de las cifras. */
function fixDigits(text: string): string {
  return text.replace(/[\dOo][\dOo.,]{2,}/g, (token) => (/\d/.test(token) ? token.replace(/[Oo]/g, "0") : token));
}

/** «1,500.00», «1.500,00», «1500.5», «L 1 500.00» → centavos. null si no se entiende o es absurdo. */
export function centsFromText(raw: string): number | null {
  const text = raw.replace(/\s/g, "");
  if (!/^\d[\d.,]*$/.test(text)) return null;
  const lastDot = text.lastIndexOf(".");
  const lastComma = text.lastIndexOf(",");
  const decimalAt = Math.max(lastDot, lastComma);
  let integer = text;
  let decimals = "";
  if (decimalAt >= 0) {
    const tail = text.slice(decimalAt + 1);
    const separators = (text.match(/[.,]/g) ?? []).length;
    // Un solo separador seguido de 3 cifras es de miles («1,500»); con 1 o 2 cifras es decimal; con más de un separador igual, el último manda.
    if (tail.length <= 2 || (separators > 1 && tail.length !== 3) || (lastDot >= 0 && lastComma >= 0)) {
      integer = text.slice(0, decimalAt);
      decimals = tail;
    }
  }
  const whole = Number(integer.replace(/[.,]/g, ""));
  if (!Number.isFinite(whole) || (decimals && !/^\d{1,2}$/.test(decimals))) return null;
  const cents = whole * 100 + (decimals ? Number(decimals.padEnd(2, "0")) : 0);
  return cents > 0 && cents < 1_000_000_000 ? cents : null;
}

function amountIn(lines: string[]): number | null {
  const found: Array<{ cents: number; score: number }> = [];
  lines.forEach((original, index) => {
    const line = fixDigits(original);
    const wordsHere = AMOUNT_WORDS.test(line);
    const wordsBefore = !wordsHere && AMOUNT_WORDS.test(lines[index - 1] ?? "") && /^[\s:.\-L$A-Za-z]{0,12}\d/.test(line);
    const bad = NOT_AMOUNT_WORDS.test(line) || (!wordsHere && NOT_AMOUNT_WORDS.test(lines[index - 1] ?? ""));
    // Algunos bancos separan los miles con un espacio («12 500.00»); se acepta solo si trae decimales, para no unir dos cifras sueltas.
    for (const match of line.matchAll(/(?<![\d.,/:-])(\d{1,3}(?: \d{3})+[.,]\d{2}|\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{2})?|\d+(?:[.,]\d{1,2})?)(?![\d/:-]|[.,]\d)/g)) {
      const token = match[1]!;
      const before = line.slice(0, match.index);
      const withCurrency = CURRENCY.test(before) || /\$\s*$/.test(before);
      const hasDecimals = /[.,]\d{2}$/.test(token);
      // Un número suelto sin decimales ni moneda (una hora, un folio, un teléfono) no es un monto.
      if (!hasDecimals && !withCurrency) continue;
      const cents = centsFromText(token);
      if (cents === null) continue;
      const score = (wordsHere ? 3 : 0) + (wordsBefore ? 2 : 0) + (withCurrency ? 2 : 0) + (hasDecimals ? 1 : 0) - (bad ? 4 : 0);
      found.push({ cents, score });
    }
  });
  const best = found.filter((item) => item.score >= 3).sort((first, second) => second.score - first.score)[0];
  return best?.cents ?? null;
}

const isRealDate = (year: number, month: number, day: number): boolean => {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};
const iso = (year: number, month: number, day: number): string => `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
const fullYear = (value: string): number => (value.length === 2 ? 2000 + Number(value) : Number(value));

function datesIn(line: string): string[] {
  const results: Array<{ at: number; date: string }> = [];
  const push = (at: number, year: number, month: number, day: number) => {
    if (isRealDate(year, month, day)) results.push({ at, date: iso(year, month, day) });
  };
  for (const m of line.matchAll(/(?<!\d)(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/g)) push(m.index, Number(m[1]), Number(m[2]), Number(m[3]));
  for (const m of line.matchAll(/(?<!\d)(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?!\d)/g)) push(m.index, fullYear(m[3]!), Number(m[2]), Number(m[1]));
  for (const m of line.matchAll(/(?<!\d)(\d{1,2})\s*(?:de\s+)?([A-Za-zÁÉÍÓÚáéíóú]{3,10})\.?,?\s*(?:de(?:l)?\s+)?(\d{4}|\d{2})(?!\d)/g)) {
    const month = MONTHS[m[2]!.slice(0, 3).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")];
    if (month) push(m.index, fullYear(m[3]!), month, Number(m[1]));
  }
  return results.sort((first, second) => first.at - second.at).map((item) => item.date);
}

function dateIn(lines: string[], today: string): string | null {
  const limit = new Date(`${today}T00:00:00Z`);
  limit.setUTCDate(limit.getUTCDate() + 1);
  const latest = limit.toISOString().slice(0, 10);
  const candidates: Array<{ date: string; score: number }> = [];
  lines.forEach((original) => {
    // Las fechas también salen con ceros leídos como la letra O («O5/12/2O26»).
    const line = original.replace(/[\dOo]{1,4}(?:[-/.][\dOo]{1,4}){2}/g, (token) => (/\d/.test(token) ? token.replace(/[Oo]/g, "0") : token));
    for (const date of datesIn(line)) {
      // Un comprobante no puede ser del futuro ni de antes de que existiera este sistema.
      if (date > latest || date < "2020-01-01") continue;
      candidates.push({ date, score: /\bfecha\b/i.test(line) ? 2 : 0 });
    }
  });
  return candidates.sort((first, second) => second.score - first.score)[0]?.date ?? null;
}

/** Palabras que anuncian el número de referencia, de la más específica a la más general. */
const REFERENCE_WORDS = [
  /\breferencia\b|\bref\b\.?/i,
  /\b(?:n[uú]mero|no\.?|n[°º]?)\s*de\s*(?:transacci[oó]n|operaci[oó]n|autorizaci[oó]n|confirmaci[oó]n)\b|\btransacci[oó]n\b|\btrx\b|\bautorizaci[oó]n\b|\bconfirmaci[oó]n\b|\boperaci[oó]n\b/i,
  /\bcomprobante\b|\bdocumento\b|\bfolio\b|\brecibo\b/i,
];

function referenceToken(rest: string): string | null {
  for (const raw of rest.split(/[\s:;,#]+/)) {
    const token = raw.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "");
    if (token.length < 4 || token.length > 24 || !/^[A-Za-z0-9-]+$/.test(token)) continue;
    const digits = (token.match(/\d/g) ?? []).length;
    const letters = (token.match(/[A-Za-z]/g) ?? []).length;
    // Un número de referencia lleva sobre todo cifras: «889900», «TRX-889900». Una palabra («transferencia») no sirve.
    if (digits < 4 && !(digits >= 2 && letters <= 3)) continue;
    // O e I dentro de una referencia casi numérica son ceros y unos mal leídos.
    return digits >= token.length * 0.6 ? token.toUpperCase().replace(/O/g, "0").replace(/I/g, "1") : token.toUpperCase();
  }
  return null;
}

function referenceIn(lines: string[]): string | null {
  for (const words of REFERENCE_WORDS) {
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index]!;
      const match = words.exec(line);
      if (!match) continue;
      const here = referenceToken(fixDigits(line.slice(match.index + match[0].length)));
      if (here) return here;
      // «Referencia» sola en su línea y el número en la siguiente.
      if (line.slice(match.index + match[0].length).trim().length < 3) {
        const next = referenceToken(fixDigits(lines[index + 1] ?? ""));
        if (next) return next;
      }
    }
  }
  return null;
}

export function parseVoucher(text: string, today: string): VoucherSuggestion {
  const lines = text
    .replace(/ /g, " ")
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  return { amountCents: amountIn(lines), paidOn: dateIn(lines, today), reference: referenceIn(lines) };
}

export const hasSuggestion = (suggestion: VoucherSuggestion): boolean => suggestion.amountCents !== null || suggestion.paidOn !== null || suggestion.reference !== null;
