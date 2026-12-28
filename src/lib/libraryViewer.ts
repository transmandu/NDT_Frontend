export const PDFJS_PUBLIC_PATH = "/pdfjs";

export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 3;

/**
 * Resuelve `content_url` del backend (ruta relativa tipo
 * `/api/library/shared/content/{token}?expires=...&signature=...`) contra el
 * origin/base de `NEXT_PUBLIC_API_URL` sin alterar el query string de la firma.
 */
export function resolveApiContentUrl(
  contentUrl: string,
  apiBase: string,
): string {
  if (/^https?:\/\//i.test(contentUrl)) return contentUrl;

  const trimmedBase = apiBase.replace(/\/+$/, "");
  if (!trimmedBase || trimmedBase.startsWith("/")) {
    return contentUrl.startsWith("/") ? contentUrl : `/${contentUrl}`;
  }

  try {
    const base = new URL(trimmedBase);
    if (base.pathname === "/" || base.pathname === "") {
      const path = contentUrl.startsWith("/") ? contentUrl : `/${contentUrl}`;
      return `${base.origin}${path}`;
    }

    const basePath = base.pathname.replace(/\/+$/, "");
    const relPath = contentUrl.startsWith("/") ? contentUrl : `/${contentUrl}`;
    if (
      basePath &&
      (relPath === basePath || relPath.startsWith(`${basePath}/`))
    ) {
      return `${base.origin}${relPath}`;
    }

    const withoutApiPrefix = relPath.replace(/^\/api(?=\/)/, "");
    return `${base.origin}${basePath}${withoutApiPrefix}`;
  } catch {
    return contentUrl;
  }
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export const WATERMARK_TITLE = "VERSIÓN COMPARTIDA";
export const WATERMARK_SUBTITLE = "SOLO PARA CONSULTA";

/** Fecha/hora local DD/MM/YYYY HH:mm — determinista (no depende del locale del browser). */
export function formatWatermarkTimestamp(date: Date): string {
  return (
    `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}/${date.getFullYear()} ` +
    `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
  );
}

/**
 * Textos de la marca de agua de enlaces `read_only=true` (misma estética que la
 * vista previa del certificado: bloque diagonal centrado único, sin destinatario).
 * La referencia `Enlace #id` permite rastrear quién recibió el enlace desde Trazabilidad.
 */
export function buildWatermarkLines(input: {
  linkId: number | null;
  timestamp: string;
}): { title: string; subtitle: string; meta: string } {
  const ref =
    input.linkId != null ? `Enlace #${input.linkId}` : "Enlace compartido";
  return {
    title: WATERMARK_TITLE,
    subtitle: WATERMARK_SUBTITLE,
    meta: `${ref} · ${input.timestamp}`,
  };
}

export function normalizeExtension(
  extension: string | null | undefined,
  fallback = "pdf",
): string {
  const clean = (extension ?? "").trim().replace(/^\.+/, "").toLowerCase();
  return clean || fallback;
}

export function isPdfExtension(extension: string | null | undefined): boolean {
  return normalizeExtension(extension, "") === "pdf";
}

/** Nombre de archivo para Descargar sin duplicar extensión (ej. `Titulo` + `docx` → `Titulo.docx`). */
export function sharedDownloadFilename(
  title: string | null | undefined,
  extension: string | null | undefined,
): string {
  const ext = normalizeExtension(extension);
  const base = (title ?? "").trim() || "documento";
  return base.toLowerCase().endsWith(`.${ext}`) ? base : `${base}.${ext}`;
}

const DOWNLOAD_MIME_BY_EXT: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

export function sharedDownloadMimeType(
  extension: string | null | undefined,
): string {
  return (
    DOWNLOAD_MIME_BY_EXT[normalizeExtension(extension)] ??
    "application/octet-stream"
  );
}

export function clampZoom(zoom: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(zoom * 100) / 100));
}

/** Escala para que la página entre en el ancho del contenedor (dejando padding para el borde/sombra). */
export function computeFitScale(
  containerWidth: number,
  pageWidth: number,
  padding = 40,
): number {
  if (pageWidth <= 0) return 1;
  const available = Math.max(containerWidth - padding, 200);
  return available / pageWidth;
}

/** Intercepta guardar e imprimir con teclado dentro del visor. */
export function isBlockedViewerShortcut(event: {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
}): boolean {
  if (!event.ctrlKey && !event.metaKey) return false;
  const key = event.key.toLowerCase();
  return key === "s" || key === "p";
}
