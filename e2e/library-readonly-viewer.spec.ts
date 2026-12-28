import fs from "node:fs";
import { test, expect, type Page } from "@playwright/test";
import {
  apiLogin,
  apiListCategories,
  apiUploadDocument,
  apiPurgeDocument,
  validPdf,
  validDocx,
  DOCX_MIME,
  API_BASE,
} from "./helpers/api";

async function assertOption2Watermark(
  page: Page,
  linkId: number,
  forbiddenRecipient: string,
) {
  await expect(page.getByTestId("pdf-watermark")).toBeVisible();
  await expect(page.getByTestId("pdf-watermark-band")).toHaveCount(0);

  const block = page.getByTestId("pdf-watermark-block");
  await expect(block).toBeVisible();
  await expect(page.getByTestId("pdf-watermark-title")).toHaveText(
    "VERSIÓN COMPARTIDA",
  );
  await expect(page.getByTestId("pdf-watermark-subtitle")).toHaveText(
    "SOLO PARA CONSULTA",
  );
  await expect(page.getByTestId("pdf-watermark-meta")).toHaveText(
    new RegExp(`^Enlace #${linkId} · \\d{2}/\\d{2}/\\d{4} \\d{2}:\\d{2}$`),
  );
  await expect(page.getByTestId("pdf-watermark")).not.toContainText(
    forbiddenRecipient,
  );

  // Mismo color/ángulo que la marca de la vista previa del certificado.
  const color = await page
    .getByTestId("pdf-watermark-title")
    .evaluate((el) => getComputedStyle(el).color);
  expect(color).toBe("rgba(200, 30, 30, 0.16)");

  // El bloque Y cada una de sus 3 líneas quedan completos dentro de la página
  // (tolerance = 1px solo para redondeo subpíxel; el margen de diseño es >= 6%).
  const canvasBox = await page.getByTestId("pdf-page-canvas").boundingBox();
  expect(canvasBox).toBeTruthy();
  const tolerance = 1;
  for (const testId of [
    "pdf-watermark-block",
    "pdf-watermark-title",
    "pdf-watermark-subtitle",
    "pdf-watermark-meta",
  ]) {
    const b = await page.getByTestId(testId).boundingBox();
    expect(b).toBeTruthy();
    expect(b!.x, `${testId} left`).toBeGreaterThanOrEqual(
      canvasBox!.x - tolerance,
    );
    expect(b!.y, `${testId} top`).toBeGreaterThanOrEqual(
      canvasBox!.y - tolerance,
    );
    expect(b!.x + b!.width, `${testId} right`).toBeLessThanOrEqual(
      canvasBox!.x + canvasBox!.width + tolerance,
    );
    expect(b!.y + b!.height, `${testId} bottom`).toBeLessThanOrEqual(
      canvasBox!.y + canvasBox!.height + tolerance,
    );
  }
}

/**
 * Contrato E2E del enlace público de Biblioteca "Solo lectura (no descargable)".
 * Prepara datos por API y limpia en finally con soft-delete + purge (BD compartida).
 */
test("PDF: solo lectura usa marca Opción 2 sin descarga y descargable conserva Descargar", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);

  const stamp = Date.now();
  const docTitle = `E2E Visor Solo Lectura ${stamp}`;
  const recipientName = `Cliente Externo RO ${stamp}`;

  const adminToken = await apiLogin(request, "admin");
  const categories = await apiListCategories(request, adminToken);
  const docId = await apiUploadDocument(request, adminToken, {
    title: docTitle,
    category_id: categories[0].id,
    fileContent: validPdf("Biblioteca compartida E2E - Solo lectura"),
  });

  try {
    // ── 1. Enlace read_only=true ────────────────────────────────────────────
    const roRes = await request.post(
      `${API_BASE}/library/documents/${docId}/share`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
        data: {
          shared_with_name: recipientName,
          reason: "Enlace de solo lectura para validación E2E del visor.",
          expires_in_hours: 24,
          read_only: true,
        },
      },
    );
    expect(roRes.status()).toBe(201);
    const roLink = (await roRes.json()).shared_link as { url: string };
    const roToken = roLink.url.split("/").pop();

    const infoRes = await request.get(
      `${API_BASE}/library/shared/info/${roToken}`,
    );
    expect(infoRes.ok()).toBeTruthy();
    const info = await infoRes.json();
    expect(info.read_only).toBe(true);
    expect(info.link_id).toBeTruthy();
    expect(info).not.toHaveProperty("shared_with_name");
    expect(info.content_url).toContain("signature=");

    const apiOrigin = new URL(API_BASE).origin;
    const signedContentUrl: string = `${apiOrigin}${info.content_url}`;

    // Sin firma no entrega bytes.
    const unsignedRes = await request.get(
      `${API_BASE}/library/shared/content/${roToken}`,
    );
    expect(unsignedRes.status()).toBe(403);

    // Abrir la URL firmada en una pestaña del navegador (Sec-Fetch-Dest: document) → 403.
    const tab = await page.context().newPage();
    const navRes = await tab.goto(signedContentUrl);
    expect(navRes?.status()).toBe(403);
    await tab.close();

    // Visor público en el navegador (sin login).
    await page.goto(`/library/shared/${roToken}`);

    const viewer = page.getByTestId("pdf-canvas-viewer");
    const canvas = page.getByTestId("pdf-page-canvas");
    await expect(viewer).toBeVisible({ timeout: 30_000 });
    await expect(canvas).toBeVisible({ timeout: 30_000 });
    await expect
      .poll(async () => (await canvas.boundingBox())?.width ?? 0)
      .toBeGreaterThan(200);
    await expect(page.getByTestId("pdf-page-indicator")).toHaveText(
      /Página 1 de \d+/,
    );

    await expect(page.locator("iframe")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Descargar", exact: true }),
    ).toHaveCount(0);

    await assertOption2Watermark(page, info.link_id, recipientName);

    // Sin capa de texto seleccionable en el DOM.
    await expect(viewer.locator(".textLayer")).toHaveCount(0);

    // Menú contextual bloqueado sobre el canvas y bloqueo de Ctrl+S / Ctrl+P.
    const contextMenuPrevented = await canvas.evaluate(
      (el) =>
        !el.dispatchEvent(
          new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
        ),
    );
    expect(contextMenuPrevented).toBe(true);

    const { savePrevented, printPrevented } = await page.evaluate(() => {
      const saveEv = new KeyboardEvent("keydown", {
        key: "s",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      });
      const printEv = new KeyboardEvent("keydown", {
        key: "p",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      });
      return {
        savePrevented: !window.dispatchEvent(saveEv),
        printPrevented: !window.dispatchEvent(printEv),
      };
    });
    expect(savePrevented).toBe(true);
    expect(printPrevented).toBe(true);

    // Zoom re-renderiza sobre el mismo <canvas> y la marca acompaña la escala dentro de la página.
    const pageErrors: string[] = [];
    page.on("pageerror", (e) => pageErrors.push(String(e)));
    const initialBox = await canvas.boundingBox();
    await page.getByRole("button", { name: "Acercar" }).click();
    await expect(
      page.getByTitle("Restablecer zoom (ajustar al ancho)"),
    ).toHaveText("120%");
    await expect
      .poll(async () => (await canvas.boundingBox())?.width ?? 0)
      .toBeGreaterThan((initialBox?.width ?? 0) + 30);
    await assertOption2Watermark(page, info.link_id, recipientName);
    await page.getByRole("button", { name: "Alejar" }).click();
    await expect(
      page.getByTitle("Restablecer zoom (ajustar al ancho)"),
    ).toHaveText("100%");

    // Viewport angosto (mobile): la marca escala con la página y nunca se corta.
    await page.setViewportSize({ width: 390, height: 844 });
    await assertOption2Watermark(page, info.link_id, recipientName);
    await page.setViewportSize({ width: 1280, height: 720 });
    expect(pageErrors).toEqual([]);

    // ── 2. Token inexistente ────────────────────────────────────────────────
    await page.goto("/library/shared/token-inexistente-e2e");
    await expect(page.getByText("Enlace no válido")).toBeVisible();

    // ── 3. PDF read_only=false conserva descarga y no lleva marca ───────────
    const dlRes = await request.post(
      `${API_BASE}/library/documents/${docId}/share`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
        data: {
          shared_with_name: "Cliente Descargable E2E",
          reason: "Enlace descargable de control para validación E2E.",
          expires_in_hours: 24,
          read_only: false,
        },
      },
    );
    expect(dlRes.status()).toBe(201);
    const dlLink = (await dlRes.json()).shared_link as { url: string };
    const dlToken = dlLink.url.split("/").pop();

    await page.goto(`/library/shared/${dlToken}`);
    await expect(
      page.getByRole("button", { name: "Descargar", exact: true }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("pdf-page-canvas")).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByTestId("pdf-watermark")).toHaveCount(0);
    await expect(page.getByTestId("shared-download-card")).toHaveCount(0);
    await expect(page.locator("iframe")).toHaveCount(0);
  } finally {
    await apiPurgeDocument(request, adminToken, docId);
  }
});

test("DOCX: solo lectura convierte a PDF con LibreOffice y marca Opción 2; descargable muestra tarjeta y baja bytes originales", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);

  const stamp = Date.now();
  const docTitle = `E2E Word Compartido ${stamp}`;
  const recipientName = `Cliente Word ${stamp}`;
  const docxBytes = validDocx(
    `Procedimiento Word E2E ${stamp} solo para consulta en Biblioteca`,
  );

  const adminToken = await apiLogin(request, "admin");
  const categories = await apiListCategories(request, adminToken);
  const docId = await apiUploadDocument(request, adminToken, {
    title: docTitle,
    category_id: categories[0].id,
    fileName: "procedimiento-e2e.docx",
    fileMimeType: DOCX_MIME,
    fileContent: docxBytes,
  });

  try {
    // ── A. .docx read_only=true → PDF convertido en canvas + marca Opción 2 ──
    const roRes = await request.post(
      `${API_BASE}/library/documents/${docId}/share`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
        data: {
          shared_with_name: recipientName,
          reason: "Enlace Word de solo lectura para validación E2E.",
          expires_in_hours: 24,
          read_only: true,
        },
      },
    );
    expect(roRes.status()).toBe(201);
    const roToken = ((await roRes.json()).shared_link as { url: string }).url
      .split("/")
      .pop();

    const info = await (
      await request.get(`${API_BASE}/library/shared/info/${roToken}`)
    ).json();
    expect(info.read_only).toBe(true);
    expect(info.file_extension).toBe("docx");
    expect(info).not.toHaveProperty("shared_with_name");

    // Los bytes servidos por el endpoint firmado son PDF, jamás el binario Office crudo.
    const apiOrigin = new URL(API_BASE).origin;
    const signedRes = await request.get(`${apiOrigin}${info.content_url}`);
    expect(signedRes.status()).toBe(200);
    expect(signedRes.headers()["content-type"]).toContain("application/pdf");
    const servedBuffer = await signedRes.body();
    expect(servedBuffer.subarray(0, 5).toString("latin1")).toBe("%PDF-");

    await page.goto(`/library/shared/${roToken}`);
    const canvas = page.getByTestId("pdf-page-canvas");
    await expect(canvas).toBeVisible({ timeout: 90_000 });
    await expect(
      page.getByRole("button", { name: "Descargar", exact: true }),
    ).toHaveCount(0);
    await expect(page.locator("iframe")).toHaveCount(0);
    await assertOption2Watermark(page, info.link_id, recipientName);

    // El canvas tiene contenido real renderizado (no está en blanco).
    await expect
      .poll(async () =>
        canvas.evaluate((el) => {
          const c = el as HTMLCanvasElement;
          const ctx = c.getContext("2d");
          if (!ctx || !c.width || !c.height) return 0;
          const { data } = ctx.getImageData(0, 0, c.width, c.height);
          let dark = 0;
          for (let i = 0; i < data.length; i += 64) {
            if (data[i] < 200 && data[i + 1] < 200 && data[i + 2] < 200) dark++;
          }
          return dark;
        }),
      )
      .toBeGreaterThan(20);

    // ── B. .docx read_only=false → tarjeta de descarga, sin falso "PDF dañado" ─
    const dlRes = await request.post(
      `${API_BASE}/library/documents/${docId}/share`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
        data: {
          shared_with_name: "Cliente Descarga Word",
          reason: "Enlace Word descargable para validación E2E.",
          expires_in_hours: 24,
          read_only: false,
        },
      },
    );
    expect(dlRes.status()).toBe(201);
    const dlToken = ((await dlRes.json()).shared_link as { url: string }).url
      .split("/")
      .pop();

    await page.goto(`/library/shared/${dlToken}`);
    await expect(page.getByTestId("shared-download-card")).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByTestId("shared-download-card")).toContainText(
      docTitle,
    );
    await expect(page.getByTestId("shared-download-card")).toContainText(
      "DOCX",
    );
    await expect(page.getByText("No se pudo abrir el documento")).toHaveCount(
      0,
    );
    await expect(page.getByTestId("pdf-canvas-viewer")).toHaveCount(0);
    await expect(page.getByTestId("pdf-watermark")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Descargar", exact: true }),
    ).toBeVisible();

    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("shared-download-card-button").click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(`${docTitle}.docx`);

    const downloadPath = await download.path();
    expect(downloadPath).toBeTruthy();
    const downloaded = fs.readFileSync(downloadPath!);
    expect(downloaded.equals(docxBytes)).toBe(true);
  } finally {
    await apiPurgeDocument(request, adminToken, docId);
  }
});
