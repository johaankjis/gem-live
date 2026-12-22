import { z } from "zod"

// Zod's array.max still parses every member. Reject excess length first so a
// malformed inventory cannot allocate one validation error per item.
function boundedArray<T extends z.ZodTypeAny>(element: T, max: number) {
  return z.preprocess(
    (value) => Array.isArray(value) && value.length > max ? null : value,
    z.array(element)
  )
}

const label = z.string().trim().min(1).max(128)
const score = z.number().min(1).max(10)
const inventoryItem = z.object({
  id: label,
  name: label,
  category: label,
  colors: boundedArray(label, 12),
  formality: score,
})

export const liveSchema = z.object({
  mode: z.enum(["scan", "outfit-build", "style-check"]).optional(),
  prompt: z.string().max(2000).optional(),
  items: boundedArray(inventoryItem, 100).optional(),
}).strict()

const item = inventoryItem.extend({
  material: z.string().max(256),
  warmth: score,
  tags: boundedArray(label, 20),
  wearCount: z.number().int().min(0).max(1_000_000),
  lastWorn: z.string().max(128),
  image: z.string().max(2_000_000),
  season: z.enum(["Summer", "Winter", "All"]),
  createdAt: z.string().max(128).optional(),
  sourceImage: z.object({
    kind: z.enum(["data-url", "remote-url"]),
    url: z.string().max(2_000_000),
  }).optional(),
  model3d: z.object({
    provider: z.literal("tripo"),
    status: z.enum(["not_requested", "queued", "processing", "ready", "failed", "blocked"]),
    taskId: label.optional(),
    modelUrl: z.string().max(4096).optional(),
    thumbnailUrl: z.string().max(4096).optional(),
    previewUrl: z.string().max(4096).optional(),
    error: z.string().max(1024).optional(),
    requestedAt: label.optional(),
    completedAt: label.optional(),
  }).optional(),
})

// The local planner enumerates every combination, including optional outerwear.
const items = boundedArray(item, 100).refine((items) => {
  const count = (category: string) => items.filter((entry) => entry.category === category).length
  return count("Tops") * count("Bottoms") * count("Shoes") * (1 + count("Outerwear")) <= 10_000
})

export const recommendationSchema = z.object({
  items: items.optional(),
  occasion: label.optional(),
  weather: z.object({
    city: label,
    condition: label,
    temperatureF: z.number().min(-150).max(160),
    windMph: z.number().min(0).max(300),
  }).optional(),
  variation: z.number().int().min(0).max(1_000_000).optional(),
  limit: z.number().int().min(1).max(5).optional(),
}).strict()
