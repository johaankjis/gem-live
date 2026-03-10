import { GoogleGenAI } from "@google/genai"
import { NextResponse } from "next/server"
import { getGeminiApiKey } from "@/lib/server/gemini"

function createExpiry(minutesFromNow: number) {
  return new Date(Date.now() + minutesFromNow * 60 * 1000).toISOString()
}

export async function POST() {
  try {
    const ai = new GoogleGenAI({
      apiKey: getGeminiApiKey(),
      httpOptions: { apiVersion: "v1alpha" },
    })

    const token = await ai.authTokens.create({
      config: {
        uses: 1,
        expireTime: createExpiry(30),
        newSessionExpireTime: createExpiry(1),
      },
    })

    if (!token.name) {
      throw new Error("Gemini did not return an ephemeral token.")
    }

    return NextResponse.json({
      token: token.name,
    })
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to create Gemini Live token."

    return NextResponse.json({ error: message }, { status: 500 })
  }
}
