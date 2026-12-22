import { callGeminiJson } from "@/lib/server/gemini"
import { optionalGeminiUser } from "@/lib/server/security/firebase"
import { failure, json, MiB, readBody } from "@/lib/server/security/http"
import { liveSchema } from "@/lib/server/security/inventory"
import { reserve } from "@/lib/server/security/usage"

type LiveResponse = {
  assistantMessage: string
  matchSuggestions: Array<{
    items: string
    score: "High" | "Medium" | "Low"
  }>
}

const FALLBACK: LiveResponse = {
  assistantMessage:
    "Live copilot is available. Ask for outfit guidance using your current camera view.",
  matchSuggestions: [],
}

export async function POST(request: Request) {
  let body
  try {
    body = await readBody(request, liveSchema, 4 * MiB)
    const uid = await optionalGeminiUser(request)
    if (!uid) return json(FALLBACK)
    await reserve(uid, "live")
  } catch (error) {
    return failure(error)
  }

  try {
    const mode = body.mode ?? "scan"
    const prompt = body.prompt ?? "Give me quick suggestions for what matches this piece."

    const inventory = (body.items ?? []).slice(0, 30).map((item) => ({
      id: item.id,
      name: item.name,
      category: item.category,
      colors: item.colors,
      formality: item.formality,
    }))

    const response = await callGeminiJson<LiveResponse>({
      prompt: [
        "You are a concise live wardrobe copilot.",
        `Mode: ${mode}.`,
        `User prompt: ${prompt}`,
        `Inventory context: ${JSON.stringify(inventory)}.`,
        "Return strict JSON:",
        '{"assistantMessage":string,"matchSuggestions":[{"items":string,"score":"High|Medium|Low"}]}.',
        "Keep assistantMessage to 1-2 short sentences and provide 2 suggestions.",
      ].join(" "),
      temperature: 0.35,
      maxOutputTokens: 900,
    })

    return json({
      assistantMessage: response.assistantMessage ?? FALLBACK.assistantMessage,
      matchSuggestions:
        Array.isArray(response.matchSuggestions) && response.matchSuggestions.length > 0
          ? response.matchSuggestions.slice(0, 3)
          : FALLBACK.matchSuggestions,
    })
  } catch {
    return json(FALLBACK)
  }
}
