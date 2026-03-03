"use client"

import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Slider } from "@/components/ui/slider"
import { Separator } from "@/components/ui/separator"
import { Trash2 } from "lucide-react"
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
  if (!item) return null

  return (
    <Sheet open={open} onOpenChange={onClose}>
      <SheetContent className="w-full sm:max-w-md overflow-y-auto">
        <SheetHeader>
          <SheetTitle>{item.name}</SheetTitle>
          <SheetDescription>{item.category} &middot; {item.material}</SheetDescription>
        </SheetHeader>

        <div className="p-4 space-y-6">
          {/* Image */}
          <div className="aspect-square rounded-xl bg-secondary/60 flex items-center justify-center">
            <div className="size-24 rounded-xl bg-muted/80" />
          </div>

          {/* Colors */}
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

          {/* Warmth */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-sm font-medium">Warmth Level</label>
              <span className="text-sm text-muted-foreground">{item.warmth}/10</span>
            </div>
            <Slider defaultValue={[item.warmth]} max={10} step={1} />
          </div>

          {/* Formality */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-sm font-medium">Formality</label>
              <span className="text-sm text-muted-foreground">{item.formality}/10</span>
            </div>
            <Slider defaultValue={[item.formality]} max={10} step={1} />
          </div>

          {/* Tags */}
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

          {/* Stats */}
          <div className="space-y-2">
            <label className="text-sm font-medium">Wear History</label>
            <div className="flex items-center gap-4 text-sm text-muted-foreground">
              <span>Worn {item.wearCount} times</span>
              <span>Last: {new Date(item.lastWorn).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}</span>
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
