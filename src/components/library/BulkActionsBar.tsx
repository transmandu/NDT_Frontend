"use client";

import { useState } from "react";
import { FolderInput, RotateCcw, Trash2, X } from "lucide-react";
import type { LibraryFolderNode } from "@/types/library";
import { C } from "@/lib/colors";

function flatten(
  folders: LibraryFolderNode[],
  depth = 0,
): { id: number; label: string }[] {
  return folders.flatMap((folder) => [
    { id: folder.id, label: `${"· ".repeat(depth)}${folder.name}` },
    ...flatten(folder.children, depth + 1),
  ]);
}

export function BulkActionsBar({
  count,
  folders,
  isTrash,
  canMove,
  canDelete,
  pending,
  onClear,
  onMove,
  onTrash,
  onRestore,
  onPurge,
}: {
  count: number;
  folders: LibraryFolderNode[];
  isTrash: boolean;
  canMove: boolean;
  canDelete: boolean;
  pending: boolean;
  onClear: () => void;
  onMove: (folderId: number | null) => void;
  onTrash: () => void;
  onRestore: () => void;
  onPurge: () => void;
}) {
  const [destination, setDestination] = useState("");
  const options = flatten(folders);
  const buttonStyle = { border: "1px solid var(--border-color)" };

  return (
    <div
      className="flex flex-wrap items-center gap-2 rounded-md p-2"
      style={{
        backgroundColor: `${C.accent}10`,
        border: `1px solid ${C.accent}40`,
      }}
    >
      <span
        className="text-[11px] font-bold mr-1"
        style={{ color: "var(--text-main)" }}
      >
        {count} seleccionado{count === 1 ? "" : "s"}
      </span>

      {!isTrash && canMove && (
        <>
          <select
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
            aria-label="Carpeta destino"
            className="h-7 rounded px-2 text-[11px] input-theme"
            style={buttonStyle}
          >
            <option value="">Raíz</option>
            {options.map((folder) => (
              <option key={folder.id} value={folder.id}>
                {folder.label}
              </option>
            ))}
          </select>
          <button
            disabled={pending}
            onClick={() =>
              onMove(destination === "" ? null : Number(destination))
            }
            className="h-7 px-2 rounded text-[11px] font-semibold flex items-center gap-1.5 hover-bg cursor-pointer disabled:opacity-50"
            style={buttonStyle}
          >
            <FolderInput size={13} /> Mover
          </button>
        </>
      )}

      {canDelete &&
        (isTrash ? (
          <>
            <button
              disabled={pending}
              onClick={onRestore}
              className="h-7 px-2 rounded text-[11px] font-semibold flex items-center gap-1.5 hover-bg cursor-pointer disabled:opacity-50"
              style={{ border: `1px solid ${C.success}50`, color: C.success }}
            >
              <RotateCcw size={13} /> Restaurar
            </button>
            <button
              disabled={pending}
              onClick={onPurge}
              className="h-7 px-2 rounded text-[11px] font-semibold flex items-center gap-1.5 hover-bg cursor-pointer disabled:opacity-50"
              style={{ border: `1px solid ${C.danger}50`, color: C.danger }}
            >
              <Trash2 size={13} /> Borrar
            </button>
          </>
        ) : (
          <button
            disabled={pending}
            onClick={onTrash}
            className="h-7 px-2 rounded text-[11px] font-semibold flex items-center gap-1.5 hover-bg cursor-pointer disabled:opacity-50"
            style={{ border: `1px solid ${C.danger}50`, color: C.danger }}
          >
            <Trash2 size={13} /> Eliminar
          </button>
        ))}

      <button
        onClick={onClear}
        className="h-7 px-2 rounded text-[11px] flex items-center gap-1 hover-bg cursor-pointer ml-auto"
        style={{ color: "var(--text-muted)" }}
      >
        <X size={13} /> Limpiar selección
      </button>
    </div>
  );
}
