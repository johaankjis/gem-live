import assert from "node:assert/strict"
import { test } from "node:test"
import { generateOutfitRecommendations, generateWardrobeGaps } from "@/lib/wardrobe-intelligence"
import { clearWeather, wardrobe } from "./wardrobe-fixture"

test("ranks and names outfits deterministically for fixed settings", () => {
  const input = { items: wardrobe, occasion: "Casual", weather: clearWeather, limit: 1 }
  const first = generateOutfitRecommendations(input)
  assert.deepEqual(generateOutfitRecommendations(input), first)
  assert.equal(first.length, 1)
  assert.equal(first[0].name, "Clean Casual Pairing")
  assert.deepEqual(first[0].items.map(({ item }) => item.id), ["shirt", "jeans", "sneakers"])
})

test("requires a full outfit and includes outerwear in rain", () => {
  const weather = { ...clearWeather, temperatureF: 45, condition: "Rain" }
  const input = { items: wardrobe, occasion: "Casual", weather }
  const outfits = generateOutfitRecommendations(input)
  assert.equal(outfits.length, 1)
  assert.deepEqual(outfits[0].items.map(({ type }) => type), ["Top", "Bottom", "Shoes", "Outerwear"])
  assert.ok(outfits[0].chips.includes("Rain-aware"))
  assert.deepEqual(generateOutfitRecommendations({ ...input, items: wardrobe.slice(0, 3) }), [])
  assert.deepEqual(generateOutfitRecommendations({ ...input, items: wardrobe.slice(0, 2) }), [])
})

test("reports a rain-layer gap only when the closet lacks rain-ready clothing", () => {
  const hasRainGap = (items: typeof wardrobe) =>
    generateWardrobeGaps(items).some(({ category }) => category === "Rain Layer")

  assert.equal(hasRainGap(wardrobe.slice(0, 3)), true)
  assert.equal(hasRainGap(wardrobe), false)
})
