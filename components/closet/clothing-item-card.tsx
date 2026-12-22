"use client"

import { MoreHorizontal, Trash2 } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"
import { formatUtcDateLabel } from "@/lib/client/media-storage"
import type { ClothingItem } from "@/lib/data"

const colorMap: Record<string, string> = {
  black: "#1a1a1a",
  white: "#f5f5f5",
  navy: "#1e3a5f",
  grey: "#9ca3af",
  brown: "#8b4513",
  blue: "#3b82f6",
  charcoal: "#36454f",
  olive: "#6b8e23",
  "light blue": "#93c5fd",
}

export function ClothingItemCard({
  item,
  selected = false,
  onClick,
  onRemove,
}: {
  item: ClothingItem
  selected?: boolean
  onClick: () => void
  onRemove: () => void
}) {
  const modelStatus = item.model3d?.status

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick(); } }}
      className={cn(
        "group flex flex-col rounded-xl border bg-card text-left transition-all hover:shadow-md hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-ring outline-none cursor-pointer",
        selected && "border-primary shadow-md ring-1 ring-primary/30"
      )}
    >
      <div className="aspect-square rounded-t-xl bg-secondary/60 flex items-center justify-center relative overflow-hidden">
        {item.image ? (
          <img src={item.image} alt={item.name} className="h-full w-full object-cover" />
        ) : (
          <div className="size-12 rounded-lg bg-muted/80" />
        )}
        {modelStatus && modelStatus !== "not_requested" ? (
          <Badge
            variant={modelStatus === "ready" ? "default" : "secondary"}
            className="absolute left-1.5 top-1.5 py-0 text-[10px]"
          >
            {modelStatus === "ready"
              ? "3D ready"
              : modelStatus === "failed"
                ? "3D failed"
                : modelStatus === "blocked"
                  ? "3D blocked"
                  : "3D processing"}
          </Badge>
        ) : null}
        <div className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="icon-sm"
                variant="secondary"
                className="size-6 rounded-md"
                onClick={(e) => e.stopPropagation()}
                aria-label="Item actions"
              >
                <MoreHorizontal className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              <DropdownMenuItem
                className="text-destructive focus:text-destructive"
                onClick={(e) => {
                  e.stopPropagation()
                  onRemove()
                }}
              >
                <Trash2 className="size-3.5 mr-2" />
                Remove item
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Info */}
      <div className="p-2.5 space-y-1.5">
        <p className="text-sm font-medium leading-tight truncate">{item.name}</p>
        <div className="flex items-center gap-1.5">
          <Badge variant="secondary" className="text-[10px] py-0 px-1.5 font-normal">
            {item.category}
          </Badge>
          <div className="flex gap-0.5 ml-auto">
            {item.colors.map((c) => (
              <span
                key={c}
                className="size-2.5 rounded-full border"
                style={{ backgroundColor: colorMap[c.toLowerCase()] || "#d1d5db" }}
                title={c}
              />
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between text-[10px] text-muted-foreground">
          <span>Worn {item.wearCount}x</span>
          <span>Last: {formatUtcDateLabel(item.lastWorn)}</span>
        </div>
      </div>
    </div>
  )
}
