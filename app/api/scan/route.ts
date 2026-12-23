import { z } from "zod"
import { callGeminiJson } from "@/lib/server/gemini"
import { isRecord } from "@/lib/server/model-providers/shared"
import { geminiConfigured, requireUser } from "@/lib/server/security/firebase"
import { ApiError, failure, json, readBody } from "@/lib/server/security/http"
import { analysisScore, analysisText, analysisTextList } from "@/lib/server/security/image-analysis"
import { imageBodyLimit, imageSource, validateImage } from "@/lib/server/security/images"
import { reserve } from "@/lib/server/security/usage"

const schema = z.object({
  imageDataUrl: imageSource,
}).strict()

function sanitizeCategory(input: string) {
  const normalized = input.toLowerCase()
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

    const aiResponse = await callGeminiJson<unknown>({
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

    if (!isRecord(aiResponse)) throw new ApiError(502)
    if (aiResponse.imageAccepted === false) {
      return json({
        imageAccepted: false,
        rejectionReason:
          analysisText(aiResponse.rejectionReason) ||
          "Use a flat lay or hanger photo with the clothing item by itself.",
        items: [],
      })
    }

    const { imageAccepted, items } = aiResponse
    if ((imageAccepted !== undefined && imageAccepted !== true) || !Array.isArray(items)) {
      throw new ApiError(502)
    }

    const sanitizedItems = []
    for (const item of items) {
      if (!isRecord(item)) continue
      const name = analysisText(item.name)
      const category = analysisText(item.category)
      if (!name || !category) continue

      sanitizedItems.push({
        id: `detected-${Date.now()}-${sanitizedItems.length}`,
        name,
        category: sanitizeCategory(category),
        color: analysisText(item.color) || "Unknown",
        material: analysisText(item.material) || "Unknown",
        warmth: analysisScore(item.warmth, 10, 5),
        formality: analysisScore(item.formality, 10, 5),
        tags: analysisTextList(item.tags, 6),
        confidence: analysisScore(item.confidence, 100, 65),
        approved: true,
      })
    }
    if (items.length && !sanitizedItems.length) throw new ApiError(502)
    return json({ imageAccepted: true, items: sanitizedItems })
  } catch (error) {
    return failure(error)
  }
}
