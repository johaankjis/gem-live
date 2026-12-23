import { GoogleGenAI } from "@google/genai"
import { z } from "zod"
import { geminiConfigured, requireUser } from "@/lib/server/security/firebase"
import { failure, json, readBody } from "@/lib/server/security/http"
import { reserve } from "@/lib/server/security/usage"
import { getGeminiApiKey } from "@/lib/server/gemini"

function createExpiry(minutesFromNow: number) {
  return new Date(Date.now() + minutesFromNow * 60 * 1000).toISOString()
}

export async function POST(request: Request) {
  try {
    const uid = await requireUser(request, geminiConfigured())
    await readBody(request, z.object({}).strict(), 1024, true)
    await reserve(uid, "token")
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

    return json({ token: token.name })
  } catch (error) {
    return failure(error)
  }
}
