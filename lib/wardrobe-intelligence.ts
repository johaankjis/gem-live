import type { ClothingItem, Outfit } from "@/lib/data"

export type WeatherSnapshot = {
  city: string
  temperatureF: number
  condition: string
  windMph: number
}

export type OutfitRecommendation = {
  id: string
  name: string
  chips: string[]
  items: Array<{
    type: "Top" | "Bottom" | "Shoes" | "Outerwear"
    item: ClothingItem
  }>
  confidence: number
  reasoning: string
}

export type CoverageDatum = {
  label: "Casual" | "Business" | "Formal" | "Cold Weather" | "Rain"
  value: number
}

export type WardrobeGap = {
  category: string
  priority: "High" | "Medium" | "Low"
  description: string
}

export type ShoppingRecommendation = {
  id: string
  name: string
  outfitROI: number
  matchPercent: number
  reason: string
  priceRange: string
}

type OccasionProfile = {
  formalityTarget: number
  warmthBias: number
  descriptor: string
}

const OCCASION_PROFILES: Record<string, OccasionProfile> = {
  Casual: { formalityTarget: 3, warmthBias: 0, descriptor: "Easy everyday look" },
  "Business Casual": {
    formalityTarget: 6,
    warmthBias: 0,
    descriptor: "Polished but comfortable",
  },
  Formal: { formalityTarget: 9, warmthBias: 0, descriptor: "Dressier silhouette" },
  "Date Night": { formalityTarget: 7, warmthBias: 0, descriptor: "Refined and confident" },
  Gym: { formalityTarget: 2, warmthBias: -1, descriptor: "Breathable movement-first fit" },
}

const RAIN_TERMS = ["rain", "waterproof", "water-resistant", "shell"]

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

function average(values: number[]) {
  if (values.length === 0) return 0
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function isRainReady(item: ClothingItem) {
  const searchable = `${item.name} ${item.material} ${item.tags.join(" ")}`.toLowerCase()
  return RAIN_TERMS.some((term) => searchable.includes(term))
}

function getWarmthTarget(temperatureF: number, condition: string) {
  let target: number
  if (temperatureF <= 35) target = 9
  else if (temperatureF <= 50) target = 7
  else if (temperatureF <= 65) target = 5
  else if (temperatureF <= 78) target = 3
  else target = 2

  if (condition.toLowerCase().includes("rain")) {
    target += 1
  }

  return clamp(target, 1, 10)
}

function colorFamily(color: string) {
  const c = color.toLowerCase()
  if (["black", "white", "grey", "gray", "charcoal", "navy"].includes(c)) {
    return "neutral"
  }
  if (["blue", "light blue", "teal"].includes(c)) return "cool"
  if (["olive", "green", "khaki", "brown", "tan", "beige"].includes(c)) return "earth"
  return "accent"
}

function scoreColorCompatibility(a: ClothingItem, b: ClothingItem) {
  const aColor = colorFamily(a.colors[0] ?? "")
  const bColor = colorFamily(b.colors[0] ?? "")
  if (aColor === bColor) return 8
  if (aColor === "neutral" || bColor === "neutral") return 7
  if (aColor === "earth" && bColor === "cool") return 6
  if (aColor === "cool" && bColor === "earth") return 6
  return 4
}

function buildName(occasion: string, variation: number) {
  const adjectives = ["Clean", "Layered", "Sharp", "Minimal", "Modern", "Smart"]
  const nouns = ["Pairing", "Rotation", "Build", "Combination", "Look", "Edit"]
  const adjective = adjectives[variation % adjectives.length]
  const noun = nouns[variation % nouns.length]
  return `${adjective} ${occasion} ${noun}`
}

function toRecommendation(
  top: ClothingItem,
  bottom: ClothingItem,
  shoes: ClothingItem,
  outerwear: ClothingItem | null,
  confidence: number,
  occasion: string,
  weather: WeatherSnapshot,
  variant: number
): OutfitRecommendation {
  const items: OutfitRecommendation["items"] = [
    { type: "Top", item: top },
    { type: "Bottom", item: bottom },
    { type: "Shoes", item: shoes },
  ]

  if (outerwear) {
    items.push({ type: "Outerwear", item: outerwear })
  }

  const chips = [occasion]
  if (weather.condition.toLowerCase().includes("rain")) chips.push("Rain-aware")
  if (average(items.map((entry) => entry.item.warmth)) >= 6) chips.push("Warm")
  if (average(items.map((entry) => entry.item.formality)) >= 7) chips.push("Polished")

  const leadReason = OCCASION_PROFILES[occasion]?.descriptor ?? "Balanced for your day"
  const secondaryReason =
    weather.condition.toLowerCase().includes("rain") && outerwear
      ? `${outerwear.name} adds weather protection.`
      : `Color palette stays cohesive with ${top.colors[0]} and ${bottom.colors[0]}.`

  return {
    id: `${top.id}-${bottom.id}-${shoes.id}-${outerwear?.id ?? "no-outer"}`,
    name: buildName(occasion, variant),
    chips,
    items,
    confidence,
    reasoning: `${leadReason} ${secondaryReason}`,
  }
}

export function generateOutfitRecommendations(params: {
  items: ClothingItem[]
  occasion: string
  weather: WeatherSnapshot
  variation?: number
  limit?: number
}): OutfitRecommendation[] {
  const { items, occasion, weather, variation = 0, limit = 3 } = params
  const profile = OCCASION_PROFILES[occasion] ?? OCCASION_PROFILES.Casual
  const warmthTarget = clamp(
    getWarmthTarget(weather.temperatureF, weather.condition) + profile.warmthBias,
    1,
    10
  )

  const tops = items.filter((item) => item.category === "Tops")
  const bottoms = items.filter((item) => item.category === "Bottoms")
  const shoes = items.filter((item) => item.category === "Shoes")
  const outerwear = items.filter((item) => item.category === "Outerwear")

  if (tops.length === 0 || bottoms.length === 0 || shoes.length === 0) {
    return []
  }

  const combos: Array<{ recommendation: OutfitRecommendation; score: number }> = []
  const outerwearOptions = [null, ...outerwear]

  for (const top of tops) {
    for (const bottom of bottoms) {
      for (const shoe of shoes) {
        for (const outer of outerwearOptions) {
          if (weather.condition.toLowerCase().includes("rain") && !outer) continue

          const outfitItems = [top, bottom, shoe, ...(outer ? [outer] : [])]
          const formalityAvg = average(outfitItems.map((item) => item.formality))
          const warmthAvg = average(outfitItems.map((item) => item.warmth))
          const wearAvg = average(outfitItems.map((item) => item.wearCount))

          const formalityScore = 30 - Math.abs(profile.formalityTarget - formalityAvg) * 4
          const warmthScore = 30 - Math.abs(warmthTarget - warmthAvg) * 4
          const colorScore =
            scoreColorCompatibility(top, bottom) +
            scoreColorCompatibility(top, shoe) +
            scoreColorCompatibility(bottom, shoe) +
            (outer ? scoreColorCompatibility(outer, top) : 6)

          const rotationScore = 20 - wearAvg * 0.35
          const rainScore =
            weather.condition.toLowerCase().includes("rain")
              ? outer && isRainReady(outer)
                ? 14
                : 8
              : 10

          const totalScore = clamp(
            Math.round(formalityScore + warmthScore + colorScore + rotationScore + rainScore),
            1,
            99
          )

          combos.push({
            recommendation: toRecommendation(
              top,
              bottom,
              shoe,
              outer,
              totalScore,
              occasion,
              weather,
              variation
            ),
            score: totalScore,
          })
        }
      }
    }
  }

  const deduped = new Map<string, { recommendation: OutfitRecommendation; score: number }>()
  for (const combo of combos) {
    if (!deduped.has(combo.recommendation.id) || combo.score > (deduped.get(combo.recommendation.id)?.score ?? 0)) {
      deduped.set(combo.recommendation.id, combo)
    }
  }

  return [...deduped.values()]
    .sort((a, b) => b.score - a.score)
    .slice(variation % 2, variation % 2 + limit)
    .map((entry, idx) => ({
      ...entry.recommendation,
      name: buildName(occasion, variation + idx),
    }))
}

export function calculateCoverageData(items: ClothingItem[]): CoverageDatum[] {
  const total = Math.max(items.length, 1)
  const casualCount = items.filter((item) => item.formality <= 4).length
  const businessCount = items.filter((item) => item.formality >= 5 && item.formality <= 8).length
  const formalCount = items.filter((item) => item.formality >= 8).length
  const coldCount = items.filter((item) => item.warmth >= 7).length
  const rainReadyCount = items.filter((item) => isRainReady(item)).length

  const toPercent = (value: number, targetWeight: number) =>
    clamp(Math.round((value / Math.max(total * targetWeight, 1)) * 100), 0, 100)

  return [
    { label: "Casual", value: toPercent(casualCount, 0.35) },
    { label: "Business", value: toPercent(businessCount, 0.25) },
    { label: "Formal", value: toPercent(formalCount, 0.2) },
    { label: "Cold Weather", value: toPercent(coldCount, 0.3) },
    { label: "Rain", value: toPercent(rainReadyCount, 0.15) },
  ]
}

export function generateWardrobeGaps(items: ClothingItem[]): WardrobeGap[] {
  const outerwearCount = items.filter((item) => item.category === "Outerwear").length
  const formalShoesCount = items.filter(
    (item) => item.category === "Shoes" && item.formality >= 7
  ).length
  const rainReadyCount = items.filter((item) => isRainReady(item)).length
  const accessoriesCount = items.filter((item) => item.category === "Accessories").length

  const gaps: WardrobeGap[] = []

  if (outerwearCount < 2) {
    gaps.push({
      category: "Versatile Jacket",
      priority: "High",
      description: "Add a neutral jacket that bridges casual and business-casual looks.",
    })
  }

  if (formalShoesCount < 1) {
    gaps.push({
      category: "Neutral Dress Shoe",
      priority: "Medium",
      description: "A clean leather shoe improves coverage for formal and meeting outfits.",
    })
  }

  if (rainReadyCount < 1) {
    gaps.push({
      category: "Rain Layer",
      priority: "High",
      description: "A water-resistant outer layer unlocks reliable rainy-day combinations.",
    })
  }

  if (accessoriesCount < 1) {
    gaps.push({
      category: "Smart Accessory",
      priority: "Low",
      description: "A belt or watch improves polish across multiple outfits.",
    })
  }

  if (gaps.length === 0) {
    gaps.push({
      category: "Seasonal Color Piece",
      priority: "Low",
      description: "You are well covered; add one accent piece to expand style variety.",
    })
  }

  return gaps
}

export function generateShoppingRecommendations(
  items: ClothingItem[],
  gaps: WardrobeGap[]
): ShoppingRecommendation[] {
  const neutralItems = items.filter((item) =>
    item.colors.some((color) => ["Black", "White", "Navy", "Grey", "Charcoal", "Brown"].includes(color))
  ).length
  const closetSize = Math.max(items.length, 1)

  return gaps.slice(0, 3).map((gap, index) => {
    const baseMatch = clamp(Math.round((neutralItems / closetSize) * 100), 35, 88)
    const priorityBoost = gap.priority === "High" ? 8 : gap.priority === "Medium" ? 4 : 0
    const matchPercent = clamp(baseMatch + priorityBoost - index * 4, 30, 92)
    const outfitROI = clamp(Math.round((closetSize / 2) * (matchPercent / 100)), 8, 24)

    const recommendationByGap: Record<string, { name: string; priceRange: string }> = {
      "Versatile Jacket": { name: "Navy Blazer", priceRange: "$90-$220" },
      "Neutral Dress Shoe": { name: "Tan Derby Shoes", priceRange: "$120-$260" },
      "Rain Layer": { name: "Technical Rain Shell", priceRange: "$80-$190" },
      "Smart Accessory": { name: "Minimal Leather Belt", priceRange: "$35-$90" },
      "Seasonal Color Piece": { name: "Olive Overshirt", priceRange: "$70-$160" },
    }

    const mapped = recommendationByGap[gap.category] ?? {
      name: gap.category,
      priceRange: "$60-$180",
    }

    return {
      id: `shop-${gap.category.toLowerCase().replace(/\s+/g, "-")}`,
      name: mapped.name,
      outfitROI,
      matchPercent,
      reason: `${gap.description} Estimated compatibility with ${matchPercent}% of your current closet.`,
      priceRange: mapped.priceRange,
    }
  })
}

export function calculateStyleScore(items: ClothingItem[]) {
  if (items.length === 0) return 0

  const categories = new Set(items.map((item) => item.category)).size
  const categoryScore = clamp((categories / 5) * 35, 0, 35)
  const avgWear = average(items.map((item) => item.wearCount))
  const rotationScore = clamp(30 - avgWear * 0.4, 8, 30)
  const formalitySpread =
    Math.max(...items.map((item) => item.formality)) - Math.min(...items.map((item) => item.formality))
  const versatilityScore = clamp(formalitySpread * 4, 10, 35)

  return Math.round(clamp(categoryScore + rotationScore + versatilityScore, 0, 100))
}

export function recommendationToOutfit(
  recommendation: OutfitRecommendation,
  occasion: string
): Outfit {
  return {
    id: `o-${recommendation.id}-${Date.now()}`,
    name: recommendation.name,
    items: recommendation.items.map((entry) => entry.item.id),
    tags: recommendation.chips,
    occasion,
    season: "All",
  }
}
