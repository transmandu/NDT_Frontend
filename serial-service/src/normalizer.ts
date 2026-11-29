import type { ParsedFrame } from './parser';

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
}

/**
 * Normaliza una lectura cruda del comprobador aplicando el factor de escala configurado.
 *
 * NOTA METROLÓGICA:
 * - El factor 0.1 convierte el campo serial entero a la indicación del equipo: está
 *   documentado en docs/scale-factor-validation.md con ID VAL-FACTOR-2026-11-29-01
 *   (2590 -> 259.0, 2609 -> 260.9, 2652 -> 265.2). Cubre la decodificación, no la
 *   calibración del comparador.
 * - No se aplican redondeos arbitrarios; únicamente se elimina el ruido de punto flotante
 *   IEEE-754 (p. ej. 2609 * 0.1 = 260.90000000000003) con toPrecision(12).
 * - Se conserva siempre el valor original (raw_value), el factor, el ID documentado y la unidad.
 */
export function normalizeMeasurement(
  frame: ParsedFrame,
  options: NormalizationOptions
): NormalizedMeasurement {
  if (!Number.isFinite(options.scaleFactor) || options.scaleFactor <= 0) {
    throw new Error(`Factor de escala inválido: ${options.scaleFactor}`);
  }

  const measuredValue = Number((frame.numericRawValue * options.scaleFactor).toPrecision(12));

  return {
    reading_id: frame.frameId,
    device: options.deviceId,
    raw_value: frame.rawValue,
    raw_numeric_value: frame.numericRawValue,
    measured_value: measuredValue,
    unit: options.unit,
    scale_factor: options.scaleFactor,
    scale_factor_validation_id: options.scaleFactorValidationId,
    scale_factor_provisional: options.scaleFactorProvisional,
    frame_hex: frame.rawHex,
    source: options.source,
    timestamp: frame.receivedAt,
  };
}
