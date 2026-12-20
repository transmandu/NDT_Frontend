"use client";

import { useState, type DragEvent } from "react";
import {
  Clock,
  Folder,
  FolderOpen,
  HardDrive,
  Inbox,
  Pencil,
  Plus,
  Share2,
  Trash2,
  ChevronRight,
} from "lucide-react";
import type { DriveView, LibraryFolderNode } from "@/types/library";
import { C } from "@/lib/colors";

interface DriveSidebarProps {
  view: DriveView;
  onView: (view: DriveView) => void;
  folders: LibraryFolderNode[];
  selectedFolderId: number | null;
  onSelectFolder: (id: number | null) => void;
  canManageFolders: boolean;
  onCreateFolder: (parentId: number | null) => void;
  onRenameFolder: (folder: LibraryFolderNode) => void;
  onDeleteFolder: (folder: LibraryFolderNode) => void;
  canDrop: boolean;
  onDrop: (event: DragEvent, folderId: number | null) => void;
  pendingRequests: number;
  onOpenRequests: () => void;
}

/** Etiqueta y descripción por sección: una sola fuente para sidebar y encabezado. */
export const DRIVE_SECTIONS: {
  key: DriveView;
  label: string;
  description: string;
  icon: typeof HardDrive;
}[] = [
  {
    key: "recent",
    label: "Recientes",
    description: "Los últimos documentos creados o modificados.",
    icon: Clock,
  },
  {
    key: "shared",
    label: "Compartidos",
    description: "Enlaces vigentes compartidos con otras áreas.",
    icon: Share2,
  },
  {
    key: "trash",
    label: "Papelera",
    description:
      "Documentos eliminados que podés restaurar o Borrar permanentemente.",
    icon: Trash2,
  },
];

/** Vista raíz (carpetas/documentos). No se muestra como sección, pero es el estado inicial. */
export const DRIVE_ROOT = {
  key: "all" as const,
  label: "Raíz",
  description: "Documentos y carpetas del laboratorio.",
};

export function DriveSidebar({
  view,
  onView,
  folders,
  selectedFolderId,
  onSelectFolder,
  canManageFolders,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  canDrop,
  onDrop,
  pendingRequests,
  onOpenRequests,
}: DriveSidebarProps) {
  return (
    <aside
      className="panel rounded-md shadow-sm p-3 flex flex-col gap-3 w-full md:w-60 md:shrink-0"
      style={{
        backgroundColor: "var(--bg-panel)",
        border: "1px solid var(--border-color)",
      }}
    >
      <nav className="flex flex-col gap-0.5">
        {DRIVE_SECTIONS.map((item) => {
          const Icon = item.icon;
          const active = view === item.key;
          return (
            <button
              key={item.key}
              onClick={() => onView(item.key)}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-xs text-left transition-colors cursor-pointer"
              style={{
                backgroundColor: active
                  ? "color-mix(in srgb, var(--brand-primary) 15%, transparent)"
                  : "transparent",
                color: active ? "var(--brand-primary)" : "var(--text-main)",
                fontWeight: active ? 700 : 500,
              }}
            >
              <Icon size={15} />
              <span className="flex-1">{item.label}</span>
            </button>
          );
        })}
        <button
          onClick={onOpenRequests}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-xs text-left transition-colors hover-bg cursor-pointer"
          style={{ color: "var(--text-main)" }}
        >
          <Inbox size={15} />
          <span className="flex-1">Solicitudes</span>
          {pendingRequests > 0 && (
            <span
              className="h-4 min-w-4 px-1 rounded-full text-[9px] font-bold text-white flex items-center justify-center"
              style={{ backgroundColor: C.danger }}
            >
              {pendingRequests}
            </span>
          )}
        </button>
      </nav>

      <div className="flex flex-col gap-0.5 min-h-0">
        <div className="flex items-center justify-between px-1 py-1">
          <p
            className="text-[10px] font-semibold uppercase tracking-wider"
            style={{ color: "var(--text-muted)" }}
          >
            Carpetas
          </p>
          {canManageFolders && (
            <button
              title="Nueva carpeta en la raíz"
              onClick={() => onCreateFolder(null)}
              className="p-1 rounded hover-bg cursor-pointer"
              style={{ color: C.accent }}
            >
              <Plus size={13} />
            </button>
          )}
        </div>
        <button
          onClick={() => onSelectFolder(null)}
          className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-xs text-left"
          style={{
            backgroundColor:
              view === "all" && selectedFolderId === null
                ? "color-mix(in srgb, var(--brand-primary) 15%, transparent)"
                : "transparent",
            color:
              view === "all" && selectedFolderId === null
                ? "var(--brand-primary)"
                : "var(--text-main)",
          }}
          onDragOver={
            canDrop
              ? (e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }
              : undefined
          }
          onDrop={
            canDrop
              ? (e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onDrop(e, null);
                }
              : undefined
          }
        >
          <FolderOpen size={13} /> Raíz
        </button>
        <div className="overflow-y-auto max-h-[45vh]">
          {folders.map((node) => (
            <SidebarFolderNode
              key={node.id}
              node={node}
              depth={0}
              view={view}
              selectedFolderId={selectedFolderId}
              onSelectFolder={onSelectFolder}
              canManageFolders={canManageFolders}
              onCreateFolder={onCreateFolder}
              onRenameFolder={onRenameFolder}
              onDeleteFolder={onDeleteFolder}
              canDrop={canDrop}
              onDrop={onDrop}
            />
          ))}
          {folders.length === 0 && (
            <p
              className="text-[10px] px-2 py-3 text-center"
              style={{ color: "var(--text-muted)" }}
            >
              Sin carpetas visibles
            </p>
          )}
        </div>
      </div>
    </aside>
  );
}

function SidebarFolderNode({
  node,
  depth,
  view,
  selectedFolderId,
  onSelectFolder,
  canManageFolders,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  canDrop,
  onDrop,
}: {
  node: LibraryFolderNode;
  depth: number;
  view: DriveView;
  selectedFolderId: number | null;
  onSelectFolder: (id: number | null) => void;
  canManageFolders: boolean;
  onCreateFolder: (parentId: number | null) => void;
  onRenameFolder: (folder: LibraryFolderNode) => void;
  onDeleteFolder: (folder: LibraryFolderNode) => void;
  canDrop: boolean;
  onDrop: (event: DragEvent, folderId: number | null) => void;
}) {
  const [open, setOpen] = useState(true);
  const [dragOver, setDragOver] = useState(false);
  const active = view === "all" && selectedFolderId === node.id;
  const hasChildren = node.children.length > 0;

  return (
    <div>
      <div
        className="group flex items-center gap-1 rounded-md pr-1"
        onDragOver={
          canDrop
            ? (e) => {
                e.preventDefault();
                e.stopPropagation();
                setDragOver(true);
              }
            : undefined
        }
        onDragLeave={canDrop ? () => setDragOver(false) : undefined}
        onDrop={
          canDrop
            ? (e) => {
                e.preventDefault();
                e.stopPropagation();
                setDragOver(false);
                onDrop(e, node.id);
              }
            : undefined
        }
        style={{
          backgroundColor: dragOver
            ? `${C.accent}25`
            : active
              ? "color-mix(in srgb, var(--brand-primary) 15%, transparent)"
              : "transparent",
          border: dragOver
            ? `1.5px dashed ${C.accent}`
            : "1.5px solid transparent",
          paddingLeft: 4 + depth * 12,
        }}
      >
        <button
          onClick={() => setOpen((v) => !v)}
          className="p-0.5 shrink-0 cursor-pointer"
          style={{ visibility: hasChildren ? "visible" : "hidden" }}
        >
          <ChevronRight
            size={11}
            className={`transition-transform ${open ? "rotate-90" : ""}`}
            style={{ color: "var(--text-muted)" }}
          />
        </button>
        <button
          onClick={() => onSelectFolder(node.id)}
          className="flex-1 flex items-center gap-1.5 py-1.5 text-xs text-left min-w-0 cursor-pointer"
          style={{
            color: active ? "var(--brand-primary)" : "var(--text-main)",
            fontWeight: active ? 700 : 500,
          }}
          title={
            node.visible_to_roles
              ? `Restringida: ${node.visible_to_roles.join(", ")}`
              : undefined
          }
        >
          <Folder size={13} className="shrink-0" />
          <span className="truncate">{node.name}</span>
          {node.visible_to_roles && (
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{ backgroundColor: C.warning }}
            />
          )}
        </button>
        {canManageFolders && (
          <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
            <button
              title="Nueva subcarpeta"
              onClick={() => onCreateFolder(node.id)}
              className="p-1 rounded hover-bg cursor-pointer"
              style={{ color: "var(--text-muted)" }}
            >
              <Plus size={13} />
            </button>
            <button
              title="Renombrar / visibilidad"
              onClick={() => onRenameFolder(node)}
              className="p-1 rounded hover-bg cursor-pointer"
              style={{ color: "var(--text-muted)" }}
            >
              <Pencil size={13} />
            </button>
            <button
              title="Eliminar carpeta"
              onClick={() => onDeleteFolder(node)}
              className="p-1 rounded hover-bg cursor-pointer"
              style={{ color: C.danger }}
            >
              <Trash2 size={13} />
            </button>
          </div>
        )}
      </div>
      {open &&
        node.children.map((child) => (
          <SidebarFolderNode
            key={child.id}
            node={child}
            depth={depth + 1}
            view={view}
            selectedFolderId={selectedFolderId}
            onSelectFolder={onSelectFolder}
            canManageFolders={canManageFolders}
            onCreateFolder={onCreateFolder}
            onRenameFolder={onRenameFolder}
            onDeleteFolder={onDeleteFolder}
            canDrop={canDrop}
            onDrop={onDrop}
          />
        ))}
    </div>
  );
}
