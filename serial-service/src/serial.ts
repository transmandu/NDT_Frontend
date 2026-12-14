import { SerialPort } from 'serialport';
import type { ServiceConfig } from './config';
import type { Logger } from './logger';

export interface SerialPortInfo {
  path: string;
  manufacturer?: string;
  friendlyName?: string;
  serialNumber?: string;
}

export interface SerialManagerCallbacks {
  onData: (chunk: Buffer) => void;
  onStatusChange: (connected: boolean, lastError: string | null) => void;
}

const INITIAL_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 10000;

export class SerialPortManager {
  private port: SerialPort | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private backoffMs = INITIAL_BACKOFF_MS;
  private stopping = false;
  private currentPort: string;

  constructor(
    private readonly config: ServiceConfig['serial'],
    private readonly logger: Logger,
    private readonly callbacks: SerialManagerCallbacks
  ) {
    this.currentPort = config.port;
  }

  public static async listPorts(): Promise<SerialPortInfo[]> {
    const ports = await SerialPort.list();
    return ports
      .map((p) => {
        const record = p as unknown as {
          path: string;
          manufacturer?: string;
          friendlyName?: string;
          serialNumber?: string;
        };
        return {
          path: record.path,
          ...(record.manufacturer ? { manufacturer: record.manufacturer } : {}),
          ...(record.friendlyName ? { friendlyName: record.friendlyName } : {}),
          ...(record.serialNumber ? { serialNumber: record.serialNumber } : {}),
        };
      })
      .sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
  }

  public getPort(): string {
    return this.currentPort;
  }

  public setPort(newPort: string): void {
    const trimmed = newPort.trim();
    if (!trimmed) return;
    if (trimmed === this.currentPort && this.port?.isOpen) return;

    this.logger.info(`Cambiando puerto serial de ${this.currentPort} a ${trimmed}`);
    this.currentPort = trimmed;
    this.backoffMs = INITIAL_BACKOFF_MS;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (!this.stopping) {
      void this.connect();
    }
  }

  public start(): void {
    this.stopping = false;
    void this.connect();
  }

  public async stop(): Promise<void> {
    this.stopping = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    await this.disposePort();
    this.callbacks.onStatusChange(false, null);
  }

  private async connect(): Promise<void> {
    if (this.stopping) return;

    // Un puerto anterior puede quedar con listeners vivos tras un error; se
    // liberan antes de abrir el siguiente para no duplicar eventos ni cierres.
    await this.disposePort();
    if (this.stopping) return;

    const targetPort = this.currentPort;

    this.logger.info(`Abriendo puerto serial ${targetPort}...`, {
      baudRate: this.config.baudRate,
      dataBits: this.config.dataBits,
      parity: this.config.parity,
      stopBits: this.config.stopBits,
      flowControl: this.config.flowControl,
    });

    const port = new SerialPort({
      path: targetPort,
      baudRate: this.config.baudRate,
      dataBits: this.config.dataBits,
      parity: this.config.parity,
      stopBits: this.config.stopBits,
      rtscts: this.config.flowControl === 'rtscts',
      xon: this.config.flowControl === 'xonxoff',
      xoff: this.config.flowControl === 'xonxoff',
      highWaterMark: 64,
      autoOpen: false,
    });

    this.port = port;

    port.on('open', () => {
      this.backoffMs = INITIAL_BACKOFF_MS;
      // Señalizar DTR/RTS activos cuando no hay control de flujo por hardware:
      // muchos comprobadores RS-232 retienen la transmisión hasta ver RTS alto
      // (o agotan un timeout interno antes de enviar).
      if (this.config.flowControl === 'none') {
        port.set({ dtr: true, rts: true }, (setErr) => {
          if (setErr) {
            this.logger.warn(`No se pudo activar DTR/RTS en ${targetPort}`, {
              error: setErr.message,
            });
          }
        });
      }
      this.logger.info(`Puerto serial ${targetPort} abierto (${this.config.baudRate} ${this.config.dataBits}${this.config.parity}${this.config.stopBits})`);
      this.callbacks.onStatusChange(true, null);
    });

    port.on('data', (chunk: Buffer) => {
      this.callbacks.onData(chunk);
    });

    port.on('error', (err: Error) => {
      this.logger.error(`Error en puerto serial ${targetPort}`, { error: err.message });
      this.callbacks.onStatusChange(false, err.message);
      this.scheduleReconnect();
    });

    port.on('close', () => {
      this.logger.warn(`Puerto serial ${targetPort} cerrado`);
      this.callbacks.onStatusChange(false, this.stopping ? null : 'Puerto serial desconectado');
      this.scheduleReconnect();
    });

    port.open((err) => {
      if (err) {
        this.logger.error(`No se pudo abrir ${targetPort}: ${err.message}`);
        this.callbacks.onStatusChange(false, err.message);
        this.scheduleReconnect();
      }
    });
  }

  private async disposePort(): Promise<void> {
    const port = this.port;
    this.port = null;
    if (!port) return;

    port.removeAllListeners();
    if (!port.isOpen) return;

    await new Promise<void>((resolve) => {
      port.close((err) => {
        if (err) {
          this.logger.warn('Error cerrando puerto serial', { error: err.message });
        }
        resolve();
      });
    });
  }

  private scheduleReconnect(): void {
    if (this.stopping || this.reconnectTimer) return;

    // Jitter para que varios servicios no reconecten exactamente al mismo tiempo.
    const delay = Math.round(this.backoffMs * (0.8 + Math.random() * 0.4));
    this.backoffMs = Math.min(this.backoffMs * 2, MAX_BACKOFF_MS);
    this.logger.info(`Reintentando conexión a ${this.currentPort} en ${(delay / 1000).toFixed(1)}s...`);

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, delay);
  }
}
