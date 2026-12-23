import crypto from "node:crypto";
import type { FrameCodec, FrameDecodeResult } from "../codec";
import type { DeviceProfile } from "../validateProfile";

/**
 * Codec para protocolos delimitados con STX, prefijo de bytes de control y
 * payload numérico ASCII seguido de terminador (ej. `02 91 42 20 2590 0D`).
 *
 * Los prefijos, el patrón del valor y los límites provienen del perfil activo;
 * este archivo no contiene ningún prefijo de equipo quemado.
 */
export class DelimitedAsciiFrameCodec implements FrameCodec {
  public readonly codecId = "delimited_ascii";
  public readonly startByte: number;
  public readonly terminatorByte: number;
  public readonly maxFrameLength: number;
  public readonly maxBufferSize: number;
  public readonly stalePartialFrameMs: number;

  private readonly prefixes: readonly Buffer[];
  private readonly minPrefixLength: number;
  private readonly valuePattern: RegExp;

  constructor(profile: DeviceProfile) {
    if (profile.codec.type !== "delimited_ascii") {
      throw new Error(
        `DelimitedAsciiFrameCodec requiere codec.type = "delimited_ascii".`,
      );
    }
    this.startByte = parseInt(profile.codec.start_byte, 16);
    this.terminatorByte = parseInt(profile.codec.terminator_byte, 16);
    this.maxFrameLength = profile.codec.max_frame_length;
    this.maxBufferSize = profile.codec.max_buffer_size;
    this.stalePartialFrameMs = profile.codec.stale_partial_frame_ms;
    this.prefixes = profile.codec.prefixes.map((hex) =>
      Buffer.from(hex, "hex"),
    );
    this.minPrefixLength = Math.min(...this.prefixes.map((p) => p.length));
    this.valuePattern = new RegExp(profile.codec.value_pattern);
  }

  public decodeFrame(frame: Buffer): FrameDecodeResult {
    const receivedAt = new Date().toISOString();
    const rawHex = frame.toString("hex");

    if (frame.length < this.minPrefixLength + 2) {
      return {
        invalid: {
          reason: "frame_too_short_or_missing_value",
          rawHex,
          receivedAt,
        },
      };
    }

    const prefix = this.matchKnownPrefix(frame);
    if (!prefix) {
      return {
        invalid: { reason: "invalid_frame_prefix", rawHex, receivedAt },
      };
    }

    // prefijo conocido + al menos 1 dígito ASCII + terminador
    if (frame.length < prefix.length + 2) {
      return {
        invalid: {
          reason: "frame_too_short_or_missing_value",
          rawHex,
          receivedAt,
        },
      };
    }

    if (frame[frame.length - 1] !== this.terminatorByte) {
      return {
        invalid: { reason: "invalid_frame_terminator", rawHex, receivedAt },
      };
    }

    const valueBytes = frame.subarray(prefix.length, frame.length - 1);
    const rawPaddedValue = valueBytes.toString("ascii");
    this.valuePattern.lastIndex = 0;
    if (!this.valuePattern.test(rawPaddedValue)) {
      return {
        invalid: { reason: "non_numeric_ascii_payload", rawHex, receivedAt },
      };
    }

    const rawValue = rawPaddedValue.trimStart();
    const numericRawValue = Number(rawValue);
    if (!Number.isSafeInteger(numericRawValue)) {
      return { invalid: { reason: "numeric_overflow", rawHex, receivedAt } };
    }

    return {
      frame: {
        frameId: crypto.randomUUID(),
        prefixHex: prefix.toString("hex"),
        rawValue,
        numericRawValue,
        rawHex,
        receivedAt,
      },
    };
  }

  private matchKnownPrefix(frame: Buffer): Buffer | null {
    for (const prefix of this.prefixes) {
      if (
        frame.length >= prefix.length &&
        frame.subarray(0, prefix.length).equals(prefix)
      ) {
        return prefix;
      }
    }
    return null;
  }
}
