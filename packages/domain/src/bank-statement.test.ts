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
    ["L. 1500.00", 150_000],
    ["Lps. 2,500.50", 250_050],
    ["1,500.00 HNL.", 150_000],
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
    // «1.500.00» (puntos mezclados) es ambiguo: se rechaza en vez de adivinar y leer 150,000.
    for (const text of ["", "  ", "abc", "-", "1,23,456.789", "1.500.00", "1,500,00"]) {
      expect(parseAmountCents(text)).toBeNull();
    }
  });

  it("un texto enorme no la hace lenta (se lee en una sola pasada) y los casos con rodeos siguen igual", () => {
    const started = Date.now();
    for (const text of ["a".repeat(200_000) + "1", "1" + "x".repeat(200_000), " ".repeat(200_000) + "5 CR", "DB".repeat(100_000)]) {
      parseAmountCents(text);
    }
    expect(Date.now() - started).toBeLessThan(2000);
    expect(parseAmountCents("   500.00   DB  ")).toBe(-50_000);
    expect(parseAmountCents("  L.  1,500.00 CR.")).toBe(150_000);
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

describe("formatos distintos de bancos (variantes sintéticas de los patrones comunes)", () => {
  it("separador punto y coma, coma decimal y filas de cuenta antes de los títulos", () => {
    const csv = ["Cuenta;123-456-789;Lempiras", "Periodo;01/12/2026 al 31/12/2026", "", "Fecha;Descripción;Referencia;Débito;Crédito;Saldo", "03/12/2026;TRF RECIBIDA MARIA;778899;;1.250,50;5.000,00", "04/12/2026;PAGO TARJETA;1122;300,00;;4.700,00"].join("\r\n");

    expect(parseBankStatement(csv).credits).toEqual([{ row: 5, date: "2026-12-03", description: "TRF RECIBIDA MARIA 778899", amountCents: 125_050 }]);
  });

  it("una sola columna de monto con sufijo CR/DB y fechas con guiones", () => {
    const csv = "Fecha,Concepto,Monto,Saldo\n03-12-2026,ABONO CUENTA,\"2,000.00 CR\",\"9,000.00 CR\"\n04-12-2026,CARGO,\"150.00 DB\",\"8,850.00 CR\"\n";

    const result = parseBankStatement(csv);

    expect(result.credits.map((item) => item.amountCents)).toEqual([200_000]);
    expect(result.debitsIgnored).toBe(1);
  });

  it("montos con «L.» o «HNL», fechas año/mes/día y una fila de totales al final", () => {
    const csv = "Fecha,Descripción,Crédito\n2026/12/03,Depósito,L. 1500.00\n2026/12/05,Transferencia,HNL 250.50\nTotal créditos,,1750.50\n";

    const result = parseBankStatement(csv);

    expect(result.credits.map((item) => item.amountCents)).toEqual([150_000, 25_050]);
    expect(result.skipped).toEqual([{ row: 4, reason: "no tiene una fecha válida" }]);
  });

  it("el separador de miles junto al decimal no se confunde en ningún sentido", () => {
    for (const [text, cents] of [["12,345.67", 1_234_567], ["12.345,67", 1_234_567], ["12 345,67", 1_234_567], ["12345.67", 1_234_567]] as const) {
      expect(parseAmountCents(text)).toBe(cents);
    }
  });
});

describe("robustez con entradas hostiles o enormes", () => {
  it("con texto cualquiera nunca falla de otra forma que con un aviso claro", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 600 }), (text) => {
        try {
          const result = parseBankStatement(text);
          expect(result.credits.every((item) => item.amountCents > 0 && /^\d{4}-\d{2}-\d{2}$/.test(item.date))).toBe(true);
        } catch (error) {
          expect(error).toBeInstanceOf(InvalidBankStatementError);
        }
      }),
      { numRuns: 400 },
    );
  });

  it("con una tabla armada al azar (comillas, separadores y saltos mezclados) tampoco falla raro", () => {
    const cell = fc.oneof(fc.constantFrom("", "Fecha", "Crédito", "Débito", "03/12/2026", "1,000.00", '"a,b"', '"x\ny"', "(5.00)", "L 3"), fc.string({ maxLength: 8 }));
    fc.assert(
      fc.property(fc.array(fc.array(cell, { minLength: 1, maxLength: 5 }), { minLength: 1, maxLength: 12 }), fc.constantFrom(",", ";", "\t"), (table, separator) => {
        const text = ["Fecha", "Descripción", "Crédito"].join(separator) + "\n" + table.map((row) => row.join(separator)).join("\n");
        try {
          parseBankStatement(text);
        } catch (error) {
          expect(error).toBeInstanceOf(InvalidBankStatementError);
        }
      }),
      { numRuns: 300 },
    );
  });

  it("rechaza un archivo con demasiadas filas con un aviso claro", () => {
    const rows = ["Fecha,Descripción,Crédito", ...Array.from({ length: 3100 }, (_, index) => `03/12/2026,x${index},1.00`)];

    expect(() => parseBankStatement(rows.join("\n"))).toThrow(/demasiadas filas/);
  });

  it("el peor caso (miles de entradas y pagos idénticos) no se atasca y no lista miles de candidatos", () => {
    const rows = ["Fecha,Descripción,Crédito", ...Array.from({ length: 3000 }, (_, index) => `03/12/2026,TRANSFERENCIA ${index},100.00`)];
    const statement = parseBankStatement(rows.join("\n"));
    const payments = Array.from({ length: 3000 }, (_, index) => payment(`P${index}`, 10_000, "2026-12-03", `REFERENCIA${index}`));

    const started = Date.now();
    const outcome = reconcileStatement(statement, payments, []);
    const elapsed = Date.now() - started;

    // Límite holgado a propósito: la medición de cobertura del CI lo hace varias veces más lento. Sin la mejora
    // de rendimiento esto tardaba muchas veces más; aquí solo se vigila que no vuelva a atascarse.
    expect(elapsed).toBeLessThan(25_000);
    expect(outcome.matches.every((match) => match.kind === "AMBIGUOUS" && match.candidateIds.length <= 5)).toBe(true);
  }, 60_000);

  it("un archivo normal de un mes (cientos de filas con pagos variados) se empareja casi al instante", () => {
    const rows = ["Fecha,Descripción,Referencia,Débito,Crédito"];
    for (let index = 0; index < 400; index++) {
      rows.push(`${String((index % 28) + 1).padStart(2, "0")}/12/2026,TRF CLIENTE,REF${100000 + index},,${(1000 + index).toFixed(2)}`);
    }
    const statement = parseBankStatement(rows.join("\n"));
    const payments = Array.from({ length: 400 }, (_, index) => payment(`P${index}`, (1000 + index) * 100, `2026-12-${String((index % 28) + 1).padStart(2, "0")}`, `REF${100000 + index}`));

    const started = Date.now();
    const outcome = reconcileStatement(statement, payments, []);

    expect(Date.now() - started).toBeLessThan(5000);
    expect(outcome.matches.every((match) => match.kind === "REGISTERED")).toBe(true);
    expect(outcome.missingInBank).toEqual([]);
  });
});
