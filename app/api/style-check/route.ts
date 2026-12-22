import { z } from "zod"
import { callGeminiJson } from "@/lib/server/gemini"
import { geminiConfigured, requireUser } from "@/lib/server/security/firebase"
import { failure, json, readBody } from "@/lib/server/security/http"
import { imageBodyLimit, imageSource, validateImage } from "@/lib/server/security/images"
import { reserve } from "@/lib/server/security/usage"

const schema = z.object({
  imageDataUrl: imageSource,
  occasion: z.string().trim().min(1).max(128).optional(),
  weather: z.string().trim().min(1).max(256).optional(),
}).strict()

type Alternative = {
  name: string
  reason: string
}

type StyleCheckResult = {
  scores: {
    overall: number
    fit: number
    colorHarmony: number
    occasionMatch: number
    weatherApprop: number
  }
  recommendations: string[]
  alternatives: Alternative[]
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

export async function POST(request: Request) {
  try {
    const uid = await requireUser(request, geminiConfigured())
    const body = await readBody(request, schema, imageBodyLimit)
    const image = await validateImage(body.imageDataUrl)
    await reserve(uid, "style")

    const occasion = body.occasion ?? "Business Casual"
    const weather = body.weather ?? "Mild"

    const aiResponse = await callGeminiJson<StyleCheckResult>({
      prompt: [
        "You are a practical personal stylist.",
        `Analyze the outfit for occasion: ${occasion}.`,
        `Weather context: ${weather}.`,
        "Return strict JSON with this schema:",
        '{"scores":{"overall":number,"fit":number,"colorHarmony":number,"occasionMatch":number,"weatherApprop":number},"recommendations":string[],"alternatives":[{"name":string,"reason":string}]}.',
        "All scores must be 1-100.",
        "Provide 3-5 concise recommendations and 2-4 alternatives.",
      ].join(" "),
      image,
      temperature: 0.2,
      maxOutputTokens: 1400,
    })

    const scores = {
      overall: clamp(Number(aiResponse.scores?.overall ?? 70), 1, 100),
      fit: clamp(Number(aiResponse.scores?.fit ?? 70), 1, 100),
      colorHarmony: clamp(Number(aiResponse.scores?.colorHarmony ?? 70), 1, 100),
      occasionMatch: clamp(Number(aiResponse.scores?.occasionMatch ?? 70), 1, 100),
      weatherApprop: clamp(Number(aiResponse.scores?.weatherApprop ?? 70), 1, 100),
    }

    const recommendations = Array.isArray(aiResponse.recommendations)
      ? aiResponse.recommendations.map((entry) => `${entry}`.trim()).filter(Boolean).slice(0, 5)
      : []

    const alternatives = Array.isArray(aiResponse.alternatives)
      ? aiResponse.alternatives
          .map((alt) => ({
            name: `${alt.name ?? "Alternative item"}`.trim(),
            reason: `${alt.reason ?? "Improves outfit balance"}`.trim(),
          }))
          .filter((alt) => alt.name.length > 0)
          .slice(0, 4)
      : []

    return json({ scores, recommendations, alternatives })
  } catch (error) {
    return failure(error)
  }
}
