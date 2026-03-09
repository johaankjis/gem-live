"use client"

import { useState } from "react"
import { ExternalLink, Loader2, RefreshCw, Trash2 } from "lucide-react"
import { useClosetCopilot } from "@/components/providers/closet-copilot-provider"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { Slider } from "@/components/ui/slider"
import type { ClothingItem, ClothingModel3d } from "@/lib/data"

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

function normalizeModelStatus(status?: string): ClothingModel3d["status"] {
  const normalized = status?.trim().toLowerCase()
  if (!normalized) return "processing"
  if (["queued", "pending", "submitted"].includes(normalized)) return "queued"
  if (["running", "processing", "in_progress", "executing"].includes(normalized)) return "processing"
  if (["success", "succeeded", "done", "completed", "ready"].includes(normalized)) return "ready"
  if (["failed", "error", "cancelled", "canceled", "blocked"].includes(normalized)) return "failed"
  return "processing"
}

function modelStatusLabel(status?: ClothingModel3d["status"]) {
  if (!status || status === "not_requested") return "Not requested"
  if (status === "queued") return "Queued"
  if (status === "processing") return "Processing"
  if (status === "ready") return "Ready"
  if (status === "blocked") return "Blocked"
  return "Failed"
}

export function ItemDetailDrawer({
  item,
  open,
  onRemove,
  onClose,
}: {
  item: ClothingItem | null
  open: boolean
  onRemove: (itemId: string) => void
  onClose: () => void
}) {
  const { updateItem } = useClosetCopilot()
  const [isRefreshingModel, setIsRefreshingModel] = useState(false)

  if (!item) return null

  const refreshModelStatus = async () => {
    if (!item.model3d?.taskId) return

    try {
      setIsRefreshingModel(true)
      const response = await fetch(`/api/wardrobe/model?taskId=${encodeURIComponent(item.model3d.taskId)}`, {
        cache: "no-store",
      })
      const payload = (await response.json()) as {
        error?: string
        status?: string
        modelUrl?: string
        thumbnailUrl?: string
        previewUrl?: string
      }

      if (!response.ok) {
        throw new Error(payload.error ?? "Could not refresh the 3D model status.")
      }

      const status = normalizeModelStatus(payload.status)
      updateItem(item.id, {
        model3d: {
          provider: "tripo",
          status,
          taskId: item.model3d.taskId,
          modelUrl: payload.modelUrl,
          thumbnailUrl: payload.thumbnailUrl,
          previewUrl: payload.previewUrl,
          completedAt: status === "ready" ? new Date().toISOString() : item.model3d.completedAt,
        },
      })
    } catch (error) {
      updateItem(item.id, {
        model3d: {
          provider: "tripo",
          status: "failed",
          taskId: item.model3d.taskId,
          error: error instanceof Error ? error.message : "Could not refresh the 3D model status.",
        },
      })
    } finally {
      setIsRefreshingModel(false)
    }
  }

  return (
    <Sheet open={open} onOpenChange={onClose}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{item.name}</SheetTitle>
          <SheetDescription>
            {item.category} &middot; {item.material}
          </SheetDescription>
        </SheetHeader>

        <div className="space-y-6 p-4">
          <div className="aspect-square overflow-hidden rounded-xl bg-secondary/60">
            {item.image ? (
              <img src={item.image} alt={item.name} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full items-center justify-center">
                <div className="size-24 rounded-xl bg-muted/80" />
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <label className="text-sm font-medium">3D Model</label>
              <Badge variant={item.model3d?.status === "ready" ? "default" : "secondary"}>
                {modelStatusLabel(item.model3d?.status)}
              </Badge>
            </div>
            {item.model3d?.error ? (
              <p className="text-sm text-muted-foreground">{item.model3d.error}</p>
            ) : (
              <p className="text-sm text-muted-foreground">
                {item.model3d?.status === "ready"
                  ? "This item has a generated 3D wardrobe asset."
                  : "3D generation status is tracked here when available."}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {item.model3d?.taskId && item.model3d.status !== "ready" ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  onClick={refreshModelStatus}
                  disabled={isRefreshingModel}
                >
                  {isRefreshingModel ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="size-3.5" />
                  )}
                  Refresh Status
                </Button>
              ) : null}
              {item.model3d?.previewUrl ? (
                <Button type="button" variant="outline" size="sm" className="gap-1.5" asChild>
                  <a href={item.model3d.previewUrl} target="_blank" rel="noreferrer">
                    <ExternalLink className="size-3.5" />
                    Preview
                  </a>
                </Button>
              ) : null}
              {item.model3d?.modelUrl ? (
                <Button type="button" variant="outline" size="sm" className="gap-1.5" asChild>
                  <a href={item.model3d.modelUrl} target="_blank" rel="noreferrer">
                    <ExternalLink className="size-3.5" />
                    Open Model
                  </a>
                </Button>
              ) : null}
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium">Colors</label>
            <div className="flex flex-wrap gap-2">
              {item.colors.map((c) => (
                <div key={c} className="flex items-center gap-1.5">
                  <span
                    className="size-4 rounded-full border"
                    style={{ backgroundColor: colorMap[c.toLowerCase()] || "#d1d5db" }}
                  />
                  <span className="text-sm">{c}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-sm font-medium">Warmth Level</label>
              <span className="text-sm text-muted-foreground">{item.warmth}/10</span>
            </div>
            <Slider defaultValue={[item.warmth]} max={10} step={1} />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-sm font-medium">Formality</label>
              <span className="text-sm text-muted-foreground">{item.formality}/10</span>
            </div>
            <Slider defaultValue={[item.formality]} max={10} step={1} />
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium">Tags</label>
            <div className="flex flex-wrap gap-1.5">
              {item.tags.map((tag) => (
                <Badge key={tag} variant="secondary" className="text-xs font-normal">
                  {tag}
                </Badge>
              ))}
            </div>
          </div>

          <Separator />

          <div className="space-y-2">
            <label className="text-sm font-medium">Wear History</label>
            <div className="flex items-center gap-4 text-sm text-muted-foreground">
              <span>Worn {item.wearCount} times</span>
              <span>
                Last:{" "}
                {new Date(item.lastWorn).toLocaleDateString("en-US", {
                  month: "long",
                  day: "numeric",
                  year: "numeric",
                })}
              </span>
            </div>
          </div>

          <Button
            type="button"
            variant="destructive"
            className="w-full gap-1.5"
            onClick={() => onRemove(item.id)}
          >
            <Trash2 className="size-4" />
            Remove From Closet
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  )
}
