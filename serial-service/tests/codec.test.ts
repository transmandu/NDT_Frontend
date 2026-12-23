import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createFrameCodec } from "../src/engine/codec";
import { FrameStream } from "../src/engine/frameStream";
import {
  validateProfile,
  type DeviceProfile,
} from "../src/engine/validateProfile";
import { DEFAULT_PROFILES_DIR } from "../src/profiles";

const REAL_PROFILE = JSON.parse(
  fs.readFileSync(
    path.join(DEFAULT_PROFILES_DIR, "torque-comparator.v1.json"),
    "utf8",
  ),
) as Record<string, any>;

function profileWithPrefixes(prefixes: string[]): DeviceProfile {
  const frameProfiles: Record<string, unknown> = {};
  for (const prefix of prefixes) {
    frameProfiles[prefix] = {
      scale_factor: 0.1,
      scale_factor_validation_id: "VAL-FACTOR-CUSTOM-2026-12-22",
      scale_factor_provisional: false,
    };
  }
  return validateProfile({
    ...REAL_PROFILE,
    codec: { ...REAL_PROFILE.codec, prefixes },
    metrology: { ...REAL_PROFILE.metrology, frame_profiles: frameProfiles },
  });
}

afterEach(() => {
  vi.useRealTimers();
});

describe("FrameCodec / FrameStream", () => {
  it("crea el codec del perfil activo con sus parámetros de framing", () => {
    const profile = validateProfile(REAL_PROFILE);
    const codec = createFrameCodec(profile);
    expect(codec.codecId).toBe("delimited_ascii");
    expect(codec.startByte).toBe(0x02);
    expect(codec.terminatorByte).toBe(0x0d);
    expect(codec.maxFrameLength).toBe(64);
    expect(codec.maxBufferSize).toBe(4096);
    expect(codec.stalePartialFrameMs).toBe(60_000);
  });

  it("decodifica prefijos del perfil, sin prefijos de torque quemados en el motor", () => {
    const custom = profileWithPrefixes(["02aa"]);
    const codec = createFrameCodec(custom);
    const stream = new FrameStream(codec);

    const customFrame = Buffer.from("02aa3132330d", "hex"); // "123"
    const torqueFrame = Buffer.from("02914220323539300d", "hex"); // "2590"

    const customRes = stream.push(customFrame);
    expect(customRes.frames).toHaveLength(1);
    expect(customRes.frames[0].prefixHex).toBe("02aa");
    expect(customRes.frames[0].rawValue).toBe("123");
    expect(customRes.frames[0].numericRawValue).toBe(123);

    const rejected = stream.push(torqueFrame);
    expect(rejected.frames).toHaveLength(0);
    expect(rejected.invalidFrames[0].reason).toBe("invalid_frame_prefix");
  });

  it("admite todos los prefijos reales registrados en el catálogo", () => {
    const stream = new FrameStream(
      createFrameCodec(validateProfile(REAL_PROFILE)),
    );
    const frames = [
      "02914220323539300d", // 2590
      "0291c220333233310d", // 3231
      "0292d032383534300d", // 28540
      "02925031343537300d", // 14570
    ].map((hex) => Buffer.from(hex, "hex"));

    const res = stream.push(Buffer.concat(frames));
    expect(res.invalidFrames).toHaveLength(0);
    expect(res.frames.map((f) => f.rawValue)).toEqual([
      "2590",
      "3231",
      "28540",
      "14570",
    ]);
    expect(res.frames.map((f) => f.prefixHex)).toEqual([
      "02914220",
      "0291c220",
      "0292d0",
      "029250",
    ]);
    expect(new Set(res.frames.map((f) => f.frameId)).size).toBe(4);
  });

  it("reconstruye tramas fragmentadas byte a byte y conserva lecturas repetidas", () => {
    const stream = new FrameStream(
      createFrameCodec(validateProfile(REAL_PROFILE)),
    );
    const frame = Buffer.from("02914220323539300d", "hex");
    const received: string[] = [];

    for (const byte of Buffer.concat([frame, frame])) {
      const res = stream.push(Buffer.from([byte]));
      expect(res.invalidFrames).toHaveLength(0);
      received.push(...res.frames.map((f) => f.rawValue));
    }

    expect(received).toEqual(["2590", "2590"]);
    expect(stream.getPendingBytesCount()).toBe(0);
  });

  it("reporta motivos específicos para payload inválido, terminador y desbordamiento", () => {
    const stream = new FrameStream(
      createFrameCodec(validateProfile(REAL_PROFILE)),
    );

    const nonNumeric = stream.push(Buffer.from("0292d0324139300d", "hex"));
    expect(nonNumeric.invalidFrames[0].reason).toBe(
      "non_numeric_ascii_payload",
    );

    const overflowNumber = stream.push(
      Buffer.concat([
        Buffer.from("0292d0", "hex"),
        Buffer.from("9".repeat(20), "ascii"),
        Buffer.from([0x0d]),
      ]),
    );
    expect(overflowNumber.invalidFrames[0].reason).toBe("numeric_overflow");

    const codec = createFrameCodec(validateProfile(REAL_PROFILE));
    expect(
      codec.decodeFrame(Buffer.from("0292d0323539300a", "hex")),
    ).toMatchObject({ invalid: { reason: "invalid_frame_terminator" } });

    const residual = stream.push(Buffer.from("aabbcc", "hex"));
    expect(residual.invalidFrames[0].reason).toBe(
      "residual_bytes_without_start_marker",
    );

    const truncated = stream.push(
      Buffer.from("0292d0323539300a0292d0323630390d", "hex"),
    );
    expect(truncated.frames.map((f) => f.rawValue)).toEqual(["2609"]);
    expect(truncated.invalidFrames[0].reason).toBe(
      "incomplete_frame_before_next_start_marker",
    );
  });

  it("conserva la última trama válida tras desbordamiento del buffer", () => {
    const stream = new FrameStream(
      createFrameCodec(validateProfile(REAL_PROFILE)),
    );
    const frame = Buffer.from("02914220323539300d", "hex");
    const res = stream.push(Buffer.concat([Buffer.alloc(5000, 0xff), frame]));

    expect(res.frames.map((f) => f.rawValue)).toEqual(["2590"]);
    expect(
      res.invalidFrames.some((f) => f.reason === "buffer_overflow_discarded"),
    ).toBe(true);
    expect(stream.getStats().dropped_bytes).toBeGreaterThan(0);
  });

  it("descarta tramas incompletas huérfanas tras el timeout de stale_partial_frame", () => {
    vi.useFakeTimers();
    const stream = new FrameStream(
      createFrameCodec(validateProfile(REAL_PROFILE)),
    );

    stream.push(Buffer.from("0292d03238", "hex"));
    expect(stream.getPendingBytesCount()).toBe(5);

    vi.advanceTimersByTime(60_001);
    const next = stream.push(Buffer.from("0292d0323630390d", "hex"));

    expect(next.frames.map((f) => f.rawValue)).toEqual(["2609"]);
    expect(next.invalidFrames).toHaveLength(1);
    expect(next.invalidFrames[0].reason).toBe("stale_partial_frame");
    expect(stream.getStats().invalid_frames).toBe(1);
  });

  it("rechaza un codec desconocido en la fábrica", () => {
    const invalid = {
      ...validateProfile(REAL_PROFILE),
      codec: { ...validateProfile(REAL_PROFILE).codec, type: "unknown_codec" },
    } as unknown as DeviceProfile;
    expect(() => createFrameCodec(invalid)).toThrow(/Codec no soportado/);
  });
});
