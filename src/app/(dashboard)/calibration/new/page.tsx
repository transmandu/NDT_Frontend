"use client";

import { useEffect, useState, useCallback, useRef, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import api from "@/lib/api";
import { isAxiosError } from "axios";
import { motion, AnimatePresence } from "framer-motion";
import {
  Calculator,
  Send,
  Save,
  Loader2,
  Info,
  BookOpen,
  ChevronDown,
  AlertTriangle,
  Play,
} from "lucide-react";
import toast from "react-hot-toast";
import type {
  Instrument,
  Standard,
  Client,
  CalibrationLocation,
  CalibrationMethod,
  GridSchema,
  BudgetPreview,
  BudgetPoint,
  UncertaintySource,
  ProcedureSchema,
  RawPayload,
  RawPayloadRow,
  SerialMeasurement,
  SerialTraceabilityEntry,
} from "@/types/calibration";
import DynamicGrid, {
  type GridData,
} from "@/components/calibration/DynamicGrid";
import { SerialBridgePanel } from "@/components/calibration/SerialBridgePanel";
import {
  EntitySelectorModal,
  type EntityField,
} from "@/components/calibration/EntitySelectorModal";
import { isSameCategory } from "@/lib/categoryUtils";
import { useSerialBridge } from "@/lib/useSerialBridge";
import { resolveSerialReadingAdapter } from "@/lib/serialReadingPolicy";
import { writeReadingAt } from "@/lib/gridReadings";
import {
  TORQUE_UNITS,
  convertTorque,
  tryParseTorqueUnit,
} from "@/lib/torqueUnits";

import { useQuery, useQueryClient } from "@tanstack/react-query";

import { C } from "@/lib/colors";
const COLORS = { primary: C.primary, success: C.success };

// Strategies that are fully implemented in the backend
const IMPLEMENTED_STRATEGIES = [
  "ME-005",
  "ME-003",
  "EL-001",
  "M-LAB-01",
  "ISO-6789",
  "DIM-001",
];

// Metadata fields that are ALWAYS read-only (sourced from DB or are physical constants).
// Used as fallback in case the schema's readonly flag is not yet in cache.
const READONLY_META_FIELDS = new Set([
  "instrument_range_mm", // from instrument.range_max
  "standard_u_base_um", // from standard.uncertainty_u
  "standard_u_slope", // from standard.uncertainty_slope
  "standard_drift_um", // from standard.drift_rate_per_year
  "delta_alpha", // physical constant (EURAMET cg-16)
]);

const DRAFT_KEY = "ndt_active_draft";

const CLIENT_SELECTOR_FIELDS: EntityField[] = [
  {
    key: "company_name",
    label: "Nombre de la Empresa",
    required: true,
    maxLength: 255,
  },
  { key: "tax_id", label: "RIF", maxLength: 50 },
  { key: "contact_name", label: "Persona de Contacto", maxLength: 255 },
  { key: "address", label: "Dirección", type: "textarea" },
  { key: "phone_1", label: "Teléfono", maxLength: 50 },
  { key: "phone_2", label: "Teléfono 2", maxLength: 50 },
  { key: "email", label: "Correo", type: "email", maxLength: 255 },
];

const LOCATION_SELECTOR_FIELDS: EntityField[] = [
  { key: "name", label: "Nombre del Lugar", required: true, maxLength: 255 },
  { key: "address", label: "Dirección", type: "textarea", maxLength: 255 },
];

const METHOD_SELECTOR_FIELDS: EntityField[] = [
  { key: "name", label: "Nombre del Método", required: true, maxLength: 255 },
  {
    key: "description",
    label: "Descripción",
    type: "textarea",
    maxLength: 1000,
  },
];

const INSTRUMENT_SELECTOR_FIELDS: EntityField[] = [
  {
    key: "internal_code",
    label: "Código Interno",
    required: true,
    maxLength: 100,
  },
  { key: "name", label: "Nombre", required: true, maxLength: 255 },
  { key: "brand", label: "Marca", required: true, maxLength: 255 },
  { key: "model", label: "Modelo", required: true, maxLength: 255 },
  {
    key: "serial_number",
    label: "Número de Serie",
    required: true,
    maxLength: 255,
  },
  { key: "category", label: "Categoría", required: true, maxLength: 100 },
  { key: "unit", label: "Unidad", required: true, maxLength: 50 },
  { key: "resolution", label: "Resolución", type: "number", required: true },
  { key: "range_min", label: "Rango mínimo", type: "number" },
  { key: "range_max", label: "Rango máximo", type: "number" },
];

const STANDARD_SELECTOR_FIELDS: EntityField[] = [
  {
    key: "internal_code",
    label: "Código Interno",
    required: true,
    createOnly: true,
    maxLength: 100,
  },
  { key: "name", label: "Nombre del Patrón", required: true, maxLength: 255 },
  { key: "brand", label: "Marca / Fabricante", required: true, maxLength: 255 },
  { key: "model", label: "Modelo", required: true, maxLength: 255 },
  {
    key: "serial_number",
    label: "Número de Serie",
    required: true,
    maxLength: 255,
  },
  { key: "category", label: "Categoría", required: true, maxLength: 100 },
  { key: "unit", label: "Unidad de Medida", required: true, maxLength: 50 },
  { key: "resolution", label: "Resolución", type: "number", required: true },
  {
    key: "uncertainty_u",
    label: "Incertidumbre U",
    type: "number",
    required: true,
  },
  { key: "k_factor", label: "Factor k", type: "number", required: true },
  { key: "is_certified", label: "Patrón certificado", type: "checkbox" },
  {
    key: "certificate_number",
    label: "N° de Certificado",
    requiredWhen: (form) => form.is_certified === "true",
  },
  {
    key: "calibration_date",
    label: "Fecha de Calibración",
    type: "date",
    requiredWhen: (form) => form.is_certified === "true",
  },
  {
    key: "expiry_date",
    label: "Fecha de Vencimiento",
    type: "date",
    requiredWhen: (form) => form.is_certified === "true",
  },
  {
    key: "calibrated_by_lab",
    label: "Laboratorio Calibrador",
    requiredWhen: (form) => form.is_certified === "true",
  },
  {
    key: "oiml_class",
    label: "Clase OIML",
    type: "select",
    options: ["E1", "E2", "F1", "F2", "M1", "M2", "M3"].map((value) => ({
      value,
      label: value,
    })),
  },
];

/**
 * Reconstructs the form's GridData map from a server raw_payload.
 * Reverses buildPayload() so recovered sessions show their saved measurements.
 */
function rebuildGridData(
  rawPayload: RawPayload,
  grids: GridSchema[],
): Record<string, GridData> {
  const result: Record<string, GridData> = {};
  for (const grid of grids) {
    const rows = rawPayload[grid.id];
    if (!Array.isArray(rows)) continue;
    if (rows.length === 0) continue;
    const gridData: GridData = {};
    const indicesMap = rawPayload.__grid_row_indices as
      Record<string, number[]> | undefined;
    const originalIndices = Array.isArray(indicesMap?.[grid.id])
      ? indicesMap[grid.id]
      : null;

    rows.forEach((row: unknown, i: number) => {
      if (!row || typeof row !== "object") return;
      const r = row as RawPayloadRow;
      const rowData: Record<string, string> = {};
      for (const col of grid.columns) {
        if (col.computed) continue;
        const val = r[col.key];
        if (val === undefined || val === null) continue;
        if (col.type === "number_array" && Array.isArray(val)) {
          if (
            val.length > 0 &&
            typeof val[0] === "object" &&
            val[0] !== null &&
            "reading" in (val[0] as Record<string, unknown>)
          ) {
            rowData[col.key] = (val as Array<{ reading?: number | string }>)
              .map((v) => String(v.reading ?? ""))
              .join(", ");
          } else {
            rowData[col.key] = val.map((v) => String(v)).join(", ");
          }
        } else if (typeof val === "number") {
          rowData[col.key] = String(val);
        } else if (typeof val === "string") {
          rowData[col.key] = val;
        } else {
          rowData[col.key] = String(val);
        }
      }
      if (Object.keys(rowData).length > 0) {
        const idx =
          originalIndices && Number.isInteger(originalIndices[i])
            ? originalIndices[i]
            : i;
        gridData[idx] = rowData;
      } else {
        // If payload has the row but we couldn't map columns, still keep a marker row
        // so at least the count is visible? No, better skip. But try to salvage readings.
        const fallbackKeys = Object.keys(r).filter(
          (k) => !k.startsWith("_") && k !== "position",
        );
        for (const fk of fallbackKeys) {
          const fv = (r as Record<string, unknown>)[fk];
          if (Array.isArray(fv)) {
            if (
              fv.length > 0 &&
              typeof fv[0] === "object" &&
              fv[0] !== null &&
              "reading" in (fv[0] as Record<string, unknown>)
            ) {
              rowData[fk] = (fv as Array<{ reading?: number | string }>)
                .map((v) => String(v.reading ?? ""))
                .join(", ");
            } else {
              rowData[fk] = fv.map((v) => String(v)).join(", ");
            }
          } else if (typeof fv === "number" || typeof fv === "string") {
            rowData[fk] = String(fv);
          }
        }
        if (Object.keys(rowData).length > 0) {
          const idx =
            originalIndices && Number.isInteger(originalIndices[i])
              ? originalIndices[i]
              : i;
          gridData[idx] = rowData;
        }
      }
    });
    if (Object.keys(gridData).length > 0) result[grid.id] = gridData;
  }
  return result;
}

/**
 * Recovers serial readings that are present in `serial_traceability` but missing
 * from the saved torque grid (e.g. a draft whose autosave lost the readings).
 * The traceability log is the audit source of truth, so it is used to fill any
 * point whose stored readings are empty/incomplete.
 */
function mergeSerialTraceIntoGridData(
  recovered: Record<string, GridData>,
  rawPayload: RawPayload,
  grids: GridSchema[],
): Record<string, GridData> {
  const trace = (rawPayload as { serial_traceability?: unknown })
    .serial_traceability;
  if (!Array.isArray(trace) || trace.length === 0) return recovered;

  const torqueGrid = grids.find((g) => g.id === "grid_torque_matrix");
  if (!torqueGrid) return recovered;

  const readingKey =
    torqueGrid.columns.find((c) => c.type === "number_array")?.key ??
    "readings";
  const gridId = torqueGrid.id;
  const gridData: GridData = { ...(recovered[gridId] ?? {}) };

  const byPoint = new Map<number, SerialTraceabilityEntry[]>();
  for (const raw of trace) {
    const entry = raw as SerialTraceabilityEntry;
    if (!entry || entry.status !== "accepted") continue;
    const pointIndex = Number(entry.point_index);
    if (!Number.isInteger(pointIndex) || pointIndex < 0) continue;
    const bucket = byPoint.get(pointIndex) ?? [];
    bucket.push(entry);
    byPoint.set(pointIndex, bucket);
  }

  for (const [pointIndex, entries] of byPoint) {
    entries.sort((a, b) =>
      String(a.timestamp ?? "").localeCompare(String(b.timestamp ?? "")),
    );

    // Nominal associated with the dominant trace group (avoids mixing stale
    // readings taken at a different nominal on the same point index).
    const nominalCounts = new Map<string, number>();
    for (const e of entries) {
      const nominalValue = (e as { nominal_value?: string | number | null })
        .nominal_value;
      if (nominalValue === undefined || nominalValue === null) continue;
      const n = String(nominalValue);
      nominalCounts.set(n, (nominalCounts.get(n) ?? 0) + 1);
    }
    let dominantNominal = "";
    let bestCount = 0;
    for (const [n, c] of nominalCounts) {
      if (c > bestCount) {
        bestCount = c;
        dominantNominal = n;
      }
    }

    const groupEntries = dominantNominal
      ? entries.filter(
          (e) =>
            String(
              (e as { nominal_value?: string | number | null }).nominal_value ??
                "",
            ) === dominantNominal,
        )
      : entries;

    const values = groupEntries
      .map((e) => e.converted_value ?? e.measured_value)
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v))
      .map((v) => String(v));
    if (values.length === 0) continue;

    const row: Record<string, string> = { ...(gridData[pointIndex] ?? {}) };
    const existingCount = String(row[readingKey] ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s !== "" && !Number.isNaN(Number(s))).length;
    if (existingCount >= values.length) continue; // already fully stored

    const existingNominal = parseFloat(row["nominal_value"] ?? "");
    if (
      !(Number.isFinite(existingNominal) && existingNominal > 0) &&
      dominantNominal
    ) {
      row["nominal_value"] = dominantNominal;
    }
    row[readingKey] = values.join(", ");
    gridData[pointIndex] = row;
  }

  return { ...recovered, [gridId]: gridData };
}

export default function NewCalibrationPage() {
  const router = useRouter();
  const queryClient = useQueryClient();

  // ─── Data from API (via Tanstack Query) ───
  const { data: instruments = [], isLoading: loadingInstruments } = useQuery<
    Instrument[]
  >({
    queryKey: ["instruments"],
    queryFn: () => api.get("/instruments").then((res) => res.data.data || []),
  });

  const { data: standards = [], isLoading: loadingStandards } = useQuery<
    Standard[]
  >({
    queryKey: ["standards"],
    queryFn: () => api.get("/standards").then((res) => res.data.data || []),
  });

  const { data: schemas = [], isLoading: loadingSchemas } = useQuery({
    queryKey: ["calibrationSchemas"],
    queryFn: () =>
      api.get("/calibration/schemas").then((res) => res.data.schemas || []),
  });

  const { data: clients = [] } = useQuery<Client[]>({
    queryKey: ["clients"],
    queryFn: () => api.get("/clients").then((res) => res.data.data || []),
  });

  const { data: calibrationLocations = [] } = useQuery<CalibrationLocation[]>({
    queryKey: ["calibrationLocations"],
    queryFn: () =>
      api.get("/calibration-locations").then((res) => res.data.data || []),
  });

  const { data: calibrationMethods = [] } = useQuery<CalibrationMethod[]>({
    queryKey: ["calibrationMethods"],
    queryFn: async () => {
      const res = await api.get("/calibration-methods");
      const payload = res.data?.data ?? res.data;
      return Array.isArray(payload) ? payload : [];
    },
    staleTime: 0,
  });

  const loading = loadingInstruments || loadingStandards || loadingSchemas;

  // ─── Selections ───
  const searchParams = useSearchParams();
  const [selectedInstrument, setSelectedInstrument] = useState(
    searchParams.get("instrument_id") || "",
  );
  const [selectedStandard, setSelectedStandard] = useState("");
  // M-LAB-01 (Termohigrómetro) requiere un segundo patrón independiente para HR
  const [selectedStandard2, setSelectedStandard2] = useState("");

  // ── Torque units (ISO/IEC 17025 §6.5) ──
  // readingUnit: unidad en la que el técnico lee el display del transductor.
  // reportUnit:  unidad en la que el certificado informa los resultados.
  const [readingUnit, setReadingUnit] = useState("");
  const [reportUnit, setReportUnit] = useState("");

  // ── Cliente / Lugar de Calibración (certificado ISO 7.8.2.e) ──
  // El N° de OT ya no se ingresa aquí: el backend lo asigna automáticamente al crear la sesión.
  const [selectedClient, setSelectedClient] = useState("");
  const [selectedLocation, setSelectedLocation] = useState("");
  const [selectedMethod, setSelectedMethod] = useState("");
  const [receptionDate, setReceptionDate] = useState("");
  const [tempFinal, setTempFinal] = useState("");
  const [showClientSelector, setShowClientSelector] = useState(false);
  const [showLocationSelector, setShowLocationSelector] = useState(false);
  const [showMethodSelector, setShowMethodSelector] = useState(false);
  const [showInstrumentSelector, setShowInstrumentSelector] = useState(false);
  const [showStandardSelector, setShowStandardSelector] = useState(false);
  const [showHumidityStandardSelector, setShowHumidityStandardSelector] =
    useState(false);

  const handleClientCreated = async (created: Client) => {
    await queryClient.invalidateQueries({ queryKey: ["clients"] });
    setSelectedClient(String(created.id));
  };

  const handleLocationCreated = async (created: CalibrationLocation) => {
    await queryClient.invalidateQueries({ queryKey: ["calibrationLocations"] });
    setSelectedLocation(String(created.id));
  };

  const handleClientUpdated = async () => {
    await queryClient.invalidateQueries({ queryKey: ["clients"] });
  };

  const handleLocationUpdated = async () => {
    await queryClient.invalidateQueries({ queryKey: ["calibrationLocations"] });
  };

  const handleMethodUpdated = async () => {
    await queryClient.invalidateQueries({ queryKey: ["calibrationMethods"] });
  };

  const handleInstrumentCreated = async (created: Instrument) => {
    await queryClient.invalidateQueries({ queryKey: ["instruments"] });
    setSelectedInstrument(String(created.id));
    setBudgetResult(null);
  };

  const handleInstrumentUpdated = async () => {
    await queryClient.invalidateQueries({ queryKey: ["instruments"] });
  };

  const handleStandardCreated = async (created: Standard) => {
    await queryClient.invalidateQueries({ queryKey: ["standards"] });
    setSelectedStandard(String(created.id));
  };

  const handleStandardUpdated = async () => {
    await queryClient.invalidateQueries({ queryKey: ["standards"] });
  };

  const handleHumidityStandardCreated = async (created: Standard) => {
    await queryClient.invalidateQueries({ queryKey: ["standards"] });
    setSelectedStandard2(String(created.id));
  };

  const handleMethodCreated = async (created: CalibrationMethod) => {
    await queryClient.invalidateQueries({ queryKey: ["calibrationMethods"] });
    setSelectedMethod(String(created.id));
  };

  // ── Environmental / Metadata ──
  const [environmentalData, setEnvironmentalData] = useState<
    Record<string, string>
  >({});
  // Origen declarado de la pendiente (b) del patrón seleccionado — solo para
  // mostrar el badge de procedencia junto al campo readonly; no se envía
  // como metadata (el backend ya lo lee del snapshot del propio patrón).
  const [standardSlopeSource, setStandardSlopeSource] = useState<
    "certificate" | "grade_table" | "manual_estimate" | null
  >(null);
  // ── Certificate dates (static fields — not driven by schema) ──
  const [calibrationDate, setCalibrationDate] = useState(
    () => new Date().toISOString().split("T")[0],
  );
  const [nextCalibrationDate, setNextCalibrationDate] = useState("");

  // Minimum allowed next calibration date: 3 months after the calibration date
  const minNextCalibrationDate = (() => {
    const d = new Date(calibrationDate);
    d.setMonth(d.getMonth() + 3);
    return d.toISOString().split("T")[0];
  })();
  const nextCalibrationMonths = nextCalibrationDate
    ? Math.round(
        (new Date(nextCalibrationDate).getTime() -
          new Date(calibrationDate).getTime()) /
          (1000 * 60 * 60 * 24 * 30.44),
      )
    : null;
  const nextCalibrationTooSoon =
    !!nextCalibrationDate && nextCalibrationDate < minNextCalibrationDate;
  const [technicianObservation, setTechnicianObservation] = useState("");
  const [tempUncertainty, setTempUncertainty] = useState("1.0"); // ±°C

  // ─── Grid data storage: gridId → { rowIdx → { colKey → value } } ───
  const [gridDataMap, setGridDataMap] = useState<Record<string, GridData>>({});

  // ─── Grids marked "No aplica" (ej. el vernier no tiene esa función, o no
  // se calibró en esta sesión) — se excluyen de la validación y se declaran
  // explícitamente en el payload en vez de omitirse en silencio ───
  const [notApplicableGrids, setNotApplicableGrids] = useState<Set<string>>(
    new Set(),
  );
  const toggleNotApplicable = useCallback((gridId: string) => {
    setNotApplicableGrids((prev) => {
      const next = new Set(prev);
      if (next.has(gridId)) next.delete(gridId);
      else next.add(gridId);
      return next;
    });
  }, []);

  // ─── Submission state ───
  const [submitting, setSubmitting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [budgetResult, setBudgetResult] = useState<BudgetPreview | null>(null);
  const [validationErrors, setValidationErrors] = useState<
    Record<string, Set<string>>
  >({});

  // ─── Draft session state ───
  const [activeSessionId, setActiveSessionId] = useState<number | null>(null);
  const [startingSession, setStartingSession] = useState(false);

  // ─── Serial bridge state (torque comparator) ───
  const [selectedSerialCell, setSelectedSerialCell] = useState<{
    pointIndex: number;
    repIndex: number;
  } | null>(null);
  // Refs sincrónicos: dos lecturas que lleguen en el mismo tick no deben
  // sobrescribir la misma celda antes de que React confirme el render.
  const selectedSerialCellRef = useRef(selectedSerialCell);
  const updateSelectedSerialCell = useCallback(
    (cell: typeof selectedSerialCell) => {
      selectedSerialCellRef.current = cell;
      setSelectedSerialCell(cell);
    },
    [],
  );
  const [serialTraceability, setSerialTraceability] = useState<
    SerialTraceabilityEntry[]
  >([]);
  const [serialUnassociatedWarning, setSerialUnassociatedWarning] = useState<
    string | null
  >(null);
  // Confirmaciones explícitas del operador para lecturas dudosas.
  const [acceptProvisional, setAcceptProvisional] = useState(false);
  const [replaceOccupied, setReplaceOccupied] = useState(false);
  const gridDataMapRef = useRef(gridDataMap);
  useEffect(() => {
    gridDataMapRef.current = gridDataMap;
  }, [gridDataMap]);
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [autoSaving, setAutoSaving] = useState(false);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // When true, the next selectedInstrument change came from draft recovery — skip the reset effect
  const skipNextResetRef = useRef(false);
  // Holds raw_payload from a recovered session; consumed once grids load so we can rebuild gridDataMap
  const recoveryRawPayloadRef = useRef<RawPayload | null>(null);
  const [gridRecoveryTrigger, setGridRecoveryTrigger] = useState(0);
  // Tracks the last selectedInstrument value the reset effect has processed. Survives React
  // StrictMode's double-mount in dev (which would otherwise consume a one-shot "initial mount"
  // flag and trigger the reset before the recovery API responds).
  const lastSeenInstrumentRef = useRef<string | null>(null);
  // Guards against StrictMode double-running the recovery effect (would cause duplicate
  // API calls, duplicate toasts and racing state writes).
  const hasRunRecoveryRef = useRef(false);
  // True while a draft is being restored from the server — blocks autosave from firing
  // before gridDataMap is populated (otherwise an empty payload would overwrite the saved data).
  const isRecoveringRef = useRef(false);

  // Restore active draft from localStorage on page load (must be declared before the reset effect).
  // Verifies via API that the session is still a mutable draft and within the 12-hour resumption window.
  // The API is the authoritative source — localStorage only stores the sessionId pointer.
  useEffect(() => {
    // StrictMode runs effects twice in dev — guard so the API is only called once
    if (hasRunRecoveryRef.current) return;
    hasRunRecoveryRef.current = true;

    const stored = localStorage.getItem(DRAFT_KEY);
    if (!stored) return;

    let sessionId: number | null = null;
    let storedCreatedAt: string | undefined;

    try {
      const parsed = JSON.parse(stored);
      sessionId = parsed.sessionId ?? null;
      storedCreatedAt = parsed.createdAt;
    } catch {
      localStorage.removeItem(DRAFT_KEY);
      return;
    }

    if (!sessionId) {
      localStorage.removeItem(DRAFT_KEY);
      return;
    }

    const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;

    // Quick pre-check: if the stored timestamp is already expired, skip the API call
    if (
      storedCreatedAt &&
      Date.now() - new Date(storedCreatedAt).getTime() > TWELVE_HOURS_MS
    ) {
      localStorage.removeItem(DRAFT_KEY);
      toast.error(
        `El borrador de la sesión #${sessionId} expiró (más de 12 horas). Inicia una nueva calibración.`,
        { duration: 6000 },
      );
      return;
    }

    // Show immediate visual feedback while the API call is in flight
    const recoveryToastId = toast.loading(
      `Restaurando borrador — Sesión #${sessionId}…`,
    );
    isRecoveringRef.current = true;

    // Verify via API: session must exist, be mutable, and within the 12-hour window
    api
      .get(`/calibration/sessions/${sessionId}`)
      .then((res) => {
        // GET /sessions/{id} returns the CalibrationSessionResource at the
        // top level (no `session` wrapper) — same shape the review page uses.
        const session = res.data;

        // Session must still be editable
        if (!session || !["draft", "rejected"].includes(session.status)) {
          localStorage.removeItem(DRAFT_KEY);
          toast.dismiss(recoveryToastId);
          isRecoveringRef.current = false;
          const statusLabel =
            session?.status === "approved"
              ? "ya fue aprobada"
              : session?.status === "pending_review"
                ? "está en revisión"
                : "no está disponible";
          toast.error(
            `La sesión #${sessionId} ${statusLabel}. No se puede reanudar.`,
            { duration: 6000 },
          );
          return;
        }

        // The API is the source of truth for instrument_id — not localStorage
        const apiInstrumentId = session.instrument_id ?? session.instrument?.id;
        if (!apiInstrumentId) {
          localStorage.removeItem(DRAFT_KEY);
          toast.dismiss(recoveryToastId);
          isRecoveringRef.current = false;
          toast.error(
            `No se pudo recuperar el instrumento del borrador #${sessionId}.`,
            { duration: 6000 },
          );
          return;
        }

        // Use authoritative server timestamp to enforce the 12-hour limit
        const serverAge = session.created_at
          ? Date.now() - new Date(session.created_at).getTime()
          : 0;

        if (serverAge > TWELVE_HOURS_MS) {
          localStorage.removeItem(DRAFT_KEY);
          toast.dismiss(recoveryToastId);
          isRecoveringRef.current = false;
          toast.error(
            `El borrador de la sesión #${sessionId} expiró (más de 12 horas). Inicia una nueva calibración.`,
            { duration: 6000 },
          );
          return;
        }

        // Build environmental data: prefer raw_payload.metadata, fall back to session ambient fields.
        // Normalize all values to string since environmentalData is Record<string, string>.
        const rawMeta = session.raw_payload?.metadata ?? {};
        const meta: Record<string, string> = {};
        for (const [k, v] of Object.entries(rawMeta)) {
          if (v !== undefined && v !== null) meta[k] = String(v);
        }
        if (!meta.air_temperature && session.ambient_temperature != null)
          meta.air_temperature = String(session.ambient_temperature);
        if (!meta.humidity && session.ambient_humidity != null)
          meta.humidity = String(session.ambient_humidity);
        if (!meta.ambient_pressure && session.ambient_pressure != null)
          meta.ambient_pressure = String(session.ambient_pressure);

        const stds: Array<{ id?: number }> = session.standards ?? [];

        // Count how many grid rows have data so the user knows the tables were restored
        const rawPayload: RawPayload | null =
          session.raw_payload && typeof session.raw_payload === "object"
            ? (session.raw_payload as RawPayload)
            : null;
        let restoredRowCount = 0;
        if (rawPayload) {
          for (const key in rawPayload) {
            if (key === "metadata" || key === "instrument_resolution") continue;
            const v = rawPayload[key];
            if (Array.isArray(v)) restoredRowCount += v.length;
          }
        }

        // Store raw_payload so grids can be rebuilt once the schema loads
        if (rawPayload) {
          if (process.env.NODE_ENV !== "production") {
            console.debug("[draft recovery] raw_payload", rawPayload);
          }
          recoveryRawPayloadRef.current = rawPayload;
          setGridRecoveryTrigger((t) => t + 1);
        }

        // Valid — set skip flag then apply ALL state in one React 18 batch
        skipNextResetRef.current = true;
        setActiveSessionId(sessionId!);
        setSelectedInstrument(String(apiInstrumentId));
        setSelectedStandard(stds[0]?.id ? String(stds[0].id) : "");
        setSelectedStandard2(stds[1]?.id ? String(stds[1].id) : "");
        setSelectedClient(session.client_id ? String(session.client_id) : "");
        setSelectedLocation(
          session.calibration_location_id
            ? String(session.calibration_location_id)
            : "",
        );
        setSelectedMethod(
          session.calibration_method_id
            ? String(session.calibration_method_id)
            : "",
        );
        setReceptionDate(
          session.reception_date
            ? String(session.reception_date).split("T")[0]
            : "",
        );
        setTempFinal(
          session.ambient_temperature_final != null
            ? String(session.ambient_temperature_final)
            : "",
        );
        // Unidades de torque persistidas en el borrador (fallback a las
        // efectivas del backend para sesiones legacy).
        setReadingUnit(
          session.reading_unit ?? session.effective_reading_unit ?? "",
        );
        setReportUnit(
          session.report_unit ?? session.effective_report_unit ?? "",
        );
        setEnvironmentalData(meta);
        setCalibrationDate(
          session.calibration_date
            ? String(session.calibration_date).split("T")[0]
            : new Date().toISOString().split("T")[0],
        );
        setNextCalibrationDate(
          session.next_calibration_date
            ? String(session.next_calibration_date).split("T")[0]
            : "",
        );
        setTechnicianObservation(session.observation ?? "");
        setTempUncertainty(
          String(session.ambient_temperature_uncertainty ?? "1.0"),
        );

        toast.dismiss(recoveryToastId);
        const hoursLeft = Math.floor((TWELVE_HOURS_MS - serverAge) / 3600000);
        const rowMsg =
          restoredRowCount > 0
            ? ` con ${restoredRowCount} medicion${restoredRowCount === 1 ? "" : "es"} restaurada${restoredRowCount === 1 ? "" : "s"}`
            : "";
        toast.success(
          `Borrador recuperado — Sesión #${sessionId}${rowMsg} (${hoursLeft}h restantes)`,
          { duration: 5500 },
        );
        // If there is no rawPayload to rebuild into grids, release autosave immediately;
        // otherwise the grid-recovery effect will release it once grids are populated.
        if (!rawPayload) {
          isRecoveringRef.current = false;
        }
      })
      .catch(() => {
        // Session not found or network error — discard the stale reference
        localStorage.removeItem(DRAFT_KEY);
        toast.dismiss(recoveryToastId);
        isRecoveringRef.current = false;
        toast.error(
          `No se pudo restaurar el borrador #${sessionId}. Verifica tu conexión.`,
          { duration: 5000 },
        );
      });
  }, []);

  // Reset form whenever the user CHANGES the selected instrument. Uses a "last seen" ref
  // instead of a one-shot "is initial mount" flag, so StrictMode's double-mount in dev
  // doesn't accidentally trigger the reset before the recovery API responds.
  useEffect(() => {
    // First time we see this effect run: just record the initial value, don't reset
    if (lastSeenInstrumentRef.current === null) {
      lastSeenInstrumentRef.current = selectedInstrument;
      return;
    }
    // StrictMode replay (or any re-run with the same value): skip
    if (lastSeenInstrumentRef.current === selectedInstrument) return;
    // The instrument actually changed — record the new value
    lastSeenInstrumentRef.current = selectedInstrument;
    // Draft recovery is applying state directly — don't clobber it
    if (skipNextResetRef.current) {
      skipNextResetRef.current = false;
      return;
    }
    // Real user-driven change: clear everything tied to the previous instrument
    setBudgetResult(null);
    setGridDataMap({});
    setEnvironmentalData({});
    setNextCalibrationDate("");
    setTempUncertainty("1.0");
    setCalibrationDate(new Date().toISOString().split("T")[0]);
    setValidationErrors({});
    setSelectedStandard2("");
    setReadingUnit("");
    setReportUnit("");
    setActiveSessionId(null);
    setLastSavedAt(null);
    updateSelectedSerialCell(null);
    setSerialTraceability([]);
    setSerialUnassociatedWarning(null);
    localStorage.removeItem(DRAFT_KEY);
  }, [selectedInstrument, updateSelectedSerialCell]);

  // Derived selections needed for queries
  const selectedInst = instruments.find(
    (i: Instrument) => String(i.id) === selectedInstrument,
  );
  const baseSchemaCode =
    selectedInst && schemas.length > 0
      ? schemas.find((s: { category?: string; code?: string }) =>
          isSameCategory(s.category, selectedInst.category),
        )?.code
      : null;

  // True once the instrument is chosen but no active procedure schema matches
  // its category — used to surface a visible warning instead of silently
  // hiding the rest of the flow.
  const noSchemaForCategory = Boolean(
    selectedInst && schemas.length > 0 && !baseSchemaCode,
  );

  // ─── Load full schema when instrument changes ───
  // staleTime: 0 → always fetches fresh schema (avoids stale cache after reseeds)
  const {
    data: matchedSchema = null,
    isFetching: loadingSchema,
    isError: schemaLoadError,
  } = useQuery<ProcedureSchema | null>({
    queryKey: ["schema", baseSchemaCode],
    queryFn: () =>
      api
        .get(`/calibration/schemas/${baseSchemaCode}`)
        .then((res) => res.data.schema),
    enabled: !!baseSchemaCode,
    staleTime: 0, // always re-fetch on mount to pick up schema changes
    gcTime: 0, // don't keep stale data in memory
  });

  // ─── Derived ───
  const selectedStd = standards.find(
    (s: Standard) => String(s.id) === selectedStandard,
  );
  const grids: GridSchema[] = useMemo(
    () => matchedSchema?.ui_schema?.grids || [],
    [matchedSchema?.ui_schema?.grids],
  );
  const procedureCode = matchedSchema?.code || "";
  const isStrategyImplemented = IMPLEMENTED_STRATEGIES.includes(procedureCode);

  // ── Torque units: derived state ──────────────────────────────────────────
  const isTorque = isSameCategory(selectedInst?.category, "torque");
  const activeReadingUnit = tryParseTorqueUnit(readingUnit);

  // Grid override for rendering only: torque column headers show the active
  // reading unit (the transducer display unit). The schema itself is untouched
  // and `buildPayload()` keeps using `grids` — the payload shape is unit-free.
  const displayGrids: GridSchema[] =
    isTorque && activeReadingUnit
      ? grids.map((grid) => ({
          ...grid,
          columns: grid.columns.map((col) =>
            col.unit && tryParseTorqueUnit(col.unit)
              ? { ...col, unit: activeReadingUnit }
              : col,
          ),
        }))
      : grids;

  // Reading-unit switch with data conversion: the entered grid values
  // (nominal points and readings) are physical values expressed in the old
  // display unit, so they are converted to the new one — exactly what the
  // transducer would show after switching its display unit. 6 decimals keeps
  // the round trip lossless at metrological resolutions.
  const handleReadingUnitChange = useCallback(
    (newUnit: string) => {
      const from = tryParseTorqueUnit(readingUnit);
      const to = tryParseTorqueUnit(newUnit);
      setReadingUnit(newUnit);
      if (!from || !to || from === to) return;

      const convertNumber = (raw: string): string => {
        const n = parseFloat(raw);
        return Number.isFinite(n)
          ? String(parseFloat(convertTorque(n, from, to).toFixed(6)))
          : raw;
      };

      setGridDataMap((prev) => {
        const next: Record<string, GridData> = {};
        for (const [gridId, gridData] of Object.entries(prev)) {
          const convertedGrid: GridData = {};
          for (const [rowIdx, row] of Object.entries(gridData)) {
            const newRow: Record<string, string> = {};
            for (const [key, val] of Object.entries(row)) {
              if (!val) {
                newRow[key] = val;
              } else if (key === "nominal_value") {
                newRow[key] = convertNumber(val);
              } else if (key === "readings" || key === "reading") {
                newRow[key] = val
                  .split(",")
                  .map((s) => convertNumber(s.trim()))
                  .join(",");
              } else {
                newRow[key] = val;
              }
            }
            convertedGrid[Number(rowIdx)] = newRow;
          }
          next[gridId] = convertedGrid;
        }
        return next;
      });
    },
    [readingUnit, setReadingUnit, setGridDataMap],
  );

  // Filter standards by selected instrument's category
  const filteredStandards: Standard[] = selectedInst
    ? standards.filter((s: Standard) =>
        isSameCategory(s.category, selectedInst.category),
      )
    : standards;

  // Standards for humidity (second slot, M-LAB-01 only)
  const humidityStandards: Standard[] = standards.filter((s: Standard) =>
    isSameCategory(s.category, "humedad"),
  );

  // Auto-preselect factory_standard when instrument changes (skipped when selection already valid)
  useEffect(() => {
    if (!selectedInst) return;

    // If there is already a valid selection (e.g. recovered from draft), keep it
    if (selectedStandard) {
      const stillValid = filteredStandards.some(
        (s) =>
          String(s.id) === selectedStandard &&
          (s.is_usable_in_calibration ?? true),
      );
      if (stillValid) return;
    }

    if (filteredStandards.length === 0) {
      setSelectedStandard("");
      return;
    }

    // 1. Try to match factory_standard_id registered on the instrument
    // (solo si está certificado y vigente — no preseleccionar un patrón que
    // el usuario no podrá usar, ISO/IEC 17025 6.4.8/6.4.9)
    if (selectedInst.factory_standard_id) {
      const factoryMatch = filteredStandards.find(
        (s) =>
          s.id === selectedInst.factory_standard_id &&
          (s.is_usable_in_calibration ?? true),
      );
      if (factoryMatch) {
        setSelectedStandard(String(factoryMatch.id));
        return;
      }
    }
    // 2. Clear selection — instrument has no factory standard affiliated
    setSelectedStandard("");
  }, [selectedInstrument, filteredStandards]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-preselect humidity standard (selectedStandard2) for M-LAB-01
  useEffect(() => {
    if (!selectedInst || procedureCode !== "M-LAB-01") return;

    if (selectedStandard2) {
      const stillValid = humidityStandards.some(
        (s) => String(s.id) === selectedStandard2,
      );
      if (stillValid) return;
    }

    const affiliatedId = Number(
      selectedInst.metadata?.factory_standard_humidity_id,
    );
    if (affiliatedId) {
      const match = humidityStandards.find((s) => s.id === affiliatedId);
      if (match) {
        setSelectedStandard2(String(match.id));
        return;
      }
    }
    setSelectedStandard2("");
  }, [selectedInstrument, procedureCode, humidityStandards]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Auto-preload metadata fields from instrument + standard in DB ──────────
  // Runs whenever the instrument and/or standard are resolved
  // (selectedInst/selectedStd change). Only fills fields still empty — does
  // NOT overwrite user edits.
  useEffect(() => {
    if (!selectedInst) return;

    // ── Torque unit defaults ───────────────────────────────────────────────
    // Reading = unidad del patrón/transductor seleccionado (el técnico lee su
    // display) si es una unidad de torque válida; si no, la del instrumento.
    // Report = unidad nativa del instrumento (lo que espera el cliente).
    // Solo rellena valores vacíos: nunca pisa una elección explícita del
    // usuario ni las unidades restauradas de un borrador.
    if (isSameCategory(selectedInst.category, "torque")) {
      const instrumentUnit = tryParseTorqueUnit(selectedInst.unit) ?? "N·m";
      const standardUnit = tryParseTorqueUnit(selectedStd?.unit);
      setReadingUnit((prev) => prev || standardUnit || instrumentUnit);
      setReportUnit((prev) => prev || instrumentUnit);
    }

    if (!selectedStd) return;

    setStandardSlopeSource(selectedStd.uncertainty_slope_source ?? null);

    setEnvironmentalData((prev) => {
      const next = { ...prev };

      // ── From INSTRUMENT ──────────────────────────────────────────────────────
      if (!next.instrument_range_mm && selectedInst.range_max != null)
        next.instrument_range_mm = String(selectedInst.range_max);

      // ── From STANDARD (bloque patrón / reference) ────────────────────────────
      // U base (término 'a' de U = a + b×L, µm)
      if (!next.standard_u_base_um && selectedStd.uncertainty_u != null)
        next.standard_u_base_um = String(selectedStd.uncertainty_u);

      // k del patrón (k=2 para normal, según certificado)
      if (!next.thermometer_k && selectedStd.k_factor != null)
        next.thermometer_k = String(selectedStd.k_factor);

      // Pendiente (b en U=a+b×L, µm/mm)
      if (!next.standard_u_slope && selectedStd.uncertainty_slope != null)
        next.standard_u_slope = String(selectedStd.uncertainty_slope);

      // Deriva del bloque patrón (µm/año desde historial)
      if (
        !next.standard_drift_um &&
        selectedStd.drift_rate_per_year != null &&
        selectedStd.drift_rate_per_year > 0
      )
        next.standard_drift_um = String(selectedStd.drift_rate_per_year);

      // ── Defaults ambientales ─────────────────────────────────────────────────
      if (!next.air_temperature) next.air_temperature = "20";
      if (!next.humidity) next.humidity = "50";
      if (!next.thermometer_uncertainty_u)
        next.thermometer_uncertainty_u = "1.0";
      if (!next.delta_alpha) next.delta_alpha = String(0.82e-6);

      return next;
    });

    setTempUncertainty((prev) => prev || "1.0");
  }, [selectedInst, selectedStd]);

  // ── Auto-preload metadata fields from the Procedure Schema defaults ────────
  useEffect(() => {
    if (
      !matchedSchema?.ui_schema?.metadata_requirements ||
      isRecoveringRef.current
    )
      return;

    setEnvironmentalData((prev) => {
      const next = { ...prev };
      let changed = false;
      matchedSchema.ui_schema.metadata_requirements.forEach((req) => {
        // If the field is empty and has a default in the schema, fill it.
        // We convert to string as environmentalData is Record<string, string>.
        if (
          !next[req.field] &&
          req.default !== undefined &&
          req.default !== null
        ) {
          next[req.field] = String(req.default);
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [matchedSchema]);

  // ─── Rebuild gridDataMap from server raw_payload once the procedure schema has loaded ───
  // Fires when schema grids become available (after instrument is selected) OR when
  // the recovery API call returns raw_payload (whichever arrives last).
  useEffect(() => {
    if (!recoveryRawPayloadRef.current || grids.length === 0) return;
    const rawPayload = recoveryRawPayloadRef.current;
    recoveryRawPayloadRef.current = null; // consume — only rebuild once
    const recovered = mergeSerialTraceIntoGridData(
      rebuildGridData(rawPayload, grids),
      rawPayload,
      grids,
    );
    if (process.env.NODE_ENV !== "production") {
      console.debug("[draft recovery] rebuilt gridDataMap", recovered);
    }
    // Replace completely to avoid mixing with stale/empty state
    setGridDataMap(recovered);

    const notApplicable = rawPayload.not_applicable_functions;
    if (Array.isArray(notApplicable) && notApplicable.length > 0) {
      setNotApplicableGrids(new Set(notApplicable.map((f) => `grid_${f}`)));
    } else {
      setNotApplicableGrids(new Set());
    }

    const restoredTrace = (rawPayload as { serial_traceability?: unknown })
      .serial_traceability;
    if (Array.isArray(restoredTrace)) {
      setSerialTraceability(
        (restoredTrace as SerialTraceabilityEntry[]).map((entry) => ({
          ...entry,
          status: entry.status ?? "accepted",
          reason: entry.reason ?? null,
          converted_value: entry.converted_value ?? null,
        })),
      );
    } else {
      setSerialTraceability([]);
    }

    // Grids have been populated from the server raw_payload; safe to re-enable autosave.
    setTimeout(() => {
      isRecoveringRef.current = false;
    }, 100);
  }, [gridRecoveryTrigger, grids]);

  // ─── Grid data handler ───
  const handleGridChange = useCallback((gridId: string, data: GridData) => {
    setGridDataMap((prev) => {
      const next = { ...prev, [gridId]: data };
      gridDataMapRef.current = next;
      return next;
    });
  }, []);

  // ─── Serial bridge measurement handler (torque only) ───
  const torqueGrid = useMemo(
    () =>
      displayGrids.find((g) => g.id === "grid_torque_matrix") ??
      displayGrids[0] ??
      null,
    [displayGrids],
  );

  const handleSerialMeasurement = useCallback(
    (measurement: SerialMeasurement) => {
      if (!isTorque || !activeSessionId || budgetResult) {
        const msg = `Lectura ${measurement.measured_value} ${measurement.unit} recibida, pero no hay una sesión activa editable para asociarla.`;
        setSerialUnassociatedWarning(msg);
        toast.error(msg);
        return;
      }

      const traceEntry = (
        status: "accepted" | "rejected",
        reason: string | null,
        pointIndex: number,
        nominalValue: string,
        convertedValue: number | null,
      ): SerialTraceabilityEntry => ({
        reading_id: measurement.reading_id,
        session_id: activeSessionId,
        point_index: pointIndex,
        nominal_value: nominalValue,
        raw_value: measurement.raw_value,
        measured_value: measurement.measured_value,
        converted_value: convertedValue,
        source_unit: measurement.unit,
        target_unit: activeReadingUnit ?? measurement.unit,
        scale_factor: measurement.scale_factor,
        scale_factor_validation_id: measurement.scale_factor_validation_id,
        frame_hex: measurement.frame_hex,
        source: measurement.source,
        timestamp: measurement.timestamp,
        device_id: measurement.device_id,
        profile_id: measurement.profile_id,
        profile_version: measurement.profile_version,
        codec_id: measurement.codec_id,
        status,
        reason,
      });

      const reject = (reason: string, pointIndex = -1, nominalValue = "") => {
        setSerialUnassociatedWarning(reason);
        toast.error(reason);
        setSerialTraceability((prev) => [
          ...prev,
          traceEntry("rejected", reason, pointIndex, nominalValue, null),
        ]);
      };

      const activeCell = selectedSerialCellRef.current;
      if (!activeCell) {
        reject(
          `Lectura ${measurement.measured_value} ${measurement.unit} (raw: ${measurement.raw_value}) descartada: seleccioná una celda o el punto activo antes de pulsar «Imprimir».`,
        );
        return;
      }

      const { pointIndex, repIndex } = activeCell;
      const gridId = torqueGrid?.id ?? "grid_torque_matrix";
      const targetRow = gridDataMapRef.current[gridId]?.[pointIndex];

      if (!targetRow) {
        reject(
          `El punto seleccionado (P${pointIndex + 1}) no existe en la grilla actual.`,
          pointIndex,
        );
        return;
      }

      const maxReps = torqueGrid?.settings?.max_iterations ?? 15;
      if (repIndex >= maxReps) {
        reject(
          `El punto P${pointIndex + 1} alcanzó el máximo de ${maxReps} repeticiones.`,
          pointIndex,
          targetRow.nominal_value || "",
        );
        return;
      }

      const existingReading =
        (targetRow.readings || "").split(",")[repIndex] ?? "";
      const decision = resolveSerialReadingAdapter(measurement).accept({
        measurement,
        readingUnit: activeReadingUnit,
        instrumentUnit: selectedInst?.unit,
        rangeMin: selectedInst?.range_min,
        rangeMax: selectedInst?.range_max,
        emp: selectedInst?.emp,
        nominalValue: targetRow.nominal_value,
        existingReading,
        allowReplace: replaceOccupied,
        acceptProvisional,
      });

      if (!decision.accepted) {
        reject(decision.reason, pointIndex, targetRow.nominal_value || "");
        return;
      }

      const minReps = torqueGrid?.settings?.min_iterations ?? 5;
      const readings = writeReadingAt(
        targetRow.readings,
        repIndex,
        minReps,
        String(decision.value),
      );

      setSerialUnassociatedWarning(null);
      setGridDataMap((prev) => {
        const g = prev[gridId] || {};
        const r = g[pointIndex] || {};
        const next = {
          ...prev,
          [gridId]: {
            ...g,
            [pointIndex]: {
              ...r,
              readings,
            },
          },
        };
        gridDataMapRef.current = next;
        return next;
      });

      setSerialTraceability((prev) => [
        ...prev,
        traceEntry(
          "accepted",
          null,
          pointIndex,
          targetRow.nominal_value || "",
          decision.value,
        ),
      ]);

      const nextRepIndex = repIndex + 1;
      if (nextRepIndex < maxReps) {
        updateSelectedSerialCell({ pointIndex, repIndex: nextRepIndex });
        requestAnimationFrame(() => {
          const nextInput = document.querySelector<HTMLInputElement>(
            `[data-serial-cell="${pointIndex}-${nextRepIndex}"]`,
          );
          if (nextInput && document.activeElement?.tagName === "INPUT") {
            nextInput.focus();
          }
        });
      }
    },
    [
      isTorque,
      activeSessionId,
      budgetResult,
      torqueGrid,
      activeReadingUnit,
      selectedInst,
      replaceOccupied,
      acceptProvisional,
      updateSelectedSerialCell,
    ],
  );

  const serialBridge = useSerialBridge({
    enabled: Boolean(isTorque && activeSessionId && !budgetResult),
    sessionId: activeSessionId,
    onMeasurement: handleSerialMeasurement,
  });

  // ─── Nominal points prefill (torque) ──────────────────────────────────────
  // nominal = nominal_capacity × %/100, expresado en la unidad de lectura.
  // La capacidad nominal es una especificación del instrumento y se declara en
  // su unidad nativa — por eso se convierte instrumento → lectura aquí.
  // Si el operador cambia nominal_capacity en Paso 1, actualiza los nominales
  // que seguían coincidiendo con el cálculo automático anterior (o estaban vacíos).
  const lastAutoCapacityRef = useRef<number | null>(null);
  useEffect(() => {
    if (!isTorque || grids.length === 0) return;
    const capacity = parseFloat(environmentalData.nominal_capacity || "");
    if (!Number.isFinite(capacity) || capacity <= 0) return;
    const from = tryParseTorqueUnit(selectedInst?.unit);
    const to = activeReadingUnit;
    if (!from || !to) return;

    const prevAutoCapacity = lastAutoCapacityRef.current;
    lastAutoCapacityRef.current = capacity;

    setGridDataMap((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const grid of grids) {
        const percentages = grid.rows_config?.percentages;
        if (!percentages?.length) continue;
        const gridData = { ...(next[grid.id] ?? {}) };
        let gridChanged = false;
        percentages.forEach((pct, idx) => {
          const row = { ...(gridData[idx] ?? {}) };
          const existingNominal = parseFloat(row.nominal_value || "");
          const prevAutoNominal =
            prevAutoCapacity !== null
              ? parseFloat(
                  convertTorque(
                    (prevAutoCapacity * pct) / 100,
                    from,
                    to,
                  ).toFixed(6),
                )
              : null;
          const matchesPrevAuto =
            prevAutoNominal !== null &&
            Number.isFinite(existingNominal) &&
            Math.abs(existingNominal - prevAutoNominal) < 1e-5;

          if (
            Number.isFinite(existingNominal) &&
            existingNominal > 0 &&
            !matchesPrevAuto
          ) {
            return;
          }
          const nominal = convertTorque((capacity * pct) / 100, from, to);
          row.nominal_value = String(parseFloat(nominal.toFixed(6)));
          gridData[idx] = row;
          gridChanged = true;
        });
        if (gridChanged) {
          next[grid.id] = gridData;
          changed = true;
        }
      }
      if (changed) gridDataMapRef.current = next;
      return changed ? next : prev;
    });
  }, [
    isTorque,
    grids,
    environmentalData.nominal_capacity,
    selectedInst?.unit,
    activeReadingUnit,
  ]);

  // ─── Build raw payload matching what the backend Strategy expects ───
  const buildPayload = useCallback((): RawPayload => {
    const payload: RawPayload = {};

    // instrument_resolution is required by all backend strategies.
    if (selectedInst) {
      payload.instrument_resolution = selectedInst.resolution;
    }
    // NOTE: standard_uncertainty_u and standard_k_factor are read exclusively from
    // the immutable BD snapshot — they must NOT travel in the payload.

    // Add environmental metadata
    payload.metadata = { ...environmentalData };

    // Add grid data in the format the backend expects
    for (const grid of grids) {
      if (notApplicableGrids.has(grid.id)) {
        payload[grid.id] = [];
        continue;
      }

      const gridData = gridDataMap[grid.id] || {};
      const rows = Object.keys(gridData)
        .map(Number)
        .sort((a, b) => a - b);

      if (grid.type === "single_column_iterations") {
        // Backend expects array of { reading: number }
        payload[grid.id] = rows.map((rIdx) => {
          const row = gridData[rIdx];
          const result: RawPayloadRow = {};
          for (const col of grid.columns) {
            if (col.editable && row[col.key]) {
              result[col.key] = parseFloat(row[col.key]) || 0;
            }
          }
          return result;
        });
      } else if (grid.type === "positional_grid") {
        // Backend expects array of { position, reading }
        payload[grid.id] = rows.map((rIdx) => {
          const row = gridData[rIdx];
          const result: RawPayloadRow = {};
          for (const col of grid.columns) {
            if (col.key === "position") {
              result.position = row.position || `Pos ${rIdx + 1}`;
            } else if (col.editable && row[col.key]) {
              result[col.key] = parseFloat(row[col.key]) || 0;
            }
          }
          return result;
        });
      } else if (grid.type === "multi_point_matrix") {
        // Backend expects array of point objects.
        // number_array cols → strategy-specific arrays:
        //   • Vernier  (DIM-001): flat float array  [50.01, 50.02, ...]
        //   • Others (ISO-6789, M-LAB-01, etc.): array of { reading: v }
        const isVernier = procedureCode === "DIM-001";

        payload[grid.id] = rows.map((rIdx) => {
          const row = gridData[rIdx];
          const result: RawPayloadRow = {};

          for (const col of grid.columns) {
            if (
              col.key === "nominal_value" ||
              col.key === "nominal_length_mm"
            ) {
              result[col.key] = parseFloat(row[col.key] || "0");
            } else if (col.key === "standard_length_mm") {
              result.standard_length_mm = parseFloat(
                row[col.key] || row["nominal_length_mm"] || "0",
              );
            } else if (col.type === "number_array" && row[col.key]) {
              const vals = String(row[col.key])
                .split(",")
                .map((v) => parseFloat(v.trim()))
                .filter((n) => !isNaN(n));
              // Vernier: plain float array. Others: array of {reading: v}
              result[col.key] = isVernier
                ? vals
                : vals.map((v) => ({ reading: v }));
            } else if (col.editable && col.type === "number" && row[col.key]) {
              result[col.key] = parseFloat(row[col.key]) || 0;
            } else if (col.editable && col.type === "string" && row[col.key]) {
              result[col.key] = row[col.key];
            }
          }
          return result;
        });
      } else if (grid.type === "custom_function_grid") {
        // EL-001 Multímetro: convierte number_array de CSV → float[], select/string → string, number → float
        payload[grid.id] = rows
          .map((rIdx) => {
            const row = gridData[rIdx];
            const result: RawPayloadRow = {};
            for (const col of grid.columns) {
              if (col.computed || !row[col.key]) continue;
              if (col.type === "number_array") {
                const vals = String(row[col.key])
                  .split(",")
                  .map((v) => parseFloat(v.trim()))
                  .filter((n) => !isNaN(n));
                if (vals.length > 0) result[col.key] = vals;
              } else if (col.type === "number") {
                const n = parseFloat(row[col.key]);
                if (!isNaN(n)) result[col.key] = n;
              } else {
                // select, string, etc.
                result[col.key] = row[col.key];
              }
            }
            return result;
          })
          .filter((p) => Object.keys(p).length > 0);
      } else {
        // Generic: pass raw data
        payload[grid.id] = rows.map((rIdx) => {
          const row = gridData[rIdx];
          const result: RawPayloadRow = {};
          for (const col of grid.columns) {
            if (row[col.key]) {
              result[col.key] =
                col.type === "number" ? parseFloat(row[col.key]) : row[col.key];
            }
          }
          return result;
        });
      }
    }

    if (notApplicableGrids.size > 0) {
      payload.not_applicable_functions = Array.from(notApplicableGrids).map(
        (id) => id.replace(/^grid_/, ""),
      );
    }

    if (isTorque && serialTraceability.length > 0) {
      payload.serial_traceability = serialTraceability;
    }

    return payload;
  }, [
    gridDataMap,
    grids,
    selectedInst,
    environmentalData,
    procedureCode,
    notApplicableGrids,
    isTorque,
    serialTraceability,
  ]);

  // ─── Session creation body (shared by draft + submit) ───
  const buildSessionBody = useCallback(
    () => ({
      instrument_id: parseInt(selectedInstrument),
      client_id: selectedClient ? parseInt(selectedClient) : null,
      calibration_location_id: selectedLocation
        ? parseInt(selectedLocation)
        : null,
      calibration_method_id: selectedMethod ? parseInt(selectedMethod) : null,
      procedure_schema_id: matchedSchema?.id,
      category: selectedInst?.category || "",
      // Torque only — backend fuerza null en otras categorías.
      ...(isTorque
        ? { reading_unit: readingUnit || null, report_unit: reportUnit || null }
        : {}),
      ambient_temperature: parseFloat(
        environmentalData.air_temperature || "20",
      ),
      ambient_temperature_final: tempFinal ? parseFloat(tempFinal) : null,
      ambient_temperature_uncertainty: parseFloat(tempUncertainty || "1.0"),
      ambient_humidity: parseFloat(environmentalData.humidity || "50"),
      ambient_pressure: environmentalData.ambient_pressure
        ? parseFloat(environmentalData.ambient_pressure)
        : null,
      observation: technicianObservation || null,
      standard_ids: [
        parseInt(selectedStandard),
        ...(procedureCode === "M-LAB-01" && selectedStandard2
          ? [parseInt(selectedStandard2)]
          : []),
      ],
      calibration_date:
        calibrationDate || new Date().toISOString().split("T")[0],
      reception_date: receptionDate || null,
      next_calibration_date: nextCalibrationDate || null,
    }),
    [
      selectedInstrument,
      selectedClient,
      selectedLocation,
      selectedMethod,
      matchedSchema,
      selectedInst,
      environmentalData,
      tempFinal,
      tempUncertainty,
      technicianObservation,
      selectedStandard,
      procedureCode,
      selectedStandard2,
      calibrationDate,
      receptionDate,
      nextCalibrationDate,
      isTorque,
      readingUnit,
      reportUnit,
    ],
  );

  // ─── Validate Step 1 (instrument + standard + schema) ───
  const validateStep1 = useCallback((): boolean => {
    if (!selectedInstrument) {
      toast.error("Seleccione un instrumento");
      return false;
    }
    if (!selectedStandard) {
      toast.error("Seleccione un patrón de referencia");
      return false;
    }
    if (procedureCode === "M-LAB-01" && !selectedStandard2) {
      toast.error("M-LAB-01 requiere un segundo patrón de Humedad Relativa");
      return false;
    }
    if (!matchedSchema) {
      toast.error("El esquema del procedimiento no está disponible");
      return false;
    }
    if (!selectedMethod) {
      toast.error("Seleccione un método de calibración");
      return false;
    }
    return true;
  }, [
    selectedInstrument,
    selectedStandard,
    procedureCode,
    selectedStandard2,
    matchedSchema,
    selectedMethod,
  ]);

  // ─── Start calibration: create draft session immediately ───
  const handleStartSession = async () => {
    if (!validateStep1()) return;
    setStartingSession(true);
    try {
      const res = await api.post("/calibration/sessions", buildSessionBody());
      const newSessionId: number = res.data.session.id;
      setActiveSessionId(newSessionId);
      localStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({
          sessionId: newSessionId,
          createdAt: new Date().toISOString(),
        }),
      );
      // Bust the session list cache so the Borradores tab shows the new draft immediately
      queryClient.invalidateQueries({ queryKey: ["calibrationSessions"] });
      toast.success(`Borrador iniciado — Sesión #${newSessionId}`);
    } catch (err: unknown) {
      const msg = isAxiosError(err)
        ? err.response?.data?.message || "Error iniciando borrador"
        : "Error iniciando borrador";
      toast.error(msg);
    } finally {
      setStartingSession(false);
    }
  };

  // ─── Auto-save: debounced PUT whenever grid data changes (2 s debounce) ───
  const triggerAutoSave = useCallback(() => {
    if (!activeSessionId) return;
    // While restoring a draft from the server, skip autosave so we don't overwrite
    // the saved payload with a partially-populated form mid-recovery.
    if (isRecoveringRef.current) return;
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(async () => {
      setAutoSaving(true);
      try {
        await api.put(`/calibration/sessions/${activeSessionId}`, {
          raw_payload: buildPayload(),
          calibration_method_id: selectedMethod
            ? parseInt(selectedMethod)
            : null,
          // Las unidades viajan junto al payload: al cambiar la unidad de
          // lectura se convierten los valores de la grilla, y ambas cosas
          // deben persistir en el mismo request (si no, el backend
          // interpretaría los valores convertidos con la unidad vieja).
          ...(isTorque
            ? {
                reading_unit: readingUnit || null,
                report_unit: reportUnit || null,
              }
            : {}),
        });
        setLastSavedAt(new Date());
      } catch {
        // Silent fail — user can still manually save
      } finally {
        setAutoSaving(false);
      }
    }, 2000);
  }, [
    activeSessionId,
    buildPayload,
    selectedMethod,
    isTorque,
    readingUnit,
    reportUnit,
  ]);

  useEffect(() => {
    if (!activeSessionId || Object.keys(gridDataMap).length === 0) return;
    triggerAutoSave();
    return () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    };
  }, [gridDataMap, serialTraceability, activeSessionId, triggerAutoSave]);

  // ─── Validate required fields ───
  const validateFields = useCallback((): boolean => {
    if (!selectedInstrument) {
      toast.error("Seleccione un instrumento");
      return false;
    }
    if (!selectedStandard) {
      toast.error("Seleccione un patrón de referencia");
      return false;
    }
    // M-LAB-01: segundo patrón (Humedad Relativa) es obligatorio
    if (procedureCode === "M-LAB-01" && !selectedStandard2) {
      toast.error("M-LAB-01 requiere un segundo patrón de Humedad Relativa");
      return false;
    }
    if (!selectedMethod) {
      toast.error("Seleccione un método de calibración");
      return false;
    }
    if (!nextCalibrationDate) {
      toast.error("Indique la fecha de próxima calibración");
      return false;
    }
    if (nextCalibrationDate < minNextCalibrationDate) {
      toast.error(
        "La próxima calibración debe ser al menos 3 meses después de la fecha de calibración",
      );
      return false;
    }

    // Validate environmental requirements
    const metaReqs = matchedSchema?.ui_schema?.metadata_requirements || [];
    for (const req of metaReqs) {
      if (req.required && !environmentalData[req.field]) {
        toast.error(`Complete el campo requerido: ${req.label}`);
        return false;
      }
      if (req.min !== undefined && environmentalData[req.field]) {
        const val = parseFloat(environmentalData[req.field]);
        if (val < req.min) {
          toast.error(`${req.label} debe ser ≥ ${req.min}`);
          return false;
        }
      }
      if (req.max !== undefined && environmentalData[req.field]) {
        const val = parseFloat(environmentalData[req.field]);
        if (val > req.max) {
          toast.error(`${req.label} debe ser ≤ ${req.max}`);
          return false;
        }
      }
    }

    // Validate grids have data
    const newErrors: Record<string, Set<string>> = {};
    let hasErrors = false;
    for (const grid of grids) {
      if (notApplicableGrids.has(grid.id)) {
        newErrors[grid.id] = new Set();
        continue;
      }

      const gridData = gridDataMap[grid.id] || {};
      const rows = Object.keys(gridData);
      if (rows.length === 0) {
        toast.error(`Complete la tabla: ${grid.title}`);
        return false;
      }
      const errorSet = new Set<string>();
      for (const rIdx of rows) {
        const row = gridData[Number(rIdx)];
        for (const col of grid.columns) {
          if (col.required && col.editable && !row[col.key]) {
            errorSet.add(`${rIdx}-${col.key}`);
            hasErrors = true;
          }
        }
      }
      newErrors[grid.id] = errorSet;
    }
    setValidationErrors(newErrors);

    if (hasErrors) {
      toast.error("Complete todos los campos requeridos marcados en rojo");
      return false;
    }

    return true;
  }, [
    selectedInstrument,
    selectedStandard,
    environmentalData,
    matchedSchema,
    selectedMethod,
    grids,
    gridDataMap,
    notApplicableGrids,
    nextCalibrationDate,
    procedureCode,
    selectedStandard2,
    minNextCalibrationDate,
  ]);

  // ─── Save as draft ───
  const handleSaveDraft = async () => {
    if (!selectedInstrument || !selectedStandard || !matchedSchema) {
      toast.error("Seleccione instrumento y patrón primero");
      return;
    }

    setSaving(true);
    try {
      const payload = buildPayload();
      let sessionId = activeSessionId;

      if (!sessionId) {
        const res = await api.post("/calibration/sessions", buildSessionBody());
        sessionId = res.data.session.id;
        setActiveSessionId(sessionId);
        localStorage.setItem(
          DRAFT_KEY,
          JSON.stringify({
            sessionId,
            createdAt: new Date().toISOString(),
          }),
        );
      }

      const sessionBody = buildSessionBody();
      await api.put(`/calibration/sessions/${sessionId}`, {
        client_id: sessionBody.client_id,
        calibration_location_id: sessionBody.calibration_location_id,
        calibration_method_id: sessionBody.calibration_method_id,
        ambient_temperature: sessionBody.ambient_temperature,
        ambient_temperature_final: sessionBody.ambient_temperature_final,
        ambient_temperature_uncertainty:
          sessionBody.ambient_temperature_uncertainty,
        ambient_humidity: sessionBody.ambient_humidity,
        ambient_pressure: sessionBody.ambient_pressure,
        observation: sessionBody.observation,
        calibration_date: sessionBody.calibration_date,
        reception_date: sessionBody.reception_date,
        next_calibration_date: sessionBody.next_calibration_date,
        raw_payload: payload,
        ...(isTorque
          ? {
              reading_unit: readingUnit || null,
              report_unit: reportUnit || null,
            }
          : {}),
      });
      setLastSavedAt(new Date());
      toast.success(`Borrador guardado (Sesión #${sessionId})`);
    } catch (err: unknown) {
      const msg = isAxiosError(err)
        ? err.response?.data?.message || "Error guardando borrador"
        : "Error guardando borrador";
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  // ─── Submit for calculation ───
  const handleSubmit = async () => {
    if (isRecoveringRef.current) {
      toast.error(
        "Espera a que termine de cargar el borrador antes de procesar.",
      );
      return;
    }
    if (!validateFields()) return;

    if (!isStrategyImplemented) {
      toast.error(
        `La Strategy para ${procedureCode} aún no está implementada en el backend. Solo ME-005 (Balanza) y ME-003 (Manómetro) están disponibles.`,
      );
      return;
    }

    setSubmitting(true);
    try {
      const payload = buildPayload();

      let sessionId = activeSessionId;
      if (!sessionId) {
        const createRes = await api.post(
          "/calibration/sessions",
          buildSessionBody(),
        );
        sessionId = createRes.data.session.id;
        setActiveSessionId(sessionId);
      } else {
        await api.put(`/calibration/sessions/${sessionId}`, {
          calibration_method_id: selectedMethod
            ? parseInt(selectedMethod)
            : null,
          ...(isTorque
            ? {
                reading_unit: readingUnit || null,
                report_unit: reportUnit || null,
              }
            : {}),
        });
      }

      const submitRes = await api.post(
        `/calibration/sessions/${sessionId}/submissions`,
        { raw_payload: payload },
      );

      // Cancel any pending auto-save timer BEFORE clearing the session ID.
      // Otherwise the 2-second debounce fires after sessionId is null,
      // producing a spurious "Submit error: undefined" in the console.
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }

      setBudgetResult(submitRes.data.budget_preview);
      localStorage.removeItem(DRAFT_KEY);
      setActiveSessionId(null);
      toast.success(`Sesión #${sessionId} procesada y enviada a revisión`);
    } catch (err: unknown) {
      // error.userMessage es normalizado por el interceptor en api.ts.
      // Cubre: JSON con message/error/errors, texto plano, HTML, red caída, timeouts.
      const msg =
        (err as { userMessage?: string }).userMessage ??
        "Error procesando calibración";
      toast.error(msg);
      if (isAxiosError(err)) {
        console.error("Submit error:", {
          status: err.response?.status,
          message: msg,
          url: err.config?.url,
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  // ─── Dynamic step definitions (one per grid table) ───
  const steps = useMemo(() => {
    const s: { id: string; label: string; gridStep?: boolean }[] = [
      { id: "cal-section-step1", label: "Identificación del Ensayo" },
    ];
    if (grids.length > 0) {
      grids.forEach((grid: GridSchema) => {
        s.push({
          id: `cal-section-grid-${grid.id}`,
          label: grid.title,
          gridStep: true,
        });
      });
    } else {
      s.push({ id: "cal-section-step2", label: "Registro de Mediciones" });
    }
    s.push({ id: "cal-section-step3", label: "Resultado GUM" });
    return s;
  }, [grids]);

  // ─── Scroll spy via IntersectionObserver (no scroll-container dependency) ───
  const [activeStep, setActiveStep] = useState(0);
  useEffect(() => {
    // Use a map so the last intersecting element wins based on order
    const visibleSet = new Set<string>();

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) visibleSet.add(entry.target.id);
          else visibleSet.delete(entry.target.id);
        });
        // Find the lowest-index step that is currently visible
        let current = 0;
        steps.forEach((step, idx) => {
          if (visibleSet.has(step.id)) current = idx;
        });
        setActiveStep(current);
      },
      { threshold: 0.05, rootMargin: "0px 0px -70% 0px" },
    );

    // Delay must be long enough for AnimatePresence to mount the grid sections
    // (they only appear in the DOM after activeSessionId is set)
    const timer = setTimeout(() => {
      steps.forEach((step) => {
        const el = document.getElementById(step.id);
        if (el) observer.observe(el);
      });
    }, 400);

    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [steps, budgetResult, activeSessionId]);

  // ─── Scroll to section (native, no scroll-container lookup needed) ───
  const scrollToStep = (stepId: string) => {
    const el = document.getElementById(stepId);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // ─── Loading state ───
  if (loading) {
    return (
      <div
        className="flex items-center justify-center h-64 gap-2"
        style={{ color: "var(--text-muted)" }}
      >
        <Loader2 size={16} className="animate-spin" />
        <span className="text-sm">Cargando inventario del laboratorio...</span>
      </div>
    );
  }

  return (
    <div className="w-full animate-fadeIn">
      {/* ══ STEP PROGRESS BAR — flush to top of content area ══ */}
      <div
        className="sticky top-0 z-30 -mt-4 md:-mt-6 -mx-4 md:-mx-6 mb-5"
        style={{
          backgroundColor: "var(--bg-panel)",
          borderBottom: "1px solid var(--border-color)",
          boxShadow: "0 2px 8px rgba(0,0,0,0.07)",
        }}
      >
        <div className="flex items-center h-10 px-2 w-full">
          {steps.map((step, idx) => {
            const isActive = activeStep === idx;
            const isDone = activeStep > idx;
            const isResultStep = idx === steps.length - 1;
            const isGridStep = !!step.gridStep;
            const isAvailable =
              idx === 0 ||
              (isGridStep && !!activeSessionId && !!matchedSchema) ||
              (!isGridStep &&
                !isResultStep &&
                !!activeSessionId &&
                !!matchedSchema) ||
              (isResultStep && !!budgetResult);
            return (
              <div key={step.id} className="flex items-center flex-1 min-w-0">
                <button
                  onClick={() => isAvailable && scrollToStep(step.id)}
                  disabled={!isAvailable}
                  title={step.label}
                  className="flex items-center justify-center gap-1.5 px-1 py-1 rounded-sm transition-all disabled:cursor-default w-full min-w-0"
                  style={{ opacity: isAvailable ? 1 : 0.3 }}
                >
                  <span
                    className="w-4 h-4 rounded-full flex items-center justify-center text-[9px] font-bold shrink-0"
                    style={{
                      backgroundColor: isActive
                        ? "var(--brand-accent2)"
                        : isDone
                          ? "var(--brand-success)"
                          : "var(--border-color)",
                      color: isActive || isDone ? "#fff" : "var(--text-muted)",
                      transition: "background-color 0.3s",
                    }}
                  >
                    {isDone ? "✓" : idx + 1}
                  </span>
                  <span
                    className="text-[10px] truncate"
                    style={{
                      color: isActive
                        ? "var(--brand-accent2)"
                        : isDone
                          ? "var(--brand-success)"
                          : "var(--text-muted)",
                      fontWeight: isActive ? 700 : 500,
                      transition: "color 0.3s",
                    }}
                  >
                    {step.label}
                  </span>
                </button>
                {idx < steps.length - 1 && (
                  <span
                    className="shrink-0 text-[10px] px-0.5"
                    style={{
                      color: isDone
                        ? "var(--brand-success)"
                        : "var(--border-color)",
                      opacity: 0.6,
                    }}
                  >
                    ›
                  </span>
                )}
              </div>
            );
          })}
        </div>
        {/* Thin progress bar at the very bottom of the step bar */}
        <div
          className="h-0.5"
          style={{ backgroundColor: "var(--border-color)" }}
        >
          <div
            style={{
              height: "100%",
              width: `${((activeStep + 1) / steps.length) * 100}%`,
              backgroundColor: "var(--brand-accent2)",
              transition: "width 0.5s ease",
            }}
          />
        </div>
      </div>

      {/* ── Content area with standard spacing ── */}
      <div className="space-y-5 max-w-350 mx-auto">
        {/* ══════════════════════════════════════════════════════ */}
        {/* ═══ PASO 1: SELECCIÓN + CONDICIONES AMBIENTALES ═══  */}
        {/* ══════════════════════════════════════════════════════ */}
        <div
          id="cal-section-step1"
          className="panel rounded-md shadow-sm p-5 w-full"
        >
          <h3
            className="text-sm font-semibold mb-5 flex items-center gap-2"
            style={{ color: "var(--text-main)" }}
          >
            <StepBadge n={1} />
            Identificación del Ensayo
          </h3>

          {/* Instrument + Standard selectors */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div id="tour-cal-instrument" className="space-y-1.5">
              <label
                className="text-[11px] font-medium uppercase tracking-wider"
                style={{ color: "var(--text-muted)" }}
              >
                Equipo a Calibrar <span className="text-red-500">*</span>
              </label>
              <button
                type="button"
                onClick={() => setShowInstrumentSelector(true)}
                className="w-full h-9 px-3 rounded input-theme text-xs flex items-center justify-between gap-2 cursor-pointer text-left"
                aria-label="Seleccionar equipo a calibrar"
              >
                <span className="truncate">
                  {selectedInst
                    ? `${selectedInst.internal_code} — ${selectedInst.name} ${selectedInst.brand} (${selectedInst.category})`
                    : "— Seleccione Instrumento —"}
                </span>
                <ChevronDown size={14} style={{ color: "var(--text-muted)" }} />
              </button>
            </div>
            <div id="tour-cal-standard" className="space-y-1.5">
              <label
                className="text-[11px] font-medium uppercase tracking-wider"
                style={{ color: "var(--text-muted)" }}
              >
                Patrón de Referencia <span className="text-red-500">*</span>
              </label>
              <button
                type="button"
                onClick={() => {
                  if (!selectedInst) {
                    toast.error("Seleccione primero el equipo a calibrar");
                    return;
                  }
                  setShowStandardSelector(true);
                }}
                disabled={!!selectedInst && filteredStandards.length === 0}
                className="w-full h-9 px-3 rounded input-theme text-xs flex items-center justify-between gap-2 cursor-pointer text-left disabled:opacity-50 disabled:cursor-not-allowed"
                aria-label="Seleccionar patrón de referencia"
              >
                <span className="truncate">
                  {selectedStd
                    ? `${selectedStd.internal_code} — ${selectedStd.name}`
                    : selectedInst
                      ? `— Patrones de ${selectedInst.category} —`
                      : "— Seleccione Instrumento primero —"}
                </span>
                <ChevronDown size={14} style={{ color: "var(--text-muted)" }} />
              </button>

              {/* ── No factory standard affiliated warning ───── */}
              <AnimatePresence>
                {selectedInst &&
                  filteredStandards.length > 0 &&
                  !selectedInst.factory_standard_id && (
                    <motion.div
                      initial={{ opacity: 0, y: -6, height: 0 }}
                      animate={{ opacity: 1, y: 0, height: "auto" }}
                      exit={{ opacity: 0, y: -6, height: 0 }}
                      transition={{ duration: 0.2 }}
                      className="overflow-hidden"
                    >
                      <div
                        className="flex items-start gap-2 px-3 py-2.5 rounded-md text-[11px] mt-1"
                        style={{
                          backgroundColor: "#F59E0B10",
                          border: "1px solid #F59E0B35",
                          color: "#F59E0B",
                        }}
                      >
                        <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                        <span>
                          Este instrumento no tiene un{" "}
                          <strong className="font-semibold">
                            patrón de fábrica afiliado
                          </strong>
                          . Asígnale uno desde el{" "}
                          <Link
                            href="/instruments"
                            className="underline font-semibold hover:opacity-80 transition-opacity"
                          >
                            módulo de instrumentos
                          </Link>{" "}
                          para poder iniciar una calibración.
                        </span>
                      </div>
                    </motion.div>
                  )}
              </AnimatePresence>

              {/* ── No-standards warning ─────────────────────── */}
              <AnimatePresence>
                {selectedInst && filteredStandards.length === 0 && (
                  <motion.div
                    initial={{ opacity: 0, y: -6, height: 0 }}
                    animate={{ opacity: 1, y: 0, height: "auto" }}
                    exit={{ opacity: 0, y: -6, height: 0 }}
                    transition={{ duration: 0.2 }}
                    className="overflow-hidden"
                  >
                    <div
                      className="flex items-start gap-2 px-3 py-2.5 rounded-md text-[11px] mt-1"
                      style={{
                        backgroundColor: "#EF444410",
                        border: "1px solid #EF444435",
                        color: "#EF4444",
                      }}
                    >
                      <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                      <span>
                        No hay patrones de referencia registrados para la
                        categoría{" "}
                        <strong className="font-semibold">
                          {selectedInst.category}
                        </strong>
                        . Sin un patrón válido no es posible calibrar este
                        equipo.{" "}
                        <Link
                          href={`/standards?new=${selectedInst.category}`}
                          className="underline font-semibold hover:opacity-80 transition-opacity"
                        >
                          Registrar patrón →
                        </Link>
                      </span>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* ── M-LAB-01: Segundo patrón de Humedad Relativa ── */}
          {procedureCode === "M-LAB-01" && (
            <div
              className="mt-3 p-3 rounded-md"
              style={{
                backgroundColor: "var(--bg-app)",
                border: "1px solid var(--border-color)",
              }}
            >
              <p
                className="text-[10px] font-semibold uppercase tracking-wider mb-2"
                style={{ color: "var(--text-muted)" }}
              >
                M-LAB-01 — Segundo Patrón: Humedad Relativa
              </p>
              <div className="space-y-1.5">
                <label
                  className="text-[11px] font-medium uppercase tracking-wider"
                  style={{ color: "var(--text-muted)" }}
                >
                  Patrón Humedad Relativa{" "}
                  <span className="text-red-500">*</span>
                </label>
                <button
                  type="button"
                  onClick={() => setShowHumidityStandardSelector(true)}
                  className="w-full h-9 px-3 rounded input-theme text-xs flex items-center justify-between gap-2 cursor-pointer text-left"
                  aria-label="Seleccionar patrón de humedad"
                >
                  <span className="truncate">
                    {humidityStandards.find(
                      (s) => String(s.id) === selectedStandard2,
                    )
                      ? `${humidityStandards.find((s) => String(s.id) === selectedStandard2)?.internal_code} — ${humidityStandards.find((s) => String(s.id) === selectedStandard2)?.name}`
                      : "— Seleccione Patrón de HR —"}
                  </span>
                  <ChevronDown
                    size={14}
                    style={{ color: "var(--text-muted)" }}
                  />
                </button>
                {selectedInst &&
                  !selectedInst.metadata?.factory_standard_humidity_id && (
                    <div
                      className="flex items-start gap-2 px-3 py-2 rounded-md text-[11px] mt-1.5"
                      style={{
                        backgroundColor: "#F59E0B10",
                        border: "1px solid #F59E0B35",
                        color: "#F59E0B",
                      }}
                    >
                      <AlertTriangle size={12} className="shrink-0 mt-0.5" />
                      <span>
                        Este instrumento no tiene un{" "}
                        <strong className="font-semibold">
                          patrón de HR afiliado
                        </strong>
                        . Asígnalo en el{" "}
                        <Link
                          href="/instruments"
                          className="underline font-semibold hover:opacity-80"
                        >
                          módulo de instrumentos
                        </Link>
                        .
                      </span>
                    </div>
                  )}
                <p
                  className="text-[9px]"
                  style={{ color: "var(--text-muted)" }}
                >
                  Patrón independiente para humedad relativa (std[1] →
                  u_HR_cert/k). ISO 17025 §6.4.
                </p>
              </div>
            </div>
          )}

          {/* Instrument Info Card */}
          <AnimatePresence>
            {selectedInst && (
              <motion.div
                initial={{ opacity: 0, height: 0, marginTop: 0 }}
                animate={{ opacity: 1, height: "auto", marginTop: 16 }}
                exit={{ opacity: 0, height: 0, marginTop: 0 }}
                className="overflow-hidden"
              >
                <div
                  className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 rounded-md"
                  style={{
                    backgroundColor: "var(--bg-app)",
                    border: "1px solid var(--border-color)",
                  }}
                >
                  <InfoChip
                    label="Resolución"
                    value={`${selectedInst.resolution} ${selectedInst.unit}`}
                  />
                  <InfoChip
                    label="Rango"
                    value={`${selectedInst.range_min ?? 0} — ${selectedInst.range_max ?? "∞"} ${selectedInst.unit}`}
                  />
                  <InfoChip label="S/N" value={selectedInst.serial_number} />
                  <InfoChip
                    label="Ubicación"
                    value={selectedInst.location || "—"}
                  />
                  <InfoChip
                    label="EMP"
                    value={
                      selectedInst.emp != null
                        ? `± ${selectedInst.emp} ${isTorque ? "%" : selectedInst.unit}`
                        : "—"
                    }
                  />
                </div>
                {selectedInst.emp == null && (
                  <div
                    className="flex items-start gap-2 px-3 py-2.5 rounded-md text-[11px] mt-2"
                    style={{
                      backgroundColor: "#EF444410",
                      border: "1px solid #EF444435",
                      color: "#EF4444",
                    }}
                  >
                    <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                    <span>
                      Este instrumento no tiene{" "}
                      <strong className="font-semibold">
                        EMP (Error Máximo Permisible)
                      </strong>{" "}
                      definido. Sin él no es posible declarar conformidad al
                      finalizar la calibración.{" "}
                      <Link
                        href="/instruments"
                        className="underline font-semibold hover:opacity-80 transition-opacity"
                      >
                        Configurarlo en el instrumento →
                      </Link>
                    </span>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {/* ── Torque units (ISO/IEC 17025 §6.5) ── */}
          <AnimatePresence>
            {selectedInst && isTorque && (
              <motion.div
                initial={{ opacity: 0, height: 0, marginTop: 0 }}
                animate={{ opacity: 1, height: "auto", marginTop: 16 }}
                exit={{ opacity: 0, height: 0, marginTop: 0 }}
                className="overflow-hidden"
              >
                <div
                  className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-md"
                  style={{
                    backgroundColor: "var(--bg-app)",
                    border: "1px solid var(--border-color)",
                  }}
                >
                  <div className="space-y-1">
                    <label
                      className="text-[10px] font-medium uppercase tracking-wider block"
                      style={{ color: "var(--text-muted)" }}
                    >
                      Unidad de Lectura (transductor)
                    </label>
                    <select
                      value={readingUnit}
                      onChange={(e) => handleReadingUnitChange(e.target.value)}
                      className="w-full h-8 px-2.5 rounded input-theme text-xs font-mono"
                    >
                      {readingUnit === "" && (
                        <option value="">— Seleccione —</option>
                      )}
                      {TORQUE_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                    <p
                      className="text-[9px] leading-tight"
                      style={{ color: "var(--text-muted)" }}
                    >
                      Las lecturas y la grilla se cargan en esta unidad, tal
                      como las muestra el display del transductor patrón.
                    </p>
                  </div>
                  <div className="space-y-1">
                    <label
                      className="text-[10px] font-medium uppercase tracking-wider block"
                      style={{ color: "var(--text-muted)" }}
                    >
                      Unidad de Informe (certificado)
                    </label>
                    <select
                      value={reportUnit}
                      onChange={(e) => setReportUnit(e.target.value)}
                      className="w-full h-8 px-2.5 rounded input-theme text-xs font-mono"
                    >
                      {reportUnit === "" && (
                        <option value="">— Seleccione —</option>
                      )}
                      {TORQUE_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                    <p
                      className="text-[9px] leading-tight"
                      style={{ color: "var(--text-muted)" }}
                    >
                      El certificado informa los resultados en esta unidad. La
                      conformidad se evalúa siempre antes de la conversión
                      (§7.8.6).
                    </p>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Schema loading */}
          {loadingSchema && (
            <div
              className="mt-4 p-4 text-center flex items-center justify-center gap-2"
              style={{ color: "var(--text-muted)" }}
            >
              <Loader2 size={14} className="animate-spin" />
              <span className="text-[11px]">
                Descargando esquema del procedimiento...
              </span>
            </div>
          )}

          {/* No procedure schema matches the instrument's category */}
          {!loadingSchema && noSchemaForCategory && (
            <div
              className="mt-4 p-4 rounded-md flex items-start gap-2"
              style={{
                backgroundColor: "var(--bg-app)",
                border: "1px solid var(--color-error, #dc2626)",
              }}
            >
              <AlertTriangle
                size={14}
                className="mt-0.5 shrink-0"
                style={{ color: "var(--color-error, #dc2626)" }}
              />
              <span
                className="text-[11px]"
                style={{ color: "var(--text-main)" }}
              >
                No hay un procedimiento de calibración activo configurado para
                la categoría &quot;{selectedInst?.category}&quot; de este
                instrumento. Verifica que exista un <code>ProcedureSchema</code>{" "}
                con esa categoría y que esté activo, o revisa que la categoría
                del instrumento coincida con la del procedimiento.
              </span>
            </div>
          )}

          {/* Schema matched by category but the fetch itself failed (e.g. inactive schema, 404, 500) */}
          {!loadingSchema && !noSchemaForCategory && schemaLoadError && (
            <div
              className="mt-4 p-4 rounded-md flex items-start gap-2"
              style={{
                backgroundColor: "var(--bg-app)",
                border: "1px solid var(--color-error, #dc2626)",
              }}
            >
              <AlertTriangle
                size={14}
                className="mt-0.5 shrink-0"
                style={{ color: "var(--color-error, #dc2626)" }}
              />
              <span
                className="text-[11px]"
                style={{ color: "var(--text-main)" }}
              >
                No se pudo cargar el procedimiento &quot;{baseSchemaCode}&quot;.
                Verifica que exista y esté activo en el sistema.
              </span>
            </div>
          )}

          {/* Dynamic Metadata Requirements */}
          <AnimatePresence>
            {matchedSchema && selectedInstrument && !loadingSchema && (
              <motion.div
                initial={{ opacity: 0, height: 0, marginTop: 0 }}
                animate={{ opacity: 1, height: "auto", marginTop: 20 }}
                exit={{ opacity: 0, height: 0, marginTop: 0 }}
                className="overflow-hidden"
              >
                <div
                  id="tour-cal-ambient"
                  className="p-4 rounded-md"
                  style={{
                    backgroundColor: "var(--bg-app)",
                    border: "1px solid var(--border-color)",
                  }}
                >
                  <div className="flex items-center justify-between mb-4">
                    <h4
                      className="text-[12px] font-semibold flex items-center gap-1.5"
                      style={{ color: "var(--text-main)" }}
                    >
                      <Info size={13} style={{ color: COLORS.primary }} />
                      Condiciones Ambientales
                    </h4>
                    <span
                      className="text-[10px] px-2 py-0.5 rounded font-mono"
                      style={{
                        backgroundColor: "var(--border-color)",
                        color: "var(--text-muted)",
                      }}
                    >
                      {matchedSchema.code} v{matchedSchema.version}
                    </span>
                  </div>

                  {/* ── Editable fields: measured by the technician ── */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {(matchedSchema.ui_schema?.metadata_requirements || []).map(
                      (req, idx: number) => {
                        const isBool =
                          req.type === "boolean" || req.type === "checkbox";
                        const isSelect = req.type === "select";
                        const isNumber = req.type === "number";
                        const fieldVal = environmentalData[req.field] ?? "";
                        const setField = (v: string) =>
                          setEnvironmentalData({
                            ...environmentalData,
                            [req.field]: v,
                          });
                        // La capacidad nominal es una especificación del
                        // instrumento: se declara en su unidad nativa, no en la
                        // unidad del esquema (el backend la normaliza después).
                        const displayUnit =
                          isTorque && req.field === "nominal_capacity"
                            ? (selectedInst?.unit ?? req.unit)
                            : req.unit;

                        return (
                          <div key={idx} className="space-y-1">
                            <label
                              className="text-[10px] font-medium uppercase tracking-wider"
                              style={{ color: "var(--text-muted)" }}
                            >
                              {req.label}{" "}
                              {req.required && (
                                <span className="text-red-500">*</span>
                              )}
                            </label>

                            {/* ── Boolean / Checkbox → Sí / No dropdown ── */}
                            {isBool && (
                              <select
                                value={fieldVal}
                                onChange={(e) => setField(e.target.value)}
                                className="w-full h-8 px-2.5 rounded input-theme text-xs font-mono"
                                style={{
                                  color:
                                    fieldVal === "true"
                                      ? "var(--brand-success)"
                                      : fieldVal === "false"
                                        ? "#ef4444"
                                        : "var(--text-muted)",
                                }}
                              >
                                <option value="">— Seleccione —</option>
                                <option value="true">✔ Sí</option>
                                <option value="false">✘ No</option>
                              </select>
                            )}

                            {/* ── Select → options from schema ── */}
                            {isSelect && (
                              <select
                                value={
                                  fieldVal ||
                                  (typeof req.default === "boolean"
                                    ? ""
                                    : req.default) ||
                                  ""
                                }
                                onChange={(e) => setField(e.target.value)}
                                className="w-full h-8 px-2.5 rounded input-theme text-xs font-mono"
                              >
                                <option value="">— Seleccione —</option>
                                {(req.options || []).map((opt: string) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                              </select>
                            )}

                            {/* ── Number / Text → input ── */}
                            {!isBool && !isSelect && (
                              <div className="relative">
                                <input
                                  type={isNumber ? "number" : "text"}
                                  value={fieldVal}
                                  onChange={(e) => setField(e.target.value)}
                                  placeholder={req.default?.toString() || ""}
                                  min={req.min}
                                  max={req.max}
                                  step={isNumber ? "any" : undefined}
                                  className="w-full h-8 px-2.5 rounded input-theme text-xs font-mono pr-10"
                                />
                                {displayUnit && (
                                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-medium opacity-40">
                                    {displayUnit}
                                  </span>
                                )}
                              </div>
                            )}

                            {/* ── Range hint (only for numbers) ── */}
                            {isNumber &&
                              req.min !== undefined &&
                              req.max !== undefined && (
                                <span
                                  className="text-[9px]"
                                  style={{ color: "var(--text-muted)" }}
                                >
                                  Rango: {req.min} – {req.max}
                                </span>
                              )}

                            {/* ── Tooltip hint ── */}
                            {req.tooltip && (
                              <span
                                className="text-[9px] leading-tight"
                                style={{ color: "var(--text-muted)" }}
                                title={req.tooltip}
                              >
                                {req.tooltip.length > 60
                                  ? req.tooltip.slice(0, 57) + "…"
                                  : req.tooltip}
                              </span>
                            )}
                          </div>
                        );
                      },
                    )}
                  </div>

                  {/* ── Readonly fields: auto-loaded from DB / physical constants ── */}
                  {(matchedSchema.ui_schema?.metadata_requirements || []).some(
                    (r) => r.readonly || READONLY_META_FIELDS.has(r.field),
                  ) && (
                    <div
                      className="mt-4 pt-3"
                      style={{ borderTop: "1px dashed var(--border-color)" }}
                    >
                      <p
                        className="text-[9px] uppercase tracking-widest font-semibold mb-2 flex items-center gap-1.5"
                        style={{ color: "var(--text-muted)" }}
                      >
                        Datos del patrón e instrumento — cargados
                        automáticamente desde base de datos
                      </p>
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                        {(matchedSchema.ui_schema?.metadata_requirements || [])
                          .filter(
                            (req) =>
                              req.readonly ||
                              READONLY_META_FIELDS.has(req.field),
                          )
                          .map((req, idx: number) => {
                            const val =
                              environmentalData[req.field] ?? req.default;
                            const numVal = parseFloat(String(val ?? ""));
                            const display =
                              val != null && !isNaN(numVal)
                                ? numVal < 0.001 && numVal > 0
                                  ? numVal.toExponential(2)
                                  : String(val)
                                : "—";
                            return (
                              <div
                                key={idx}
                                className="px-2.5 py-2 rounded-md flex flex-col gap-0.5"
                                style={{
                                  backgroundColor: "var(--bg-app)",
                                  border: "1px solid var(--border-color)",
                                  cursor: "not-allowed",
                                  userSelect: "none",
                                }}
                              >
                                <span
                                  className="text-[9px] uppercase tracking-wider truncate"
                                  style={{ color: "var(--text-muted)" }}
                                >
                                  {req.label}
                                </span>
                                <span
                                  className="text-[11px] font-mono font-semibold"
                                  style={{ color: "var(--text-main)" }}
                                >
                                  {display}
                                  {req.unit ? (
                                    <span className="text-[9px] font-normal opacity-50 ml-0.5">
                                      {req.unit}
                                    </span>
                                  ) : null}
                                </span>
                                {req.field === "standard_u_slope" && (
                                  <span
                                    className="text-[8px] font-semibold uppercase tracking-wide"
                                    style={{
                                      color:
                                        standardSlopeSource === "certificate"
                                          ? "var(--text-muted)"
                                          : "#b45309",
                                    }}
                                  >
                                    {standardSlopeSource === "certificate"
                                      ? "Certificado"
                                      : standardSlopeSource === "grade_table"
                                        ? "⚠ Tabla ISO 3650, no verificado"
                                        : standardSlopeSource ===
                                            "manual_estimate"
                                          ? "⚠ Estimación manual"
                                          : "⚠ Sin origen declarado"}
                                  </span>
                                )}
                              </div>
                            );
                          })}
                      </div>
                    </div>
                  )}
                </div>

                {/* ── Datos del Cliente y Orden de Trabajo (ISO 7.8.2.e) ──── */}
                <div
                  className="mt-4 p-4 rounded-md"
                  style={{
                    backgroundColor: "var(--bg-app)",
                    border: "1px solid var(--border-color)",
                  }}
                >
                  <div className="flex items-center justify-between mb-4">
                    <h4
                      className="text-[12px] font-semibold flex items-center gap-1.5"
                      style={{ color: "var(--text-main)" }}
                    >
                      <Info size={13} style={{ color: COLORS.primary }} />
                      Datos del Cliente
                    </h4>
                    <span
                      className="text-[9px] px-2 py-0.5 rounded font-mono"
                      style={{
                        backgroundColor: "var(--border-color)",
                        color: "var(--text-muted)",
                      }}
                    >
                      ISO 7.8.2.e
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label
                        className="text-[10px] font-medium uppercase tracking-wider"
                        style={{ color: "var(--text-muted)" }}
                      >
                        Cliente / Empresa
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowClientSelector(true)}
                        className="w-full h-8 px-2.5 rounded input-theme text-xs flex items-center justify-between gap-2 cursor-pointer text-left"
                        aria-label="Seleccionar cliente"
                      >
                        <span className="truncate">
                          {clients.find((c) => String(c.id) === selectedClient)
                            ?.company_name || "— Sin cliente asociado —"}
                        </span>
                        <ChevronDown
                          size={14}
                          style={{ color: "var(--text-muted)" }}
                        />
                      </button>
                    </div>

                    <div className="space-y-1">
                      <label
                        className="text-[10px] font-medium uppercase tracking-wider"
                        style={{ color: "var(--text-muted)" }}
                      >
                        Lugar de Calibraci&oacute;n
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowLocationSelector(true)}
                        className="w-full h-8 px-2.5 rounded input-theme text-xs flex items-center justify-between gap-2 cursor-pointer text-left"
                        aria-label="Seleccionar lugar de calibración"
                      >
                        <span className="truncate">
                          {calibrationLocations.find(
                            (l) => String(l.id) === selectedLocation,
                          )?.name || "— Seleccionar lugar —"}
                        </span>
                        <ChevronDown
                          size={14}
                          style={{ color: "var(--text-muted)" }}
                        />
                      </button>
                    </div>

                    <div className="space-y-1 sm:col-span-2">
                      <label
                        className="text-[10px] font-medium uppercase tracking-wider"
                        style={{ color: "var(--text-muted)" }}
                      >
                        M&eacute;todo de Calibraci&oacute;n{" "}
                        <span className="text-red-500">*</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowMethodSelector(true)}
                        className="w-full h-8 px-2.5 rounded input-theme text-xs flex items-center justify-between gap-2 cursor-pointer text-left"
                        aria-label="Seleccionar método de calibración"
                      >
                        <span className="truncate">
                          {calibrationMethods.find(
                            (m) => String(m.id) === selectedMethod,
                          )?.name || "— Seleccionar método —"}
                        </span>
                        <ChevronDown
                          size={14}
                          style={{ color: "var(--text-muted)" }}
                        />
                      </button>
                    </div>
                  </div>

                  <p
                    className="mt-3 text-[10px] italic"
                    style={{ color: "var(--text-muted)" }}
                  >
                    El N&deg; de Solicitud / OT se asigna autom&aacute;ticamente
                    al guardar la sesi&oacute;n.
                  </p>
                </div>

                {/* ── Static Certificate Fields (ISO 7.8.4) ──────────────── */}
                <div
                  id="tour-cal-dates"
                  className="mt-4 p-4 rounded-md"
                  style={{
                    backgroundColor: "var(--bg-app)",
                    border: "1px solid var(--border-color)",
                  }}
                >
                  <h4
                    className="text-[12px] font-semibold flex items-center gap-1.5 mb-4"
                    style={{ color: "var(--text-main)" }}
                  >
                    <BookOpen size={13} style={{ color: C.accent }} />
                    Fechas &amp; Datos del Certificado
                    <span
                      className="ml-auto text-[9px] px-2 py-0.5 rounded font-mono"
                      style={{
                        backgroundColor: "var(--border-color)",
                        color: "var(--text-muted)",
                      }}
                    >
                      ISO 7.8.4
                    </span>
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {/* Reception date */}
                    <div className="space-y-1">
                      <label
                        className="text-[10px] font-medium uppercase tracking-wider"
                        style={{ color: "var(--text-muted)" }}
                      >
                        Fecha de Recepci&oacute;n
                      </label>
                      <input
                        type="date"
                        value={receptionDate}
                        onChange={(e) => setReceptionDate(e.target.value)}
                        className="w-full h-8 px-2.5 rounded input-theme text-xs font-mono"
                      />
                      <span
                        className="text-[9px]"
                        style={{ color: "var(--text-muted)" }}
                      >
                        Fecha en que se recibi&oacute; el instrumento
                      </span>
                    </div>

                    {/* Final temperature */}
                    <div className="space-y-1">
                      <label
                        className="text-[10px] font-medium uppercase tracking-wider"
                        style={{ color: "var(--text-muted)" }}
                      >
                        Temperatura Final{" "}
                        <span style={{ color: "var(--text-muted)" }}>
                          (&deg;C)
                        </span>
                      </label>
                      <div className="relative">
                        <input
                          type="number"
                          step="any"
                          placeholder={
                            environmentalData.air_temperature || "20"
                          }
                          value={tempFinal}
                          onChange={(e) => setTempFinal(e.target.value)}
                          className="w-full h-8 px-2.5 rounded input-theme text-xs font-mono pr-10"
                        />
                        <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-medium opacity-40">
                          °C
                        </span>
                      </div>
                      <span
                        className="text-[9px]"
                        style={{ color: "var(--text-muted)" }}
                      >
                        Temperatura ambiental al finalizar
                      </span>
                    </div>

                    {/* Temperature uncertainty */}
                    <div className="space-y-1">
                      <label
                        className="text-[10px] font-medium uppercase tracking-wider"
                        style={{ color: "var(--text-muted)" }}
                      >
                        Incert. Temperatura{" "}
                        <span style={{ color: "var(--text-muted)" }}>
                          (±°C)
                        </span>
                      </label>
                      <div className="relative">
                        <input
                          type="number"
                          step="any"
                          min="0"
                          placeholder="1.0"
                          value={tempUncertainty}
                          onChange={(e) => setTempUncertainty(e.target.value)}
                          className="w-full h-8 px-2.5 rounded input-theme text-xs font-mono pr-10"
                        />
                        <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-medium opacity-40">
                          °C
                        </span>
                      </div>
                      <span
                        className="text-[9px]"
                        style={{ color: "var(--text-muted)" }}
                      >
                        Incertidumbre del termómetro ambiental
                      </span>
                    </div>

                    {/* Calibration date */}
                    <div className="space-y-1">
                      <label
                        className="text-[10px] font-medium uppercase tracking-wider"
                        style={{ color: "var(--text-muted)" }}
                      >
                        Fecha de Calibración
                      </label>
                      <input
                        type="date"
                        value={calibrationDate}
                        onChange={(e) => setCalibrationDate(e.target.value)}
                        className="w-full h-8 px-2.5 rounded input-theme text-xs font-mono"
                      />
                      <span
                        className="text-[9px]"
                        style={{ color: "var(--text-muted)" }}
                      >
                        Fecha en que se realizó físicamente
                      </span>
                    </div>

                    {/* Next calibration date — required */}
                    <div className="space-y-1 sm:col-span-2 lg:col-span-2">
                      <label
                        className="text-[10px] font-medium uppercase tracking-wider"
                        style={{ color: "var(--text-muted)" }}
                      >
                        Próxima Calibración{" "}
                        <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="date"
                        value={nextCalibrationDate}
                        onChange={(e) => setNextCalibrationDate(e.target.value)}
                        min={minNextCalibrationDate}
                        className="w-full h-8 px-2.5 rounded input-theme text-xs font-mono"
                        style={
                          !nextCalibrationDate || nextCalibrationTooSoon
                            ? { border: "1px solid #EF444460" }
                            : undefined
                        }
                      />
                      <span
                        className="text-[9px]"
                        style={{
                          color: nextCalibrationTooSoon
                            ? "#EF4444"
                            : nextCalibrationDate
                              ? "var(--text-muted)"
                              : "#EF4444",
                        }}
                      >
                        {nextCalibrationTooSoon
                          ? `Mínimo 3 meses desde la fecha de calibración (desde ${minNextCalibrationDate})`
                          : nextCalibrationDate
                            ? `Intervalo: ${nextCalibrationMonths} meses`
                            : "Requerido — mínimo 3 meses. Se imprime en el certificado ISO 17025"}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Observaciones del técnico */}
                <div id="tour-cal-observations" className="space-y-1 mt-4">
                  <label
                    className="text-[10px] font-medium uppercase tracking-wider"
                    style={{ color: "var(--text-muted)" }}
                  >
                    Observaciones del Técnico (ISO 7.8.2.j)
                  </label>
                  <textarea
                    value={technicianObservation}
                    onChange={(e) => setTechnicianObservation(e.target.value)}
                    placeholder="Ingrese observaciones adicionales sobre la calibración (opcional)..."
                    rows={3}
                    className="w-full px-2.5 py-2 rounded input-theme text-xs"
                    style={{ resize: "vertical", minHeight: "60px" }}
                  />
                  <span
                    className="text-[9px]"
                    style={{ color: "var(--text-muted)" }}
                  >
                    Estas observaciones aparecerán en el certificado de
                    calibración
                  </span>
                </div>

                {/* Strategy warning */}
                {!isStrategyImplemented && (
                  <div
                    className="mt-3 p-3 rounded-md flex items-start gap-2 text-[11px]"
                    style={{
                      backgroundColor: "rgba(255,180,0,0.1)",
                      border: "1px solid rgba(255,180,0,0.3)",
                      color: "#d97706",
                    }}
                  >
                    <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                    <span>
                      La Strategy de cálculo para{" "}
                      <strong>{procedureCode}</strong> aún no está implementada
                      en el backend. Podrá llenar las tablas y guardar como
                      borrador, pero el envío a revisión no está disponible.
                    </span>
                  </div>
                )}

                {/* ── Iniciar Calibración / Session status indicator ── */}
                <div
                  className="mt-5 pt-4 flex items-center justify-between"
                  style={{ borderTop: "1px solid var(--border-color)" }}
                >
                  {activeSessionId ? (
                    <div className="flex items-center gap-3 w-full">
                      <div className="flex items-center gap-2 flex-1">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: "var(--brand-success)" }}
                        />
                        <span
                          className="text-[11px] font-medium"
                          style={{ color: "var(--brand-success)" }}
                        >
                          Sesión #{activeSessionId} en curso
                        </span>
                        {autoSaving && (
                          <span
                            className="text-[10px] flex items-center gap-1"
                            style={{ color: "var(--text-muted)" }}
                          >
                            <Loader2 size={10} className="animate-spin" />{" "}
                            Guardando...
                          </span>
                        )}
                        {!autoSaving && lastSavedAt && (
                          <span
                            className="text-[10px]"
                            style={{ color: "var(--text-muted)" }}
                          >
                            · Guardado{" "}
                            {lastSavedAt.toLocaleTimeString("es-VE", {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        )}
                      </div>
                      <button
                        onClick={() => {
                          setActiveSessionId(null);
                          setLastSavedAt(null);
                          setSelectedInstrument("");
                          setBudgetResult(null);
                          setGridDataMap({});
                          setEnvironmentalData({});
                          setNextCalibrationDate("");
                          setTempUncertainty("1.0");
                          setCalibrationDate(
                            new Date().toISOString().split("T")[0],
                          );
                          setValidationErrors({});
                          localStorage.removeItem(DRAFT_KEY);
                        }}
                        className="text-[10px] px-3 py-1.5 rounded font-medium transition-colors hover:opacity-90"
                        style={{
                          color: "#EF4444",
                          border: "1px solid #EF444460",
                          backgroundColor: "#EF444412",
                        }}
                      >
                        Cancelar borrador
                      </button>
                    </div>
                  ) : (
                    <motion.button
                      whileHover={{ scale: 1.02 }}
                      whileTap={{ scale: 0.98 }}
                      onClick={handleStartSession}
                      disabled={
                        startingSession ||
                        !selectedInstrument ||
                        !selectedStandard ||
                        !matchedSchema
                      }
                      className="h-10 px-6 rounded-md text-xs font-semibold text-white shadow-md flex items-center gap-2 transition-colors disabled:opacity-40"
                      style={{ backgroundColor: C.accent }}
                    >
                      {startingSession ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Play size={14} />
                      )}
                      Iniciar Calibración
                    </motion.button>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Catalog selectors live outside the schema/session conditional so
              every trigger button can open its modal from the first render. */}
          {showClientSelector && (
            <EntitySelectorModal
              title="Cliente / Empresa"
              items={clients}
              selectedId={selectedClient}
              fields={CLIENT_SELECTOR_FIELDS}
              endpoint="/clients"
              responseKey="client"
              canManage
              getLabel={(client) => client.company_name}
              getSecondary={(client) =>
                [client.tax_id, client.address, client.email]
                  .filter((value): value is string => Boolean(value))
                  .join(" · ")
              }
              onSelect={(client) => setSelectedClient(String(client.id))}
              onCreated={handleClientCreated}
              onUpdated={handleClientUpdated}
              onClose={() => setShowClientSelector(false)}
            />
          )}

          {showLocationSelector && (
            <EntitySelectorModal
              title="Lugar de Calibración"
              items={calibrationLocations}
              selectedId={selectedLocation}
              fields={LOCATION_SELECTOR_FIELDS}
              endpoint="/calibration-locations"
              responseKey="location"
              canManage
              getLabel={(location) => location.name}
              getSecondary={(location) => location.address ?? ""}
              onSelect={(location) => setSelectedLocation(String(location.id))}
              onCreated={handleLocationCreated}
              onUpdated={handleLocationUpdated}
              onClose={() => setShowLocationSelector(false)}
            />
          )}

          {showMethodSelector && (
            <EntitySelectorModal
              title="Método de Calibración"
              items={calibrationMethods}
              selectedId={selectedMethod}
              fields={METHOD_SELECTOR_FIELDS}
              endpoint="/calibration-methods"
              responseKey="method"
              canManage
              getLabel={(method) => method.name}
              getSecondary={(method) => method.description ?? ""}
              onSelect={(method) => setSelectedMethod(String(method.id))}
              onCreated={handleMethodCreated}
              onUpdated={handleMethodUpdated}
              onClose={() => setShowMethodSelector(false)}
            />
          )}

          {showInstrumentSelector && (
            <EntitySelectorModal
              title="Equipo a Calibrar"
              items={instruments}
              selectedId={selectedInstrument}
              fields={INSTRUMENT_SELECTOR_FIELDS}
              endpoint="/instruments"
              responseKey="instrument"
              canManage
              getLabel={(instrument) =>
                `${instrument.internal_code} — ${instrument.name}`
              }
              getSecondary={(instrument) =>
                [
                  instrument.brand,
                  instrument.model,
                  instrument.category,
                  instrument.unit,
                ]
                  .filter(Boolean)
                  .join(" · ")
              }
              onSelect={(instrument) => {
                setSelectedInstrument(String(instrument.id));
                setBudgetResult(null);
              }}
              onCreated={handleInstrumentCreated}
              onUpdated={handleInstrumentUpdated}
              onClose={() => setShowInstrumentSelector(false)}
            />
          )}

          {showStandardSelector && (
            <EntitySelectorModal
              title="Patrón de Referencia"
              items={filteredStandards}
              selectedId={selectedStandard}
              fields={STANDARD_SELECTOR_FIELDS}
              endpoint="/standards"
              responseKey="standard"
              initialForm={{
                category: selectedInst?.category ?? "",
                is_certified: "false",
              }}
              canManage
              isItemDisabled={(standard) =>
                !(standard.is_usable_in_calibration ?? true)
              }
              disabledReason={(standard) =>
                !standard.is_certified
                  ? "No disponible: patrón sin certificar"
                  : standard.is_expired
                    ? "No disponible: patrón vencido"
                    : ""
              }
              getLabel={(standard) =>
                `${standard.internal_code} — ${standard.name}`
              }
              getSecondary={(standard) =>
                [
                  `Vence: ${standard.expiry_date?.slice(0, 10) || "—"}`,
                  `U=${standard.uncertainty_u}, k=${standard.k_factor}`,
                  !standard.is_certified ? "SIN CERTIFICAR" : null,
                  standard.is_expired ? "VENCIDO" : null,
                ]
                  .filter(Boolean)
                  .join(" · ")
              }
              onSelect={(standard) => setSelectedStandard(String(standard.id))}
              onCreated={handleStandardCreated}
              onUpdated={handleStandardUpdated}
              onClose={() => setShowStandardSelector(false)}
            />
          )}

          {showHumidityStandardSelector && (
            <EntitySelectorModal
              title="Patrón Humedad Relativa"
              items={humidityStandards}
              selectedId={selectedStandard2}
              fields={STANDARD_SELECTOR_FIELDS}
              endpoint="/standards"
              responseKey="standard"
              initialForm={{ category: "humedad", is_certified: "false" }}
              canManage
              isItemDisabled={(standard) =>
                !(standard.is_usable_in_calibration ?? true)
              }
              disabledReason={(standard) =>
                !standard.is_certified
                  ? "No disponible: patrón sin certificar"
                  : standard.is_expired
                    ? "No disponible: patrón vencido"
                    : ""
              }
              getLabel={(standard) =>
                `${standard.internal_code} — ${standard.name}`
              }
              getSecondary={(standard) =>
                [
                  `Vence: ${standard.expiry_date?.slice(0, 10) || "—"}`,
                  `U=${standard.uncertainty_u}, k=${standard.k_factor}`,
                ]
                  .filter(Boolean)
                  .join(" · ")
              }
              onSelect={(standard) => setSelectedStandard2(String(standard.id))}
              onCreated={handleHumidityStandardCreated}
              onUpdated={handleStandardUpdated}
              onClose={() => setShowHumidityStandardSelector(false)}
            />
          )}
        </div>

        {/* ══════════════════════════════════════════════════════ */}
        {/* ═══ PASO 2: TABLAS DINÁMICAS DE MEDICIÓN ══════════  */}
        {/* ══════════════════════════════════════════════════════ */}
        <AnimatePresence>
          {activeSessionId && matchedSchema && !loadingSchema && (
            <motion.div
              id="cal-section-step2"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 }}
              className="panel rounded-md shadow-sm p-5 w-full"
            >
              <h3
                className="text-sm font-semibold mb-5 flex items-center gap-2"
                style={{ color: "var(--text-main)" }}
              >
                <StepBadge n={2} />
                Registro de Mediciones — {matchedSchema.name}
              </h3>

              {/* Standard info */}
              {selectedStd && (
                <div
                  className="mb-5 p-3 rounded-md flex items-center gap-4 text-[11px]"
                  style={{
                    backgroundColor: "var(--bg-app)",
                    border: "1px solid var(--border-color)",
                  }}
                >
                  <span style={{ color: "var(--text-muted)" }}>Patrón:</span>
                  <span className="font-medium">{selectedStd.name}</span>
                  <span
                    className="font-mono"
                    style={{ color: "var(--text-muted)" }}
                  >
                    U = {selectedStd.uncertainty_u}, k = {selectedStd.k_factor}
                  </span>
                  <span style={{ color: "var(--text-muted)" }}>
                    Cert: {selectedStd.certificate_number}
                  </span>
                </div>
              )}

              {/* Puente serial USB para comprobador de torque */}
              {isTorque && (
                <SerialBridgePanel
                  connectionState={serialBridge.connectionState}
                  status={serialBridge.status}
                  availablePorts={serialBridge.availablePorts}
                  onRefreshPorts={serialBridge.refreshPorts}
                  onSelectPort={serialBridge.selectPort}
                  lastMeasurement={serialBridge.lastMeasurement}
                  lastError={serialBridge.lastError}
                  hasToken={serialBridge.hasToken}
                  setToken={serialBridge.setToken}
                  manualDisconnect={serialBridge.manualDisconnect}
                  disconnect={serialBridge.disconnect}
                  reconnect={serialBridge.reconnect}
                  triggerSimulation={serialBridge.triggerSimulation}
                  points={(() => {
                    const gId = torqueGrid?.id ?? "grid_torque_matrix";
                    const gData = gridDataMap[gId] || {};
                    const minReps = torqueGrid?.settings?.min_iterations ?? 5;
                    return Object.keys(gData)
                      .map(Number)
                      .sort((a, b) => a - b)
                      .map((idx) => {
                        const row = gData[idx] || {};
                        const parts = (row.readings || "").split(",");
                        const filledCount = parts
                          .map((s) => s.trim())
                          .filter((s) => s !== "" && !isNaN(Number(s))).length;
                        return {
                          index: idx,
                          nominalValue: row.nominal_value || "",
                          readingsCount: filledCount,
                          targetRepetitions: Math.max(
                            minReps,
                            row.readings ? parts.length : 0,
                          ),
                        };
                      });
                  })()}
                  minRepetitions={torqueGrid?.settings?.min_iterations ?? 5}
                  selectedPointIndex={selectedSerialCell?.pointIndex ?? null}
                  selectedRepIndex={selectedSerialCell?.repIndex ?? null}
                  onSelectPoint={(idx) => {
                    if (idx === null) {
                      updateSelectedSerialCell(null);
                    } else {
                      const gId = torqueGrid?.id ?? "grid_torque_matrix";
                      const row = gridDataMap[gId]?.[idx];
                      const reps = (row?.readings || "")
                        .split(",")
                        .map((s) => s.trim());
                      const firstEmpty = reps.findIndex((s) => s === "");
                      const targetRep =
                        firstEmpty !== -1
                          ? firstEmpty
                          : reps.filter(Boolean).length;
                      updateSelectedSerialCell({
                        pointIndex: idx,
                        repIndex: targetRep,
                      });
                    }
                    setSerialUnassociatedWarning(null);
                  }}
                  activeReadingUnit={activeReadingUnit ?? "N·m"}
                  sessionId={activeSessionId}
                  disabled={Boolean(budgetResult)}
                  unassociatedWarning={serialUnassociatedWarning}
                  acceptProvisional={acceptProvisional}
                  onToggleProvisional={setAcceptProvisional}
                  replaceOccupied={replaceOccupied}
                  onToggleReplace={setReplaceOccupied}
                />
              )}

              {/* Render each grid from JSON Schema — each gets its own scroll anchor */}
              <div className="space-y-8">
                {displayGrids.map((grid: GridSchema, gIdx: number) => (
                  <div key={grid.id} id={`cal-section-grid-${grid.id}`}>
                    <DynamicGrid
                      grid={grid}
                      gridIndex={gIdx}
                      data={gridDataMap[grid.id] || {}}
                      onChange={handleGridChange}
                      validationErrors={validationErrors[grid.id]}
                      notApplicable={notApplicableGrids.has(grid.id)}
                      onToggleNotApplicable={toggleNotApplicable}
                      activeSerialCell={
                        isTorque &&
                        grid.id === (torqueGrid?.id ?? "grid_torque_matrix")
                          ? selectedSerialCell
                          : null
                      }
                      onSelectSerialCell={
                        isTorque &&
                        grid.id === (torqueGrid?.id ?? "grid_torque_matrix")
                          ? (cell) => {
                              updateSelectedSerialCell(cell);
                              setSerialUnassociatedWarning(null);
                            }
                          : undefined
                      }
                      instrumentInfo={
                        selectedInst
                          ? {
                              resolution: selectedInst.resolution,
                              unit: selectedInst.unit,
                              range_min: selectedInst.range_min,
                              range_max: selectedInst.range_max,
                            }
                          : undefined
                      }
                      instrumentTolerances={selectedInst?.tolerances}
                    />
                  </div>
                ))}
              </div>

              {/* Action buttons */}
              {!budgetResult && (
                <div
                  className="flex items-center justify-center gap-4 mt-8 pt-4"
                  style={{ borderTop: "1px solid var(--border-color)" }}
                >
                  <motion.button
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={handleSaveDraft}
                    disabled={saving}
                    className="h-10 px-5 rounded-md text-xs font-semibold shadow-sm flex items-center gap-2 transition-colors disabled:opacity-50"
                    style={{
                      border: "1px solid var(--border-color)",
                      color: "var(--text-main)",
                    }}
                  >
                    {saving ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Save size={14} />
                    )}
                    Guardar Borrador
                  </motion.button>

                  <motion.button
                    id="tour-cal-submit"
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={handleSubmit}
                    disabled={submitting || !isStrategyImplemented}
                    className="h-10 px-6 rounded-md text-xs font-semibold text-white shadow-md flex items-center gap-2 transition-colors disabled:opacity-50"
                    style={{
                      backgroundColor: isStrategyImplemented
                        ? C.accent
                        : "#6b7280",
                    }}
                  >
                    {submitting ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Calculator size={14} />
                    )}
                    Procesar GUM e Enviar a Revisión
                  </motion.button>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* ══════════════════════════════════════════════════════ */}
        {/* ═══ PASO 3: RESULTADOS REALES DEL BACKEND ═════════  */}
        {/* ══════════════════════════════════════════════════════ */}
        <AnimatePresence>
          {budgetResult && (
            <motion.div
              id="cal-section-step3"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3 }}
              className="panel rounded-md shadow-sm w-full overflow-hidden"
              style={{ borderLeft: `4px solid ${COLORS.success}` }}
            >
              <div className="p-5">
                <h3
                  className="text-sm font-semibold mb-1 flex items-center gap-2"
                  style={{ color: COLORS.success }}
                >
                  <StepBadge n={3} color={COLORS.success} />
                  Presupuesto de Incertidumbre — Resultado GUM
                </h3>
                <p
                  className="text-[11px] mb-5"
                  style={{ color: "var(--text-muted)" }}
                >
                  Cálculos ejecutados por el motor metrológico del backend
                  (Strategy {procedureCode}). Sesión congelada e inmutable.
                </p>

                {/* Unified matrix table — auto-detects instrument type.
                    En torque el presupuesto llega en la unidad de lectura
                    (unidad de cálculo), no en la nativa del instrumento. */}
                <UnifiedResultsTable
                  points={budgetResult.points || []}
                  functions={budgetResult.functions}
                  unit={
                    isTorque
                      ? readingUnit || selectedInst?.unit
                      : selectedInst?.unit
                  }
                  procedureCode={procedureCode}
                />

                {/* Traceability accordion */}
                <TraceabilityAccordion procedureCode={procedureCode} />

                {/* Final actions */}
                <div
                  className="mt-6 pt-4 flex justify-end"
                  style={{ borderTop: "1px solid var(--border-color)" }}
                >
                  <button
                    onClick={() => router.push("/calibration")}
                    className="h-9 px-6 rounded text-[11px] font-medium text-white shadow-sm flex items-center gap-1.5 transition-transform active:scale-95"
                    style={{ backgroundColor: C.accent }}
                  >
                    <Send size={14} /> Ver en Bandeja de Revisión
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

/* ─── Sub-components ──────────────────────────────────── */

function StepBadge({ n, color }: { n: number; color?: string }) {
  return (
    <span
      className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold text-white shrink-0"
      style={{ backgroundColor: color || COLORS.primary }}
    >
      {n}
    </span>
  );
}

function InfoChip({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p
        className="text-[9px] uppercase tracking-wider mb-0.5"
        style={{ color: "var(--text-muted)" }}
      >
        {label}
      </p>
      <p
        className="text-[11px] font-medium font-mono truncate"
        style={{ color: "var(--text-main)" }}
      >
        {value}
      </p>
    </div>
  );
}

/* ─── Unified Results Table ─────────────────────────────── */
/* Handles two backend response shapes:                        */
/*   Standard  → { points: [...] }         (Balanza, Manóm., etc.) */
/*   Vernier   → { functions: { exterior, interior, depth } } */
function UnifiedResultsTable({
  points,
  functions,
  unit,
  procedureCode,
}: {
  points: BudgetPoint[];
  functions?: Record<string, BudgetPoint[]>;
  unit?: string;
  procedureCode?: string;
}) {
  // ── Vernier: flatten multi-function results ──
  const isVernier = procedureCode === "DIM-001" || !!functions;

  if (isVernier && functions) {
    const funcLabels: Record<string, string> = {
      exterior: "Bocas Exteriores",
      interior: "Bocas Interiores",
      depth: "Sonda de Profundidad",
    };

    // ── Shared Type B sources (identical across all functions, from first point) ──
    const firstFuncPoints: BudgetPoint[] =
      Object.values(functions).find((pts) => pts && pts.length > 0) || [];
    const allSources: UncertaintySource[] =
      firstFuncPoints[0]?.uncertainty_sources || [];
    const typeBSources = allSources.filter((s) => s.type === "B");

    const bd = "1px solid var(--border-color)";
    const bdStrong = "2px solid var(--border-color)";
    const thMuted = {
      color: "var(--text-muted)",
      borderColor: "var(--border-color)",
    };
    const typeBadge = (type: string) => (
      <span
        className="inline-block px-1.5 py-0.5 rounded text-[8px] font-bold uppercase"
        style={{
          backgroundColor:
            type === "A" ? "rgba(16,185,129,0.12)" : "rgba(99,102,241,0.12)",
          color: type === "A" ? "#10B981" : "#818CF8",
          border: `1px solid ${type === "A" ? "#10B98130" : "#818CF830"}`,
        }}
      >
        {type}
      </span>
    );

    return (
      <div className="flex flex-col gap-8">
        {/* ══ PRESUPUESTO GUM UNIFICADO — se muestra UNA sola vez ══ */}
        <div>
          <p
            className="text-[10px] uppercase tracking-widest font-semibold mb-1.5"
            style={{ color: "var(--text-muted)" }}
          >
            Presupuesto de Incertidumbre (GUM) — Fuentes
          </p>
          <div className="rounded-md overflow-hidden" style={{ border: bd }}>
            <table className="w-full text-xs text-left">
              <thead>
                <tr
                  style={{
                    backgroundColor: "var(--bg-app)",
                    borderBottom: bdStrong,
                  }}
                >
                  <th
                    className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold"
                    style={{ ...thMuted, width: 260, borderRight: bd }}
                  >
                    Fuente
                  </th>
                  <th
                    className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold text-center"
                    style={{ ...thMuted, width: 44, borderRight: bd }}
                  >
                    Tipo
                  </th>
                  <th
                    className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold"
                    style={{ ...thMuted, borderRight: bd }}
                  >
                    Distribución
                  </th>
                  <th
                    className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold text-right"
                    style={{ ...thMuted, borderRight: bd }}
                  >
                    u(xi) [µm]
                  </th>
                  <th
                    className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold text-right"
                    style={thMuted}
                  >
                    ν (g.l.)
                  </th>
                </tr>
              </thead>
              <tbody>
                {/* u(A) — one row per function */}
                {Object.entries(functions).map(([funcKey, funcPoints]) => {
                  if (!funcPoints?.length) return null;
                  const uASrc = funcPoints[0]?.uncertainty_sources?.find(
                    (s) => s.type === "A",
                  );
                  if (!uASrc) return null;
                  return (
                    <tr
                      key={`uA-${funcKey}`}
                      className="td-theme hover-bg transition-colors"
                      style={{ borderBottom: bd }}
                    >
                      <td
                        className="px-3 py-2 font-medium"
                        style={{ borderRight: bd, color: "var(--text-main)" }}
                      >
                        <span className="block">{uASrc.source_name}</span>
                        <span className="block text-[9px] opacity-50 font-normal font-mono truncate max-w-60">
                          {funcLabels[funcKey] ?? funcKey} — {uASrc.note}
                        </span>
                      </td>
                      <td
                        className="px-3 py-2 text-center"
                        style={{ borderRight: bd }}
                      >
                        {typeBadge("A")}
                      </td>
                      <td
                        className="px-3 py-2 text-[11px]"
                        style={{ borderRight: bd, color: "var(--text-muted)" }}
                      >
                        {uASrc.distribution}
                      </td>
                      <td
                        className="px-3 py-2 text-right font-mono font-semibold"
                        style={{ borderRight: bd, color: "var(--text-main)" }}
                      >
                        {typeof uASrc.standard_uncertainty === "number"
                          ? uASrc.standard_uncertainty.toFixed(4)
                          : "—"}
                      </td>
                      <td
                        className="px-3 py-2 text-right font-mono"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {uASrc.degrees_of_freedom ?? "∞"}
                      </td>
                    </tr>
                  );
                })}
                {/* Shared Type B sources */}
                {typeBSources.map((src, i: number) => (
                  <tr
                    key={`B-${i}`}
                    className="td-theme hover-bg transition-colors"
                    style={{ borderBottom: bd }}
                  >
                    <td
                      className="px-3 py-2 font-medium"
                      style={{ borderRight: bd, color: "var(--text-main)" }}
                    >
                      <span className="block">{src.source_name}</span>
                      {src.note && (
                        <span
                          className="block text-[9px] mt-0.5 opacity-50 font-normal font-mono truncate max-w-60"
                          title={src.note}
                        >
                          {src.note}
                        </span>
                      )}
                    </td>
                    <td
                      className="px-3 py-2 text-center"
                      style={{ borderRight: bd }}
                    >
                      {typeBadge("B")}
                    </td>
                    <td
                      className="px-3 py-2 text-[11px]"
                      style={{ borderRight: bd, color: "var(--text-muted)" }}
                    >
                      {src.distribution}
                    </td>
                    <td
                      className="px-3 py-2 text-right font-mono font-semibold"
                      style={{ borderRight: bd, color: "var(--text-main)" }}
                    >
                      {typeof src.standard_uncertainty === "number"
                        ? src.standard_uncertainty.toFixed(4)
                        : "—"}
                    </td>
                    <td
                      className="px-3 py-2 text-right font-mono"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {src.degrees_of_freedom ?? "∞"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* ══ RESULTADOS POR FUNCIÓN — sin repetir el presupuesto ══ */}
        {Object.entries(functions).map(([funcKey, funcPoints]) => {
          if (!funcPoints || funcPoints.length === 0) return null;
          return (
            <div key={funcKey}>
              <p
                className="text-[11px] font-bold uppercase tracking-widest mb-2"
                style={{ color: "var(--text-muted)" }}
              >
                {funcLabels[funcKey] ?? funcKey}
              </p>
              <VernierFunctionTable points={funcPoints} showBudget={false} />
            </div>
          );
        })}
      </div>
    );
  }

  // ── Standard instruments ──
  if (!points.length) return null;

  const first = points[0];

  // Unique sources from first point (constant across all points for balances)
  const sources: UncertaintySource[] = first?.uncertainty_sources || [];

  // Helper: check if a numeric extractor gives the same value for every point
  const isConstant = (fn: (pt: BudgetPoint) => number | undefined) => {
    const vals = points.map(fn);
    return vals.every((v) => v === vals[0]);
  };

  const ucConstant = isConstant((p) => p.combined_uncertainty);
  const kConstant = isConstant((p) => p.k_factor);
  const uConstant = isConstant((p) => p.expanded_uncertainty);

  const bd = "1px solid var(--border-color)";
  const bdStrong = "2px solid var(--border-color)";
  const thMuted = {
    color: "var(--text-muted)",
    borderColor: "var(--border-color)",
  };

  const typeBadge = (type: string) => (
    <span
      className="inline-block px-1.5 py-0.5 rounded text-[8px] font-bold uppercase"
      style={{
        backgroundColor:
          type === "A" ? "rgba(16,185,129,0.12)" : "rgba(99,102,241,0.12)",
        color: type === "A" ? "#10B981" : "#818CF8",
        border: `1px solid ${type === "A" ? "#10B98130" : "#818CF830"}`,
      }}
    >
      {type}
    </span>
  );

  // Rows that vary per point → shown in bottom section
  const varPerPoint = !uConstant; // If U differs, so does Error

  return (
    <div className="flex flex-col gap-4">
      {/* ══ TABLE 1: UNCERTAINTY BUDGET ══ */}
      <div>
        <p
          className="text-[10px] uppercase tracking-widest font-semibold mb-1.5"
          style={{ color: "var(--text-muted)" }}
        >
          Presupuesto de Incertidumbre (GUM)
        </p>
        <div className="rounded-md overflow-hidden" style={{ border: bd }}>
          <table className="w-full text-xs text-left">
            <thead>
              <tr
                style={{
                  backgroundColor: "var(--bg-app)",
                  borderBottom: bdStrong,
                }}
              >
                <th
                  className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold"
                  style={{ ...thMuted, width: 220, borderRight: bd }}
                >
                  Fuente
                </th>
                <th
                  className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold text-center"
                  style={{ ...thMuted, width: 44, borderRight: bd }}
                >
                  Tipo
                </th>
                <th
                  className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold"
                  style={{ ...thMuted, borderRight: bd }}
                >
                  Distribución
                </th>
                <th
                  className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold text-right"
                  style={{ ...thMuted, borderRight: bd }}
                >
                  u(xi) [{unit}]
                </th>
                <th
                  className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold text-right"
                  style={thMuted}
                >
                  ν (g.l.)
                </th>
              </tr>
            </thead>
            <tbody>
              {/* Uncertainty sources — values are constant, show once */}
              {sources.map((src, i: number) => (
                <tr
                  key={i}
                  className="td-theme hover-bg transition-colors"
                  style={{ borderBottom: bd }}
                >
                  <td
                    className="px-3 py-2 font-medium"
                    style={{ borderRight: bd, color: "var(--text-main)" }}
                  >
                    {src.source_name}
                  </td>
                  <td
                    className="px-3 py-2 text-center"
                    style={{ borderRight: bd }}
                  >
                    {typeBadge(src.type)}
                  </td>
                  <td
                    className="px-3 py-2 text-[11px]"
                    style={{ borderRight: bd, color: "var(--text-muted)" }}
                  >
                    {src.distribution}
                  </td>
                  <td
                    className="px-3 py-2 text-right font-mono font-semibold"
                    style={{ borderRight: bd, color: "var(--text-main)" }}
                  >
                    {typeof src.standard_uncertainty === "number"
                      ? src.standard_uncertainty.toFixed(5)
                      : "—"}
                  </td>
                  <td
                    className="px-3 py-2 text-right font-mono"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {src.degrees_of_freedom ?? "∞"}
                  </td>
                </tr>
              ))}

              {/* Divider */}
              <tr
                style={{
                  backgroundColor: "var(--bg-app)",
                  borderTop: bdStrong,
                  borderBottom: bd,
                }}
              >
                <td colSpan={5} className="px-3 py-0.5" />
              </tr>

              {/* u_c — show once if constant */}
              {ucConstant && (
                <tr className="td-theme" style={{ borderBottom: bd }}>
                  <td
                    className="px-3 py-2 font-semibold italic"
                    style={{ borderRight: bd, color: "var(--text-muted)" }}
                  >
                    u_c (Combinada)
                  </td>
                  <td className="px-3 py-2" style={{ borderRight: bd }} />
                  <td className="px-3 py-2" style={{ borderRight: bd }} />
                  <td
                    className="px-3 py-2 text-right font-mono font-bold"
                    style={{ borderRight: bd, color: "var(--text-main)" }}
                  >
                    {first.combined_uncertainty?.toFixed(5) ?? "—"}
                  </td>
                  <td
                    className="px-3 py-2 text-right font-mono"
                    style={{ color: "var(--text-muted)" }}
                  >
                    —
                  </td>
                </tr>
              )}

              {/* k — show once if constant */}
              {kConstant && (
                <tr
                  className="td-theme"
                  style={{
                    borderBottom: uConstant
                      ? `2px solid ${COLORS.primary}`
                      : bd,
                  }}
                >
                  <td
                    className="px-3 py-2 font-semibold italic"
                    style={{ borderRight: bd, color: "var(--text-muted)" }}
                  >
                    k (Factor de cobertura, 95.45%)
                  </td>
                  <td className="px-3 py-2" style={{ borderRight: bd }} />
                  <td className="px-3 py-2" style={{ borderRight: bd }} />
                  <td
                    className="px-3 py-2 text-right font-mono font-bold"
                    style={{ borderRight: bd, color: "var(--text-main)" }}
                  >
                    {first.k_factor?.toFixed(2) ?? "—"}
                  </td>
                  <td
                    className="px-3 py-2 text-right font-mono"
                    style={{ color: "var(--text-muted)" }}
                  >
                    —
                  </td>
                </tr>
              )}

              {/* U — show once in budget table if constant */}
              {uConstant && (
                <tr
                  style={{
                    backgroundColor: "rgba(255,165,38,0.06)",
                    borderTop: `2px solid ${COLORS.primary}`,
                  }}
                >
                  <td
                    className="px-3 py-2.5 font-bold"
                    style={{ borderRight: bd, color: COLORS.primary }}
                  >
                    U (Incertidumbre Expandida)
                  </td>
                  <td className="px-3 py-2.5" style={{ borderRight: bd }} />
                  <td className="px-3 py-2.5" style={{ borderRight: bd }} />
                  <td
                    className="px-3 py-2.5 text-right font-mono font-bold text-[13px]"
                    style={{ borderRight: bd, color: COLORS.primary }}
                  >
                    ± {first.expanded_uncertainty?.toFixed(4) ?? "—"}
                  </td>
                  <td
                    className="px-3 py-2.5 text-right font-mono"
                    style={{ color: "var(--text-muted)" }}
                  >
                    —
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ══ TABLE 2: PER-POINT RESULTS — transposed (points as columns) ══ */}
      <div>
        <p
          className="text-[10px] uppercase tracking-widest font-semibold mb-1.5"
          style={{ color: "var(--text-muted)" }}
        >
          Resultados por Punto Nominal
        </p>
        <div className="rounded-md overflow-hidden" style={{ border: bd }}>
          <table className="w-full text-xs">
            <thead>
              <tr
                style={{
                  backgroundColor: "var(--bg-app)",
                  borderBottom: bdStrong,
                }}
              >
                {/* Row-label header cell */}
                <th
                  className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold text-left"
                  style={{ ...thMuted, borderRight: bd, width: 160 }}
                >
                  Métrica
                </th>
                {/* One column per nominal point */}
                {points.map((pt, i: number) => (
                  <th
                    key={i}
                    className="px-3 py-2 text-[10px] font-bold text-center"
                    style={{
                      borderLeft: i > 0 ? bd : undefined,
                      color: COLORS.primary,
                      backgroundColor: "rgba(255,165,38,0.06)",
                    }}
                  >
                    {pt.nominal_value}{" "}
                    <span className="text-[9px] font-normal opacity-60">
                      {pt.unit ?? unit}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {/* ── Auto-detect instrument type from data shape ── */}
              {(() => {
                // Manometer-specific: has error_ascending / error_descending / hysteresis
                const hasDescending = points.some(
                  (p) => p.error_descending != null,
                );
                const hasHysteresis = points.some(
                  (p) => typeof p.hysteresis === "number" && p.hysteresis > 0,
                );
                const errorLabel = hasDescending
                  ? "Error ↑ (Asc.)"
                  : "Error (E)";
                const hasVarU = varPerPoint;

                return (
                  <>
                    {/* ROW: Error — "↑" label when descending also exists */}
                    <tr className="td-theme" style={{ borderBottom: bd }}>
                      <td
                        className="px-3 py-2.5 font-semibold"
                        style={{ borderRight: bd, color: "var(--text-muted)" }}
                      >
                        {errorLabel}
                      </td>
                      {points.map((pt, i: number) => (
                        <td
                          key={i}
                          className="px-3 py-2.5 text-center font-mono"
                          style={{
                            borderLeft: i > 0 ? bd : undefined,
                            color: "var(--text-main)",
                          }}
                        >
                          {typeof pt.error === "number"
                            ? pt.error.toFixed(4)
                            : "0.0000"}
                          <span className="text-[9px] opacity-50 ml-0.5">
                            {pt.unit ?? unit}
                          </span>
                        </td>
                      ))}
                    </tr>

                    {/* ROW: Error descendente — manómetros únicamente */}
                    {hasDescending && (
                      <tr className="td-theme" style={{ borderBottom: bd }}>
                        <td
                          className="px-3 py-2.5 font-semibold"
                          style={{
                            borderRight: bd,
                            color: "var(--text-muted)",
                          }}
                        >
                          Error ↓ (Desc.)
                        </td>
                        {points.map((pt, i: number) => (
                          <td
                            key={i}
                            className="px-3 py-2.5 text-center font-mono"
                            style={{
                              borderLeft: i > 0 ? bd : undefined,
                              color: "var(--text-main)",
                            }}
                          >
                            {pt.error_descending != null
                              ? Number(pt.error_descending).toFixed(4)
                              : "—"}
                            <span className="text-[9px] opacity-50 ml-0.5">
                              {pt.unit ?? unit}
                            </span>
                          </td>
                        ))}
                      </tr>
                    )}

                    {/* ROW: Histéresis — manómetros únicamente, resaltada en ámbar suave */}
                    {hasHysteresis && (
                      <tr
                        style={{
                          backgroundColor: "rgba(251,191,36,0.05)",
                          borderBottom: bd,
                        }}
                      >
                        <td
                          className="px-3 py-2.5 font-semibold"
                          style={{ borderRight: bd, color: "#D97706" }}
                        >
                          Histéresis (h)
                        </td>
                        {points.map((pt, i: number) => (
                          <td
                            key={i}
                            className="px-3 py-2.5 text-center font-mono font-semibold"
                            style={{
                              borderLeft: i > 0 ? bd : undefined,
                              color: "#D97706",
                            }}
                          >
                            {typeof pt.hysteresis === "number"
                              ? pt.hysteresis.toFixed(4)
                              : "—"}
                            <span className="text-[9px] font-normal opacity-60 ml-0.5">
                              {pt.unit ?? unit}
                            </span>
                          </td>
                        ))}
                      </tr>
                    )}

                    {/* ROW: u_c — only if it varies per point */}
                    {!ucConstant && (
                      <tr className="td-theme" style={{ borderBottom: bd }}>
                        <td
                          className="px-3 py-2.5 font-semibold"
                          style={{
                            borderRight: bd,
                            color: "var(--text-muted)",
                          }}
                        >
                          u_c (Combinada)
                        </td>
                        {points.map((pt, i: number) => (
                          <td
                            key={i}
                            className="px-3 py-2.5 text-center font-mono"
                            style={{
                              borderLeft: i > 0 ? bd : undefined,
                              color: "var(--text-main)",
                            }}
                          >
                            {pt.combined_uncertainty?.toFixed(5) ?? "—"}
                            <span className="text-[9px] opacity-50 ml-0.5">
                              {pt.unit ?? unit}
                            </span>
                          </td>
                        ))}
                      </tr>
                    )}

                    {/* ROW: k — only if it varies */}
                    {!kConstant && (
                      <tr className="td-theme" style={{ borderBottom: bd }}>
                        <td
                          className="px-3 py-2.5 font-semibold"
                          style={{
                            borderRight: bd,
                            color: "var(--text-muted)",
                          }}
                        >
                          k (Factor)
                        </td>
                        {points.map((pt, i: number) => (
                          <td
                            key={i}
                            className="px-3 py-2.5 text-center font-mono"
                            style={{
                              borderLeft: i > 0 ? bd : undefined,
                              color: "var(--text-main)",
                            }}
                          >
                            {pt.k_factor?.toFixed(2) ?? "—"}
                          </td>
                        ))}
                      </tr>
                    )}

                    {/* ROW: U expanded — only if it varies (e.g. when hysteresis differs per point) */}
                    {hasVarU && (
                      <tr
                        style={{
                          backgroundColor: "rgba(255,165,38,0.06)",
                          borderTop: `2px solid ${COLORS.primary}`,
                        }}
                      >
                        <td
                          className="px-3 py-2.5 font-bold"
                          style={{
                            borderRight: `1px solid ${COLORS.primary}40`,
                            color: COLORS.primary,
                          }}
                        >
                          U (Expandida)
                        </td>
                        {points.map((pt, i: number) => (
                          <td
                            key={i}
                            className="px-3 py-2.5 text-center font-mono font-bold"
                            style={{
                              borderLeft:
                                i > 0
                                  ? `1px solid ${COLORS.primary}40`
                                  : undefined,
                              color: COLORS.primary,
                            }}
                          >
                            ± {pt.expanded_uncertainty?.toFixed(4) ?? "—"}
                            <span className="text-[10px] font-normal opacity-60 ml-0.5">
                              {pt.unit ?? unit}
                            </span>
                          </td>
                        ))}
                      </tr>
                    )}
                  </>
                );
              })()}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/* ─── VernierFunctionTable ───────────────────────────────── */
/* Renders results for a single Vernier function (ext/int/depth). */
/* The backend returns values in µm internally; we show both µm and mm. */
function VernierFunctionTable({
  points,
  showBudget = true,
}: {
  points: BudgetPoint[];
  showBudget?: boolean;
}) {
  if (!points || points.length === 0) return null;

  const first = points[0];
  const sources: UncertaintySource[] = first?.uncertainty_sources || [];

  const bd = "1px solid var(--border-color)";
  const bdStrong = "2px solid var(--border-color)";
  const thMuted = {
    color: "var(--text-muted)",
    borderColor: "var(--border-color)",
  };

  const typeBadge = (type: string) => (
    <span
      className="inline-block px-1.5 py-0.5 rounded text-[8px] font-bold uppercase"
      style={{
        backgroundColor:
          type === "A" ? "rgba(16,185,129,0.12)" : "rgba(99,102,241,0.12)",
        color: type === "A" ? "#10B981" : "#818CF8",
        border: `1px solid ${type === "A" ? "#10B98130" : "#818CF830"}`,
      }}
    >
      {type}
    </span>
  );

  return (
    <div className="flex flex-col gap-4">
      {/* ══ TABLE 1: BUDGET (only when not suppressed by parent) ══ */}
      {showBudget && (
        <div>
          <p
            className="text-[10px] uppercase tracking-widest font-semibold mb-1.5"
            style={{ color: "var(--text-muted)" }}
          >
            Presupuesto de Incertidumbre (GUM) — Fuentes
          </p>
          <div className="rounded-md overflow-hidden" style={{ border: bd }}>
            <table className="w-full text-xs text-left">
              <thead>
                <tr
                  style={{
                    backgroundColor: "var(--bg-app)",
                    borderBottom: bdStrong,
                  }}
                >
                  <th
                    className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold"
                    style={{ ...thMuted, width: 260, borderRight: bd }}
                  >
                    Fuente
                  </th>
                  <th
                    className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold text-center"
                    style={{ ...thMuted, width: 44, borderRight: bd }}
                  >
                    Tipo
                  </th>
                  <th
                    className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold"
                    style={{ ...thMuted, borderRight: bd }}
                  >
                    Distribución
                  </th>
                  <th
                    className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold text-right"
                    style={{ ...thMuted, borderRight: bd }}
                  >
                    u(xi) [µm]
                  </th>
                  <th
                    className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold text-right"
                    style={thMuted}
                  >
                    ν (g.l.)
                  </th>
                </tr>
              </thead>
              <tbody>
                {sources.map((src, i: number) => (
                  <tr
                    key={i}
                    className="td-theme hover-bg transition-colors"
                    style={{ borderBottom: bd }}
                  >
                    <td
                      className="px-3 py-2 font-medium"
                      style={{ borderRight: bd, color: "var(--text-main)" }}
                    >
                      <span className="block">{src.source_name}</span>
                      {src.note && (
                        <span
                          className="block text-[9px] mt-0.5 opacity-50 font-normal font-mono truncate max-w-60"
                          title={src.note}
                        >
                          {src.note}
                        </span>
                      )}
                    </td>
                    <td
                      className="px-3 py-2 text-center"
                      style={{ borderRight: bd }}
                    >
                      {typeBadge(src.type)}
                    </td>
                    <td
                      className="px-3 py-2 text-[11px]"
                      style={{ borderRight: bd, color: "var(--text-muted)" }}
                    >
                      {src.distribution}
                    </td>
                    <td
                      className="px-3 py-2 text-right font-mono font-semibold"
                      style={{ borderRight: bd, color: "var(--text-main)" }}
                    >
                      {typeof src.standard_uncertainty === "number"
                        ? src.standard_uncertainty.toFixed(4)
                        : "—"}
                    </td>
                    <td
                      className="px-3 py-2 text-right font-mono"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {src.degrees_of_freedom ?? "∞"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ══ TABLE 2: PER-POINT RESULTS — transposed (points as columns) ══ */}
      <div>
        <p
          className="text-[10px] uppercase tracking-widest font-semibold mb-1.5"
          style={{ color: "var(--text-muted)" }}
        >
          Resultados por Punto Nominal
        </p>
        <div className="rounded-md overflow-hidden" style={{ border: bd }}>
          <table className="w-full text-xs">
            <thead>
              <tr
                style={{
                  backgroundColor: "var(--bg-app)",
                  borderBottom: bdStrong,
                }}
              >
                <th
                  className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold text-left"
                  style={{ ...thMuted, borderRight: bd, width: 160 }}
                >
                  Métrica
                </th>
                {points.map((pt, i: number) => (
                  <th
                    key={i}
                    className="px-3 py-2 text-[10px] font-bold text-center"
                    style={{
                      borderLeft: i > 0 ? bd : undefined,
                      color: COLORS.primary,
                      backgroundColor: "rgba(255,165,38,0.06)",
                    }}
                  >
                    {pt.nominal_value}{" "}
                    <span className="text-[9px] font-normal opacity-60">
                      mm
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {/* Long. patrón (mm) */}
              <tr className="td-theme" style={{ borderBottom: bd }}>
                <td
                  className="px-3 py-2 font-semibold"
                  style={{ borderRight: bd, color: "var(--text-muted)" }}
                >
                  Patrón l_p (mm)
                </td>
                {points.map((pt, i: number) => (
                  <td
                    key={i}
                    className="px-3 py-2 text-center font-mono"
                    style={{
                      borderLeft: i > 0 ? bd : undefined,
                      color: "var(--text-main)",
                    }}
                  >
                    {pt.standard_length_mm?.toFixed(4) ?? "—"}
                  </td>
                ))}
              </tr>

              {/* Media l̄_j (mm) */}
              <tr className="td-theme" style={{ borderBottom: bd }}>
                <td
                  className="px-3 py-2 font-semibold"
                  style={{ borderRight: bd, color: "var(--text-muted)" }}
                >
                  Media l̄_j (mm)
                </td>
                {points.map((pt, i: number) => (
                  <td
                    key={i}
                    className="px-3 py-2 text-center font-mono"
                    style={{
                      borderLeft: i > 0 ? bd : undefined,
                      color: "var(--text-main)",
                    }}
                  >
                    {pt.mean_mm?.toFixed(4) ?? "—"}
                  </td>
                ))}
              </tr>

              {/* Desviación D_j (µm) */}
              <tr className="td-theme" style={{ borderBottom: bd }}>
                <td
                  className="px-3 py-2 font-semibold"
                  style={{ borderRight: bd, color: "var(--text-muted)" }}
                >
                  Desv. D_j (µm)
                </td>
                {points.map((pt, i: number) => (
                  <td
                    key={i}
                    className="px-3 py-2 text-center font-mono font-semibold"
                    style={{
                      borderLeft: i > 0 ? bd : undefined,
                      color: "var(--text-main)",
                    }}
                  >
                    {typeof pt.deviation_um === "number"
                      ? (pt.deviation_um >= 0 ? "+" : "") +
                        pt.deviation_um.toFixed(2)
                      : "—"}
                    <span className="text-[9px] opacity-50 ml-0.5">µm</span>
                  </td>
                ))}
              </tr>

              {/* s_j (µm) */}
              <tr className="td-theme" style={{ borderBottom: bd }}>
                <td
                  className="px-3 py-2 font-semibold"
                  style={{ borderRight: bd, color: "var(--text-muted)" }}
                >
                  Desv. típica s_j (µm)
                </td>
                {points.map((pt, i: number) => (
                  <td
                    key={i}
                    className="px-3 py-2 text-center font-mono"
                    style={{
                      borderLeft: i > 0 ? bd : undefined,
                      color: "var(--text-muted)",
                    }}
                  >
                    {pt.std_deviation_um?.toFixed(2) ?? "—"}
                    <span className="text-[9px] opacity-50 ml-0.5">µm</span>
                  </td>
                ))}
              </tr>

              {/* n lecturas */}
              <tr className="td-theme" style={{ borderBottom: bd }}>
                <td
                  className="px-3 py-2 font-semibold"
                  style={{ borderRight: bd, color: "var(--text-muted)" }}
                >
                  n (lecturas)
                </td>
                {points.map((pt, i: number) => (
                  <td
                    key={i}
                    className="px-3 py-2 text-center font-mono"
                    style={{
                      borderLeft: i > 0 ? bd : undefined,
                      color: "var(--text-muted)",
                    }}
                  >
                    {pt.n_readings ?? "—"}
                  </td>
                ))}
              </tr>

              {/* u_c */}
              <tr className="td-theme" style={{ borderBottom: bd }}>
                <td
                  className="px-3 py-2 font-semibold italic"
                  style={{ borderRight: bd, color: "var(--text-muted)" }}
                >
                  u_c (µm)
                </td>
                {points.map((pt, i: number) => (
                  <td
                    key={i}
                    className="px-3 py-2 text-center font-mono"
                    style={{
                      borderLeft: i > 0 ? bd : undefined,
                      color: "var(--text-main)",
                    }}
                  >
                    {pt.combined_uncertainty_um?.toFixed(3) ?? "—"}
                  </td>
                ))}
              </tr>

              {/* k (ν_eff) */}
              <tr className="td-theme" style={{ borderBottom: bd }}>
                <td
                  className="px-3 py-2 font-semibold italic"
                  style={{ borderRight: bd, color: "var(--text-muted)" }}
                >
                  k (Welch-S.)
                </td>
                {points.map((pt, i: number) => (
                  <td
                    key={i}
                    className="px-3 py-2 text-center font-mono"
                    style={{
                      borderLeft: i > 0 ? bd : undefined,
                      color: "var(--text-main)",
                    }}
                  >
                    {pt.k_factor?.toFixed(2) ?? "—"}
                  </td>
                ))}
              </tr>

              {/* U expanded — highlighted row */}
              <tr
                style={{
                  backgroundColor: "rgba(255,165,38,0.06)",
                  borderTop: `2px solid ${COLORS.primary}`,
                }}
              >
                <td
                  className="px-3 py-2.5 font-bold"
                  style={{
                    borderRight: `1px solid ${COLORS.primary}40`,
                    color: COLORS.primary,
                  }}
                >
                  U (µm) / U (mm)
                </td>
                {points.map((pt, i: number) => (
                  <td
                    key={i}
                    className="px-3 py-2.5 text-center font-mono font-bold"
                    style={{
                      borderLeft:
                        i > 0 ? `1px solid ${COLORS.primary}40` : undefined,
                      color: COLORS.primary,
                    }}
                  >
                    ± {pt.expanded_uncertainty_um?.toFixed(2) ?? "—"} µm
                    <span className="block text-[9px] font-normal opacity-70 mt-0.5">
                      = {pt.expanded_uncertainty_mm?.toFixed(4) ?? "—"} mm
                    </span>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/* ─── Formula data per procedure ──────────────────────────── */
type FEntry = { name: string; expr: React.ReactNode; desc: string };
type FGroup = { title: string; accent?: string; entries: FEntry[] };

const GUM_COMMON: FGroup[] = [
  {
    title: "Incertidumbre Tipo A",
    entries: [
      {
        name: "Desviación estándar",
        expr: (
          <>
            <i>s</i> = √[Σ(<i>x</i>
            <sub>i</sub> − <i>x̄</i>)² / (<i>n</i>−1)]
          </>
        ),
        desc: "xᵢ = lectura i-ésima, x̄ = media aritmética, n = número de lecturas repetidas.",
      },
      {
        name: "Incertidumbre Tipo A",
        expr: (
          <>
            <i>u</i>
            <sub>A</sub> = <i>s</i> / √<i>n</i>
          </>
        ),
        desc: "Distribución normal. Grados de libertad νₐ = n − 1.",
      },
    ],
  },
  {
    title: "Incertidumbre Tipo B",
    entries: [
      {
        name: "Resolución del instrumento",
        expr: (
          <>
            <i>u</i>
            <sub>B1</sub> = <i>a</i> / (2√3)
          </>
        ),
        desc: "Distribución rectangular. a = resolución mínima del instrumento. ν₁ → ∞.",
      },
      {
        name: "Incertidumbre del patrón",
        expr: (
          <>
            <i>u</i>
            <sub>B2</sub> = <i>U</i>
            <sub>p</sub> / <i>k</i>
          </>
        ),
        desc: "U_p y k tomados del certificado de calibración. Distribución normal. ν₂ → ∞.",
      },
    ],
  },
  {
    title: "Combinada · Welch-Satterthwaite · Expandida",
    entries: [
      {
        name: "Incertidumbre combinada",
        expr: (
          <>
            <i>u</i>
            <sub>c</sub> = √(<i>u</i>
            <sub>A</sub>² + <i>u</i>
            <sub>B1</sub>² + <i>u</i>
            <sub>B2</sub>²)
          </>
        ),
        desc: "Suma en cuadratura de todas las componentes de incertidumbre estándar.",
      },
      {
        name: "Welch-Satterthwaite",
        expr: (
          <>
            <i>ν</i>
            <sub>eff</sub> = <i>u</i>
            <sub>c</sub>⁴ / Σ(<i>u</i>
            <sub>i</sub>⁴ / <i>ν</i>
            <sub>i</sub>)
          </>
        ),
        desc: "Grados de libertad efectivos. Determina el factor de cobertura k de t-Student.",
      },
      {
        name: "Incertidumbre expandida",
        expr: (
          <>
            <i>U</i> = <i>k</i>(<i>ν</i>
            <sub>eff</sub>) × <i>u</i>
            <sub>c</sub>
          </>
        ),
        desc: "k de tabla t-Student al 95.45% de probabilidad de cobertura (≈ 2σ).",
      },
    ],
  },
];

const PROC_FORMULAS: Record<string, FGroup[]> = {
  "ME-005": [
    {
      title: "Error de Indicación — Balanza de Alta Precisión",
      accent: C.accent,
      entries: [
        {
          name: "Error de indicación",
          expr: (
            <>
              <i>E</i>
              <sub>i</sub> = <i>L</i>
              <sub>i</sub> − <i>P</i>
              <sub>i</sub>
            </>
          ),
          desc: "Lᵢ = lectura del instrumento, Pᵢ = valor nominal del patrón en el punto i.",
        },
        {
          name: "Corrección",
          expr: (
            <>
              <i>C</i>
              <sub>i</sub> = <i>P</i>
              <sub>i</sub> − <i>L</i>
              <sub>i</sub>
            </>
          ),
          desc: "Corrección a aplicar a la lectura para obtener el valor convencionalmente verdadero.",
        },
        {
          name: "Criterio EMA",
          expr: (
            <>
              <i>|E</i>
              <sub>i</sub>
              <i>|</i> ≤ EMA
            </>
          ),
          desc: "El error debe ser menor o igual al Error Máximo Admisible según la clase metrológica.",
        },
      ],
    },
  ],
  "ME-003": [
    {
      title: "Error e Histéresis — Manómetro",
      accent: C.accent,
      entries: [
        {
          name: "Error de indicación",
          expr: (
            <>
              <i>E</i>
              <sub>i</sub> = <i>L</i>
              <sub>i</sub> − <i>P</i>
              <sub>i</sub>
            </>
          ),
          desc: "Lᵢ = presión indicada, Pᵢ = presión del patrón en el punto i.",
        },
        {
          name: "Histéresis",
          expr: (
            <>
              <i>H</i>
              <sub>i</sub> = |<i>L</i>
              <sub>asc,i</sub> − <i>L</i>
              <sub>desc,i</sub>|
            </>
          ),
          desc: "Diferencia absoluta entre lectura ascendente y descendente en el mismo punto.",
        },
        {
          name: "Error de clase",
          expr: (
            <>
              <i>|E</i>
              <sub>i</sub>
              <i>|</i> ≤ <i>f</i> × FE / 100
            </>
          ),
          desc: "f = clase del instrumento (%), FE = fondo de escala. Según EN 837-1.",
        },
      ],
    },
  ],
  "DIM-001": [
    {
      title: "Error de Medición — Pie de Rey / Vernier",
      accent: C.accent,
      entries: [
        {
          name: "Error por función",
          expr: (
            <>
              <i>E</i>
              <sub>i,j</sub> = <i>L</i>
              <sub>i,j</sub> − <i>V</i>
              <sub>ref,j</sub>
            </>
          ),
          desc: "i = punto de calibración, j = función (exterior / interior / profundidad). V_ref = bloque patrón.",
        },
        {
          name: "Peor caso Tipo A",
          expr: (
            <>
              <i>s</i>
              <sub>j</sub> = max(<i>s</i>
              <sub>ext</sub>, <i>s</i>
              <sub>int</sub>, <i>s</i>
              <sub>prof</sub>)
            </>
          ),
          desc: "Se usa la mayor desviación estándar entre las tres funciones (criterio conservador GUM).",
        },
      ],
    },
  ],
  "ISO-6789": [
    {
      title: "Error Relativo — Llave Dinamométrica",
      accent: C.accent,
      entries: [
        {
          name: "Error relativo",
          expr: (
            <>
              <i>e</i>
              <sub>i</sub> = ((<i>L</i>
              <sub>i</sub> − <i>P</i>
              <sub>i</sub>) / <i>P</i>
              <sub>i</sub>) × 100%
            </>
          ),
          desc: "Lᵢ = par indicado por el instrumento, Pᵢ = par del patrón.",
        },
        {
          name: "Criterio ISO 6789",
          expr: (
            <>
              <i>|e</i>
              <sub>i</sub>
              <i>|</i> ≤ 4% (T.I) ó ≤ 6% (T.II)
            </>
          ),
          desc: "Tipo I: llave de ajuste. Tipo II: llave de señal fija. Según ISO 6789-1:2017.",
        },
      ],
    },
  ],
  "EL-001": [
    {
      title: "Error de Indicación — Multímetro Digital",
      accent: C.accent,
      entries: [
        {
          name: "Error absoluto",
          expr: (
            <>
              <i>E</i>
              <sub>i</sub> = <i>L</i>
              <sub>i</sub> − <i>V</i>
              <sub>ref,i</sub>
            </>
          ),
          desc: "Lᵢ = lectura del multímetro, V_ref = valor del calibrador de proceso.",
        },
        {
          name: "Error de especificación",
          expr: (
            <>
              <i>E</i>
              <sub>esp</sub> = ±(<i>a</i>% · Lect. + <i>b</i> dígitos)
            </>
          ),
          desc: "a y b según hoja de especificaciones del fabricante para el rango y función activos.",
        },
      ],
    },
  ],
  "M-LAB-01": [
    {
      title: "Error de Indicación — Termohigrómetro",
      accent: C.accent,
      entries: [
        {
          name: "Error de temperatura",
          expr: (
            <>
              <i>E</i>
              <sub>T,i</sub> = <i>T</i>
              <sub>ind,i</sub> − <i>T</i>
              <sub>ref,i</sub>
            </>
          ),
          desc: "T_ind = temperatura indicada, T_ref = sensor SPRT / termómetro patrón.",
        },
        {
          name: "Error de humedad relativa",
          expr: (
            <>
              <i>E</i>
              <sub>HR,i</sub> = <i>HR</i>
              <sub>ind,i</sub> − <i>HR</i>
              <sub>ref,i</sub>
            </>
          ),
          desc: "HR_ind = humedad indicada, HR_ref = generador de humedad / psicrómetro de referencia.",
        },
      ],
    },
  ],
};

function TraceabilityAccordion({ procedureCode }: { procedureCode: string }) {
  const [open, setOpen] = useState(false);
  const specific = PROC_FORMULAS[procedureCode] ?? [];
  const groups = [...specific, ...GUM_COMMON];
  const total = groups.reduce((a, g) => a + g.entries.length, 0);
  return (
    <div
      className="rounded-md mt-4"
      style={{ border: "1px solid var(--border-color)" }}
    >
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between p-3 text-xs font-semibold hover-bg transition-colors"
        style={{ color: "var(--text-muted)" }}
      >
        <span className="flex items-center gap-2">
          <BookOpen size={14} /> Trazabilidad y Fórmulas GUM
          <span
            className="text-[9px] px-1.5 py-0.5 rounded-full font-mono"
            style={{ backgroundColor: `${C.accent}20`, color: C.accent }}
          >
            {total} fórmulas
          </span>
        </span>
        <motion.div
          animate={{ rotate: open ? 180 : 0 }}
          transition={{ duration: 0.2 }}
        >
          <ChevronDown size={14} />
        </motion.div>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
            style={{ backgroundColor: "var(--bg-hover)" }}
          >
            <div
              className="p-4 space-y-6"
              style={{ borderTop: "1px solid var(--border-color)" }}
            >
              {groups.map((group, gi) => (
                <div key={gi}>
                  <div className="flex items-center gap-2 mb-3">
                    <span
                      className="h-px flex-1"
                      style={{
                        backgroundColor: `${group.accent ?? "var(--border-color)"}50`,
                      }}
                    />
                    <h5
                      className="text-[9px] uppercase font-bold tracking-widest whitespace-nowrap"
                      style={{ color: group.accent ?? "var(--text-muted)" }}
                    >
                      {group.title}
                    </h5>
                    <span
                      className="h-px flex-1"
                      style={{
                        backgroundColor: `${group.accent ?? "var(--border-color)"}50`,
                      }}
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {group.entries.map((f, fi) => (
                      <FormulaCard
                        key={fi}
                        name={f.name}
                        expr={f.expr}
                        desc={f.desc}
                        accent={group.accent}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function FormulaCard({
  name,
  expr,
  desc,
  accent,
}: {
  name: string;
  expr: React.ReactNode;
  desc: string;
  accent?: string;
}) {
  return (
    <div
      className="rounded-md p-3 space-y-2 flex flex-col"
      style={{
        backgroundColor: "var(--bg-app)",
        border: `1px solid ${accent ? accent + "30" : "var(--border-color)"}`,
      }}
    >
      <p
        className="text-[10px] font-semibold leading-snug"
        style={{ color: "var(--text-main)" }}
      >
        {name}
      </p>
      <div
        className="py-2.5 px-3 rounded text-center flex-1 flex items-center justify-center"
        style={{
          backgroundColor: "var(--bg-hover)",
          border: "1px solid var(--border-color)",
        }}
      >
        <span
          className="font-mono text-[12px] italic"
          style={{
            color: accent ?? "var(--text-main)",
            letterSpacing: "0.01em",
          }}
        >
          {expr}
        </span>
      </div>
      <p
        className="text-[9px] leading-relaxed"
        style={{ color: "var(--text-muted)" }}
      >
        {desc}
      </p>
    </div>
  );
}
