"use client"

import { Loader2, RefreshCw, Trash2 } from "lucide-react"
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
import type { ClothingItem, ClothingModel3d } from "@/lib/data"
import { NativeModelViewer } from "./native-model-viewer"

import { useGarmentModelRefresh } from "./use-garment-model-refresh"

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
  const {
    canRefresh,
    canRenderInteractiveModel,
    isRefreshingModel,
    refreshError,
    refreshModelStatus,
  } = useGarmentModelRefresh(item, open)

  if (!item) return null

  const model = item.model3d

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
              {canRefresh ? (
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
