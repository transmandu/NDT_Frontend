"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import type {
  SerialConnectionState,
  SerialMeasurement,
  SerialServiceStatus,
} from "@/types/calibration";

const DEFAULT_WS_URL =
  process.env.NEXT_PUBLIC_SERIAL_WS_URL || "ws://127.0.0.1:8765";
const ENV_TOKEN = process.env.NEXT_PUBLIC_SERIAL_WS_TOKEN || "";
const TOKEN_STORAGE_KEY = "ndt_serial_ws_token";
const MAX_PROCESSED_IDS = 500;
const RECONNECT_DELAY_MS = 4000;
const TOAST_DEDUPE_MS = 3000;

interface UseSerialBridgeOptions {
  enabled: boolean;
  sessionId?: number | null;
  onMeasurement: (measurement: SerialMeasurement) => void;
}

function isSerialMeasurement(value: unknown): value is SerialMeasurement {
  if (!value || typeof value !== "object") return false;
  const m = value as Record<string, unknown>;
  return (
    typeof m.reading_id === "string" &&
    typeof m.measured_value === "number" &&
    Number.isFinite(m.measured_value) &&
    typeof m.unit === "string" &&
    typeof m.raw_value === "string" &&
    typeof m.frame_hex === "string" &&
    typeof m.timestamp === "string" &&
    typeof m.scale_factor === "number" &&
    (m.source === "serial_port" || m.source === "simulator")
  );
}

export function useSerialBridge({
  enabled,
  sessionId,
  onMeasurement,
}: UseSerialBridgeOptions) {
  const [token, setTokenState] = useState<string>(() => {
    if (ENV_TOKEN) return ENV_TOKEN;
    if (typeof window !== "undefined") {
      return sessionStorage.getItem(TOKEN_STORAGE_KEY) || "";
    }
    return "";
  });

  const [connectionState, setConnectionState] =
    useState<SerialConnectionState>("service_disconnected");
  const [status, setStatus] = useState<SerialServiceStatus | null>(null);
  const [lastMeasurement, setLastMeasurement] =
    useState<SerialMeasurement | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [manualDisconnect, setManualDisconnect] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onMeasurementRef = useRef(onMeasurement);
  const processedIdsRef = useRef<Set<string>>(new Set());
  const connectRef = useRef<() => void>(() => {});
  const mountedRef = useRef(true);
  const lastToastRef = useRef<{ message: string; at: number } | null>(null);

  useEffect(() => {
    onMeasurementRef.current = onMeasurement;
  }, [onMeasurement]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    processedIdsRef.current.clear();
  }, [sessionId]);

  const showErrorToast = useCallback((message: string) => {
    const now = Date.now();
    const last = lastToastRef.current;
    if (last && last.message === message && now - last.at < TOAST_DEDUPE_MS) {
      return;
    }
    lastToastRef.current = { message, at: now };
    toast.error(message);
  }, []);

  const setToken = useCallback((newToken: string) => {
    const trimmed = newToken.trim();
    setTokenState(trimmed);
    if (typeof window !== "undefined") {
      if (trimmed) sessionStorage.setItem(TOKEN_STORAGE_KEY, trimmed);
      else sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  }, []);

  const cleanupSocket = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (wsRef.current) {
      const socket = wsRef.current;
      socket.onopen = null;
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
      if (
        socket.readyState === WebSocket.OPEN ||
        socket.readyState === WebSocket.CONNECTING
      ) {
        socket.close();
      }
      wsRef.current = null;
    }
  }, []);

  const markProcessed = useCallback((id: string): boolean => {
    if (processedIdsRef.current.has(id)) return false;
    processedIdsRef.current.add(id);
    if (processedIdsRef.current.size > MAX_PROCESSED_IDS) {
      const oldest = processedIdsRef.current.values().next().value;
      if (typeof oldest === "string") processedIdsRef.current.delete(oldest);
    }
    return true;
  }, []);

  const connect = useCallback(() => {
    if (!enabled || manualDisconnect || !token) return;

    cleanupSocket();

    try {
      const url = new URL(DEFAULT_WS_URL);
      url.searchParams.set("token", token);

      const ws = new WebSocket(url.toString());
      wsRef.current = ws;

      ws.onopen = () => {
        setLastError(null);
        ws.send(JSON.stringify({ type: "status.request" }));
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            type: string;
            payload?: unknown;
          };

          if (msg.type === "status.update" && msg.payload) {
            const st = msg.payload as SerialServiceStatus;
            setStatus(st);
            if (st.last_error) {
              setLastError(st.last_error);
              setConnectionState(st.device_connected ? "ready" : "error");
            } else if (!st.device_connected) {
              setConnectionState("device_disconnected");
            } else {
              setConnectionState("ready");
            }
          } else if (msg.type === "measurement.received" && msg.payload) {
            if (!isSerialMeasurement(msg.payload)) {
              setLastError("Trama recibida con formato inesperado.");
              return;
            }
            // Dedupe por reading_id conservando lecturas legítimas con el mismo valor.
            if (!markProcessed(msg.payload.reading_id)) return;
            setLastMeasurement(msg.payload);
            setLastError(null);
            setConnectionState("measurement_received");
            onMeasurementRef.current(msg.payload);
          } else if (msg.type === "serial.error" && msg.payload) {
            const errPayload = msg.payload as { message?: string };
            const errMsg =
              errPayload.message || "Error de comunicación serial";
            setLastError(errMsg);
            setConnectionState("error");
            showErrorToast(errMsg);
          }
        } catch {
          const errMsg = "Mensaje inválido recibido del servicio serial";
          setLastError(errMsg);
          showErrorToast(errMsg);
        }
      };

      ws.onerror = () => {
        const errMsg =
          "No se pudo conectar con el servicio serial local (127.0.0.1). Verificá que esté corriendo, el token y ALLOWED_ORIGINS.";
        setLastError(errMsg);
        setConnectionState("service_disconnected");
      };

      ws.onclose = (ev) => {
        wsRef.current = null;
        setStatus(null);
        if (ev.code === 1008 || ev.code === 4001) {
          const errMsg = "Conexión rechazada por autorización local u Origin.";
          setLastError(errMsg);
          setConnectionState("error");
          showErrorToast(errMsg);
          return;
        }
        setConnectionState("service_disconnected");
        if (mountedRef.current && enabled && !manualDisconnect && token) {
          reconnectTimerRef.current = setTimeout(() => {
            reconnectTimerRef.current = null;
            connectRef.current();
          }, RECONNECT_DELAY_MS);
        }
      };
    } catch {
      queueMicrotask(() => {
        if (!mountedRef.current) return;
        setLastError("URL del servicio WebSocket serial inválida.");
        setConnectionState("error");
      });
    }
  }, [enabled, manualDisconnect, token, cleanupSocket, markProcessed, showErrorToast]);

  useEffect(() => {
    connectRef.current = connect;
  }, [connect]);

  // Un único punto de conexión: `reconnect` solo invalida este efecto.
  useEffect(() => {
    if (!enabled || manualDisconnect || !token) {
      cleanupSocket();
      return;
    }

    connect();
    return () => {
      cleanupSocket();
    };
  }, [enabled, manualDisconnect, token, retryNonce, connect, cleanupSocket]);

  const effectiveConnectionState: SerialConnectionState =
    !enabled || manualDisconnect || !token
      ? "service_disconnected"
      : connectionState;
  const effectiveStatus =
    !enabled || manualDisconnect || !token ? null : status;

  const disconnect = useCallback(() => {
    setManualDisconnect(true);
    cleanupSocket();
    setConnectionState("service_disconnected");
    setStatus(null);
  }, [cleanupSocket]);

  const reconnect = useCallback(() => {
    setManualDisconnect(false);
    setLastError(null);
    setRetryNonce((value) => value + 1);
  }, []);

  const triggerSimulation = useCallback(() => {
    if (
      wsRef.current &&
      wsRef.current.readyState === WebSocket.OPEN &&
      status?.simulation_mode
    ) {
      wsRef.current.send(JSON.stringify({ type: "simulation.trigger" }));
    }
  }, [status?.simulation_mode]);

  return {
    connectionState: effectiveConnectionState,
    status: effectiveStatus,
    lastMeasurement,
    lastError,
    hasToken: Boolean(token),
    isEnvToken: Boolean(ENV_TOKEN),
    token,
    setToken,
    manualDisconnect,
    disconnect,
    reconnect,
    triggerSimulation,
  };
}
