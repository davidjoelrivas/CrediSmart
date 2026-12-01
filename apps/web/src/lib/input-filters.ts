/**
 * Filtros para lo que se escribe en los campos numéricos. Se aplican mientras la persona escribe: las letras ni siquiera
 * aparecen, y los números no pasan de la longitud que corresponde (DNI de 13 dígitos, teléfono de 8, RTN de 14).
 * La API vuelve a validar todo: esto es para guiar a quien escribe, no para confiar en el navegador.
 */

/** Deja solo los dígitos (acepta que peguen «0801-1990-12345» o «9988 7766») y corta en `max`. */
export function digitsOnly(value: string, max: number): string {
  return value.replace(/\D/g, "").slice(0, max);
}

function grouped(digits: string, groups: number[]): string {
  const parts: string[] = [];
  let at = 0;
  for (const size of groups) {
    if (at >= digits.length) {
      break;
    }
    parts.push(digits.slice(at, at + size));
    at += size;
  }
  return parts.join("-");
}

/** DNI hondureño: 13 dígitos, escrito como 0801-1990-12345. */
export function dniText(value: string): string {
  return grouped(digitsOnly(value, 13), [4, 4, 5]);
}

/** Teléfono de Honduras: 8 dígitos, escrito como 9988-7766. */
export function phoneText(value: string): string {
  return grouped(digitsOnly(value, 8), [4, 4]);
}

/** RTN: 14 dígitos, escrito como 0801-1990-123456. */
export function rtnText(value: string): string {
  return grouped(digitsOnly(value, 14), [4, 4, 6]);
}

/** Un entero de hasta `max` dígitos (cuotas, días…). */
export function integerText(value: string, max = 3): string {
  return digitsOnly(value, max);
}

/**
 * Un monto en lempiras: solo dígitos, comas de miles y un punto decimal con hasta 2 decimales.
 * «ocho mil» o «8,000 lempiras» no pasan: las letras se descartan.
 */
export function moneyText(value: string): string {
  const kept = value.replace(/[^\d.,]/g, "");
  const dot = kept.indexOf(".");
  const whole = (dot < 0 ? kept : kept.slice(0, dot)).replace(/\./g, "");
  const decimals = dot < 0 ? null : kept.slice(dot + 1).replace(/[.,]/g, "").slice(0, 2);
  return (decimals === null ? whole : `${whole}.${decimals}`).slice(0, 15);
}

/** Un número con hasta 2 decimales (tasas, porcentajes). La coma decimal se convierte en punto. */
export function decimalText(value: string, maxLength = 6): string {
  const kept = value.replace(",", ".").replace(/[^\d.]/g, "");
  const dot = kept.indexOf(".");
  const text = dot < 0 ? kept : `${kept.slice(0, dot)}.${kept.slice(dot + 1).replace(/\./g, "").slice(0, 2)}`;
  return text.slice(0, maxLength);
}
