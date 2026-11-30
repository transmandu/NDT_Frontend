import { describe, expect, it } from "vitest";
import { nextConformityRowKey } from "./conformityRowKey";

describe("nextConformityRowKey", () => {
  it("keeps the natural key for unique rows", () => {
    const seen = new Map<string, number>();
    expect(nextConformityRowKey({ nominal_value: 266 }, seen)).toBe(
      "266-base",
    );
    expect(nextConformityRowKey({ nominal_value: 100, function: "base" }, seen)).toBe(
      "100-base",
    );
  });

  it("suffixes repeated nominal/function pairs", () => {
    const seen = new Map<string, number>();
    expect(nextConformityRowKey({ nominal_value: 266 }, seen)).toBe(
      "266-base",
    );
    expect(nextConformityRowKey({ nominal_value: 266 }, seen)).toBe(
      "266-base-2",
    );
    expect(nextConformityRowKey({ nominal_value: 266 }, seen)).toBe(
      "266-base-3",
    );
  });

  it("keeps different functions distinct", () => {
    const seen = new Map<string, number>();
    expect(nextConformityRowKey({ nominal_value: 266, function: "A" }, seen)).toBe(
      "266-A",
    );
    expect(nextConformityRowKey({ nominal_value: 266, function: "B" }, seen)).toBe(
      "266-B",
    );
  });
});
