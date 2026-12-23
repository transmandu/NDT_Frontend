import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";
import {
  ProfileValidationError,
  validateProfile,
} from "../src/engine/validateProfile";
import {
  DEFAULT_DEVICE_PROFILE,
  DEFAULT_PROFILES_DIR,
  loadActiveProfile,
  loadAllProfiles,
  parseProfileSelector,
} from "../src/profiles";

const REAL_PROFILE_FILE = path.join(
  DEFAULT_PROFILES_DIR,
  "torque-comparator.v1.json",
);
const PACKAGE_ROOT = path.resolve(DEFAULT_PROFILES_DIR, "..");
const tempDirs: string[] = [];

function baseProfile(): Record<string, any> {
  return JSON.parse(fs.readFileSync(REAL_PROFILE_FILE, "utf8"));
}

/** Crea un paquete temporal con profiles/ y (opcionalmente) fixtures/. */
function makeTempProfilesDir(
  files: Record<string, unknown>,
  withFixture = true,
): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ndt-serial-profiles-"));
  tempDirs.push(root);
  const dir = path.join(root, "profiles");
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    fs.writeFileSync(
      path.join(dir, name),
      JSON.stringify(content, null, 2),
      "utf8",
    );
  }
  if (withFixture) {
    const fixtureDir = path.join(root, "fixtures");
    fs.mkdirSync(fixtureDir, { recursive: true });
    fs.copyFileSync(
      path.join(PACKAGE_ROOT, "fixtures", "captura_serial_01.bin"),
      path.join(fixtureDir, "captura_serial_01.bin"),
    );
  }
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("catálogo versionado de perfiles", () => {
  it("carga y valida el catálogo real con hash SHA-256", () => {
    const all = loadAllProfiles();
    expect(all).toHaveLength(1);
    expect(all[0].profile.profile_id).toBe("torque_comparator");
    expect(all[0].profile.profile_version).toBe(1);
    expect(all[0].hash).toMatch(/^[0-9a-f]{64}$/);
    expect(all[0].profile.codec.prefixes).toEqual([
      "02914220",
      "0291c220",
      "0292d0",
      "029250",
    ]);
    expect(Object.keys(all[0].profile.metrology.frame_profiles)).toHaveLength(
      4,
    );
  });

  it("resuelve el perfil activo por defecto y por selector explícito", () => {
    expect(loadActiveProfile().profile.profile_id).toBe("torque_comparator");
    expect(loadActiveProfile(DEFAULT_DEVICE_PROFILE).hash).toMatch(
      /^[0-9a-f]{64}$/,
    );
    expect(parseProfileSelector("torque_comparator@1")).toEqual({
      id: "torque_comparator",
      version: 1,
    });
  });

  it("rechaza selectores mal formados o perfiles inexistentes", () => {
    expect(() => parseProfileSelector("torque_comparator")).toThrow(
      ProfileValidationError,
    );
    expect(() => parseProfileSelector("torque_comparator@0")).toThrow(
      ProfileValidationError,
    );
    expect(() => loadActiveProfile("torque_comparator@99")).toThrow(
      /no encontrado/,
    );
  });

  it("loadConfig expone activeProfile y conserva los factores por prefijo del perfil", () => {
    const config = loadConfig(
      {
        WS_AUTH_TOKEN: "test-token-seguro-123456",
        SCALE_FACTOR: "0.1",
        SCALE_FACTOR_VALIDATION_ID: "VALID-LAB-2026-11-29",
        SCALE_FACTOR_PROVISIONAL: "false",
        SIMULATION_CAPTURE_PATH: undefined,
        LOG_TO_FILE: "false",
      },
      [],
    );
    expect(config.activeProfile.profile_id).toBe("torque_comparator");
    expect(config.profileHash).toMatch(/^[0-9a-f]{64}$/);
    expect(config.metrology.frameProfiles).toEqual({
      "02914220": {
        scaleFactor: 0.1,
        scaleFactorValidationId: "VAL-FACTOR-2026-11-29-01",
        scaleFactorProvisional: false,
      },
      "0291c220": {
        scaleFactor: 0.1,
        scaleFactorValidationId: "PROVISIONAL-COM5-0291C220-2026-12-11",
        scaleFactorProvisional: true,
      },
      "0292d0": {
        scaleFactor: 0.01,
        scaleFactorValidationId: "PROVISIONAL-COM3-0292D0-2026-12-08",
        scaleFactorProvisional: true,
      },
      "029250": {
        scaleFactor: 0.01,
        scaleFactorValidationId: "PROVISIONAL-COM5-029250-2026-12-14",
        scaleFactorProvisional: true,
      },
    });
  });

  it("permite omitir los env metrológicos y usar los valores del perfil", () => {
    const config = loadConfig(
      { WS_AUTH_TOKEN: "test-token-seguro-123456" },
      [],
    );
    expect(config.metrology.scaleFactor).toBe(0.1);
    expect(config.metrology.scaleFactorValidationId).toBe(
      "VAL-FACTOR-2026-11-29-01",
    );
    expect(config.metrology.scaleFactorProvisional).toBe(false);
    expect(config.metrology.unit).toBe("N·m");
    expect(config.metrology.deviceId).toBe("torque_comparator");
    expect(config.serial.baudRate).toBe(9600);
    expect(config.serial.terminatorByte).toBe(0x0d);
  });

  it("rechaza un factor sin identificación de validación documentada", () => {
    const profile = baseProfile();
    profile.metrology.default.scale_factor_validation_id = "";
    expect(() => validateProfile(profile)).toThrow(ProfileValidationError);
  });

  it("fuerza provisional=true para IDs PROVISIONAL-*", () => {
    const profile = baseProfile();
    profile.metrology.frame_profiles["0292d0"].scale_factor_provisional = false;
    expect(() => validateProfile(profile)).toThrow(/PROVISIONAL/);

    const updated = baseProfile();
    updated.metrology.frame_profiles["0292d0"].scale_factor_validation_id =
      "VAL-FACTOR-2026-12-20";
    updated.metrology.frame_profiles["0292d0"].scale_factor_provisional = false;
    expect(
      validateProfile(updated).metrology.frame_profiles["0292d0"]
        .scale_factor_provisional,
    ).toBe(false);
  });

  it("rechaza prefijos duplicados o ambiguos", () => {
    const duplicated = baseProfile();
    duplicated.codec.prefixes = ["02914220", "02914220"];
    expect(() => validateProfile(duplicated)).toThrow(/duplicados/);

    const ambiguous = baseProfile();
    ambiguous.codec.prefixes = ["0292", "0292d0"];
    ambiguous.metrology.frame_profiles = {
      "0292": ambiguous.metrology.frame_profiles["0292d0"],
    };
    expect(() => validateProfile(ambiguous)).toThrow(/ambiguos/);
  });

  it("rechaza un terminador que colisiona con el byte de inicio", () => {
    const profile = baseProfile();
    profile.codec.start_byte = "0D";
    profile.codec.terminator_byte = "0D";
    profile.serial.terminator_hex = "0D";
    profile.codec.prefixes = ["0D914220"];
    profile.metrology.frame_profiles = {
      "0d914220": profile.metrology.frame_profiles["02914220"],
    };
    expect(() => validateProfile(profile)).toThrow(/no puede ser igual/);
  });

  it("rechaza codecs y adaptadores desconocidos", () => {
    const unknownCodec = baseProfile();
    unknownCodec.codec.type = "modbus_rtu";
    expect(() => validateProfile(unknownCodec)).toThrow(/codec.type inválido/);

    const unknownAdapter = baseProfile();
    unknownAdapter.target.adapter = "generic_chart";
    expect(() => validateProfile(unknownAdapter)).toThrow(
      /target.adapter inválido/,
    );
  });

  it("rechaza perfiles metrológicos no declarados en codec.prefixes", () => {
    const profile = baseProfile();
    profile.metrology.frame_profiles["0299ff"] =
      profile.metrology.frame_profiles["02914220"];
    expect(() => validateProfile(profile)).toThrow(
      /no está declarado en codec.prefixes/,
    );
  });

  it("detecta versiones duplicadas del mismo profile_id", () => {
    const profile = baseProfile();
    const dir = makeTempProfilesDir({
      "a.json": profile,
      "b.json": profile,
    });
    expect(() => loadAllProfiles(dir)).toThrow(
      /Perfil duplicado torque_comparator@1/,
    );
  });

  it("rechaza un fixture de simulación inexistente antes de arrancar", () => {
    const profile = baseProfile();
    profile.simulation.fixture = "fixtures/no_existe.bin";
    const dir = makeTempProfilesDir({ "a.json": profile }, false);
    expect(() => loadActiveProfile("torque_comparator@1", dir)).toThrow(
      /Fixture de simulación no encontrado/,
    );
  });
});
