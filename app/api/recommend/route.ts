import { NextResponse } from "next/server"
import { z } from "zod"
import type { ClothingItem } from "@/lib/data"
import {
  generateOutfitRecommendations,
  type OutfitRecommendation,
  type WeatherSnapshot,
} from "@/lib/wardrobe-intelligence"
import { callGeminiJson } from "@/lib/server/gemini"

type RecommendationRequest = {
  items?: ClothingItem[]
  occasion?: string
  weather?: WeatherSnapshot
  variation?: number
  limit?: number
}

const aiRecommendationSchema = z.object({
  name: z.string().nullish(),
  confidence: z.number().finite().nullish(),
  chips: z.array(z.string()).nullish(),
  reasoning: z.string().nullish(),
  itemIds: z.array(z.string()),
})

const aiResponseSchema = z.object({
  recommendations: z.array(z.unknown()),
})

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

function fallbackRecommendations(params: Required<Pick<RecommendationRequest, "items" | "occasion" | "weather" | "variation" | "limit">>): OutfitRecommendation[] {
  return generateOutfitRecommendations({
    items: params.items,
    occasion: params.occasion,
    weather: params.weather,
    variation: params.variation,
    limit: params.limit,
  })
}

export async function POST(request: Request) {
  let body: RecommendationRequest
  try {
    body = (await request.json()) as RecommendationRequest
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }
  const items = body.items ?? []
  const occasion = body.occasion ?? "Casual"
  const weather: WeatherSnapshot = body.weather ?? {
    city: "Unknown",
    temperatureF: 70,
    condition: "Clear",
    windMph: 5,
  }
  const variation = Number.isFinite(body.variation) ? Number(body.variation) : 0
  const limit = Number.isFinite(body.limit) ? clamp(Number(body.limit), 1, 5) : 3

  if (!Array.isArray(items) || items.length === 0) {
    return NextResponse.json({ recommendations: [] })
  }

  try {
    const index = new Map(items.map((item) => [item.id, item]))
    const compactItems = items.map((item) => ({
      id: item.id,
      name: item.name,
      category: item.category,
      colors: item.colors,
      warmth: item.warmth,
      formality: item.formality,
      wearCount: item.wearCount,
      tags: item.tags,
    }))

    const aiResponse = await callGeminiJson<unknown>({
      prompt: [
        "You are a practical wardrobe planner.",
        `Occasion: ${occasion}.`,
        `Weather: ${weather.temperatureF}F, ${weather.condition}, wind ${weather.windMph} mph in ${weather.city}.`,
        `Use ONLY the provided inventory items by id: ${JSON.stringify(compactItems)}.`,
        "Return strict JSON:",
        '{"recommendations":[{"name":string,"confidence":number,"chips":string[],"reasoning":string,"itemIds":string[]}]}.',
        "Create 3 concise recommendations with realistic confidence (1-99).",
        "Each recommendation should include at least a top, bottom, and shoes when possible.",
      ].join(" "),
      temperature: 0.35,
      maxOutputTokens: 2000,
    })

    const parsedResponse = aiResponseSchema.safeParse(aiResponse)
    const normalized = (parsedResponse.data?.recommendations ?? [])
      .map((value, idx) => {
        const parsedEntry = aiRecommendationSchema.safeParse(value)
        if (!parsedEntry.success) return null

        const entry = parsedEntry.data
        const chosenItems = entry.itemIds
          .map((id) => index.get(id))
          .filter((item): item is ClothingItem => Boolean(item))

        const top = chosenItems.find((item) => item.category === "Tops")
        const bottom = chosenItems.find((item) => item.category === "Bottoms")
        const shoes = chosenItems.find((item) => item.category === "Shoes")
        const outerwear = chosenItems.find((item) => item.category === "Outerwear")

        if (!top || !bottom || !shoes) return null

        const formatted: OutfitRecommendation = {
          id: `ai-${variation}-${idx}-${Date.now()}`,
          name: (entry.name ?? `AI ${occasion} Look ${idx + 1}`).trim(),
          chips: entry.chips
            ? entry.chips.map((chip) => chip.trim()).filter(Boolean).slice(0, 4)
            : [occasion],
          confidence: clamp(entry.confidence ?? 75, 1, 99),
          reasoning: (entry.reasoning ?? "Balanced for weather and occasion.").trim(),
          items: [
            { type: "Top", item: top },
            { type: "Bottom", item: bottom },
            { type: "Shoes", item: shoes },
            ...(outerwear ? [{ type: "Outerwear" as const, item: outerwear }] : []),
          ],
        }

        if (formatted.chips.length === 0) {
          formatted.chips = [occasion]
        }

        return formatted
      })
      .filter((item): item is OutfitRecommendation => Boolean(item))
      .slice(0, limit)

    const recommendations =
      normalized.length > 0
        ? normalized
        : fallbackRecommendations({ items, occasion, weather, variation, limit })

    return NextResponse.json({ recommendations })
  } catch {
    return NextResponse.json({
      recommendations: fallbackRecommendations({ items, occasion, weather, variation, limit }),
    })
  }
}
