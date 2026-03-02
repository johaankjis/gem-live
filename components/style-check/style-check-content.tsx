"use client"

import { useState } from "react"
import {
  Upload,
  Camera,
  Sparkles,
  Bookmark,
  LayoutGrid,
  ArrowRight,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import { cn } from "@/lib/utils"

type CheckState = "upload" | "analyzing" | "results"

const scores = {
  overall: 78,
  fit: 85,
  colorHarmony: 72,
  occasionMatch: 80,
  weatherApprop: 65,
}

const recommendations = [
  "Swap sneakers for loafers to elevate formality",
  "Add a light outerwear layer for the current temperature",
  "Consider a belt to tie the outfit together",
  "Roll sleeves slightly for a more relaxed business casual look",
]

const alternatives = [
  { name: "Brown Leather Boots", reason: "Better formality match" },
  { name: "Charcoal Wool Blazer", reason: "Adds needed warmth" },
  { name: "Navy Chinos", reason: "Stronger color harmony" },
]

export function StyleCheckContent() {
  const [state, setState] = useState<CheckState>("upload")

  const startAnalysis = () => {
    setState("analyzing")
    setTimeout(() => setState("results"), 2500)
  }

  return (
    <div className="p-4 md:p-6 lg:p-8 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Style Check</h1>
        <p className="text-sm text-muted-foreground">
          Upload an outfit photo and get AI feedback on your look
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left: Upload */}
        <div className="space-y-4">
          <Card className={cn("min-h-[400px] flex flex-col", state === "upload" && "border-dashed border-2")}>
            {state === "upload" ? (
              <CardContent className="flex-1 flex flex-col items-center justify-center text-center py-12">
                <div className="size-16 rounded-2xl bg-secondary flex items-center justify-center mb-4">
                  <Camera className="size-7 text-muted-foreground" />
                </div>
                <p className="font-medium mb-1">Upload your outfit photo</p>
                <p className="text-sm text-muted-foreground mb-5 max-w-sm">
                  Stand back for a full-length photo. Good lighting helps our AI give better feedback.
                </p>
                <div className="flex gap-2">
                  <Button onClick={startAnalysis} className="gap-1.5">
                    <Upload className="size-3.5" />
                    Upload Photo
                  </Button>
                  <Button variant="outline" onClick={startAnalysis} className="gap-1.5">
                    <Camera className="size-3.5" />
                    Take Selfie
                  </Button>
                </div>
              </CardContent>
            ) : (
              <CardContent className="flex-1 flex items-center justify-center py-8">
                <div className="w-full max-w-xs aspect-[3/4] rounded-xl bg-secondary/60 flex items-center justify-center">
                  <div className="size-20 rounded-xl bg-muted/80" />
                </div>
              </CardContent>
            )}
          </Card>
        </div>

        {/* Right: Feedback */}
        <div className="space-y-4">
          {state === "analyzing" && (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-16 text-center">
                <div className="size-12 rounded-full bg-accent/20 flex items-center justify-center mb-4 animate-pulse">
                  <Sparkles className="size-5 text-accent" />
                </div>
                <p className="font-medium mb-2">Analyzing your outfit...</p>
                <p className="text-sm text-muted-foreground mb-4">
                  Checking fit, color harmony, and more
                </p>
                <Progress value={60} className="w-48 h-1.5" />
              </CardContent>
            </Card>
          )}

          {state === "results" && (
            <>
              {/* Score Card */}
              <Card>
                <CardHeader>
                  <CardTitle className="text-base flex items-center gap-2">
                    <Sparkles className="size-4 text-accent" />
                    Overall Score
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex items-center gap-4">
                    <div className="relative size-20 shrink-0">
                      <svg className="size-20 -rotate-90" viewBox="0 0 36 36">
                        <path
                          className="text-secondary"
                          d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="3"
                        />
                        <path
                          className="text-accent"
                          d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="3"
                          strokeDasharray={`${scores.overall}, 100`}
                          strokeLinecap="round"
                        />
                      </svg>
                      <span className="absolute inset-0 flex items-center justify-center text-xl font-semibold">
                        {scores.overall}
                      </span>
                    </div>
                    <div className="flex-1 space-y-2">
                      <ScoreBar label="Fit" value={scores.fit} />
                      <ScoreBar label="Color Harmony" value={scores.colorHarmony} />
                      <ScoreBar label="Occasion" value={scores.occasionMatch} />
                      <ScoreBar label="Weather" value={scores.weatherApprop} />
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Recommendations */}
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Recommendations</CardTitle>
                </CardHeader>
                <CardContent>
                  <ul className="space-y-2">
                    {recommendations.map((rec, i) => (
                      <li key={i} className="flex items-start gap-2 text-sm">
                        <ArrowRight className="size-3.5 text-accent mt-0.5 shrink-0" />
                        <span>{rec}</span>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>

              {/* Suggested Alternatives */}
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Suggested Alternatives</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="space-y-2">
                    {alternatives.map((alt) => (
                      <div key={alt.name} className="flex items-center gap-3 p-2.5 rounded-lg bg-secondary/50">
                        <div className="size-10 rounded-lg bg-muted shrink-0" />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium">{alt.name}</p>
                          <p className="text-xs text-muted-foreground">{alt.reason}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>

              {/* Actions */}
              <div className="flex flex-wrap gap-2">
                <Button className="gap-1.5">
                  <Sparkles className="size-3.5" />
                  Ask Copilot
                </Button>
                <Button variant="outline" className="gap-1.5">
                  <LayoutGrid className="size-3.5" />
                  Generate Outfit Board
                </Button>
                <Button variant="outline" className="gap-1.5">
                  <Bookmark className="size-3.5" />
                  Save as Outfit
                </Button>
              </div>
            </>
          )}

          {state === "upload" && (
            <Card className="border-0 bg-secondary/30">
              <CardContent className="py-12 text-center">
                <p className="text-sm text-muted-foreground">
                  Upload a photo to see AI-powered style feedback with scores on fit, color harmony, occasion match, and weather appropriateness.
                </p>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}

function ScoreBar({ label, value }: { label: string; value: number }) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium">{value}</span>
      </div>
      <Progress value={value} className="h-1.5" />
    </div>
  )
}
