"use client";

import { useState } from "react";
import {
  Usb,
  Wifi,
  WifiOff,
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  RefreshCw,
  Play,
  Activity,
} from "lucide-react";
import type {
  SerialConnectionState,
  SerialMeasurement,
  SerialPortInfo,
  SerialServiceStatus,
} from "@/types/calibration";
import { describeSerialMeasurementTarget } from "@/lib/serialReadingPolicy";

export interface TorquePointOption {
  index: number;
  nominalValue: string;
  readingsCount: number;
  targetRepetitions?: number;
}

interface SerialBridgePanelProps {
  connectionState: SerialConnectionState;
  status: SerialServiceStatus | null;
  availablePorts?: SerialPortInfo[];
  onRefreshPorts?: () => void;
  onSelectPort?: (port: string) => void;
  lastMeasurement: SerialMeasurement | null;
  lastError: string | null;
  hasToken: boolean;
  setToken: (token: string) => void;
  manualDisconnect: boolean;
  disconnect: () => void;
  reconnect: () => void;
  triggerSimulation: () => void;
  points: TorquePointOption[];
  minRepetitions: number;
  selectedPointIndex: number | null;
  selectedRepIndex?: number | null;
  onSelectPoint: (index: number | null) => void;
  activeReadingUnit: string;
  sessionId: number | null;
  disabled?: boolean;
  unassociatedWarning?: string | null;
  acceptProvisional: boolean;
  onToggleProvisional: (value: boolean) => void;
  replaceOccupied: boolean;
  onToggleReplace: (value: boolean) => void;
}

const STATE_BADGE: Record<
  SerialConnectionState,
  { label: string; color: string; bg: string; border: string }
> = {
  service_disconnected: {
    label: "Servicio local desconectado",
    color: "#94a3b8",
    bg: "rgba(148, 163, 184, 0.1)",
    border: "rgba(148, 163, 184, 0.3)",
  },
  device_disconnected: {
    label: "Servicio activo · Comprobador desconectado",
    color: "#f59e0b",
    bg: "rgba(245, 158, 11, 0.1)",
    border: "rgba(245, 158, 11, 0.35)",
  },
  ready: {
    label: "Comprobador conectado · Esperando lecturas",
    color: "#10b981",
    bg: "rgba(16, 185, 129, 0.1)",
    border: "rgba(16, 185, 129, 0.35)",
  },
  measurement_received: {
    label: "Medición recibida",
    color: "#3b82f6",
    bg: "rgba(59, 130, 246, 0.12)",
    border: "rgba(59, 130, 246, 0.4)",
  },
  error: {
    label: "Error de comunicación",
    color: "#ef4444",
    bg: "rgba(239, 68, 68, 0.1)",
    border: "rgba(239, 68, 68, 0.35)",
  },
};

export function SerialBridgePanel({
  connectionState,
  status,
  availablePorts = [],
  onRefreshPorts,
  onSelectPort,
  lastMeasurement,
  lastError,
  hasToken,
  setToken,
  manualDisconnect,
  disconnect,
  reconnect,
  triggerSimulation,
  points,
  minRepetitions,
  selectedPointIndex,
  selectedRepIndex = null,
  onSelectPoint,
  activeReadingUnit,
  sessionId,
  disabled = false,
  unassociatedWarning,
  acceptProvisional,
  onToggleProvisional,
  replaceOccupied,
  onToggleReplace,
}: SerialBridgePanelProps) {
  const [tokenInput, setTokenInput] = useState("");
  const badge = STATE_BADGE[connectionState];

  // Identidad declarada por el perfil activo, con fallback al texto histórico.
  const deviceLabel =
    status?.display_name ??
    (status?.device_id
      ? `Dispositivo ${status.device_id}`
      : "Comprobador de Torque");
  const profileLabel =
    status?.profile_id && status?.profile_version
      ? `${status.profile_id}@${status.profile_version}`
      : null;
  const profileDetails = [
    profileLabel ? `Perfil: ${profileLabel}` : null,
    typeof status?.registered_frames === "number"
      ? `${status.registered_frames} tramas registradas`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  // Vista previa delegada al adaptador del perfil (sin lógica de torque en el panel).
  const displayMeasurementValue = lastMeasurement
    ? describeSerialMeasurementTarget(lastMeasurement, activeReadingUnit)
    : null;

  const handleSaveToken = () => {
    if (!tokenInput.trim()) return;
    setToken(tokenInput.trim());
    setTokenInput("");
  };

  return (
    <div
      className="mb-5 rounded-md p-4 space-y-3"
      style={{
        backgroundColor: "var(--bg-app)",
        border: "1px solid var(--border-color)",
      }}
    >
      {/* Cabecera de estado */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div
            className="w-8 h-8 rounded-md flex items-center justify-center shrink-0"
            style={{
              backgroundColor: badge.bg,
              border: `1px solid ${badge.border}`,
              color: badge.color,
            }}
          >
            {connectionState === "service_disconnected" ? (
              <WifiOff size={15} />
            ) : connectionState === "error" ? (
              <AlertTriangle size={15} />
            ) : connectionState === "measurement_received" ? (
              <Activity size={15} />
            ) : (
              <Usb size={15} />
            )}
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className="text-xs font-semibold"
                style={{ color: "var(--text-main)" }}
              >
                Puente Serial — {deviceLabel}
              </span>
              <span
                className="text-[10px] font-semibold px-2 py-0.5 rounded-full"
                style={{
                  backgroundColor: badge.bg,
                  color: badge.color,
                  border: `1px solid ${badge.border}`,
                }}
              >
                {badge.label}
              </span>
              {status?.simulation_mode && (
                <span
                  className="text-[10px] font-semibold px-2 py-0.5 rounded-full"
                  style={{
                    backgroundColor: "rgba(255, 165, 38, 0.14)",
                    color: "#FFA526",
                    border: "1px solid rgba(255, 165, 38, 0.4)",
                  }}
                >
                  MODO SIMULACIÓN
                </span>
              )}
            </div>
            <p
              className="text-[11px] mt-0.5"
              style={{ color: "var(--text-muted)" }}
            >
              {status ? (
                <>
                  Puerto: <strong className="font-mono">{status.port}</strong> ·
                  Factor de escala:{" "}
                  <strong className="font-mono">{status.scale_factor}</strong> (
                  {status.unit}) · Validación:{" "}
                  <strong className="font-mono">
                    {status.scale_factor_validation_id ?? "no informada"}
                  </strong>
                  {(status.scale_factor_provisional ||
                    status.profile_provisional) && (
                    <span className="ml-1" style={{ color: "#f59e0b" }}>
                      (PROVISIONAL)
                    </span>
                  )}
                  {profileDetails && (
                    <span className="ml-1 opacity-80">· {profileDetails}</span>
                  )}
                  {typeof status.invalid_frames === "number" &&
                    status.invalid_frames > 0 && (
                      <span className="ml-1 opacity-80">
                        · {status.invalid_frames} tramas descartadas
                      </span>
                    )}
                </>
              ) : (
                "Conecta con el servicio local Node.js (127.0.0.1) para recibir lecturas al pulsar «Imprimir»."
              )}
            </p>
          </div>
        </div>

        {/* Controles de conexión */}
        <div className="flex items-center gap-2 flex-wrap">
          {status && !status.simulation_mode && onSelectPort && (
            <div className="flex items-center gap-1">
              <select
                aria-label="Puerto serial COM"
                value={status.port}
                disabled={disabled}
                onChange={(e) => onSelectPort(e.target.value)}
                className="h-7 px-2 rounded text-[11px] font-mono input-theme"
                title="Seleccionar puerto COM del comprobador"
              >
                {!availablePorts.some((p) => p.path === status.port) && (
                  <option value={status.port}>
                    {status.port} (no detectado)
                  </option>
                )}
                {availablePorts.map((p) => (
                  <option key={p.path} value={p.path}>
                    {p.friendlyName
                      ? `${p.path} — ${p.friendlyName}`
                      : p.manufacturer
                        ? `${p.path} (${p.manufacturer})`
                        : p.path}
                  </option>
                ))}
              </select>
              {onRefreshPorts && (
                <button
                  type="button"
                  onClick={onRefreshPorts}
                  disabled={disabled}
                  className="h-7 w-7 rounded flex items-center justify-center transition-colors"
                  style={{
                    border: "1px solid var(--border-color)",
                    color: "var(--text-muted)",
                    backgroundColor: "var(--bg-panel)",
                  }}
                  title="Actualizar lista de puertos COM"
                >
                  <RefreshCw size={11} />
                </button>
              )}
            </div>
          )}

          {status?.simulation_mode &&
            status.device_connected &&
            selectedPointIndex !== null &&
            !disabled && (
              <button
                type="button"
                onClick={triggerSimulation}
                className="h-7 px-2.5 rounded text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                style={{
                  backgroundColor: "rgba(255, 165, 38, 0.15)",
                  color: "#FFA526",
                  border: "1px solid rgba(255, 165, 38, 0.45)",
                }}
                title="Emitir una trama real de captura_serial_01.bin"
              >
                <Play size={11} />
                Simular Imprimir
              </button>
            )}

          {hasToken && (
            <>
              {manualDisconnect ||
              connectionState === "service_disconnected" ? (
                <button
                  type="button"
                  onClick={reconnect}
                  className="h-7 px-2.5 rounded text-[11px] font-medium flex items-center gap-1 transition-colors"
                  style={{
                    border: "1px solid var(--border-color)",
                    color: "var(--text-main)",
                    backgroundColor: "var(--bg-panel)",
                  }}
                >
                  <RefreshCw size={11} />
                  Conectar
                </button>
              ) : (
                <button
                  type="button"
                  onClick={disconnect}
                  className="h-7 px-2.5 rounded text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer"
                  style={{
                    border: "1px solid var(--border-color)",
                    color: "var(--text-muted)",
                    backgroundColor: "var(--bg-panel)",
                  }}
                >
                  <Wifi size={11} />
                  Desconectar
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Token local: se guarda solo en este navegador, nunca en el bundle */}
      {!hasToken && (
        <div
          className="p-3 rounded flex flex-wrap items-center gap-2 text-xs"
          style={{
            backgroundColor: "var(--bg-panel)",
            border: "1px solid var(--border-color)",
          }}
        >
          <KeyRound size={14} className="text-amber-500 shrink-0" />
          <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>
            Ingresa el token de autorización local (<code>WS_AUTH_TOKEN</code>).
            Se guarda en este navegador:
          </span>
          <input
            type="password"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            placeholder="Token local del servicio serial..."
            className="h-7 px-2 rounded input-theme text-xs flex-1 min-w-50"
          />
          <button
            type="button"
            onClick={handleSaveToken}
            className="h-7 px-3 rounded text-[11px] font-semibold"
            style={{
              backgroundColor: "#FFA526",
              color: "#111827",
            }}
          >
            Autorizar
          </button>
        </div>
      )}

      {hasToken && (
        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={() => setToken("")}
            className="text-[10px] underline opacity-70 hover:opacity-100"
            style={{ color: "var(--text-muted)" }}
          >
            Cambiar token local
          </button>
        </div>
      )}

      {/* Errores de comunicación */}
      {lastError && (
        <div
          className="flex items-start gap-2 px-3 py-2 rounded text-[11px]"
          style={{
            backgroundColor: "rgba(239, 68, 68, 0.08)",
            border: "1px solid rgba(239, 68, 68, 0.3)",
            color: "#ef4444",
          }}
        >
          <AlertTriangle size={13} className="shrink-0 mt-0.5" />
          <span>{lastError}</span>
        </div>
      )}

      {unassociatedWarning && (
        <div
          className="flex items-start gap-2 px-3 py-2 rounded text-[11px]"
          style={{
            backgroundColor: "rgba(245, 158, 11, 0.1)",
            border: "1px solid rgba(245, 158, 11, 0.35)",
            color: "#f59e0b",
          }}
        >
          <AlertTriangle size={13} className="shrink-0 mt-0.5" />
          <span>{unassociatedWarning}</span>
        </div>
      )}

      {/* Selección explícita del punto de calibración activo (D3) */}
      <div
        className="pt-2.5 flex flex-col gap-2"
        style={{ borderTop: "1px solid var(--border-color)" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className="text-[11px] font-semibold"
            style={{ color: "var(--text-main)" }}
          >
            Punto de calibración activo (Sesión #{sessionId ?? "—"}):
          </span>
          <span className="text-[10px]" style={{ color: "var(--text-muted)" }}>
            {selectedPointIndex === null
              ? "Haz clic en una celda de la tabla o selecciona un punto antes de pulsar «Imprimir»"
              : selectedRepIndex !== null
                ? `Destino activo: P${selectedPointIndex + 1} · Rep ${selectedRepIndex + 1} (avanza automáticamente al imprimir)`
                : `Cada pulsación de «Imprimir» registra 1 lectura en el Punto ${selectedPointIndex + 1}`}
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {points.map((pt) => {
            const isSelected = selectedPointIndex === pt.index;
            const targetReps = pt.targetRepetitions ?? minRepetitions;
            const meetsMin = pt.readingsCount >= targetReps;
            return (
              <button
                key={pt.index}
                type="button"
                disabled={disabled}
                onClick={() => onSelectPoint(isSelected ? null : pt.index)}
                className="px-2.5 py-1.5 rounded text-[11px] font-mono flex items-center gap-1.5 transition-all disabled:opacity-50"
                style={{
                  backgroundColor: isSelected
                    ? "rgba(255, 165, 38, 0.16)"
                    : "var(--bg-panel)",
                  border: isSelected
                    ? "1px solid #FFA526"
                    : "1px solid var(--border-color)",
                  color: isSelected ? "#FFA526" : "var(--text-main)",
                  fontWeight: isSelected ? 700 : 500,
                }}
              >
                <span>
                  P{pt.index + 1}:{" "}
                  {pt.nominalValue
                    ? `${pt.nominalValue} ${activeReadingUnit}`
                    : "Sin nominal"}
                </span>
                <span
                  className="text-[10px] px-1.5 py-0.2 rounded-full"
                  style={{
                    backgroundColor: meetsMin
                      ? "rgba(16, 185, 129, 0.15)"
                      : "rgba(148, 163, 184, 0.15)",
                    color: meetsMin ? "#10b981" : "var(--text-muted)",
                  }}
                >
                  {pt.readingsCount}/{targetReps}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Confirmaciones explícitas del operador ante lecturas dudosas */}
      <div
        className="pt-2.5 flex flex-wrap items-center gap-4 text-[11px]"
        style={{ borderTop: "1px solid var(--border-color)" }}
      >
        <label
          className="flex items-center gap-1.5 cursor-pointer"
          style={{ color: "var(--text-main)" }}
        >
          <input
            type="checkbox"
            checked={acceptProvisional}
            onChange={(e) => onToggleProvisional(e.target.checked)}
            disabled={
              disabled ||
              (!status?.scale_factor_provisional &&
                !status?.profile_provisional)
            }
            title="Requerido cuando el factor de escala no tiene validación documentada"
          />
          Aceptar factor provisional
        </label>
        <label
          className="flex items-center gap-1.5 cursor-pointer"
          style={{ color: "var(--text-main)" }}
        >
          <input
            type="checkbox"
            checked={replaceOccupied}
            onChange={(e) => onToggleReplace(e.target.checked)}
            disabled={disabled}
            title="Permite sobrescribir una celda que ya tiene lectura"
          />
          Reemplazar lectura en celda ocupada
        </label>
      </div>

      {/* Última medición recibida */}
      {lastMeasurement && displayMeasurementValue && (
        <div
          className="pt-2.5 flex flex-wrap items-center justify-between gap-3 text-[11px]"
          style={{ borderTop: "1px solid var(--border-color)" }}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 size={13} className="text-emerald-500 shrink-0" />
            <span style={{ color: "var(--text-muted)" }}>Última lectura:</span>
            <span
              className="font-mono font-bold text-xs"
              style={{ color: "#FFA526" }}
            >
              {displayMeasurementValue.value} {displayMeasurementValue.unit}
            </span>
            <span
              className="font-mono text-[10px]"
              style={{ color: "var(--text-muted)" }}
            >
              (raw: {lastMeasurement.raw_value} × {lastMeasurement.scale_factor}{" "}
              = {lastMeasurement.measured_value} {lastMeasurement.unit})
            </span>
          </div>
          <span
            className="font-mono text-[10px]"
            style={{ color: "var(--text-muted)" }}
          >
            {new Date(lastMeasurement.timestamp).toLocaleTimeString()}
          </span>
        </div>
      )}
    </div>
  );
}
