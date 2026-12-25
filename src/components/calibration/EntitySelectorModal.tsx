"use client";

import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  List,
  Loader2,
  Pencil,
  Plus,
  Search,
  X,
} from "lucide-react";
import toast from "react-hot-toast";
import api from "@/lib/api";
import { C } from "@/lib/colors";
import { useAuthStore } from "@/stores/authStore";

export interface EntityField {
  key: string;
  label: string;
  type?:
    "text" | "email" | "number" | "date" | "select" | "checkbox" | "textarea";
  required?: boolean;
  requiredWhen?: (form: Record<string, string>) => boolean;
  options?: { value: string; label: string }[];
  placeholder?: string;
  maxLength?: number;
  /** Editable on create only (e.g. internal_code), but still shown in detail. */
  createOnly?: boolean;
  detailValue?: (value: unknown) => string;
}

interface Entity {
  id: number;
}

interface EntitySelectorModalProps<T extends Entity> {
  title: string;
  items: T[];
  selectedId: string | number | null;
  fields: EntityField[];
  endpoint: string;
  responseKey: string;
  getLabel: (item: T) => string;
  getSecondary?: (item: T) => string;
  initialForm?: Record<string, string>;
  canManage?: boolean;
  isItemDisabled?: (item: T) => boolean;
  disabledReason?: (item: T) => string;
  onSelect: (item: T) => void;
  onCreated?: (item: T) => void;
  onUpdated?: (item: T) => void;
  onClose: () => void;
}

type View = "list" | "detail" | "create" | "edit";

function errorMessage(err: unknown, fallback: string): string {
  const error = err as {
    userMessage?: string;
    response?: { data?: { message?: string } };
  };
  return error.userMessage || error.response?.data?.message || fallback;
}

function extractEntity<T>(payload: unknown, key: string): T {
  const data = payload as Record<string, unknown> | undefined;
  return (data?.[key] ?? data?.data ?? data) as T;
}

function emptyForm(
  fields: EntityField[],
  initial: Record<string, string> = {},
): Record<string, string> {
  return {
    ...Object.fromEntries(fields.map((field) => [field.key, ""])),
    ...initial,
  };
}

function valueOf<T extends Entity>(item: T, key: string): unknown {
  return (item as unknown as Record<string, unknown>)[key];
}

function formFromItem<T extends Entity>(
  item: T,
  fields: EntityField[],
): Record<string, string> {
  return Object.fromEntries(
    fields.map((field) => {
      const value = valueOf(item, field.key);
      if (field.type === "checkbox") {
        return [field.key, value ? "true" : "false"];
      }
      return [
        field.key,
        value === null || value === undefined ? "" : String(value),
      ];
    }),
  );
}

function isRequired(field: EntityField, form: Record<string, string>): boolean {
  return Boolean(field.required || field.requiredWhen?.(form));
}

function buildPayload(
  fields: EntityField[],
  form: Record<string, string>,
  mode: "create" | "edit",
): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  for (const field of fields) {
    if (mode === "edit" && field.createOnly) continue;
    const raw = form[field.key] ?? "";
    if (field.type === "checkbox") {
      payload[field.key] = raw === "true";
    } else if (field.type === "number") {
      payload[field.key] = raw.trim() === "" ? null : Number(raw);
    } else {
      payload[field.key] = raw.trim() === "" ? null : raw.trim();
    }
  }
  return payload;
}

function displayValue(field: EntityField, value: unknown): string {
  if (field.detailValue) return field.detailValue(value);
  if (field.type === "checkbox") return value ? "Sí" : "No";
  return String(value ?? "—") || "—";
}

const HALF_FIELD_CLASS =
  "min-w-0 grow basis-full sm:basis-[calc(50%_-_0.375rem)]";
const FULL_FIELD_CLASS = "min-w-0 grow basis-full";

export function EntitySelectorModal<T extends Entity>({
  title,
  items,
  selectedId,
  fields,
  endpoint,
  responseKey,
  getLabel,
  getSecondary,
  initialForm,
  canManage = false,
  isItemDisabled,
  disabledReason,
  onSelect,
  onCreated,
  onUpdated,
  onClose,
}: EntitySelectorModalProps<T>) {
  const userRole = useAuthStore((state) => state.user?.role);
  const manageable =
    canManage && ["admin", "supervisor"].includes(userRole ?? "");

  const [query, setQuery] = useState("");
  const [view, setView] = useState<View>("list");
  const [activeId, setActiveId] = useState<number | null>(null);
  const [form, setForm] = useState<Record<string, string>>(() =>
    emptyForm(fields, initialForm),
  );
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return items;
    return items.filter((item) => {
      const label = getLabel(item).toLowerCase();
      const secondary = (getSecondary?.(item) ?? "").toLowerCase();
      return label.includes(needle) || secondary.includes(needle);
    });
  }, [items, query, getLabel, getSecondary]);

  const activeItem = items.find((item) => item.id === activeId) ?? null;

  const openDetail = (item: T) => {
    setActiveId(item.id);
    setView("detail");
  };

  const openCreate = () => {
    setForm(emptyForm(fields, initialForm));
    setView("create");
  };

  const openEdit = () => {
    if (!activeItem) return;
    setForm(formFromItem(activeItem, fields));
    setView("edit");
  };

  const validateForm = (mode: "create" | "edit") => {
    for (const field of fields) {
      if (mode === "edit" && field.createOnly) continue;
      const value = form[field.key] ?? "";
      if (isRequired(field, form) && !value.trim()) {
        toast.error(`El campo ${field.label} es requerido`);
        return false;
      }
      if (field.type === "email" && value.trim()) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) {
          toast.error(`Ingrese un correo válido en ${field.label}`);
          return false;
        }
      }
      if (
        field.type === "number" &&
        value.trim() &&
        Number.isNaN(Number(value))
      ) {
        toast.error(`Ingrese un número válido en ${field.label}`);
        return false;
      }
    }
    return true;
  };

  const handleCreate = async () => {
    if (!validateForm("create")) return;
    setSaving(true);
    try {
      const res = await api.post(
        endpoint,
        buildPayload(fields, form, "create"),
      );
      const created = extractEntity<T>(res.data, responseKey);
      toast.success("Registro creado correctamente");
      onCreated?.(created);
      onSelect(created);
      onClose();
    } catch (err) {
      toast.error(errorMessage(err, "No se pudo crear el registro"));
    } finally {
      setSaving(false);
    }
  };

  const handleUpdate = async () => {
    if (!activeItem || !validateForm("edit")) return;
    setSaving(true);
    try {
      const res = await api.put(
        `${endpoint}/${activeItem.id}`,
        buildPayload(fields, form, "edit"),
      );
      const updated = extractEntity<T>(res.data, responseKey);
      toast.success("Registro actualizado correctamente");
      onUpdated?.(updated);
      setActiveId(updated.id);
      setView("detail");
    } catch (err) {
      toast.error(errorMessage(err, "No se pudo actualizar el registro"));
    } finally {
      setSaving(false);
    }
  };

  const formFields = (
    <div className="flex flex-wrap gap-3">
      {fields.map((field) => {
        const value = form[field.key] ?? "";
        const update = (next: string) =>
          setForm((current) => ({ ...current, [field.key]: next }));

        if (field.type === "checkbox") {
          return (
            <label
              key={field.key}
              className={`${HALF_FIELD_CLASS} flex items-center gap-2 text-xs cursor-pointer`}
              style={{ color: "var(--text-main)" }}
            >
              <input
                type="checkbox"
                checked={value === "true"}
                onChange={(event) =>
                  update(event.target.checked ? "true" : "false")
                }
              />
              {field.label}
            </label>
          );
        }

        return (
          <div
            className={`space-y-1 ${
              field.type === "textarea" ? FULL_FIELD_CLASS : HALF_FIELD_CLASS
            }`}
            key={field.key}
          >
            <label
              className="text-[10px] font-medium uppercase tracking-wider"
              style={{ color: "var(--text-muted)" }}
            >
              {field.label}
              {isRequired(field, form) && (
                <span className="text-red-500"> *</span>
              )}
            </label>
            {field.type === "select" ? (
              <select
                value={value}
                onChange={(event) => update(event.target.value)}
                className="w-full h-9 px-2.5 rounded input-theme text-xs"
              >
                <option value="">— Sin seleccionar —</option>
                {field.options?.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            ) : field.type === "textarea" ? (
              <textarea
                value={value}
                onChange={(event) => update(event.target.value)}
                placeholder={field.placeholder}
                maxLength={field.maxLength}
                rows={3}
                className="w-full px-2.5 py-2 rounded input-theme text-xs resize-y"
              />
            ) : (
              <input
                type={field.type ?? "text"}
                value={value}
                maxLength={field.maxLength}
                onChange={(event) => update(event.target.value)}
                placeholder={field.placeholder}
                className="w-full h-9 px-2.5 rounded input-theme text-xs"
              />
            )}
          </div>
        );
      })}
    </div>
  );

  const heading =
    view === "create"
      ? `Nuevo registro — ${title}`
      : view === "edit"
        ? `Editar — ${title}`
        : view === "detail"
          ? `Detalle — ${title}`
          : `Seleccionar — ${title}`;

  const modal = (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4"
      style={{
        backgroundColor: "rgba(0,0,0,0.55)",
        backdropFilter: "blur(4px)",
      }}
      role="dialog"
      aria-modal="true"
      aria-label={heading}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        transition={{ duration: 0.18 }}
        className="w-full max-w-2xl rounded-xl shadow-2xl overflow-hidden flex flex-col"
        style={{
          backgroundColor: "var(--bg-panel)",
          border: "1px solid var(--border-color)",
          maxHeight: "90vh",
        }}
      >
        <div
          className="flex items-center justify-between px-5 py-4 shrink-0"
          style={{ borderBottom: "1px solid var(--border-color)" }}
        >
          <div className="flex items-center gap-2">
            {view !== "list" && (
              <button
                type="button"
                onClick={() => {
                  setView("list");
                  setActiveId(null);
                }}
                className="p-1.5 rounded hover-bg cursor-pointer"
                style={{ color: "var(--text-muted)" }}
                aria-label="Volver al listado"
              >
                <ArrowLeft size={16} />
              </button>
            )}
            <h2
              className="text-sm font-bold"
              style={{ color: "var(--text-main)" }}
            >
              {heading}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded hover-bg cursor-pointer"
            style={{ color: "var(--text-muted)" }}
            aria-label="Cerrar"
          >
            <X size={18} />
          </button>
        </div>

        <div className="px-5 py-4 overflow-y-auto flex-1">
          <AnimatePresence mode="wait" initial={false}>
            {view === "list" && (
              <motion.div
                key="list"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              >
                <div className="flex items-center gap-2 mb-3">
                  <div className="relative flex-1">
                    <Search
                      size={14}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2"
                      style={{ color: "var(--text-muted)" }}
                    />
                    <input
                      type="search"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder="Buscar registro…"
                      className="w-full h-9 pl-8 pr-2.5 rounded input-theme text-xs"
                      autoFocus
                    />
                  </div>
                  {manageable && (
                    <button
                      type="button"
                      onClick={openCreate}
                      className="h-9 px-3 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      style={{ backgroundColor: C.primary, color: "#2C2C2C" }}
                    >
                      <Plus size={13} /> Nuevo
                    </button>
                  )}
                </div>

                <div className="space-y-1.5">
                  {filtered.map((item) => {
                    const secondary = getSecondary?.(item);
                    const selected = Number(item.id) === Number(selectedId);
                    const disabled = isItemDisabled?.(item) ?? false;
                    const disabledText = disabled
                      ? disabledReason?.(item)
                      : undefined;
                    return (
                      <div
                        key={item.id}
                        className="flex items-center gap-1.5 rounded-md"
                        style={{ border: "1px solid var(--border-color)" }}
                      >
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => {
                            if (disabled) return;
                            onSelect(item);
                            onClose();
                          }}
                          className="flex-1 min-w-0 text-left px-3 py-2.5 rounded-l-md disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer hover-bg"
                        >
                          <div
                            className="text-xs font-medium truncate"
                            style={{ color: "var(--text-main)" }}
                          >
                            {getLabel(item)}
                            {selected && (
                              <span
                                className="ml-2 text-[9px] uppercase tracking-wider"
                                style={{ color: C.primary }}
                              >
                                Seleccionado
                              </span>
                            )}
                          </div>
                          {secondary && (
                            <div
                              className="text-[10px] truncate mt-0.5"
                              style={{ color: "var(--text-muted)" }}
                            >
                              {secondary}
                            </div>
                          )}
                          {disabledText && (
                            <div
                              className="text-[10px] mt-0.5"
                              style={{ color: C.danger }}
                            >
                              {disabledText}
                            </div>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => openDetail(item)}
                          className="h-9 w-9 shrink-0 rounded-r-md flex items-center justify-center cursor-pointer hover-bg"
                          style={{ color: "var(--text-muted)" }}
                          aria-label={`Ver detalles de ${getLabel(item)}`}
                          title="Ver detalles"
                        >
                          <List size={15} />
                        </button>
                      </div>
                    );
                  })}
                  {filtered.length === 0 && (
                    <p
                      className="text-xs text-center py-8"
                      style={{ color: "var(--text-muted)" }}
                    >
                      No hay registros para mostrar.
                    </p>
                  )}
                </div>
              </motion.div>
            )}

            {view === "detail" && activeItem && (
              <motion.div
                key="detail"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              >
                <div className="space-y-2 mb-4">
                  {fields.map((field) => (
                    <div
                      key={field.key}
                      className="flex flex-col sm:flex-row sm:gap-4 px-3 py-2 rounded-md"
                      style={{ backgroundColor: "var(--bg-app)" }}
                    >
                      <span
                        className="text-[10px] uppercase tracking-wider shrink-0 sm:w-40"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {field.label}
                      </span>
                      <span
                        className="text-xs wrap-break-words"
                        style={{ color: "var(--text-main)" }}
                      >
                        {displayValue(field, valueOf(activeItem, field.key))}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-end gap-2">
                  {manageable && (
                    <button
                      type="button"
                      onClick={openEdit}
                      className="h-9 px-3 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      style={{
                        border: "1px solid var(--border-color)",
                        color: "var(--text-main)",
                      }}
                    >
                      <Pencil size={12} /> Editar
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onSelect(activeItem);
                      onClose();
                    }}
                    className="h-9 px-4 rounded-md text-xs font-semibold cursor-pointer"
                    style={{ backgroundColor: C.primary, color: "#2C2C2C" }}
                  >
                    Seleccionar
                  </button>
                </div>
              </motion.div>
            )}

            {(view === "create" || view === "edit") && (
              <motion.div
                key={view}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              >
                {formFields}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {(view === "create" || view === "edit") && (
          <div
            className="flex items-center justify-end gap-2 px-5 py-4 shrink-0"
            style={{ borderTop: "1px solid var(--border-color)" }}
          >
            <button
              type="button"
              onClick={() =>
                setView(activeItem && view === "edit" ? "detail" : "list")
              }
              className="h-9 px-4 rounded-md text-xs font-medium hover-bg cursor-pointer"
              style={{
                border: "1px solid var(--border-color)",
                color: "var(--text-muted)",
              }}
              disabled={saving}
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={view === "create" ? handleCreate : handleUpdate}
              disabled={saving}
              className="h-9 px-4 rounded-md text-xs font-semibold disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
              style={{ backgroundColor: C.primary, color: "#2C2C2C" }}
            >
              {saving && <Loader2 size={12} className="animate-spin" />}
              {view === "create" ? "Crear y seleccionar" : "Guardar cambios"}
            </button>
          </div>
        )}
      </motion.div>
    </div>
  );

  if (typeof document === "undefined") return null;
  return createPortal(modal, document.body);
}
