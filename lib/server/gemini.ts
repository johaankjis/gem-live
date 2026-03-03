const GEMINI_API_BASE_URL = process.env.GEMINI_API_BASE_URL ?? "https://generativelanguage.googleapis.com"
const DEFAULT_MODEL = process.env.GEMINI_MODEL ?? "gemini-2.0-flash"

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

type GeminiResponse = {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string
      }>
    }
  }>
  error?: {
    message?: string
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

function extractResponseText(payload: GeminiResponse): string {
  return payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("\n") ?? ""
}

export function getGeminiApiKey(): string {
  const key = process.env.GEMINI_API_KEY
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
  const model = params.model ?? DEFAULT_MODEL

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

  const response = await fetch(
    `${GEMINI_API_BASE_URL}/v1beta/models/${model}:generateContent?key=${apiKey}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      cache: "no-store",
    }
  )

  const payload = (await response.json()) as GeminiResponse
  if (!response.ok) {
    throw new Error(payload.error?.message ?? `Gemini request failed with status ${response.status}`)
  }

  const text = extractResponseText(payload)
  if (!text) {
    throw new Error("Gemini returned an empty response")
  }

  const jsonText = extractJsonFromText(text)
  return JSON.parse(jsonText) as T
}

export function parseDataUrl(dataUrl: string): { mimeType: string; data: string } | null {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/)
  if (!match) return null

  return {
    mimeType: match[1],
    data: match[2],
  }
}
