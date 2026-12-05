import { describe, expect, it } from "vitest";
import { fmtDate, parseApiDate } from "./formatters";

describe("parseApiDate", () => {
  it("parses date-only values as local dates", () => {
    const d = parseApiDate("2026-12-05");

    expect(d).not.toBeNull();
    expect(d!.getFullYear()).toBe(2026);
    expect(d!.getMonth()).toBe(11);
    expect(d!.getDate()).toBe(5);
    expect(d!.getHours()).toBe(0);
  });

  it("parses ISO timestamps", () => {
    const d = parseApiDate("2026-12-05T10:30:00");

    expect(d).not.toBeNull();
    expect(d!.getDate()).toBe(5);
  });

  it("returns null for missing or invalid values", () => {
    expect(parseApiDate(null)).toBeNull();
    expect(parseApiDate(undefined)).toBeNull();
    expect(parseApiDate("")).toBeNull();
    expect(parseApiDate("no-es-fecha")).toBeNull();
  });
});

describe("fmtDate", () => {
  it("falls back to '-' for missing or invalid values", () => {
    expect(fmtDate(null)).toBe("-");
    expect(fmtDate(undefined)).toBe("-");
    expect(fmtDate("")).toBe("-");
    expect(fmtDate("no-es-fecha")).toBe("-");
  });

  it("keeps the calendar day of date-only values", () => {
    expect(
      fmtDate("2026-12-05", "en-US", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      }),
    ).toBe("12/05/2026");
  });

  it("accepts a custom locale and options", () => {
    const out = fmtDate("2026-12-05", "en-US", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });

    expect(out).toContain("December");
    expect(out).toContain("5");
    expect(out).toContain("2026");
  });
});
