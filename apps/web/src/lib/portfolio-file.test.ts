import { describe, expect, it } from "vitest";
import { detectDelimiter, parseCsv, parseDate, parsePortfolioFile, templateCsv, toCsv } from "./portfolio-file";

describe("parseCsv", () => {
  it("entiende comillas, comillas escapadas y saltos de línea dentro de una celda", () => {
    const table = parseCsv('a;b;c\r\n"uno; dos";"di ""hola""";"línea 1\nlínea 2"\r\n', ";");

    expect(table).toEqual([["a", "b", "c"], ["uno; dos", 'di "hola"', "línea 1\nlínea 2"]]);
  });

  it("detecta si el archivo usa punto y coma, coma o tabulador", () => {
    expect(detectDelimiter("a;b;c\n1;2;3")).toBe(";");
    expect(detectDelimiter("a,b,c\n1,2,3")).toBe(",");
    expect(detectDelimiter("a\tb\tc")).toBe("\t");
  });
});

describe("parseDate", () => {
  it("acepta AAAA-MM-DD y DD/MM/AAAA", () => {
    expect(parseDate("2026-11-05")).toBe("2026-11-05");
    expect(parseDate("5/11/2026")).toBe("2026-11-05");
    expect(parseDate("05-11-2026")).toBe("2026-11-05");
    expect(parseDate("ayer")).toBeNull();
  });
});

describe("parsePortfolioFile", () => {
  it("lee la plantilla de ejemplo completa", () => {
    const { rows, problems } = parsePortfolioFile(templateCsv());

    expect(problems).toEqual([]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      line: 2,
      fullName: "María Fernanda López",
      nationalId: "0801-1990-12345",
      principalCents: 1_000_000,
      rateBp: 500,
      ratePeriod: "MONTHLY",
      paymentFrequency: "BIWEEKLY",
      installments: 4,
      interestMethod: "FLAT",
      startDate: "2026-11-01",
      payments: [{ date: "2026-11-15", amountCents: 275_000 }],
    });
    expect(rows[1]).toMatchObject({ interestMethod: "DECLINING", paymentFrequency: "WEEKLY", payments: [] });
  });

  it("acepta encabezados con tildes y mayúsculas, montos con coma y varios pagos", () => {
    const text = "Nombre,DNI,Teléfono,Monto,Tasa (%),Periodo tasa,Frecuencia pago,Cuotas,Fecha inicio,Método interés,Pagos\n" +
      '"Pérez, Juan",0801199012345,,"2,500.50",5.5,Mensual,Quincenal,6,05/10/2026,,"2026-10-19:500|2026-11-02:1,000.25"';

    const { rows, problems } = parsePortfolioFile(text);

    expect(problems).toEqual([]);
    expect(rows[0]).toMatchObject({
      fullName: "Pérez, Juan",
      principalCents: 250_050,
      rateBp: 550,
      startDate: "2026-10-05",
      interestMethod: "FLAT",
      payments: [{ date: "2026-10-19", amountCents: 50_000 }, { date: "2026-11-02", amountCents: 100_025 }],
    });
  });

  it("avisa qué línea y qué dato está mal, sin detener las demás", () => {
    const base = "nombre;dni;telefono;monto;tasa_porcentaje;periodo_tasa;frecuencia_pago;cuotas;fecha_inicio;metodo_interes;pagos\n";
    const text = base +
      "Ana;0801199012345;;abc;5;mensual;quincenal;4;2026-11-01;;\n" +
      "Luis;0801199012346;;1000;5;anual;quincenal;4;2026-11-01;;\n" +
      "Eva;0801199012347;;1000;5;mensual;quincenal;4;2026-11-01;;fecha:mala\n" +
      "Rosa;0801199012348;;1000;5;mensual;quincenal;4;2026-11-01;;";

    const { rows, problems } = parsePortfolioFile(text);

    expect(rows.map((row) => row.fullName)).toEqual(["Rosa"]);
    expect(problems.map((problem) => problem.line)).toEqual([2, 3, 4]);
    expect(problems[0]!.message).toMatch(/Monto inválido/);
    expect(problems[1]!.message).toMatch(/Periodo de la tasa/);
    expect(problems[2]!.message).toMatch(/Pago inválido/);
  });

  it("si faltan columnas lo dice y manda a la plantilla; un archivo vacío también", () => {
    expect(parsePortfolioFile("nombre;dni\nAna;123").problems[0]!.message).toMatch(/Faltan columnas: .*monto/);
    expect(parsePortfolioFile("").problems[0]!.message).toMatch(/vacío/);
  });
});

describe("toCsv", () => {
  it("cita lo que lleva punto y coma, comillas o saltos de línea", () => {
    expect(toCsv(["a", "b"], [["x;y", 'di "hi"'], [1, 2]])).toBe('﻿a;b\r\n"x;y";"di ""hi"""\r\n1;2\r\n');
  });
});
