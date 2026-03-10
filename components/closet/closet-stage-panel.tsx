"use client"

import { Layers3, Shirt } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import type { ClothingItem, ClothingModel3d } from "@/lib/data"
import { NativeModelViewer } from "./native-model-viewer"

function modelStatusLabel(status?: ClothingModel3d["status"]) {
  if (!status || status === "not_requested") return "No 3D model"
  if (status === "queued") return "Queued"
  if (status === "processing") return "Generating"
  if (status === "ready") return "3D ready"
  if (status === "blocked") return "Blocked"
  return "Failed"
}

function modelStageMessage(item: ClothingItem) {
  if (!item.model3d || item.model3d.status === "not_requested") {
    return "This item does not have a generated 3D asset yet. Upload it with 3D generation enabled to turn this panel into the live wardrobe stage."
  }

  if (item.model3d.status === "ready" && item.model3d.modelUrl) {
    return "This item has a native in-app 3D render now, so the garment can stay inside your closet flow instead of bouncing out to the provider preview."
  }

  if (item.model3d.status === "ready") {
    return "The GLB model is loaded directly in the app. This is the right base for a Fortnite-style wardrobe stage with camera movement, outfits, and transitions."
  }

  if (item.model3d.status === "blocked") {
    return item.model3d.error ?? "3D generation is blocked until storage uploads are available for this item."
  }

  if (item.model3d.status === "failed") {
    return item.model3d.error ?? "The provider could not generate a model for this garment."
  }

  return "The 3D model is still being generated. Keep this item selected and refresh its status from the details drawer."
}

export function ClosetStagePanel({
  item,
  onOpenDetails,
}: {
  item: ClothingItem | null
  onOpenDetails: () => void
}) {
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

  const hasInteractiveModel = item.model3d?.status === "ready" && Boolean(item.model3d.modelUrl)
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

            <p className="text-sm leading-6 text-muted-foreground">{modelStageMessage(item)}</p>

            <div className="flex flex-wrap gap-2">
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
