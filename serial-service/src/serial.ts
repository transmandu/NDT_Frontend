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
      this.logger.info(`Puerto serial ${this.config.port} abierto (${this.config.baudRate} ${this.config.dataBits}${this.config.parity}${this.config.stopBits})`);
      this.callbacks.onStatusChange(true, null);
    });

    port.on('data', (chunk: Buffer) => {
      this.callbacks.onData(chunk);
    });

    port.on('error', (err: Error) => {
      this.logger.error(`Error en puerto serial ${this.config.port}`, { error: err.message });
      this.callbacks.onStatusChange(false, err.message);
      this.scheduleReconnect();
    });

    port.on('close', () => {
      this.logger.warn(`Puerto serial ${this.config.port} cerrado`);
      this.callbacks.onStatusChange(false, this.stopping ? null : 'Puerto serial desconectado');
      this.scheduleReconnect();
    });

    port.open((err) => {
      if (err) {
        this.logger.error(`No se pudo abrir ${this.config.port}: ${err.message}`);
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
    this.logger.info(`Reintentando conexión a ${this.config.port} en ${(delay / 1000).toFixed(1)}s...`);

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, delay);
  }
}
