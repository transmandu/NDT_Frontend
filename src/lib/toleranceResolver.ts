import type { InstrumentTolerance, ToleranceType } from "@/types/calibration";

function normalizeText(value: string): string {
  return value.trim().toLowerCase();
}

function conditionsMatch(
  specConditions: Record<string, unknown> | null | undefined,
  pointConditions: { ac_frequency?: number | null },
): boolean {
  if (!specConditions || Object.keys(specConditions).length === 0) {
    return true;
  }

  const freq =
    pointConditions.ac_frequency !== undefined &&
    pointConditions.ac_frequency !== null &&
    !Number.isNaN(Number(pointConditions.ac_frequency))
      ? Number(pointConditions.ac_frequency)
      : null;

  if (specConditions.frequency_hz !== undefined && specConditions.frequency_hz !== null) {
    const targetFreq = Number(specConditions.frequency_hz);
    if (!Number.isNaN(targetFreq) && (freq === null || Math.abs(freq - targetFreq) > 1e-6)) {
      return false;
    }
  }
  if (specConditions.min_frequency_hz !== undefined && specConditions.min_frequency_hz !== null) {
    const minFreq = Number(specConditions.min_frequency_hz);
    if (!Number.isNaN(minFreq) && (freq === null || freq < minFreq)) {
      return false;
    }
  }
  if (specConditions.max_frequency_hz !== undefined && specConditions.max_frequency_hz !== null) {
    const maxFreq = Number(specConditions.max_frequency_hz);
    if (!Number.isNaN(maxFreq) && (freq === null || freq > maxFreq)) {
      return false;
    }
  }

  return true;
}

/**
 * Devuelve las funciones únicas registradas en las tolerancias del instrumento.
 */
export function getAvailableFunctions(tolerances: InstrumentTolerance[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const t of tolerances) {
    const fn = t.function?.trim();
    if (!fn) continue;
    const key = fn.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(fn);
    }
  }
  return result;
}

/**
 * Devuelve los rangos disponibles para una función dada, ordenados numéricamente
 * cuando los valores son numéricos.
 */
export function getRangesForFunction(
  tolerances: InstrumentTolerance[],
  fn: string | null | undefined,
): string[] {
  if (!fn || !fn.trim()) return [];
  const targetFn = normalizeText(fn);
  const seen = new Set<string>();
  const ranges: string[] = [];

  for (const t of tolerances) {
    if (normalizeText(t.function) !== targetFn) continue;
    const rng = t.range_value?.trim();
    if (!rng) continue;
    const key = rng.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      ranges.push(rng);
    }
  }

  return ranges.sort((a, b) => {
    const na = Number(a);
    const nb = Number(b);
    if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
    return a.localeCompare(b, "es");
  });
}

/**
 * Busca la especificación de tolerancia aplicable para (función, rango, condiciones).
 */
export function resolveToleranceForPoint(
  tolerances: InstrumentTolerance[] | null | undefined,
  fn: string | null | undefined,
  range: string | null | undefined,
  conditions: { ac_frequency?: number | null } = {},
): InstrumentTolerance | null {
  if (!tolerances || tolerances.length === 0 || !fn?.trim() || !range?.trim()) {
    return null;
  }

  const targetFn = normalizeText(fn);
  const targetRange = normalizeText(range);
  const targetRangeNum = Number.isNaN(Number(targetRange)) ? null : Number(targetRange);

  const candidates: Array<{ spec: InstrumentTolerance; specificity: number }> = [];

  for (const spec of tolerances) {
    if (normalizeText(spec.function) !== targetFn) continue;

    const specRange = normalizeText(spec.range_value);
    const specRangeNum = Number.isNaN(Number(specRange)) ? null : Number(specRange);
    const rangeMatches =
      specRange === targetRange ||
      (targetRangeNum !== null &&
        specRangeNum !== null &&
        Math.abs(specRangeNum - targetRangeNum) < 1e-9);

    if (!rangeMatches) continue;
    if (!conditionsMatch(spec.conditions, conditions)) continue;

    const specificity = spec.conditions ? Object.keys(spec.conditions).length : 0;
    candidates.push({ spec, specificity });
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.specificity - a.specificity);
  return candidates[0].spec;
}

/**
 * Calcula el límite numérico efectivo (EMP) para un punto dado.
 */
export function computeToleranceLimit(
  spec: InstrumentTolerance,
  reading: number,
  resolution = 0,
): number | null {
  if (spec.tolerance_type === "absolute") {
    return spec.tolerance_value != null ? Number(spec.tolerance_value) : null;
  }
  if (spec.tolerance_type === "percent") {
    return spec.tolerance_percent != null
      ? Math.abs(reading) * (Number(spec.tolerance_percent) / 100)
      : null;
  }
  if (spec.tolerance_type === "combined") {
    if (spec.tolerance_percent == null) return null;
    const digits = spec.digits != null ? Number(spec.digits) : 0;
    return (
      Math.abs(reading) * (Number(spec.tolerance_percent) / 100) +
      digits * Math.max(0, resolution)
    );
  }
  return null;
}

/**
 * Formatea una especificación de tolerancia sin inventar unidades ni '%'.
 */
export function formatToleranceSpec(spec: InstrumentTolerance): string {
  const unit = spec.unit?.trim() ? ` ${spec.unit.trim()}` : "";

  if (spec.tolerance_type === "absolute" && spec.tolerance_value != null) {
    return `± ${spec.tolerance_value}${unit}`;
  }
  if (spec.tolerance_type === "percent" && spec.tolerance_percent != null) {
    return `± ${spec.tolerance_percent} %`;
  }
  if (spec.tolerance_type === "combined" && spec.tolerance_percent != null) {
    const digits = spec.digits ?? 0;
    return `± (${spec.tolerance_percent} % + ${digits} díg.)${unit}`;
  }
  return "—";
}

export interface ToleranceDraftRow {
  id?: number;
  function: string;
  range_value: string;
  unit: string;
  tolerance_type: ToleranceType;
  tolerance_value: string;
  tolerance_percent: string;
  digits: string;
  frequency_hz: string;
}

export function toDraftRows(
  tolerances?: InstrumentTolerance[],
): ToleranceDraftRow[] {
  if (!tolerances || tolerances.length === 0) return [];
  return tolerances.map((t) => ({
    id: t.id,
    function: t.function ?? "",
    range_value: t.range_value ?? "",
    unit: t.unit ?? "",
    tolerance_type: t.tolerance_type ?? "absolute",
    tolerance_value: t.tolerance_value != null ? String(t.tolerance_value) : "",
    tolerance_percent:
      t.tolerance_percent != null ? String(t.tolerance_percent) : "",
    digits: t.digits != null ? String(t.digits) : "",
    frequency_hz:
      t.conditions && t.conditions.frequency_hz != null
        ? String(t.conditions.frequency_hz)
        : "",
  }));
}

export function validateAndSerializeTolerances(rows: ToleranceDraftRow[]): {
  tolerances: InstrumentTolerance[];
  errors: Record<number, string>;
} {
  const errors: Record<number, string> = {};
  const tolerances: InstrumentTolerance[] = [];
  const seen = new Set<string>();

  rows.forEach((row, idx) => {
    const fn = row.function.trim();
    const rng = row.range_value.trim();
    if (!fn) {
      errors[idx] = "La función de medición es obligatoria.";
      return;
    }
    if (!rng) {
      errors[idx] = "El rango es obligatorio.";
      return;
    }

    const type = row.tolerance_type;
    let tolVal: number | null = null;
    let tolPct: number | null = null;
    let digits: number | null = null;

    if (type === "absolute") {
      const n = Number(row.tolerance_value);
      if (!row.tolerance_value.trim() || Number.isNaN(n) || n <= 0) {
        errors[idx] = "Ingresa un valor absoluto mayor a 0.";
        return;
      }
      tolVal = n;
    } else if (type === "percent") {
      const p = Number(row.tolerance_percent);
      if (!row.tolerance_percent.trim() || Number.isNaN(p) || p <= 0) {
        errors[idx] = "Ingresa un porcentaje mayor a 0.";
        return;
      }
      tolPct = p;
    } else if (type === "combined") {
      const p = Number(row.tolerance_percent);
      const d = Number(row.digits);
      if (!row.tolerance_percent.trim() || Number.isNaN(p) || p <= 0) {
        errors[idx] =
          "Ingresa un porcentaje mayor a 0 para tolerancia combinada.";
        return;
      }
      if (!row.digits.trim() || Number.isNaN(d) || !Number.isInteger(d) || d < 0) {
        errors[idx] = "Ingresa una cantidad entera de dígitos (>= 0).";
        return;
      }
      tolPct = p;
      digits = d;
    }

    let conditions: Record<string, unknown> | null = null;
    if (row.frequency_hz.trim() !== "") {
      const freq = Number(row.frequency_hz);
      if (Number.isNaN(freq) || freq <= 0) {
        errors[idx] = "La frecuencia debe ser un número positivo (Hz).";
        return;
      }
      conditions = { frequency_hz: freq };
    }

    const dedupKey = `${fn.toLowerCase()}|${rng.toLowerCase()}|${conditions ? JSON.stringify(conditions) : ""}`;
    if (seen.has(dedupKey)) {
      errors[idx] = `Especificación duplicada para ${fn} / rango ${rng}.`;
      return;
    }
    seen.add(dedupKey);

    tolerances.push({
      ...(row.id ? { id: row.id } : {}),
      function: fn,
      range_value: rng,
      unit: row.unit.trim() || null,
      tolerance_type: type,
      tolerance_value: tolVal,
      tolerance_percent: tolPct,
      digits,
      conditions,
    });
  });

  return { tolerances, errors };
}
