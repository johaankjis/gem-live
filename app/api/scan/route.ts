import { NextResponse } from "next/server"
import { callGeminiJson, parseDataUrl } from "@/lib/server/gemini"

type ScanItem = {
  name: string
  category: "Tops" | "Bottoms" | "Shoes" | "Outerwear" | "Accessories"
  color: string
  material: string
  warmth: number
  formality: number
  tags: string[]
  confidence: number
}

type ScanResponse = {
  imageAccepted?: boolean
  rejectionReason?: string
  items: ScanItem[]
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

function sanitizeCategory(input: string): ScanItem["category"] {
  const normalized = input.trim().toLowerCase()
  if (["tops", "top", "shirt", "tee", "sweater", "hoodie"].includes(normalized)) return "Tops"
  if (["bottoms", "bottom", "pants", "jeans", "trousers", "shorts"].includes(normalized)) return "Bottoms"
  if (["shoes", "shoe", "sneakers", "boots", "loafers"].includes(normalized)) return "Shoes"
  if (["outerwear", "jacket", "coat", "blazer"].includes(normalized)) return "Outerwear"
  return "Accessories"
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { imageDataUrl?: string }
    if (!body.imageDataUrl) {
      return NextResponse.json({ error: "imageDataUrl is required" }, { status: 400 })
    }

    const image = parseDataUrl(body.imageDataUrl)
    if (!image) {
      return NextResponse.json({ error: "Invalid imageDataUrl format" }, { status: 400 })
    }

    const aiResponse = await callGeminiJson<ScanResponse>({
      prompt: [
        "You are a fashion inventory classifier.",
        "Only accept images that show clothing items by themselves, such as flat lays or hanger shots.",
        "Reject images where a person is wearing the clothing, a mannequin is wearing it, or body parts materially block the garment.",
        "If the image should be rejected, return imageAccepted=false, a short rejectionReason, and items=[].",
        "If the image is acceptable, detect visible clothing items from the image and return imageAccepted=true.",
        "Return strict JSON: {\"imageAccepted\":boolean,\"rejectionReason\":string,\"items\":[{\"name\":string,\"category\":\"Tops|Bottoms|Shoes|Outerwear|Accessories\",\"color\":string,\"material\":string,\"warmth\":number 1-10,\"formality\":number 1-10,\"tags\":string[],\"confidence\":number 1-100}]}",
        "If unsure, still output best estimate with lower confidence.",
      ].join(" "),
      image,
      temperature: 0.1,
      maxOutputTokens: 1500,
    })

    if (aiResponse.imageAccepted === false) {
      return NextResponse.json({
        imageAccepted: false,
        rejectionReason:
          aiResponse.rejectionReason?.trim() ||
          "Use a flat lay or hanger photo with the clothing item by itself.",
        items: [],
      })
    }

    const sanitizedItems = (aiResponse.items ?? [])
      .filter((item) => item?.name)
      .map((item, idx) => ({
        id: `detected-${Date.now()}-${idx}`,
        name: item.name.trim(),
        category: sanitizeCategory(item.category),
        color: (item.color ?? "Unknown").trim(),
        material: (item.material ?? "Unknown").trim(),
        warmth: clamp(Number(item.warmth ?? 5), 1, 10),
        formality: clamp(Number(item.formality ?? 5), 1, 10),
        tags: Array.isArray(item.tags) ? item.tags.slice(0, 6).map((tag) => `${tag}`.trim()).filter(Boolean) : [],
        confidence: clamp(Number(item.confidence ?? 65), 1, 100),
        approved: true,
      }))
    return NextResponse.json({ imageAccepted: true, items: sanitizedItems })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to scan image"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
