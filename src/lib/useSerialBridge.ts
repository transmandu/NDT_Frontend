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

interface UseSerialBridgeOptions {
  enabled: boolean;
  onMeasurement: (measurement: SerialMeasurement) => void;
}

export function useSerialBridge({
  enabled,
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

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onMeasurementRef = useRef(onMeasurement);
  const processedIdsRef = useRef<Set<string>>(new Set());
  const connectRef = useRef<() => void>(() => {});

  useEffect(() => {
    onMeasurementRef.current = onMeasurement;
  }, [onMeasurement]);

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
      wsRef.current.onopen = null;
      wsRef.current.onmessage = null;
      wsRef.current.onerror = null;
      wsRef.current.onclose = null;
      if (
        wsRef.current.readyState === WebSocket.OPEN ||
        wsRef.current.readyState === WebSocket.CONNECTING
      ) {
        wsRef.current.close();
      }
      wsRef.current = null;
    }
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
            const m = msg.payload as SerialMeasurement;
            // Evitar procesar dos veces la misma trama (por reading_id único),
            // pero conservar todas las lecturas legítimas aunque tengan valores idénticos.
            if (processedIdsRef.current.has(m.reading_id)) {
              return;
            }
            processedIdsRef.current.add(m.reading_id);
            setLastMeasurement(m);
            setLastError(null);
            setConnectionState("measurement_received");
            onMeasurementRef.current(m);
          } else if (msg.type === "serial.error" && msg.payload) {
            const errPayload = msg.payload as { message?: string };
            const errMsg =
              errPayload.message || "Error de comunicación serial";
            setLastError(errMsg);
            setConnectionState("error");
            toast.error(errMsg);
          }
        } catch {
          const errMsg = "Mensaje inválido recibido del servicio serial";
          setLastError(errMsg);
          toast.error(errMsg);
        }
      };

      ws.onerror = () => {
        setLastError(
          "No se pudo conectar con el servicio local serial (127.0.0.1).",
        );
        setConnectionState("service_disconnected");
      };

      ws.onclose = (ev) => {
        wsRef.current = null;
        setStatus(null);
        if (ev.code === 1008 || ev.code === 4001) {
          const errMsg = "Conexión rechazada por autorización local o Origin.";
          setLastError(errMsg);
          setConnectionState("error");
          toast.error(errMsg);
          return;
        }
        setConnectionState("service_disconnected");
        if (enabled && !manualDisconnect && token) {
          reconnectTimerRef.current = setTimeout(() => {
            connectRef.current();
          }, 4000);
        }
      };
    } catch {
      queueMicrotask(() => {
        setLastError("URL del servicio WebSocket serial inválida.");
        setConnectionState("error");
      });
    }
  }, [enabled, manualDisconnect, token, cleanupSocket]);

  useEffect(() => {
    connectRef.current = connect;
  }, [connect]);

  useEffect(() => {
    if (!enabled || manualDisconnect || !token) {
      cleanupSocket();
      return;
    }

    connect();
    return () => {
      cleanupSocket();
    };
  }, [enabled, manualDisconnect, token, connect, cleanupSocket]);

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
    // Si ya estaba en false, forzamos reconexión directa
    if (!manualDisconnect) {
      connect();
    }
  }, [manualDisconnect, connect]);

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
