import type { ClothingItem } from "@/lib/data"
import type { WeatherSnapshot } from "@/lib/wardrobe-intelligence"

function garment(id: string, category: string, attributes: Partial<ClothingItem> = {}): ClothingItem {
  return {
    id,
    name: id,
    category,
    colors: ["navy"],
    material: "cotton",
    warmth: 3,
    formality: 3,
    tags: [],
    wearCount: 0,
    lastWorn: "2025-01-01",
    image: "/placeholder.jpg",
    season: "All",
    ...attributes,
  }
}

export const wardrobe = [
  garment("shirt", "Tops"),
  garment("jeans", "Bottoms"),
  garment("sneakers", "Shoes"),
  garment("raincoat", "Outerwear", { warmth: 8, material: "waterproof nylon" }),
]

export const clearWeather: WeatherSnapshot = {
  city: "Local",
  temperatureF: 72,
  condition: "Clear",
  windMph: 5,
}
