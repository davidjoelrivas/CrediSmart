import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canReadWithOcr, OcrFailure, readImageText } from "./ocr";

const terminate = vi.fn(async () => undefined);
const recognize = vi.fn();
const createWorker = vi.fn();
vi.mock("tesseract.js", () => ({ createWorker: (...args: unknown[]) => createWorker(...args) }));

const photo = new File(["x"], "comprobante.png", { type: "image/png" });

beforeEach(() => {
  terminate.mockClear();
  recognize.mockReset();
  createWorker.mockReset();
  createWorker.mockResolvedValue({ recognize, terminate });
});
afterEach(() => vi.useRealTimers());

describe("canReadWithOcr", () => {
  it("lee fotos (PNG, JPG, WebP) y nada más", () => {
    expect(canReadWithOcr(photo)).toBe(true);
    expect(canReadWithOcr(new File(["x"], "a.jpg", { type: "image/jpeg" }))).toBe(true);
    expect(canReadWithOcr(new File(["x"], "a.webp", { type: "image/webp" }))).toBe(true);
    expect(canReadWithOcr(new File(["x"], "a.pdf", { type: "application/pdf" }))).toBe(false);
    expect(canReadWithOcr(new File(["x"], "a.svg", { type: "image/svg+xml" }))).toBe(false);
    expect(canReadWithOcr(null)).toBe(false);
  });
});

describe("readImageText", () => {
  it("lee con el lector del propio sitio (nada de otros dominios ni de blobs) y lo libera al terminar", async () => {
    recognize.mockResolvedValue({ data: { text: "Monto: L 100.00" } });
    const progress = vi.fn();
    createWorker.mockImplementation(async (_lang: string, _oem: number, options: { logger: (m: object) => void }) => {
      options.logger({ status: "loading language traineddata", progress: 0.5 });
      options.logger({ status: "recognizing text", progress: 0.75 });
      return { recognize, terminate };
    });

    expect(await readImageText(photo, progress)).toBe("Monto: L 100.00");
    const [lang, oem, options] = createWorker.mock.calls[0]!;
    expect(lang).toBe("spa");
    expect(oem).toBe(1);
    expect(options).toMatchObject({ workerPath: "/ocr/worker.min.js", corePath: "/ocr", langPath: "/ocr/lang", workerBlobURL: false, gzip: true });
    expect(progress).toHaveBeenCalledWith({ step: "loading", fraction: 0.5 });
    expect(progress).toHaveBeenCalledWith({ step: "reading", fraction: 0.75 });
    expect(terminate).toHaveBeenCalledTimes(1);
  });

  it("si el lector falla, avisa con un mensaje para la persona y también lo libera", async () => {
    recognize.mockRejectedValue(new Error("out of memory"));
    await expect(readImageText(photo)).rejects.toThrow(OcrFailure);
    await expect(readImageText(photo)).rejects.toThrow(/Escribe los datos tú/);
    expect(terminate).toHaveBeenCalledTimes(2);
  });

  it("si ni siquiera se puede crear el lector (sin red, sin memoria), también es un aviso, no un error técnico", async () => {
    createWorker.mockRejectedValue(new Error("failed to fetch"));
    await expect(readImageText(photo)).rejects.toThrow(/No se pudo leer la foto/);
  });

  it("una lectura que nunca termina se corta a los 90 segundos", async () => {
    vi.useFakeTimers();
    recognize.mockReturnValue(new Promise(() => undefined));
    const reading = readImageText(photo);
    const outcome = expect(reading).rejects.toThrow(/tardó demasiado/);
    await vi.advanceTimersByTimeAsync(90_001);
    await outcome;
    expect(terminate).toHaveBeenCalled();
  });
});
