import {
  createFrameCodec,
  type FrameCodec,
  type InvalidFrame,
  type RawFrame,
} from "./engine/codec";
import {
  FrameStream,
  type ParseResult,
  type ParserStats,
} from "./engine/frameStream";
import { loadActiveProfile } from "./profiles";
import { validateProfile } from "./engine/validateProfile";

/**
 * Compatibilidad temporal: el parser concreto de torque se migró al motor
 * (`FrameStream` + `createFrameCodec(profile)`). Este shim conserva la API
 * histórica para los tests y consumidores existentes durante la transición.
 *
 * @deprecated Usar FrameStream con createFrameCodec(config.activeProfile).
 */

const DEFAULT_PROFILE = loadActiveProfile().profile;
const DEFAULT_CODEC = createFrameCodec(DEFAULT_PROFILE);

export const EXPECTED_PREFIXES: readonly Buffer[] =
  DEFAULT_PROFILE.codec.prefixes.map((hex) => Buffer.from(hex, "hex"));
export const EXPECTED_PREFIX = EXPECTED_PREFIXES[0];
export const START_BYTE = DEFAULT_CODEC.startByte;
export const DEFAULT_TERMINATOR_BYTE = DEFAULT_CODEC.terminatorByte;

export type ParsedFrame = RawFrame;
export type { InvalidFrame, ParseResult, ParserStats };

function createLegacyCodec(terminatorByte: number): FrameCodec {
  if (terminatorByte === DEFAULT_CODEC.terminatorByte) return DEFAULT_CODEC;
  const hex = terminatorByte.toString(16).padStart(2, "0").toUpperCase();
  const patched = validateProfile({
    ...DEFAULT_PROFILE,
    serial: { ...DEFAULT_PROFILE.serial, terminator_hex: hex },
    codec: { ...DEFAULT_PROFILE.codec, terminator_byte: hex },
  });
  return createFrameCodec(patched);
}

/** @deprecated Usar FrameStream con createFrameCodec(config.activeProfile). */
export class TorqueFrameParser {
  private readonly stream: FrameStream;

  constructor(terminatorByte: number = DEFAULT_TERMINATOR_BYTE) {
    this.stream = new FrameStream(createLegacyCodec(terminatorByte));
  }

  public push(chunk: Buffer): ParseResult {
    return this.stream.push(chunk);
  }

  public reset(): void {
    this.stream.reset();
  }

  public getPendingBytesCount(): number {
    return this.stream.getPendingBytesCount();
  }

  public getStats(): ParserStats {
    return this.stream.getStats();
  }
}
