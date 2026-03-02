"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react"
import { clothingItems as seedItems, outfits as seedOutfits, type ClothingItem, type Outfit } from "@/lib/data"
import {
  calculateCoverageData,
  calculateStyleScore,
  generateShoppingRecommendations,
  generateWardrobeGaps,
  recommendationToOutfit,
  type OutfitRecommendation,
  type WeatherSnapshot,
} from "@/lib/wardrobe-intelligence"

const STORAGE_KEY = "closet-copilot-state-v1"

const DEFAULT_WEATHER: WeatherSnapshot = {
  city: "Atlanta",
  temperatureF: 54,
  condition: "Light Rain",
  windMph: 8,
}

type ClosetCopilotContextValue = {
  items: ClothingItem[]
  outfits: Outfit[]
  weather: WeatherSnapshot
  coverageData: ReturnType<typeof calculateCoverageData>
  wardrobeGaps: ReturnType<typeof generateWardrobeGaps>
  shoppingRecommendations: ReturnType<typeof generateShoppingRecommendations>
  styleScore: number
  addItems: (incomingItems: ClothingItem[]) => void
  saveRecommendation: (recommendation: OutfitRecommendation, occasion: string) => Outfit
  markOutfitWorn: (outfitId: string, itemIds?: string[]) => void
}

const ClosetCopilotContext = createContext<ClosetCopilotContextValue | null>(null)

type PersistedState = {
  items?: ClothingItem[]
  outfits?: Outfit[]
}

function areSameOutfit(a: Outfit, b: Outfit) {
  if (a.occasion !== b.occasion || a.items.length !== b.items.length) return false
  return a.items.every((id, idx) => id === b.items[idx])
}

export function ClosetCopilotProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ClothingItem[]>(seedItems)
  const [outfits, setOutfits] = useState<Outfit[]>(seedOutfits)
  const [weather] = useState<WeatherSnapshot>(DEFAULT_WEATHER)
  const [hydrated, setHydrated] = useState(false)

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as PersistedState
        if (Array.isArray(parsed.items) && parsed.items.length > 0) {
          setItems(parsed.items)
        }
        if (Array.isArray(parsed.outfits) && parsed.outfits.length > 0) {
          setOutfits(parsed.outfits)
        }
      }
    } catch {
      // Ignore invalid persisted state and continue with seed data.
    } finally {
      setHydrated(true)
    }
  }, [])

  useEffect(() => {
    if (!hydrated) return

    const payload: PersistedState = {
      items,
      outfits,
    }

    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
  }, [items, outfits, hydrated])

  const addItems = useCallback((incomingItems: ClothingItem[]) => {
    setItems((prevItems) => {
      const existingIds = new Set(prevItems.map((item) => item.id))
      const uniqueIncoming = incomingItems.filter((item) => !existingIds.has(item.id))
      return [...uniqueIncoming, ...prevItems]
    })
  }, [])

  const saveRecommendation = useCallback(
    (recommendation: OutfitRecommendation, occasion: string) => {
      const candidate = recommendationToOutfit(recommendation, occasion)
      let resolved = candidate

      setOutfits((prevOutfits) => {
        const existing = prevOutfits.find((outfit) => areSameOutfit(outfit, candidate))
        if (existing) {
          resolved = existing
          return prevOutfits
        }

        resolved = candidate
        return [candidate, ...prevOutfits]
      })

      return resolved
    },
    []
  )

  const markOutfitWorn = useCallback((outfitId: string, itemIds?: string[]) => {
    const today = new Date().toISOString().slice(0, 10)
    const resolvedItemIds = itemIds ?? outfits.find((entry) => entry.id === outfitId)?.items ?? []
    const wornItemIds = new Set(resolvedItemIds)

    setOutfits((prevOutfits) => {
      const outfit = prevOutfits.find((entry) => entry.id === outfitId)
      if (!outfit) return prevOutfits

      return prevOutfits.map((entry) =>
        entry.id === outfitId
          ? {
              ...entry,
              lastWorn: today,
            }
          : entry
      )
    })

    setItems((prevItems) =>
      prevItems.map((item) =>
        wornItemIds.has(item.id)
          ? {
              ...item,
              wearCount: item.wearCount + 1,
              lastWorn: today,
            }
          : item
      )
    )
  }, [outfits])

  const coverageData = useMemo(() => calculateCoverageData(items), [items])
  const wardrobeGaps = useMemo(() => generateWardrobeGaps(items), [items])
  const shoppingRecommendations = useMemo(
    () => generateShoppingRecommendations(items, wardrobeGaps),
    [items, wardrobeGaps]
  )
  const styleScore = useMemo(() => calculateStyleScore(items), [items])

  const value = useMemo(
    () => ({
      items,
      outfits,
      weather,
      coverageData,
      wardrobeGaps,
      shoppingRecommendations,
      styleScore,
      addItems,
      saveRecommendation,
      markOutfitWorn,
    }),
    [
      items,
      outfits,
      weather,
      coverageData,
      wardrobeGaps,
      shoppingRecommendations,
      styleScore,
      addItems,
      saveRecommendation,
      markOutfitWorn,
    ]
  )

  return (
    <ClosetCopilotContext.Provider value={value}>
      {children}
    </ClosetCopilotContext.Provider>
  )
}

export function useClosetCopilot() {
  const context = useContext(ClosetCopilotContext)
  if (!context) {
    throw new Error("useClosetCopilot must be used inside ClosetCopilotProvider")
  }

  return context
}
