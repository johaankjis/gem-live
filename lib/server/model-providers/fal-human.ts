import { getFileUrl, isRecord, normalizeTaskStatus, type JsonRecord } from "./shared"
import type { HumanModelProvider, ModelTaskResult } from "./types"
import { isTaskId, ProviderError, providerBaseUrl, requestJson, safeReason } from "./upstream"

const DEFAULT_BASE_URL = "https://queue.fal.run"
const DEFAULT_MODEL_ID = "fal-ai/sam-3/3d-body"
// Submissions can carry up to two images as data URIs.
const CREATE_TIMEOUT_MS = 60_000
// Shared by every status and result request of one poll.
const POLL_TIMEOUT_MS = 30_000
// Results include body parameters for each detected person, and statuses include logs.
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024

function readFalApiKey() {
  return process.env.FAL_API_KEY?.trim() || process.env.FAL_KEY?.trim()
}

function getFalApiKey() {
  const apiKey = readFalApiKey()
  if (!apiKey) {
    throw new Error("Missing FAL_API_KEY")
  }

  return apiKey
}

function getFalModelId() {
  return (process.env.FAL_HUMAN_MODEL_ID || DEFAULT_MODEL_ID).replace(/^\/+|\/+$/g, "")
}

// Infrastructure errors have error_type. Model errors have a list of typed details.
function falErrorReason(payload: JsonRecord) {
  const detail: unknown = Array.isArray(payload.detail) ? payload.detail[0] : undefined
  return payload.error_type ?? (isRecord(detail) ? detail.type : payload.type)
}

function falRequest(path: string, signal: AbortSignal, body?: unknown) {
  return requestJson({
    provider: "fal",
    url: `${providerBaseUrl("FAL_QUEUE_BASE_URL", process.env.FAL_QUEUE_BASE_URL || DEFAULT_BASE_URL)}${path}`,
    method: body === undefined ? "GET" : "POST",
    headers: { Authorization: `Key ${getFalApiKey()}` },
    body,
    signal,
    maxBytes: MAX_RESPONSE_BYTES,
    errorReason: falErrorReason,
  })
}

function getFalModelPollingPaths(taskId: string, suffix: "status" | "result") {
  const modelId = getFalModelId()
  const modelSegments = modelId.split("/").filter(Boolean)
  const primaryModelPath = `/${modelId}`
  const fallbackModelPath =
    modelSegments.length > 2 ? `/${modelSegments.slice(0, modelSegments.length - 1).join("/")}` : undefined

  const endpoint = suffix === "status" ? `/requests/${taskId}/status?logs=1` : `/requests/${taskId}`
  return [primaryModelPath, fallbackModelPath]
    .filter((path): path is string => Boolean(path))
    .map((path) => `${path}${endpoint}`)
}

// The queue answers 405 when a polling URL includes the model's endpoint path.
async function falPoll(taskId: string, suffix: "status" | "result", signal: AbortSignal) {
  let lastError: unknown

  for (const path of getFalModelPollingPaths(taskId, suffix)) {
    try {
      return await falRequest(path, signal)
    } catch (error) {
      if (!(error instanceof ProviderError && error.status === 405)) throw error
      lastError = error
    }
  }

  throw lastError
}

function failedTask(taskId: string, raw: JsonRecord, reason?: unknown): ModelTaskResult {
  const code = safeReason(reason)
  return {
    provider: "fal",
    taskId,
    status: "failed",
    error: `fal generation failed${code ? ` (${code})` : ""}`,
    raw,
  }
}

function parseFalResponse(taskId: string, payload: JsonRecord): ModelTaskResult {
  const response = isRecord(payload.response) ? payload.response : payload
  // fal returns a null GLB when the export fails, even though the job completed.
  const modelUrl = getFileUrl(response.model_glb)
  if (!modelUrl) return { ...failedTask(taskId, payload), error: "fal finished without a usable model" }

  const visualizationUrl = getFileUrl(response.visualization)
  const meshes: unknown[] = Array.isArray(response.meshes) ? response.meshes : []

  return {
    provider: "fal",
    taskId,
    status: "ready",
    modelUrl,
    thumbnailUrl: visualizationUrl,
    previewUrl: visualizationUrl,
    metadata: isRecord(response.metadata) ? response.metadata : undefined,
    extraAssetUrls: meshes.map(getFileUrl).filter((url): url is string => Boolean(url)),
    raw: payload,
  }
}

export const falHumanProvider: HumanModelProvider = {
  provider: "fal",
  isConfigured() {
    return Boolean(readFalApiKey())
  },
  async createTask(input) {
    const payload = await falRequest(`/${getFalModelId()}`, AbortSignal.timeout(CREATE_TIMEOUT_MS), {
      image_url: input.imageUrl,
      mask_url: input.maskUrl,
      export_meshes: input.exportMeshes ?? true,
      include_3d_keypoints: input.include3dKeypoints ?? true,
    })

    const taskId = payload.request_id
    if (!isTaskId(taskId)) throw new ProviderError("fal", "malformed")

    return {
      provider: "fal",
      taskId,
      status: normalizeTaskStatus(typeof payload.status === "string" ? payload.status : undefined),
      raw: payload,
    }
  },
  async getTask(taskId) {
    if (!isTaskId(taskId)) throw new Error("Invalid fal task ID")
    const signal = AbortSignal.timeout(POLL_TIMEOUT_MS)
    const payload = await falPoll(taskId, "status", signal)

    // Without a status the client would poll a broken response as if it were running.
    if (typeof payload.status !== "string" || !payload.status.trim() ||
        (payload.request_id !== undefined && payload.request_id !== taskId)) {
      throw new ProviderError("fal", "malformed")
    }

    // Failed jobs are also COMPLETED, with an error next to the status.
    const status = normalizeTaskStatus(payload.status)
    if (status === "failed" || (status === "ready" && (payload.error || payload.error_type))) {
      return failedTask(taskId, payload, payload.error_type)
    }
    if (status !== "ready") return { provider: "fal", taskId, status, raw: payload }

    try {
      return parseFalResponse(taskId, await falPoll(taskId, "result", signal))
    } catch (error) {
      // The model refused this input, for example because no person was found.
      // The job is over, so report that instead of a failed poll.
      if (error instanceof ProviderError && error.status === 422) return failedTask(taskId, payload, error.reason)
      throw error
    }
  },
}
