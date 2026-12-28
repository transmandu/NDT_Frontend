"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import {
  Download,
  Loader2,
  FileWarning,
  Clock,
  RefreshCw,
  FileSpreadsheet,
  FileText,
} from "lucide-react";
import { PdfCanvasViewer } from "@/components/library/PdfCanvasViewer";
import { downloadBlob } from "@/lib/downloadHelper";
import {
  isPdfExtension,
  normalizeExtension,
  resolveApiContentUrl,
  sharedDownloadFilename,
  sharedDownloadMimeType,
} from "@/lib/libraryViewer";
import type { SharedViewerInfo } from "@/types/library";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080/api";

/**
 * Visor público sin login (§7.1 / §8.5 de la guía). Vive FUERA del layout
 * autenticado — mismo patrón que /verify/[certNumber] — y usa fetch() plano
 * (no el cliente axios de api.ts) para no arrastrar el Bearer token ni el
 * interceptor de 401 de un usuario logueado en otra pestaña.
 *
 * Nunca monta un `<iframe>` ni expone una URL `blob:` para visualizar: renderiza
 * en `<canvas>` con `PdfCanvasViewer` y aplica la marca de agua "VERSIÓN COMPARTIDA"
 * cuando el enlace es de solo lectura (`read_only=true`). Los archivos Office de
 * solo lectura llegan del backend ya convertidos a PDF.
 *
 * Enlaces descargables (`read_only=false`):
 *  - PDF: se previsualiza en canvas sin marca de agua y ofrece `Descargar`.
 *  - No-PDF (`.doc`, `.xlsx`, …): muestra tarjeta de descarga y pide los bytes
 *    originales al momento de hacer clic (nunca los pasa a pdf.js).
 */
export default function SharedViewerPage() {
  const { token } = useParams<{ token: string }>();
  const [info, setInfo] = useState<SharedViewerInfo | null>(null);
  const [fileData, setFileData] = useState<Uint8Array | null>(null);
  const [loading, setLoading] = useState(true);
  const [contentError, setContentError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setContentError(null);
      setDownloadError(null);
      setFileData(null);

      try {
        const infoRes = await fetch(
          `${API_BASE}/library/shared/info/${encodeURIComponent(token)}`,
          {
            cache: "no-store",
          },
        );
        if (!infoRes.ok) {
          if (!cancelled) {
            setContentError("No se pudo consultar el estado del enlace.");
            setLoading(false);
          }
          return;
        }

        const infoData: SharedViewerInfo = await infoRes.json();
        if (cancelled) return;
        setInfo(infoData);

        if (!infoData.found || infoData.expired) {
          setLoading(false);
          return;
        }

        // Solo precargamos bytes si vamos a pintar un PDF en canvas:
        // - read_only=true: el backend devuelve siempre application/pdf (PDF o preview Office).
        // - read_only=false: solo precargamos cuando la extensión original es PDF.
        const shouldPrefetchContent =
          Boolean(infoData.read_only) ||
          isPdfExtension(infoData.file_extension);
        if (!shouldPrefetchContent) {
          setLoading(false);
          return;
        }

        const contentUrl = infoData.content_url
          ? resolveApiContentUrl(infoData.content_url, API_BASE)
          : `${API_BASE}/library/shared/content/${encodeURIComponent(token)}`;

        const contentRes = await fetch(contentUrl, { cache: "no-store" });
        if (!contentRes.ok) {
          const body = (await contentRes.json().catch(() => null)) as {
            message?: string;
          } | null;
          if (!cancelled) {
            setContentError(body?.message || "No se pudo cargar el archivo.");
            setLoading(false);
          }
          return;
        }

        const buffer = await contentRes.arrayBuffer();
        if (cancelled) return;

        setFileData(new Uint8Array(buffer));
        setLoading(false);
      } catch {
        if (!cancelled) {
          setContentError("Error de conexión con el servidor.");
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, [token, retryKey]);

  const handleDownload = async () => {
    if (!info || info.read_only || downloading) return;
    setDownloading(true);
    setDownloadError(null);

    try {
      let bytes = fileData;
      if (!bytes) {
        const contentUrl = info.content_url
          ? resolveApiContentUrl(info.content_url, API_BASE)
          : `${API_BASE}/library/shared/content/${encodeURIComponent(token)}`;
        const res = await fetch(contentUrl, { cache: "no-store" });
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as {
            message?: string;
          } | null;
          throw new Error(body?.message || "No se pudo descargar el archivo.");
        }
        bytes = new Uint8Array(await res.arrayBuffer());
      }

      const ext = normalizeExtension(info.file_extension);
      const filename = sharedDownloadFilename(info.title, ext);
      downloadBlob(
        new Blob([bytes.slice()], { type: sharedDownloadMimeType(ext) }),
        filename,
      );
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : "No se pudo descargar el archivo.",
      );
    } finally {
      setDownloading(false);
    }
  };

  const active = Boolean(info?.found && !info?.expired);
  const isDownloadCard = Boolean(
    active && info && !info.read_only && !isPdfExtension(info.file_extension),
  );

  return (
    <div className="min-h-screen flex flex-col bg-(--bg-app)">
      <header className="bg-(--bg-panel) border-b border-(--border-color) py-3 px-6 flex items-center justify-between shrink-0">
        <div>
          <div className="text-sm font-bold text-(--text-main)">
            Orinoco Quality &amp; Control
          </div>
          <div className="text-[10px] text-(--text-muted) tracking-wide uppercase">
            Biblioteca Digital — Visor compartido
          </div>
        </div>
        {active && info?.title && (
          <div className="hidden md:block text-[12px] font-semibold text-(--text-main) truncate max-w-md mx-4">
            {info.title}
          </div>
        )}
        {active && info && !info.read_only && (
          <button
            type="button"
            onClick={() => void handleDownload()}
            disabled={downloading}
            className="h-8 px-4 rounded text-[11px] font-semibold text-white flex items-center gap-2 disabled:opacity-60"
            style={{ backgroundColor: "var(--brand-primary)" }}
          >
            {downloading ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <Download size={13} />
            )}
            Descargar
          </button>
        )}
      </header>

      <main
        className={`flex-1 min-h-0 flex flex-col ${active ? "p-3" : "items-center justify-center p-4"}`}
      >
        {loading ? (
          <div className="m-auto flex flex-col items-center gap-2 text-(--text-muted)">
            <Loader2 size={24} className="animate-spin" />
            <p className="text-[12px]">Cargando documento…</p>
          </div>
        ) : !info?.found ? (
          <StateMessage
            icon={<FileWarning size={32} />}
            title="Enlace no válido"
            text="Este enlace no existe o fue revocado."
          />
        ) : info.expired ? (
          <StateMessage
            icon={<Clock size={32} />}
            title="Enlace expirado"
            text="Este enlace de acceso ya no está vigente. Solicita uno nuevo al laboratorio."
          />
        ) : isDownloadCard && info ? (
          <DownloadCard
            title={info.title}
            extension={info.file_extension}
            downloading={downloading}
            error={downloadError}
            onDownload={() => void handleDownload()}
          />
        ) : contentError || !fileData ? (
          <div className="m-auto flex flex-col items-center gap-3">
            <StateMessage
              icon={<FileWarning size={32} />}
              title="No se pudo cargar"
              text={contentError || "No se pudo cargar el archivo."}
            />
            <button
              type="button"
              onClick={() => setRetryKey((k) => k + 1)}
              className="h-8 px-4 rounded text-[11px] font-semibold text-(--text-main) flex items-center gap-2 hover-bg"
              style={{ border: "1px solid var(--border-color)" }}
            >
              <RefreshCw size={13} /> Reintentar
            </button>
          </div>
        ) : (
          <div className="w-full max-w-6xl mx-auto flex-1 min-h-0 h-[calc(100vh-96px)]">
            <PdfCanvasViewer
              data={fileData}
              title={info.title ?? undefined}
              watermark={info.read_only ? { linkId: info.link_id } : null}
            />
          </div>
        )}
      </main>
    </div>
  );
}

function DownloadCard({
  title,
  extension,
  downloading,
  error,
  onDownload,
}: {
  title: string | null;
  extension: string | null;
  downloading: boolean;
  error: string | null;
  onDownload: () => void;
}) {
  const ext = normalizeExtension(extension, "").toUpperCase();
  const isSpreadsheet = extension === "xls" || extension === "xlsx";
  const Icon = isSpreadsheet ? FileSpreadsheet : FileText;

  return (
    <div className="m-auto w-full max-w-md p-2">
      <div
        data-testid="shared-download-card"
        className="rounded-lg bg-(--bg-panel) p-7 flex flex-col items-center gap-4 text-center shadow-sm"
        style={{ border: "1px solid var(--border-color)" }}
      >
        <div
          className="w-14 h-14 rounded-full flex items-center justify-center"
          style={{
            backgroundColor: "rgba(200, 30, 30, 0.08)",
            color: "var(--brand-primary)",
          }}
        >
          <Icon size={28} />
        </div>

        {ext && (
          <span
            className="px-2.5 py-0.5 rounded text-[10px] font-bold tracking-wider uppercase bg-(--bg-app) text-(--text-muted)"
            style={{ border: "1px solid var(--border-color)" }}
          >
            {ext}
          </span>
        )}

        <div>
          <h1 className="text-base font-bold text-(--text-main) break-words">
            {title || "Documento compartido"}
          </h1>
          <p className="mt-2 text-[12px] text-(--text-muted) leading-relaxed">
            Este enlace permite descargar el archivo original. Abrilo en tu
            computadora con la aplicación correspondiente para verlo completo.
          </p>
        </div>

        <button
          type="button"
          data-testid="shared-download-card-button"
          onClick={onDownload}
          disabled={downloading}
          className="mt-1 h-10 px-6 rounded-md text-[13px] font-semibold text-white flex items-center justify-center gap-2 disabled:opacity-60 w-full sm:w-auto"
          style={{ backgroundColor: "var(--brand-primary)" }}
        >
          {downloading ? (
            <Loader2 size={15} className="animate-spin" />
          ) : (
            <Download size={15} />
          )}
          {downloading ? "Descargando…" : "Descargar archivo"}
        </button>

        {error && <p className="text-[11px] text-red-600">{error}</p>}
      </div>
    </div>
  );
}

function StateMessage({
  icon,
  title,
  text,
}: {
  icon: React.ReactNode;
  title: string;
  text: string;
}) {
  return (
    <div className="flex flex-col items-center gap-3 text-center max-w-sm">
      <div className="text-(--text-muted)">{icon}</div>
      <h1 className="text-sm font-bold text-(--text-main)">{title}</h1>
      <p className="text-[11px] text-(--text-muted)">{text}</p>
    </div>
  );
}
