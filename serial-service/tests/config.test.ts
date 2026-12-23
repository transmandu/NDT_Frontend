import path from "node:path";
import { describe, it, expect } from "vitest";
import { canonicalTorqueUnit, loadConfig } from "../src/config";
import { loadActiveProfile } from "../src/profiles";

const BASE = {
  SERIAL_PORT: "COM3",
  SCALE_FACTOR: "0.1",
  WS_AUTH_TOKEN: "test-token-seguro-123456",
  SCALE_FACTOR_VALIDATION_ID: "VALID-LAB-2026-11-29",
  SCALE_FACTOR_PROVISIONAL: "false",
  SIMULATION_CAPTURE_PATH: undefined,
  LOG_TO_FILE: "false",
};

describe("loadConfig", () => {
  it("canonicaliza unidades con variantes de escritura", () => {
    expect(canonicalTorqueUnit("N.m")).toBe("N·m");
    expect(canonicalTorqueUnit(" lbf in ")).toBe("lbf·in");
    expect(canonicalTorqueUnit("N·mm")).toBeNull();
  });

  it("acepta una configuración válida y resuelve el fixture por defecto", () => {
    const config = loadConfig({ ...BASE, MEASUREMENT_UNIT: "N.m" }, []);

    expect(config.metrology.unit).toBe("N·m");
    expect(config.metrology.scaleFactorProvisional).toBe(false);
    expect(config.simulation.capturePath).toMatch(
      /fixtures[\\/]captura_serial_01\.bin$/,
    );
  });

  it("marca como provisional los identificadores PROVISIONAL-*", () => {
    const config = loadConfig(
      { ...BASE, SCALE_FACTOR_VALIDATION_ID: "PROVISIONAL-3-SAMPLES" },
      [],
    );
    expect(config.metrology.scaleFactorProvisional).toBe(true);
  });

  it("rechaza unidades de torque desconocidas", () => {
    expect(() => loadConfig({ ...BASE, MEASUREMENT_UNIT: "N·mm" }, [])).toThrow(
      /MEASUREMENT_UNIT no soportado/,
    );
  });

  it("rechaza un factor no declarado", () => {
    expect(() => loadConfig({ ...BASE, SCALE_FACTOR: "" }, [])).toThrow(
      /SCALE_FACTOR es obligatorio/,
    );
  });

  it("rechaza un factor sin identificación de validación", () => {
    expect(() =>
      loadConfig({ ...BASE, SCALE_FACTOR_VALIDATION_ID: "" }, []),
    ).toThrow(/SCALE_FACTOR_VALIDATION_ID es obligatorio/);
  });

  it("rechaza un terminador que colisiona con el inicio de trama", () => {
    expect(() =>
      loadConfig({ ...BASE, SERIAL_TERMINATOR_HEX: "02" }, []),
    ).toThrow(/no puede ser 0x02/);
  });

  it("expone activeProfile y profileHash del catálogo versionado", () => {
    const config = loadConfig(BASE, []);
    const active = loadActiveProfile();

    expect(config.activeProfile).toEqual(active.profile);
    expect(config.profileHash).toBe(active.hash);
  });

  it("rechaza un DEVICE_PROFILE que no existe en el catálogo", () => {
    expect(() =>
      loadConfig({ ...BASE, DEVICE_PROFILE: "torque_comparator@99" }, []),
    ).toThrow(/no encontrado/);
  });

  it("rechaza una ruta de captura inexistente indicando la ruta resuelta", () => {
    const missing = path.resolve("/no/existe/captura.bin");
    expect(() =>
      loadConfig({ ...BASE, SIMULATION_CAPTURE_PATH: missing }, []),
    ).toThrow(missing);
  });
});
