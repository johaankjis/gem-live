import {
  getNestedRecord,
  getNestedString,
  normalizeTaskStatus,
  type JsonRecord,
} from "./shared"
import type { GarmentModelProvider } from "./types"

const TRIPO_API_BASE_URL = process.env.TRIPO_API_BASE_URL ?? "https://api.tripo3d.ai"

function getTripoApiKey() {
  const apiKey = process.env.TRIPO_API_KEY
  if (!apiKey) {
    throw new Error("Missing TRIPO_API_KEY")
  }

  return apiKey
}

function getTripoBaseUrl() {
  let url: URL

  try {
    url = new URL(TRIPO_API_BASE_URL)
  } catch {
    throw new Error("Invalid TRIPO_API_BASE_URL")
  }

  const hostname = url.hostname.toLowerCase()
  if (!hostname.includes("tripo3d.ai")) {
    throw new Error("TRIPO_API_BASE_URL must point to api.tripo3d.ai")
  }

  return url.toString().replace(/\/+$/, "")
}

async function tripoFetch(path: string, init?: RequestInit) {
  const response = await fetch(`${getTripoBaseUrl()}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${getTripoApiKey()}`,
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  })

  const payload = (await response.json().catch(() => ({}))) as JsonRecord
  if (!response.ok) {
    const message =
      getNestedString(payload, ["message", "error_message", "detail"]) ??
      `Tripo request failed with status ${response.status}`
    throw new Error(message)
  }

  return payload
}

export const tripoGarmentProvider: GarmentModelProvider = {
  provider: "tripo",
  isConfigured() {
    return Boolean(process.env.TRIPO_API_KEY)
  },
  async createTask(input) {
    const payload = await tripoFetch("/v2/openapi/task", {
      method: "POST",
      body: JSON.stringify({
        type: "image_to_model",
        file: {
          type: input.fileType ?? "jpg",
          url: input.imageUrl,
        },
        face_limit: 10000,
      }),
    })

    const taskId = getNestedString(payload, ["task_id", "taskId", "id"])
    if (!taskId) {
      throw new Error("Tripo response did not include a task id")
    }

    return {
      provider: "tripo",
      taskId,
      status: normalizeTaskStatus(getNestedString(payload, ["status"])),
      raw: payload,
    }
  },
  async getTask(taskId) {
    const payload = await tripoFetch(`/v2/openapi/task/${taskId}`, {
      method: "GET",
    })

    const output = getNestedRecord(payload, ["output", "result", "model"])

    return {
      provider: "tripo",
      taskId,
      status: normalizeTaskStatus(getNestedString(payload, ["status"])),
      modelUrl:
        getNestedString(output, ["model_url", "modelUrl", "glb_url", "glbUrl", "mesh_url", "meshUrl"]) ??
        getNestedString(payload, ["model_url", "modelUrl", "glb_url", "glbUrl", "mesh_url", "meshUrl"]),
      thumbnailUrl:
        getNestedString(output, ["thumbnail_url", "thumbnailUrl", "cover_url", "coverUrl"]) ??
        getNestedString(payload, ["thumbnail_url", "thumbnailUrl", "cover_url", "coverUrl"]),
      previewUrl:
        getNestedString(output, ["preview_url", "previewUrl", "render_url", "renderUrl"]) ??
        getNestedString(payload, ["preview_url", "previewUrl", "render_url", "renderUrl"]),
      error: getNestedString(payload, ["message", "error_message", "error", "detail"]),
      raw: payload,
    }
  },
}
