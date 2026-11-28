import http from 'node:http';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import type { ServiceConfig } from './config';
import type { Logger } from './logger';
import type { NormalizedMeasurement } from './normalizer';

export interface SerialStatusPayload {
  service_connected: boolean;
  device_connected: boolean;
  port: string;
  simulation_mode: boolean;
  scale_factor: number;
  unit: string;
  last_error: string | null;
  updated_at: string;
}

export type ServerOutboundMessage =
  | { type: 'status.update'; payload: SerialStatusPayload }
  | { type: 'measurement.received'; payload: NormalizedMeasurement }
  | {
      type: 'serial.error';
      payload: {
        code: string;
        message: string;
        raw_hex?: string;
        timestamp: string;
      };
    }
  | { type: 'pong'; timestamp: string };

function safeTokenCompare(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) {
    // Ejecutar timingSafeEqual de longitud fija para no filtrar longitud
    const dummy = Buffer.alloc(b.length);
    crypto.timingSafeEqual(dummy, b);
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

export class LocalWsServer {
  private readonly httpServer: http.Server;
  private readonly wss: WebSocketServer;
  private readonly clients = new Set<WebSocket>();
  private currentStatus: SerialStatusPayload;
  private readonly onTriggerSimulation?: () => void;

  constructor(
    private readonly config: ServiceConfig,
    private readonly logger: Logger,
    options?: { onTriggerSimulation?: () => void }
  ) {
    this.onTriggerSimulation = options?.onTriggerSimulation;
    this.currentStatus = {
      service_connected: true,
      device_connected: false,
      port: config.serial.port,
      simulation_mode: config.simulation.enabled,
      scale_factor: config.metrology.scaleFactor,
      unit: config.metrology.unit,
      last_error: null,
      updated_at: new Date().toISOString(),
    };

    this.httpServer = http.createServer((_req, res) => {
      // No exponer endpoints HTTP abiertos; solo health mínimo en loopback si se consulta
      res.writeHead(426, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Upgrade Required: use WebSocket' }));
    });

    this.wss = new WebSocketServer({ noServer: true });

    this.httpServer.on('upgrade', (req, socket, head) => {
      const origin = req.headers.origin;

      // D2: Validar Origin estrictamente
      if (!origin || !this.config.ws.allowedOrigins.includes(origin)) {
        this.logger.warn('Conexión WebSocket rechazada por Origin no autorizado', {
          origin: origin ?? 'missing',
          remoteAddress: req.socket.remoteAddress,
        });
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      // D2: Validar autorización local mediante token
      let providedToken = '';
      try {
        const url = new URL(req.url ?? '/', `http://${this.config.ws.host}:${this.config.ws.port}`);
        providedToken = url.searchParams.get('token') ?? '';
      } catch {
        providedToken = '';
      }
      if (!providedToken && typeof req.headers['x-serial-token'] === 'string') {
        providedToken = req.headers['x-serial-token'];
      }

      if (!providedToken || !safeTokenCompare(providedToken, this.config.ws.authToken)) {
        this.logger.warn('Conexión WebSocket rechazada por token inválido o ausente', {
          origin,
          remoteAddress: req.socket.remoteAddress,
        });
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.wss.emit('connection', ws, req);
      });
    });

    this.wss.on('connection', (ws) => {
      this.clients.add(ws);
      this.logger.info('Cliente WebSocket conectado', { totalClients: this.clients.size });

      // Enviar estado real inmediatamente al conectar
      this.sendTo(ws, { type: 'status.update', payload: this.currentStatus });

      ws.on('message', (data) => {
        try {
          const parsed = JSON.parse(data.toString('utf8')) as { type?: string };
          if (parsed.type === 'status.request') {
            this.sendTo(ws, { type: 'status.update', payload: this.currentStatus });
          } else if (parsed.type === 'ping') {
            this.sendTo(ws, { type: 'pong', timestamp: new Date().toISOString() });
          } else if (parsed.type === 'simulation.trigger' && this.config.simulation.enabled) {
            this.onTriggerSimulation?.();
          }
        } catch {
          this.logger.warn('Mensaje WebSocket entrante inválido ignorado');
        }
      });

      ws.on('close', () => {
        this.clients.delete(ws);
        this.logger.info('Cliente WebSocket desconectado', { totalClients: this.clients.size });
      });

      ws.on('error', (err) => {
        this.logger.error('Error en socket WebSocket', { error: err.message });
      });
    });
  }

  public async start(): Promise<number> {
    return new Promise((resolve, reject) => {
      this.httpServer.once('error', reject);
      // D2: Escuchar exclusivamente en 127.0.0.1
      this.httpServer.listen(this.config.ws.port, this.config.ws.host, () => {
        this.httpServer.removeListener('error', reject);
        const addr = this.httpServer.address();
        const boundPort = typeof addr === 'object' && addr ? addr.port : this.config.ws.port;
        this.logger.info(`Servidor WebSocket escuchando en ws://${this.config.ws.host}:${boundPort}`);
        resolve(boundPort);
      });
    });
  }

  public async stop(): Promise<void> {
    for (const client of this.clients) {
      client.close(1001, 'Service shutting down');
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
    this.broadcast({ type: 'status.update', payload: this.currentStatus });
  }

  public broadcastMeasurement(measurement: NormalizedMeasurement): void {
    this.broadcast({ type: 'measurement.received', payload: measurement });
  }

  public broadcastError(code: string, message: string, rawHex?: string): void {
    this.broadcast({
      type: 'serial.error',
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
      if (client.readyState === WebSocket.OPEN) {
        client.send(json);
      }
    }
  }

  private sendTo(ws: WebSocket, message: ServerOutboundMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(message));
    }
  }
}
