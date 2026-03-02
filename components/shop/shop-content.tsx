"use client"

import { useState } from "react"
import {
  ShoppingBag,
  TrendingUp,
  Upload,
  Heart,
  Eye,
  AlertTriangle,
  Sparkles,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import { Slider } from "@/components/ui/slider"
import { Separator } from "@/components/ui/separator"
import { wardrobeGaps, shoppingRecommendations } from "@/lib/data"

const coverageData = [
  { label: "Casual", value: 85 },
  { label: "Business", value: 60 },
  { label: "Formal", value: 35 },
  { label: "Cold Weather", value: 70 },
  { label: "Rain", value: 25 },
]

export function ShopContent() {
  const [budget, setBudget] = useState([150])
  const [wishlist, setWishlist] = useState<string[]>(["s1"])

  const toggleWishlist = (id: string) => {
    setWishlist((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    )
  }

  return (
    <div className="p-4 md:p-6 lg:p-8 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Shop Smarter</h1>
        <p className="text-sm text-muted-foreground">
          AI-powered recommendations to fill gaps in your wardrobe
        </p>
      </div>

      {/* Wardrobe Gaps */}
      <Card className="border-0 bg-secondary/30">
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <AlertTriangle className="size-4 text-accent" />
            Wardrobe Gaps
          </CardTitle>
          <CardDescription>
            Areas where your wardrobe could be stronger
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {wardrobeGaps.map((gap) => (
              <div key={gap.category} className="flex items-center gap-2 rounded-lg border bg-background p-3 flex-1 min-w-[200px]">
                <div className="size-2 rounded-full bg-accent shrink-0" />
                <div>
                  <p className="text-sm font-medium">{gap.category}</p>
                  <p className="text-xs text-muted-foreground">{gap.description}</p>
                </div>
                <Badge variant="outline" className="ml-auto text-[10px] shrink-0">
                  {gap.priority}
                </Badge>
              </div>
            ))}
          </div>

          {/* Coverage Chart */}
          <div className="space-y-2">
            <p className="text-sm font-medium">Wardrobe Coverage</p>
            <div className="space-y-2">
              {coverageData.map((d) => (
                <div key={d.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">{d.label}</span>
                    <span className="font-medium">{d.value}%</span>
                  </div>
                  <Progress value={d.value} className="h-1.5" />
                </div>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* High ROI Purchases */}
      <div className="space-y-3">
        <h2 className="text-lg font-semibold tracking-tight flex items-center gap-2">
          <TrendingUp className="size-4 text-accent" />
          High ROI Purchases
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {shoppingRecommendations.map((rec) => (
            <Card key={rec.id} className="group hover:shadow-md transition-shadow">
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between">
                  <CardTitle className="text-base">{rec.name}</CardTitle>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    onClick={() => toggleWishlist(rec.id)}
                    aria-label={wishlist.includes(rec.id) ? "Remove from wishlist" : "Add to wishlist"}
                  >
                    <Heart
                      className={`size-4 ${wishlist.includes(rec.id) ? "fill-accent text-accent" : ""}`}
                    />
                  </Button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Badge className="text-[10px] bg-accent/15 text-accent border-0">
                    +{rec.outfitROI} combinations
                  </Badge>
                  <Badge variant="secondary" className="text-[10px] font-normal">
                    Matches {rec.matchPercent}% of closet
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {/* Placeholder image */}
                <div className="aspect-[4/3] rounded-lg bg-secondary/60 flex items-center justify-center">
                  <ShoppingBag className="size-8 text-muted-foreground/40" />
                </div>

                <p className="text-sm text-muted-foreground leading-relaxed">{rec.reason}</p>

                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">Price range</span>
                  <span className="font-medium">{rec.priceRange}</span>
                </div>

                <div className="flex gap-1.5">
                  <Button size="sm" variant="outline" className="flex-1 text-xs h-8 gap-1.5">
                    <Eye className="size-3" />
                    See Examples
                  </Button>
                  <Button
                    size="sm"
                    className="flex-1 text-xs h-8 gap-1.5"
                    variant={wishlist.includes(rec.id) ? "secondary" : "default"}
                    onClick={() => toggleWishlist(rec.id)}
                  >
                    <Heart className="size-3" />
                    {wishlist.includes(rec.id) ? "Wishlisted" : "Wishlist"}
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>

      <Separator />

      {/* Budget + Wishlist */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Budget</CardTitle>
            <CardDescription>Set your monthly clothing budget</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">$0</span>
                <span className="text-lg font-semibold">${budget[0]}</span>
                <span className="text-sm text-muted-foreground">$300</span>
              </div>
              <Slider value={budget} onValueChange={setBudget} max={300} step={10} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Upload Product Screenshot</CardTitle>
            <CardDescription>Get AI fit analysis for any product</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col items-center justify-center py-8 border-2 border-dashed rounded-lg text-center">
              <Upload className="size-6 text-muted-foreground mb-2" />
              <p className="text-sm font-medium mb-1">Drop a product screenshot</p>
              <p className="text-xs text-muted-foreground">
                AI will tell you if it fits your wardrobe
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
