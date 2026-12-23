import type { ParsedFrame } from "./parser";
import {
  normalizeMeasurement as normalizeWithProfile,
  type NormalizedMeasurement,
} from "./engine/normalizeMeasurement";
import type { ProfileFrameMetrology } from "./engine/validateProfile";
import { loadActiveProfile } from "./profiles";

/**
 * Compatibilidad temporal: la normalización ahora vive en
 * `src/engine/normalizeMeasurement.ts` y se basa en el perfil activo.
 * Este shim conserva la API heredada para tests y consumidores existentes.
 *
 * @deprecated Usar normalizeMeasurement(frame, config.activeProfile, options).
 */

export interface FrameMetrologyProfile {
  scaleFactor: number;
  scaleFactorValidationId: string;
  scaleFactorProvisional: boolean;
}

export type { NormalizedMeasurement };

export interface NormalizationOptions {
  scaleFactor: number;
  scaleFactorValidationId: string;
  scaleFactorProvisional: boolean;
  unit: string;
  deviceId: string;
  source: "serial_port" | "simulator";
  frameProfiles?: Record<string, FrameMetrologyProfile>;
}

function toProfileEntry(entry: FrameMetrologyProfile): ProfileFrameMetrology {
  return {
    scale_factor: entry.scaleFactor,
    scale_factor_validation_id: entry.scaleFactorValidationId,
    scale_factor_provisional: entry.scaleFactorProvisional,
  };
}

/** @deprecated Usar normalizeMeasurement(frame, config.activeProfile, options). */
export function normalizeMeasurement(
  frame: ParsedFrame,
  options: NormalizationOptions,
): NormalizedMeasurement {
  const active = loadActiveProfile().profile;
  const frameProfiles: Record<string, ProfileFrameMetrology> = {};
  for (const [prefixHex, entry] of Object.entries(
    options.frameProfiles ?? {},
  )) {
    frameProfiles[prefixHex.toLowerCase()] = toProfileEntry(entry);
  }
  const profile = {
    ...active,
    device_id: options.deviceId || active.device_id,
    metrology: {
      ...active.metrology,
      unit: options.unit || active.metrology.unit,
      default: toProfileEntry({
        scaleFactor: options.scaleFactor,
        scaleFactorValidationId: options.scaleFactorValidationId,
        scaleFactorProvisional: options.scaleFactorProvisional,
      }),
      frame_profiles: frameProfiles,
    },
  };

  return normalizeWithProfile(frame, profile, { source: options.source });
}
