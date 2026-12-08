import type { ParsedFrame } from './parser';

export interface FrameMetrologyProfile {
  scaleFactor: number;
  scaleFactorValidationId: string;
  scaleFactorProvisional: boolean;
}

export interface NormalizedMeasurement {
  reading_id: string;
  device: string;
  raw_value: string;
  raw_numeric_value: number;
  measured_value: number;
  unit: string;
  scale_factor: number;
  scale_factor_validation_id: string;
  scale_factor_provisional: boolean;
  frame_prefix_hex: string;
  frame_hex: string;
  source: 'serial_port' | 'simulator';
  timestamp: string;
}

export interface NormalizationOptions {
  scaleFactor: number;
  scaleFactorValidationId: string;
  scaleFactorProvisional: boolean;
  unit: string;
  deviceId: string;
  source: 'serial_port' | 'simulator';
  frameProfiles?: Record<string, FrameMetrologyProfile>;
}

function resolveProfile(frame: ParsedFrame, options: NormalizationOptions): FrameMetrologyProfile {
  const profile = options.frameProfiles?.[frame.prefixHex.toLowerCase()];
  if (profile) return profile;

  return {
    scaleFactor: options.scaleFactor,
    scaleFactorValidationId: options.scaleFactorValidationId,
    scaleFactorProvisional: options.scaleFactorProvisional,
  };
}

/**
 * Normaliza una lectura cruda del comprobador aplicando el factor de escala.
 *
 * NOTA METROLÓGICA:
 * - El prefijo identifica el formato/modo de trama. Si existe un perfil por prefijo,
 *   ese perfil manda; en caso contrario se usa el factor global configurado.
 * - La captura histórica 02 91 42 20 (2590/2609/2652) está documentada con factor 0.1
 *   en docs/scale-factor-validation.md (VAL-FACTOR-2026-11-29-01).
 * - El prefijo 02 92 D0 observado en equipo real usa factor 0.01 para conservar la
 *   indicación mostrada por el instrumento (p. ej. 28540 -> 285.4 N·m). Ese perfil se
 *   marca provisional hasta que exista un acta de validación específica.
 * - No se aplican redondeos arbitrarios; únicamente se elimina el ruido de punto flotante
 *   IEEE-754 con toPrecision(12).
 * - Se conserva siempre el valor original, prefijo, factor, ID y unidad para trazabilidad.
 */
export function normalizeMeasurement(
  frame: ParsedFrame,
  options: NormalizationOptions
): NormalizedMeasurement {
  const profile = resolveProfile(frame, options);

  if (!Number.isFinite(profile.scaleFactor) || profile.scaleFactor <= 0) {
    throw new Error(`Factor de escala inválido: ${profile.scaleFactor}`);
  }

  const measuredValue = Number((frame.numericRawValue * profile.scaleFactor).toPrecision(12));

  return {
    reading_id: frame.frameId,
    device: options.deviceId,
    raw_value: frame.rawValue,
    raw_numeric_value: frame.numericRawValue,
    measured_value: measuredValue,
    unit: options.unit,
    scale_factor: profile.scaleFactor,
    scale_factor_validation_id: profile.scaleFactorValidationId,
    scale_factor_provisional: profile.scaleFactorProvisional,
    frame_prefix_hex: frame.prefixHex,
    frame_hex: frame.rawHex,
    source: options.source,
    timestamp: frame.receivedAt,
  };
}
