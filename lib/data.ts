export type ClothingItem = {
  id: string
  name: string
  category: "Tops" | "Bottoms" | "Shoes" | "Outerwear" | "Accessories"
  colors: string[]
  material: string
  warmth: number
  formality: number
  tags: string[]
  wearCount: number
  lastWorn: string
  image: string
  season: "Summer" | "Winter" | "All"
}

export type Outfit = {
  id: string
  name: string
  items: string[]
  tags: string[]
  occasion: string
  season: string
  lastWorn?: string
}
