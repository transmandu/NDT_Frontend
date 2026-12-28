import { describe, expect, it } from "vitest";
import {
  buildWatermarkLines,
  clampZoom,
  computeFitScale,
  formatWatermarkTimestamp,
  isBlockedViewerShortcut,
  isPdfExtension,
  resolveApiContentUrl,
  sharedDownloadFilename,
  sharedDownloadMimeType,
} from "./libraryViewer";

describe("resolveApiContentUrl", () => {
  it("resuelve una ruta /api/... contra el origin de API_BASE sin duplicar /api", () => {
    const signed =
      "/api/library/shared/content/abc?expires=1700000600&signature=deadbeef";
    expect(resolveApiContentUrl(signed, "http://localhost:8080/api")).toBe(
      "http://localhost:8080/api/library/shared/content/abc?expires=1700000600&signature=deadbeef",
    );
  });

  it("quita slashes finales de API_BASE y respeta prefijos no estándar", () => {
    expect(
      resolveApiContentUrl(
        "/library/shared/content/abc?expires=1&signature=x",
        "http://localhost:8080/api/",
      ),
    ).toBe(
      "http://localhost:8080/api/library/shared/content/abc?expires=1&signature=x",
    );
  });

  it("conserva URLs absolutas y funciona con API_BASE relativo (mismo origen)", () => {
    expect(
      resolveApiContentUrl(
        "https://api.example.com/api/x?signature=a",
        "http://localhost:8080/api",
      ),
    ).toBe("https://api.example.com/api/x?signature=a");
    expect(
      resolveApiContentUrl(
        "/api/library/shared/content/abc?signature=a",
        "/api",
      ),
    ).toBe("/api/library/shared/content/abc?signature=a");
  });
});

describe("watermark helpers", () => {
  it("formatea fecha/hora como DD/MM/YYYY HH:mm", () => {
    const date = new Date(2026, 11, 28, 9, 5, 7);
    expect(formatWatermarkTimestamp(date)).toBe("28/12/2026 09:05");
  });

  it("arma las 3 líneas de la Opción 2 con referencia de enlace y sin destinatario", () => {
    const w = buildWatermarkLines({
      linkId: 20293,
      timestamp: "28/12/2026 14:35",
    });
    expect(w.title).toBe("VERSIÓN COMPARTIDA");
    expect(w.subtitle).toBe("SOLO PARA CONSULTA");
    expect(w.meta).toBe("Enlace #20293 · 28/12/2026 14:35");
  });

  it("usa fallback de referencia cuando linkId es null", () => {
    const w = buildWatermarkLines({
      linkId: null,
      timestamp: "28/12/2026 14:35",
    });
    expect(w.meta).toBe("Enlace compartido · 28/12/2026 14:35");
  });
});

describe("download helpers para enlaces descargables", () => {
  it("detecta extensión PDF sin importar punto ni mayúsculas", () => {
    expect(isPdfExtension("pdf")).toBe(true);
    expect(isPdfExtension(".PDF")).toBe(true);
    expect(isPdfExtension("pdf ")).toBe(true);
    expect(isPdfExtension("docx")).toBe(false);
    expect(isPdfExtension("xlsx")).toBe(false);
    expect(isPdfExtension(null)).toBe(false);
    expect(isPdfExtension(undefined)).toBe(false);
  });

  it("arma filename sin duplicar extensión", () => {
    expect(sharedDownloadFilename("Procedimiento QA", "docx")).toBe(
      "Procedimiento QA.docx",
    );
    expect(sharedDownloadFilename("Procedimiento QA.docx", "docx")).toBe(
      "Procedimiento QA.docx",
    );
    expect(sharedDownloadFilename("planilla.XLSX", ".xlsx")).toBe(
      "planilla.XLSX",
    );
    expect(sharedDownloadFilename("   ", "pdf")).toBe("documento.pdf");
  });

  it("devuelve MIME adecuado para Office y PDF", () => {
    expect(sharedDownloadMimeType("pdf")).toBe("application/pdf");
    expect(sharedDownloadMimeType("docx")).toBe(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    );
    expect(sharedDownloadMimeType("xlsx")).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    expect(sharedDownloadMimeType("bin")).toBe("application/octet-stream");
  });
});

describe("viewer zoom & shortcuts", () => {
  it("limita el zoom entre 0.5 y 3", () => {
    expect(clampZoom(0.1)).toBe(0.5);
    expect(clampZoom(5)).toBe(3);
    expect(clampZoom(1.234)).toBe(1.23);
  });

  it("calcula fit-to-width con mínimo razonable", () => {
    expect(computeFitScale(640, 600, 40)).toBeCloseTo(1);
    expect(computeFitScale(120, 600, 40)).toBeCloseTo(200 / 600);
    expect(computeFitScale(640, 0)).toBe(1);
  });

  it("bloquea Ctrl/Cmd+S y Ctrl/Cmd+P pero deja pasar el resto", () => {
    expect(isBlockedViewerShortcut({ key: "s", ctrlKey: true })).toBe(true);
    expect(isBlockedViewerShortcut({ key: "S", metaKey: true })).toBe(true);
    expect(isBlockedViewerShortcut({ key: "p", ctrlKey: true })).toBe(true);
    expect(isBlockedViewerShortcut({ key: "p", metaKey: true })).toBe(true);
    expect(isBlockedViewerShortcut({ key: "s" })).toBe(false);
    expect(isBlockedViewerShortcut({ key: "c", ctrlKey: true })).toBe(false);
    expect(isBlockedViewerShortcut({ key: "ArrowRight" })).toBe(false);
  });
});
