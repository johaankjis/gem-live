"use client"

import { useRef, useState, type ChangeEvent } from "react"
import Image from "next/image"
import {
  AlertCircle,
  Upload,
  Camera,
  RotateCcw,
  Sparkles,
  ArrowRight,
} from "lucide-react"
import { useClosetCopilot } from "@/components/providers/closet-copilot-provider"
import { authenticatedFetch, parseProviderApiError, readJsonSafe } from "@/lib/client/api-auth"
import { validateImageFileForUpload } from "@/lib/client/media-storage"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
  const { user, authReady, isIdentityCurrent, isSyncing, isFirebaseConfigured, signInWithGoogle } = useClosetCopilot()
  const [state, setState] = useState<CheckState>("upload")
  const [scores, setScores] = useState<StyleScores | null>(null)
  const [recommendations, setRecommendations] = useState<string[]>([])
  const [alternatives, setAlternatives] = useState<Array<{ name: string; reason: string }>>([])
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [analysisError, setAnalysisError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const clearPhoto = () => {
    setPreviewUrl(null)
    setScores(null)
    setRecommendations([])
    setAlternatives([])
    setAnalysisError(null)
    setState("upload")
  }

  const analyzeImageDataUrl = async (imageDataUrl: string) => {
    if (!isIdentityCurrent()) return

    if (!user) {
      const message = isFirebaseConfigured
        ? "Sign in with Google to run AI Style Check on this photo."
        : "Style Check requires Firebase sign-in and server provider configuration."
      setAnalysisError(message)
      setState("upload")
      toast({
        title: "Sign in required",
        description: message,
      })
      return
    }

    try {
      setAnalysisError(null)
      setScores(null)
      setRecommendations([])
      setAlternatives([])
      setState("analyzing")

      const response = await authenticatedFetch("/api/style-check", {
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

      if (!response.ok) {
        throw await parseProviderApiError(response, "Failed to analyze outfit.", {
          feature: "Style Check",
        })
      }

      const payload =
        (await readJsonSafe<{
          error?: string
          scores?: StyleScores
          recommendations?: string[]
          alternatives?: Array<{ name: string; reason: string }>
        }>(response)) ?? {}

      if (!isIdentityCurrent()) return
      setScores(payload.scores ?? null)
      setRecommendations(Array.isArray(payload.recommendations) ? payload.recommendations : [])
      setAlternatives(Array.isArray(payload.alternatives) ? payload.alternatives : [])
      setState("results")
    } catch (error) {
      if (!isIdentityCurrent()) return
      const message = error instanceof Error ? error.message : "Could not analyze that image."
      setAnalysisError(message)
      setState("upload")
      toast({
        title: "Style Check failed",
        description: message,
      })
    }
  }

  const startAnalysis = async (file: File) => {
    const validation = validateImageFileForUpload(file)
    if (!validation.ok) {
      setAnalysisError(validation.error)
      toast({
        title: "Invalid image",
        description: validation.error,
      })
      return
    }

    const reader = new FileReader()
    reader.onload = async () => {
      if (!isIdentityCurrent()) return
      const imageDataUrl = reader.result as string
      setPreviewUrl(imageDataUrl)
      await analyzeImageDataUrl(imageDataUrl)
    }
    reader.onerror = () => {
      if (!isIdentityCurrent()) return
      setAnalysisError("Could not read the selected file.")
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
    event.target.value = ""
    if (!file) return
    await startAnalysis(file)
  }

  return (
    <div className="p-4 md:p-6 lg:p-8 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Style Check</h1>
          <p className="text-sm text-muted-foreground">
            Upload an outfit photo and get AI feedback on your look
          </p>
        </div>
        {previewUrl ? (
          <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={clearPhoto}>
            <RotateCcw className="size-3.5" />
            Clear Photo
          </Button>
        ) : null}
      </div>

      {authReady && !user ? (
        <Alert>
          <AlertCircle className="size-4" />
          <AlertTitle>{isFirebaseConfigured ? "Sign in required for Style Check" : "Local mode active"}</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <span>
              {isFirebaseConfigured
                ? "Sign in with Google to run AI outfit feedback. Selected photos stay in this browser tab until you clear them."
                : "Firebase auth is not configured in this local environment. You can still preview an outfit photo locally, but AI Style Check requires sign-in and provider credentials."}
            </span>
            {isFirebaseConfigured ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isSyncing}
                onClick={() => void signInWithGoogle()}
              >
                Sign in with Google
              </Button>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={onFileSelected}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left: Upload */}
        <div className="space-y-4">
          <Card className={cn("min-h-[400px] flex flex-col", !previewUrl && state === "upload" && "border-dashed border-2")}>
            {!previewUrl && state === "upload" ? (
              <CardContent className="flex-1 flex flex-col items-center justify-center text-center py-12">
                <div className="size-16 rounded-2xl bg-secondary flex items-center justify-center mb-4">
                  <Camera className="size-7 text-muted-foreground" />
                </div>
                <p className="font-medium mb-1">Upload your outfit photo</p>
                <p className="text-sm text-muted-foreground mb-5 max-w-sm">
                  Stand back for a full-length photo. Good lighting helps our AI give better feedback.
                </p>
                <div className="flex gap-2">
                  <Button type="button" onClick={triggerFilePicker} className="gap-1.5">
                    <Upload className="size-3.5" />
                    Upload Photo
                  </Button>
                  <Button type="button" variant="outline" onClick={triggerFilePicker} className="gap-1.5">
                    <Camera className="size-3.5" />
                    Take Selfie
                  </Button>
                </div>
              </CardContent>
            ) : (
              <CardContent className="flex-1 flex flex-col items-center justify-center gap-4 py-8">
                {previewUrl ? (
                  <Image
                    src={previewUrl}
                    alt="Outfit preview"
                    width={480}
                    height={640}
                    unoptimized
                    className="w-full max-w-xs h-auto aspect-[3/4] rounded-xl object-cover"
                  />
                ) : (
                  <div className="w-full max-w-xs aspect-[3/4] rounded-xl bg-secondary/60 flex items-center justify-center">
                    <div className="size-20 rounded-xl bg-muted/80" />
                  </div>
                )}
                {state !== "analyzing" ? (
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={triggerFilePicker} className="gap-1.5">
                      <Upload className="size-3.5" />
                      Choose Another Photo
                    </Button>
                    {previewUrl && state === "upload" ? (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void analyzeImageDataUrl(previewUrl)}
                        disabled={!user}
                        className="gap-1.5"
                      >
                        <Sparkles className="size-3.5" />
                        Run Style Check
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </CardContent>
            )}
          </Card>

          <p className="text-xs leading-5 text-muted-foreground">
            Privacy: outfit photos are kept only in this tab&apos;s memory (not saved to localStorage) and are sent to
            the authenticated Style Check endpoint only when you are signed in and run an analysis.
          </p>
        </div>

        {/* Right: Feedback */}
        <div className="space-y-4">
          {analysisError ? (
            <Alert variant="destructive">
              <AlertCircle className="size-4" />
              <AlertTitle>Style Check unavailable</AlertTitle>
              <AlertDescription>{analysisError}</AlertDescription>
            </Alert>
          ) : null}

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
