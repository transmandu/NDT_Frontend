"use client";

import { ChevronRight, House } from "lucide-react";
import type { DriveBreadcrumbItem, DriveView } from "@/types/library";

const VIEW_LABEL: Record<DriveView, string> = {
  all: "Raíz",
  recent: "Recientes",
  shared: "Compartidos",
  trash: "Papelera",
};

export function DriveBreadcrumb({
  view,
  items,
  onNavigateRoot,
  onNavigate,
}: {
  view: DriveView;
  items: DriveBreadcrumbItem[];
  onNavigateRoot: () => void;
  onNavigate: (id: number) => void;
}) {
  return (
    <div
      className="flex items-center gap-1 text-xs flex-wrap min-w-0"
      style={{ color: "var(--text-muted)" }}
    >
      <button
        onClick={onNavigateRoot}
        className="inline-flex items-center gap-1 px-1.5 py-1 rounded hover-bg cursor-pointer"
        style={{
          color: view === "all" ? "var(--text-main)" : "var(--text-muted)",
        }}
      >
        <House size={13} /> {VIEW_LABEL[view]}
      </button>
      {view === "all" &&
        items.map((item, index) => (
          <span
            key={item.id}
            className="inline-flex items-center gap-1 min-w-0"
          >
            <ChevronRight size={12} />
            <button
              onClick={() => onNavigate(item.id)}
              className="px-1.5 py-1 rounded hover-bg cursor-pointer truncate max-w-40"
              style={{
                color:
                  index === items.length - 1
                    ? "var(--text-main)"
                    : "var(--text-muted)",
                fontWeight: index === items.length - 1 ? 700 : 500,
              }}
            >
              {item.name}
            </button>
          </span>
        ))}
    </div>
  );
}
