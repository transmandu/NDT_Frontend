"use client";

import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { useQuery } from "@tanstack/react-query";
import toast from "react-hot-toast";
import {
  Copy,
  Download,
  Eye,
  History,
  Info,
  Link2,
  RotateCcw,
  Share2,
  ShieldCheck,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import api from "@/lib/api";
import type {
  LibraryDocument,
  LibraryDocumentVersion,
  LibrarySharedLink,
} from "@/types/library";
import { C } from "@/lib/colors";
import { ExpiryPill, FileTypeIcon, formatBytes } from "./DriveBits";

interface DriveDetailsPanelProps {
  doc: LibraryDocument;
  now: number;
  isTrash: boolean;
  canShare: boolean;
  canDeleteDocument: boolean;
  canSetVisibility: boolean;
  onClose: () => void;
  onView: () => void;
  onDownload: () => void;
  onShare: () => void;
  onHistory: () => void;
  onUploadVersion: () => void;
  onPermissions: () => void;
  onDelete: () => void;
  onRestore: () => void;
  onPurge: () => void;
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div
      className="flex items-start justify-between gap-3 py-1.5"
      style={{ borderBottom: "1px solid var(--border-color)" }}
    >
      <span
        className="text-[11px] shrink-0"
        style={{ color: "var(--text-muted)" }}
      >
        {label}
      </span>
      <span
        className="text-[11px] text-right min-w-0 wrap-break-words"
        style={{ color: "var(--text-main)" }}
      >
        {value || "—"}
      </span>
    </div>
  );
}

export function DriveDetailsPanel({
  doc,
  now,
  isTrash,
  canShare,
  canDeleteDocument,
  canSetVisibility,
  onClose,
  onView,
  onDownload,
  onShare,
  onHistory,
  onUploadVersion,
  onPermissions,
  onDelete,
  onRestore,
  onPurge,
}: DriveDetailsPanelProps) {
  const version = doc.latest_version;

  // Mismos query keys que los modales: el drawer y el historial/links
  // comparten caché, así que una mutación en uno se refleja en el otro.
  const { data: versions = [], isLoading: versionsLoading } = useQuery<
    LibraryDocumentVersion[]
  >({
    queryKey: ["libraryVersions", doc.id],
    queryFn: () =>
      api
        .get(`/library/documents/${doc.id}/versions`)
        .then((r) => r.data.data || []),
  });

  const { data: activeLinks = [] } = useQuery<LibrarySharedLink[]>({
    queryKey: ["libraryActiveShare", doc.id],
    queryFn: () =>
      api
        .get(`/library/documents/${doc.id}/active-share`)
        .then((r) => r.data.shared_links || []),
    enabled: canShare,
  });

  const copyLink = (url?: string) => {
    if (!url) return;
    navigator.clipboard.writeText(url).catch(() => {});
    toast.success("Enlace copiado");
  };

  const content = (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-40 flex justify-end"
      style={{
        backgroundColor: "rgba(0,0,0,0.35)",
        backdropFilter: "blur(2px)",
      }}
      onClick={onClose}
    >
      <motion.aside
        initial={{ x: 40, opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        exit={{ x: 40, opacity: 0 }}
        onClick={(e) => e.stopPropagation()}
        className="h-full w-full sm:w-96 shadow-2xl flex flex-col"
        style={{
          backgroundColor: "var(--bg-panel)",
          borderLeft: "1px solid var(--border-color)",
        }}
      >
        <div
          className="flex items-start gap-3 p-4"
          style={{ borderBottom: "1px solid var(--border-color)" }}
        >
          <div
            className="w-11 h-11 rounded-md flex items-center justify-center shrink-0"
            style={{ backgroundColor: `${C.accent}15` }}
          >
            <FileTypeIcon fileType={doc.file_type} size={24} />
          </div>
          <div className="min-w-0 flex-1">
            <h2
              className="text-sm font-bold truncate"
              style={{ color: "var(--text-main)" }}
              title={doc.title}
            >
              {doc.title}
            </h2>
            <p
              className="font-mono text-[10px] truncate"
              style={{ color: C.accent }}
            >
              {doc.document_code ?? "Sin código"}
            </p>
            <div className="mt-1.5">
              <ExpiryPill
                status={doc.current_status}
                expirationDate={doc.expiration_date}
                now={now}
              />
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded hover-bg cursor-pointer shrink-0"
            style={{ color: "var(--text-muted)" }}
            title="Cerrar"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          <p
            className="text-[10px] font-bold uppercase tracking-wider mb-2 flex items-center gap-1.5"
            style={{ color: "var(--text-muted)" }}
          >
            <Info size={11} /> Propiedades
          </p>
          <Row label="Ubicación" value={doc.folder_breadcrumb || "Raíz"} />
          <Row label="Categoría" value={doc.category?.name ?? "—"} />
          <Row
            label="Tamaño"
            value={formatBytes(doc.file_size ?? version?.file_size)}
          />
          <Row
            label="Tipo"
            value={doc.mime_type ?? version?.mime_type ?? "—"}
          />
          <Row
            label="Nombre original"
            value={doc.original_name ?? version?.original_name ?? "—"}
          />
          <Row
            label="Versión vigente"
            value={version?.display_version ?? version?.version_number ?? "—"}
          />
          <Row label="Subida por" value={version?.uploaded_by ?? "—"} />
          <Row label="Vencimiento" value={doc.expiration_date ?? "—"} />
          <Row label="Próxima revisión" value={doc.next_review_date ?? "—"} />
          <Row label="Creado por" value={doc.created_by ?? "—"} />
          <Row
            label="Actualizado"
            value={
              doc.updated_at
                ? new Date(doc.updated_at).toLocaleDateString("es-ES")
                : "—"
            }
          />
          {isTrash && doc.deleted_at && (
            <Row
              label="En papelera desde"
              value={new Date(doc.deleted_at).toLocaleString("es-ES")}
            />
          )}

          {version?.change_log && (
            <div className="mt-4">
              <p
                className="text-[10px] font-bold uppercase tracking-wider mb-1"
                style={{ color: "var(--text-muted)" }}
              >
                Nota de la versión
              </p>
              <p
                className="text-[11px] rounded p-2"
                style={{
                  backgroundColor: "var(--bg-hover)",
                  color: "var(--text-main)",
                }}
              >
                {version.change_log}
              </p>
            </div>
          )}

          {!isTrash && (
            <div
              className="mt-4"
              style={{
                borderTop: "1px solid var(--border-color)",
                paddingTop: 12,
              }}
            >
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <p
                  className="text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5"
                  style={{ color: "var(--text-muted)" }}
                >
                  <History size={11} /> Versiones ({versions.length})
                </p>
                {versions.length > 0 && (
                  <button
                    onClick={onHistory}
                    className="text-[10px] font-semibold cursor-pointer hover:underline"
                    style={{ color: C.accent }}
                  >
                    Ver historial
                  </button>
                )}
              </div>
              {versionsLoading ? (
                <p
                  className="text-[10px]"
                  style={{ color: "var(--text-muted)" }}
                >
                  Cargando…
                </p>
              ) : versions.length === 0 ? (
                <p
                  className="text-[10px]"
                  style={{ color: "var(--text-muted)" }}
                >
                  Sin versiones registradas.
                </p>
              ) : (
                <div className="space-y-1 max-h-32 overflow-y-auto">
                  {[...versions]
                    .reverse()
                    .slice(0, 5)
                    .map((v) => (
                      <div
                        key={v.id}
                        className="rounded px-2 py-1.5"
                        style={{ backgroundColor: "var(--bg-hover)" }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="text-[11px] font-semibold"
                            style={{ color: "var(--text-main)" }}
                          >
                            {v.display_version}
                          </span>
                          <span
                            className="text-[9px]"
                            style={{ color: "var(--text-muted)" }}
                          >
                            {new Date(v.created_at).toLocaleDateString("es-ES")}
                          </span>
                        </div>
                        <p
                          className="text-[10px] truncate"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {v.uploaded_by ?? "—"}
                          {v.change_log ? ` · ${v.change_log}` : ""}
                        </p>
                      </div>
                    ))}
                </div>
              )}
            </div>
          )}

          {canShare && activeLinks.length > 0 && (
            <div
              className="mt-4"
              style={{
                borderTop: "1px solid var(--border-color)",
                paddingTop: 12,
              }}
            >
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <p
                  className="text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5"
                  style={{ color: "var(--text-muted)" }}
                >
                  <Link2 size={11} /> Enlaces activos ({activeLinks.length})
                </p>
                <button
                  onClick={onShare}
                  className="text-[10px] font-semibold cursor-pointer hover:underline"
                  style={{ color: C.accent }}
                >
                  Gestionar
                </button>
              </div>
              <div className="space-y-1">
                {activeLinks.map((link) => (
                  <div
                    key={link.id}
                    className="flex items-center gap-2 rounded px-2 py-1.5"
                    style={{ backgroundColor: "var(--bg-hover)" }}
                  >
                    <div className="min-w-0 flex-1">
                      <p
                        className="text-[10px] truncate"
                        style={{ color: "var(--text-main)" }}
                      >
                        {link.shared_with_name ?? "Sin destinatario"}
                      </p>
                      <p
                        className="text-[9px]"
                        style={{ color: "var(--text-muted)" }}
                      >
                        Vence{" "}
                        {new Date(link.expires_at).toLocaleDateString("es-ES")}{" "}
                        · {link.access_count} accesos
                      </p>
                    </div>
                    {link.url && (
                      <button
                        onClick={() => copyLink(link.url)}
                        title="Copiar enlace"
                        className="p-1 rounded hover-bg cursor-pointer shrink-0"
                        style={{ color: C.accent }}
                      >
                        <Copy size={12} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div
          className="p-4 grid grid-cols-2 gap-2"
          style={{ borderTop: "1px solid var(--border-color)" }}
        >
          {isTrash ? (
            <>
              <PanelButton
                icon={<RotateCcw size={14} />}
                label="Restaurar"
                onClick={onRestore}
              />
              <PanelButton
                icon={<Trash2 size={14} />}
                label="Borrar permanentemente"
                onClick={onPurge}
                danger
              />
            </>
          ) : (
            <>
              <PanelButton
                icon={<Eye size={14} />}
                label="Ver"
                onClick={onView}
              />
              <PanelButton
                icon={<Download size={14} />}
                label="Descargar"
                onClick={onDownload}
              />
              {canShare && (
                <PanelButton
                  icon={<Share2 size={14} />}
                  label="Compartir"
                  onClick={onShare}
                />
              )}
              <PanelButton
                icon={<History size={14} />}
                label="Versiones"
                onClick={onHistory}
              />
              <PanelButton
                icon={<UploadCloud size={14} />}
                label="Nueva versión"
                onClick={onUploadVersion}
              />
              {canSetVisibility && (
                <PanelButton
                  icon={<ShieldCheck size={14} />}
                  label="Permisos"
                  onClick={onPermissions}
                />
              )}
              {canDeleteDocument && (
                <PanelButton
                  icon={<Trash2 size={14} />}
                  label="Eliminar"
                  onClick={onDelete}
                  danger
                />
              )}
            </>
          )}
        </div>
      </motion.aside>
    </motion.div>
  );

  return createPortal(content, document.body);
}

function PanelButton({
  icon,
  label,
  onClick,
  danger = false,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  const color = danger ? C.danger : "var(--text-main)";
  return (
    <button
      onClick={onClick}
      className="h-9 rounded text-[11px] font-semibold flex items-center justify-center gap-1.5 hover-bg cursor-pointer"
      style={{
        border: `1px solid ${danger ? `${C.danger}40` : "var(--border-color)"}`,
        color,
      }}
    >
      {icon} {label}
    </button>
  );
}
