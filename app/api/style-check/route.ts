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
  occasion: z.string().trim().min(1).max(128).optional(),
  weather: z.string().trim().min(1).max(256).optional(),
}).strict()

function styleScore(value: unknown) {
  return analysisScore(value, 100, 70)
}

export async function POST(request: Request) {
  try {
    const uid = await requireUser(request, geminiConfigured())
    const body = await readBody(request, schema, imageBodyLimit)
    const image = await validateImage(body.imageDataUrl)
    await reserve(uid, "style")

    const occasion = body.occasion ?? "Business Casual"
    const weather = body.weather ?? "Mild"

    const aiResponse = await callGeminiJson<unknown>({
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

    if (!isRecord(aiResponse) || !isRecord(aiResponse.scores)) throw new ApiError(502)
    const scores = {
      overall: styleScore(aiResponse.scores.overall),
      fit: styleScore(aiResponse.scores.fit),
      colorHarmony: styleScore(aiResponse.scores.colorHarmony),
      occasionMatch: styleScore(aiResponse.scores.occasionMatch),
      weatherApprop: styleScore(aiResponse.scores.weatherApprop),
    }

    const recommendations = analysisTextList(aiResponse.recommendations, 5)
    const alternatives = []
    if (Array.isArray(aiResponse.alternatives)) {
      for (const alt of aiResponse.alternatives) {
        if (!isRecord(alt)) continue
        const reason = analysisText(alt.reason)
        const name = alt.name == null && reason ? "Alternative item" : analysisText(alt.name)
        if (!name) continue

        alternatives.push({
          name,
          reason: reason || "Improves outfit balance",
        })
        if (alternatives.length === 4) break
      }
    }

    return json({ scores, recommendations, alternatives })
  } catch (error) {
    return failure(error)
  }
}
