/**
 * Lee el texto de la foto de un comprobante con Tesseract, EN EL NAVEGADOR de la persona: la foto no se envía a ningún servidor para esto.
 * El lector pesa unos 6 MB (motor + idioma español) y solo se descarga cuando alguien lo pide por primera vez; después queda en la memoria del
 * navegador. Todo sale de este mismo sitio (/ocr), que es lo único que permite la política de seguridad.
 */

/** Formatos que el lector entiende. Un PDF no: para eso la persona escribe los datos. */
export const OCR_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

export const canReadWithOcr = (file: File | null): file is File => file !== null && (OCR_TYPES as readonly string[]).includes(file.type);

/** Más de esto es una foto sin remedio (o un teléfono muy lento): se corta y se pide escribir los datos. */
const READ_TIMEOUT_MS = 90_000;
/** Con 2000 píxeles de lado mayor un comprobante se lee bien; más solo hace más lenta la lectura. */
const MAX_SIDE = 2000;

export type OcrProgress = (info: { step: "loading" | "reading"; fraction: number }) => void;

export class OcrFailure extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OcrFailure";
  }
}

/** Reduce las fotos grandes del teléfono y las pasa a gris: más rápido de leer y con menos errores. */
async function prepare(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.filter = "grayscale(1) contrast(1.15)";
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("sin imagen"))), "image/png"));
  } catch {
    // Si no se puede preparar, se intenta con la foto tal cual.
    return file;
  }
}

/** El texto que se lee en la foto. Lanza OcrFailure con un mensaje para la persona si no se pudo. */
export async function readImageText(file: File, onProgress?: OcrProgress): Promise<string> {
  let worker: { recognize(image: Blob): Promise<{ data: { text: string } }>; terminate(): Promise<unknown> } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    onProgress?.({ step: "loading", fraction: 0 });
    const { createWorker } = await import("tesseract.js");
    const reading = (async () => {
      worker = await createWorker("spa", 1, {
        workerPath: "/ocr/worker.min.js",
        corePath: "/ocr",
        langPath: "/ocr/lang",
        // La política de seguridad no permite crear el trabajador desde un blob: se carga desde este mismo sitio.
        workerBlobURL: false,
        gzip: true,
        logger: (message: { status?: string; progress?: number }) => {
          if (message.status === "recognizing text") onProgress?.({ step: "reading", fraction: message.progress ?? 0 });
          else if (message.status?.startsWith("loading") || message.status?.startsWith("initializ")) onProgress?.({ step: "loading", fraction: message.progress ?? 0 });
        },
      });
      const image = await prepare(file);
      const result = await worker.recognize(image);
      return result.data.text;
    })();
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new OcrFailure("La lectura tardó demasiado. Escribe los datos tú o prueba con una foto más pequeña y recta.")), READ_TIMEOUT_MS);
    });
    return await Promise.race([reading, timeout]);
  } catch (error) {
    if (error instanceof OcrFailure) throw error;
    throw new OcrFailure("No se pudo leer la foto en este equipo. Escribe los datos tú.");
  } finally {
    clearTimeout(timer);
    // El lector ocupa memoria (unos 100 MB): se libera apenas termina.
    void (worker as { terminate(): Promise<unknown> } | null)?.terminate().catch(() => undefined);
  }
}
