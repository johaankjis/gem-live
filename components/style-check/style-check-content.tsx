"use client"

import { useRef, useState, type ChangeEvent } from "react"
import Image from "next/image"
import {
  Upload,
  Camera,
  Sparkles,
  ArrowRight,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { cn } from "@/lib/utils"
import { toast } from "@/hooks/use-toast"

type CheckState = "upload" | "analyzing" | "results"

type StyleScores = {
  overall: number
  fit: number
  colorHarmony: number
  occasionMatch: number
  weatherApprop: number
}

export function StyleCheckContent() {
  const [state, setState] = useState<CheckState>("upload")
  const [scores, setScores] = useState<StyleScores | null>(null)
  const [recommendations, setRecommendations] = useState<string[]>([])
  const [alternatives, setAlternatives] = useState<Array<{ name: string; reason: string }>>([])
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const startAnalysis = async (file: File) => {
    const reader = new FileReader()
    reader.onload = async () => {
      try {
        const imageDataUrl = reader.result as string
        setPreviewUrl(imageDataUrl)
        setScores(null)
        setRecommendations([])
        setAlternatives([])
        setState("analyzing")

        const response = await fetch("/api/style-check", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            imageDataUrl,
            occasion: "Business Casual",
            weather: "Mild rain",
          }),
        })

        const payload = (await response.json()) as {
          error?: string
          scores?: StyleScores
          recommendations?: string[]
          alternatives?: Array<{ name: string; reason: string }>
        }

        if (!response.ok) {
          throw new Error(payload.error ?? "Failed to analyze outfit")
        }

        setScores(payload.scores ?? null)
        setRecommendations(Array.isArray(payload.recommendations) ? payload.recommendations : [])
        setAlternatives(Array.isArray(payload.alternatives) ? payload.alternatives : [])

        setState("results")
      } catch (error) {
        setState("upload")
        toast({
          title: "Style Check failed",
          description: error instanceof Error ? error.message : "Could not analyze that image.",
        })
      }
    }
    reader.onerror = () => {
      toast({
        title: "Image upload failed",
        description: "Could not read the selected file.",
      })
    }
    reader.readAsDataURL(file)
  }

  const triggerFilePicker = () => {
    fileInputRef.current?.click()
  }

  const onFileSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    await startAnalysis(file)
    event.target.value = ""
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
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={onFileSelected}
                />
                <div className="flex gap-2">
                  <Button onClick={triggerFilePicker} className="gap-1.5">
                    <Upload className="size-3.5" />
                    Upload Photo
                  </Button>
                  <Button variant="outline" onClick={triggerFilePicker} className="gap-1.5">
                    <Camera className="size-3.5" />
                    Take Selfie
                  </Button>
                </div>
              </CardContent>
            ) : (
              <CardContent className="flex-1 flex items-center justify-center py-8">
                {previewUrl ? (
                  <Image
                    src={previewUrl}
                    alt="Outfit preview"
                    width={480}
                    height={640}
                    className="w-full max-w-xs h-auto aspect-[3/4] rounded-xl object-cover"
                  />
                ) : (
                  <div className="w-full max-w-xs aspect-[3/4] rounded-xl bg-secondary/60 flex items-center justify-center">
                    <div className="size-20 rounded-xl bg-muted/80" />
                  </div>
                )}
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
              {scores ? (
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
              ) : (
                <Card className="border-dashed">
                  <CardContent className="py-6 text-sm text-muted-foreground text-center">
                    No score returned yet.
                  </CardContent>
                </Card>
              )}

              {/* Recommendations */}
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Recommendations</CardTitle>
                </CardHeader>
                <CardContent>
                  {recommendations.length > 0 ? (
                    <ul className="space-y-2">
                      {recommendations.map((rec, i) => (
                        <li key={i} className="flex items-start gap-2 text-sm">
                          <ArrowRight className="size-3.5 text-accent mt-0.5 shrink-0" />
                          <span>{rec}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted-foreground">No recommendations returned.</p>
                  )}
                </CardContent>
              </Card>

              {/* Suggested Alternatives */}
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Suggested Alternatives</CardTitle>
                </CardHeader>
                <CardContent>
                  {alternatives.length > 0 ? (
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
                  ) : (
                    <p className="text-sm text-muted-foreground">No alternatives returned.</p>
                  )}
                </CardContent>
              </Card>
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
