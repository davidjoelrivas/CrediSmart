/** Tamaño máximo que acepta el servidor (2 MB). */
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;

/** Las fotos del teléfono pesan 3 a 8 MB: se reducen a este lado mayor antes de enviarlas. */
const MAX_IMAGE_SIDE = 1600;
const JPEG_QUALITY = 0.82;

export interface PreparedFile {
  filename: string;
  dataBase64: string;
}

export class FileProblem extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FileProblem";
  }
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

async function shrinkImage(file: File): Promise<Blob> {
  // Si el archivo dice ser una foto pero no se puede abrir (dañado o de otro formato), se avisa en español.
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new FileProblem("No se pudo leer esa imagen. Prueba con otra foto o sube un PDF");
  }
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) {
    throw new FileProblem("Tu navegador no pudo preparar la foto. Prueba con otro navegador o sube un PDF");
  }
  // Un PNG con fondo transparente se vería negro como JPEG: se pinta primero de blanco.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY));
  if (!blob) {
    throw new FileProblem("No se pudo preparar la foto. Intenta con otra");
  }
  return blob;
}

/** Deja el archivo listo para enviar: las fotos se reducen y todo se valida aquí para avisar antes de subirlo. */
export async function prepareFile(file: File): Promise<PreparedFile> {
  const isImage = file.type === "image/jpeg" || file.type === "image/png";
  const isPdf = file.type === "application/pdf";
  if (!isImage && !isPdf) {
    throw new FileProblem("Solo se aceptan fotos (JPG o PNG) y archivos PDF");
  }
  let blob: Blob = file;
  let filename = file.name;
  if (isImage) {
    blob = await shrinkImage(file);
    filename = `${file.name.replace(/\.[A-Za-z0-9]{1,5}$/, "") || "foto"}.jpg`;
  }
  if (blob.size > MAX_UPLOAD_BYTES) {
    throw new FileProblem(isPdf ? "El PDF pesa más de 2 MB. Usa uno más liviano o toma una foto" : "La foto sigue pesando más de 2 MB. Prueba con otra");
  }
  return { filename, dataBase64: toBase64(new Uint8Array(await blob.arrayBuffer())) };
}

export function formatBytes(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
