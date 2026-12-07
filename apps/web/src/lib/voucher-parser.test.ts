import { describe, expect, it } from "vitest";
import { centsFromText, hasSuggestion, parseVoucher } from "./voucher-parser";

const TODAY = "2026-12-07";

describe("centsFromText", () => {
  it.each([
    ["1,500.00", 150_000],
    ["1500.00", 150_000],
    ["1.500,00", 150_000],
    ["1,500", 150_000],
    ["1.500", 150_000],
    ["500", 50_000],
    ["500.5", 50_050],
    ["12,345,678.90", null],
    ["0.00", null],
    ["abc", null],
    ["1,2,3x", null],
  ])("%s → %s", (text, expected) => {
    expect(centsFromText(text)).toBe(expected);
  });
});

describe("comprobantes de banco", () => {
  it("transferencia con monto, fecha y referencia con sus palabras", () => {
    const text = `BANCO ATLANTIDA
Comprobante de transferencia
Fecha: 05/12/2026  10:23:49
Monto: L 1,500.00
Cuenta destino: 210900184400
Número de referencia: 88991234
Saldo disponible: L 12,300.55`;
    expect(parseVoucher(text, TODAY)).toEqual({ amountCents: 150_000, paidOn: "2026-12-05", reference: "88991234" });
  });

  it("el saldo y las comisiones no se confunden con el monto", () => {
    const text = `Transferencia realizada
Saldo disponible: L 25,000.00
Comisión: L 15.00
Monto transferido: L 800.00`;
    expect(parseVoucher(text, TODAY).amountCents).toBe(80_000);
    expect(parseVoucher("Saldo disponible: L 25,000.00\nComisión L 15.00", TODAY).amountCents).toBeNull();
  });

  it("los miles separados con un espacio («12 500.00») se leen completos, y dos cifras sueltas no se unen", () => {
    expect(parseVoucher("Fecha: 30/11/2026\nMonto: L 12 500.00\nReferencia: 11203948\nDisponible: L 31 000.00", TODAY)).toEqual({ amountCents: 1_250_000, paidOn: "2026-11-30", reference: "11203948" });
    expect(parseVoucher("Monto L 800.00 folio 12 345", TODAY).amountCents).toBe(80_000);
  });

  it("el monto en la línea de abajo de su palabra", () => {
    expect(parseVoucher("Monto\nL 2,350.50\nFecha\n03-12-2026", TODAY)).toMatchObject({ amountCents: 235_050, paidOn: "2026-12-03" });
  });

  it("fechas escritas con letras, con año corto y en formato internacional", () => {
    expect(parseVoucher("Fecha: 5 dic 2026", TODAY).paidOn).toBe("2026-12-05");
    expect(parseVoucher("Realizado el 5 de diciembre de 2026", TODAY).paidOn).toBe("2026-12-05");
    expect(parseVoucher("Fecha 05/12/26", TODAY).paidOn).toBe("2026-12-05");
    expect(parseVoucher("Fecha 2026-12-05", TODAY).paidOn).toBe("2026-12-05");
    expect(parseVoucher("Fecha: 28 ene. 2026", TODAY).paidOn).toBe("2026-01-28");
  });

  it("descarta fechas imposibles, del futuro o de antes del sistema", () => {
    expect(parseVoucher("Fecha: 31/02/2026", TODAY).paidOn).toBeNull();
    expect(parseVoucher("Fecha: 15/01/2027", TODAY).paidOn).toBeNull();
    expect(parseVoucher("Fecha: 15/01/2015", TODAY).paidOn).toBeNull();
    // Hoy y mañana (por la hora del servidor o del teléfono) sí valen.
    expect(parseVoucher("Fecha: 08/12/2026", TODAY).paidOn).toBe("2026-12-08");
  });

  it("prefiere la fecha rotulada «Fecha» sobre otras fechas del papel", () => {
    expect(parseVoucher("Generado 06/12/2026\nFecha de la operación: 04/12/2026", TODAY).paidOn).toBe("2026-12-04");
  });

  it("corrige los ceros leídos como letra O dentro de las cifras", () => {
    const text = "Monto: L 1,5OO.OO\nReferencia: 8899O12\nFecha: O5/12/2O26";
    expect(parseVoucher(text, TODAY)).toEqual({ amountCents: 150_000, paidOn: "2026-12-05", reference: "8899012" });
  });

  it("la referencia puede llevar letras y guiones, o venir en la línea siguiente", () => {
    expect(parseVoucher("Ref.: TRX-889900", TODAY).reference).toBe("TRX-889900");
    expect(parseVoucher("Referencia\n556677889", TODAY).reference).toBe("556677889");
    expect(parseVoucher("No. de autorización 123456", TODAY).reference).toBe("123456");
    expect(parseVoucher("Confirmación: ABC123456", TODAY).reference).toBe("ABC123456");
  });

  it("una palabra después de «comprobante» no es una referencia", () => {
    expect(parseVoucher("Comprobante de transferencia\nTransferencia exitosa", TODAY).reference).toBeNull();
  });

  it("un depósito: monto con símbolo y referencia del documento", () => {
    const text = "DEPOSITO EN CUENTA\n05/12/2026\nDocumento No. 0045512\nValor depositado L. 3,000.00";
    expect(parseVoucher(text, TODAY)).toEqual({ amountCents: 300_000, paidOn: "2026-12-05", reference: "0045512" });
  });

  it("de una foto ilegible o sin datos no se inventa nada", () => {
    for (const text of ["", "   \n  ", "xj3 ¿¿ ~~ ///", "Gracias por su preferencia\nBanco de ejemplo"]) {
      const suggestion = parseVoucher(text, TODAY);
      expect(suggestion).toEqual({ amountCents: null, paidOn: null, reference: null });
      expect(hasSuggestion(suggestion)).toBe(false);
    }
  });

  it("una hora o un teléfono sueltos no son un monto", () => {
    expect(parseVoucher("Hora 10:23\nTeléfono 9988-7766\nTotal 12345", TODAY).amountCents).toBeNull();
  });

  it("si solo se reconoce una parte, se sugiere esa parte", () => {
    const suggestion = parseVoucher("Monto: L 900.00", TODAY);
    expect(suggestion).toEqual({ amountCents: 90_000, paidOn: null, reference: null });
    expect(hasSuggestion(suggestion)).toBe(true);
  });
});
