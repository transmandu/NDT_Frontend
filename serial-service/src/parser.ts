import crypto from 'node:crypto';

/**
 * Prefijo de trama observado en captura_serial_01.bin:
 *   0x02: STX (inicio de trama)
 *   0x91: Byte de control propietario (significado oficial pendiente de documentación)
 *   0x42: Carácter ASCII 'B'
 *   0x20: Carácter ASCII espacio ' '
 */
export const EXPECTED_PREFIX = Buffer.from([0x02, 0x91, 0x42, 0x20]);
export const START_BYTE = 0x02;
export const DEFAULT_TERMINATOR_BYTE = 0x0d; // CR
const MAX_BUFFER_SIZE = 4096;
const MAX_FRAME_LENGTH = 64; // prefijo + hasta 59 dígitos + terminador
const STALE_PARTIAL_FRAME_MS = 5000;

export interface ParsedFrame {
  frameId: string;
  rawValue: string;
  numericRawValue: number;
  rawHex: string;
  receivedAt: string;
}

export interface InvalidFrame {
  reason: string;
  rawHex: string;
  receivedAt: string;
}

export interface ParseResult {
  frames: ParsedFrame[];
  invalidFrames: InvalidFrame[];
}

export interface ParserStats {
  dropped_bytes: number;
  invalid_frames: number;
  pending_bytes: number;
}

export class TorqueFrameParser {
  private buffer: Buffer = Buffer.alloc(0);
  private readonly terminatorByte: number;
  private droppedBytes = 0;
  private invalidFramesCount = 0;
  private lastPushAt = Date.now();

  constructor(terminatorByte: number = DEFAULT_TERMINATOR_BYTE) {
    this.terminatorByte = terminatorByte;
  }

  /**
   * Incorpora un fragmento binario al buffer acumulado y extrae todas las tramas
   * completas válidas e inválidas encontradas.
   */
  public push(chunk: Buffer): ParseResult {
    const frames: ParsedFrame[] = [];
    const invalidFrames: InvalidFrame[] = [];
    const now = Date.now();

    if (!Buffer.isBuffer(chunk) || chunk.length === 0) {
      return { frames, invalidFrames };
    }

    // Una trama a medias de una conexión anterior no debe contaminar la siguiente.
    if (this.buffer.length > 0 && now - this.lastPushAt > STALE_PARTIAL_FRAME_MS) {
      invalidFrames.push({
        reason: 'stale_partial_frame',
        rawHex: this.buffer.toString('hex'),
        receivedAt: new Date().toISOString(),
      });
      this.droppedBytes += this.buffer.length;
      this.buffer = Buffer.alloc(0);
    }
    this.lastPushAt = now;

    this.buffer = Buffer.concat([this.buffer, chunk]);
    this.trimOverflow(invalidFrames);

    while (this.buffer.length > 0) {
      const startIndex = this.buffer.indexOf(START_BYTE);

      // No hay byte de inicio 0x02 en el buffer actual: descartar bytes residuales
      if (startIndex === -1) {
        invalidFrames.push({
          reason: 'residual_bytes_without_start_marker',
          rawHex: this.buffer.toString('hex'),
          receivedAt: new Date().toISOString(),
        });
        this.droppedBytes += this.buffer.length;
        this.buffer = Buffer.alloc(0);
        break;
      }

      // Descartar bytes basura anteriores al primer 0x02
      if (startIndex > 0) {
        const leading = this.buffer.subarray(0, startIndex);
        invalidFrames.push({
          reason: 'unexpected_bytes_before_start_marker',
          rawHex: leading.toString('hex'),
          receivedAt: new Date().toISOString(),
        });
        this.droppedBytes += leading.length;
        this.buffer = this.buffer.subarray(startIndex);
      }

      // Ahora this.buffer[0] === START_BYTE (0x02). Buscar terminador CR (0x0D).
      const termIndex = this.buffer.indexOf(this.terminatorByte, 1);

      // ¿Apareció otro 0x02 antes del terminador? La trama anterior estaba truncada.
      const nextStartIndex = this.buffer.indexOf(START_BYTE, 1);
      if (nextStartIndex !== -1 && (termIndex === -1 || nextStartIndex < termIndex)) {
        const truncated = this.buffer.subarray(0, nextStartIndex);
        invalidFrames.push({
          reason: 'incomplete_frame_before_next_start_marker',
          rawHex: truncated.toString('hex'),
          receivedAt: new Date().toISOString(),
        });
        this.buffer = this.buffer.subarray(nextStartIndex);
        continue;
      }

      // Aún no ha llegado el terminador: esperar más datos (trama fragmentada)
      if (termIndex === -1) {
        break;
      }

      // Extraer la trama completa [0x02 ... terminador]
      const frame = this.buffer.subarray(0, termIndex + 1);
      this.buffer = this.buffer.subarray(termIndex + 1);

      if (frame.length > MAX_FRAME_LENGTH) {
        invalidFrames.push({
          reason: 'frame_too_long',
          rawHex: frame.toString('hex'),
          receivedAt: new Date().toISOString(),
        });
        continue;
      }

      const validation = this.validateAndExtract(frame);
      if ('frame' in validation) {
        frames.push(validation.frame);
      } else {
        invalidFrames.push(validation.invalid);
      }
    }

    this.invalidFramesCount += invalidFrames.length;
    return { frames, invalidFrames };
  }

  public reset(): void {
    this.buffer = Buffer.alloc(0);
    this.droppedBytes = 0;
    this.invalidFramesCount = 0;
    this.lastPushAt = Date.now();
  }

  public getPendingBytesCount(): number {
    return this.buffer.length;
  }

  public getStats(): ParserStats {
    return {
      dropped_bytes: this.droppedBytes,
      invalid_frames: this.invalidFramesCount,
      pending_bytes: this.buffer.length,
    };
  }

  /**
   * Ante un buffer excesivo conservar las tramas más recientes: recortar desde
   * el último STX de la zona descartada en vez de tirar todo el buffer.
   */
  private trimOverflow(invalidFrames: InvalidFrame[]): void {
    if (this.buffer.length <= MAX_BUFFER_SIZE) return;

    const excess = this.buffer.length - MAX_BUFFER_SIZE;
    let keepFrom = this.buffer.lastIndexOf(START_BYTE, excess);
    if (keepFrom <= 0) {
      // El inicio de la última trama puede estar más allá de la zona recortada.
      const tailStart = this.buffer.lastIndexOf(START_BYTE);
      keepFrom =
        tailStart > 0 && this.buffer.length - tailStart <= MAX_BUFFER_SIZE
          ? tailStart
          : -1;
    }
    const dropped = this.buffer.subarray(0, keepFrom > 0 ? keepFrom : this.buffer.length);
    invalidFrames.push({
      reason: 'buffer_overflow_discarded',
      rawHex: dropped.toString('hex'),
      receivedAt: new Date().toISOString(),
    });
    this.droppedBytes += dropped.length;
    this.buffer = keepFrom > 0 ? this.buffer.subarray(keepFrom) : Buffer.alloc(0);
  }

  private validateAndExtract(
    frame: Buffer
  ): { frame: ParsedFrame } | { invalid: InvalidFrame } {
    const receivedAt = new Date().toISOString();
    const rawHex = frame.toString('hex');

    // Longitud mínima: 4 bytes de prefijo + al menos 1 dígito ASCII + 1 byte terminador = 6
    if (frame.length < EXPECTED_PREFIX.length + 2) {
      return {
        invalid: {
          reason: 'frame_too_short_or_missing_value',
          rawHex,
          receivedAt,
        },
      };
    }

    // Validar prefijo exacto: 02 91 42 20
    const prefix = frame.subarray(0, EXPECTED_PREFIX.length);
    if (!prefix.equals(EXPECTED_PREFIX)) {
      return {
        invalid: {
          reason: 'invalid_frame_prefix',
          rawHex,
          receivedAt,
        },
      };
    }

    // Validar terminador exacto
    if (frame[frame.length - 1] !== this.terminatorByte) {
      return {
        invalid: {
          reason: 'invalid_frame_terminator',
          rawHex,
          receivedAt,
        },
      };
    }

    // Extraer el campo numérico ASCII
    const valueBytes = frame.subarray(EXPECTED_PREFIX.length, frame.length - 1);
    const rawValue = valueBytes.toString('ascii');

    // Solo dígitos ASCII (0x30-0x39). No se permiten espacios, letras ni signos no observados.
    if (!/^[0-9]+$/.test(rawValue)) {
      return {
        invalid: {
          reason: 'non_numeric_ascii_payload',
          rawHex,
          receivedAt,
        },
      };
    }

    const numericRawValue = Number(rawValue);
    if (!Number.isSafeInteger(numericRawValue)) {
      return {
        invalid: {
          reason: 'numeric_overflow',
          rawHex,
          receivedAt,
        },
      };
    }

    return {
      frame: {
        frameId: crypto.randomUUID(),
        rawValue,
        numericRawValue,
        rawHex,
        receivedAt,
      },
    };
  }
}
