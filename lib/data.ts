export const DEFAULT_CLOTHING_CATEGORIES = [
  "Tops",
  "Bottoms",
  "Shoes",
  "Outerwear",
  "Accessories",
] as const

export type ItemImageSource =
  | {
      kind: "data-url"
      url: string
    }
  | {
      kind: "remote-url"
      url: string
    }

export type ClothingModel3d = {
  provider: "tripo"
  status: "not_requested" | "queued" | "processing" | "ready" | "failed" | "blocked"
  taskId?: string
  modelUrl?: string
  thumbnailUrl?: string
  previewUrl?: string
  error?: string
  requestedAt?: string
  completedAt?: string
}

export type ClothingItem = {
  id: string
  name: string
  category: string
  colors: string[]
  material: string
  warmth: number
  formality: number
  tags: string[]
  wearCount: number
  lastWorn: string
  image: string
  sourceImage?: ItemImageSource
  model3d?: ClothingModel3d
  createdAt?: string
  season: "Summer" | "Winter" | "All"
}

export type LiveCapture = {
  id: string
  createdAt: string
  imageDataUrl: string
  source: "live-vision"
  sessionId?: string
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

export function normalizeClothingItem(item: ClothingItem): ClothingItem {
  return {
    ...item,
    sourceImage: item.sourceImage,
    model3d: item.model3d,
    createdAt: item.createdAt ?? item.lastWorn,
  }
}
