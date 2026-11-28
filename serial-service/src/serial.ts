import { SerialPort } from 'serialport';
import type { ServiceConfig } from './config';
import type { Logger } from './logger';

export interface SerialManagerCallbacks {
  onData: (chunk: Buffer) => void;
  onStatusChange: (connected: boolean, lastError: string | null) => void;
}

const INITIAL_BACKOFF_MS = 2000;
const MAX_BACKOFF_MS = 30000;

export class SerialPortManager {
  private port: SerialPort | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private backoffMs = INITIAL_BACKOFF_MS;
  private stopping = false;

  constructor(
    private readonly config: ServiceConfig['serial'],
    private readonly logger: Logger,
    private readonly callbacks: SerialManagerCallbacks
  ) {}

  public start(): void {
    this.stopping = false;
    this.connect();
  }

  public async stop(): Promise<void> {
    this.stopping = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    if (this.port && this.port.isOpen) {
      await new Promise<void>((resolve) => {
        this.port?.close((err) => {
          if (err) {
            this.logger.warn('Error cerrando puerto serial al detener servicio', { error: err.message });
          }
          resolve();
        });
      });
    }
    this.port = null;
    this.callbacks.onStatusChange(false, null);
  }

  private connect(): void {
    if (this.stopping) return;

    this.logger.info(`Abriendo puerto serial ${this.config.port}...`, {
      baudRate: this.config.baudRate,
      dataBits: this.config.dataBits,
      parity: this.config.parity,
      stopBits: this.config.stopBits,
      flowControl: this.config.flowControl,
    });

    const port = new SerialPort({
      path: this.config.port,
      baudRate: this.config.baudRate,
      dataBits: this.config.dataBits,
      parity: this.config.parity,
      stopBits: this.config.stopBits,
      rtscts: this.config.flowControl === 'rtscts',
      xon: this.config.flowControl === 'xonxoff',
      xoff: this.config.flowControl === 'xonxoff',
      autoOpen: false,
    });

    this.port = port;

    port.on('open', () => {
      this.backoffMs = INITIAL_BACKOFF_MS;
      this.logger.info(`Puerto serial ${this.config.port} abierto correctamente (9600 8N1 / escuchando tramas)`);
      this.callbacks.onStatusChange(true, null);
    });

    port.on('data', (chunk: Buffer) => {
      this.callbacks.onData(chunk);
    });

    port.on('error', (err: Error) => {
      this.logger.error(`Error en puerto serial ${this.config.port}`, { error: err.message });
      this.callbacks.onStatusChange(false, err.message);
      if (!port.isOpen) {
        this.scheduleReconnect();
      }
    });

    port.on('close', () => {
      this.logger.warn(`Puerto serial ${this.config.port} cerrado`);
      this.callbacks.onStatusChange(false, this.stopping ? null : 'Puerto serial desconectado');
      if (!this.stopping) {
        this.scheduleReconnect();
      }
    });

    port.open((err) => {
      if (err) {
        this.logger.error(`No se pudo abrir ${this.config.port}: ${err.message}`);
        this.callbacks.onStatusChange(false, err.message);
        this.scheduleReconnect();
      }
    });
  }

  private scheduleReconnect(): void {
    if (this.stopping || this.reconnectTimer) return;

    const delay = this.backoffMs;
    this.backoffMs = Math.min(this.backoffMs * 2, MAX_BACKOFF_MS);
    this.logger.info(`Reintentando conexión a ${this.config.port} en ${delay / 1000}s...`);

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }
}
