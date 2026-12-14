import { describe, it, expect } from "vitest";
import {
  getAvailableFunctions,
  getRangesForFunction,
  resolveToleranceForPoint,
  computeToleranceLimit,
  formatToleranceSpec,
  validateAndSerializeTolerances,
} from "./toleranceResolver";
import type { InstrumentTolerance } from "../types/calibration";

const EXAMPLE_SPECS: InstrumentTolerance[] = [
  { function: "AC", range_value: "2", unit: "V", tolerance_type: "absolute", tolerance_value: 0.8 },
  { function: "AC", range_value: "20", unit: "V", tolerance_type: "absolute", tolerance_value: 0.8 },
  { function: "AC", range_value: "700", unit: "V", tolerance_type: "absolute", tolerance_value: 0.8 },
  { function: "AC", range_value: "750", unit: "V", tolerance_type: "absolute", tolerance_value: 1.2 },
  { function: "DC", range_value: "2", unit: "V", tolerance_type: "absolute", tolerance_value: 0.5 },
  { function: "DC", range_value: "20", unit: "V", tolerance_type: "absolute", tolerance_value: 0.5 },
  { function: "DC", range_value: "200", unit: "V", tolerance_type: "absolute", tolerance_value: 0.5 },
  { function: "DC", range_value: "700", unit: "V", tolerance_type: "absolute", tolerance_value: 0.5 },
  { function: "DC", range_value: "1000", unit: "V", tolerance_type: "absolute", tolerance_value: 0.8 },
];

describe("toleranceResolver", () => {
  it("Escenario B: recupera únicamente los rangos de la función seleccionada", () => {
    expect(getAvailableFunctions(EXAMPLE_SPECS)).toEqual(["AC", "DC"]);
    expect(getRangesForFunction(EXAMPLE_SPECS, "AC")).toEqual(["2", "20", "700", "750"]);
    expect(getRangesForFunction(EXAMPLE_SPECS, "DC")).toEqual(["2", "20", "200", "700", "1000"]);
  });

  it("Escenario C: resuelve la tolerancia exacta por función y rango", () => {
    const ac2 = resolveToleranceForPoint(EXAMPLE_SPECS, "AC", "2");
    expect(ac2?.tolerance_value).toBe(0.8);

    const ac750 = resolveToleranceForPoint(EXAMPLE_SPECS, "AC", "750");
    expect(ac750?.tolerance_value).toBe(1.2);

    const dc1000 = resolveToleranceForPoint(EXAMPLE_SPECS, "DC", "1000");
    expect(dc1000?.tolerance_value).toBe(0.8);
  });

  it("Escenario E: retorna null cuando no hay especificación para función y rango", () => {
    expect(resolveToleranceForPoint(EXAMPLE_SPECS, "AC", "1000")).toBeNull();
    expect(resolveToleranceForPoint(EXAMPLE_SPECS, "Ω 2W", "20")).toBeNull();
  });

  it("Escenario I: interpreta y formatea tolerancias absolutas, porcentuales y combinadas", () => {
    const absSpec: InstrumentTolerance = {
      function: "AC",
      range_value: "2",
      unit: "V",
      tolerance_type: "absolute",
      tolerance_value: 0.8,
    };
    expect(computeToleranceLimit(absSpec, 1.5, 0.01)).toBeCloseTo(0.8);
    expect(formatToleranceSpec(absSpec)).toBe("± 0.8 V");
    expect(formatToleranceSpec(absSpec)).not.toContain("%");

    const pctSpec: InstrumentTolerance = {
      function: "VDC",
      range_value: "100",
      unit: "V",
      tolerance_type: "percent",
      tolerance_percent: 0.5,
    };
    expect(computeToleranceLimit(pctSpec, 100, 0.01)).toBeCloseTo(0.5);
    expect(formatToleranceSpec(pctSpec)).toBe("± 0.5 %");

    const combSpec: InstrumentTolerance = {
      function: "VDC",
      range_value: "100",
      unit: "V",
      tolerance_type: "combined",
      tolerance_percent: 0.5,
      digits: 2,
    };
    expect(computeToleranceLimit(combSpec, 100, 0.01)).toBeCloseTo(0.52);
    expect(formatToleranceSpec(combSpec)).toBe("± (0.5 % + 2 díg.) V");
  });

  it("Valida coherencia y duplicados en el formulario de especificaciones", () => {
    const { errors } = validateAndSerializeTolerances([
      {
        function: "AC",
        range_value: "2",
        unit: "V",
        tolerance_type: "absolute",
        tolerance_value: "0.8",
        tolerance_percent: "",
        digits: "",
        frequency_hz: "",
      },
      {
        function: "AC",
        range_value: "2",
        unit: "V",
        tolerance_type: "absolute",
        tolerance_value: "0.9",
        tolerance_percent: "",
        digits: "",
        frequency_hz: "",
      },
    ]);
    expect(Object.keys(errors).length).toBe(1);
    expect(errors[1]).toContain("duplicada");
  });
});
