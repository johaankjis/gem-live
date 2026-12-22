"use client"

import { useEffect, useState } from "react"
import { Layers3, Loader2, RefreshCw, Shirt } from "lucide-react"
import { useClosetCopilot } from "@/components/providers/closet-copilot-provider"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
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
  if (!status || status === "not_requested") return "No 3D model"
  if (status === "queued") return "Queued"
  if (status === "processing") return "Generating"
  if (status === "ready") return "3D ready"
  if (status === "blocked") return "Blocked"
  return "Failed"
}

export function ClosetStagePanel({
  item,
  onOpenDetails,
}: {
  item: ClothingItem | null
  onOpenDetails: () => void
}) {
  const { updateItem } = useClosetCopilot()
  const [isRefreshingModel, setIsRefreshingModel] = useState(false)
  const [refreshedTaskKey, setRefreshedTaskKey] = useState<string | null>(null)
  const [refreshFailure, setRefreshFailure] = useState<{ taskKey: string | null; message: string } | null>(null)

  const taskKey = item?.model3d?.provider === "tripo" && item.model3d.taskId ? `${item.id}:${item.model3d.taskId}` : null
  const refreshError = refreshFailure?.taskKey === taskKey ? refreshFailure.message : item?.model3d?.error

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
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Each selection must refresh its expiring provider asset, including when returning to a previous task.
    setRefreshedTaskKey(null)
  }, [taskKey])

  useEffect(() => {
    if (!item?.model3d?.taskId) return
    if (item.model3d.provider !== "tripo") return
    if (isRefreshingModel) return

    // eslint-disable-next-line react-hooks/set-state-in-effect -- Provider polling exposes its in-flight status immediately when the selection changes.
    void refreshModelStatus()
  }, [item?.id, item?.model3d?.provider, item?.model3d?.taskId])

  if (!item) {
    return (
      <aside className="hidden xl:block xl:sticky xl:top-6">
        <div className="overflow-hidden rounded-[28px] border bg-card shadow-sm">
          <div className="flex aspect-[4/5] flex-col items-center justify-center gap-4 bg-gradient-to-br from-secondary via-background to-secondary/70 p-8 text-center">
            <div className="flex size-16 items-center justify-center rounded-2xl border bg-background/80">
              <Layers3 className="size-7 text-muted-foreground" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium">Select an item to open the wardrobe stage</p>
              <p className="text-sm text-muted-foreground">
                This desktop panel is the right place to render the selected dress like a character preview slot.
              </p>
            </div>
          </div>
        </div>
      </aside>
    )
  }

  const hasInteractiveModel =
    item.model3d?.status === "ready" &&
    Boolean(item.model3d.modelUrl) &&
    (!taskKey || refreshedTaskKey === taskKey)
  const stageImage = item.model3d?.thumbnailUrl ?? item.image

  return (
    <aside className="hidden xl:block xl:sticky xl:top-6">
      <div className="overflow-hidden rounded-[28px] border bg-card shadow-sm">
        <div className="relative overflow-hidden border-b bg-gradient-to-br from-background via-secondary/70 to-secondary p-5">
          {stageImage ? (
            <img
              src={stageImage}
              alt=""
              aria-hidden="true"
              className="absolute inset-0 h-full w-full scale-110 object-cover opacity-15 blur-3xl"
            />
          ) : null}

          <div className="relative space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-[0.32em] text-muted-foreground">
                  Wardrobe Stage
                </p>
                <h2 className="mt-2 text-3xl font-semibold tracking-tight">{item.name}</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {item.category} · {item.material}
                </p>
              </div>
              <Badge variant={item.model3d?.status === "ready" ? "default" : "secondary"}>
                {modelStatusLabel(item.model3d?.status)}
              </Badge>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-2xl border bg-background/80 p-3">
                <p className="text-[11px] uppercase tracking-[0.24em] text-muted-foreground">Season</p>
                <p className="mt-1 text-sm font-medium">{item.season}</p>
              </div>
              <div className="rounded-2xl border bg-background/80 p-3">
                <p className="text-[11px] uppercase tracking-[0.24em] text-muted-foreground">Warmth</p>
                <p className="mt-1 text-sm font-medium">{item.warmth}/10</p>
              </div>
              <div className="rounded-2xl border bg-background/80 p-3">
                <p className="text-[11px] uppercase tracking-[0.24em] text-muted-foreground">Wears</p>
                <p className="mt-1 text-sm font-medium">{item.wearCount}</p>
              </div>
            </div>

            <div className="overflow-hidden rounded-[24px] border bg-background/90 shadow-inner">
              <div className="relative aspect-[4/5] bg-[radial-gradient(circle_at_top,_rgba(255,255,255,0.24),_transparent_45%),linear-gradient(180deg,rgba(255,255,255,0.02),rgba(0,0,0,0.08))]">
                {hasInteractiveModel ? (
                  <NativeModelViewer
                    src={item.model3d?.modelUrl ?? ""}
                    alt={`${item.name} 3D model`}
                    poster={stageImage}
                    className="relative h-full w-full"
                  />
                ) : stageImage ? (
                  <img src={stageImage} alt={item.name} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full items-center justify-center bg-secondary/50">
                    <div className="flex flex-col items-center gap-3 text-center">
                      <div className="flex size-16 items-center justify-center rounded-2xl border bg-background">
                        <Shirt className="size-7 text-muted-foreground" />
                      </div>
                      <p className="text-sm text-muted-foreground">No 3D render available for this item yet.</p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {refreshError ? <p role="status" className="text-sm text-muted-foreground">{refreshError}</p> : null}
            <div className="flex flex-wrap gap-2">
              {item.model3d?.taskId ? (
                <Button type="button" size="sm" variant="outline" onClick={refreshModelStatus} disabled={isRefreshingModel}>
                  {isRefreshingModel ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
                  Refresh Model
                </Button>
              ) : null}
              <Button type="button" size="sm" onClick={onOpenDetails}>
                Open Details
              </Button>
            </div>
          </div>
        </div>
      </div>
    </aside>
  )
}
