/**
 * Catálogo de unidades de torque admitidas hoy por el servicio.
 * Aislado de `config.ts` para que el motor de perfiles no mezcle constants
 * constantes de dominio con la carga de configuración. Cuando se registre un equipo con
 * otro mensurando, este catálogo se reemplaza por un catálogo por perfil.
 */
export const SUPPORTED_TORQUE_UNITS = [
  "N·m",
  "kN·m",
  "kgf·cm",
  "lbf·ft",
  "lbf·in",
] as const;

/** Acepta variantes de escritura y devuelve la etiqueta canónica del catálogo. */
export function canonicalTorqueUnit(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  const key = raw
    .trim()
    .toLowerCase()
    .replace(/[\s.·⋅×]/g, "");
  switch (key) {
    case "nm":
      return "N·m";
    case "knm":
      return "kN·m";
    case "kgfcm":
    case "kgcm":
      return "kgf·cm";
    case "lbfft":
      return "lbf·ft";
    case "lbfin":
      return "lbf·in";
    default:
      return null;
  }
}
