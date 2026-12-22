import { z } from "zod"
import { callGeminiJson } from "@/lib/server/gemini"
import { geminiConfigured, requireUser } from "@/lib/server/security/firebase"
import { failure, json, readBody } from "@/lib/server/security/http"
import { imageBodyLimit, imageSource, validateImage } from "@/lib/server/security/images"
import { reserve } from "@/lib/server/security/usage"

const schema = z.object({
  imageDataUrl: imageSource,
}).strict()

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
    const uid = await requireUser(request, geminiConfigured())
    const body = await readBody(request, schema, imageBodyLimit)
    const image = await validateImage(body.imageDataUrl)
    await reserve(uid, "scan")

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
      return json({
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
    return json({ imageAccepted: true, items: sanitizedItems })
  } catch (error) {
    return failure(error)
  }
}
