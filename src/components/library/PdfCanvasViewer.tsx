"use client";

import { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  FileWarning,
  Loader2,
  Maximize,
  Minimize,
  Minus,
  Plus,
  ShieldCheck,
} from "lucide-react";
import type {
  PDFDocumentLoadingTask,
  PDFDocumentProxy,
  RenderTask,
} from "pdfjs-dist";
import {
  PDFJS_PUBLIC_PATH,
  buildWatermarkLines,
  clampZoom,
  computeFitScale,
  formatWatermarkTimestamp,
  isBlockedViewerShortcut,
} from "@/lib/libraryViewer";

export interface PdfWatermarkConfig {
  linkId: number | null;
}

/**
 * Visor PDF propio basado en PDF.js → <canvas> (sin <iframe>, sin URL `blob:`
 * y sin text layer seleccionable en el DOM).
 *
 * Cuando recibe `watermark` (enlaces `read_only=true`), además:
 *  - pinta marca de agua con el estilo de la vista previa del certificado:
 *    un único bloque centrado rotado -30° en rojo rgba(200,30,30,0.16) con
 *    "VERSIÓN COMPARTIDA" / "SOLO PARA CONSULTA" / ref. de enlace y fecha-hora,
 *    sin banda al pie (deja libres código, revisión y firmas del documento);
 *  - bloquea menú contextual, arrastrar la imagen, Ctrl/Cmd+S, Ctrl/Cmd+P y
 *    oculta el contenido en impresión (`@media print`).
 */
export function PdfCanvasViewer({
  data,
  title,
  watermark = null,
}: {
  data: Uint8Array;
  title?: string;
  watermark?: PdfWatermarkConfig | null;
}) {
  const viewerRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);

  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [docLoading, setDocLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [numPages, setNumPages] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [containerWidth, setContainerWidth] = useState(0);
  const [pageSize, setPageSize] = useState({ width: 0, height: 0 });
  const [rendering, setRendering] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const hasWatermark = watermark !== null;
  const watermarkLinkId = watermark?.linkId ?? null;

  // Carga del documento en un worker propio a partir de bytes en memoria.
  useEffect(() => {
    let cancelled = false;
    let loadingTask: PDFDocumentLoadingTask | null = null;

    setDoc(null);
    setDocLoading(true);
    setError(null);
    setPageNumber(1);
    setNumPages(0);

    void (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        if (cancelled) return;

        pdfjs.GlobalWorkerOptions.workerSrc = `${PDFJS_PUBLIC_PATH}/pdf.worker.min.mjs`;
        loadingTask = pdfjs.getDocument({
          // pdf.js transfiere el ArrayBuffer al worker (lo deja "detached"):
          // enviamos una copia para conservar `data` íntegro para Descargar.
          data: data.slice(),
          cMapUrl: `${PDFJS_PUBLIC_PATH}/cmaps/`,
          cMapPacked: true,
          standardFontDataUrl: `${PDFJS_PUBLIC_PATH}/standard_fonts/`,
          wasmUrl: `${PDFJS_PUBLIC_PATH}/wasm/`,
          iccUrl: `${PDFJS_PUBLIC_PATH}/iccs/`,
        });

        const loaded = await loadingTask.promise;
        if (cancelled) return;

        setDoc(loaded);
        setNumPages(loaded.numPages);
        setDocLoading(false);
      } catch {
        if (cancelled) return;
        setError(
          "No se pudo abrir el documento: el PDF está dañado o protegido.",
        );
        setDocLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      if (loadingTask) void loadingTask.destroy();
    };
  }, [data]);

  // Observa el ancho disponible para recalcular fit-to-width en resize / pantalla completa.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const update = () => setContainerWidth(el.clientWidth);
    update();

    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Render de la página actual en el canvas. Cancela cualquier render previo
  // antes de empezar el siguiente para no solapar operaciones sobre el mismo canvas.
  useEffect(() => {
    if (!doc) return;
    let cancelled = false;

    const previousTask = renderTaskRef.current;
    if (previousTask) previousTask.cancel();

    void (async () => {
      if (previousTask) {
        try {
          await previousTask.promise;
        } catch {
          // Cancelación esperada del render anterior.
        }
      }
      if (cancelled) return;

      try {
        const page = await doc.getPage(pageNumber);
        if (cancelled) return;

        const unitViewport = page.getViewport({ scale: 1 });
        const scale =
          computeFitScale(containerWidth, unitViewport.width) * zoom;
        const viewport = page.getViewport({ scale });

        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;

        const dpr =
          typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        const cssWidth = Math.floor(viewport.width);
        const cssHeight = Math.floor(viewport.height);
        canvas.style.width = `${cssWidth}px`;
        canvas.style.height = `${cssHeight}px`;
        setPageSize({ width: cssWidth, height: cssHeight });
        setRendering(true);

        const task = page.render({
          canvas,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        });
        renderTaskRef.current = task;
        await task.promise;
        if (!cancelled) setRendering(false);
      } catch (err) {
        if (cancelled) return;
        if ((err as { name?: string })?.name === "RenderingCancelledException")
          return;
        setError("No se pudo renderizar la página.");
        setRendering(false);
      }
    })();

    return () => {
      cancelled = true;
      renderTaskRef.current?.cancel();
    };
  }, [doc, pageNumber, zoom, containerWidth]);

  // Atajos: bloqueo de guardar/imprimir + navegación con flechas.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (isBlockedViewerShortcut(e)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === "ArrowLeft") {
        setPageNumber((p) => Math.max(1, p - 1));
      } else if (e.key === "ArrowRight") {
        setPageNumber((p) => (numPages ? Math.min(numPages, p + 1) : p));
      }
    }

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [numPages]);

  // Reloj de la marca de agua (cada 15 s) para refrescar el minuto del timestamp.
  useEffect(() => {
    if (!hasWatermark) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, [hasWatermark]);

  // Vuelve al tope al cambiar de página.
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [pageNumber]);

  useEffect(() => {
    function onFullscreenChange() {
      setIsFullscreen(Boolean(document.fullscreenElement));
    }
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () =>
      document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  const handleToggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (viewerRef.current?.requestFullscreen) {
        await viewerRef.current.requestFullscreen();
      }
    } catch {
      // Algunos navegadores/iframes bloquean Fullscreen API: el visor sigue usable.
    }
  };

  const timestamp = formatWatermarkTimestamp(new Date(nowMs));
  const wmLines = buildWatermarkLines({
    linkId: watermarkLinkId,
    timestamp,
  });
  // Escala proporcional al tamaño renderizado de la página (referencia A4: 595.28×841.89pt).
  // A -30°, la caja del bloque (600.94×121.2 a u=1) tiene caja envolvente axis-aligned
  // de 581.0×405.5 (W' = W·cos30 + H·sin30, H' = W·sin30 + H·cos30), centrada en la página.
  // Dejamos margen de seguridad del 6% a izquierda/derecha (0.88 del ancho) y 12% arriba/abajo
  // (0.76 del alto) para que TODOS los line boxes quepan completos y el pie del documento
  // (código, revisión, firmas) quede libre también en páginas apaisadas.
  const wmUnit =
    pageSize.width > 0 && pageSize.height > 0
      ? Math.min(
          (pageSize.width * 0.88) / 581,
          (pageSize.height * 0.76) / 405.5,
        )
      : 1;

  return (
    <div
      ref={viewerRef}
      data-testid="pdf-canvas-viewer"
      onContextMenu={(e) => e.preventDefault()}
      className={`pdf-canvas-viewer relative flex flex-col w-full h-full overflow-hidden rounded-lg bg-(--bg-panel) ${
        hasWatermark ? "pdf-canvas-protected" : ""
      }`}
      style={{ border: "1px solid var(--border-color)" }}
    >
      {hasWatermark && (
        <style>{`@media print { .pdf-canvas-protected, .pdf-canvas-protected * { display: none !important; } }`}</style>
      )}

      <div
        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 shrink-0"
        style={{ borderBottom: "1px solid var(--border-color)" }}
      >
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
            disabled={!doc || pageNumber <= 1}
            title="Página anterior"
            aria-label="Página anterior"
            className="p-1.5 rounded hover-bg disabled:opacity-40 disabled:pointer-events-none text-(--text-main)"
          >
            <ChevronLeft size={16} />
          </button>
          <span
            data-testid="pdf-page-indicator"
            className="text-[11px] font-medium px-2 min-w-28 text-center text-(--text-main)"
          >
            {doc ? `Página ${pageNumber} de ${numPages}` : "—"}
          </span>
          <button
            type="button"
            onClick={() =>
              setPageNumber((p) => (numPages ? Math.min(numPages, p + 1) : p))
            }
            disabled={!doc || pageNumber >= numPages}
            title="Página siguiente"
            aria-label="Página siguiente"
            className="p-1.5 rounded hover-bg disabled:opacity-40 disabled:pointer-events-none text-(--text-main)"
          >
            <ChevronRight size={16} />
          </button>
        </div>

        {hasWatermark && (
          <div
            data-testid="pdf-readonly-badge"
            className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-600"
          >
            <ShieldCheck size={13} /> Versión compartida — solo consulta
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => clampZoom(z / 1.2))}
            disabled={!doc}
            title="Alejar"
            aria-label="Alejar"
            className="p-1.5 rounded hover-bg disabled:opacity-40 disabled:pointer-events-none text-(--text-main)"
          >
            <Minus size={15} />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            disabled={!doc}
            title="Restablecer zoom (ajustar al ancho)"
            className="text-[11px] font-medium px-1.5 min-w-12 text-center text-(--text-main) disabled:opacity-40"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => clampZoom(z * 1.2))}
            disabled={!doc}
            title="Acercar"
            aria-label="Acercar"
            className="p-1.5 rounded hover-bg disabled:opacity-40 disabled:pointer-events-none text-(--text-main)"
          >
            <Plus size={15} />
          </button>
          <button
            type="button"
            onClick={() => void handleToggleFullscreen()}
            title={
              isFullscreen ? "Salir de pantalla completa" : "Pantalla completa"
            }
            aria-label={
              isFullscreen ? "Salir de pantalla completa" : "Pantalla completa"
            }
            className="p-1.5 rounded hover-bg text-(--text-main)"
          >
            {isFullscreen ? <Minimize size={15} /> : <Maximize size={15} />}
          </button>
        </div>
      </div>

      {rendering && !error && (
        <div className="h-0.5 w-full bg-amber-400/80 animate-pulse shrink-0" />
      )}

      <div
        ref={scrollRef}
        className="flex-1 min-h-0 overflow-auto p-4 select-none"
        style={{ backgroundColor: "#525659" }}
      >
        {docLoading ? (
          <div className="h-full flex flex-col items-center justify-center gap-2 text-white">
            <Loader2 size={24} className="animate-spin" />
            <p className="text-[12px]">Cargando documento…</p>
          </div>
        ) : error ? (
          <div className="h-full flex flex-col items-center justify-center gap-2 text-white text-center px-6">
            <FileWarning size={28} />
            <p className="text-[12px] max-w-xs">{error}</p>
          </div>
        ) : doc ? (
          <div
            className="relative mx-auto"
            style={{ width: pageSize.width ? `${pageSize.width}px` : "100%" }}
          >
            <canvas
              ref={canvasRef}
              data-testid="pdf-page-canvas"
              aria-label={title ? `Vista de ${title}` : "Página del documento"}
              draggable={false}
              onDragStart={(e) => e.preventDefault()}
              className="block bg-white shadow-lg"
            />

            {hasWatermark && pageSize.width > 0 && (
              <div
                data-testid="pdf-watermark"
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 overflow-hidden select-none"
              >
                <div
                  data-testid="pdf-watermark-block"
                  className="absolute left-1/2 top-1/2 flex flex-col items-center whitespace-nowrap text-center"
                  style={{
                    transform: "translate(-50%, -50%) rotate(-30deg)",
                    fontFamily: '"DejaVu Sans", Arial, Helvetica, sans-serif',
                    fontWeight: 700,
                    color: "rgba(200, 30, 30, 0.16)",
                  }}
                >
                  <span
                    data-testid="pdf-watermark-title"
                    style={{
                      fontSize: `${48 * wmUnit}px`,
                      letterSpacing: `${2.77 * wmUnit}px`,
                      lineHeight: 1.15,
                    }}
                  >
                    {wmLines.title}
                  </span>
                  <span
                    data-testid="pdf-watermark-subtitle"
                    style={{
                      fontSize: `${26 * wmUnit}px`,
                      letterSpacing: `${1.5 * wmUnit}px`,
                      lineHeight: 1.3,
                      marginTop: `${3 * wmUnit}px`,
                    }}
                  >
                    {wmLines.subtitle}
                  </span>
                  <span
                    data-testid="pdf-watermark-meta"
                    style={{
                      fontSize: `${13 * wmUnit}px`,
                      letterSpacing: `${0.4 * wmUnit}px`,
                      lineHeight: 1.4,
                      marginTop: `${11 * wmUnit}px`,
                      fontWeight: 600,
                      // Un poco más de contraste que el cuerpo principal para que la
                      // referencia del enlace sobreviva a una captura comprimida.
                      color: "rgba(200, 30, 30, 0.42)",
                    }}
                  >
                    {wmLines.meta}
                  </span>
                </div>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
