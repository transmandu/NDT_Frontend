import type { FrameCodec, InvalidFrame, RawFrame } from "./codec";

export interface ParseResult {
  frames: RawFrame[];
  invalidFrames: InvalidFrame[];
}

export interface ParserStats {
  dropped_bytes: number;
  invalid_frames: number;
  pending_bytes: number;
}

/**
 * Acumulador de stream serial reutilizable para cualquier codec.
 *
 * Maneja fragmentación, múltiples tramas por chunk, bytes residuales,
 * tramas truncadas por un nuevo byte de inicio, tramas a medias de una
 * conexión anterior y desbordamiento del buffer. La validación del contenido
 * de cada trama se delega en `FrameCodec.decodeFrame`.
 */
export class FrameStream {
  private buffer: Buffer = Buffer.alloc(0);
  private droppedBytes = 0;
  private invalidFramesCount = 0;
  private lastPushAt = Date.now();

  constructor(private readonly codec: FrameCodec) {}

  public push(chunk: Buffer): ParseResult {
    const frames: RawFrame[] = [];
    const invalidFrames: InvalidFrame[] = [];
    const now = Date.now();

    if (!Buffer.isBuffer(chunk) || chunk.length === 0) {
      return { frames, invalidFrames };
    }

    // Una trama a medias de una conexión anterior no debe contaminar la siguiente.
    if (
      this.buffer.length > 0 &&
      now - this.lastPushAt > this.codec.stalePartialFrameMs
    ) {
      invalidFrames.push({
        reason: "stale_partial_frame",
        rawHex: this.buffer.toString("hex"),
        receivedAt: new Date().toISOString(),
      });
      this.droppedBytes += this.buffer.length;
      this.buffer = Buffer.alloc(0);
    }
    this.lastPushAt = now;

    this.buffer = Buffer.concat([this.buffer, chunk]);
    this.trimOverflow(invalidFrames);

    while (this.buffer.length > 0) {
      const startIndex = this.buffer.indexOf(this.codec.startByte);

      // No hay byte de inicio en el buffer actual: descartar bytes residuales
      if (startIndex === -1) {
        invalidFrames.push({
          reason: "residual_bytes_without_start_marker",
          rawHex: this.buffer.toString("hex"),
          receivedAt: new Date().toISOString(),
        });
        this.droppedBytes += this.buffer.length;
        this.buffer = Buffer.alloc(0);
        break;
      }

      // Descartar bytes basura anteriores al primer byte de inicio
      if (startIndex > 0) {
        const leading = this.buffer.subarray(0, startIndex);
        invalidFrames.push({
          reason: "unexpected_bytes_before_start_marker",
          rawHex: leading.toString("hex"),
          receivedAt: new Date().toISOString(),
        });
        this.droppedBytes += leading.length;
        this.buffer = this.buffer.subarray(startIndex);
      }

      // Ahora this.buffer[0] === startByte. Buscar terminador.
      const termIndex = this.buffer.indexOf(this.codec.terminatorByte, 1);

      // ¿Apareció otro byte de inicio antes del terminador? La trama anterior estaba truncada.
      const nextStartIndex = this.buffer.indexOf(this.codec.startByte, 1);
      if (
        nextStartIndex !== -1 &&
        (termIndex === -1 || nextStartIndex < termIndex)
      ) {
        const truncated = this.buffer.subarray(0, nextStartIndex);
        invalidFrames.push({
          reason: "incomplete_frame_before_next_start_marker",
          rawHex: truncated.toString("hex"),
          receivedAt: new Date().toISOString(),
        });
        this.buffer = this.buffer.subarray(nextStartIndex);
        continue;
      }

      // Aún no ha llegado el terminador: esperar más datos (trama fragmentada)
      if (termIndex === -1) {
        break;
      }

      // Extraer la trama completa [startByte ... terminador]
      const frame = this.buffer.subarray(0, termIndex + 1);
      this.buffer = this.buffer.subarray(termIndex + 1);

      if (frame.length > this.codec.maxFrameLength) {
        invalidFrames.push({
          reason: "frame_too_long",
          rawHex: frame.toString("hex"),
          receivedAt: new Date().toISOString(),
        });
        continue;
      }

      const validation = this.codec.decodeFrame(frame);
      if ("frame" in validation) {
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
   * el último byte de inicio de la zona descartada en vez de tirar todo el buffer.
   */
  private trimOverflow(invalidFrames: InvalidFrame[]): void {
    const maxBufferSize = this.codec.maxBufferSize;
    if (this.buffer.length <= maxBufferSize) return;

    const excess = this.buffer.length - maxBufferSize;
    let keepFrom = this.buffer.lastIndexOf(this.codec.startByte, excess);
    if (keepFrom <= 0) {
      const tailStart = this.buffer.lastIndexOf(this.codec.startByte);
      keepFrom =
        tailStart > 0 && this.buffer.length - tailStart <= maxBufferSize
          ? tailStart
          : -1;
    }
    const dropped = this.buffer.subarray(
      0,
      keepFrom > 0 ? keepFrom : this.buffer.length,
    );
    invalidFrames.push({
      reason: "buffer_overflow_discarded",
      rawHex: dropped.toString("hex"),
      receivedAt: new Date().toISOString(),
    });
    this.droppedBytes += dropped.length;
    this.buffer =
      keepFrom > 0 ? this.buffer.subarray(keepFrom) : Buffer.alloc(0);
  }
}
