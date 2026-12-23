import { getFileUrl, isRecord, normalizeTaskStatus, type JsonRecord } from "./shared"
import type { GarmentModelProvider } from "./types"
import { isTaskId, ProviderError, providerBaseUrl, requestJson, safeReason } from "./upstream"

const DEFAULT_BASE_URL = "https://api.tripo3d.ai"
const CREATE_TIMEOUT_MS = 60_000
const POLL_TIMEOUT_MS = 30_000
const MAX_RESPONSE_BYTES = 1024 * 1024

// Documented V2 names come last, after the V3-style and earlier aliases.
const MODEL_KEYS = [
  "model_url", "modelUrl", "glb_url", "glbUrl", "mesh_url", "meshUrl",
  "model", "pbr_model", "base_model",
]
const RENDER_KEYS = ["rendered_image_url", "rendered_image"]
const THUMBNAIL_KEYS = ["thumbnail_url", "thumbnailUrl", "cover_url", "coverUrl", ...RENDER_KEYS]
const PREVIEW_KEYS = ["preview_url", "previewUrl", "render_url", "renderUrl", ...RENDER_KEYS]

function getTripoApiKey() {
  const apiKey = process.env.TRIPO_API_KEY?.trim()
  if (!apiKey) {
    throw new Error("Missing TRIPO_API_KEY")
  }

  return apiKey
}

function getTripoBaseUrl() {
  const baseUrl = providerBaseUrl("TRIPO_API_BASE_URL", process.env.TRIPO_API_BASE_URL || DEFAULT_BASE_URL)
  const { hostname } = new URL(baseUrl)
  if (hostname !== "tripo3d.ai" && !hostname.endsWith(".tripo3d.ai")) {
    throw new Error("TRIPO_API_BASE_URL must point to api.tripo3d.ai")
  }

  return baseUrl
}

async function tripoRequest(path: string, timeoutMs: number, body?: unknown) {
  const payload = await requestJson({
    provider: "Tripo",
    url: `${getTripoBaseUrl()}/v2/openapi/task${path}`,
    method: body === undefined ? "GET" : "POST",
    headers: { Authorization: `Bearer ${getTripoApiKey()}` },
    body,
    signal: AbortSignal.timeout(timeoutMs),
    maxBytes: MAX_RESPONSE_BYTES,
    errorReason: (error) => error.code,
  })

  // Tripo can report a failure in the envelope of a successful HTTP response.
  if (payload.code !== undefined && payload.code !== 0) {
    throw new ProviderError("Tripo", "rejected", { reason: payload.code })
  }
  if (!isRecord(payload.data)) throw new ProviderError("Tripo", "malformed")
  return { payload, data: payload.data }
}

function findUrl(data: JsonRecord, keys: string[]) {
  for (const output of [data.output, data.result]) {
    if (!isRecord(output)) continue
    for (const key of keys) {
      const url = getFileUrl(output[key])
      if (url) return url
    }
  }
  return undefined
}

export const tripoGarmentProvider: GarmentModelProvider = {
  provider: "tripo",
  isConfigured() {
    return Boolean(process.env.TRIPO_API_KEY?.trim())
  },
  async createTask(input) {
    const { payload, data } = await tripoRequest("", CREATE_TIMEOUT_MS, {
      type: "image_to_model",
      file: {
        type: input.fileType ?? "jpg",
        url: input.imageUrl,
      },
      face_limit: 10000,
    })

    const taskId = data.task_id
    if (!isTaskId(taskId)) throw new ProviderError("Tripo", "malformed")

    return {
      provider: "tripo",
      taskId,
      // A new task usually has no status yet.
      status: normalizeTaskStatus(typeof data.status === "string" ? data.status : undefined),
      raw: payload,
    }
  },
  async getTask(taskId) {
    if (!isTaskId(taskId)) throw new Error("Invalid Tripo task ID")
    const { payload, data } = await tripoRequest(`/${taskId}`, POLL_TIMEOUT_MS)

    // Without a status the client would poll a broken response as if it were running.
    if (typeof data.status !== "string" || !data.status.trim() || (data.task_id !== undefined && data.task_id !== taskId)) {
      throw new ProviderError("Tripo", "malformed")
    }

    const result = { provider: "tripo" as const, taskId, raw: payload }
    const status = normalizeTaskStatus(data.status)
    if (status === "failed") {
      const code = safeReason(data.error_code)
      return { ...result, status, error: `Tripo generation failed${code ? ` (${code})` : ""}` }
    }
    if (status !== "ready") return { ...result, status }

    const modelUrl = findUrl(data, MODEL_KEYS)
    if (!modelUrl) return { ...result, status: "failed", error: "Tripo finished without a usable model" }
    return {
      ...result,
      status,
      modelUrl,
      thumbnailUrl: findUrl(data, THUMBNAIL_KEYS),
      previewUrl: findUrl(data, PREVIEW_KEYS),
    }
  },
}
