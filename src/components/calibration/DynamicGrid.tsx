"use client";
import React from "react";

import { useState, useMemo, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Plus, X } from "lucide-react";
import type {
  GridSchema,
  GridColumn,
  InstrumentTolerance,
} from "@/types/calibration";
import { parseReadings } from "@/lib/gridReadings";
import {
  getAvailableFunctions,
  getRangesForFunction,
  resolveToleranceForPoint,
  formatToleranceSpec,
} from "@/lib/toleranceResolver";

export type GridData = Record<number, Record<string, string>>;

interface DynamicGridProps {
  grid: GridSchema;
  gridIndex: number;
  data: GridData;
  onChange: (gridId: string, data: GridData) => void;
  validationErrors?: Set<string>;
  instrumentInfo?: {
    resolution: number;
    unit: string;
    range_min: number | null;
    range_max: number | null;
  };
  instrumentTolerances?: InstrumentTolerance[];
  /** Grid completa marcada como "No aplica" (ej. el vernier no tiene sonda de
   * profundidad, o esa función no se calibró en esta sesión). Cuando está
   * activa, no se exige llenar la tabla y se documenta explícitamente en el
   * resultado en vez de omitirla en silencio. */
  notApplicable?: boolean;
  onToggleNotApplicable?: (gridId: string) => void;
  activeSerialCell?: { pointIndex: number; repIndex: number } | null;
  onSelectSerialCell?: (cell: { pointIndex: number; repIndex: number }) => void;
}

const ORANGE = "#FFA526";

/* ─── Helpers ───────────────────────────────────────────── */
function numericVals(raw: string): number[] {
  return parseReadings(raw)
    .map((v) => parseFloat(v))
    .filter((n) => !isNaN(n));
}
function colAvg(
  rowData: Record<string, string>,
  colKey: string,
): number | null {
  const vals = numericVals(rowData[colKey] || "");
  return vals.length > 0 ? avg(vals) : null;
}
function avg(vals: number[]): number {
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
}
function stddev(vals: number[]): number {
  if (vals.length < 2) return 0;
  const m = avg(vals);
  return Math.sqrt(
    vals.reduce((a, b) => a + (b - m) ** 2, 0) / (vals.length - 1),
  );
}
function fmt(n: number, precision: number): string {
  return isNaN(n) ? "—" : n.toFixed(precision);
}

/* ─── Computation Engine ────────────────────────────────── */
function computeValue(
  col: GridColumn,
  rowIdx: number,
  rowData: Record<string, string>,
  allRows: GridData,
  gridColumns: GridColumn[],
): string {
  if (!col.computed) return rowData[col.key] || "";
  const key = col.key.toLowerCase();
  const prec = col.precision || 4;

  if (key === "reading_order" || key === "n") return String(rowIdx + 1);
  if (key === "position") return rowData["position"] || "";

  const mainCol = gridColumns.find(
    (c) =>
      c.type === "number_array" &&
      (c.key === "readings" || c.key === "reading"),
  );
  const instrCol = gridColumns.find(
    (c) => c.type === "number_array" && c.key === "instrument_reading",
  );
  const stdCol = gridColumns.find(
    (c) => c.type === "number_array" && c.key === "standard_reading",
  );
  const primaryCol = mainCol || instrCol;

  if (key === "average" || key === "corrected_average") {
    if (!primaryCol) return "";
    const vals = numericVals(rowData[primaryCol.key] || "");
    return vals.length ? fmt(avg(vals), prec) : "";
  }

  // ── DIM-001 vernier keys ──────────────────────────────────
  if (key === "mean_mm") {
    // Mean of readings array, in mm
    if (!primaryCol) return "";
    const vals = numericVals(rowData[primaryCol.key] || "");
    return vals.length ? fmt(avg(vals), prec) : "";
  }

  if (key === "deviation_um") {
    // (mean_readings − standard_length_mm) × 1000  → µm
    const readCol = gridColumns.find(
      (c) => c.type === "number_array" && c.key === "readings",
    );
    const stdCol = gridColumns.find((c) => c.key === "standard_length_mm");
    if (!readCol || !stdCol) return "";
    const vals = numericVals(rowData[readCol.key] || "");
    const std = parseFloat(rowData[stdCol.key] || "");
    if (!vals.length || isNaN(std)) return "";
    return fmt((avg(vals) - std) * 1000, prec);
  }

  if (key === "std_dev_um") {
    // std_deviation of readings × 1000 → µm
    const readCol = gridColumns.find(
      (c) => c.type === "number_array" && c.key === "readings",
    );
    if (!readCol) return "";
    const vals = numericVals(rowData[readCol.key] || "");
    if (vals.length < 2) return vals.length === 1 ? fmt(0, prec) : "";
    return fmt(stddev(vals) * 1000, prec);
  }
  // ─────────────────────────────────────────────────────────

  if (key === "error") {
    if (instrCol && stdCol) {
      const iA = colAvg(rowData, instrCol.key);
      const sA = colAvg(rowData, stdCol.key);
      if (iA === null || sA === null) return "";
      return fmt(iA - sA, prec);
    }
    const nomCol = gridColumns.find((c) => c.key === "nominal_value");
    if (primaryCol && nomCol) {
      const rA = colAvg(rowData, primaryCol.key);
      const nom = parseFloat(rowData[nomCol.key] || "");
      if (rA === null || isNaN(nom)) return "";
      return fmt(rA - nom, prec);
    }
    return "";
  }

  if (key === "correction") {
    const errCol = gridColumns.find((c) => c.key === "error");
    if (!errCol) return "";
    const errStr = computeValue(errCol, rowIdx, rowData, allRows, gridColumns);
    const n = parseFloat(errStr);
    return isNaN(n) ? "" : fmt(-n, prec);
  }

  if (key === "relative_error") {
    const nomCol = gridColumns.find((c) => c.key === "nominal_value");
    if (!primaryCol || !nomCol) return "";
    const rA = colAvg(rowData, primaryCol.key);
    const nom = parseFloat(rowData[nomCol.key] || "");
    if (rA === null || isNaN(nom) || nom === 0) return "";
    return fmt(((rA - nom) / nom) * 100, prec);
  }

  if (key === "std_deviation") {
    if (!primaryCol) return "";
    const vals = numericVals(rowData[primaryCol.key] || "");
    return vals.length >= 2 ? fmt(stddev(vals), prec) : "";
  }

  if (key === "deviation") {
    const readCol = gridColumns.find((c) => c.key === "reading");
    if (!readCol) return "";
    const cur = parseFloat(rowData[readCol.key] || "");
    const center = parseFloat(allRows[0]?.[readCol.key] || "");
    if (isNaN(cur) || isNaN(center)) return "";
    return fmt(cur - center, prec);
  }

  if (key === "hysteresis" || key === "percentage") return "";

  return "";
}

/* ─── TransposedMatrix — multi_point_matrix ─────────────── */
// Rows = repetitions (grouped by number_array column), Columns = nominal points
function TransposedMatrix({
  grid,
  data,
  onChange,
  activeSerialCell,
  onSelectSerialCell,
}: {
  grid: GridSchema;
  data: GridData;
  onChange: (gridId: string, data: GridData) => void;
  validationErrors?: Set<string>;
  activeSerialCell?: { pointIndex: number; repIndex: number } | null;
  onSelectSerialCell?: (cell: { pointIndex: number; repIndex: number }) => void;
}) {
  const { columns, rows_config, settings } = grid;
  const isDynamic = rows_config?.dynamic ?? false;
  const allowAddPoints = rows_config?.allow_add_points ?? false;
  const canManagePoints = isDynamic || allowAddPoints;
  const basePointCount =
    rows_config?.fixed_rows && rows_config.fixed_rows > 0
      ? rows_config.fixed_rows
      : 1;
  const minPoints = Math.max(1, basePointCount);
  const maxReps = settings?.max_iterations || 15;
  const minReps = Math.max(3, settings?.min_iterations || 3);

  const headerCols = columns.filter(
    (c) => c.type !== "number_array" && !c.computed,
  );
  const arrayCols = columns.filter((c) => c.type === "number_array");
  const computedCols = columns.filter((c) => c.computed);
  const multiArray = arrayCols.length > 1;

  const [repCount, setRepCount] = useState(minReps);
  const pts = useMemo(
    () =>
      Object.keys(data)
        .map(Number)
        .sort((a, b) => a - b),
    [data],
  );

  // Initialize
  useEffect(() => {
    if (Object.keys(data).length > 0) return;
    const emptyReps = Array(minReps).fill("").join(",");
    const init: GridData = {};
    const n = basePointCount;
    for (let i = 0; i < n; i++) {
      init[i] = {};
      for (const hc of headerCols) init[i][hc.key] = "";
      for (const ac of arrayCols) init[i][ac.key] = emptyReps;
    }
    onChange(grid.id, init);
  }, [
    data,
    minReps,
    basePointCount,
    rows_config,
    headerCols,
    arrayCols,
    onChange,
    grid.id,
  ]);
  // Sync repCount: el valor guardado puede venir con menos posiciones que
  // el mínimo configurado (p. ej. prefill de nominales sin lecturas). Nunca
  // reducimos la grilla por debajo de ese mínimo.
  useEffect(() => {
    if (!arrayCols[0]) return;
    const first = data[0];
    if (first) {
      const reps = parseReadings(first[arrayCols[0].key] || "");
      const nextRepCount = Math.max(minReps, reps.length);
      if (nextRepCount !== repCount) {
        const timer = setTimeout(() => setRepCount(nextRepCount), 0);
        return () => clearTimeout(timer);
      }
    }
  }, [data, arrayCols, minReps, repCount]);

  const getCell = useCallback(
    (ptIdx: number, key: string) => data[ptIdx]?.[key] || "",
    [data],
  );
  const getReps = useCallback(
    (ptIdx: number, key: string): string[] => {
      const arr = parseReadings(getCell(ptIdx, key));
      while (arr.length < repCount) arr.push("");
      return arr.slice(0, repCount);
    },
    [getCell, repCount],
  );

  const updateCell = (ptIdx: number, key: string, val: string) =>
    onChange(grid.id, {
      ...data,
      [ptIdx]: { ...(data[ptIdx] || {}), [key]: val },
    });

  const updateRep = (
    ptIdx: number,
    key: string,
    repIdx: number,
    val: string,
  ) => {
    const reps = getReps(ptIdx, key);
    const nr = [...reps];
    nr[repIdx] = val;
    updateCell(ptIdx, key, nr.join(","));
  };

  const addRepetition = () => {
    if (repCount >= maxReps) return;
    const nd: GridData = {};
    for (const k of Object.keys(data).map(Number)) {
      const row = { ...data[k] };
      for (const ac of arrayCols)
        row[ac.key] = [...parseReadings(row[ac.key] || ""), ""].join(",");
      nd[k] = row;
    }
    setRepCount((c) => c + 1);
    onChange(grid.id, nd);
  };

  const removeRepetition = (repIdx: number) => {
    if (repCount <= minReps) return;
    const nd: GridData = {};
    for (const k of Object.keys(data).map(Number)) {
      const row = { ...data[k] };
      for (const ac of arrayCols)
        row[ac.key] = parseReadings(row[ac.key] || "")
          .filter((_, i) => i !== repIdx)
          .join(",");
      nd[k] = row;
    }
    setRepCount((c) => c - 1);
    onChange(grid.id, nd);
  };

  const addPoint = () => {
    const nextIdx = pts.length > 0 ? Math.max(...pts) + 1 : 0;
    const row: Record<string, string> = {};
    for (const hc of headerCols) row[hc.key] = "";
    for (const ac of arrayCols)
      row[ac.key] = Array(repCount).fill("").join(",");
    onChange(grid.id, { ...data, [nextIdx]: row });
  };

  const removePoint = (ptIdx: number) => {
    if (pts.length <= minPoints) return;
    const nd: GridData = {};
    let ni = 0;
    for (const k of pts) {
      if (k !== ptIdx) nd[ni++] = data[k];
    }
    onChange(grid.id, nd);
  };

  const pointStats = useMemo(() => {
    if (!arrayCols[0])
      return {} as Record<number, { mean: string; std: string }>;
    const r: Record<number, { mean: string; std: string }> = {};
    for (const ptIdx of pts) {
      const vals = numericVals(getCell(ptIdx, arrayCols[0].key));
      r[ptIdx] = {
        mean: vals.length ? fmt(avg(vals), 3) : "—",
        std:
          vals.length > 1
            ? fmt(stddev(vals), 3)
            : vals.length === 1
              ? "0.000"
              : "—",
      };
    }
    return r;
  }, [arrayCols, pts, getCell]);

  const getComputed = (ptIdx: number, col: GridColumn) =>
    computeValue(col, ptIdx, data[ptIdx] || {}, data, columns);
  const colW = 68;

  return (
    <div className="flex flex-col gap-2 w-full">
      <div className="flex justify-end gap-2">
        {repCount < maxReps && (
          <button
            onClick={addRepetition}
            className="h-7 px-2.5 rounded text-[10px] font-semibold flex items-center gap-1 transition-colors"
            style={{
              border: `1px solid ${ORANGE}`,
              color: ORANGE,
              backgroundColor: "rgba(255,165,38,0.08)",
            }}
            title={`Agregar repetición (${repCount}/${maxReps})`}
          >
            <Plus size={10} /> Repetición
          </button>
        )}
        {canManagePoints && (
          <button
            onClick={addPoint}
            className="h-7 px-2.5 rounded text-[10px] font-semibold flex items-center gap-1 transition-colors"
            style={{
              border: "1px solid var(--border-color)",
              color: "var(--text-muted)",
              backgroundColor: "var(--bg-hover)",
            }}
          >
            <Plus size={10} /> Punto
          </button>
        )}
      </div>

      <div
        className="rounded-md overflow-x-auto w-full"
        style={{ border: "1px solid var(--border-color)" }}
      >
        <table
          className="w-full text-xs"
          style={{ minWidth: `${170 + pts.length * colW}px` }}
        >
          <thead>
            <tr
              style={{
                backgroundColor: "var(--bg-app)",
                borderBottom: "1px solid var(--border-color)",
              }}
            >
              <th
                className="px-3 py-1.5 text-left text-[11px] align-top"
                style={{
                  borderRight: "1px solid var(--border-color)",
                  color: "var(--text-muted)",
                  width: 170,
                }}
              >
                <div className="flex flex-col gap-0.5 items-start pt-1 pb-0.5">
                  {headerCols.map((hc) => (
                    <div
                      key={hc.key}
                      className="h-6 flex items-center justify-start text-[10px] uppercase font-medium tracking-wide"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      {hc.label}{" "}
                      {hc.unit && !hc.label.includes(hc.unit)
                        ? `[${hc.unit}]`
                        : ""}
                      {hc.required && (
                        <span className="text-red-500 text-[8px] ml-1">●</span>
                      )}
                    </div>
                  ))}
                </div>
              </th>
              {pts.map((ptIdx, idx) => (
                <th
                  key={ptIdx}
                  className="py-1.5 px-1 text-center relative group align-top"
                  style={{
                    borderRight:
                      idx < pts.length - 1
                        ? "1px solid var(--border-color)"
                        : "none",
                    width: colW,
                  }}
                >
                  {canManagePoints && pts.length > minPoints && (
                    <button
                      onClick={() => removePoint(ptIdx)}
                      className="absolute top-0.5 right-0.5 w-3.5 h-3.5 rounded-full flex items-center justify-center text-[8px] opacity-0 group-hover:opacity-70 hover:opacity-100 transition-opacity z-10"
                      style={{ backgroundColor: "#ef4444", color: "#fff" }}
                      title="Eliminar punto"
                    >
                      ✕
                    </button>
                  )}
                  <div className="flex flex-col gap-0.5 items-center pt-1 pb-0.5">
                    {headerCols.map((hc) => (
                      <input
                        key={hc.key}
                        type="text"
                        inputMode={hc.type === "number" ? "decimal" : "text"}
                        value={getCell(ptIdx, hc.key)}
                        onChange={(e) =>
                          updateCell(ptIdx, hc.key, e.target.value)
                        }
                        placeholder={hc.type === "number" ? "0.0" : "..."}
                        title={hc.label}
                        className="h-6 px-0 text-center font-mono font-bold text-[11px] rounded focus:outline-none"
                        style={{
                          width: colW - 8,
                          color: ORANGE,
                          backgroundColor: "transparent",
                          border: "1px dashed rgba(255,165,38,0.4)",
                        }}
                      />
                    ))}
                  </div>
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            {arrayCols.map((ac, acIdx) => (
              <React.Fragment key={ac.key}>
                {multiArray && (
                  <tr style={{ backgroundColor: "rgba(255,165,38,0.06)" }}>
                    <td
                      colSpan={pts.length + 1}
                      className="px-3 py-1 text-[10px] font-bold tracking-wide"
                      style={{
                        borderTop:
                          acIdx > 0
                            ? "2px solid var(--border-color)"
                            : undefined,
                        color: ORANGE,
                      }}
                    >
                      ▸ {ac.label}
                      {ac.unit && !ac.label.includes(ac.unit) && (
                        <span className="ml-1 font-normal opacity-60 text-[9px]">
                          ({ac.unit})
                        </span>
                      )}
                    </td>
                  </tr>
                )}

                {Array.from({ length: repCount }).map((_, repIdx) => (
                  <motion.tr
                    key={`${ac.key}-r${repIdx}`}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="hover-bg transition-colors group"
                    style={{ backgroundColor: "var(--bg-panel)" }}
                  >
                    <td
                      className="px-3 py-1.5 text-[11px]"
                      style={{
                        borderRight: "1px solid var(--border-color)",
                        borderBottom: "1px solid var(--border-color)",
                        color: "var(--text-main)",
                        whiteSpace: "nowrap",
                      }}
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-medium">Rep {repIdx + 1}</span>
                        {acIdx === 0 && repCount > minReps && (
                          <button
                            onClick={() => removeRepetition(repIdx)}
                            className="w-3.5 h-3.5 rounded-full flex items-center justify-center text-[8px] opacity-0 group-hover:opacity-60 hover:opacity-100 transition-opacity"
                            style={{
                              backgroundColor: "#ef4444",
                              color: "#fff",
                            }}
                            title={`Eliminar Rep ${repIdx + 1}`}
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    </td>
                    {pts.map((ptIdx, colIdx) => {
                      const isSerialTarget =
                        activeSerialCell?.pointIndex === ptIdx &&
                        activeSerialCell?.repIndex === repIdx;
                      return (
                        <td
                          key={ptIdx}
                          className="px-0.5 py-1 text-center"
                          style={{
                            borderRight:
                              colIdx < pts.length - 1
                                ? "1px solid var(--border-color)"
                                : "none",
                            borderBottom: "1px solid var(--border-color)",
                            width: colW,
                          }}
                        >
                          <input
                            type="text"
                            inputMode="decimal"
                            data-serial-cell={`${ptIdx}-${repIdx}`}
                            value={getReps(ptIdx, ac.key)[repIdx] || ""}
                            onChange={(e) =>
                              updateRep(ptIdx, ac.key, repIdx, e.target.value)
                            }
                            placeholder="—"
                            title={
                              isSerialTarget
                                ? `Destino serial activo: P${ptIdx + 1} · Rep ${repIdx + 1}`
                                : undefined
                            }
                            className="w-full h-7 px-1 text-center font-mono text-[11px] bg-transparent focus:outline-none rounded transition-colors"
                            style={{
                              color: "var(--text-main)",
                              backgroundColor: isSerialTarget
                                ? "rgba(255, 165, 38, 0.1)"
                                : "transparent",
                              border: isSerialTarget
                                ? `1.5px solid ${ORANGE}`
                                : "1px solid transparent",
                            }}
                            onFocus={(e) => {
                              e.target.style.borderColor = ORANGE;
                              onSelectSerialCell?.({
                                pointIndex: ptIdx,
                                repIndex: repIdx,
                              });
                            }}
                            onBlur={(e) => {
                              e.target.style.borderColor = isSerialTarget
                                ? ORANGE
                                : "transparent";
                            }}
                          />
                        </td>
                      );
                    })}
                  </motion.tr>
                ))}
              </React.Fragment>
            ))}

            {/* Computed rows */}
            {computedCols.map((col) => (
              <tr
                key={col.key}
                style={{ backgroundColor: "var(--bg-result-row)" }}
              >
                <td
                  className="px-3 py-2 text-[11px] font-semibold"
                  style={{
                    borderRight: "1px solid var(--border-color)",
                    borderTop: "2px solid var(--border-color)",
                    color: ORANGE,
                    whiteSpace: "nowrap",
                  }}
                >
                  {col.label}
                  {col.unit && !col.label.includes(col.unit) && (
                    <span className="text-[9px] opacity-60 ml-1">
                      ({col.unit})
                    </span>
                  )}
                  <span className="ml-1 text-amber-400 text-[8px]">⚡</span>
                </td>
                {pts.map((ptIdx, idx) => {
                  const val = getComputed(ptIdx, col);
                  return (
                    <td
                      key={ptIdx}
                      className="px-2 py-2 text-center font-mono text-[12px] font-bold"
                      style={{
                        borderRight:
                          idx < pts.length - 1
                            ? "1px solid var(--border-color)"
                            : "none",
                        borderTop: "2px solid var(--border-color)",
                        color: ORANGE,
                      }}
                    >
                      {val || "—"}
                    </td>
                  );
                })}
              </tr>
            ))}

            {/* Stats footer */}
            {settings?.show_statistics && arrayCols.length > 0 && (
              <>
                <tr style={{ backgroundColor: "var(--bg-result-row)" }}>
                  <td
                    className="px-3 py-2 text-[11px] font-bold"
                    style={{
                      borderRight: "1px solid var(--border-color)",
                      borderTop:
                        computedCols.length === 0
                          ? "2px solid var(--border-color)"
                          : "1px solid var(--border-color)",
                      color: ORANGE,
                    }}
                  >
                    Media (x̄)
                    {multiArray && (
                      <span className="font-normal opacity-50 text-[9px] ml-1">
                        — {arrayCols[0].label}
                      </span>
                    )}
                  </td>
                  {pts.map((ptIdx, idx) => (
                    <td
                      key={ptIdx}
                      className="px-2 py-2 text-center font-mono text-[12px] font-bold"
                      style={{
                        borderRight:
                          idx < pts.length - 1
                            ? "1px solid var(--border-color)"
                            : "none",
                        borderTop:
                          computedCols.length === 0
                            ? "2px solid var(--border-color)"
                            : "1px solid var(--border-color)",
                        color: ORANGE,
                      }}
                    >
                      {pointStats[ptIdx]?.mean ?? "—"}
                    </td>
                  ))}
                </tr>
                <tr style={{ backgroundColor: "var(--bg-result-row)" }}>
                  <td
                    className="px-3 py-2 text-[11px] font-bold"
                    style={{
                      borderRight: "1px solid var(--border-color)",
                      color: ORANGE,
                    }}
                  >
                    Desv. Est (s)
                  </td>
                  {pts.map((ptIdx, idx) => (
                    <td
                      key={ptIdx}
                      className="px-2 py-2 text-center font-mono text-[12px] font-bold"
                      style={{
                        borderRight:
                          idx < pts.length - 1
                            ? "1px solid var(--border-color)"
                            : "none",
                        color: ORANGE,
                      }}
                    >
                      {pointStats[ptIdx]?.std ?? "—"}
                    </td>
                  ))}
                </tr>
              </>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ─── StandardGrid — vertical layout ────────────────────── */
// Used for custom_function_grid, positional_grid, etc.
function StandardGrid({
  grid,
  data,
  onChange,
  validationErrors,
  instrumentTolerances,
}: {
  grid: GridSchema;
  data: GridData;
  onChange: (gridId: string, data: GridData) => void;
  validationErrors?: Set<string>;
  instrumentTolerances?: InstrumentTolerance[];
}) {
  const { columns, rows_config, settings } = grid;
  const hasIndividualTolerances =
    grid.type === "custom_function_grid" &&
    Array.isArray(instrumentTolerances) &&
    instrumentTolerances.length > 0;
  const [activeRowIdx, setActiveRowIdx] = useState(0);
  const isDynamic = rows_config?.dynamic ?? false;
  const fixedRows = rows_config?.fixed_rows ?? null;
  const rowLabels = rows_config?.row_labels ?? null;
  const minIter = Math.max(3, settings?.min_iterations || 1);
  const maxIter = settings?.max_iterations || 15;

  const rowCount = useMemo(() => {
    const n = Object.keys(data).length;
    if (n > 0) return n;
    if (fixedRows) return fixedRows;
    if (rowLabels) return rowLabels.length;
    return minIter;
  }, [data, fixedRows, rowLabels, minIter]);

  useEffect(() => {
    if (Object.keys(data).length > 0) return;
    const init: GridData = {};
    for (let i = 0; i < rowCount; i++) {
      init[i] = {};
      if (rowLabels?.[i]) {
        const pc = columns.find((c) => c.key === "position");
        if (pc) init[i]["position"] = rowLabels[i];
      }
      const oc = columns.find((c) => c.key === "reading_order");
      if (oc) init[i]["reading_order"] = String(i + 1);
      for (const col of columns) {
        if (col.type === "number_array")
          init[i][col.key] = Array(minIter).fill("").join(",");
      }
    }
    onChange(grid.id, init);
  }, [rowCount, data, columns, grid.id, minIter, onChange, rowLabels]);

  const update = (rowIdx: number, colKey: string, val: string) => {
    setActiveRowIdx(rowIdx);
    const currentRow = data[rowIdx] || {};
    const updatedRow = { ...currentRow, [colKey]: val };

    // Al cambiar función en modo tolerancias individuales, si el rango anterior
    // no existe para la nueva función, limpiarlo para evitar combinaciones inválidas.
    if (hasIndividualTolerances && colKey === "function" && currentRow["range"]) {
      const nextRanges = getRangesForFunction(instrumentTolerances!, val);
      if (!nextRanges.some((r) => r.toLowerCase() === currentRow["range"].trim().toLowerCase())) {
        updatedRow["range"] = "";
      }
    }

    // ── Auto-populate standard_length_mm from nominal_length_mm ──────────────
    // When the technician sets the nominal length for a row and standard_length_mm
    // is still empty (not manually set), auto-fill it with the same value.
    // This prevents the bug where standard_length_mm defaults to a previous row's value.
    if (colKey === "nominal_length_mm" && !currentRow["standard_length_mm"]) {
      updatedRow["standard_length_mm"] = val;
    }

    onChange(grid.id, { ...data, [rowIdx]: updatedRow });
  };

  const addRow = () => {
    const nextIdx = Object.keys(data).length;
    const newRow: Record<string, string> = {};
    for (const col of columns) {
      if (col.type === "number_array")
        newRow[col.key] = Array(minIter).fill("").join(",");
    }
    onChange(grid.id, { ...data, [nextIdx]: newRow });
  };

  const removeRow = (rowIdx: number) => {
    const keys = Object.keys(data)
      .map(Number)
      .sort((a, b) => a - b);
    if (keys.length <= 1) return;
    const nd: GridData = {};
    let ni = 0;
    for (const k of keys) {
      if (k !== rowIdx) nd[ni++] = data[k];
    }
    onChange(grid.id, nd);
  };

  const getReps = (rowIdx: number, colKey: string) =>
    parseReadings(data[rowIdx]?.[colKey] || "");
  const updateRep = (
    rowIdx: number,
    colKey: string,
    repIdx: number,
    val: string,
  ) => {
    const reps = getReps(rowIdx, colKey);
    reps[repIdx] = val;
    update(rowIdx, colKey, reps.join(","));
  };
  const addRep = (rowIdx: number, colKey: string) => {
    const reps = getReps(rowIdx, colKey);
    if (reps.length >= maxIter) return;
    update(rowIdx, colKey, [...reps, ""].join(","));
  };
  const removeRep = (rowIdx: number, colKey: string, repIdx: number) => {
    const reps = getReps(rowIdx, colKey);
    if (reps.length <= minIter) return;
    update(rowIdx, colKey, reps.filter((_, i) => i !== repIdx).join(","));
  };

  const numericCols = columns.filter(
    (c) =>
      (c.type === "number" || c.type === "number_array") &&
      c.key !== "reading_order" &&
      c.key !== "nominal_value",
  );

  const computeStats = (colKey: string) => {
    const col = columns.find((c) => c.key === colKey)!;
    const vals: number[] = [];
    for (const rIdx of Object.keys(data).map(Number)) {
      const row = data[rIdx];
      let val: string;
      if (col.computed) val = computeValue(col, rIdx, row, data, columns);
      else val = row[colKey] || "";
      if (col.type === "number_array")
        parseReadings(val).forEach((v) => {
          const n = parseFloat(v);
          if (!isNaN(n)) vals.push(n);
        });
      else {
        const n = parseFloat(val);
        if (!isNaN(n)) vals.push(n);
      }
    }
    if (!vals.length) return { mean: "—", std: "—" };
    return {
      mean: fmt(avg(vals), 4),
      std: vals.length > 1 ? fmt(stddev(vals), 4) : "0.0000",
    };
  };

  const curRows = Object.keys(data).length || rowCount;
  const safeActiveIdx = activeRowIdx < curRows ? activeRowIdx : 0;
  const activeRow = data[safeActiveIdx] || {};
  const activeFn = activeRow["function"] || "";
  const activeRange = activeRow["range"] || "";
  const activeSpec = hasIndividualTolerances
    ? resolveToleranceForPoint(instrumentTolerances, activeFn, activeRange, {
        ac_frequency: activeRow["ac_frequency"]
          ? Number(activeRow["ac_frequency"])
          : null,
      })
    : null;

  return (
    <div className="flex flex-col gap-2 w-full">
      {hasIndividualTolerances && (
        <div
          className="rounded-md px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
          style={{
            backgroundColor:
              activeFn && activeRange && !activeSpec
                ? "#F59E0B12"
                : "var(--bg-app)",
            border:
              activeFn && activeRange && !activeSpec
                ? "1px solid #F59E0B45"
                : "1px solid var(--border-color)",
          }}
        >
          <div className="flex flex-wrap items-center gap-4">
            <div>
              <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] block">
                Función (Pto {safeActiveIdx + 1})
              </span>
              <span className="font-mono font-semibold text-[var(--text-main)]">
                {activeFn || "Sin seleccionar"}
              </span>
            </div>
            <div>
              <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] block">
                Rango seleccionado
              </span>
              <span className="font-mono font-semibold text-[var(--text-main)]">
                {activeRange || "Sin seleccionar"}
              </span>
            </div>
            <div>
              <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] block">
                Tolerancia aplicable
              </span>
              {activeSpec ? (
                <span className="font-mono font-bold text-emerald-500">
                  {formatToleranceSpec(activeSpec)}
                </span>
              ) : activeFn && activeRange ? (
                <span className="font-medium text-amber-500">
                  Sin especificación configurada para esta combinación — no se evaluará conformidad
                </span>
              ) : (
                <span className="text-[var(--text-muted)]">
                  Selecciona función y rango para visualizar la tolerancia
                </span>
              )}
            </div>
          </div>
        </div>
      )}
      {isDynamic && (
        <div className="flex justify-end">
          <button
            onClick={addRow}
            className="h-7 px-3 rounded text-[10px] font-semibold flex items-center gap-1.5 transition-colors"
            style={{
              border: `1px dashed var(--border-color)`,
              color: "var(--text-muted)",
              backgroundColor: "var(--bg-hover)",
            }}
          >
            <Plus size={11} style={{ color: ORANGE }} /> Agregar fila
          </button>
        </div>
      )}
      <div
        className="rounded-md overflow-x-auto w-full"
        style={{ border: "1px solid var(--border-color)" }}
      >
        <table
          className="w-full text-left text-xs"
          style={{ minWidth: `${Math.max(columns.length * 90, 500)}px` }}
        >
          <thead>
            <tr>
              <th
                className="px-2 py-2 th-theme text-center w-9 text-[10px]"
                style={{
                  borderBottom: "1px solid var(--border-color)",
                  borderRight: "1px solid var(--border-color)",
                }}
              >
                #
              </th>
              {columns.map((col) => (
                <th
                  key={col.key}
                  className="px-1.5 py-2 th-theme text-[9px] uppercase tracking-wider font-semibold leading-tight"
                  style={{
                    borderBottom: "1px solid var(--border-color)",
                    borderRight: "1px solid var(--border-color)",
                  }}
                >
                  <div className="flex flex-col gap-0.5">
                    <span className="flex items-center gap-1">
                      {col.label}
                      {col.required && (
                        <span className="text-red-500 text-[8px]">●</span>
                      )}
                      {col.computed && (
                        <span
                          className="text-amber-400 text-[8px]"
                          title="Calculado"
                        >
                          ⚡
                        </span>
                      )}
                    </span>
                    {col.unit && !col.label.includes(col.unit) && (
                      <span className="text-[9px] font-mono font-normal opacity-50">
                        {col.unit}
                      </span>
                    )}
                  </div>
                </th>
              ))}
              {hasIndividualTolerances && (
                <th
                  className="px-3 py-2 text-left text-[10px] font-semibold uppercase tracking-wider th-theme whitespace-nowrap"
                  style={{
                    borderBottom: "1px solid var(--border-color)",
                    borderRight: "1px solid var(--border-color)",
                  }}
                >
                  Tolerancia
                </th>
              )}
              {isDynamic && (
                <th
                  className="w-8 th-theme"
                  style={{ borderBottom: "1px solid var(--border-color)" }}
                />
              )}
            </tr>
          </thead>
          <tbody>
            <AnimatePresence>
              {Array.from({ length: curRows }).map((_, rIdx) => {
                const rowData = data[rIdx] || {};
                return (
                  <motion.tr
                    key={rIdx}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    style={{ backgroundColor: "var(--bg-panel)" }}
                    className="hover-bg transition-colors"
                  >
                    <td
                      className="px-2 py-1 text-center text-[10px] font-mono"
                      style={{
                        color: "var(--text-muted)",
                        borderRight: "1px solid var(--border-color)",
                        borderBottom: "1px solid var(--border-color)",
                      }}
                    >
                      {rowLabels?.[rIdx] ? (
                        <span
                          className="text-[9px] font-medium"
                          title={rowLabels[rIdx]}
                        >
                          {rowLabels[rIdx].substring(0, 6)}
                        </span>
                      ) : (
                        rIdx + 1
                      )}
                    </td>
                    {columns.map((col) => {
                      const cellKey = `${rIdx}-${col.key}`;
                      const hasError = validationErrors?.has(cellKey);

                      if (
                        col.computed ||
                        (!col.editable && col.key !== "position")
                      ) {
                        const val = computeValue(
                          col,
                          rIdx,
                          rowData,
                          data,
                          columns,
                        );
                        return (
                          <td
                            key={col.key}
                            className="px-3 py-1"
                            style={{
                              borderRight: "1px solid var(--border-color)",
                              borderBottom: "1px solid var(--border-color)",
                              backgroundColor: "var(--bg-result-row)",
                            }}
                          >
                            <div className="h-7 flex items-center">
                              <span
                                className="text-[11px] font-mono font-semibold"
                                style={{
                                  color: val
                                    ? "var(--text-result-val)"
                                    : "var(--text-muted)",
                                }}
                              >
                                {val || "—"}
                              </span>
                            </div>
                          </td>
                        );
                      }

                      if (col.type === "select" && col.options) {
                        const selectOptions =
                          hasIndividualTolerances && col.key === "function"
                            ? Array.from(
                                new Set([
                                  ...getAvailableFunctions(instrumentTolerances!),
                                  ...col.options,
                                ]),
                              )
                            : col.options;
                        return (
                          <td
                            key={col.key}
                            className="px-2 py-1"
                            style={{
                              borderRight: "1px solid var(--border-color)",
                              borderBottom: "1px solid var(--border-color)",
                            }}
                          >
                            <select
                              value={rowData[col.key] || ""}
                              onChange={(e) =>
                                update(rIdx, col.key, e.target.value)
                              }
                              className="w-full h-7 px-1 bg-transparent text-[11px] input-theme rounded"
                            >
                              <option value="">—</option>
                              {selectOptions.map((o: string) => (
                                <option key={o} value={o}>
                                  {o}
                                </option>
                              ))}
                            </select>
                          </td>
                        );
                      }

                      if (hasIndividualTolerances && col.key === "range") {
                        const fnRanges = getRangesForFunction(
                          instrumentTolerances!,
                          rowData["function"],
                        );
                        if (fnRanges.length > 0) {
                          const currentRange = rowData[col.key] || "";
                          const rangeOptions =
                            currentRange &&
                            !fnRanges.some(
                              (r) =>
                                r.toLowerCase() === currentRange.toLowerCase(),
                            )
                              ? [currentRange, ...fnRanges]
                              : fnRanges;
                          return (
                            <td
                              key={col.key}
                              className="px-2 py-1"
                              style={{
                                borderRight: "1px solid var(--border-color)",
                                borderBottom: "1px solid var(--border-color)",
                              }}
                            >
                              <select
                                value={currentRange}
                                onChange={(e) =>
                                  update(rIdx, col.key, e.target.value)
                                }
                                className={`w-full h-7 px-1 bg-transparent text-[11px] font-mono input-theme rounded ${hasError ? "ring-1 ring-red-500" : ""}`}
                              >
                                <option value="">— Rango —</option>
                                {rangeOptions.map((r) => (
                                  <option key={r} value={r}>
                                    {r}
                                  </option>
                                ))}
                              </select>
                            </td>
                          );
                        }
                      }

                      if (col.type === "number_array") {
                        const reps = getReps(rIdx, col.key);
                        const curMin = Math.max(
                          1,
                          settings?.min_iterations || 1,
                        );
                        return (
                          <td
                            key={col.key}
                            className="px-1.5 py-1"
                            style={{
                              borderRight: "1px solid var(--border-color)",
                              borderBottom: "1px solid var(--border-color)",
                            }}
                          >
                            <div className="flex items-center gap-1 flex-wrap">
                              {reps.map((rep, repIdx) => (
                                <div
                                  key={repIdx}
                                  className="relative group/rep"
                                >
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    value={rep}
                                    onChange={(e) =>
                                      updateRep(
                                        rIdx,
                                        col.key,
                                        repIdx,
                                        e.target.value,
                                      )
                                    }
                                    placeholder={`R${repIdx + 1}`}
                                    className={`w-14 h-7 px-1 text-center bg-transparent focus:outline-none text-[11px] font-mono rounded transition-shadow ${hasError && !rep ? "ring-1 ring-red-500" : ""}`}
                                    style={{
                                      color: "var(--text-main)",
                                      border: "1px dashed var(--border-color)",
                                    }}
                                  />
                                  {reps.length > curMin && (
                                    <button
                                      onClick={() =>
                                        removeRep(rIdx, col.key, repIdx)
                                      }
                                      className="absolute -top-1.5 -right-1.5 w-3.5 h-3.5 rounded-full bg-red-500 text-white items-center justify-center text-[8px] hidden group-hover/rep:flex shadow-sm"
                                    >
                                      ✕
                                    </button>
                                  )}
                                </div>
                              ))}
                              {reps.length < maxIter && (
                                <button
                                  onClick={() => addRep(rIdx, col.key)}
                                  className="w-7 h-7 rounded flex items-center justify-center hover-bg shrink-0"
                                  style={{
                                    border: "1px dashed var(--border-color)",
                                    color: "var(--text-muted)",
                                  }}
                                  title={`Agregar repetición (${reps.length}/${maxIter})`}
                                >
                                  <Plus size={10} />
                                </button>
                              )}
                            </div>
                          </td>
                        );
                      }

                      return (
                        <td
                          key={col.key}
                          className="px-1 py-1"
                          style={{
                            borderRight: "1px solid var(--border-color)",
                            borderBottom: "1px solid var(--border-color)",
                          }}
                        >
                          <input
                            type="text"
                            inputMode={
                              col.type === "number" ? "decimal" : "text"
                            }
                            value={rowData[col.key] || ""}
                            onChange={(e) =>
                              update(rIdx, col.key, e.target.value)
                            }
                            placeholder={
                              col.type === "number"
                                ? (0).toFixed(col.precision || 2)
                                : "..."
                            }
                            className={`w-full h-7 px-2 bg-transparent focus:outline-none text-[11px] font-mono rounded ${hasError ? "ring-1 ring-red-500" : ""}`}
                            style={{ color: "var(--text-main)" }}
                          />
                        </td>
                      );
                    })}
                    {hasIndividualTolerances && (() => {
                      const rowSpec = resolveToleranceForPoint(
                        instrumentTolerances,
                        rowData["function"],
                        rowData["range"],
                        {
                          ac_frequency: rowData["ac_frequency"]
                            ? Number(rowData["ac_frequency"])
                            : null,
                        },
                      );
                      return (
                        <td
                          className="px-3 py-1 whitespace-nowrap"
                          style={{
                            borderRight: "1px solid var(--border-color)",
                            borderBottom: "1px solid var(--border-color)",
                          }}
                        >
                          {rowSpec ? (
                            <span className="text-[11px] font-mono font-semibold text-emerald-500">
                              {formatToleranceSpec(rowSpec)}
                            </span>
                          ) : rowData["function"] && rowData["range"] ? (
                            <span
                              className="text-[10px] font-medium text-amber-500"
                              title="No hay tolerancia configurada para esta combinación"
                            >
                              Sin especificación
                            </span>
                          ) : (
                            <span className="text-[10px] text-[var(--text-muted)]">
                              —
                            </span>
                          )}
                        </td>
                      );
                    })()}
                    {isDynamic && (
                      <td
                        className="px-1 py-1 text-center"
                        style={{
                          borderBottom: "1px solid var(--border-color)",
                        }}
                      >
                        {curRows > 1 && (
                          <button
                            onClick={() => removeRow(rIdx)}
                            title="Eliminar"
                            className="text-red-400 hover:text-red-600 p-1 rounded opacity-40 hover:opacity-100 transition-opacity"
                          >
                            <X size={12} />
                          </button>
                        )}
                      </td>
                    )}
                  </motion.tr>
                );
              })}
            </AnimatePresence>

            {/* Stats footer */}
            {settings?.show_statistics &&
              numericCols.length > 0 &&
              (() => {
                const fb = "2px solid var(--border-color)";
                return (
                  <>
                    <tr style={{ backgroundColor: "var(--bg-result-row)" }}>
                      <td
                        className="px-2 py-2 text-[10px] font-bold text-center"
                        style={{
                          color: "var(--text-highlight)",
                          borderRight: "1px solid var(--border-color)",
                          borderTop: fb,
                        }}
                      >
                        x̄
                      </td>
                      {columns.map((col) => (
                        <td
                          key={col.key}
                          className="px-3 py-2 font-mono text-[11px] font-bold"
                          style={{
                            color: "var(--text-result-val)",
                            borderRight: "1px solid var(--border-color)",
                            borderTop: fb,
                          }}
                        >
                          {numericCols.some((nc) => nc.key === col.key)
                            ? computeStats(col.key).mean
                            : ""}
                        </td>
                      ))}
                      {isDynamic && <td style={{ borderTop: fb }} />}
                    </tr>
                    <tr style={{ backgroundColor: "var(--bg-result-row)" }}>
                      <td
                        className="px-2 py-2 text-[10px] font-bold text-center"
                        style={{
                          color: "var(--text-highlight)",
                          borderRight: "1px solid var(--border-color)",
                        }}
                      >
                        σ
                      </td>
                      {columns.map((col) => (
                        <td
                          key={col.key}
                          className="px-3 py-2 font-mono text-[11px]"
                          style={{
                            color: "var(--text-highlight)",
                            borderRight: "1px solid var(--border-color)",
                          }}
                        >
                          {numericCols.some((nc) => nc.key === col.key)
                            ? computeStats(col.key).std
                            : ""}
                        </td>
                      ))}
                      {isDynamic && <td />}
                    </tr>
                  </>
                );
              })()}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ─── HorizontalIterationsGrid — single_column_iterations ─ */
function HorizontalIterationsGrid({
  grid,
  data,
  onChange,
  validationErrors,
}: DynamicGridProps) {
  const { columns, settings } = grid;
  const editableCol = columns.find((c) => c.editable);

  const rowCount = Math.max(1, settings?.min_iterations || 10);

  useEffect(() => {
    if (!editableCol || Object.keys(data).length > 0) return;
    const init: GridData = {};
    for (let i = 0; i < rowCount; i++) {
      init[i] = { [editableCol!.key]: "" };
      const hc = columns.find((c) => c.key === "reading_order");
      if (hc) init[i][hc.key] = String(i + 1);
    }
    onChange(grid.id, init);
  }, [rowCount, data, columns, editableCol, grid.id, onChange]);

  if (!editableCol) return null;

  const rowKeys = Object.keys(data)
    .map(Number)
    .sort((a, b) => a - b);

  const updateCell = (rIdx: number, val: string) =>
    onChange(grid.id, {
      ...data,
      [rIdx]: { ...(data[rIdx] || {}), [editableCol.key]: val },
    });

  const computeStats = (colKey: string) => {
    const vals = Object.values(data)
      .map((r) => parseFloat(r[colKey]))
      .filter((n) => !isNaN(n));
    if (vals.length === 0) return { mean: "—", std: "—" };
    return {
      mean: fmt(avg(vals), 4),
      std: vals.length > 1 ? fmt(stddev(vals), 4) : "0.0000",
    };
  };

  const stats = computeStats(editableCol.key);

  return (
    <div
      className="rounded-md overflow-x-auto w-full"
      style={{ border: "1px solid var(--border-color)" }}
    >
      <table
        className="w-full text-xs"
        style={{ minWidth: `${100 + rowKeys.length * 60}px` }}
      >
        <thead>
          <tr
            style={{
              backgroundColor: "var(--bg-app)",
              borderBottom: "1px solid var(--border-color)",
            }}
          >
            <th
              className="px-2 py-2 text-left text-[11px] font-semibold"
              style={{
                borderRight: "1px solid var(--border-color)",
                color: "var(--text-main)",
                width: 90,
              }}
            >
              {editableCol.label}{" "}
              {editableCol.unit &&
                !editableCol.label.includes(editableCol.unit) && (
                  <span className="font-mono opacity-50 text-[9px]">
                    ({editableCol.unit})
                  </span>
                )}
            </th>
            {rowKeys.map((rIdx) => (
              <th
                key={rIdx}
                className="py-2 px-1 text-center font-mono text-[11px]"
                style={{
                  borderRight: "1px solid var(--border-color)",
                  width: 60,
                  color: "var(--text-muted)",
                }}
              >
                R{rIdx + 1}
              </th>
            ))}
            {settings?.show_statistics && (
              <>
                <th
                  className="px-2 py-2 text-center text-[10px]"
                  style={{
                    borderRight: "1px solid var(--border-color)",
                    color: ORANGE,
                  }}
                >
                  x̄
                </th>
                <th
                  className="px-2 py-2 text-center text-[10px]"
                  style={{ color: ORANGE }}
                >
                  σ
                </th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          <tr style={{ backgroundColor: "var(--bg-panel)" }}>
            <td
              className="px-2 py-2 text-[11px] font-semibold"
              style={{
                borderRight: "1px solid var(--border-color)",
                color: "var(--text-main)",
              }}
            >
              Lecturas
            </td>
            {rowKeys.map((rIdx) => {
              const val = data[rIdx]?.[editableCol.key] || "";
              const hasError = validationErrors?.has(
                `${rIdx}-${editableCol.key}`,
              );
              return (
                <td
                  key={rIdx}
                  className="px-0.5 py-1.5 text-center"
                  style={{
                    borderRight: "1px solid var(--border-color)",
                    width: 60,
                  }}
                >
                  <input
                    type="text"
                    inputMode="decimal"
                    value={val}
                    onChange={(e) => updateCell(rIdx, e.target.value)}
                    placeholder="—"
                    className="w-[50px] mx-auto h-7 px-0 text-center font-mono text-[11px] bg-transparent focus:outline-none rounded"
                    style={{
                      color: hasError ? "#ef4444" : "var(--text-main)",
                      border: "1px solid transparent",
                      backgroundColor: hasError
                        ? "rgba(239,68,68,0.1)"
                        : "transparent",
                    }}
                    onFocus={(e) => (e.target.style.borderColor = ORANGE)}
                    onBlur={(e) => (e.target.style.borderColor = "transparent")}
                  />
                </td>
              );
            })}
            {settings?.show_statistics && (
              <>
                <td
                  className="px-2 py-2 text-center font-mono text-[12px] font-bold"
                  style={{
                    borderRight: "1px solid var(--border-color)",
                    color: ORANGE,
                  }}
                >
                  {stats.mean}
                </td>
                <td
                  className="px-2 py-2 text-center font-mono text-[12px] font-bold"
                  style={{ color: ORANGE }}
                >
                  {stats.std}
                </td>
              </>
            )}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

/* ─── Main Export ────────────────────────────────────────── */
export default React.memo(function DynamicGrid({
  grid,
  gridIndex,
  data,
  onChange,
  validationErrors,
  instrumentTolerances,
  notApplicable,
  onToggleNotApplicable,
  activeSerialCell,
  onSelectSerialCell,
}: DynamicGridProps) {
  if (!grid?.columns) return null;

  const isTransposed = grid.type === "multi_point_matrix";
  const isHorizontal = grid.type === "single_column_iterations";
  const { settings } = grid;

  return (
    <div className="w-full">
      <div className="mb-3 flex items-start gap-3">
        <span
          className="w-5 h-5 rounded-full flex items-center justify-center text-[9px] font-bold text-white shrink-0 mt-0.5"
          style={{ backgroundColor: ORANGE }}
        >
          {gridIndex + 1}
        </span>
        <div className="flex-1 min-w-0">
          <h4
            className="text-[12px] font-bold"
            style={{ color: "var(--text-main)" }}
          >
            {grid.title}
          </h4>
          {grid.description && (
            <p
              className="text-[10px] mt-0.5 leading-relaxed"
              style={{ color: "var(--text-muted)" }}
            >
              {grid.description}
            </p>
          )}
        </div>
        {isTransposed && (
          <span
            className="text-[9px] px-2 py-0.5 rounded font-mono shrink-0 mt-0.5"
            style={{
              backgroundColor: "var(--border-color)",
              color: "var(--text-muted)",
            }}
          >
            Puntos × Repeticiones
          </span>
        )}
        {onToggleNotApplicable && (
          <label
            className="flex items-center gap-1.5 text-[10px] shrink-0 mt-0.5 cursor-pointer select-none whitespace-nowrap"
            style={{ color: "var(--text-muted)" }}
          >
            <input
              type="checkbox"
              checked={!!notApplicable}
              onChange={() => onToggleNotApplicable(grid.id)}
            />
            No aplica
          </label>
        )}
      </div>

      {notApplicable ? (
        <div
          className="text-[10px] px-3 py-2 rounded-md"
          style={{
            backgroundColor: "var(--bg-app)",
            border: "1px dashed var(--border-color)",
            color: "var(--text-muted)",
          }}
        >
          Marcado como &quot;No aplica&quot; — el instrumento no tiene esta
          función, o no se calibró en esta sesión. Esto queda registrado
          explícitamente en el resultado.
        </div>
      ) : isTransposed ? (
        <TransposedMatrix
          grid={grid}
          data={data}
          onChange={onChange}
          validationErrors={validationErrors}
          activeSerialCell={activeSerialCell}
          onSelectSerialCell={onSelectSerialCell}
        />
      ) : isHorizontal ? (
        <HorizontalIterationsGrid
          grid={grid}
          gridIndex={gridIndex}
          data={data}
          onChange={onChange}
          validationErrors={validationErrors}
        />
      ) : (
        <StandardGrid
          grid={grid}
          data={data}
          onChange={onChange}
          validationErrors={validationErrors}
          instrumentTolerances={instrumentTolerances}
        />
      )}

      {!notApplicable && (
        <div className="flex items-center justify-between mt-2">
          <span
            className="text-[9px] font-mono"
            style={{ color: "var(--text-muted)" }}
          >
            {grid.type} · {Object.keys(data).length} punto
            {Object.keys(data).length !== 1 ? "s" : ""}
          </span>
          {settings?.min_iterations && settings?.max_iterations && (
            <span className="text-[9px]" style={{ color: "var(--text-muted)" }}>
              Reps: {settings.min_iterations}–{settings.max_iterations}
            </span>
          )}
        </div>
      )}
    </div>
  );
});
