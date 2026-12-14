import { describe, expect, it } from "vitest";
import type { SerialMeasurement } from "../types/calibration";
import { canAcceptSerialReading } from "./serialReadingPolicy";

const measurement: SerialMeasurement = {
  reading_id: "frame-1",
  device: "torque_comparator",
  raw_value: "2590",
  raw_numeric_value: 2590,
  measured_value: 259,
  unit: "N·m",
  scale_factor: 0.1,
  scale_factor_validation_id: "VALID-LAB-2026-11-29",
  scale_factor_provisional: false,
  frame_hex: "02914220323539300d",
  source: "serial_port",
  timestamp: "2026-11-29T10:00:00.000Z",
};

const base = {
  measurement,
  readingUnit: "N·m",
  instrumentUnit: "N·m",
  rangeMin: 0,
  rangeMax: 1000,
  nominalValue: "260",
  existingReading: "",
  allowReplace: false,
  acceptProvisional: false,
};

describe("canAcceptSerialReading", () => {
  it("acepta una lectura válida", () => {
    expect(canAcceptSerialReading(base)).toEqual({ accepted: true, value: 259 });
  });

  it("convierte a la unidad de lectura de la sesión", () => {
    const decision = canAcceptSerialReading({
      ...base,
      readingUnit: "lbf·in",
      nominalValue: "2300",
    });
    expect(decision.accepted).toBe(true);
    if (decision.accepted) expect(decision.value).toBeCloseTo(2292.343, 3);
  });

  it("rechaza unidades desconocidas en vez de escribir el número sin convertir", () => {
    const decision = canAcceptSerialReading({
      ...base,
      measurement: { ...measurement, unit: "N·mm" },
    });
    expect(decision).toMatchObject({ accepted: false });
    if (!decision.accepted) expect(decision.reason).toMatch(/Unidad no soportada/);
  });

  it("exige confirmación para factores provisionales", () => {
    const provisional = {
      ...base,
      measurement: { ...measurement, scale_factor_provisional: true },
    };
    expect(canAcceptSerialReading(provisional)).toMatchObject({ accepted: false });
    expect(canAcceptSerialReading({ ...provisional, acceptProvisional: true })).toEqual({
      accepted: true,
      value: 259,
    });
  });

  it("valida el rango convertido a la unidad de lectura", () => {
    const decision = canAcceptSerialReading({
      ...base,
      readingUnit: "kN·m",
      nominalValue: "0.26",
      rangeMax: 300,
    });
    // 259 N·m = 0.259 kN·m, dentro de 0..0.3; la conversión no debe falsear el rango.
    expect(decision).toEqual({ accepted: true, value: 0.259 });

    const tooHigh = canAcceptSerialReading({
      ...base,
      measurement: { ...measurement, measured_value: 900 },
      readingUnit: "kN·m",
      nominalValue: "0.26",
      rangeMax: 300,
    });
    expect(tooHigh).toMatchObject({ accepted: false });
    if (!tooHigh.accepted) expect(tooHigh.reason).toMatch(/encima del rango/);
  });

  it("rechaza un valor improbable frente al nominal", () => {
    const decision = canAcceptSerialReading({
      ...base,
      measurement: { ...measurement, measured_value: 900 },
    });
    expect(decision).toMatchObject({ accepted: false });
    if (!decision.accepted) expect(decision.reason).toMatch(/improbable/);
  });

  it("acepta lecturas ligeramente por encima de rangeMax dentro de tolerancia de calibración", () => {
    const decision = canAcceptSerialReading({
      ...base,
      measurement: { ...measurement, measured_value: 47 },
      rangeMin: 10,
      rangeMax: 46,
      emp: 4,
      nominalValue: "46",
    });
    expect(decision).toEqual({ accepted: true, value: 47 });
  });

  it("no pisa una celda ocupada salvo autorización explícita", () => {
    const occupied = { ...base, existingReading: "255" };
    expect(canAcceptSerialReading(occupied)).toMatchObject({ accepted: false });
    expect(
      canAcceptSerialReading({ ...occupied, allowReplace: true })
    ).toEqual({ accepted: true, value: 259 });
  });
});
