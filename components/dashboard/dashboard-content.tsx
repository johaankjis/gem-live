"use client"

import { useState } from "react"
import Link from "next/link"
import {
  CloudRain,
  Thermometer,
  Wind,
  Sparkles,
  ScanLine,
  CheckCircle,
  Video,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import { OutfitRecommendationCard } from "./outfit-recommendation-card"
import { AICopilotPanel } from "@/components/ai-copilot-panel"
import { clothingItems } from "@/lib/data"

const occasions = ["Casual", "Business Casual", "Formal", "Date Night", "Gym"]

const recommendations = [
  {
    name: "Clean Business Casual",
    chips: ["Warm", "Rain-safe", "Smart casual"],
    items: [
      { type: "Top", item: clothingItems[1] },
      { type: "Bottom", item: clothingItems[2] },
      { type: "Shoes", item: clothingItems[9] },
      { type: "Outerwear", item: clothingItems[7] },
    ],
  },
  {
    name: "Layered Street",
    chips: ["Casual", "Warm", "Layered"],
    items: [
      { type: "Top", item: clothingItems[0] },
      { type: "Bottom", item: clothingItems[6] },
      { type: "Shoes", item: clothingItems[3] },
      { type: "Outerwear", item: clothingItems[5] },
    ],
  },
  {
    name: "Smart Evening",
    chips: ["Polished", "Date-ready", "Warm"],
    items: [
      { type: "Top", item: clothingItems[8] },
      { type: "Bottom", item: clothingItems[2] },
      { type: "Shoes", item: clothingItems[4] },
      { type: "Outerwear", item: clothingItems[7] },
    ],
  },
]

export function DashboardContent() {
  const [selectedOccasion, setSelectedOccasion] = useState("Casual")

  return (
    <div className="flex flex-1 h-[calc(100vh-3.5rem)]">
      <div className="flex-1 overflow-y-auto">
        <div className="p-4 md:p-6 lg:p-8 space-y-6">
          {/* Hero Card */}
          <Card className="border-0 bg-secondary/30">
            <CardHeader>
              <div className="flex flex-col gap-1">
                <CardTitle className="text-2xl md:text-3xl font-semibold tracking-tight font-sans">
                  Good morning, Johaan
                </CardTitle>
                <p className="text-muted-foreground text-sm">
                  Here are your best outfit options for today.
                </p>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Weather */}
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  <Thermometer className="size-4" />
                  <span>54&deg;F</span>
                </div>
                <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  <CloudRain className="size-4" />
                  <span>Light Rain</span>
                </div>
                <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  <Wind className="size-4" />
                  <span>8 mph</span>
                </div>
              </div>

              {/* Occasion selector */}
              <div className="flex flex-wrap gap-1.5">
                {occasions.map((occ) => (
                  <button
                    key={occ}
                    onClick={() => setSelectedOccasion(occ)}
                    className={cn(
                      "px-3 py-1.5 text-xs font-medium rounded-full border transition-colors",
                      selectedOccasion === occ
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-background text-muted-foreground border-border hover:border-foreground/20"
                    )}
                  >
                    {occ}
                  </button>
                ))}
              </div>

              {/* Quick actions */}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" className="gap-1.5">
                  <Sparkles className="size-3.5" />
                  Get Outfit Ideas
                </Button>
                <Button size="sm" variant="outline" className="gap-1.5" asChild>
                  <Link href="/style-check">
                    <CheckCircle className="size-3.5" />
                    Style Check
                  </Link>
                </Button>
                <Button size="sm" variant="outline" className="gap-1.5" asChild>
                  <Link href="/scan">
                    <ScanLine className="size-3.5" />
                    Scan Closet
                  </Link>
                </Button>
                <Button size="sm" variant="outline" className="gap-1.5" asChild>
                  <Link href="/live-vision">
                    <Video className="size-3.5" />
                    Start Live Vision
                  </Link>
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Outfit Recommendations */}
          <div className="space-y-3">
            <h2 className="text-lg font-semibold tracking-tight">Recommended for Today</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {recommendations.map((rec) => (
                <OutfitRecommendationCard key={rec.name} recommendation={rec} />
              ))}
            </div>
          </div>

          {/* Quick Stats */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Card className="py-4">
              <CardContent className="text-center">
                <p className="text-2xl font-semibold">{clothingItems.length}</p>
                <p className="text-xs text-muted-foreground">Total Items</p>
              </CardContent>
            </Card>
            <Card className="py-4">
              <CardContent className="text-center">
                <p className="text-2xl font-semibold">4</p>
                <p className="text-xs text-muted-foreground">Saved Outfits</p>
              </CardContent>
            </Card>
            <Card className="py-4">
              <CardContent className="text-center">
                <p className="text-2xl font-semibold">3</p>
                <p className="text-xs text-muted-foreground">Wardrobe Gaps</p>
              </CardContent>
            </Card>
            <Card className="py-4">
              <CardContent className="text-center">
                <p className="text-2xl font-semibold">85</p>
                <p className="text-xs text-muted-foreground">Style Score</p>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>

      {/* AI Copilot Panel - desktop only */}
      <AICopilotPanel className="hidden lg:flex w-80 xl:w-96 shrink-0" />
    </div>
  )
}
