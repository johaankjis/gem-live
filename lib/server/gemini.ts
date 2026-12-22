import { isRecord, type JsonRecord } from "./model-providers/shared"
import { ProviderError, providerBaseUrl, requestJson } from "./model-providers/upstream"

const DEFAULT_BASE_URL = "https://generativelanguage.googleapis.com"
const DEFAULT_MODEL = "gemini-2.5-flash"
const REQUEST_TIMEOUT_MS = 60_000
// Callers request at most 2048 output tokens, so real responses are far smaller.
const MAX_RESPONSE_BYTES = 1024 * 1024

type InlineImagePart = {
  inlineData: {
    mimeType: string
    data: string
  }
}

type TextPart = {
  text: string
}

type ContentPart = TextPart | InlineImagePart

type GenerateContentRequest = {
  contents: Array<{
    role: "user"
    parts: ContentPart[]
  }>
  generationConfig?: {
    temperature?: number
    responseMimeType?: string
    maxOutputTokens?: number
  }
}

function extractJsonFromText(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fenced?.[1]) return fenced[1].trim()

  const start = text.search(/[\[{]/)
  const endObject = text.lastIndexOf("}")
  const endArray = text.lastIndexOf("]")
  const end = Math.max(endObject, endArray)

  if (start >= 0 && end > start) {
    return text.slice(start, end + 1)
  }

  return text
}

function parseJsonText(text: string): unknown {
  for (const candidate of [text, extractJsonFromText(text)]) {
    try {
      return JSON.parse(candidate)
    } catch {
      // A SyntaxError message quotes model output, so it is not rethrown.
    }
  }
  return undefined
}

function parseResponse(payload: JsonRecord): object {
  const feedback = payload.promptFeedback
  if (isRecord(feedback) && feedback.blockReason) {
    throw new ProviderError("Gemini", "rejected", { reason: feedback.blockReason })
  }

  const candidate: unknown = Array.isArray(payload.candidates) ? payload.candidates[0] : undefined
  if (!isRecord(candidate)) throw new ProviderError("Gemini", "malformed")

  // A safety or policy stop can leave partial text that should not be used.
  const reason = candidate.finishReason
  if (reason && !["STOP", "MAX_TOKENS", "FINISH_REASON_UNSPECIFIED"].includes(String(reason))) {
    throw new ProviderError("Gemini", "rejected", { reason })
  }

  const parts = isRecord(candidate.content) ? candidate.content.parts : undefined
  const text = (Array.isArray(parts) ? parts : [])
    .map((part: unknown) => (isRecord(part) && part.thought !== true && typeof part.text === "string" ? part.text : ""))
    .join("")

  // Callers read properties from the result, so null and scalars are unusable.
  const value = parseJsonText(text)
  if (typeof value !== "object" || value === null) throw new ProviderError("Gemini", "malformed", { reason })
  return value
}

export function getGeminiApiKey(): string {
  const key = process.env.GEMINI_API_KEY?.trim()
  if (!key) {
    throw new Error("Missing GEMINI_API_KEY")
  }

  return key
}

export async function callGeminiJson<T>(params: {
  prompt: string
  image?: { mimeType: string; data: string }
  temperature?: number
  maxOutputTokens?: number
  model?: string
}): Promise<T> {
  const apiKey = getGeminiApiKey()
  const baseUrl = providerBaseUrl("GEMINI_API_BASE_URL", process.env.GEMINI_API_BASE_URL || DEFAULT_BASE_URL)
  const model = params.model ?? (process.env.GEMINI_MODEL || DEFAULT_MODEL)

  const parts: ContentPart[] = [{ text: params.prompt }]
  if (params.image) {
    parts.push({
      inlineData: {
        mimeType: params.image.mimeType,
        data: params.image.data,
      },
    })
  }

  const body: GenerateContentRequest = {
    contents: [{ role: "user", parts }],
    generationConfig: {
      temperature: params.temperature ?? 0.2,
      responseMimeType: "application/json",
      maxOutputTokens: params.maxOutputTokens ?? 2048,
    },
  }

  const payload = await requestJson({
    provider: "Gemini",
    url: `${baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    method: "POST",
    // A header keeps the key out of URLs, which end up in logs and error details.
    headers: { "x-goog-api-key": apiKey },
    body,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    maxBytes: MAX_RESPONSE_BYTES,
    errorReason: (error) => (isRecord(error.error) ? error.error.status : undefined),
  })

  // T describes the prompt's schema. Only the outer object is checked here, so
  // callers still need to validate its fields.
  return parseResponse(payload) as T
}

export function parseDataUrl(dataUrl: string): { mimeType: string; data: string } | null {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/)
  if (!match) return null

  return {
    mimeType: match[1],
    data: match[2],
  }
}
