"use client";

import { File as FileIcon, FileSpreadsheet, FileText } from "lucide-react";
import { C } from "@/lib/colors";
import type { ExpiryStatus } from "@/types/library";

/** Bytes legibles para la barra de almacenamiento y las tarjetas del drive. */
export function formatBytes(bytes: number | null | undefined): string {
  if (
    bytes === null ||
    bytes === undefined ||
    !Number.isFinite(bytes) ||
    bytes <= 0
  ) {
    return "—";
  }
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const rounded = unit === 0 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${rounded} ${units[unit]}`;
}

export function FileTypeIcon({
  fileType,
  size = 20,
}: {
  fileType: string | null;
  size?: number;
}) {
  if (fileType === "pdf") {
    return <FileText size={size} style={{ color: C.danger }} />;
  }
  if (fileType === "xlsx" || fileType === "xls") {
    return <FileSpreadsheet size={size} style={{ color: C.success }} />;
  }
  if (fileType === "doc" || fileType === "docx") {
    return <FileText size={size} style={{ color: C.info }} />;
  }
  return <FileIcon size={size} style={{ color: "var(--text-muted)" }} />;
}

const STATUS: Record<ExpiryStatus | "n/a", { label: string; color: string }> = {
  vigente: { label: "VIGENTE", color: C.success },
  vencido: { label: "VENCIDO", color: C.danger },
  no_aplica: { label: "PERMANENTE", color: C.info },
  "n/a": { label: "SIN VERSIÓN", color: "#9CA3AF" },
};

export function ExpiryPill({
  status,
  expirationDate,
  now,
}: {
  status: ExpiryStatus | "n/a";
  expirationDate: string | null;
  now: number;
}) {
  const days = expirationDate
    ? Math.ceil((new Date(expirationDate).getTime() - now) / 86_400_000)
    : null;
  const expiringSoon =
    status === "vigente" && days !== null && days >= 0 && days <= 5;
  const base = STATUS[status];
  const label = expiringSoon ? `VENCE EN ${days}D` : base.label;
  const color = expiringSoon ? C.warning : base.color;

  return (
    <span
      className="inline-flex max-w-full items-center justify-center rounded px-2 py-0.5 align-middle"
      style={{
        backgroundColor: `${color}15`,
        color,
        border: `1px solid ${color}30`,
      }}
    >
      {/* El label se recorta dentro del rectángulo en vez de salirse de él
          cuando la celda o la tarjeta es angosta. */}
      <span className="truncate text-[10px] font-bold uppercase leading-tight tracking-wide">
        {label}
      </span>
    </span>
  );
}
