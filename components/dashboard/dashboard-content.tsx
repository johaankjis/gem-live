"use client"

import { useEffect, useMemo, useState } from "react"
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
import { cn } from "@/lib/utils"
import { OutfitRecommendationCard } from "./outfit-recommendation-card"
import { AICopilotPanel } from "@/components/ai-copilot-panel"
import { useClosetCopilot } from "@/components/providers/closet-copilot-provider"
import {
  generateOutfitRecommendations,
  type OutfitRecommendation,
} from "@/lib/wardrobe-intelligence"
import { toast } from "@/hooks/use-toast"
import { authenticatedFetch, readJsonSafe } from "@/lib/client/api-auth"

const occasions = ["Casual", "Business Casual", "Formal", "Date Night", "Gym"]

export function DashboardContent() {
  const {
    items,
    outfits,
    weather,
    wardrobeGaps,
    styleScore,
    saveRecommendation,
    markOutfitWorn,
    user,
    signInWithGoogle,
    authReady,
    storageHydrated,
    isSyncing,
    isFirebaseConfigured,
  } = useClosetCopilot()

  const [selectedOccasion, setSelectedOccasion] = useState("Casual")
  const [refreshTick, setRefreshTick] = useState(0)
  const [apiRecommendations, setApiRecommendations] = useState<OutfitRecommendation[] | null>(null)
  const [isLoadingRecommendations, setIsLoadingRecommendations] = useState(false)
  const [apiNotice, setApiNotice] = useState<string | null>(null)

  const localRecommendations = useMemo(
    () =>
      generateOutfitRecommendations({
        items,
        occasion: selectedOccasion,
        weather,
        variation: refreshTick,
      }),
    [items, selectedOccasion, weather, refreshTick]
  )
  const recommendations =
    items.length === 0
      ? []
      : user && apiRecommendations && apiRecommendations.length > 0
        ? apiRecommendations
        : localRecommendations
  const recommendationNotice = user ? apiNotice : "Using local recommendation engine while signed out."

  useEffect(() => {
    if (!user || !storageHydrated || items.length === 0) return

    let ignore = false
    const controller = new AbortController()

    const fetchRecommendations = async () => {
      setIsLoadingRecommendations(true)
      try {
        const response = await authenticatedFetch("/api/recommend", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            items: items.map((item) => ({
              ...item,
              image: "",
              sourceImage: undefined,
              model3d: undefined,
            })),
            occasion: selectedOccasion,
            weather,
            variation: refreshTick,
            limit: 3,
          }),
          signal: controller.signal,
        })

        const payload = await readJsonSafe<{
          recommendations?: OutfitRecommendation[]
          error?: string
        }>(response)

        if (!ignore && response.ok && Array.isArray(payload?.recommendations)) {
          const itemsById = new Map(items.map((item) => [item.id, item]))
          setApiRecommendations(payload.recommendations.map((recommendation) => ({
            ...recommendation,
            items: recommendation.items.map((entry) => ({
              ...entry,
              item: itemsById.get(entry.item.id) ?? entry.item,
            })),
          })))
          setApiNotice(null)
        } else if (!ignore) {
          setApiRecommendations(null)
          if (response.status === 429) {
            setApiNotice("AI recommendation quota reached. Showing local wardrobe pairings.")
          } else if (response.status === 503) {
            setApiNotice("Cloud AI recommendations are unavailable. Showing local wardrobe pairings.")
          } else if (response.status === 401) {
            setApiNotice("Sign in for AI-tuned recommendations. Showing local wardrobe pairings.")
          } else {
            setApiNotice("Showing local wardrobe pairings.")
          }
        }
      } catch {
        if (!ignore) {
          setApiRecommendations(null)
          setApiNotice("Showing local wardrobe pairings.")
        }
      } finally {
        if (!ignore) setIsLoadingRecommendations(false)
      }
    }

    void fetchRecommendations()

    return () => {
      ignore = true
      controller.abort()
    }
  }, [items, selectedOccasion, weather, refreshTick, storageHydrated, user])

  const handleSaveOutfit = (recommendation: OutfitRecommendation) => {
    const saved = saveRecommendation(recommendation, selectedOccasion)
    toast({
      title: "Outfit saved",
      description: `${saved.name} was added to your outfits.`,
    })
  }

  const handleWearOutfit = (recommendation: OutfitRecommendation) => {
    const saved = saveRecommendation(recommendation, selectedOccasion)
    markOutfitWorn(saved.id, saved.items)
    toast({
      title: "Outfit logged",
      description: `${saved.name} is marked as worn today.`,
    })
  }

  const firstName =
    user?.displayName?.trim().split(/\s+/)[0] ||
    user?.email?.split("@")[0] ||
    "there"
  const hasWeather = weather.condition !== "Unavailable"

  const handleSignIn = async () => {
    try {
      await signInWithGoogle()
      toast({
        title: "Signed in",
        description: "Your wardrobe will now sync to Firebase.",
      })
    } catch (error) {
      toast({
        title: "Sign in failed",
        description: error instanceof Error ? error.message : "Could not sign in with Google.",
      })
    }
  }

  return (
    <div className="flex flex-1 h-[calc(100vh-3.5rem)]">
      <div className="flex-1 overflow-y-auto">
        <div className="p-4 md:p-6 lg:p-8 space-y-6">
          {!user && (
            <Card className="border-dashed bg-secondary/20">
              <CardContent className="flex flex-col gap-4 py-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <p className="font-medium">
                    {isFirebaseConfigured
                      ? "Log in to sync your wardrobe and generate 3D items"
                      : "Running in local mode"}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {isFirebaseConfigured
                      ? "Continue with Google to save your closet across devices and enable cloud AI and 3D features. Local closet tracking and outfit pairings work signed out."
                      : "Firebase is not configured in this environment. Local wardrobe tracking, scanning drafts, and deterministic outfit pairings remain available on this device."}
                  </p>
                </div>
                {isFirebaseConfigured ? (
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleSignIn}
                      disabled={!authReady || isSyncing}
                    >
                      Log in
                    </Button>
                    <Button
                      type="button"
                      onClick={handleSignIn}
                      disabled={!authReady || isSyncing}
                    >
                      Get started
                    </Button>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          )}

          {/* Hero Card */}
          <Card className="border-0 bg-secondary/30">
            <CardHeader>
              <div className="flex flex-col gap-1">
                <CardTitle className="text-2xl md:text-3xl font-semibold tracking-tight font-sans">
                  Good morning, {firstName}
                </CardTitle>
                <p className="text-muted-foreground text-sm">
                  Real-time recommendations tuned to {selectedOccasion.toLowerCase()}.
                </p>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Weather */}
              {hasWeather && (
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
                    <Thermometer className="size-4" />
                    <span>{weather.temperatureF}&deg;F</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
                    <CloudRain className="size-4" />
                    <span>{weather.condition}</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
                    <Wind className="size-4" />
                    <span>{weather.windMph} mph</span>
                  </div>
                </div>
              )}

              {/* Occasion selector */}
              <div className="flex flex-wrap gap-1.5">
                {occasions.map((occasion) => (
                  <button
                    key={occasion}
                    onClick={() => setSelectedOccasion(occasion)}
                    className={cn(
                      "px-3 py-1.5 text-xs font-medium rounded-full border transition-colors",
                      selectedOccasion === occasion
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-background text-muted-foreground border-border hover:border-foreground/20"
                    )}
                  >
                    {occasion}
                  </button>
                ))}
              </div>

              {/* Quick actions */}
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  className="gap-1.5"
                  onClick={() => setRefreshTick((prev) => prev + 1)}
                >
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
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold tracking-tight">Recommended for Today</h2>
              {recommendationNotice && recommendations.length > 0 ? (
                <p className="text-xs text-muted-foreground">{recommendationNotice}</p>
              ) : null}
            </div>
            {!storageHydrated ? (
              <Card className="border-dashed">
                <CardContent className="py-8 text-sm text-muted-foreground text-center">
                  Loading your wardrobe...
                </CardContent>
              </Card>
            ) : (
              <>
                {user && isLoadingRecommendations && items.length > 0 && (
                  <p className="text-xs text-muted-foreground">Refreshing recommendations...</p>
                )}
                {recommendations.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {recommendations.map((recommendation) => (
                      <OutfitRecommendationCard
                        key={recommendation.id}
                        recommendation={recommendation}
                        onSave={() => handleSaveOutfit(recommendation)}
                        onWear={() => handleWearOutfit(recommendation)}
                        onSwap={() => setRefreshTick((prev) => prev + 1)}
                      />
                    ))}
                  </div>
                ) : (
                  <Card className="border-dashed">
                    <CardContent className="py-8 text-sm text-muted-foreground text-center">
                      Add more tops, bottoms, and shoes to unlock outfit recommendations.
                    </CardContent>
                  </Card>
                )}
              </>
            )}
          </div>

          {/* Quick Stats */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Card className="py-4">
              <CardContent className="text-center">
                <p className="text-2xl font-semibold">{items.length}</p>
                <p className="text-xs text-muted-foreground">Total Items</p>
              </CardContent>
            </Card>
            <Card className="py-4">
              <CardContent className="text-center">
                <p className="text-2xl font-semibold">{outfits.length}</p>
                <p className="text-xs text-muted-foreground">Saved Outfits</p>
              </CardContent>
            </Card>
            <Card className="py-4">
              <CardContent className="text-center">
                <p className="text-2xl font-semibold">{wardrobeGaps.length}</p>
                <p className="text-xs text-muted-foreground">Wardrobe Gaps</p>
              </CardContent>
            </Card>
            <Card className="py-4">
              <CardContent className="text-center">
                <p className="text-2xl font-semibold">{styleScore}</p>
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
