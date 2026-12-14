import type { SerialMeasurement } from "../types/calibration";
import { convertTorque, tryParseTorqueUnit } from "./torqueUnits";

/**
 * Política de aceptación de lecturas seriales.
 *
 * Regla rectora: ante la duda se descarta la lectura con un motivo explícito.
 * Es una función pura para poder probar las reglas metrológicas sin montar la
 * pantalla de calibración completa.
 */
export interface SerialReadingPolicyInput {
  measurement: SerialMeasurement;
  readingUnit: string | null | undefined;
  instrumentUnit: string | null | undefined;
  rangeMin: number | null | undefined;
  rangeMax: number | null | undefined;
  /** EMP del instrumento en % (para torque), usado como margen mínimo sobre el rango. */
  emp?: number | null;
  nominalValue: string | number | null | undefined;
  existingReading: string | null | undefined;
  allowReplace: boolean;
  acceptProvisional: boolean;
  /** Factor de outlier grueso frente al nominal; solo evita basura evidente. */
  outlierFactor?: number;
}

export type SerialReadingDecision =
  | { accepted: true; value: number }
  | { accepted: false; reason: string };

export function hasReading(value: string | null | undefined): boolean {
  return Boolean(value && value.trim() !== "");
}

export function canAcceptSerialReading(
  input: SerialReadingPolicyInput
): SerialReadingDecision {
  const {
    measurement,
    readingUnit,
    instrumentUnit,
    rangeMin,
    rangeMax,
    emp,
    nominalValue,
    existingReading,
    allowReplace,
    acceptProvisional,
    outlierFactor = 2.5,
  } = input;

  if (hasReading(existingReading) && !allowReplace) {
    return {
      accepted: false,
      reason:
        "Celda ocupada: seleccioná una celda vacía o habilitá «Reemplazar lectura».",
    };
  }

  if (!Number.isFinite(measurement.measured_value)) {
    return { accepted: false, reason: "Lectura no numérica recibida del servicio serial." };
  }

  const from = tryParseTorqueUnit(measurement.unit);
  const to = tryParseTorqueUnit(readingUnit);
  if (!from || !to) {
    return {
      accepted: false,
      reason: `Unidad no soportada (origen: "${measurement.unit}", sesión: "${String(readingUnit)}"). Lectura descartada para no mezclar unidades.`,
    };
  }

  if (measurement.scale_factor_provisional && !acceptProvisional) {
    return {
      accepted: false,
      reason: `Factor de escala provisional (${measurement.scale_factor_validation_id ?? "sin identificar"}): habilitá «Aceptar factor provisional» para registrar lecturas.`,
    };
  }

  const value = parseFloat(
    (from === to
      ? measurement.measured_value
      : convertTorque(measurement.measured_value, from, to)
    ).toFixed(6)
  );
  if (!Number.isFinite(value)) {
    return { accepted: false, reason: "No se pudo convertir la lectura a la unidad de la sesión." };
  }

  const hasRange =
    (typeof rangeMin === "number" && Number.isFinite(rangeMin)) ||
    (typeof rangeMax === "number" && Number.isFinite(rangeMax));
  if (hasRange) {
    const instrument = tryParseTorqueUnit(instrumentUnit);
    if (!instrument) {
      return {
        accepted: false,
        reason: `El instrumento tiene rango configurado pero su unidad ("${String(instrumentUnit)}") no es reconocida. No se puede validar la lectura.`,
      };
    }

    // En calibración (ISO 6789), el punto del 100% coincide con rangeMax y el
    // instrumento tiene tolerancia ±EMP (y puede incluso estar fuera de tolerancia
    // antes de ajuste), por lo que lecturas ligeramente por encima de rangeMax o
    // por debajo de rangeMin son válidas. Se permite un margen de al menos 25%
    // (o mayor si el EMP supera el 25%), manteniendo el bloqueo de basura gruesa.
    const empRatio =
      typeof emp === "number" && Number.isFinite(emp) && emp > 0
        ? emp / 100
        : 0;
    const rangeMargin = Math.max(empRatio, 0.25);

    if (typeof rangeMin === "number" && Number.isFinite(rangeMin)) {
      const min = convertTorque(rangeMin, instrument, to);
      const allowedMin = min > 0 ? min * (1 - rangeMargin) : -1e-9;
      if (value < allowedMin - 1e-9) {
        return {
          accepted: false,
          reason: `Lectura ${value} ${to} por debajo del rango del instrumento (${min} ${to}).`,
        };
      }
    }
    if (typeof rangeMax === "number" && Number.isFinite(rangeMax)) {
      const max = convertTorque(rangeMax, instrument, to);
      const allowedMax = max * (1 + rangeMargin);
      if (value > allowedMax + 1e-9) {
        return {
          accepted: false,
          reason: `Lectura ${value} ${to} por encima del rango del instrumento (${max} ${to}).`,
        };
      }
    }
  }

  const nominal =
    typeof nominalValue === "number"
      ? nominalValue
      : nominalValue
        ? Number(nominalValue)
        : Number.NaN;
  if (Number.isFinite(nominal) && nominal > 0) {
    if (value > nominal * outlierFactor || value < nominal / outlierFactor) {
      return {
        accepted: false,
        reason: `Lectura ${value} ${to} improbable frente al nominal ${nominal} ${to}. Revisá la trama antes de registrar.`,
      };
    }
  }

  return { accepted: true, value };
}
