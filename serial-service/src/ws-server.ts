import http from "node:http";
import crypto from "node:crypto";
import { WebSocketServer, WebSocket } from "ws";
import type { ServiceConfig } from "./config";
import type { Logger } from "./logger";
import type { NormalizedMeasurement } from "./normalizer";
import type { SerialPortInfo } from "./serial";

export interface SerialStatusPayload {
  device_id: string;
  display_name: string;
  profile_id: string;
  profile_version: number;
  profile_hash: string;
  profile_provisional: boolean;
  registered_frames: number;
  service_connected: boolean;
  device_connected: boolean;
  port: string;
  simulation_mode: boolean;
  scale_factor: number;
  scale_factor_validation_id: string;
  scale_factor_provisional: boolean;
  dropped_bytes: number;
  invalid_frames: number;
  pending_bytes: number;
  unit: string;
  last_error: string | null;
  updated_at: string;
}

export type ServerOutboundMessage =
  | { type: "status.update"; payload: SerialStatusPayload }
  | {
      type: "ports.update";
      payload: { ports: SerialPortInfo[]; current_port: string };
    }
  | { type: "measurement.received"; payload: NormalizedMeasurement }
  | {
      type: "serial.error";
      payload: {
        code: string;
        message: string;
        raw_hex?: string;
        timestamp: string;
      };
    }
  | { type: "pong"; timestamp: string };

function safeTokenCompare(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) {
    // Ejecutar timingSafeEqual de longitud fija para no filtrar longitud
    const dummy = Buffer.alloc(b.length);
    crypto.timingSafeEqual(dummy, b);
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

const MAX_INBOUND_MESSAGE_BYTES = 1024;
const MIN_SIMULATION_TRIGGER_MS = 100;
const HEARTBEAT_INTERVAL_MS = 30_000;
const SAFE_PORT_REGEX = /^[A-Za-z0-9_./:-]{1,64}$/;

export class LocalWsServer {
  private readonly httpServer: http.Server;
  private readonly wss: WebSocketServer;
  private readonly clients = new Set<WebSocket>();
  private readonly alive = new WeakSet<WebSocket>();
  private readonly lastSimulationTrigger = new WeakMap<WebSocket, number>();
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private currentStatus: SerialStatusPayload;
  private readonly onTriggerSimulation?: () => void;
  private readonly onListPorts?: () => Promise<SerialPortInfo[]>;
  private readonly onSelectPort?: (port: string) => void;

  constructor(
    private readonly config: ServiceConfig,
    private readonly logger: Logger,
    options?: {
      onTriggerSimulation?: () => void;
      onListPorts?: () => Promise<SerialPortInfo[]>;
      onSelectPort?: (port: string) => void;
    },
  ) {
    this.onTriggerSimulation = options?.onTriggerSimulation;
    this.onListPorts = options?.onListPorts;
    this.onSelectPort = options?.onSelectPort;
    const profile = config.activeProfile;
    this.currentStatus = {
      device_id: config.metrology.deviceId,
      display_name: profile.display_name,
      profile_id: profile.profile_id,
      profile_version: profile.profile_version,
      profile_hash: config.profileHash,
      profile_provisional:
        config.metrology.scaleFactorProvisional ||
        profile.metrology.default.scale_factor_provisional ||
        Object.values(profile.metrology.frame_profiles).some(
          (entry) =>
            entry.scale_factor_provisional ||
            /^provisional/i.test(entry.scale_factor_validation_id),
        ),
      registered_frames: profile.codec.prefixes.length,
      service_connected: true,
      device_connected: false,
      port: config.serial.port,
      simulation_mode: config.simulation.enabled,
      scale_factor: config.metrology.scaleFactor,
      scale_factor_validation_id: config.metrology.scaleFactorValidationId,
      scale_factor_provisional: config.metrology.scaleFactorProvisional,
      dropped_bytes: 0,
      invalid_frames: 0,
      pending_bytes: 0,
      unit: config.metrology.unit,
      last_error: null,
      updated_at: new Date().toISOString(),
    };

    this.httpServer = http.createServer((_req, res) => {
      // No exponer endpoints HTTP abiertos; solo health mínimo en loopback si se consulta
      res.writeHead(426, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Upgrade Required: use WebSocket" }));
    });

    this.wss = new WebSocketServer({
      noServer: true,
      perMessageDeflate: false,
    });

    this.httpServer.on("upgrade", (req, socket, head) => {
      const origin = req.headers.origin;

      // D2: Validar Origin estrictamente
      if (!origin || !this.config.ws.allowedOrigins.includes(origin)) {
        this.logger.warn(
          "Conexión WebSocket rechazada por Origin no autorizado",
          {
            origin: origin ?? "missing",
            remoteAddress: req.socket.remoteAddress,
          },
        );
        socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
        socket.destroy();
        return;
      }

      // D2: Validar autorización local mediante token
      let providedToken = "";
      try {
        const url = new URL(
          req.url ?? "/",
          `http://${this.config.ws.host}:${this.config.ws.port}`,
        );
        providedToken = url.searchParams.get("token") ?? "";
      } catch {
        providedToken = "";
      }
      if (!providedToken && typeof req.headers["x-serial-token"] === "string") {
        providedToken = req.headers["x-serial-token"];
      }

      if (
        !providedToken ||
        !safeTokenCompare(providedToken, this.config.ws.authToken)
      ) {
        this.logger.warn(
          "Conexión WebSocket rechazada por token inválido o ausente",
          {
            origin,
            remoteAddress: req.socket.remoteAddress,
          },
        );
        socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
        socket.destroy();
        return;
      }

      this.wss.handleUpgrade(req, socket, head, (ws) => {
        if ("setNoDelay" in socket && typeof socket.setNoDelay === "function") {
          socket.setNoDelay(true);
        }
        this.wss.emit("connection", ws, req);
      });
    });

    this.wss.on("connection", (ws) => {
      this.clients.add(ws);
      this.alive.add(ws);
      this.logger.info("Cliente WebSocket conectado", {
        totalClients: this.clients.size,
      });

      // Enviar estado real inmediatamente al conectar
      this.sendTo(ws, { type: "status.update", payload: this.currentStatus });

      ws.on("pong", () => this.alive.add(ws));

      ws.on("message", (data, isBinary) => {
        const text = data.toString("utf8");
        if (isBinary || text.length > MAX_INBOUND_MESSAGE_BYTES) {
          this.logger.warn(
            "Mensaje WebSocket entrante rechazado (binario o demasiado grande)",
          );
          return;
        }

        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          this.logger.warn("Mensaje WebSocket entrante inválido ignorado");
          return;
        }

        const type =
          parsed !== null && typeof parsed === "object" && "type" in parsed
            ? (parsed as { type?: unknown }).type
            : undefined;

        if (type === "status.request") {
          this.sendTo(ws, {
            type: "status.update",
            payload: this.currentStatus,
          });
        } else if (type === "ports.list") {
          void (this.onListPorts ? this.onListPorts() : Promise.resolve([]))
            .then((ports) => {
              this.sendTo(ws, {
                type: "ports.update",
                payload: { ports, current_port: this.currentStatus.port },
              });
            })
            .catch((err) => {
              this.logger.warn("Error listando puertos seriales", {
                error: err instanceof Error ? err.message : String(err),
              });
            });
        } else if (type === "port.select") {
          const payloadObj =
            parsed !== null && typeof parsed === "object" && "payload" in parsed
              ? (parsed as { payload?: unknown }).payload
              : undefined;
          const requestedPort =
            payloadObj !== null &&
            typeof payloadObj === "object" &&
            "port" in payloadObj
              ? (payloadObj as { port?: unknown }).port
              : undefined;
          if (
            typeof requestedPort !== "string" ||
            !SAFE_PORT_REGEX.test(requestedPort.trim())
          ) {
            this.sendTo(ws, {
              type: "serial.error",
              payload: {
                code: "INVALID_PORT",
                message: "Nombre de puerto serial inválido.",
                timestamp: new Date().toISOString(),
              },
            });
            return;
          }
          this.onSelectPort?.(requestedPort.trim());
        } else if (type === "ping") {
          this.sendTo(ws, {
            type: "pong",
            timestamp: new Date().toISOString(),
          });
        } else if (
          type === "simulation.trigger" &&
          this.config.simulation.enabled
        ) {
          const now = Date.now();
          const last = this.lastSimulationTrigger.get(ws) ?? 0;
          if (now - last < MIN_SIMULATION_TRIGGER_MS) return;
          this.lastSimulationTrigger.set(ws, now);
          this.onTriggerSimulation?.();
        } else {
          this.logger.warn("Tipo de mensaje WebSocket no reconocido", {
            type: String(type),
          });
        }
      });

      ws.on("close", () => {
        this.clients.delete(ws);
        this.logger.info("Cliente WebSocket desconectado", {
          totalClients: this.clients.size,
        });
      });

      ws.on("error", (err) => {
        this.logger.error("Error en socket WebSocket", { error: err.message });
      });
    });
  }

  public async start(): Promise<number> {
    return new Promise((resolve, reject) => {
      this.httpServer.once("error", reject);
      // D2: Escuchar exclusivamente en 127.0.0.1
      this.httpServer.listen(this.config.ws.port, this.config.ws.host, () => {
        this.httpServer.removeListener("error", reject);
        const addr = this.httpServer.address();
        const boundPort =
          typeof addr === "object" && addr ? addr.port : this.config.ws.port;
        this.logger.info(
          `Servidor WebSocket escuchando en ws://${this.config.ws.host}:${boundPort}`,
        );
        this.heartbeatTimer = setInterval(() => {
          for (const client of this.clients) {
            if (!this.alive.has(client)) {
              this.logger.warn(
                "Cliente WebSocket sin respuesta al heartbeat; cerrando",
              );
              client.terminate();
              continue;
            }
            this.alive.delete(client);
            client.ping();
          }
        }, HEARTBEAT_INTERVAL_MS);
        resolve(boundPort);
      });
    });
  }

  public async stop(): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    for (const client of this.clients) {
      client.close(1001, "Service shutting down");
    }
    this.clients.clear();

    await new Promise<void>((resolve) => {
      this.wss.close(() => resolve());
    });
    await new Promise<void>((resolve) => {
      this.httpServer.close(() => resolve());
    });
  }

  public updateStatus(partial: Partial<SerialStatusPayload>): void {
    this.currentStatus = {
      ...this.currentStatus,
      ...partial,
      updated_at: new Date().toISOString(),
    };
    this.broadcast({ type: "status.update", payload: this.currentStatus });
  }

  public broadcastMeasurement(measurement: NormalizedMeasurement): void {
    this.broadcast({ type: "measurement.received", payload: measurement });
  }

  public broadcastError(code: string, message: string, rawHex?: string): void {
    this.broadcast({
      type: "serial.error",
      payload: {
        code,
        message,
        ...(rawHex ? { raw_hex: rawHex } : {}),
        timestamp: new Date().toISOString(),
      },
    });
  }

  public getStatus(): SerialStatusPayload {
    return this.currentStatus;
  }

  private broadcast(message: ServerOutboundMessage): void {
    const json = JSON.stringify(message);
    for (const client of this.clients) {
      this.safeSend(client, json);
    }
  }

  private sendTo(ws: WebSocket, message: ServerOutboundMessage): void {
    this.safeSend(ws, JSON.stringify(message));
  }

  private safeSend(ws: WebSocket, payload: string): void {
    if (ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(payload);
    } catch (err) {
      this.logger.warn("Error enviando mensaje WebSocket; cerrando cliente", {
        error: err instanceof Error ? err.message : String(err),
      });
      ws.terminate();
    }
  }
}
