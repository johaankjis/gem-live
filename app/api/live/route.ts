import { NextResponse } from "next/server"
import type { ClothingItem } from "@/lib/data"
import { callGeminiJson } from "@/lib/server/gemini"

type LiveRequest = {
  mode?: "scan" | "outfit-build" | "style-check"
  prompt?: string
  items?: ClothingItem[]
}

type LiveResponse = {
  assistantMessage: string
  matchSuggestions: Array<{
    items: string
    score: "High" | "Medium" | "Low"
  }>
}

const FALLBACK: LiveResponse = {
  assistantMessage:
    "I can see your wardrobe context. Hold up one piece and I will suggest matching tops, bottoms, and shoes in real time.",
  matchSuggestions: [
    { items: "Navy Chinos + White Sneakers", score: "High" },
    { items: "Black Jeans + Brown Boots", score: "Medium" },
  ],
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as LiveRequest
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

    return NextResponse.json({
      assistantMessage: response.assistantMessage ?? FALLBACK.assistantMessage,
      matchSuggestions:
        Array.isArray(response.matchSuggestions) && response.matchSuggestions.length > 0
          ? response.matchSuggestions.slice(0, 3)
          : FALLBACK.matchSuggestions,
    })
  } catch {
    return NextResponse.json(FALLBACK)
  }
}
