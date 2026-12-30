"use client";

import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { Loader2, Trash2 } from "lucide-react";
import { C } from "@/lib/colors";
import type { LibraryDocument } from "@/types/library";

export function DeleteDocumentDialog({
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
