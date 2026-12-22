"use client"

import { useEffect, useState } from "react"
import { Loader2, RefreshCw, Trash2 } from "lucide-react"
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
import { firebaseAuth } from "@/lib/firebase/client"
import type { ClothingItem, ClothingModel3d } from "@/lib/data"
import { NativeModelViewer } from "./native-model-viewer"

// Attach the signed-in user's Firebase ID token (when available) so the
// task-polling route can verify ownership. Never put tokens in the URL.
async function authHeaders(): Promise<Record<string, string>> {
  const token = await firebaseAuth?.currentUser?.getIdToken().catch(() => undefined)
  return token ? { Authorization: `Bearer ${token}` } : {}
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
  const [refreshedTaskKey, setRefreshedTaskKey] = useState<string | null>(null)
  const [refreshFailure, setRefreshFailure] = useState<{ taskKey: string | null; message: string } | null>(null)
  const taskKey = item?.model3d?.provider === "tripo" && item.model3d.taskId ? `${item.id}:${item.model3d.taskId}` : null
  const refreshError = refreshFailure?.taskKey === taskKey ? refreshFailure.message : item?.model3d?.error
  const model = item?.model3d
  const canRenderInteractiveModel = !taskKey || refreshedTaskKey === taskKey

  const refreshModelStatus = async () => {
    if (!item?.model3d?.taskId) return

    try {
      setIsRefreshingModel(true)
      setRefreshFailure(null)
      const response = await fetch(`/api/wardrobe/model?taskId=${encodeURIComponent(item.model3d.taskId)}`, {
        cache: "no-store",
        headers: await authHeaders(),
      })
      const payload = (await response.json()) as {
        error?: string
        provider?: ClothingModel3d["provider"]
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
          provider: payload.provider ?? item.model3d.provider,
          status,
          taskId: item.model3d.taskId,
          modelUrl: payload.modelUrl,
          thumbnailUrl: payload.thumbnailUrl,
          previewUrl: payload.previewUrl,
          error: payload.error,
          completedAt: status === "ready" ? new Date().toISOString() : item.model3d.completedAt,
        },
      })
      if (item.model3d.provider === "tripo") {
        setRefreshedTaskKey(`${item.id}:${item.model3d.taskId}`)
      }
    } catch (error) {
      setRefreshFailure({
        taskKey,
        message: error instanceof Error ? error.message : "Could not refresh the 3D model status.",
      })
    } finally {
      setIsRefreshingModel(false)
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Each selection (and each reopen) must refresh its expiring provider asset before the interactive model renders, matching the stage panel's gating.
    setRefreshedTaskKey(null)
  }, [taskKey, open])

  useEffect(() => {
    if (!open) return
    if (!item?.model3d?.taskId) return
    if (item.model3d.provider !== "tripo") return
    if (isRefreshingModel) return

    // eslint-disable-next-line react-hooks/set-state-in-effect -- Provider polling exposes its in-flight status immediately when the selection changes.
    void refreshModelStatus()
  }, [open, item?.id, item?.model3d?.provider, item?.model3d?.taskId])

  if (!item) return null

  return (
    <Sheet open={open} onOpenChange={onClose}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{item.name}</SheetTitle>
          <SheetDescription>{item.category}</SheetDescription>
        </SheetHeader>

        <div className="space-y-6 p-4">
          <div className="aspect-square overflow-hidden rounded-xl bg-secondary/60">
            {canRenderInteractiveModel && model?.status === "ready" && model.modelUrl ? (
              <NativeModelViewer
                src={model.modelUrl}
                alt={`${item.name} 3D model`}
                poster={model.thumbnailUrl ?? item.image}
                className="relative h-full w-full"
              />
            ) : item.image ? (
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
            {refreshError ? (
              <p role="status" className="text-sm text-muted-foreground">{refreshError}</p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {item.model3d?.taskId ? (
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
