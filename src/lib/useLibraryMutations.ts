import { useMutation } from "@tanstack/react-query";
import toast from "react-hot-toast";
import api from "@/lib/api";
import { getApiError } from "@/lib/apiErrors";
import type { LibraryFolderNode } from "@/types/library";

export type BulkAction = "move" | "trash" | "restore" | "purge";

interface UseLibraryMutationsOptions {
  invalidateLibrary: () => void;
  openFolder: (id: number | null) => void;
  selectedFolderId: number | null;
  deleteFolder: LibraryFolderNode | null;
  setCreateFolderParentId: (id: number | null | undefined) => void;
  setRenameFolder: (folder: LibraryFolderNode | null) => void;
  setDeleteFolder: (folder: LibraryFolderNode | null) => void;
  setSelectedFolderId: (id: number | null) => void;
  setFolderActionError: (error: string | null) => void;
  setDeleteDocTarget: (doc: null) => void;
  setDetailsDoc: (doc: null) => void;
  setSelectedIds: (ids: number[]) => void;
}

export function useLibraryMutations({
  invalidateLibrary,
  openFolder,
  selectedFolderId,
  deleteFolder,
  setCreateFolderParentId,
  setRenameFolder,
  setDeleteFolder,
  setSelectedFolderId,
  setFolderActionError,
  setDeleteDocTarget,
  setDetailsDoc,
  setSelectedIds,
}: UseLibraryMutationsOptions) {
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
      if (deleteFolder && selectedFolderId === deleteFolder.id) {
        setSelectedFolderId(null);
      }
      setDeleteFolder(null);
      setFolderActionError(null);
    },
    onError: (err) => setFolderActionError(getApiError(err)),
  });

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

  const moveMut = useMutation({
    mutationFn: ({ id, folderId }: { id: number; folderId: number | null }) =>
      api.patch(`/library/documents/${id}/move`, { folder_id: folderId }),
    onSuccess: (_res, { folderId }) => {
      invalidateLibrary();
      openFolder(folderId);
    },
    onError: () => {},
  });

  return {
    createFolderMut,
    renameFolderMut,
    deleteFolderMut,
    deleteDocMut,
    restoreMut,
    purgeMut,
    bulkMut,
    moveMut,
  };
}
