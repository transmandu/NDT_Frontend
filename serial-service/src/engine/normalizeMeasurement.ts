import type { RawFrame } from "./codec";
import type { DeviceProfile, ProfileFrameMetrology } from "./validateProfile";

export const SERIAL_MESSAGE_SCHEMA_VERSION = 1 as const;

export interface NormalizedMeasurement {
  schema_version: typeof SERIAL_MESSAGE_SCHEMA_VERSION;
  device_id: string;
  profile_id: string;
  profile_version: number;
  codec_id: string;
  reading_id: string;
  raw_value: string;
  raw_numeric_value: number;
  measured_value: number;
  unit: string;
  scale_factor: number;
  scale_factor_validation_id: string;
  scale_factor_provisional: boolean;
  frame_prefix_hex: string;
  frame_hex: string;
  source: "serial_port" | "simulator";
  timestamp: string;
}

export interface NormalizeMeasurementOptions {
  source: "serial_port" | "simulator";
  /** Overrides operativos del perfil (compatibilidad con env heredados). */
  unit?: string;
  deviceId?: string;
  defaultProfile?: ProfileFrameMetrology;
}

/**
 * Normaliza una lectura cruda aplicando el perfil de metrología correspondiente
 * al prefijo de la trama y conserva toda la evidencia necesaria para trazabilidad.
 *
 * No se aplican redondeos arbitrarios: únicamente se elimina el ruido de punto
 * flotante IEEE-754 con toPrecision(12).
 */
export function normalizeMeasurement(
  frame: RawFrame,
  profile: DeviceProfile,
  options: NormalizeMeasurementOptions,
): NormalizedMeasurement {
  const entry =
    profile.metrology.frame_profiles[frame.prefixHex.toLowerCase()] ??
    options.defaultProfile ??
    profile.metrology.default;

  if (!Number.isFinite(entry.scale_factor) || entry.scale_factor <= 0) {
    throw new Error(`Factor de escala inválido: ${entry.scale_factor}`);
  }

  const measuredValue = Number(
    (frame.numericRawValue * entry.scale_factor).toPrecision(12),
  );

  return {
    schema_version: SERIAL_MESSAGE_SCHEMA_VERSION,
    device_id: options.deviceId ?? profile.device_id,
    profile_id: profile.profile_id,
    profile_version: profile.profile_version,
    codec_id: profile.codec.type,
    reading_id: frame.frameId,
    raw_value: frame.rawValue,
    raw_numeric_value: frame.numericRawValue,
    measured_value: measuredValue,
    unit: options.unit ?? profile.metrology.unit,
    scale_factor: entry.scale_factor,
    scale_factor_validation_id: entry.scale_factor_validation_id,
    scale_factor_provisional:
      entry.scale_factor_provisional ||
      /^provisional/i.test(entry.scale_factor_validation_id),
    frame_prefix_hex: frame.prefixHex,
    frame_hex: frame.rawHex,
    source: options.source,
    timestamp: frame.receivedAt,
  };
}
