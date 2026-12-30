"use client";

import type { ColumnDef } from "@tanstack/react-table";
import toast from "react-hot-toast";
import {
  File as FileIcon,
  FileSpreadsheet,
  FileText,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { getApiError } from "@/lib/apiErrors";
import { C } from "@/lib/colors";
import type { LibraryDocument } from "@/types/library";
import { DocumentActionsMenu } from "@/components/library/DocumentActionsMenu";
import { SelectCheckbox } from "@/components/library/DriveExplorer";
import { ExpiryPill } from "@/components/library/DriveBits";

function fileIcon(fileType: string | null) {
  if (fileType === "pdf")
    return <FileText size={14} style={{ color: C.danger }} />;
  if (fileType === "xlsx" || fileType === "xls")
    return <FileSpreadsheet size={14} style={{ color: "#10B981" }} />;
  if (fileType === "doc" || fileType === "docx")
    return <FileText size={14} style={{ color: "#2563EB" }} />;
  return <FileIcon size={14} style={{ color: "var(--text-muted)" }} />;
}

interface BuildDriveColumnsParams {
  displayDocuments: LibraryDocument[];
  selectedIds: number[];
  selectAllVisible: (checked: boolean) => void;
  toggleSelection: (id: number) => void;
  now: number;
  perms: {
    canGenerateShareDirectly: boolean;
    canRequestShare: boolean;
    canDeleteDocument: boolean;
    canSetVisibility: boolean;
  };
  confirmIfExpired: (doc: LibraryDocument, action: () => void) => void;
  handleDownload: (doc: LibraryDocument) => void;
  onView: (doc: LibraryDocument) => void;
  onShare: (doc: LibraryDocument) => void;
  onHistory: (doc: LibraryDocument) => void;
  onUploadVersion: (doc: LibraryDocument) => void;
  onDelete: (doc: LibraryDocument) => void;
  onPermissions: (doc: LibraryDocument) => void;
}

export function buildDriveColumns({
  displayDocuments,
  selectedIds,
  selectAllVisible,
  toggleSelection,
  now,
  perms,
  confirmIfExpired,
  handleDownload,
  onView,
  onShare,
  onHistory,
  onUploadVersion,
  onDelete,
  onPermissions,
}: BuildDriveColumnsParams): ColumnDef<LibraryDocument>[] {
  return [
    {
      id: "select",
      header: () => (
        <SelectCheckbox
          checked={
            displayDocuments.length > 0 &&
            displayDocuments.every((d) => selectedIds.includes(d.id))
          }
          onChange={selectAllVisible}
          label="Seleccionar todos los documentos"
        />
      ),
      enableSorting: false,
      size: 36,
      cell: ({ row }) => (
        <SelectCheckbox
          checked={selectedIds.includes(row.original.id)}
          onChange={() => toggleSelection(row.original.id)}
          label={`Seleccionar ${row.original.title}`}
        />
      ),
    },
    {
      id: "title",
      header: "Documento",
      accessorFn: (row) => row.title,
      cell: ({ row }) => (
        <div className="flex items-center gap-2 min-w-0">
          {fileIcon(row.original.file_type)}
          <div className="min-w-0">
            <p
              className="font-medium text-[15px] truncate"
              style={{ color: "var(--text-main)" }}
            >
              {row.original.title}
            </p>
            <p
              className="text-xs truncate"
              style={{ color: "var(--text-muted)" }}
            >
              {row.original.document_code && (
                <span
                  className="font-mono font-semibold mr-1.5"
                  style={{ color: C.accent }}
                >
                  {row.original.document_code}
                </span>
              )}
              {row.original.folder_breadcrumb || "Raíz"}
            </p>
          </div>
        </div>
      ),
    },
    {
      accessorKey: "category",
      id: "category",
      header: "Categoría",
      accessorFn: (row) => row.category?.name ?? "—",
      enableColumnFilter: true,
      cell: ({ getValue }) => (
        <span
          className="text-xs px-2 py-0.5 rounded font-medium text-center"
          style={{
            backgroundColor: "var(--bg-hover)",
            color: "var(--text-muted)",
          }}
        >
          {getValue<string>()}
        </span>
      ),
    },
    {
      id: "size",
      header: "Tamaño",
      enableColumnFilter: false,
      cell: ({ row }) => (
        <span className="text-xs" style={{ color: "var(--text-muted)" }}>
          {row.original.file_size
            ? `${(row.original.file_size / 1024 / 1024).toFixed(1)} MB`
            : "—"}
        </span>
      ),
    },
    {
      id: "version",
      header: "Versión",
      enableColumnFilter: false,
      cell: ({ row }) => {
        const v = row.original.latest_version;
        if (!v) return <span style={{ color: "var(--text-muted)" }}>—</span>;
        return (
          <span
            className="font-mono text-sm"
            style={{ color: "var(--text-main)" }}
          >
            {v.version_number}
            {v.version_label && v.version_label !== v.version_number && (
              <span
                className="block text-xs font-sans"
                style={{ color: "var(--text-muted)" }}
              >
                {v.version_label}
              </span>
            )}
          </span>
        );
      },
    },
    {
      id: "status",
      header: "Vigencia",
      enableColumnFilter: false,
      cell: ({ row }) => {
        const doc = row.original;
        const reviewDue =
          !!doc.next_review_date &&
          new Date(doc.next_review_date).getTime() <= now &&
          doc.current_status !== "vencido";
        return (
          <div className="flex flex-col gap-1 items-start">
            <ExpiryPill
              status={doc.current_status}
              expirationDate={doc.expiration_date}
              now={now}
            />
            {reviewDue && (
              <span
                className="inline-flex max-w-full items-center rounded px-2 py-0.5"
                style={{
                  backgroundColor: "#8B5CF615",
                  color: "#8B5CF6",
                  border: "1px solid #8B5CF630",
                }}
              >
                <span className="truncate text-xs font-bold uppercase tracking-wide">
                  REVISIÓN PENDIENTE
                </span>
              </span>
            )}
          </div>
        );
      },
    },
    {
      id: "updated_at",
      header: "Actualizado",
      enableColumnFilter: false,
      cell: ({ row }) => (
        <span className="text-sm" style={{ color: "var(--text-muted)" }}>
          {new Date(row.original.updated_at).toLocaleDateString("es-ES")}
        </span>
      ),
    },
    {
      id: "actions",
      header: "",
      enableSorting: false,
      enableColumnFilter: false,
      size: 48,
      cell: ({ row }) => (
        <div className="flex justify-end">
          <DocumentActionsMenu
            canShare={
              (perms.canGenerateShareDirectly || perms.canRequestShare) &&
              row.original.current_status !== "vencido"
            }
            canDeleteDocument={perms.canDeleteDocument}
            canSetVisibility={perms.canSetVisibility}
            onView={() =>
              confirmIfExpired(row.original, () => onView(row.original))
            }
            onDownload={() =>
              confirmIfExpired(row.original, () =>
                handleDownload(row.original),
              )
            }
            onShare={() => onShare(row.original)}
            onHistory={() => onHistory(row.original)}
            onUploadVersion={() => onUploadVersion(row.original)}
            onDelete={() => onDelete(row.original)}
            onPermissions={() => onPermissions(row.original)}
          />
        </div>
      ),
    },
  ];
}

interface BuildTrashColumnsParams {
  displayDocuments: LibraryDocument[];
  selectedIds: number[];
  selectAllVisible: (checked: boolean) => void;
  toggleSelection: (id: number) => void;
  onRestore: (id: number) => Promise<unknown>;
  onPurge: (id: number) => Promise<unknown>;
}

export function buildTrashColumns({
  displayDocuments,
  selectedIds,
  selectAllVisible,
  toggleSelection,
  onRestore,
  onPurge,
}: BuildTrashColumnsParams): ColumnDef<LibraryDocument>[] {
  return [
    {
      id: "select",
      header: () => (
        <SelectCheckbox
          checked={
            displayDocuments.length > 0 &&
            displayDocuments.every((d) => selectedIds.includes(d.id))
          }
          onChange={selectAllVisible}
          label="Seleccionar todos los documentos"
        />
      ),
      enableSorting: false,
      size: 36,
      cell: ({ row }) => (
        <SelectCheckbox
          checked={selectedIds.includes(row.original.id)}
          onChange={() => toggleSelection(row.original.id)}
          label={`Seleccionar ${row.original.title}`}
        />
      ),
    },
    {
      id: "title",
      header: "Documento",
      accessorFn: (row) => row.title,
      cell: ({ row }) => (
        <div className="flex items-center gap-2 min-w-0">
          {fileIcon(row.original.file_type)}
          <div className="min-w-0">
            <p
              className="font-medium text-[15px] truncate"
              style={{ color: "var(--text-main)" }}
            >
              {row.original.title}
            </p>
            <p className="font-mono text-xs" style={{ color: C.accent }}>
              {row.original.document_code ?? "—"}
            </p>
          </div>
        </div>
      ),
    },
    {
      id: "deleted_at",
      header: "En papelera desde",
      cell: ({ row }) => (
        <span className="text-xs" style={{ color: "var(--text-muted)" }}>
          {row.original.deleted_at
            ? new Date(row.original.deleted_at).toLocaleString("es-ES")
            : "—"}
        </span>
      ),
    },
    {
      id: "actions",
      header: "",
      enableSorting: false,
      size: 96,
      cell: ({ row }) => (
        <div className="flex justify-end gap-1">
          <button
            onClick={() =>
              toast.promise(onRestore(row.original.id), {
                loading: "Restaurando…",
                success: "Restaurado",
                error: (e) => getApiError(e),
              })
            }
            title="Restaurar"
            className="h-7 px-2 rounded text-[11px] flex items-center gap-1 cursor-pointer"
            style={{
              border: "1px solid var(--border-color)",
              color: C.success,
            }}
          >
            <RotateCcw size={13} /> Restaurar
          </button>
          <button
            onClick={() =>
              toast.promise(onPurge(row.original.id), {
                loading: "Purgando…",
                success: "Eliminado definitivamente",
                error: (e) => getApiError(e),
              })
            }
            title="Borrar permanentemente"
            className="h-7 px-2 rounded text-[11px] flex items-center gap-1 cursor-pointer"
            style={{ border: `1px solid ${C.danger}40`, color: C.danger }}
          >
            <Trash2 size={13} /> Borrar
          </button>
        </div>
      ),
    },
  ];
}
