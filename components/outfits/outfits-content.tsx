"use client"

import {
  Check,
  Pencil,
  Copy,
  Sparkles,
  GripVertical,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { cn } from "@/lib/utils"
import { weeklyPlan, type ClothingItem, type Outfit } from "@/lib/data"
import { useClosetCopilot } from "@/components/providers/closet-copilot-provider"

const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]

export function OutfitsContent() {
  const { outfits, items, markOutfitWorn } = useClosetCopilot()

  return (
    <div className="p-4 md:p-6 lg:p-8 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Outfits</h1>
        <p className="text-sm text-muted-foreground">
          Manage your saved outfits and plan your week
        </p>
      </div>

      <Tabs defaultValue="saved" className="space-y-4">
        <TabsList>
          <TabsTrigger value="saved">Saved Outfits</TabsTrigger>
          <TabsTrigger value="history">Outfit History</TabsTrigger>
          <TabsTrigger value="weekly">Weekly Plan</TabsTrigger>
        </TabsList>

        <TabsContent value="saved" className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {outfits.map((outfit) => (
              <OutfitCard
                key={outfit.id}
                outfit={outfit}
                items={items}
                onWear={() => markOutfitWorn(outfit.id)}
              />
            ))}
          </div>
        </TabsContent>

        <TabsContent value="history" className="space-y-4">
          <div className="space-y-2">
            {outfits
              .filter((o) => o.lastWorn)
              .sort((a, b) => new Date(b.lastWorn!).getTime() - new Date(a.lastWorn!).getTime())
              .map((outfit) => (
                <Card key={outfit.id} className="py-3">
                  <CardContent className="flex items-center gap-3">
                    <div className="grid grid-cols-2 gap-0.5 size-12 shrink-0">
                      {outfit.items.slice(0, 4).map((_, i) => (
                        <div key={i} className="rounded bg-secondary/60" />
                      ))}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{outfit.name}</p>
                      <p className="text-xs text-muted-foreground">
                        Worn {new Date(outfit.lastWorn!).toLocaleDateString("en-US", {
                          weekday: "long",
                          month: "short",
                          day: "numeric",
                        })}
                      </p>
                    </div>
                    <div className="flex gap-1">
                      {outfit.tags.map((tag) => (
                        <Badge key={tag} variant="secondary" className="text-[10px] py-0 font-normal">
                          {tag}
                        </Badge>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              ))}
          </div>
        </TabsContent>

        <TabsContent value="weekly" className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium text-muted-foreground">March 2 - 8, 2026</h3>
            <Button size="sm" className="gap-1.5">
              <Sparkles className="size-3.5" />
              Auto-fill Week
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-3">
            {days.map((day) => {
              const outfitId = weeklyPlan[day]
              const outfit = outfitId ? outfits.find((o) => o.id === outfitId) : null

              return (
                <Card
                  key={day}
                  className={cn(
                    "min-h-[160px]",
                    !outfit && "border-dashed"
                  )}
                >
                  <CardHeader className="pb-2">
                    <CardTitle className="text-xs font-medium text-muted-foreground">
                      {day}
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    {outfit ? (
                      <div className="space-y-2">
                        <div className="grid grid-cols-2 gap-1 aspect-square max-w-[100px]">
                          {outfit.items.slice(0, 4).map((itemId, i) => {
                            const resolvedItem = items.find((entry) => entry.id === itemId)
                            return (
                              <div
                                key={i}
                                className="rounded bg-secondary/60 flex items-center justify-center"
                                title={resolvedItem?.name}
                              >
                                <div className="size-3 rounded-sm bg-muted" />
                              </div>
                            )
                          })}
                        </div>
                        <p className="text-xs font-medium leading-tight truncate">
                          {outfit.name}
                        </p>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center justify-center h-20 text-center">
                        <GripVertical className="size-4 text-muted-foreground/40 mb-1" />
                        <p className="text-[10px] text-muted-foreground">
                          Drag outfit here
                        </p>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )
            })}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}

function OutfitCard({
  outfit,
  items,
  onWear,
}: {
  outfit: Outfit
  items: ClothingItem[]
  onWear: () => void
}) {
  return (
    <Card className="group hover:shadow-md transition-shadow">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{outfit.name}</CardTitle>
        <div className="flex flex-wrap gap-1">
          {outfit.tags.map((tag) => (
            <Badge key={tag} variant="secondary" className="text-[10px] py-0 font-normal">
              {tag}
            </Badge>
          ))}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {/* Collage */}
        <div className="grid grid-cols-2 gap-1.5">
          {outfit.items.slice(0, 4).map((itemId, i) => {
            const item = items.find((entry) => entry.id === itemId)
            return (
              <div
                key={i}
                className="aspect-square rounded-lg bg-secondary/60 flex flex-col items-center justify-center gap-1 p-2"
              >
                <div className="size-6 rounded-md bg-muted" />
                <span className="text-[9px] text-muted-foreground font-medium truncate w-full text-center">
                  {item?.name || "Item"}
                </span>
              </div>
            )
          })}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1.5">
          <Button size="sm" className="flex-1 gap-1.5 text-xs h-8" onClick={onWear}>
            <Check className="size-3" />
            Wear
          </Button>
          <Button size="icon-sm" variant="outline" aria-label="Edit outfit">
            <Pencil className="size-3.5" />
          </Button>
          <Button size="icon-sm" variant="outline" aria-label="Duplicate outfit">
            <Copy className="size-3.5" />
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
