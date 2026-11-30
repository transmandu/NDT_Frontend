/**
 * Builds a unique React key for a conformity table row.
 *
 * Points do not carry a persisted id. The nominal value plus function is the
 * natural key, but a session may legitimately repeat a nominal (for example,
 * two user-defined rows with the same setpoint). The occurrence counter keeps
 * those rows distinct without resorting to an array index.
 */
export function nextConformityRowKey(
  point: { nominal_value?: number; function?: string },
  seen: Map<string, number>,
): string {
  const base = `${point.nominal_value ?? "unknown"}-${point.function ?? "base"}`;
  const occurrence = (seen.get(base) ?? 0) + 1;
  seen.set(base, occurrence);
  return occurrence === 1 ? base : `${base}-${occurrence}`;
}
