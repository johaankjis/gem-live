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

export const clothingItems: ClothingItem[] = [
  {
    id: "1",
    name: "Black Hoodie",
    category: "Tops",
    colors: ["Black"],
    material: "Cotton Fleece",
    warmth: 7,
    formality: 2,
    tags: ["streetwear", "casual"],
    wearCount: 24,
    lastWorn: "2026-02-28",
    image: "/placeholder-hoodie.jpg",
    season: "All",
  },
  {
    id: "2",
    name: "White Oxford Shirt",
    category: "Tops",
    colors: ["White"],
    material: "Cotton",
    warmth: 3,
    formality: 8,
    tags: ["classic", "minimalist"],
    wearCount: 18,
    lastWorn: "2026-02-27",
    image: "/placeholder-oxford.jpg",
    season: "All",
  },
  {
    id: "3",
    name: "Navy Chinos",
    category: "Bottoms",
    colors: ["Navy"],
    material: "Cotton Twill",
    warmth: 5,
    formality: 6,
    tags: ["classic", "versatile"],
    wearCount: 32,
    lastWorn: "2026-03-01",
    image: "/placeholder-chinos.jpg",
    season: "All",
  },
  {
    id: "4",
    name: "Grey Sneakers",
    category: "Shoes",
    colors: ["Grey", "White"],
    material: "Canvas/Suede",
    warmth: 2,
    formality: 3,
    tags: ["casual", "minimalist"],
    wearCount: 45,
    lastWorn: "2026-03-01",
    image: "/placeholder-sneakers.jpg",
    season: "All",
  },
  {
    id: "5",
    name: "Brown Leather Boots",
    category: "Shoes",
    colors: ["Brown"],
    material: "Leather",
    warmth: 6,
    formality: 7,
    tags: ["classic", "rugged"],
    wearCount: 15,
    lastWorn: "2026-02-20",
    image: "/placeholder-boots.jpg",
    season: "Winter",
  },
  {
    id: "6",
    name: "Denim Jacket",
    category: "Outerwear",
    colors: ["Blue"],
    material: "Denim",
    warmth: 5,
    formality: 4,
    tags: ["casual", "versatile"],
    wearCount: 20,
    lastWorn: "2026-02-25",
    image: "/placeholder-denim.jpg",
    season: "All",
  },
  {
    id: "7",
    name: "Black Slim Jeans",
    category: "Bottoms",
    colors: ["Black"],
    material: "Denim",
    warmth: 5,
    formality: 4,
    tags: ["versatile", "minimalist"],
    wearCount: 38,
    lastWorn: "2026-02-26",
    image: "/placeholder-jeans.jpg",
    season: "All",
  },
  {
    id: "8",
    name: "Charcoal Wool Blazer",
    category: "Outerwear",
    colors: ["Charcoal"],
    material: "Wool",
    warmth: 6,
    formality: 9,
    tags: ["classic", "professional"],
    wearCount: 8,
    lastWorn: "2026-02-15",
    image: "/placeholder-blazer.jpg",
    season: "Winter",
  },
  {
    id: "9",
    name: "Olive Crewneck Sweater",
    category: "Tops",
    colors: ["Olive"],
    material: "Merino Wool",
    warmth: 7,
    formality: 5,
    tags: ["minimalist", "layering"],
    wearCount: 12,
    lastWorn: "2026-02-22",
    image: "/placeholder-sweater.jpg",
    season: "Winter",
  },
  {
    id: "10",
    name: "White Leather Sneakers",
    category: "Shoes",
    colors: ["White"],
    material: "Leather",
    warmth: 2,
    formality: 5,
    tags: ["minimalist", "clean"],
    wearCount: 28,
    lastWorn: "2026-02-28",
    image: "/placeholder-white-sneakers.jpg",
    season: "All",
  },
  {
    id: "11",
    name: "Light Blue Chambray Shirt",
    category: "Tops",
    colors: ["Light Blue"],
    material: "Cotton Chambray",
    warmth: 3,
    formality: 5,
    tags: ["casual", "versatile"],
    wearCount: 14,
    lastWorn: "2026-02-18",
    image: "/placeholder-chambray.jpg",
    season: "Summer",
  },
  {
    id: "12",
    name: "Black Puffer Jacket",
    category: "Outerwear",
    colors: ["Black"],
    material: "Nylon/Down",
    warmth: 9,
    formality: 3,
    tags: ["winter", "casual"],
    wearCount: 22,
    lastWorn: "2026-02-28",
    image: "/placeholder-puffer.jpg",
    season: "Winter",
  },
]

export const outfits: Outfit[] = [
  {
    id: "o1",
    name: "Clean Business Casual",
    items: ["2", "3", "10", "8"],
    tags: ["Business Casual", "Rain-safe"],
    occasion: "Work",
    season: "All",
    lastWorn: "2026-02-27",
  },
  {
    id: "o2",
    name: "Weekend Explorer",
    items: ["1", "7", "4", "6"],
    tags: ["Casual", "Warm"],
    occasion: "Casual",
    season: "All",
    lastWorn: "2026-02-25",
  },
  {
    id: "o3",
    name: "Smart Evening",
    items: ["2", "7", "5", "8"],
    tags: ["Smart Casual", "Evening"],
    occasion: "Date Night",
    season: "Winter",
    lastWorn: "2026-02-20",
  },
  {
    id: "o4",
    name: "Minimalist Daily",
    items: ["9", "3", "10"],
    tags: ["Casual", "Minimalist"],
    occasion: "Casual",
    season: "Winter",
  },
]

export const weeklyPlan: Record<string, string | null> = {
  Monday: "o1",
  Tuesday: "o4",
  Wednesday: null,
  Thursday: "o2",
  Friday: "o3",
  Saturday: null,
  Sunday: null,
}

export const chatMessages = [
  {
    id: "1",
    role: "assistant" as const,
    content:
      "Good morning, Johaan! Based on today's weather (54 F, light rain in Atlanta), I recommend layering with a water-resistant outer. Would you like me to suggest some outfits?",
  },
  {
    id: "2",
    role: "user" as const,
    content: "Yes, something business casual for a meeting today.",
  },
  {
    id: "3",
    role: "assistant" as const,
    content:
      "Here are 3 options I put together for your meeting. The first one pairs your White Oxford with Navy Chinos and the Charcoal Blazer - very polished but comfortable. Want me to adjust any of these?",
  },
]

export const wardrobeGaps = [
  { category: "Versatile Jacket", priority: "High", description: "A lightweight, neutral-toned jacket that bridges casual and smart casual." },
  { category: "Neutral Dress Shoe", priority: "Medium", description: "A clean leather shoe in brown or tan for formal occasions." },
  { category: "Rain Layer", priority: "High", description: "A waterproof outer layer for rainy days that still looks stylish." },
]

export const shoppingRecommendations = [
  {
    id: "s1",
    name: "Navy Blazer",
    outfitROI: 18,
    matchPercent: 70,
    reason: "Bridges your casual and formal wardrobes. Pairs with 70% of your current closet items.",
    priceRange: "$80-$200",
  },
  {
    id: "s2",
    name: "Tan Chelsea Boots",
    outfitROI: 12,
    matchPercent: 55,
    reason: "Fills a gap between your casual sneakers and formal boots. Great for smart-casual looks.",
    priceRange: "$120-$250",
  },
  {
    id: "s3",
    name: "Olive Field Jacket",
    outfitROI: 15,
    matchPercent: 65,
    reason: "A versatile rain-resistant layer that works year-round. Missing from your outerwear rotation.",
    priceRange: "$100-$180",
  },
]
