import { DelimitedAsciiFrameCodec } from "./codecs/delimitedAsciiCodec";
import type { DeviceProfile } from "./validateProfile";

/** Trama binaria ya decodificada, sin aplicar conversión metrológica. */
export interface RawFrame {
  frameId: string;
  prefixHex: string;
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

export type FrameDecodeResult = { frame: RawFrame } | { invalid: InvalidFrame };

/**
 * Contrato de decodificación de una trama completa (entre byte de inicio y
 * terminador). `FrameStream` se encarga del acumulado de bytes y del framing;
 * cada codec implementa únicamente la semántica de su protocolo.
 */
export interface FrameCodec {
  readonly codecId: string;
  readonly startByte: number;
  readonly terminatorByte: number;
  readonly maxFrameLength: number;
  readonly maxBufferSize: number;
  readonly stalePartialFrameMs: number;
  decodeFrame(frame: Buffer): FrameDecodeResult;
}

export function createFrameCodec(profile: DeviceProfile): FrameCodec {
  switch (profile.codec.type) {
    case "delimited_ascii":
      return new DelimitedAsciiFrameCodec(profile);
    default: {
      const unsupported: never = profile.codec.type;
      throw new Error(`Codec no soportado: "${String(unsupported)}".`);
    }
  }
}
