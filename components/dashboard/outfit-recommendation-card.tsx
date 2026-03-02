"use client"

import { Bookmark, ArrowLeftRight, Check } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import type { ClothingItem } from "@/lib/data"

type OutfitItem = {
  type: string
  item: ClothingItem
}

type Recommendation = {
  name: string
  chips: string[]
  items: OutfitItem[]
}

export function OutfitRecommendationCard({
  recommendation,
}: {
  recommendation: Recommendation
}) {
  return (
    <Card className="group hover:shadow-md transition-shadow">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{recommendation.name}</CardTitle>
        <div className="flex flex-wrap gap-1">
          {recommendation.chips.map((chip) => (
            <Badge key={chip} variant="secondary" className="text-[11px] font-normal">
              {chip}
            </Badge>
          ))}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {/* Outfit collage placeholder */}
        <div className="grid grid-cols-2 gap-1.5">
          {recommendation.items.map((entry) => (
            <div
              key={entry.type}
              className="aspect-square rounded-lg bg-secondary/60 flex flex-col items-center justify-center gap-1 p-2"
            >
              <div className="size-8 rounded-md bg-muted" />
              <span className="text-[10px] text-muted-foreground font-medium">
                {entry.item.name}
              </span>
            </div>
          ))}
        </div>

        {/* Item list */}
        <div className="space-y-1.5">
          {recommendation.items.map((entry) => (
            <div key={entry.type} className="flex items-center gap-2 text-xs">
              <span className="text-muted-foreground w-16 shrink-0">{entry.type}</span>
              <span className="font-medium truncate">{entry.item.name}</span>
              <div className="flex gap-0.5 ml-auto">
                {entry.item.colors.map((c) => (
                  <span
                    key={c}
                    className="size-2.5 rounded-full border"
                    style={{
                      backgroundColor:
                        c.toLowerCase() === "white"
                          ? "#f5f5f5"
                          : c.toLowerCase() === "black"
                          ? "#1a1a1a"
                          : c.toLowerCase() === "navy"
                          ? "#1e3a5f"
                          : c.toLowerCase() === "grey"
                          ? "#9ca3af"
                          : c.toLowerCase() === "brown"
                          ? "#8b4513"
                          : c.toLowerCase() === "blue"
                          ? "#3b82f6"
                          : c.toLowerCase() === "charcoal"
                          ? "#36454f"
                          : c.toLowerCase() === "olive"
                          ? "#6b8e23"
                          : "#d1d5db",
                    }}
                    title={c}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1.5 pt-1">
          <Button size="sm" className="flex-1 gap-1.5 text-xs h-8">
            <Check className="size-3" />
            Wear This
          </Button>
          <Button size="sm" variant="outline" className="gap-1.5 text-xs h-8">
            <ArrowLeftRight className="size-3" />
            Swap
          </Button>
          <Button size="icon-sm" variant="outline" aria-label="Save outfit">
            <Bookmark className="size-3.5" />
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
