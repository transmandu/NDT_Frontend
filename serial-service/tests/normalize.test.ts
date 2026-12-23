import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  normalizeMeasurement,
  SERIAL_MESSAGE_SCHEMA_VERSION,
} from "../src/engine/normalizeMeasurement";
import type { RawFrame } from "../src/engine/codec";
import {
  validateProfile,
  type DeviceProfile,
} from "../src/engine/validateProfile";
import { DEFAULT_PROFILES_DIR } from "../src/profiles";

const PROFILE = validateProfile(
  JSON.parse(
    fs.readFileSync(
      path.join(DEFAULT_PROFILES_DIR, "torque-comparator.v1.json"),
      "utf8",
    ),
  ),
) as DeviceProfile;

function makeFrame(prefixHex: string, rawValue: string): RawFrame {
  return {
    frameId: "frame-uuid",
    prefixHex,
    rawValue,
    numericRawValue: Number(rawValue),
    rawHex: `${prefixHex}${Buffer.from(rawValue, "ascii").toString("hex")}0d`,
    receivedAt: "2026-12-22T12:00:00.000Z",
  };
}

describe("engine/normalizeMeasurement", () => {
  it("emite la identidad del perfil y el factor del prefijo registrado", () => {
    const result = normalizeMeasurement(makeFrame("0292d0", "28540"), PROFILE, {
      source: "serial_port",
    });

    expect(result).toMatchObject({
      schema_version: SERIAL_MESSAGE_SCHEMA_VERSION,
      device_id: "torque_comparator",
      profile_id: "torque_comparator",
      profile_version: 1,
      codec_id: "delimited_ascii",
      reading_id: "frame-uuid",
      raw_value: "28540",
      measured_value: 285.4,
      scale_factor: 0.01,
      scale_factor_validation_id: "PROVISIONAL-COM3-0292D0-2026-12-08",
      scale_factor_provisional: true,
      frame_prefix_hex: "0292d0",
      frame_hex: "0292d032383534300d",
      source: "serial_port",
      timestamp: "2026-12-22T12:00:00.000Z",
    });
  });

  it("usa el factor por prefijo documentado y respeta overrides operativos", () => {
    const result = normalizeMeasurement(
      makeFrame("02914220", "2590"),
      PROFILE,
      {
        source: "simulator",
        unit: "N·m",
        deviceId: "torque_comparator_lab2",
        defaultProfile: {
          scale_factor: 0.5,
          scale_factor_validation_id: "VAL-OVERRIDE-2026-12-22",
          scale_factor_provisional: false,
        },
      },
    );

    expect(result.measured_value).toBe(259);
    expect(result.device_id).toBe("torque_comparator_lab2");
    expect(result.scale_factor_validation_id).toBe("VAL-FACTOR-2026-11-29-01");
    expect(result.scale_factor_provisional).toBe(false);
  });

  it("cae al perfil por defecto para prefijos sin perfil específico", () => {
    const result = normalizeMeasurement(makeFrame("0299ff", "1234"), PROFILE, {
      source: "serial_port",
      defaultProfile: {
        scale_factor: 0.01,
        scale_factor_validation_id: "VAL-OVERRIDE-2026-12-22",
        scale_factor_provisional: false,
      },
    });

    expect(result.measured_value).toBe(12.34);
    expect(result.scale_factor_validation_id).toBe("VAL-OVERRIDE-2026-12-22");
  });

  it("rechaza factores no positivos", () => {
    expect(() =>
      normalizeMeasurement(makeFrame("0299ff", "1234"), PROFILE, {
        source: "serial_port",
        defaultProfile: {
          scale_factor: 0,
          scale_factor_validation_id: "VAL-OVERRIDE-2026-12-22",
          scale_factor_provisional: false,
        },
      }),
    ).toThrow(/Factor de escala inválido/);
  });
});
