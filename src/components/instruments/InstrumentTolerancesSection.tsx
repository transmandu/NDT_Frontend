"use client";

import React, { useState } from "react";
import { Plus, Trash2, AlertCircle, SlidersHorizontal } from "lucide-react";
import type { InstrumentTolerance, ToleranceType } from "@/types/calibration";
import {
  formatToleranceSpec,
  toDraftRows,
  validateAndSerializeTolerances,
  type ToleranceDraftRow,
} from "@/lib/toleranceResolver";

export { toDraftRows, validateAndSerializeTolerances, type ToleranceDraftRow };

const FUNCTION_SUGGESTIONS = [
  "AC",
  "DC",
  "VAC",
  "VDC",
  "AAC",
  "ADC",
  "Ω 2W",
  "Ω 4W",
];

const TOLERANCE_TYPE_LABELS: Record<ToleranceType, string> = {
  absolute: "Absoluta (± X)",
  percent: "Porcentual (± X %)",
  combined: "Combinada (±(X % + Y díg.))",
};

interface InstrumentTolerancesSectionProps {
  rows: ToleranceDraftRow[];
  onChange: (rows: ToleranceDraftRow[]) => void;
  defaultUnit?: string;
  isElectrical?: boolean;
  rowErrors?: Record<number, string>;
}

export default function InstrumentTolerancesSection({
  rows,
  onChange,
  defaultUnit = "",
  isElectrical = false,
  rowErrors = {},
}: InstrumentTolerancesSectionProps) {
  const [showConditions, setShowConditions] = useState(() =>
    rows.some((r) => r.frequency_hz.trim() !== ""),
  );

  const addRow = () => {
    onChange([
      ...rows,
      {
        function: isElectrical ? "AC" : "",
        range_value: "",
        unit: defaultUnit,
        tolerance_type: "absolute",
        tolerance_value: "",
        tolerance_percent: "",
        digits: "",
        frequency_hz: "",
      },
    ]);
  };

  const updateRow = (
    idx: number,
    patch: Partial<ToleranceDraftRow>,
  ) => {
    const next = rows.map((r, i) => (i === idx ? { ...r, ...patch } : r));
    onChange(next);
  };

  const removeRow = (idx: number) => {
    onChange(rows.filter((_, i) => i !== idx));
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[var(--border-color)]">
        <div className="flex items-center gap-2">
          <SlidersHorizontal size={13} className="text-[#FFA526]" />
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Especificaciones y tolerancias
          </h3>
          {rows.length > 0 && (
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#FFA52618] text-[#FFA526]">
              {rows.length} {rows.length === 1 ? "regla" : "reglas"}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {rows.length > 0 && (
            <button
              type="button"
              onClick={() => setShowConditions((v) => !v)}
              className="text-[10px] font-medium px-2 py-1 rounded border border-[var(--border-color)] text-[var(--text-muted)] hover:text-[var(--text-main)]"
            >
              {showConditions ? "Ocultar condiciones" : "+ Condiciones"}
            </button>
          )}
          <button
            type="button"
            onClick={addRow}
            className="h-7 px-2.5 rounded text-[11px] font-semibold flex items-center gap-1 transition-colors"
            style={{
              backgroundColor: "#FFA52620",
              color: "#FFA526",
              border: "1px solid #FFA52645",
            }}
          >
            <Plus size={12} /> Agregar especificación
          </button>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
          Opcional. Si el instrumento tiene una única tolerancia, usa el campo{" "}
          <strong className="text-[var(--text-main)]">EMP</strong> superior.
          {isElectrical &&
            " Para multímetros con tolerancias por función (AC, DC, etc.) y rango, agrega cada especificación aquí."}
        </p>
      ) : (
        <div className="space-y-2.5">
          {rows.map((row, idx) => {
            const err = rowErrors[idx];
            const previewSpec: InstrumentTolerance = {
              function: row.function,
              range_value: row.range_value,
              unit: row.unit || null,
              tolerance_type: row.tolerance_type,
              tolerance_value: row.tolerance_value ? Number(row.tolerance_value) : null,
              tolerance_percent: row.tolerance_percent ? Number(row.tolerance_percent) : null,
              digits: row.digits !== "" ? Number(row.digits) : null,
            };

            return (
              <div
                key={idx}
                className="p-3 rounded-lg space-y-2.5"
                style={{
                  backgroundColor: "var(--bg-app)",
                  border: err
                    ? "1px solid #EF4444"
                    : "1px solid var(--border-color)",
                }}
              >
                <div className="grid grid-cols-12 gap-2 items-end">
                  {/* Función */}
                  <div className="col-span-6 sm:col-span-3">
                    <label className="block text-[10px] font-medium text-[var(--text-muted)] mb-1">
                      Función *
                    </label>
                    <input
                      list={`tol-fn-list-${idx}`}
                      value={row.function}
                      onChange={(e) =>
                        updateRow(idx, { function: e.target.value })
                      }
                      placeholder="AC / DC / VDC"
                      className="field-input text-xs font-mono"
                    />
                    <datalist id={`tol-fn-list-${idx}`}>
                      {FUNCTION_SUGGESTIONS.map((fn) => (
                        <option key={fn} value={fn} />
                      ))}
                    </datalist>
                  </div>

                  {/* Rango */}
                  <div className="col-span-6 sm:col-span-2">
                    <label className="block text-[10px] font-medium text-[var(--text-muted)] mb-1">
                      Rango *
                    </label>
                    <input
                      value={row.range_value}
                      onChange={(e) =>
                        updateRow(idx, { range_value: e.target.value })
                      }
                      placeholder="2, 20, 750..."
                      className="field-input text-xs font-mono"
                    />
                  </div>

                  {/* Unidad */}
                  <div className="col-span-4 sm:col-span-2">
                    <label className="block text-[10px] font-medium text-[var(--text-muted)] mb-1">
                      Unidad
                    </label>
                    <input
                      value={row.unit}
                      onChange={(e) => updateRow(idx, { unit: e.target.value })}
                      placeholder="V, mV, A..."
                      className="field-input text-xs font-mono"
                    />
                  </div>

                  {/* Tipo de tolerancia */}
                  <div className="col-span-8 sm:col-span-4">
                    <label className="block text-[10px] font-medium text-[var(--text-muted)] mb-1">
                      Tipo de tolerancia *
                    </label>
                    <select
                      value={row.tolerance_type}
                      onChange={(e) =>
                        updateRow(idx, {
                          tolerance_type: e.target.value as ToleranceType,
                        })
                      }
                      className="field-input text-xs"
                    >
                      {Object.entries(TOLERANCE_TYPE_LABELS).map(
                        ([val, label]) => (
                          <option key={val} value={val}>
                            {label}
                          </option>
                        ),
                      )}
                    </select>
                  </div>

                  {/* Eliminar */}
                  <div className="col-span-12 sm:col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => removeRow(idx)}
                      title="Eliminar especificación"
                      className="h-9 w-9 rounded flex items-center justify-center text-[var(--text-muted)] hover:text-red-500 hover:bg-red-500/10 transition-colors"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {/* Campos dinámicos según tipo */}
                <div className="grid grid-cols-12 gap-2 items-center">
                  {row.tolerance_type === "absolute" && (
                    <div className="col-span-6 sm:col-span-4">
                      <label className="block text-[10px] font-medium text-[var(--text-muted)] mb-1">
                        Valor absoluto (±) *
                      </label>
                      <input
                        type="number"
                        step="any"
                        value={row.tolerance_value}
                        onChange={(e) =>
                          updateRow(idx, { tolerance_value: e.target.value })
                        }
                        placeholder="0.8"
                        className="field-input text-xs font-mono"
                      />
                    </div>
                  )}

                  {(row.tolerance_type === "percent" ||
                    row.tolerance_type === "combined") && (
                    <div className="col-span-6 sm:col-span-3">
                      <label className="block text-[10px] font-medium text-[var(--text-muted)] mb-1">
                        Porcentaje (% lectura) *
                      </label>
                      <input
                        type="number"
                        step="any"
                        value={row.tolerance_percent}
                        onChange={(e) =>
                          updateRow(idx, { tolerance_percent: e.target.value })
                        }
                        placeholder="0.5"
                        className="field-input text-xs font-mono"
                      />
                    </div>
                  )}

                  {row.tolerance_type === "combined" && (
                    <div className="col-span-6 sm:col-span-3">
                      <label className="block text-[10px] font-medium text-[var(--text-muted)] mb-1">
                        Dígitos *
                      </label>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        value={row.digits}
                        onChange={(e) =>
                          updateRow(idx, { digits: e.target.value })
                        }
                        placeholder="2"
                        className="field-input text-xs font-mono"
                      />
                    </div>
                  )}

                  {showConditions && (
                    <div className="col-span-6 sm:col-span-3">
                      <label className="block text-[10px] font-medium text-[var(--text-muted)] mb-1">
                        Frecuencia (Hz, opc.)
                      </label>
                      <input
                        type="number"
                        step="any"
                        value={row.frequency_hz}
                        onChange={(e) =>
                          updateRow(idx, { frequency_hz: e.target.value })
                        }
                        placeholder="50"
                        className="field-input text-xs font-mono"
                      />
                    </div>
                  )}

                  <div className="col-span-12 sm:col-span-3 flex items-center justify-end pt-3 sm:pt-4">
                    <span className="text-[11px] font-mono px-2 py-1 rounded bg-[var(--bg-hover)] text-[var(--text-main)]">
                      {formatToleranceSpec(previewSpec)}
                    </span>
                  </div>
                </div>

                {err && (
                  <div className="flex items-center gap-1.5 text-[11px] text-red-500">
                    <AlertCircle size={12} />
                    <span>{err}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
