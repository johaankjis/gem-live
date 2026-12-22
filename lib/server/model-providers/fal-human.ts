import {
  getFileUrl,
  getNestedRecord,
  getNestedString,
  isRecord,
  normalizeTaskStatus,
  type JsonRecord,
} from "./shared"
import type { HumanModelProvider, ModelTaskResult } from "./types"

const FAL_QUEUE_BASE_URL = process.env.FAL_QUEUE_BASE_URL ?? "https://queue.fal.run"
const FAL_HUMAN_MODEL_ID = process.env.FAL_HUMAN_MODEL_ID ?? "fal-ai/sam-3/3d-body"

class FalHttpError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = "FalHttpError"
    this.status = status
  }
}

function getFalApiKey() {
  const apiKey = process.env.FAL_API_KEY ?? process.env.FAL_KEY
  if (!apiKey) {
    throw new Error("Missing FAL_API_KEY")
  }

  return apiKey
}

function getFalQueueBaseUrl() {
  let url: URL

  try {
    url = new URL(FAL_QUEUE_BASE_URL)
  } catch {
    throw new Error("Invalid FAL_QUEUE_BASE_URL")
  }

  return url.toString().replace(/\/+$/, "")
}

async function falFetch(path: string, init?: RequestInit) {
  const response = await fetch(`${getFalQueueBaseUrl()}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Key ${getFalApiKey()}`,
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  })

  const responseText = await response.text()
  const parsed = responseText
    ? (() => {
        try {
          return JSON.parse(responseText)
        } catch {
          return {}
        }
      })()
    : {}
  const payload = (isRecord(parsed) ? parsed : {}) as JsonRecord
  if (!response.ok) {
    const fallbackMessage = responseText.trim() ? responseText.trim() : `fal request failed with status ${response.status}`
    const message =
      getNestedString(payload, ["message", "detail"]) ??
      getNestedString(payload, ["error"]) ??
      fallbackMessage
    throw new FalHttpError(message, response.status)
  }

  return payload
}

function getFalModelPollingPaths(taskId: string, suffix: "status" | "result") {
  const normalizedModelId = FAL_HUMAN_MODEL_ID.replace(/^\/+|\/+$/g, "")
  const modelSegments = normalizedModelId.split("/").filter(Boolean)
  const primaryModelPath = `/${normalizedModelId}`
  const fallbackModelPath =
    modelSegments.length > 2 ? `/${modelSegments.slice(0, modelSegments.length - 1).join("/")}` : undefined

  const endpoint = suffix === "status" ? `/requests/${taskId}/status?logs=1` : `/requests/${taskId}`
  return [primaryModelPath, fallbackModelPath]
    .filter((path): path is string => Boolean(path))
    .map((path) => `${path}${endpoint}`)
}

async function falFetchWithMethodFallback(paths: string[], method: "GET") {
  let lastError: unknown

  for (const path of paths) {
    try {
      return await falFetch(path, { method })
    } catch (error) {
      if (error instanceof FalHttpError && error.status === 405) {
        lastError = error
        continue
      }

      throw error
    }
  }

  throw lastError ?? new Error("fal request failed")
}

function parseFalResponse(taskId: string, payload: JsonRecord): ModelTaskResult {
  const response = getNestedRecord(payload, ["response"]) ?? payload
  const visualization = response.visualization
  const meshes = Array.isArray(response.meshes) ? response.meshes : []
  const metadata = response.metadata
  const extraAssetUrls = meshes
    .map((mesh) => getFileUrl(mesh))
    .filter((url): url is string => Boolean(url))

  return {
    provider: "fal",
    taskId,
    // Reaching the result endpoint means the Fal job already completed successfully.
    status: "ready",
    modelUrl: getFileUrl(response.model_glb) ?? getNestedString(response, ["model_glb"]),
    thumbnailUrl: getFileUrl(visualization),
    previewUrl: getFileUrl(visualization),
    metadata: isRecord(metadata) ? metadata : undefined,
    extraAssetUrls,
    raw: payload,
  }
}

export const falHumanProvider: HumanModelProvider = {
  provider: "fal",
  isConfigured() {
    return Boolean(process.env.FAL_API_KEY ?? process.env.FAL_KEY)
  },
  async createTask(input) {
    const payload = await falFetch(`/${FAL_HUMAN_MODEL_ID}`, {
      method: "POST",
      body: JSON.stringify({
        image_url: input.imageUrl,
        mask_url: input.maskUrl,
        export_meshes: input.exportMeshes ?? true,
        include_3d_keypoints: input.include3dKeypoints ?? true,
      }),
    })

    const taskId = getNestedString(payload, ["request_id"])
    if (!taskId) {
      throw new Error("fal response did not include a request id")
    }

    return {
      provider: "fal",
      taskId,
      status: normalizeTaskStatus(getNestedString(payload, ["status"])),
      raw: payload,
    }
  },
  async getTask(taskId) {
    const statusPayload = await falFetchWithMethodFallback(getFalModelPollingPaths(taskId, "status"), "GET")

    const status = normalizeTaskStatus(getNestedString(statusPayload, ["status"]))
    if (status !== "ready") {
      return {
        provider: "fal",
        taskId,
        status,
        error: getNestedString(statusPayload, ["message", "detail", "error"]),
        raw: statusPayload,
      }
    }

    const resultPayload = await falFetchWithMethodFallback(getFalModelPollingPaths(taskId, "result"), "GET")

    return parseFalResponse(taskId, resultPayload)
  },
}
