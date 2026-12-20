"use client";

import { useState, type DragEvent, type HTMLAttributes } from "react";
import { Folder } from "lucide-react";
import type { DriveFolderItem, LibraryDocument } from "@/types/library";
import { C } from "@/lib/colors";
import { ExpiryPill, FileTypeIcon, formatBytes } from "./DriveBits";

/** Fila de carpetas del nivel actual — tiles tipo drive, también destinos de drag-drop. */
export function DriveFolderStrip({
  folders,
  canDrop,
  onDrop,
  onOpenFolder,
}: {
  folders: DriveFolderItem[];
  canDrop: boolean;
  onDrop: (event: DragEvent, folderId: number) => void;
  onOpenFolder: (folderId: number) => void;
}) {
  if (folders.length === 0) return null;

  return (
    <div>
      <p
        className="text-[10px] font-semibold uppercase tracking-wider mb-1.5"
        style={{ color: "var(--text-muted)" }}
      >
        Carpetas ({folders.length})
      </p>
      <div
        className={`grid gap-3 ${
          folders.length <= 3
            ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4"
            : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6"
        }`}
      >
        {folders.map((folder) => (
          <FolderTile
            key={folder.id}
            folder={folder}
            canDrop={canDrop}
            onDrop={onDrop}
            onOpen={() => onOpenFolder(folder.id)}
          />
        ))}
      </div>
    </div>
  );
}

function FolderTile({
  folder,
  canDrop,
  onDrop,
  onOpen,
}: {
  folder: DriveFolderItem;
  canDrop: boolean;
  onDrop: (event: DragEvent, folderId: number) => void;
  onOpen: () => void;
}) {
  const [dragOver, setDragOver] = useState(false);

  return (
    <button
      onClick={onOpen}
      onDoubleClick={onOpen}
      onDragOver={
        canDrop
          ? (e: DragEvent) => {
              e.preventDefault();
              e.stopPropagation();
              setDragOver(true);
            }
          : undefined
      }
      onDragLeave={canDrop ? () => setDragOver(false) : undefined}
      onDrop={
        canDrop
          ? (e: DragEvent) => {
              e.preventDefault();
              e.stopPropagation();
              setDragOver(false);
              onDrop(e, folder.id);
            }
          : undefined
      }
      className="flex flex-col items-center gap-1.5 rounded-md p-4 text-center transition-colors cursor-pointer"
      style={{
        backgroundColor: dragOver ? `${C.accent}25` : "var(--bg-hover)",
        border: dragOver
          ? `1.5px dashed ${C.accent}`
          : "1px solid var(--border-color)",
      }}
      title={
        folder.visible_to_roles
          ? `Restringida: ${folder.visible_to_roles.join(", ")}`
          : undefined
      }
    >
      <Folder size={34} style={{ color: C.warning }} />
      <span
        className="text-xs font-medium w-full truncate"
        style={{ color: "var(--text-main)" }}
      >
        {folder.name}
      </span>
      {folder.visible_to_roles && (
        <span className="text-[9px]" style={{ color: C.warning }}>
          Restringida
        </span>
      )}
    </button>
  );
}

/** Checkbox que no dispara el clic de la tarjeta/fila que lo contiene. */
export function SelectCheckbox({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}) {
  return (
    <input
      type="checkbox"
      checked={checked}
      aria-label={label}
      title={label}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => {
        e.stopPropagation();
        onChange(e.target.checked);
      }}
      className="w-3.5 h-3.5 shrink-0 cursor-pointer"
      style={{ accentColor: C.accent }}
    />
  );
}

/** Cuadrícula de documentos tipo MEGA. Doble clic abre el visor, clic simple muestra detalles. */
export function DriveGrid({
  documents,
  now,
  selectedIds = [],
  onToggleSelect,
  onSelectAll,
  onSelect,
  onOpen,
  getCardProps,
}: {
  documents: LibraryDocument[];
  now: number;
  selectedIds?: number[];
  onToggleSelect?: (id: number) => void;
  onSelectAll?: (checked: boolean) => void;
  onSelect: (doc: LibraryDocument) => void;
  onOpen: (doc: LibraryDocument) => void;
  getCardProps?: (doc: LibraryDocument) => HTMLAttributes<HTMLDivElement>;
}) {
  if (documents.length === 0) return null;

  return (
    <div>
      <div className="flex items-center gap-2 mb-1.5">
        {onSelectAll && (
          <SelectCheckbox
            checked={
              documents.length > 0 &&
              documents.every((d) => selectedIds.includes(d.id))
            }
            onChange={onSelectAll}
            label="Seleccionar todos los archivos"
          />
        )}
        <p
          className="text-[10px] font-semibold uppercase tracking-wider"
          style={{ color: "var(--text-muted)" }}
        >
          Archivos ({documents.length})
        </p>
      </div>
      <div
        className={`grid gap-3 ${
          documents.length <= 3
            ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4"
            : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6"
        }`}
      >
        {documents.map((doc) => {
          const props = getCardProps?.(doc);
          const isTrashed = doc.is_trashed;
          const isSelected = selectedIds.includes(doc.id);
          return (
            <div
              key={doc.id}
              {...props}
              onClick={() => onSelect(doc)}
              onDoubleClick={() => onOpen(doc)}
              className={`relative rounded-md p-4 flex flex-col gap-3 cursor-pointer transition-colors ${props?.className ?? ""}`}
              style={{
                backgroundColor: isSelected
                  ? `${C.accent}12`
                  : "var(--bg-hover)",
                border: isSelected
                  ? `1.5px solid ${C.accent}`
                  : "1px solid var(--border-color)",
                opacity: isTrashed ? 0.65 : undefined,
                ...props?.style,
              }}
            >
              {onToggleSelect && (
                <div className="absolute top-3 right-3 z-10">
                  <SelectCheckbox
                    checked={isSelected}
                    onChange={() => onToggleSelect(doc.id)}
                    label={`Seleccionar ${doc.title}`}
                  />
                </div>
              )}
              <div
                className="w-full h-24 rounded flex items-center justify-center"
                style={{
                  backgroundColor: "var(--bg-panel)",
                  border: "1px solid var(--border-color)",
                }}
              >
                <FileTypeIcon fileType={doc.file_type} size={40} />
              </div>
              <div className="min-w-0">
                <p
                  className="text-sm font-medium truncate"
                  style={{ color: "var(--text-main)" }}
                  title={doc.title}
                >
                  {doc.title}
                </p>
                <p
                  className="text-[11px] truncate"
                  style={{ color: "var(--text-muted)" }}
                >
                  {formatBytes(doc.file_size)} ·{" "}
                  {doc.latest_version?.display_version ?? "—"}
                </p>
              </div>
              <ExpiryPill
                status={doc.current_status}
                expirationDate={doc.expiration_date}
                now={now}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
