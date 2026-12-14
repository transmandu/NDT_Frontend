"use client";

/**
 * Shared CalibrationReview component.
 *
 * Displays the full audit view for a calibration session:
 *  - General data (instrument, procedure, ambient conditions)
 *  - Uncertainty results table
 *  - Expandable full GUM calculation procedure (AuditMathBreakdown)
 *  - Approve / Reject actions (visible only to auditor/admin when status = pending_review)
 *  - Rejection modal with mandatory reason textarea (ISO 17025)
 *
 * Props:
 *  - id: number          — calibration session id
 *  - onBack: () => void  — callback fired after approve/reject or when user clicks "Volver"
 */

import { useState } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/api";
import type {
  CalibrationSession,
  Standard,
  StandardSnapshot,
  UncertaintySource,
} from "@/types/calibration";
import { formatMeasured, formatUncertainty } from "@/lib/metrologyFormat";
import { fmtDate } from "@/utils/formatters";
import { isSameCategory } from "@/lib/categoryUtils";
import { nextConformityRowKey } from "@/lib/conformityRowKey";
import {
  TORQUE_UNITS,
  convertTorque,
  convertTorquePoint,
  tryParseTorqueUnit,
} from "@/lib/torqueUnits";
import { MathText, DegreesOfFreedom } from "@/components/calibration/MathText";
import {
  RESULT_COLUMNS,
  resolveTableType,
  type BudgetPointWithFunction,
} from "@/components/calibration/resultsTableConfig";
import toast from "react-hot-toast";
import { useAuthStore } from "@/stores/authStore";
import {
  ArrowLeft,
  XCircle,
  ClipboardCheck,
  BookOpen,
  ChevronDown,
  Minimize2,
  Sigma,
  Loader2,
  Download,
  FileCheck,
  Eye,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import AuditMathBreakdown from "@/components/calibration/AuditMathBreakdown";

import { C } from "@/lib/colors";

// Legacy alias so JSX below requires no changes
const COLORS = { primary: C.primary, success: C.success, danger: C.danger };

/* ══════════════════════════════════════════════════════════ */
/*  Main Component                                            */
/* ══════════════════════════════════════════════════════════ */
export default function CalibrationReview({
  id,
  onBack,
}: {
  id: number;
  onBack: () => void;
}) {
  const [showProcedure, setShowProcedure] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [approvedCertId, setApprovedCertId] = useState<number | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  // Torque only: display unit override for the results view. null = use the
  // session's persisted report unit.
  const [displayUnitOverride, setDisplayUnitOverride] = useState<string | null>(
    null,
  );
  const user = useAuthStore((s) => s.user);
  const queryClient = useQueryClient();

  const { data: session, isLoading: loading } = useQuery<CalibrationSession>({
    queryKey: ["calibrationSession", id],
    queryFn: () => api.get(`/calibration/sessions/${id}`).then((r) => r.data),
  });

  const isAuditor = user?.role === "auditor" || user?.role === "admin";
  const isPending = session?.status === "pending_review";

  const handleApprove = async () => {
    setActionLoading(true);
    try {
      const res = await api.post(`/calibration/sessions/${id}/approvals`);
      const { certificate_id, pdf_ready } = res.data;
      queryClient.invalidateQueries({ queryKey: ["calibrationSessions"] });
      queryClient.invalidateQueries({ queryKey: ["calibrationSession", id] });
      queryClient.invalidateQueries({ queryKey: ["certificates"] });
      if (certificate_id && pdf_ready) {
        setApprovedCertId(certificate_id);
        toast.success("Sesion aprobada - certificado generado");
      } else {
        toast.success("Sesion aprobada - certificado emitido");
        onBack();
      }
    } catch (err: unknown) {
      const axiosErr = err as { userMessage?: string };
      toast.error(axiosErr.userMessage || "Error al aprobar la sesion");
    } finally {
      setActionLoading(false);
    }
  };

  const handlePreviewCert = async () => {
    // Se abre la pestaña de inmediato (sincrónico con el clic) para que el
    // navegador no la bloquee como popup — si se abre después del `await`
    // pierde la asociación con el gesto del usuario y se bloquea en silencio.
    const previewWindow = window.open("", "_blank");
    setPreviewing(true);
    try {
      const res = await api.get(
        `/calibration/sessions/${id}/certificates/preview`,
        { responseType: "blob" },
      );
      const url = window.URL.createObjectURL(
        new Blob([res.data], { type: "application/pdf" }),
      );
      if (previewWindow) {
        previewWindow.location.href = url;
      } else {
        toast.error(
          "El navegador bloqueó la ventana emergente. Habilite los pop-ups para este sitio e intente de nuevo.",
        );
      }
    } catch (err: unknown) {
      previewWindow?.close();
      const axiosErr = err as { userMessage?: string };
      toast.error(
        axiosErr.userMessage || "Error al generar la vista previa",
      );
    } finally {
      setPreviewing(false);
    }
  };

  const handleDownloadCert = async (certId: number, certNumber?: string) => {
    setDownloading(true);
    try {
      const res = await api.get(`/certificates/${certId}/download`, {
        responseType: "blob",
      });
      const url = window.URL.createObjectURL(
        new Blob([res.data], { type: "application/pdf" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `${certNumber || `CERT-${certId}`}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err: unknown) {
      const axiosErr = err as { userMessage?: string };
      toast.error(axiosErr.userMessage || "Error al descargar el certificado");
    } finally {
      setDownloading(false);
    }
  };

  const handleReject = async (reason: string) => {
    setActionLoading(true);
    try {
      await api.post(`/calibration/sessions/${id}/rejections`, { reason });
      queryClient.invalidateQueries({ queryKey: ["calibrationSessions"] });
      queryClient.invalidateQueries({ queryKey: ["calibrationSession", id] });
      toast.success("Sesion rechazada - el tecnico fue notificado");
      onBack();
    } catch (err: unknown) {
      const axiosErr = err as { userMessage?: string };
      toast.error(axiosErr.userMessage || "Error al rechazar la sesion");
    } finally {
      setActionLoading(false);
      setRejectOpen(false);
    }
  };

  // Torque only: switch the results display unit. The conversion is always
  // applied client-side (view); additionally, when the session is still
  // mutable (draft/rejected) the choice is persisted as the new report unit.
  const sessionMutable =
    session?.status === "draft" || session?.status === "rejected";
  const handleUnitChange = async (unit: string) => {
    setDisplayUnitOverride(unit);
    if (!session || !sessionMutable) return;
    try {
      await api.put(`/calibration/sessions/${session.id}`, {
        report_unit: unit,
      });
      queryClient.invalidateQueries({
        queryKey: ["calibrationSession", id],
      });
      toast.success(`Unidad de informe actualizada a ${unit}`);
    } catch (err: unknown) {
      const axiosErr = err as { userMessage?: string };
      toast.error(
        axiosErr.userMessage || "No se pudo actualizar la unidad de informe",
      );
    }
  };

  /* ── Flatten results from any strategy shape ── */
  const allResults: BudgetPointWithFunction[] = (() => {
    if (!session) return [];
    const source = session.calculated_results || session.final_results;
    if (!source) return [];
    if (source.functions) {
      const flat: BudgetPointWithFunction[] = [];
      for (const [funcKey, points] of Object.entries(source.functions)) {
        for (const pt of points) {
          // Preserve the strategy-emitted function when present (e.g. thermohygrometer
          // emits 'Temperatura'/'Humedad' inside the point itself, not as the grouping key).
          flat.push({ ...pt, function: pt.function ?? funcKey });
        }
      }
      return flat;
    }
    if (source.points) return source.points;
    return [];
  })();

  /* ── Resolve table layout and primary unit from the session ── */
  const tableType = resolveTableType(
    (session?.procedure_schema?.category ?? session?.category) as
      | string
      | undefined,
    session?.procedure_schema?.code,
  );

  /* ── Torque units ──────────────────────────────────────────────────────
   * The calculation runs in the reading unit (what the technician read on the
   * transducer). The results view displays in the report unit (what the
   * certificate uses), and the values are converted here — raw, never rounded
   * — with exact SI factors. The conformity verdict was already evaluated by
   * the backend in the calculation unit and is never re-computed after the
   * conversion (ISO/IEC 17025 §7.8.6).
   */
  const isTorque = isSameCategory(
    (session?.procedure_schema?.category ?? session?.category) as
      | string
      | undefined,
    "torque",
  );
  const instrumentUnitLabel = session?.instrument?.unit ?? "";
  const calcUnitLabel =
    session?.effective_reading_unit ||
    session?.calculated_results?.unit ||
    session?.final_results?.unit ||
    instrumentUnitLabel ||
    "";
  const reportUnitLabel =
    session?.effective_report_unit || instrumentUnitLabel || "";
  const activeDisplayLabel = isTorque
    ? (displayUnitOverride ?? reportUnitLabel)
    : calcUnitLabel;

  const calcUnit = isTorque ? tryParseTorqueUnit(calcUnitLabel) : null;
  const displayUnit = isTorque ? tryParseTorqueUnit(activeDisplayLabel) : null;
  const instrumentUnit = isTorque ? tryParseTorqueUnit(instrumentUnitLabel) : null;

  // Displayed results: reading unit → display unit (torque only). Always maps
  // so `display_resolution` (coarser of converted resolution and U decimal
  // place) is attached even when both units coincide.
  const displayResults: BudgetPointWithFunction[] =
    isTorque && calcUnit && displayUnit
      ? allResults.map((p) =>
          convertTorquePoint(
            p,
            calcUnit,
            displayUnit,
            session?.instrument?.resolution != null && instrumentUnit
              ? convertTorque(
                  session.instrument.resolution,
                  instrumentUnit,
                  displayUnit,
                )
              : null,
          ),
        )
      : allResults;

  const tableUnit = isTorque ? activeDisplayLabel : calcUnitLabel;
  const tableResolution = (() => {
    const res = session?.instrument?.resolution ?? null;
    if (!isTorque || !instrumentUnit || !displayUnit || res === null) return res;
    return convertTorque(res, instrumentUnit, displayUnit);
  })();
  // EMP is an instrument spec:
  // - For torque (ISO 6789), EMP is stored as a percentage (%) of the nominal value per point.
  // - For all other instruments, EMP is in the instrument's native unit.
  const displayEmp = session?.instrument?.emp ?? null;

  const hasDetailedSources = allResults.some(
    (r) => (r.uncertainty_sources?.length ?? 0) > 0,
  );

  // ── Unified GUM budget (shown once, between sections 1 and 2) ──
  const sharedBudget = (() => {
    if (!hasDetailedSources) return null;
    const firstWithSrc = allResults.find(
      (r) => (r.uncertainty_sources?.length ?? 0) > 0,
    );
    if (!firstWithSrc) return null;
    const typeBSources: UncertaintySource[] = (
      firstWithSrc.uncertainty_sources ?? []
    ).filter((s) => s.type === "B");
    const funcMap: Record<
      string,
      { label: string | undefined; source: UncertaintySource }
    > = {};
    for (const r of allResults) {
      const key = r.function ?? "__single__";
      if (!funcMap[key]) {
        const uA = (r.uncertainty_sources ?? []).find((s) => s.type === "A");
        if (uA) funcMap[key] = { label: r.function, source: uA };
      }
    }
    return { typeBSources, uAPerFunc: Object.values(funcMap) };
  })();

  /* ── Loading skeleton ── */
  if (loading)
    return (
      <div
        className="flex items-center justify-center h-64 gap-2 text-xs"
        style={{ color: "var(--text-muted)" }}
      >
        <Loader2 size={16} className="animate-spin" /> Cargando sesión de
        calibración…
      </div>
    );

  if (!session)
    return (
      <div
        className="flex items-center justify-center h-64 text-xs"
        style={{ color: "var(--text-muted)" }}
      >
        Sesión no encontrada.
      </div>
    );

  /* ────────────────────────────────────────────────────────── */
  return (
    <div className="w-full space-y-5 animate-fadeIn max-w-350 mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-2">
        <button
          onClick={onBack}
          className="flex items-center gap-1 text-xs hover:underline transition-colors cursor-pointer"
          style={{ color: "var(--text-muted)" }}
        >
          <ArrowLeft size={14} /> Volver a Bandeja
        </button>
        <div className="flex items-center gap-2">
          {session.status === "approved" && (
            <span
              className="px-2 py-1 rounded text-[10px] font-bold uppercase tracking-widest"
              style={{
                backgroundColor: "#10B98115",
                color: "#10B981",
                border: "1px solid #10B98130",
              }}
            >
              Aprobado
            </span>
          )}
          {session.status === "rejected" && (
            <span
              className="px-2 py-1 rounded text-[10px] font-bold uppercase tracking-widest"
              style={{
                backgroundColor: `${COLORS.danger}15`,
                color: COLORS.danger,
                border: `1px solid ${COLORS.danger}30`,
              }}
            >
              Rechazado
            </span>
          )}
          {isPending && (
            <span
              className="px-2 py-1 rounded text-[10px] font-bold uppercase tracking-widest"
              style={{
                backgroundColor: "#3B82F615",
                color: "#3B82F6",
                border: "1px solid #3B82F630",
              }}
            >
              Modo Auditoría
            </span>
          )}
        </div>
      </div>

      <div
        id="tour-center-review"
        className="panel rounded-md shadow-sm p-5 w-full"
        style={{ borderTop: "4px solid #3b82f6" }}
      >
        <h2
          className="text-lg font-bold mb-1"
          style={{ color: "var(--text-main)" }}
        >
          Sesión CS-{id}
        </h2>
        <p className="text-xs mb-6" style={{ color: "var(--text-muted)" }}>
          Técnico: {session.technician?.name || "—"} | Procedimiento:{" "}
          <strong>{session.procedure_schema?.code || "—"}</strong> | Fecha:{" "}
          {new Date(session.created_at).toLocaleDateString("es")}
        </p>

        {/* Rejection reason banner */}
        {session.status === "rejected" && session.observation && (
          <div
            className="mb-4 p-3 rounded-md flex items-start gap-2 text-[11px]"
            style={{
              backgroundColor: `${COLORS.danger}10`,
              border: `1px solid ${COLORS.danger}30`,
              color: COLORS.danger,
            }}
          >
            <XCircle size={14} className="shrink-0 mt-0.5" />
            <span>
              <strong>Motivo del rechazo:</strong> {session.observation}
            </span>
          </div>
        )}

        {/* 1. General Data */}
        <div
          className="rounded-md p-4 mb-6"
          style={{
            backgroundColor: "var(--bg-hover)",
            border: "1px solid var(--border-color)",
          }}
        >
          <h3
            className="text-xs font-semibold mb-3 uppercase tracking-wider"
            style={{ color: "var(--text-main)" }}
          >
            1. Datos Generales e Identificación
          </h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div>
              <p className="text-[10px]" style={{ color: "var(--text-muted)" }}>
                Equipo Calibrado
              </p>
              <p className="text-xs font-medium">
                {session.instrument?.internal_code} ({session.instrument?.name})
              </p>
            </div>
            <div>
              <p className="text-[10px]" style={{ color: "var(--text-muted)" }}>
                Procedimiento
              </p>
              <p className="text-xs font-medium">
                {session.procedure_schema?.code || "—"}
              </p>
            </div>
            <div>
              <p className="text-[10px]" style={{ color: "var(--text-muted)" }}>
                Método de Calibración
              </p>
              <p className="text-xs font-medium">
                {session.calibration_method || "—"}
              </p>
            </div>
            <div>
              <p className="text-[10px]" style={{ color: "var(--text-muted)" }}>
                Temperatura Amb.
              </p>
              <p className="text-xs font-medium font-mono">
                {session.ambient_temperature} °C
                {session.ambient_temperature_uncertainty != null && (
                  <span
                    className="ml-1 text-[10px]"
                    style={{ color: "var(--text-muted)" }}
                  >
                    ± {session.ambient_temperature_uncertainty}
                  </span>
                )}
              </p>
            </div>
            <div>
              <p className="text-[10px]" style={{ color: "var(--text-muted)" }}>
                Humedad Relativa
              </p>
              <p className="text-xs font-medium font-mono">
                {session.ambient_humidity} %
              </p>
            </div>
            <div>
              <p className="text-[10px]" style={{ color: "var(--text-muted)" }}>
                Presión Amb.
              </p>
              <p className="text-xs font-medium font-mono">
                {session.ambient_pressure != null
                  ? `${session.ambient_pressure} hPa`
                  : "—"}
              </p>
            </div>
            <div>
              <p className="text-[10px]" style={{ color: "var(--text-muted)" }}>
                Fecha de Calibración
              </p>
              <p className="text-xs font-medium font-mono">
                {fmtDate(session.calibration_date, "es")}
              </p>
            </div>
            <div>
              <p className="text-[10px]" style={{ color: "var(--text-muted)" }}>
                Próxima Calibración
              </p>
              <p className="text-xs font-medium font-mono">
                {fmtDate(session.next_calibration_date, "es")}
              </p>
            </div>
            <div>
              <p className="text-[10px]" style={{ color: "var(--text-muted)" }}>
                EMP (Instrumento)
              </p>
              <p className="text-xs font-medium font-mono">
                {session.tolerances_snapshot &&
                session.tolerances_snapshot.length > 0
                  ? `Individual (${session.tolerances_snapshot.length} reglas)`
                  : session.instrument?.emp != null
                    ? `± ${session.instrument.emp} ${isTorque ? "%" : (session.instrument.unit ?? "")}`
                    : "—"}
              </p>
            </div>
          </div>
        </div>

        {/* 2. Standards used — traceability (ISO 17025 §6.5) */}
        {session.standards && session.standards.length > 0 && (
          <StandardsTraceabilityTable
            standards={session.standards}
            rangeMaxMm={session.instrument?.range_max}
          />
        )}

        {/* 3. GUM Budget — shown ONCE, before results */}
        {sharedBudget &&
          (() => {
            const bd = "1px solid var(--border-color)";
            const bdStrong = "2px solid var(--border-color)";
            const thMuted = {
              color: "var(--text-muted)",
              borderColor: "var(--border-color)",
            };
            const funcLabels: Record<string, string> = {
              exterior: "Bocas Exteriores",
              interior: "Bocas Interiores",
              depth: "Sonda de Profundidad",
              __single__: "Instrumento",
            };
            const typeBadge = (type: string) => (
              <span
                className="inline-block px-1.5 py-0.5 rounded text-[8px] font-bold uppercase"
                style={{
                  backgroundColor:
                    type === "A"
                      ? "rgba(16,185,129,0.12)"
                      : "rgba(99,102,241,0.12)",
                  color: type === "A" ? "#10B981" : "#818CF8",
                  border: `1px solid ${type === "A" ? "#10B98130" : "#818CF830"}`,
                }}
              >
                {type}
              </span>
            );
            return (
              <div
                className="rounded-md p-4 mb-6"
                style={{
                  backgroundColor: "var(--bg-hover)",
                  border: "1px solid var(--border-color)",
                }}
              >
                <h3
                  className="text-xs font-semibold mb-3 uppercase tracking-wider"
                  style={{ color: "var(--text-main)" }}
                >
                  3. Presupuesto de Incertidumbre (GUM) — Fuentes
                </h3>
                <div
                  className="rounded-md overflow-hidden"
                  style={{ border: bd }}
                >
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
                          style={{ ...thMuted, width: 280, borderRight: bd }}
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
                      {/* u(A) rows — one per function */}
                      {sharedBudget.uAPerFunc.map((item, i) => (
                        <tr
                          key={`uA-${i}`}
                          className="hover-bg transition-colors"
                          style={{ borderBottom: bd }}
                        >
                          <td
                            className="px-3 py-2 font-medium"
                            style={{
                              borderRight: bd,
                              color: "var(--text-main)",
                            }}
                          >
                            <span className="block">
                              {item.source.source_name}
                            </span>
                            <span className="block text-[9px] opacity-60 truncate">
                              {funcLabels[item.label!] ?? item.label} —{" "}
                              <MathText>{item.source.note}</MathText>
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
                            style={{
                              borderRight: bd,
                              color: "var(--text-muted)",
                            }}
                          >
                            {item.source.distribution}
                          </td>
                          <td
                            className="px-3 py-2 text-right font-mono font-semibold"
                            style={{
                              borderRight: bd,
                              color: "var(--text-main)",
                            }}
                          >
                            {typeof item.source.standard_uncertainty ===
                            "number"
                              ? item.source.standard_uncertainty.toFixed(4)
                              : "—"}
                          </td>
                          <td
                            className="px-3 py-2 text-right font-mono"
                            style={{ color: "var(--text-muted)" }}
                          >
                            <DegreesOfFreedom
                              dof={item.source.degrees_of_freedom}
                            />
                          </td>
                        </tr>
                      ))}
                      {/* Shared Type B sources */}
                      {sharedBudget.typeBSources.map((src, i) => (
                        <tr
                          key={`B-${i}`}
                          className="hover-bg transition-colors"
                          style={{ borderBottom: bd }}
                        >
                          <td
                            className="px-3 py-2 font-medium"
                            style={{
                              borderRight: bd,
                              color: "var(--text-main)",
                            }}
                          >
                            <span className="block">{src.source_name}</span>
                            {src.note && (
                              <span
                                className="block text-[9px] mt-0.5 opacity-60 truncate"
                                title={src.note}
                              >
                                <MathText>{src.note}</MathText>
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
                            style={{
                              borderRight: bd,
                              color: "var(--text-muted)",
                            }}
                          >
                            {src.distribution}
                          </td>
                          <td
                            className="px-3 py-2 text-right font-mono font-semibold"
                            style={{
                              borderRight: bd,
                              color: "var(--text-main)",
                            }}
                          >
                            {typeof src.standard_uncertainty === "number"
                              ? src.standard_uncertainty.toFixed(4)
                              : "—"}
                          </td>
                          <td
                            className="px-3 py-2 text-right font-mono"
                            style={{ color: "var(--text-muted)" }}
                          >
                            <DegreesOfFreedom dof={src.degrees_of_freedom} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}

        {/* 3. Results summary */}
        <AnimatePresence mode="wait">
          {!showProcedure && allResults.length > 0 && (
            <motion.div
              key="results-top"
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20, transition: { duration: 0.2 } }}
              transition={{ duration: 0.35 }}
            >
              <div className="flex items-center justify-between gap-3 mb-3">
                <h3
                  className="text-xs font-semibold uppercase tracking-wider"
                  style={{ color: "var(--text-main)" }}
                >
                  4. Resultados de Incertidumbre
                </h3>
                {isTorque && (
                  <label
                    className="flex items-center gap-2 text-[10px] font-medium uppercase tracking-wider"
                    style={{ color: "var(--text-muted)" }}
                    title={
                      sessionMutable
                        ? "Unidad en la que se informan los resultados; se guarda como unidad de informe del certificado"
                        : "Vista de solo lectura: la unidad de informe ya quedó fijada en la sesión"
                    }
                  >
                    Ver en
                    <select
                      value={activeDisplayLabel}
                      onChange={(e) => handleUnitChange(e.target.value)}
                      className="h-7 px-2 rounded input-theme text-xs font-mono"
                    >
                      {TORQUE_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              {isTorque && (
                <p
                  className="text-[10px] mb-2 leading-relaxed"
                  style={{ color: "var(--text-muted)" }}
                >
                  Cálculo en <strong>{calcUnitLabel}</strong> · informe en{" "}
                  <strong>{activeDisplayLabel}</strong>. La conformidad se
                  evaluó en la unidad de cálculo antes de la conversión
                  (ISO/IEC 17025 §7.8.6); la conversión usa factores SI exactos.
                </p>
              )}
              <ResultsTable
                results={displayResults}
                tableType={tableType}
                unit={tableUnit}
                resolution={tableResolution}
              />
              {session.instrument && (
                <ConformityAssessment
                  results={displayResults}
                  emp={displayEmp}
                  empIsPercent={isTorque}
                  unit={tableUnit}
                  resolution={tableResolution}
                />
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Toggle: show/hide full calculation procedure */}
        {hasDetailedSources && (
          <motion.div layout className="my-5">
            <button
              onClick={() => setShowProcedure(!showProcedure)}
              className="w-full flex items-center justify-center gap-2.5 py-3 rounded-md text-[12px] font-semibold transition-all duration-300"
              style={{
                border: showProcedure
                  ? "1px solid rgba(255,165,38,0.4)"
                  : "1px dashed rgba(255,165,38,0.4)",
                backgroundColor: showProcedure
                  ? "rgba(255,165,38,0.06)"
                  : "transparent",
                color: COLORS.primary,
              }}
            >
              {showProcedure ? (
                <>
                  <Minimize2 size={15} /> Minimizar Procedimiento{" "}
                  <motion.div
                    animate={{ rotate: 180 }}
                    transition={{ duration: 0.2 }}
                  >
                    <ChevronDown size={14} />
                  </motion.div>
                </>
              ) : (
                <>
                  <Sigma size={15} /> Ver Procedimiento Completo de Cálculo{" "}
                  <motion.div
                    animate={{ rotate: 0 }}
                    transition={{ duration: 0.2 }}
                  >
                    <ChevronDown size={14} />
                  </motion.div>
                </>
              )}
            </button>
          </motion.div>
        )}

        {/* Full GUM procedure (expandable) */}
        <AnimatePresence>
          {showProcedure && (
            <motion.div
              key="procedure"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.45, ease: [0.25, 0.46, 0.45, 0.94] }}
              className="overflow-hidden"
            >
              <div
                className="rounded-md p-5 mb-5"
                style={{
                  backgroundColor: "var(--bg-hover)",
                  border: "1px solid var(--border-color)",
                  borderTop: `3px solid ${COLORS.primary}`,
                }}
              >
                <div className="flex items-center gap-2 mb-4">
                  <BookOpen size={16} style={{ color: COLORS.primary }} />
                  <h3
                    className="text-xs font-bold uppercase tracking-wider"
                    style={{ color: "var(--text-main)" }}
                  >
                    Procedimiento de Cálculo — JCGM 100:2008 (ISO GUM)
                  </h3>
                </div>
                <p
                  className="text-[10px] mb-5 leading-relaxed"
                  style={{ color: "var(--text-muted)" }}
                >
                  A continuación se documenta el procedimiento completo de
                  cálculo de incertidumbre, paso a paso, con los valores reales
                  obtenidos durante la calibración. Cada punto de calibración
                  muestra las ecuaciones aplicadas según la &ldquo;Guide to the
                  Expression of Uncertainty in Measurement&rdquo; (GUM).
                </p>
                <AuditMathBreakdown
                  results={allResults}
                  instrumentUnit={calcUnitLabel || "mm"}
                />
              </div>

              {displayResults.length > 0 && (
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.3, duration: 0.4 }}
                >
                  <div className="flex items-center gap-2 mb-3">
                    <div
                      className="h-px flex-1"
                      style={{ backgroundColor: "var(--border-color)" }}
                    />
                    <span
                      className="text-[9px] uppercase tracking-widest font-semibold"
                      style={{ color: "var(--text-muted)" }}
                    >
                      Resumen Final de Resultados
                    </span>
                    <div
                      className="h-px flex-1"
                      style={{ backgroundColor: "var(--border-color)" }}
                    />
                  </div>
                  <ResultsTable
                    results={displayResults}
                    tableType={tableType}
                    unit={tableUnit}
                    resolution={tableResolution}
                    highlight
                  />
                </motion.div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Vista previa del certificado — disponible en cualquier estado, no oficial */}
        <div
          className="mt-6 pt-4 flex justify-end"
          style={{ borderTop: "1px solid var(--border-color)" }}
        >
          <button
            onClick={handlePreviewCert}
            disabled={previewing}
            title="Genera un PDF de ejemplo con los datos actuales de la sesión, sin emitir un certificado oficial"
            className="h-8 px-4 rounded-md text-xs font-medium flex items-center gap-1.5 disabled:opacity-60 hover-bg transition-colors"
            style={{
              border: "1px solid var(--border-color)",
              color: "var(--text-muted)",
            }}
          >
            {previewing ? (
              <Loader2 size={12} className="animate-spin" />
            ) : (
              <Eye size={12} />
            )}
            Vista Previa del Certificado
          </button>
        </div>

        {/* Auditor Actions */}
        {isAuditor && isPending && (
          <div
            id="tour-center-actions"
            className="mt-8 pt-4 flex justify-end gap-3"
            style={{ borderTop: "1px solid var(--border-color)" }}
          >
            <button
              onClick={() => setRejectOpen(true)}
              disabled={actionLoading}
              className="h-9 px-5 rounded-md text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 transition-colors"
              style={{
                color: COLORS.danger,
                backgroundColor: `${COLORS.danger}10`,
                border: `1px solid ${COLORS.danger}30`,
              }}
            >
              <XCircle size={14} /> Rechazar a Técnico
            </button>
            <button
              onClick={handleApprove}
              disabled={actionLoading}
              className="h-9 px-5 rounded-md text-xs font-semibold text-white shadow-md active:scale-95 flex items-center gap-1.5 disabled:opacity-50 transition-transform"
              style={{ backgroundColor: C.accent }}
            >
              {actionLoading ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <ClipboardCheck size={14} />
              )}
              Aprobar y Emitir Certificado
            </button>
          </div>
        )}

        {/* Post-approval download banner */}
        <AnimatePresence>
          {approvedCertId && (
            <motion.div
              initial={{ opacity: 0, y: 20, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.4, ease: "easeOut" }}
              className="mt-6 rounded-xl p-5 flex flex-col sm:flex-row items-center gap-4"
              style={{
                background: "linear-gradient(135deg,#10b98115,#6366f115)",
                border: "1px solid #10b98140",
              }}
            >
              <div
                className="flex items-center justify-center w-12 h-12 rounded-full shrink-0"
                style={{
                  backgroundColor: "#10b98120",
                  border: "2px solid #10b98140",
                }}
              >
                <FileCheck size={22} style={{ color: "#10b981" }} />
              </div>
              <div className="flex-1 text-center sm:text-left">
                <p
                  className="text-sm font-bold"
                  style={{ color: "var(--text-main)" }}
                >
                  Certificado ISO 17025 Generado
                </p>
                <p
                  className="text-[11px] mt-0.5"
                  style={{ color: "var(--text-muted)" }}
                >
                  El PDF fue creado y firmado con hash SHA-256. Descárguelo o
                  vuelva a la bandeja.
                </p>
              </div>
              <div className="flex gap-2 shrink-0">
                <button
                  onClick={() =>
                    handleDownloadCert(
                      approvedCertId,
                      session?.certificate_code ?? undefined,
                    )
                  }
                  disabled={downloading}
                  className="h-9 px-4 rounded-md text-xs font-semibold text-white flex items-center gap-2 disabled:opacity-60 transition-opacity"
                  style={{ backgroundColor: "#10b981" }}
                >
                  {downloading ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <Download size={13} />
                  )}
                  Descargar PDF
                </button>
                <button
                  onClick={onBack}
                  className="h-9 px-4 rounded-md text-xs font-medium hover-bg transition-colors"
                  style={{
                    border: "1px solid var(--border-color)",
                    color: "var(--text-muted)",
                  }}
                >
                  Volver
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Download button for already-approved sessions */}
        {session?.status === "approved" &&
          !approvedCertId &&
          session?.certificate && (
            <div
              className="mt-4 pt-4 flex justify-end"
              style={{ borderTop: "1px solid var(--border-color)" }}
            >
              <button
                onClick={() =>
                  handleDownloadCert(
                    session.certificate!.id,
                    session.certificate_code ?? undefined,
                  )
                }
                disabled={downloading}
                className="h-8 px-4 rounded-md text-xs font-semibold flex items-center gap-1.5 disabled:opacity-60 transition-opacity"
                style={{ backgroundColor: C.primary, color: "#fff" }}
              >
                {downloading ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : (
                  <Download size={12} />
                )}
                Descargar Certificado PDF
              </button>
            </div>
          )}
      </div>

      <AnimatePresence>
        {rejectOpen && (
          <RejectModal
            onCancel={() => setRejectOpen(false)}
            onConfirm={handleReject}
            loading={actionLoading}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════ */
/*  Reject Modal                                              */
/* ══════════════════════════════════════════════════════════ */
function RejectModal({
  onCancel,
  onConfirm,
  loading,
}: {
  onCancel: () => void;
  onConfirm: (reason: string) => void;
  loading: boolean;
}) {
  const [reason, setReason] = useState("");
  const valid = reason.trim().length >= 10;

  const content = (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{
        backgroundColor: "rgba(0,0,0,0.55)",
        backdropFilter: "blur(4px)",
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        transition={{ duration: 0.18 }}
        className="w-full max-w-md rounded-xl shadow-2xl overflow-hidden"
        style={{
          backgroundColor: "var(--bg-panel)",
          border: `2px solid ${COLORS.danger}30`,
        }}
      >
        <div
          className="px-6 py-4"
          style={{ borderBottom: "1px solid var(--border-color)" }}
        >
          <h2
            className="text-sm font-bold flex items-center gap-2"
            style={{ color: "var(--text-main)" }}
          >
            <XCircle size={16} style={{ color: COLORS.danger }} /> Rechazar
            Sesión de Calibración
          </h2>
          <p
            className="text-[10px] mt-0.5"
            style={{ color: "var(--text-muted)" }}
          >
            El técnico recibirá el motivo del rechazo para hacer las
            correcciones necesarias (ISO 17025).
          </p>
        </div>

        <div className="px-6 py-5 space-y-3">
          <label
            className="text-[10px] font-semibold uppercase tracking-wider block"
            style={{ color: "var(--text-muted)" }}
          >
            Motivo del rechazo <span className="text-red-400">*</span>
          </label>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={4}
            autoFocus
            placeholder="Describa el motivo técnico (lecturas fuera de especificación, datos incompletos, condiciones ambientales inválidas…)"
            className="field-input w-full resize-none text-[11px]"
            style={{ minHeight: 100 }}
          />
          <p
            className="text-[10px]"
            style={{ color: valid ? "var(--text-muted)" : COLORS.danger }}
          >
            {reason.trim().length}/500 —{" "}
            {valid ? "listo" : "mínimo 10 caracteres"}
          </p>
        </div>

        <div
          className="px-6 py-4 flex items-center justify-end gap-3"
          style={{
            borderTop: "1px solid var(--border-color)",
            backgroundColor: "var(--bg-app)",
          }}
        >
          <button
            onClick={onCancel}
            className="h-8 px-4 rounded text-[11px] font-medium hover-bg transition-colors"
            style={{
              color: "var(--text-muted)",
              border: "1px solid var(--border-color)",
            }}
          >
            Cancelar
          </button>
          <button
            onClick={() => valid && onConfirm(reason.trim())}
            disabled={!valid || loading}
            className="h-8 px-5 rounded text-[11px] font-semibold text-white flex items-center gap-2 disabled:opacity-50 transition-opacity"
            style={{ backgroundColor: COLORS.danger }}
          >
            {loading && <Loader2 size={12} className="animate-spin" />}
            <XCircle size={12} /> Confirmar Rechazo
          </button>
        </div>
      </motion.div>
    </motion.div>
  );

  return createPortal(content, document.body);
}

/* ══════════════════════════════════════════════════════════ */
/*  Results Table                                             */
/* ══════════════════════════════════════════════════════════ */

function ResultsTable({
  results,
  tableType,
  unit,
  resolution,
  highlight,
}: {
  results: BudgetPointWithFunction[];
  tableType: ReturnType<typeof resolveTableType>;
  unit: string;
  resolution: number | null;
  highlight?: boolean;
}) {
  const columns = RESULT_COLUMNS[tableType] ?? RESULT_COLUMNS.generic;
  const unitSuffix = unit ? ` [${unit}]` : "";
  const ctx = { unit, resolution };

  return (
    <div
      className="rounded-md overflow-x-auto mb-4"
      style={{
        border: highlight
          ? "2px solid rgba(255,165,38,0.3)"
          : "1px solid var(--border-color)",
        boxShadow: highlight ? "0 0 20px rgba(255,165,38,0.06)" : "none",
      }}
    >
      <table className="w-full text-xs text-left min-w-125">
        <thead className="th-theme">
          <tr>
            {columns.map((col) => (
              <th
                key={col.key}
                className={`px-3 py-2 text-[11px] ${col.align === "right" ? "text-right" : ""} ${col.bold ? "font-bold" : ""}`}
              >
                {col.label}
                {!col.unitless ? unitSuffix : ""}
              </th>
            ))}
          </tr>
        </thead>
        <tbody
          className="divide-y"
          style={{ borderColor: "var(--border-color)" }}
        >
          {results.map((r, i) => (
            <motion.tr
              key={
                r.nominal_value != null
                  ? `${r.nominal_value}-${r.function ?? "base"}-${i}`
                  : `result-${i}`
              }
              initial={
                highlight ? { backgroundColor: "rgba(255,165,38,0.1)" } : {}
              }
              animate={{ backgroundColor: "rgba(0, 0, 0, 0)" }}
              transition={{ delay: i * 0.08, duration: 0.8 }}
            >
              {columns.map((col) => (
                <td
                  key={col.key}
                  className={`px-3 py-2 font-mono ${col.align === "right" ? "text-right" : ""} ${col.bold ? "font-bold" : ""}`}
                  style={col.color ? { color: col.color } : undefined}
                >
                  {col.render(r, ctx)}
                </td>
              ))}
            </motion.tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════ */
/*  Conformity Assessment (ISO 17025 §7.8.6)                  */
/* ══════════════════════════════════════════════════════════ */

type ConformityVerdict = "pass" | "fail" | "conditional" | "unknown";

/**
 * ISO 17025 §7.8.6 decision rule (simple): a measurement is conformant when
 *
 *     |error| + U  ≤  EMP
 *
 * If the measured-value-plus-uncertainty band touches the EMP limit the result
 * is reported as 'conditional' (within the guard band), pushing the final
 * decision to the auditor. The strategy may also publish its own
 * `conformity_statement`, in which case that value wins.
 */
function evaluateConformity(
  error: number | undefined,
  expandedU: number | undefined,
  emp: number | null | undefined,
  override: string | null | undefined,
): ConformityVerdict {
  const normalized = (override ?? "").toLowerCase();
  if (
    normalized === "pass" ||
    normalized === "fail" ||
    normalized === "conditional"
  ) {
    return normalized as ConformityVerdict;
  }
  if (emp === null || emp === undefined || emp <= 0) return "unknown";
  if (error === undefined || expandedU === undefined) return "unknown";

  const band = Math.abs(error) + Math.abs(expandedU);
  if (band <= Math.abs(emp) * 0.95) return "pass";
  if (band <= Math.abs(emp)) return "conditional";
  return "fail";
}

const VERDICT_STYLES: Record<
  ConformityVerdict,
  { label: string; color: string; bg: string; border: string }
> = {
  pass: {
    label: "Conforme",
    color: "#10B981",
    bg: "#10B98115",
    border: "#10B98140",
  },
  fail: {
    label: "No conforme",
    color: "#EF4444",
    bg: "#EF444415",
    border: "#EF444440",
  },
  conditional: {
    label: "Condicional",
    color: "#F59E0B",
    bg: "#F59E0B15",
    border: "#F59E0B40",
  },
  unknown: {
    label: "Sin EMP definido",
    color: "#6B7280",
    bg: "#6B728015",
    border: "#6B728030",
  },
};

function ConformityAssessment({
  results,
  emp,
  empIsPercent = false,
  unit,
  resolution,
}: {
  results: BudgetPointWithFunction[];
  /** EMP in the display unit, or in % of nominal value when empIsPercent is true. */
  emp: number | null;
  empIsPercent?: boolean;
  unit: string;
  resolution: number | null;
}) {
  if (!results.length) return null;

  // The verdict is evaluated on the displayed (already converted) values. The
  // comparison |Error| + U ≤ EMP is scale-invariant because error, U and EMP
  // (or nominal * emp / 100 when empIsPercent) scale with the exact same factor,
  // yielding the exact same verdict the backend froze in the calculation unit.
  const hasPerPointTolerances = results.some(
    (r) => r.emp !== undefined || r.tolerance_label != null || r.tolerance_missing,
  );
  const seenRowKeys = new Map<string, number>();
  const rows = results.map((r) => {
    const error = r.error;
    const U = r.expanded_uncertainty_mm ?? r.expanded_uncertainty;
    const pointEmp =
      r.emp !== undefined
        ? r.emp
        : emp != null && emp > 0
          ? empIsPercent
            ? r.nominal_value != null
              ? Math.abs(r.nominal_value) * (emp / 100)
              : null
            : emp
          : null;
    const verdict = evaluateConformity(error, U, pointEmp, r.conformity_statement);
    return {
      point: r,
      error,
      U,
      pointEmp,
      verdict,
      key: nextConformityRowKey(r, seenRowKeys),
    };
  });
  const summary = rows.reduce<Record<ConformityVerdict, number>>(
    (acc, r) => {
      acc[r.verdict] = (acc[r.verdict] ?? 0) + 1;
      return acc;
    },
    { pass: 0, fail: 0, conditional: 0, unknown: 0 },
  );

  return (
    <div
      className="rounded-md p-4 mt-4 mb-6"
      style={{
        backgroundColor: "var(--bg-hover)",
        border: "1px solid var(--border-color)",
      }}
    >
      <h3
        className="text-xs font-semibold mb-1 uppercase tracking-wider"
        style={{ color: "var(--text-main)" }}
      >
        5. Evaluación de Conformidad
      </h3>
      <p className="text-[10px] mb-3" style={{ color: "var(--text-muted)" }}>
        Criterio: |Error| + U ≤ EMP — ISO 17025 §7.8.6.
        {hasPerPointTolerances
          ? " Tolerancia evaluada individualmente por función y rango."
          : emp != null && emp > 0
            ? empIsPercent
              ? ` EMP = ± ${emp} % del valor nominal.`
              : ` EMP = ± ${formatUncertainty(emp)} ${unit}.`
            : " El instrumento no tiene EMP definido; no es posible declarar conformidad por punto."}
      </p>

      <div className="flex flex-wrap gap-2 mb-3">
        {(
          ["pass", "conditional", "fail", "unknown"] as ConformityVerdict[]
        ).map((v) => {
          if (summary[v] === 0) return null;
          const s = VERDICT_STYLES[v];
          return (
            <span
              key={v}
              className="px-2 py-0.5 rounded text-[10px] font-semibold"
              style={{
                backgroundColor: s.bg,
                color: s.color,
                border: `1px solid ${s.border}`,
              }}
            >
              {summary[v]} {s.label}
            </span>
          );
        })}
      </div>

      <div
        className="rounded-md overflow-x-auto"
        style={{ border: "1px solid var(--border-color)" }}
      >
        <table className="w-full text-xs text-left">
          <thead className="th-theme">
            <tr>
              <th className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold">
                Punto
              </th>
              <th className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold text-right">
                |Error|
              </th>
              <th className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold text-right">
                U
              </th>
              <th className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold text-right">
                |Error|+U
              </th>
              <th className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold text-right">
                EMP
              </th>
              <th className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold text-center">
                Veredicto
              </th>
            </tr>
          </thead>
          <tbody
            className="divide-y"
            style={{ borderColor: "var(--border-color)" }}
          >
            {rows.map((row) => {
              const s = VERDICT_STYLES[row.verdict];
              const band =
                row.error !== undefined && row.U !== undefined
                  ? Math.abs(row.error) + Math.abs(row.U)
                  : undefined;
              const label = row.point.function
                ? `${formatMeasured(row.point.nominal_value, row.point.display_resolution ?? resolution)} (${row.point.function})`
                : formatMeasured(row.point.nominal_value, row.point.display_resolution ?? resolution);
              return (
                <tr key={row.key}>
                  <td className="px-3 py-2 font-mono">{label}</td>
                  <td className="px-3 py-2 text-right font-mono">
                    {row.error !== undefined
                      ? formatMeasured(
                          Math.abs(row.error),
                          row.point.display_resolution ?? resolution,
                        )
                      : "—"}
                  </td>
                  <td className="px-3 py-2 text-right font-mono">
                    {formatUncertainty(row.U)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono">
                    {band !== undefined ? formatUncertainty(band) : "—"}
                  </td>
                  <td className="px-3 py-2 text-right font-mono">
                    {row.pointEmp != null && row.pointEmp > 0 ? (
                      <div>
                        <span>± {formatUncertainty(row.pointEmp)}</span>
                        {row.point.tolerance_label && (
                          <span className="block text-[9px] text-[var(--text-muted)]">
                            {row.point.tolerance_label}
                          </span>
                        )}
                      </div>
                    ) : row.point.tolerance_missing ? (
                      <span className="text-[10px] text-amber-500">Sin esp.</span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-3 py-2 text-center">
                    <span
                      className="px-2 py-0.5 rounded text-[10px] font-bold uppercase"
                      style={{
                        backgroundColor: s.bg,
                        color: s.color,
                        border: `1px solid ${s.border}`,
                      }}
                    >
                      {s.label}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════ */
/*  Standards Traceability Table                              */
/* ══════════════════════════════════════════════════════════ */

/**
 * Picks each metrological field from the frozen pivot snapshot first, falling
 * back to the live Standard record. The snapshot is what the calibration
 * actually used; the live record is just the latest known state.
 */
function pickStandardField<K extends keyof StandardSnapshot>(
  std: Standard,
  key: K,
): StandardSnapshot[K] | undefined {
  const snapshot = std.pivot?.snapshot_data;
  if (snapshot && snapshot[key] !== undefined && snapshot[key] !== null) {
    return snapshot[key];
  }
  const fromLive = (std as unknown as Record<string, unknown>)[key];
  return fromLive === null ? undefined : (fromLive as StandardSnapshot[K]);
}

function StandardsTraceabilityTable({
  standards,
  rangeMaxMm,
}: {
  standards: Standard[];
  /** Alcance máximo (mm) del instrumento calibrado — usado para mostrar U_cert a L_max (ISO 3650). */
  rangeMaxMm?: number | null;
}) {
  const bd = "1px solid var(--border-color)";
  const today = new Date();

  return (
    <div
      className="rounded-md p-4 mb-6"
      style={{
        backgroundColor: "var(--bg-hover)",
        border: "1px solid var(--border-color)",
      }}
    >
      <h3
        className="text-xs font-semibold mb-3 uppercase tracking-wider"
        style={{ color: "var(--text-main)" }}
      >
        2. Patrones empleados (Trazabilidad)
      </h3>
      <p className="text-[10px] mb-3" style={{ color: "var(--text-muted)" }}>
        Datos congelados en el momento de la calibración. La trazabilidad
        metrológica se garantiza mediante el certificado emitido por el
        laboratorio acreditado.
      </p>
      <div className="rounded-md overflow-x-auto" style={{ border: bd }}>
        <table className="w-full text-xs text-left">
          <thead className="th-theme">
            <tr>
              <th className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold">
                Patrón
              </th>
              <th className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold">
                Certificado
              </th>
              <th className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold">
                Laboratorio
              </th>
              <th className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold text-right">
                U (cert.)
              </th>
              <th className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold text-right">
                k
              </th>
              <th className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold">
                Fecha cal.
              </th>
              <th className="px-3 py-2 text-[10px] uppercase tracking-wider font-semibold">
                Vence
              </th>
            </tr>
          </thead>
          <tbody
            className="divide-y"
            style={{ borderColor: "var(--border-color)" }}
          >
            {standards.map((std) => {
              const expiry = pickStandardField(std, "expiry_date");
              const expiryDate = expiry ? new Date(expiry) : null;
              const isExpired = expiryDate ? expiryDate < today : false;
              const code =
                pickStandardField(std, "internal_code") ?? std.internal_code;
              const name = pickStandardField(std, "name") ?? std.name;
              const cert =
                pickStandardField(std, "certificate_number") ??
                std.certificate_number;
              const lab =
                pickStandardField(std, "calibrated_by_lab") ??
                std.calibrated_by_lab ??
                "—";
              const u =
                pickStandardField(std, "uncertainty_u") ?? std.uncertainty_u;
              const k = pickStandardField(std, "k_factor") ?? std.k_factor;
              const slope =
                pickStandardField(std, "uncertainty_slope") ??
                std.uncertainty_slope;
              const calDate =
                pickStandardField(std, "calibration_date") ??
                std.calibration_date;
              const oiml =
                pickStandardField(std, "oiml_class") ?? std.oiml_class;
              const uAtMax =
                slope != null && rangeMaxMm != null
                  ? u + slope * rangeMaxMm * 1000
                  : null;
              return (
                <tr key={std.id} className="hover-bg transition-colors">
                  <td className="px-3 py-2">
                    <span
                      className="block font-medium"
                      style={{ color: "var(--text-main)" }}
                    >
                      {code}
                    </span>
                    <span
                      className="block text-[10px]"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {name}
                      {oiml ? ` · OIML ${oiml}` : ""}
                    </span>
                  </td>
                  <td className="px-3 py-2 font-mono text-[11px]">
                    {cert ?? "—"}
                  </td>
                  <td
                    className="px-3 py-2 text-[11px]"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {lab}
                  </td>
                  <td className="px-3 py-2 text-right font-mono">
                    {formatUncertainty(u)}
                    {uAtMax != null && (
                      <span
                        className="block text-[9px] font-sans"
                        style={{ color: "var(--text-muted)" }}
                      >
                        = a + b·L → {formatUncertainty(uAtMax)} @ {rangeMaxMm} mm
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right font-mono">
                    {formatMeasured(k)}
                  </td>
                  <td className="px-3 py-2 font-mono text-[11px]">
                    {calDate ? new Date(calDate).toLocaleDateString("es") : "—"}
                  </td>
                  <td
                    className="px-3 py-2 font-mono text-[11px]"
                    style={
                      isExpired
                        ? { color: "#EF4444", fontWeight: 600 }
                        : undefined
                    }
                  >
                    {expiryDate ? expiryDate.toLocaleDateString("es") : "—"}
                    {isExpired && (
                      <span className="ml-1 text-[9px]">VENCIDO</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
