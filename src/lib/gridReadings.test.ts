import { describe, expect, it } from "vitest";
import { parseReadings, writeReadingAt } from "./gridReadings";

describe("gridReadings", () => {
  it("conserva las posiciones vacías al parsear", () => {
    expect(parseReadings("259,,,,")).toEqual(["259", "", "", "", ""]);
    expect(parseReadings("")).toEqual([]);
    expect(parseReadings(undefined)).toEqual([]);
  });

  it("rellena hasta el mínimo al escribir la primera lectura", () => {
    expect(writeReadingAt("", 0, 5, "259")).toBe("259,,,,");
  });

  it("respeta las posiciones existentes", () => {
    expect(writeReadingAt("100,200,,,", 1, 5, "260.9")).toBe("100,260.9,,,");
  });

  it("agrega posiciones nuevas cuando el destino supera el mínimo", () => {
    expect(writeReadingAt("259,,,,", 5, 5, "265.2")).toBe("259,,,,,265.2");
  });
});
