export interface CapturedLocation {
  latitude: number;
  longitude: number;
  accuracyM?: number;
}

/**
 * Pide la ubicación actual al teléfono. Solo se llama cuando la persona marcó que quiere compartirla en ese cobro:
 * el navegador además le pregunta si lo permite. Si no hay permiso, no hay señal o tarda demasiado, devuelve `null`
 * y el cobro sigue sin ubicación: nunca se bloquea un cobro por esto.
 */
export function currentLocation(timeoutMs = 8000): Promise<CapturedLocation | null> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      resolve(null);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) =>
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracyM: Number.isFinite(position.coords.accuracy) ? Math.round(position.coords.accuracy) : undefined,
        }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60_000 },
    );
  });
}

/** Enlace para ver un punto en el mapa. */
export function mapLink(latitude: number, longitude: number): string {
  return `https://www.google.com/maps?q=${latitude},${longitude}`;
}
