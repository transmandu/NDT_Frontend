"use client";

import { useState, type DragEvent } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { Loader2, X, UploadCloud } from "lucide-react";
import api from "@/lib/api";
import { getApiError } from "@/lib/apiErrors";
import { C } from "@/lib/colors";
import { flattenFolderOptions } from "@/lib/libraryTree";
import { VisibilityPicker } from "./VisibilityPicker";
import type {
  LibraryCategory,
  LibraryDepartment,
  LibraryFolderNode,
  LibraryRole,
} from "@/types/library";

const MAX_SIZE_MB = 10;
const ACCEPTED_EXT = [".pdf", ".xlsx", ".xls", ".doc", ".docx"];

function titleFromFileName(name: string): string {
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  return base.replace(/[_-]+/g, " ").trim().slice(0, 255) || "Documento";
}

export function UploadModal({
  categories,
  departments,
  folders,
  defaultFolderId,
  canSetVisibility,
  initialFiles = [],
  onClose,
}: {
  categories: LibraryCategory[];
  departments: LibraryDepartment[];
  folders: LibraryFolderNode[];
  defaultFolderId: number | null;
  canSetVisibility: boolean;
  initialFiles?: File[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const folderOptions = flattenFolderOptions(folders);
  const [today] = useState(() => new Date().toISOString().slice(0, 10));

  const [title, setTitle] = useState(() =>
    initialFiles.length === 1 ? titleFromFileName(initialFiles[0].name) : "",
  );
  const [departmentId, setDepartmentId] = useState<string>("");
  const [categoryId, setCategoryId] = useState<string>("");
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newCategoryCode, setNewCategoryCode] = useState("");
  const [folderId, setFolderId] = useState<string>(
    defaultFolderId ? String(defaultFolderId) : "",
  );
  const [files, setFiles] = useState<File[]>(initialFiles);
  const [requiresExpiry, setRequiresExpiry] = useState(false);
  const [expirationDate, setExpirationDate] = useState("");
  const [requiresReview, setRequiresReview] = useState(false);
  const [nextReviewDate, setNextReviewDate] = useState("");
  const [versionLabel, setVersionLabel] = useState("");
  const [visibleToRoles, setVisibleToRoles] = useState<LibraryRole[] | null>(
    null,
  );
  const [fileError, setFileError] = useState<string | null>(null);

  const uploadMut = useMutation({
    mutationFn: ({
      endpoint,
      formData,
    }: {
      endpoint: string;
      formData: FormData;
    }) =>
      api.post(endpoint, formData, {
        headers: { "Content-Type": "multipart/form-data" },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["libraryDocuments"] });
      qc.invalidateQueries({ queryKey: ["libraryDrive"] });
      qc.invalidateQueries({ queryKey: ["libraryCategories"] });
      toast.success(
        files.length > 1
          ? `${files.length} documentos cargados — versión v1.0 en cada uno`
          : "Documento cargado — versión v1.0 creada",
      );
      onClose();
    },
    onError: (err) => toast.error(getApiError(err)),
  });

  const handleFiles = (incoming: FileList | File[] | null) => {
    if (!incoming) return;
    setFileError(null);
    const accepted: File[] = [];

    for (const f of Array.from(incoming)) {
      const ext = "." + f.name.split(".").pop()?.toLowerCase();
      if (!ACCEPTED_EXT.includes(ext)) {
        setFileError(
          "Solo se permiten formatos PDF, Excel (.xlsx, .xls) y Word (.doc, .docx).",
        );
        continue;
      }
      if (f.size > MAX_SIZE_MB * 1024 * 1024) {
        setFileError(`El archivo no puede superar los ${MAX_SIZE_MB} MB.`);
        continue;
      }
      accepted.push(f);
    }

    if (accepted.length === 0) return;
    if (files.length === 0 && accepted.length === 1 && !title.trim()) {
      setTitle(titleFromFileName(accepted[0].name));
    }
    setFiles((prev) => {
      const merged = [...prev, ...accepted];
      return merged.filter(
        (f, i) =>
          merged.findIndex(
            (o) =>
              o.name === f.name &&
              o.size === f.size &&
              o.lastModified === f.lastModified,
          ) === i,
      );
    });
  };

  const removeFile = (index: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
    setFileError(null);
  };

  const dateIsPast =
    requiresExpiry && expirationDate !== "" && expirationDate < today;

  // La sigla solo aplica a las categorías libres; el backend exige 2-5
  // letras mayúsculas y unicidad (D6).
  const siglaIsValid =
    categoryId !== "otro" || /^[A-Z]{2,5}$/.test(newCategoryCode.trim());

  const canSubmit =
    files.length > 0 &&
    (files.length > 1 || title.trim().length > 0) &&
    departmentId !== "" &&
    categoryId !== "" &&
    (categoryId !== "otro" || newCategoryName.trim().length > 0) &&
    siglaIsValid &&
    (!requiresExpiry || (expirationDate !== "" && !dateIsPast)) &&
    (!requiresReview || nextReviewDate !== "");

  const onSubmit = () => {
    if (files.length === 0) return;
    const fd = new FormData();
    if (files.length === 1) {
      fd.append("title", title.trim() || titleFromFileName(files[0].name));
    }
    fd.append("department_id", departmentId);
    fd.append("category_id", categoryId);
    if (categoryId === "otro") {
      fd.append("new_category_name", newCategoryName.trim());
      fd.append("new_category_code", newCategoryCode.trim().toUpperCase());
    }
    if (folderId) fd.append("folder_id", folderId);
    fd.append("requires_expiry", requiresExpiry ? "1" : "0");
    if (requiresExpiry) fd.append("expiration_date", expirationDate);
    if (requiresReview && nextReviewDate)
      fd.append("next_review_date", nextReviewDate);
    if (versionLabel.trim()) fd.append("version_label", versionLabel.trim());
    if (visibleToRoles)
      visibleToRoles.forEach((r) => fd.append("visible_to_roles[]", r));

    if (files.length > 1) {
      // El backend deriva el título de cada archivo; el lote es atómico.
      files.forEach((f) => fd.append("files[]", f));
      uploadMut.mutate({ endpoint: "/library/upload/batch", formData: fd });
      return;
    }

    fd.append("file", files[0]);
    uploadMut.mutate({ endpoint: "/library/upload", formData: fd });
  };

  const modal = (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{
        backgroundColor: "rgba(0,0,0,0.55)",
        backdropFilter: "blur(4px)",
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        transition={{ duration: 0.18 }}
        className="w-full max-w-lg rounded-xl shadow-2xl overflow-hidden flex flex-col"
        style={{
          backgroundColor: "var(--bg-panel)",
          border: "1px solid var(--border-color)",
          maxHeight: "92vh",
        }}
      >
        <div
          className="flex items-center justify-between px-6 py-4 shrink-0"
          style={{ borderBottom: "1px solid var(--border-color)" }}
        >
          <h2
            className="text-xl font-bold"
            style={{ color: "var(--text-main)" }}
          >
            {files.length > 1 ? "Subir documentos" : "Subir documento"}
          </h2>
          <button
            onClick={onClose}
            className="p-1.5 rounded hover-bg"
            style={{ color: "var(--text-muted)" }}
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          {files.length <= 1 && (
            <div className="space-y-1.5">
              <label
                className="text-xs font-semibold uppercase tracking-wider block"
                style={{ color: "var(--text-muted)" }}
              >
                Título *
              </label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ej: Procedimiento de calibración de balanzas"
                className="field-input text-xs"
              />
            </div>
          )}
          {files.length > 1 && (
            <p
              className="text-[11px] rounded p-2"
              style={{
                backgroundColor: "var(--bg-hover)",
                color: "var(--text-muted)",
              }}
            >
              Los títulos se toman del nombre de cada archivo. Metadatos y
              permisos se aplican a todos.
            </p>
          )}

          <div className="space-y-1.5">
            <label
              className="text-xs font-semibold uppercase tracking-wider block"
              style={{ color: "var(--text-muted)" }}
            >
              Departamento *
            </label>
            <select
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
              className="field-input uppercase"
            >
              <option className="text-xs" value="">
                — Seleccionar —
              </option>
              {departments.map((d) => (
                <option className="text-xs uppercase" key={d.id} value={d.id}>
                  {d.code} — {d.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label
                className="text-xs font-semibold uppercase tracking-wider block"
                style={{ color: "var(--text-muted)" }}
              >
                Categoría *
              </label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="field-input uppercase"
              >
                <option className="text-xs" value="">
                  — Seleccionar —
                </option>
                {categories.map((c) => (
                  <option className="text-xs uppercase" key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
                <option className="text-xs" value="otro">
                  + Otra (crear nueva)
                </option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label
                className="text-xs font-semibold uppercase tracking-wider block"
                style={{ color: "var(--text-muted)" }}
              >
                Carpeta destino
              </label>
              <select
                value={folderId}
                onChange={(e) => setFolderId(e.target.value)}
                className="field-input"
              >
                <option className="text-xs" value="">
                  — Raíz —
                </option>
                {folderOptions.map((f) => (
                  <option className="text-xs" key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {categoryId === "otro" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label
                  className="text-xs font-semibold uppercase tracking-wider block"
                  style={{ color: "var(--text-muted)" }}
                >
                  Nombre de la nueva categoría
                </label>
                <input
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  className="field-input"
                />
              </div>
              <div className="space-y-1.5">
                <label
                  className="text-xs font-semibold uppercase tracking-wider block"
                  style={{ color: "var(--text-muted)" }}
                >
                  Sigla (2 a 5 letras) *
                </label>
                <input
                  value={newCategoryCode}
                  onChange={(e) =>
                    setNewCategoryCode(e.target.value.toUpperCase())
                  }
                  maxLength={5}
                  placeholder="Ej: END"
                  className="field-input uppercase"
                />
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label
              className="text-xs font-semibold uppercase tracking-wider block"
              style={{ color: "var(--text-muted)" }}
            >
              Archivos (PDF, Excel o Word — máx. {MAX_SIZE_MB} MB c/u) *
            </label>
            <label
              className="flex flex-col items-center justify-center gap-1.5 py-6 rounded-lg cursor-pointer transition-colors"
              style={{
                border: "2px dashed var(--border-color)",
                backgroundColor: "var(--bg-app)",
              }}
              onDragOver={(e: DragEvent) => e.preventDefault()}
              onDrop={(e: DragEvent) => {
                e.preventDefault();
                handleFiles(e.dataTransfer.files);
              }}
            >
              <UploadCloud size={20} style={{ color: C.accent }} />
              <span
                className="text-[11px]"
                style={{ color: "var(--text-main)" }}
              >
                {files.length > 0
                  ? `${files.length} archivo(s) — hacé clic para agregar más`
                  : "Hacé clic o arrastrá archivos acá"}
              </span>
              <input
                type="file"
                multiple
                accept=".pdf,.xlsx,.xls,.doc,.docx"
                className="hidden"
                onChange={(e) => {
                  handleFiles(e.target.files);
                  e.target.value = "";
                }}
              />
            </label>
            {files.length > 0 && (
              <ul className="space-y-1 max-h-32 overflow-y-auto">
                {files.map((f, index) => (
                  <li
                    key={`${f.name}-${f.lastModified}-${index}`}
                    className="flex items-center gap-2 rounded px-2 py-1 text-[11px]"
                    style={{ backgroundColor: "var(--bg-hover)" }}
                  >
                    <span
                      className="flex-1 truncate"
                      style={{ color: "var(--text-main)" }}
                      title={f.name}
                    >
                      {f.name}
                    </span>
                    <span
                      className="shrink-0"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {(f.size / 1024 / 1024).toFixed(1)} MB
                    </span>
                    <button
                      type="button"
                      onClick={() => removeFile(index)}
                      title="Quitar archivo"
                      className="p-0.5 rounded hover-bg cursor-pointer"
                      style={{ color: C.danger }}
                    >
                      <X size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {fileError && (
              <p className="text-[10px]" style={{ color: C.danger }}>
                {fileError}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              className="flex items-center gap-2 cursor-pointer text-xs"
              style={{ color: "var(--text-main)" }}
            >
              <input
                type="checkbox"
                checked={requiresExpiry}
                onChange={(e) => setRequiresExpiry(e.target.checked)}
                className="accent-(--brand-primary) h-3.5 w-3.5"
              />
              Este documento tiene fecha de vencimiento
            </label>
            {requiresExpiry && (
              <>
                <input
                  type="date"
                  min={today}
                  value={expirationDate}
                  onChange={(e) => setExpirationDate(e.target.value)}
                  className="field-input"
                />
                {dateIsPast && (
                  <p className="text-xs" style={{ color: C.danger }}>
                    La fecha de vencimiento no puede ser anterior a hoy.
                  </p>
                )}
              </>
            )}
            {!requiresExpiry && (
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                Se marcará como PERMANENTE.
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              className="flex items-center gap-2 cursor-pointer text-xs"
              style={{ color: "var(--text-main)" }}
            >
              <input
                type="checkbox"
                checked={requiresReview}
                onChange={(e) => setRequiresReview(e.target.checked)}
                className="accent-(--brand-primary) h-3.5 w-3.5"
              />
              Este documento amerita revisión periódica
            </label>
            {requiresReview && (
              <input
                type="date"
                min={today}
                value={nextReviewDate}
                onChange={(e) => setNextReviewDate(e.target.value)}
                className="field-input"
              />
            )}
            {!requiresReview && (
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                Recordatorio de revisión periódica, independiente del
                vencimiento.
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              className="text-xs font-semibold uppercase tracking-wider block"
              style={{ color: "var(--text-muted)" }}
            >
              Etiqueta de versión (opcional)
            </label>
            <input
              value={versionLabel}
              onChange={(e) => setVersionLabel(e.target.value)}
              placeholder='Ej: "Revisión 2026"'
              className="field-input text-xs"
            />
          </div>

          {canSetVisibility && (
            <div className="space-y-1.5">
              <label
                className="text-xs font-semibold uppercase tracking-wider block"
                style={{ color: "var(--text-muted)" }}
              >
                Visibilidad
              </label>
              <VisibilityPicker
                value={visibleToRoles}
                onChange={setVisibleToRoles}
              />
            </div>
          )}
        </div>

        <div
          className="px-6 py-4 flex items-center justify-end gap-3 shrink-0"
          style={{
            borderTop: "1px solid var(--border-color)",
            backgroundColor: "var(--bg-app)",
          }}
        >
          <button
            onClick={onClose}
            className="h-8 px-4 rounded text-xs font-medium hover-bg"
            style={{
              color: "var(--text-muted)",
              border: "1px solid var(--border-color)",
            }}
          >
            Cancelar
          </button>
          <button
            disabled={!canSubmit || uploadMut.isPending}
            onClick={onSubmit}
            className="h-8 px-5 rounded text-xs font-semibold text-white flex items-center gap-2 disabled:opacity-60"
            style={{ backgroundColor: C.accent }}
          >
            {uploadMut.isPending && (
              <Loader2 size={13} className="animate-spin" />
            )}{" "}
            {files.length > 1
              ? `Subir ${files.length} documentos`
              : "Subir documento"}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );

  return createPortal(modal, document.body);
}
