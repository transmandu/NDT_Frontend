import fs from 'node:fs';
import type { Logger } from './logger';

export interface SimulatorCallbacks {
  onData: (chunk: Buffer) => void;
  onStatusChange: (connected: boolean, lastError: string | null) => void;
}

/**
 * Simulador de puerto serial basado en captura_serial_01.bin.
 * Divide el archivo binario en sus tramas reales (terminadas en 0x0D)
 * y las emite bajo demanda o periódicamente para pruebas sin hardware.
 */
export class SerialCaptureSimulator {
  private frames: Buffer[] = [];
  private cursor = 0;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly capturePath: string,
    private readonly intervalMs: number,
    private readonly terminatorByte: number,
    private readonly logger: Logger,
    private readonly callbacks: SimulatorCallbacks
  ) {}

  public start(autoEmit: boolean = false): void {
    if (!fs.existsSync(this.capturePath)) {
      const msg = `Archivo de captura no encontrado: ${this.capturePath}`;
      this.logger.error(msg);
      this.callbacks.onStatusChange(false, msg);
      return;
    }

    const raw = fs.readFileSync(this.capturePath);
    this.frames = this.splitFrames(raw);
    this.cursor = 0;

    this.logger.warn(
      `MODO SIMULACIÓN ACTIVO — cargadas ${this.frames.length} tramas reales desde ${this.capturePath}`
    );
    this.callbacks.onStatusChange(true, null);

    if (autoEmit && this.frames.length > 0) {
      this.timer = setInterval(() => {
        this.triggerNext();
      }, this.intervalMs);
    }
  }

  public triggerNext(): void {
    if (this.frames.length === 0) return;
    const frame = this.frames[this.cursor];
    this.cursor = (this.cursor + 1) % this.frames.length;

    // Simular fragmentación realista en 2 chunks para ejercitar el buffer del parser
    const splitPoint = Math.max(1, Math.floor(frame.length / 2));
    const part1 = frame.subarray(0, splitPoint);
    const part2 = frame.subarray(splitPoint);

    this.logger.debug('Simulador emitiendo trama fragmentada', {
      hex: frame.toString('hex'),
    });
    this.callbacks.onData(part1);
    setTimeout(() => this.callbacks.onData(part2), 25);
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.callbacks.onStatusChange(false, null);
  }

  private splitFrames(buffer: Buffer): Buffer[] {
    const result: Buffer[] = [];
    let start = 0;
    for (let i = 0; i < buffer.length; i++) {
      if (buffer[i] === this.terminatorByte) {
        result.push(buffer.subarray(start, i + 1));
        start = i + 1;
      }
    }
    if (start < buffer.length) {
      result.push(buffer.subarray(start));
    }
    return result;
  }
}
