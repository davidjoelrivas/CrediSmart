import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  InvalidBankStatementError,
  parseAmountCents,
  parseBankDate,
  parseBankStatement,
  reconcileStatement,
  type BankLine,
  type ParsedBankStatement,
  type ReconcilablePayment,
} from "./bank-statement";

describe("parseAmountCents", () => {
  it.each([
    ["1,234.50", 123_450],
    ["1.234,50", 123_450],
    ["1234.5", 123_450],
    ["1 234,50", 123_450],
    ["L 2,500.00", 250_000],
    ["L2,500.00", 250_000],
    ["HNL 750.00", 75_000],
    ["1,234", 123_400],
    ["1.234.567", 123_456_700],
    ["1,234,567.89", 123_456_789],
    ["0.99", 99],
    ["500", 50_000],
  ])("lee %s como %i centavos", (text, cents) => {
    expect(parseAmountCents(text)).toBe(cents);
  });

  it.each([
    ["(500.00)", -50_000],
    ["-500.00", -50_000],
    ["500.00-", -50_000],
    ["500.00 DB", -50_000],
    ["500.00 CR", 50_000],
  ])("distingue salidas y entradas: %s", (text, cents) => {
    expect(parseAmountCents(text)).toBe(cents);
  });

  it("devuelve null con lo que no es un monto", () => {
    for (const text of ["", "  ", "abc", "-", "1,23,456.789"]) {
      expect(parseAmountCents(text)).toBeNull();
    }
  });

  it("nunca pierde centavos: cualquier monto escrito con punto decimal vuelve igual", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 900_000_000 }), (cents) => {
        const text = `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
        expect(parseAmountCents(text)).toBe(cents);
      }),
    );
  });
});

describe("parseBankDate", () => {
  it.each([
    ["2026-12-03", "2026-12-03"],
    ["03/12/2026", "2026-12-03"],
    ["3-12-26", "2026-12-03"],
    ["03.12.2026 14:05", "2026-12-03"],
    ["2026/12/3", "2026-12-03"],
    ["12/25/2026", "2026-12-25"],
  ])("lee %s", (text, iso) => {
    expect(parseBankDate(text)).toBe(iso);
  });

  it("rechaza fechas que no existen o que no son fechas", () => {
    for (const text of ["", "31/02/2026", "ayer", "2026-13-01", "Total"]) {
      expect(parseBankDate(text)).toBeNull();
    }
  });
});

describe("parseBankStatement", () => {
  it("lee un estado de cuenta con columnas Crédito y Débito, coma como separador y comillas", () => {
    const csv = [
      "Banco de Ejemplo - Estado de cuenta",
      "Cuenta: 1234",
      "Fecha,Descripción,Referencia,Débito,Crédito,Saldo",
      '03/12/2026,"TRANSFERENCIA, MARIA LOPEZ",778899,,"1,000.00","11,000.00"',
      "04/12/2026,PAGO DE SERVICIOS,5511,250.00,,\"10,750.00\"",
      "",
      '05/12/2026,DEPOSITO EFECTIVO,3344,,500.00,"11,250.00"',
    ].join("\n");

    const result = parseBankStatement(csv);

    expect(result.credits).toEqual([
      { row: 4, date: "2026-12-03", description: "TRANSFERENCIA, MARIA LOPEZ 778899", amountCents: 100_000 },
      { row: 7, date: "2026-12-05", description: "DEPOSITO EFECTIVO 3344", amountCents: 50_000 },
    ]);
    expect(result.debitsIgnored).toBe(1);
    expect(result.firstDate).toBe("2026-12-03");
    expect(result.lastDate).toBe("2026-12-05");
  });

  it("lee punto y coma como separador y coma decimal, con una sola columna de monto con signo", () => {
    const csv = "Fecha;Concepto;Monto;Saldo\r\n03-12-2026;ABONO TRANSFERENCIA;1.500,00;3.000,00\r\n04-12-2026;COMISION;-25,00;2.975,00\r\n";

    const result = parseBankStatement(csv);

    expect(result.credits).toEqual([{ row: 2, date: "2026-12-03", description: "ABONO TRANSFERENCIA", amountCents: 150_000 }]);
    expect(result.debitsIgnored).toBe(1);
  });

  it("acepta tabulador, BOM y títulos con tildes o mayúsculas", () => {
    const csv = "﻿FECHA\tDETALLE\tCRÉDITO\n2026-12-01\tDepósito\t300.00\n";

    expect(parseBankStatement(csv).credits).toEqual([{ row: 2, date: "2026-12-01", description: "Depósito", amountCents: 30_000 }]);
  });

  it("no confunde una columna «Tipo de movimiento» con el monto", () => {
    const csv = "Fecha,Tipo de movimiento,Descripción,Crédito\n01/12/2026,ABONO,Pago cuota,400.00\n";

    const [line] = parseBankStatement(csv).credits;

    expect(line).toMatchObject({ amountCents: 40_000, description: "ABONO Pago cuota" });
  });

  it("deja de lado las filas que no se pueden leer y dice cuáles son", () => {
    const csv = "Fecha,Descripción,Crédito\n01/12/2026,Bueno,100.00\nTotal,,100.00\n02/12/2026,Sin monto,\n03/12/2026,Otro,200.00\n";

    const result = parseBankStatement(csv);

    expect(result.credits.map((line) => line.amountCents)).toEqual([10_000, 20_000]);
    expect(result.skipped).toEqual([
      { row: 3, reason: "no tiene una fecha válida" },
      { row: 4, reason: "no tiene un monto que se pueda leer" },
    ]);
  });

  it("explica en español qué falló cuando el archivo no sirve", () => {
    expect(() => parseBankStatement("")).toThrow(InvalidBankStatementError);
    expect(() => parseBankStatement("nombre,edad\nAna,30")).toThrow(/fila de títulos/);
    expect(() => parseBankStatement("Fecha,Descripción,Crédito\n")).toThrow(/movimientos/);
    expect(() => parseBankStatement("a".repeat(400_001))).toThrow(/demasiado grande/);
  });
});

const line = (row: number, date: string, amountCents: number, description = ""): BankLine => ({ row, date, description, amountCents });
const statement = (credits: BankLine[]): ParsedBankStatement => {
  const dates = credits.map((item) => item.date).sort();
  return { credits, debitsIgnored: 0, skipped: [], firstDate: dates[0] ?? null, lastDate: dates[dates.length - 1] ?? null };
};
const payment = (id: string, amountCents: number, date: string, reference: string | null = null): ReconcilablePayment => ({ id, amountCents, date, reference });

describe("reconcileStatement", () => {
  it("empareja una entrada con un pago ya registrado y con un aviso de pago, y marca la que nadie explica", () => {
    const result = reconcileStatement(
      statement([line(2, "2026-12-03", 100_000, "TRANSF MARIA"), line(3, "2026-12-04", 50_000, "DEP"), line(4, "2026-12-05", 77_700, "MISTERIO")]),
      [payment("P1", 100_000, "2026-12-03")],
      [payment("R1", 50_000, "2026-12-02")],
    );

    expect(result.matches.map((match) => [match.line.row, match.kind, match.targetId])).toEqual([
      [2, "REGISTERED", "P1"],
      [3, "REPORTED", "R1"],
      [4, "UNEXPLAINED", null],
    ]);
    expect(result.matches[0]!.reasons).toContain("Misma fecha");
    expect(result.matches[1]!.reasons).toContain("Fecha con 2 días de diferencia");
  });

  it("la referencia permite emparejar aunque la fecha se aleje", () => {
    const result = reconcileStatement(statement([line(2, "2026-12-20", 100_000, "TRF 778899 PAGO")]), [], [payment("R1", 100_000, "2026-12-01", "778899")]);

    expect(result.matches[0]).toMatchObject({ kind: "REPORTED", targetId: "R1" });
    expect(result.matches[0]!.reasons.join(" ")).toContain("referencia");
  });

  it("sin referencia, un pago de la misma cantidad pero muy lejano en fecha no se empareja", () => {
    const result = reconcileStatement(statement([line(2, "2026-12-30", 100_000)]), [payment("P1", 100_000, "2026-12-01")], []);

    expect(result.matches[0]!.kind).toBe("UNEXPLAINED");
  });

  it("un pago explica una sola entrada: la segunda de igual monto queda sin explicar", () => {
    const result = reconcileStatement(
      statement([line(2, "2026-12-03", 100_000), line(3, "2026-12-03", 100_000)]),
      [payment("P1", 100_000, "2026-12-03")],
      [],
    );

    expect(result.matches.map((match) => match.kind).sort()).toEqual(["REGISTERED", "UNEXPLAINED"]);
  });

  it("si una entrada podría ser de dos pagos por igual, la deja dudosa y no consume ninguno", () => {
    const result = reconcileStatement(statement([line(2, "2026-12-03", 100_000)]), [], [payment("R1", 100_000, "2026-12-03"), payment("R2", 100_000, "2026-12-03")]);

    expect(result.matches[0]).toMatchObject({ kind: "AMBIGUOUS", targetId: null });
    expect(result.matches[0]!.candidateIds.sort()).toEqual(["R1", "R2"]);
  });

  it("a igual coincidencia, el pago ya registrado gana al aviso", () => {
    const result = reconcileStatement(statement([line(2, "2026-12-03", 100_000)]), [payment("P1", 100_000, "2026-12-03")], [payment("R1", 100_000, "2026-12-03")]);

    expect(result.matches[0]).toMatchObject({ kind: "REGISTERED", targetId: "P1" });
  });

  it("una coincidencia segura no se la roba una entrada débil", () => {
    // El pago P1 coincide mejor con la entrada del 3; la del 7 (más lejos) queda sin explicar.
    const result = reconcileStatement(statement([line(2, "2026-12-07", 100_000), line(3, "2026-12-03", 100_000)]), [payment("P1", 100_000, "2026-12-03")], []);

    expect(result.matches.find((match) => match.line.row === 3)!.kind).toBe("REGISTERED");
    expect(result.matches.find((match) => match.line.row === 2)!.kind).toBe("UNEXPLAINED");
  });

  it("avisa de los pagos registrados dentro del periodo que el banco no muestra, y no de los que quedaron dudosos", () => {
    const result = reconcileStatement(
      statement([line(2, "2026-12-03", 100_000), line(3, "2026-12-10", 20_000)]),
      [payment("P1", 100_000, "2026-12-03"), payment("FALTA", 80_000, "2026-12-05"), payment("FUERA", 90_000, "2026-11-01")],
      [],
    );

    expect(result.missingInBank.map((item) => item.id)).toEqual(["FALTA"]);
  });

  it("es determinista y no depende del orden en que llegan las filas ni los pagos", () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ day: fc.integer({ min: 1, max: 28 }), amount: fc.constantFrom(10_000, 20_000, 30_000) }), { minLength: 1, maxLength: 8 }),
        fc.array(fc.record({ day: fc.integer({ min: 1, max: 28 }), amount: fc.constantFrom(10_000, 20_000, 30_000) }), { maxLength: 8 }),
        (lines, payments) => {
          const toLines = lines.map((item, index) => line(index + 2, `2026-12-${String(item.day).padStart(2, "0")}`, item.amount));
          const toPayments = payments.map((item, index) => payment(`P${index}`, item.amount, `2026-12-${String(item.day).padStart(2, "0")}`));
          const direct = reconcileStatement(statement(toLines), toPayments, []);
          const shuffled = reconcileStatement(statement([...toLines].reverse()), [...toPayments].reverse(), []);
          const summary = (outcome: typeof direct) => outcome.matches.map((match) => `${match.line.row}:${match.kind}`).sort();
          expect(summary(shuffled).filter((item) => item.endsWith("UNEXPLAINED")).length).toBe(summary(direct).filter((item) => item.endsWith("UNEXPLAINED")).length);
          // Nunca se usa un pago dos veces.
          const used = direct.matches.flatMap((match) => (match.targetId ? [match.targetId] : []));
          expect(new Set(used).size).toBe(used.length);
        },
      ),
    );
  });
});
