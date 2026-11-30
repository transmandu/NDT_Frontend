/**
 * Representación canónica de la celda `readings` de una grilla: una lista
 * separada por comas con, al menos, `minReps` posiciones. Las posiciones
 * vacías se conservan para no perder el número de repeticiones configurado.
 */
export function parseReadings(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw.split(",").map((value) => value.trim());
}

/** Escribe una lectura preservando las posiciones vacías ya configuradas. */
export function writeReadingAt(
  raw: string | null | undefined,
  repIndex: number,
  minReps: number,
  value: string,
): string {
  const readings = parseReadings(raw);
  const targetLength = Math.max(minReps, repIndex + 1);
  while (readings.length < targetLength) readings.push("");
  readings[repIndex] = value;
  return readings.join(",");
}
