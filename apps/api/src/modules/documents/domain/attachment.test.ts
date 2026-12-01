import { describe, expect, it } from "vitest";
import { safeFilename, sniffContentType } from "./attachment";

describe("sniffContentType", () => {
  it("reconoce PDF, JPEG y PNG por su contenido", () => {
    expect(sniffContentType(Buffer.from("%PDF-1.7 ..."))).toBe("application/pdf");
    expect(sniffContentType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]))).toBe("image/jpeg");
    expect(sniffContentType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]))).toBe("image/png");
  });

  it("no acepta HTML, scripts, ejecutables, SVG ni archivos vacíos o truncados", () => {
    expect(sniffContentType(Buffer.from("<html><script>alert(1)</script>"))).toBeNull();
    expect(sniffContentType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
    expect(sniffContentType(Buffer.from([0x4d, 0x5a, 0x90, 0x00]))).toBeNull();
    expect(sniffContentType(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
    expect(sniffContentType(Buffer.alloc(0))).toBeNull();
  });
});

describe("safeFilename", () => {
  it("deja el nombre legible y le pone la extensión del tipo real", () => {
    expect(safeFilename("DNI frente.jpg", "image/png")).toBe("DNI frente.png");
    expect(safeFilename("contrato firmado", "application/pdf")).toBe("contrato firmado.pdf");
    expect(safeFilename("María López (copia).JPEG", "image/jpeg")).toBe("María López (copia).jpg");
  });

  it("quita rutas, comillas, saltos de línea y puntos al inicio", () => {
    expect(safeFilename("../../etc/passwd", "application/pdf")).toBe("etc passwd.pdf");
    expect(safeFilename('a"b\r\nSet-Cookie: x=1.png', "image/png")).toBe("abSet-Cookie x1.png");
    expect(safeFilename("...oculto.png", "image/png")).toBe("oculto.png");
  });

  it("si no queda nada, usa un nombre genérico y limita el largo", () => {
    expect(safeFilename("???", "image/png")).toBe("archivo.png");
    expect(safeFilename("x".repeat(500), "application/pdf").length).toBeLessThanOrEqual(104);
  });
});
