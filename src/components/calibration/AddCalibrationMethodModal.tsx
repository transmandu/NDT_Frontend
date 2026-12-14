"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { X, Loader2 } from "lucide-react";
import toast from "react-hot-toast";
import api from "@/lib/api";
import { C } from "@/lib/colors";
import type { CalibrationMethod } from "@/types/calibration";

export function AddCalibrationMethodModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (method: CalibrationMethod) => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSubmit = async () => {
    if (!name.trim()) {
      toast.error("El nombre del método es requerido");
      return;
    }
    setSaving(true);
    try {
      const res = await api.post("/calibration-methods", {
        name: name.trim(),
        description: description.trim() || null,
      });
      const created: CalibrationMethod = res.data.method;
      toast.success("Método de calibración agregado");
      onCreated(created);
    } catch (err: unknown) {
      const axiosErr = err as { userMessage?: string };
      toast.error(
        axiosErr.userMessage || "No se pudo agregar el método de calibración",
      );
    } finally {
      setSaving(false);
    }
  };

  const modal = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: "rgba(0,0,0,0.55)", backdropFilter: "blur(4px)" }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        transition={{ duration: 0.18 }}
        className="w-full max-w-md rounded-xl shadow-2xl overflow-hidden flex flex-col"
        style={{
          backgroundColor: "var(--bg-panel)",
          border: "1px solid var(--border-color)",
          maxHeight: "92vh",
        }}
      >
        <div
          className="flex items-center justify-between px-5 py-4 shrink-0"
          style={{ borderBottom: "1px solid var(--border-color)" }}
        >
          <h2 className="text-sm font-bold" style={{ color: "var(--text-main)" }}>
            Nuevo Método de Calibración
          </h2>
          <button
            onClick={onClose}
            className="p-1.5 rounded hover-bg cursor-pointer"
            style={{ color: "var(--text-muted)" }}
          >
            <X size={16} />
          </button>
        </div>

        <div className="px-5 py-4 space-y-3 overflow-y-auto">
          <label
            className="text-[10px] font-medium uppercase tracking-wider"
            style={{ color: "var(--text-muted)" }}
          >
            Nombre del método *
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nombre del método"
            className="w-full h-9 px-2.5 rounded input-theme text-xs"
            autoFocus
          />
          <label
            className="text-[10px] font-medium uppercase tracking-wider"
            style={{ color: "var(--text-muted)" }}
          >
            Descripción
          </label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Descripción (opcional)"
            className="w-full px-2.5 py-2 rounded input-theme text-xs"
            rows={3}
          />
        </div>

        <div
          className="flex items-center justify-end gap-2 px-5 py-4 shrink-0"
          style={{ borderTop: "1px solid var(--border-color)" }}
        >
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-md text-xs font-medium hover-bg cursor-pointer"
            style={{ border: "1px solid var(--border-color)", color: "var(--text-muted)" }}
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={saving}
            className="h-9 px-4 rounded-md text-xs font-semibold disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
            style={{ backgroundColor: C.primary, color: "#2C2C2C" }}
          >
            {saving && <Loader2 size={12} className="animate-spin" />}
            Guardar Método
          </button>
        </div>
      </motion.div>
    </div>
  );

  return createPortal(modal, document.body);
}
