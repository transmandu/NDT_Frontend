"use client";

import { useCallback, useMemo, useState, type DragEvent } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import toast from "react-hot-toast";
import {
  BarChart3,
  FolderPlus,
  LayoutGrid,
  List,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  UploadCloud,
  FileText,
  FileSpreadsheet,
  File as FileIcon,
} from "lucide-react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import api from "@/lib/api";
import { getApiError } from "@/lib/apiErrors";
import { C } from "@/lib/colors";
import { DataTable } from "@/components/ui/data-table";
import { useLibraryPermissions } from "@/lib/useLibraryPermissions";
import { useShareRequestNotifications } from "@/lib/useShareRequestNotifications";
import { findFolderNode } from "@/lib/libraryTree";
import { downloadBlob } from "@/lib/downloadHelper";
import type {
  DriveView,
  LibraryCategory,
  LibraryDepartment,
  LibraryDocument,
  LibraryDriveResponse,
  LibraryFolderNode,
} from "@/types/library";

import {
  CreateFolderDialog,
  RenameFolderDialog,
  DeleteFolderDialog,
} from "@/components/library/FolderDialogs";
import { UploadModal } from "@/components/library/UploadModal";
import { UploadVersionDialog } from "@/components/library/UploadVersionDialog";
import { VersionHistoryPanel } from "@/components/library/VersionHistoryPanel";
import { ShareDialog } from "@/components/library/ShareDialog";
import { ShareRequestsPanel } from "@/components/library/ShareRequestsPanel";
import { DashboardModal } from "@/components/library/DashboardModal";
import { SecureFileViewer } from "@/components/library/SecureFileViewer";
import { DocumentActionsMenu } from "@/components/library/DocumentActionsMenu";
import { DocumentPermissionsDialog } from "@/components/library/DocumentPermissionsDialog";
import {
  DRIVE_ROOT,
  DRIVE_SECTIONS,
  DriveSidebar,
} from "@/components/library/DriveSidebar";
import { BulkActionsBar } from "@/components/library/BulkActionsBar";
import { DriveBreadcrumb } from "@/components/library/DriveBreadcrumb";
import {
  DriveFolderStrip,
  DriveGrid,
  SelectCheckbox,
} from "@/components/library/DriveExplorer";
import { DriveDetailsPanel } from "@/components/library/DriveDetailsPanel";
import { ExpiryPill } from "@/components/library/DriveBits";

function dragHasFiles(event: DragEvent): boolean {
  return Array.from(event.dataTransfer.types).includes("Files");
}

function fileIcon(fileType: string | null) {
  if (fileType === "pdf")
    return <FileText size={14} style={{ color: C.danger }} />;
  if (fileType === "xlsx" || fileType === "xls")
    return <FileSpreadsheet size={14} style={{ color: "#10B981" }} />;
  if (fileType === "doc" || fileType === "docx")
    return <FileText size={14} style={{ color: "#2563EB" }} />;
  return <FileIcon size={14} style={{ color: "var(--text-muted)" }} />;
}

export default function LibraryPage() {
  const qc = useQueryClient();
  const perms = useLibraryPermissions();
  const { requests: shareRequests, pendingCount } =
    useShareRequestNotifications();

  const [view, setView] = useState<DriveView>("all");
  const [selectedFolderId, setSelectedFolderId] = useState<number | null>(null);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [search, setSearch] = useState("");
  const [detailsDoc, setDetailsDoc] = useState<LibraryDocument | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadSeedFiles, setUploadSeedFiles] = useState<File[]>([]);
  const [uploadTargetFolderId, setUploadTargetFolderId] = useState<
    number | null
  >(null);
  const [isFileDragOver, setIsFileDragOver] = useState(false);
  const [dashboardOpen, setDashboardOpen] = useState(false);
  const [requestsOpen, setRequestsOpen] = useState(false);

  const [createFolderParentId, setCreateFolderParentId] = useState<
    number | null | undefined
  >(undefined);
  const [renameFolder, setRenameFolder] = useState<LibraryFolderNode | null>(
    null,
  );
  const [deleteFolder, setDeleteFolder] = useState<LibraryFolderNode | null>(
    null,
  );
  const [folderActionError, setFolderActionError] = useState<string | null>(
    null,
  );

  const [shareTarget, setShareTarget] = useState<LibraryDocument | null>(null);
  const [historyTarget, setHistoryTarget] = useState<LibraryDocument | null>(
    null,
  );
  const [uploadVersionTarget, setUploadVersionTarget] =
    useState<LibraryDocument | null>(null);
  const [permissionsTarget, setPermissionsTarget] =
    useState<LibraryDocument | null>(null);
  const [deleteDocTarget, setDeleteDocTarget] =
    useState<LibraryDocument | null>(null);
  const [viewerTarget, setViewerTarget] = useState<LibraryDocument | null>(
    null,
  );

  //Árbol completo de carpetas + documentos para el dashboard y los modales.
  const { data: libraryData } = useQuery<{
    total: number;
    data: LibraryDocument[];
    folders: LibraryFolderNode[];
  }>({
    queryKey: ["libraryDocuments"],
    queryFn: () => api.get("/library/documents").then((r) => r.data),
  });
  const folders = useMemo(() => libraryData?.folders ?? [], [libraryData]);
  const allDocuments = useMemo(() => libraryData?.data ?? [], [libraryData]);

  const effectiveParentId = view === "all" ? selectedFolderId : null;
  const { data: driveData, isLoading } = useQuery<LibraryDriveResponse>({
    queryKey: ["libraryDrive", view, effectiveParentId, search],
    queryFn: () =>
      api
        .get("/library/drive", {
          params: {
            view,
            parent_id: effectiveParentId,
            search: search || undefined,
          },
        })
        .then((r) => r.data),
  });
  const displayDocuments = useMemo(
    () => driveData?.documents ?? [],
    [driveData],
  );
  const levelFolders = useMemo(() => driveData?.folders ?? [], [driveData]);
  const breadcrumb = useMemo(() => driveData?.breadcrumb ?? [], [driveData]);

  const { data: categories = [] } = useQuery<LibraryCategory[]>({
    queryKey: ["libraryCategories"],
    queryFn: () =>
      api.get("/library/categories-list").then((r) => r.data.categories || []),
  });

  const { data: departments = [] } = useQuery<LibraryDepartment[]>({
    queryKey: ["libraryDepartments"],
    queryFn: () =>
      api
        .get("/library/departments-list")
        .then((r) => r.data.departments || []),
  });

  const [now] = useState(() => Date.now());

  const invalidateLibrary = () => {
    qc.invalidateQueries({ queryKey: ["libraryDocuments"] });
    qc.invalidateQueries({ queryKey: ["libraryDrive"] });
  };

  /* ── Navegación ── */
  const handleView = (next: DriveView) => {
    setView(next);
    setSelectedFolderId(null);
    setDetailsDoc(null);
    setSelectedIds([]);
  };
  const openFolder = (id: number | null) => {
    setView("all");
    setSelectedFolderId(id);
    setDetailsDoc(null);
    setSelectedIds([]);
  };

  const toggleSelection = useCallback((id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }, []);

  const selectAllVisible = useCallback(
    (checked: boolean) => {
      setSelectedIds(checked ? displayDocuments.map((d) => d.id) : []);
    },
    [displayDocuments],
  );

  const openUploader = (
    folderId: number | null = selectedFolderId,
    files: File[] = [],
  ) => {
    if (!perms.canUpload) return;
    setUploadTargetFolderId(folderId);
    setUploadSeedFiles(files);
    setUploadOpen(true);
  };

  /* ── Carpetas ── */
  const createFolderMut = useMutation({
    mutationFn: (payload: {
      name: string;
      parent_id: number | null;
      visible_to_roles: string[] | null;
    }) =>
      api
        .post<{ folder: { id: number } }>("/library/folders", payload)
        .then((r) => r.data.folder),
    onSuccess: (folder) => {
      invalidateLibrary();
      toast.success("Carpeta creada");
      setCreateFolderParentId(undefined);
      setFolderActionError(null);
      openFolder(folder.id);
    },
    onError: (err) => setFolderActionError(getApiError(err)),
  });

  const renameFolderMut = useMutation({
    mutationFn: (payload: {
      id: number;
      name: string;
      visible_to_roles: string[] | null;
    }) =>
      api.patch(`/library/folders/${payload.id}`, {
        name: payload.name,
        visible_to_roles: payload.visible_to_roles,
      }),
    onSuccess: () => {
      invalidateLibrary();
      toast.success("Carpeta actualizada");
      setRenameFolder(null);
      setFolderActionError(null);
    },
    onError: (err) => setFolderActionError(getApiError(err)),
  });

  const deleteFolderMut = useMutation({
    mutationFn: (id: number) => api.delete(`/library/folders/${id}`),
    onSuccess: () => {
      invalidateLibrary();
      toast.success("Carpeta eliminada");
      if (deleteFolder && selectedFolderId === deleteFolder.id)
        setSelectedFolderId(null);
      setDeleteFolder(null);
      setFolderActionError(null);
    },
    onError: (err) => setFolderActionError(getApiError(err)),
  });

  /* ── Documentos ── */
  const deleteDocMut = useMutation({
    mutationFn: (id: number) => api.delete(`/library/documents/${id}`),
    onSuccess: () => {
      invalidateLibrary();
      toast.success("Documento eliminado");
      setDeleteDocTarget(null);
      setDetailsDoc(null);
    },
    onError: (err) => toast.error(getApiError(err)),
  });

  const restoreMut = useMutation({
    mutationFn: (id: number) => api.post(`/library/documents/${id}/restore`),
    onSuccess: () => {
      invalidateLibrary();
      toast.success("Documento restaurado");
      setDetailsDoc(null);
    },
    onError: (err) => toast.error(getApiError(err)),
  });

  const purgeMut = useMutation({
    mutationFn: (id: number) => api.delete(`/library/documents/${id}/purge`),
    onSuccess: () => {
      invalidateLibrary();
      toast.success("Documento eliminado definitivamente");
      setDetailsDoc(null);
    },
    onError: (err) => toast.error(getApiError(err)),
  });

  type BulkAction = "move" | "trash" | "restore" | "purge";
  const bulkMut = useMutation({
    mutationFn: ({
      action,
      ids,
      folderId,
    }: {
      action: BulkAction;
      ids: number[];
      folderId?: number | null;
    }) =>
      api
        .post("/library/documents/bulk", {
          action,
          ids,
          // `null` es la raíz: hay que enviar la clave aunque sea nula.
          ...(action === "move" ? { folder_id: folderId ?? null } : {}),
        })
        .then((r) => r.data as { affected: number; skipped: number }),
    onSuccess: (result, vars) => {
      invalidateLibrary();
      setSelectedIds([]);
      setDetailsDoc(null);
      const messages: Record<BulkAction, string> = {
        move: `${result.affected} documento(s) movidos`,
        trash: `${result.affected} documento(s) eliminados`,
        restore: `${result.affected} documento(s) restaurados`,
        purge: `${result.affected} documento(s) purgados`,
      };
      toast.success(
        result.skipped > 0
          ? `${messages[vars.action]} · ${result.skipped} sin cambios`
          : messages[vars.action],
      );
      if (vars.action === "move") openFolder(vars.folderId ?? null);
    },
    onError: (err) => toast.error(getApiError(err)),
  });

  const [draggingDocId, setDraggingDocId] = useState<number | null>(null);

  const moveMut = useMutation({
    mutationFn: ({ id, folderId }: { id: number; folderId: number | null }) =>
      api.patch(`/library/documents/${id}/move`, { folder_id: folderId }),
    onSuccess: (_res, { folderId }) => {
      invalidateLibrary();
      openFolder(folderId);
    },
    onError: () => {}, // el error real lo muestra toast.promise más abajo
  });

  const handleDropDocument = (documentId: number, folderId: number | null) => {
    toast.promise(moveMut.mutateAsync({ id: documentId, folderId }), {
      loading: "Moviendo documento…",
      success: "Documento movido",
      error: (err) => getApiError(err),
    });
  };

  // Un mismo drop puede traer archivos del sistema (subir) o un documento
  // nuestro (mover). Los archivos ganan: son los que el usuario acaba de traer.
  const handleFolderDrop = (event: DragEvent, folderId: number | null) => {
    const dropped = Array.from(event.dataTransfer.files ?? []);
    if (dropped.length > 0) {
      if (!perms.canUpload) {
        toast.error("No tenés permisos para subir documentos.");
        return;
      }
      openUploader(folderId, dropped);
      return;
    }

    if (!perms.canManageFolders) return;
    const documentId = Number(event.dataTransfer.getData("text/plain"));
    if (documentId) handleDropDocument(documentId, folderId);
  };

  const handleExplorerDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!perms.canUpload || view === "trash" || !dragHasFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setIsFileDragOver(true);
  };

  const handleExplorerDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null))
      return;
    setIsFileDragOver(false);
  };

  const handleExplorerDrop = (event: DragEvent<HTMLDivElement>) => {
    if (!dragHasFiles(event)) return;
    event.preventDefault();
    setIsFileDragOver(false);
    const dropped = Array.from(event.dataTransfer.files ?? []);
    if (dropped.length) {
      openUploader(view === "all" ? selectedFolderId : null, dropped);
    }
  };

  const getRowProps =
    perms.canManageFolders && view !== "trash"
      ? (doc: LibraryDocument) => ({
          draggable: true,
          onDragStart: (e: DragEvent<HTMLTableRowElement>) => {
            e.dataTransfer.setData("text/plain", String(doc.id));
            e.dataTransfer.effectAllowed = "move";
            setDraggingDocId(doc.id);
          },
          onDragEnd: () => setDraggingDocId(null),
          className: draggingDocId === doc.id ? "opacity-40" : undefined,
        })
      : undefined;

  const getCardProps =
    perms.canManageFolders && view !== "trash"
      ? (doc: LibraryDocument) => ({
          draggable: true,
          onDragStart: (e: DragEvent<HTMLDivElement>) => {
            e.dataTransfer.setData("text/plain", String(doc.id));
            e.dataTransfer.effectAllowed = "move";
            setDraggingDocId(doc.id);
          },
          onDragEnd: () => setDraggingDocId(null),
          className: draggingDocId === doc.id ? "opacity-40" : undefined,
        })
      : undefined;

  const handleDownload = async (doc: LibraryDocument) => {
    try {
      const res = await api.get(`/library/documents/${doc.id}/download`, {
        responseType: "blob",
      });
      const ext = doc.latest_version?.file_type ?? "pdf";
      downloadBlob(res.data, `${doc.title}.${ext}`);
    } catch {
      toast.error("No se pudo descargar el documento.");
    }
  };

  // ISO 17025 §8.3.2 — no bloquea la consulta interna de un documento vencido
  // (sigue siendo un uso legítimo, p. ej. auditorías), pero exige una
  // confirmación explícita en vez de dejarlo pasar como si nada.
  const confirmIfExpired = (doc: LibraryDocument, action: () => void) => {
    if (doc.current_status === "vencido") {
      const proceed = window.confirm(
        `Este documento está vencido${doc.expiration_date ? ` desde el ${doc.expiration_date}` : ""}. ¿Deseas continuar de todas formas?`,
      );
      if (!proceed) return;
    }
    action();
  };

  const openDetailsAction = (
    setter: (doc: LibraryDocument | null) => void,
    doc: LibraryDocument,
  ) => {
    setter(doc);
    setDetailsDoc(null);
  };

  const columns: ColumnDef<LibraryDocument>[] = useMemo(
    () => [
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
                confirmIfExpired(row.original, () =>
                  openDetailsAction(setViewerTarget, row.original),
                )
              }
              onDownload={() =>
                confirmIfExpired(row.original, () =>
                  handleDownload(row.original),
                )
              }
              onShare={() => openDetailsAction(setShareTarget, row.original)}
              onHistory={() =>
                openDetailsAction(setHistoryTarget, row.original)
              }
              onUploadVersion={() =>
                openDetailsAction(setUploadVersionTarget, row.original)
              }
              onDelete={() =>
                openDetailsAction(setDeleteDocTarget, row.original)
              }
              onPermissions={() =>
                openDetailsAction(setPermissionsTarget, row.original)
              }
            />
          </div>
        ),
      },
    ],
    [
      perms.canDeleteDocument,
      perms.canSetVisibility,
      perms.canGenerateShareDirectly,
      perms.canRequestShare,
      now,
      displayDocuments,
      selectedIds,
      selectAllVisible,
      toggleSelection,
    ],
  );

  const trashColumns: ColumnDef<LibraryDocument>[] = useMemo(
    () => [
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
                toast.promise(restoreMut.mutateAsync(row.original.id), {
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
                toast.promise(purgeMut.mutateAsync(row.original.id), {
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
    ],
    [
      restoreMut,
      purgeMut,
      displayDocuments,
      selectedIds,
      selectAllVisible,
      toggleSelection,
    ],
  );

  const section = DRIVE_SECTIONS.find((item) => item.key === view);
  const folderName =
    view === "all" && selectedFolderId !== null
      ? (findFolderNode(folders, selectedFolderId)?.name ?? null)
      : null;
  const title = folderName ?? section?.label ?? DRIVE_ROOT.label;
  const description = folderName
    ? "Documentos y subcarpetas de esta carpeta."
    : (section?.description ?? DRIVE_ROOT.description);

  const dropTargetLabel =
    view === "all" && selectedFolderId !== null
      ? (findFolderNode(folders, selectedFolderId)?.name ?? "esta carpeta")
      : "en la raíz";

  return (
    <div className="space-y-3 w-full animate-fadeIn">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1
            className="text-md font-bold"
            style={{ color: "var(--text-main)" }}
          >
            {title}
          </h1>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            {description}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setDashboardOpen(true)}
            className="h-8 px-3 text-sm rounded font-semibold flex items-center gap-1.5 hover-bg transition-colors cursor-pointer"
            style={{
              border: "1px solid var(--border-color)",
              color: "var(--text-main)",
            }}
          >
            <BarChart3 size={13} /> Dashboard
          </button>
          {perms.canManageFolders && view === "all" && (
            <button
              onClick={() => setCreateFolderParentId(selectedFolderId)}
              className="h-8 px-3 text-sm rounded font-semibold flex items-center gap-1.5 hover-bg transition-colors cursor-pointer"
              style={{
                border: "1px solid var(--border-color)",
                color: "var(--text-main)",
              }}
            >
              <FolderPlus size={16} /> Nueva carpeta
            </button>
          )}
          {perms.canUpload && view !== "trash" && (
            <button
              onClick={() => openUploader(selectedFolderId)}
              className="h-8 px-3 text-sm rounded font-semibold flex items-center justify-center gap-1.5 shadow-sm transition-all active:scale-95 hover:opacity-90 cursor-pointer"
              style={{ backgroundColor: C.accent, color: "#fff" }}
            >
              <Plus size={16} /> Subir documento
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-start">
        <DriveSidebar
          view={view}
          onView={handleView}
          folders={folders}
          selectedFolderId={selectedFolderId}
          onSelectFolder={openFolder}
          canManageFolders={perms.canManageFolders}
          onCreateFolder={setCreateFolderParentId}
          onRenameFolder={setRenameFolder}
          onDeleteFolder={setDeleteFolder}
          canDrop={
            (perms.canManageFolders || perms.canUpload) && view !== "trash"
          }
          onDrop={handleFolderDrop}
          pendingRequests={pendingCount}
          onOpenRequests={() => setRequestsOpen(true)}
        />

        <div
          className="flex-1 min-w-0 space-y-3 relative"
          onDragOver={handleExplorerDragOver}
          onDragLeave={handleExplorerDragLeave}
          onDrop={handleExplorerDrop}
        >
          {isFileDragOver && (
            <div
              className="absolute inset-0 z-20 flex items-center justify-center rounded-md pointer-events-none"
              style={{
                backgroundColor: "rgba(99,102,241,0.12)",
                border: `2px dashed ${C.accent}`,
              }}
            >
              <div
                className="flex flex-col items-center gap-1 rounded-lg px-6 py-4"
                style={{ backgroundColor: "var(--bg-panel)", color: C.accent }}
              >
                <UploadCloud size={28} />
                <span className="text-xs font-bold">
                  Suelta para subir {dropTargetLabel}
                </span>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <DriveBreadcrumb
              view={view}
              items={breadcrumb}
              onNavigateRoot={() => openFolder(null)}
              onNavigate={openFolder}
            />
            <div className="flex items-center gap-2">
              {viewMode === "grid" && (
                <div
                  className="flex items-center rounded px-2 py-1.5 w-full sm:w-56 input-theme shadow-sm"
                  style={{ border: "1.5px solid var(--border-color)" }}
                >
                  <Search
                    size={14}
                    className="mr-1.5 shrink-0"
                    style={{ color: "var(--text-muted)" }}
                  />
                  <input
                    type="text"
                    placeholder="Buscar en esta vista…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="bg-transparent border-none outline-none text-xs w-full"
                    style={{ color: "var(--text-main)" }}
                  />
                </div>
              )}
              <div
                className="flex items-center rounded overflow-hidden"
                style={{ border: "1px solid var(--border-color)" }}
              >
                <button
                  onClick={() => setViewMode("grid")}
                  title="Vista cuadrícula"
                  className="h-8 px-2.5 flex items-center justify-center cursor-pointer"
                  style={{
                    backgroundColor:
                      viewMode === "grid" ? `${C.accent}20` : "transparent",
                    color: viewMode === "grid" ? C.accent : "var(--text-muted)",
                  }}
                >
                  <LayoutGrid size={15} />
                </button>
                <button
                  onClick={() => setViewMode("list")}
                  title="Vista lista"
                  className="h-8 px-2.5 flex items-center justify-center cursor-pointer"
                  style={{
                    backgroundColor:
                      viewMode === "list" ? `${C.accent}20` : "transparent",
                    color: viewMode === "list" ? C.accent : "var(--text-muted)",
                  }}
                >
                  <List size={15} />
                </button>
              </div>
            </div>
          </div>

          {isLoading ? (
            <div
              className="panel rounded-md shadow-sm p-8 text-center text-[11px]"
              style={{ color: "var(--text-muted)" }}
            >
              <Loader2
                size={20}
                className="animate-spin mx-auto mb-2"
                style={{ color: C.accent }}
              />
              Cargando…
            </div>
          ) : displayDocuments.length === 0 && levelFolders.length === 0 ? (
            <div
              className="panel rounded-md shadow-sm p-10 text-center text-[11px]"
              style={{ color: "var(--text-muted)" }}
            >
              {view === "trash"
                ? "La papelera está vacía."
                : search
                  ? "Sin resultados para esta búsqueda."
                  : "Esta carpeta está vacía."}
              {perms.canUpload && view !== "trash" && (
                <p className="mt-2 text-[10px]">
                  Arrastrá archivos acá para subirlos.
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {view === "all" && (
                <DriveFolderStrip
                  folders={levelFolders}
                  canDrop={perms.canManageFolders || perms.canUpload}
                  onDrop={handleFolderDrop}
                  onOpenFolder={openFolder}
                />
              )}
              {selectedIds.length > 0 && (
                <BulkActionsBar
                  count={selectedIds.length}
                  folders={folders}
                  isTrash={view === "trash"}
                  canMove={perms.canManageFolders}
                  canDelete={perms.canDeleteDocument}
                  pending={bulkMut.isPending}
                  onClear={() => setSelectedIds([])}
                  onMove={(folderId) =>
                    bulkMut.mutate({
                      action: "move",
                      ids: selectedIds,
                      folderId,
                    })
                  }
                  onTrash={() =>
                    bulkMut.mutate({ action: "trash", ids: selectedIds })
                  }
                  onRestore={() =>
                    bulkMut.mutate({ action: "restore", ids: selectedIds })
                  }
                  onPurge={() =>
                    bulkMut.mutate({ action: "purge", ids: selectedIds })
                  }
                />
              )}
              {viewMode === "grid" && view !== "trash" ? (
                <DriveGrid
                  documents={displayDocuments}
                  now={now}
                  selectedIds={selectedIds}
                  onToggleSelect={toggleSelection}
                  onSelectAll={selectAllVisible}
                  onSelect={setDetailsDoc}
                  onOpen={(doc) =>
                    confirmIfExpired(doc, () =>
                      openDetailsAction(setViewerTarget, doc),
                    )
                  }
                  getCardProps={getCardProps}
                />
              ) : (
                <DataTable
                  columns={view === "trash" ? trashColumns : columns}
                  data={displayDocuments}
                  searchPlaceholder={
                    view === "trash"
                      ? "Buscar en papelera…"
                      : "Buscar por título o categoría…"
                  }
                  getRowProps={getRowProps}
                />
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── Carpetas ── */}
      {createFolderParentId !== undefined && (
        <CreateFolderDialog
          parentName={
            createFolderParentId === null
              ? "Raíz"
              : (findFolderNode(folders, createFolderParentId)?.name ?? "Raíz")
          }
          canSetVisibility={perms.canSetVisibility}
          submitting={createFolderMut.isPending}
          error={folderActionError}
          onSubmit={(name, roles) =>
            createFolderMut.mutate({
              name,
              parent_id: createFolderParentId,
              visible_to_roles: roles,
            })
          }
          onClose={() => {
            setCreateFolderParentId(undefined);
            setFolderActionError(null);
          }}
        />
      )}
      {renameFolder && (
        <RenameFolderDialog
          folder={renameFolder}
          canSetVisibility={perms.canSetVisibility}
          submitting={renameFolderMut.isPending}
          error={folderActionError}
          onSubmit={(name, roles) =>
            renameFolderMut.mutate({
              id: renameFolder.id,
              name,
              visible_to_roles: roles,
            })
          }
          onClose={() => {
            setRenameFolder(null);
            setFolderActionError(null);
          }}
        />
      )}
      {deleteFolder && (
        <DeleteFolderDialog
          folder={deleteFolder}
          submitting={deleteFolderMut.isPending}
          error={folderActionError}
          onConfirm={() => deleteFolderMut.mutate(deleteFolder.id)}
          onClose={() => {
            setDeleteFolder(null);
            setFolderActionError(null);
          }}
        />
      )}

      {/* ── Documentos ── */}
      {uploadOpen && (
        <UploadModal
          categories={categories}
          departments={departments}
          folders={folders}
          defaultFolderId={uploadTargetFolderId}
          initialFiles={uploadSeedFiles}
          canSetVisibility={perms.canSetVisibility}
          onClose={() => setUploadOpen(false)}
        />
      )}
      {shareTarget && (
        <ShareDialog
          doc={shareTarget}
          canGenerateDirectly={perms.canGenerateShareDirectly}
          canRequestShare={perms.canRequestShare}
          onClose={() => setShareTarget(null)}
        />
      )}
      {historyTarget && (
        <VersionHistoryPanel
          doc={historyTarget}
          canDeleteVersion={perms.canDeleteVersion}
          onUploadNewVersion={() => {
            setUploadVersionTarget(historyTarget);
            setHistoryTarget(null);
          }}
          onClose={() => setHistoryTarget(null)}
        />
      )}
      {uploadVersionTarget && (
        <UploadVersionDialog
          doc={uploadVersionTarget}
          onClose={() => setUploadVersionTarget(null)}
        />
      )}
      {permissionsTarget && (
        <DocumentPermissionsDialog
          doc={permissionsTarget}
          onClose={() => setPermissionsTarget(null)}
        />
      )}
      {viewerTarget && (
        <SecureFileViewer
          viewUrl={`/library/view/${viewerTarget.id}`}
          title={viewerTarget.title}
          fileType={viewerTarget.file_type}
          onClose={() => setViewerTarget(null)}
        />
      )}
      {deleteDocTarget && (
        <DeleteDocumentDialog
          doc={deleteDocTarget}
          submitting={deleteDocMut.isPending}
          onConfirm={() => deleteDocMut.mutate(deleteDocTarget.id)}
          onClose={() => setDeleteDocTarget(null)}
        />
      )}

      {detailsDoc && (
        <DriveDetailsPanel
          doc={detailsDoc}
          now={now}
          isTrash={view === "trash" || detailsDoc.is_trashed}
          canShare={
            (perms.canGenerateShareDirectly || perms.canRequestShare) &&
            detailsDoc.current_status !== "vencido"
          }
          canDeleteDocument={perms.canDeleteDocument}
          canSetVisibility={perms.canSetVisibility}
          onClose={() => setDetailsDoc(null)}
          onView={() =>
            confirmIfExpired(detailsDoc, () =>
              openDetailsAction(setViewerTarget, detailsDoc),
            )
          }
          onDownload={() =>
            confirmIfExpired(detailsDoc, () => handleDownload(detailsDoc))
          }
          onShare={() => openDetailsAction(setShareTarget, detailsDoc)}
          onHistory={() => openDetailsAction(setHistoryTarget, detailsDoc)}
          onUploadVersion={() =>
            openDetailsAction(setUploadVersionTarget, detailsDoc)
          }
          onPermissions={() =>
            openDetailsAction(setPermissionsTarget, detailsDoc)
          }
          onDelete={() => openDetailsAction(setDeleteDocTarget, detailsDoc)}
          onRestore={() =>
            toast.promise(restoreMut.mutateAsync(detailsDoc.id), {
              loading: "Restaurando…",
              success: "Restaurado",
              error: (e) => getApiError(e),
            })
          }
          onPurge={() =>
            toast.promise(purgeMut.mutateAsync(detailsDoc.id), {
              loading: "Purgando…",
              success: "Eliminado definitivamente",
              error: (e) => getApiError(e),
            })
          }
        />
      )}

      {requestsOpen && (
        <ShareRequestsPanel
          requests={shareRequests}
          canApprove={perms.canApproveShare}
          onClose={() => setRequestsOpen(false)}
        />
      )}
      {dashboardOpen && (
        <DashboardModal
          documents={allDocuments}
          shareRequests={shareRequests}
          onClose={() => setDashboardOpen(false)}
        />
      )}
    </div>
  );
}

function DeleteDocumentDialog({
  doc,
  submitting,
  onConfirm,
  onClose,
}: {
  doc: LibraryDocument;
  submitting: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const content = (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{
        backgroundColor: "rgba(0,0,0,0.5)",
        backdropFilter: "blur(4px)",
      }}
    >
      <motion.div
        initial={{ scale: 0.9 }}
        animate={{ scale: 1 }}
        exit={{ scale: 0.9 }}
        className="w-full max-w-sm rounded-xl p-6 shadow-2xl text-center"
        style={{
          backgroundColor: "var(--bg-panel)",
          border: `2px solid ${C.danger}20`,
        }}
      >
        <div
          className="w-14 h-14 rounded-full flex items-center justify-center mx-auto mb-4"
          style={{ backgroundColor: `${C.danger}15` }}
        >
          <Trash2 size={30} style={{ color: C.danger }} />
        </div>
        <h3
          className="text-md font-bold mb-2"
          style={{ color: "var(--text-main)" }}
        >
          ¿Eliminar documento?
        </h3>
        <p className="text-xs mb-6" style={{ color: "var(--text-muted)" }}>
          <strong>{doc.title}</strong> dejará de aparecer en la Biblioteca. El
          archivo, sus versiones y el historial quedan conservados — no se borra
          nada físicamente.
        </p>
        <div className="flex gap-3 justify-center">
          <button
            onClick={onClose}
            className="h-8 px-5 rounded cursor-pointer text-xs font-medium hover-bg transition-colors"
            style={{
              border: "1px solid var(--border-color)",
              color: "var(--text-muted)",
            }}
          >
            Cancelar
          </button>
          <button
            onClick={onConfirm}
            disabled={submitting}
            className="h-8 px-5 rounded cursor-pointer text-xs font-semibold text-white flex justify-center items-center gap-2 disabled:opacity-60"
            style={{ backgroundColor: C.danger }}
          >
            <span className="flex items-center gap-2 leading-none">
              {submitting ? (
                <Loader2 size={12} className="animate-spin" />
              ) : (
                <Trash2 size={16} />
              )}
              <span>Eliminar</span>
            </span>
          </button>
        </div>
      </motion.div>
    </motion.div>
  );

  return createPortal(content, document.body);
}
