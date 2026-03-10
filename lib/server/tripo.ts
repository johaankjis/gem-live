const TRIPO_API_BASE_URL = process.env.TRIPO_API_BASE_URL ?? "https://api.tripo3d.ai"

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function getNestedString(value: unknown, keys: string[]): string | undefined {
  if (typeof value === "string" && value.trim()) return value
  if (Array.isArray(value)) {
    for (const entry of value) {
      const resolved = getNestedString(entry, keys)
      if (resolved) return resolved
    }
    return undefined
  }
  if (!isRecord(value)) return undefined

  for (const [key, nested] of Object.entries(value)) {
    if (keys.includes(key) && typeof nested === "string" && nested.trim()) {
      return nested
    }
  }

  for (const nested of Object.values(value)) {
    const resolved = getNestedString(nested, keys)
    if (resolved) return resolved
  }

  return undefined
}

function getNestedRecord(value: unknown, keys: string[]): JsonRecord | undefined {
  if (Array.isArray(value)) {
    for (const entry of value) {
      const resolved = getNestedRecord(entry, keys)
      if (resolved) return resolved
    }
    return undefined
  }
  if (!isRecord(value)) return undefined

  for (const [key, nested] of Object.entries(value)) {
    if (keys.includes(key) && isRecord(nested)) {
      return nested
    }
  }

  for (const nested of Object.values(value)) {
    const resolved = getNestedRecord(nested, keys)
    if (resolved) return resolved
  }

  return undefined
}

export function isTripoConfigured() {
  return Boolean(process.env.TRIPO_API_KEY)
}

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

export async function createTripoImageToModelTask(params: {
  imageUrl: string
  fileType?: string
}) {
  const payload = await tripoFetch("/v2/openapi/task", {
    method: "POST",
    body: JSON.stringify({
      type: "image_to_model",
      file: {
        type: params.fileType ?? "jpg",
        url: params.imageUrl,
      },
      face_limit: 10000,
    }),
  })

  const taskId = getNestedString(payload, ["task_id", "taskId", "id"])
  if (!taskId) {
    throw new Error("Tripo response did not include a task id")
  }

  return {
    taskId,
    status: getNestedString(payload, ["status"]) ?? "queued",
    raw: payload,
  }
}

export async function getTripoTask(taskId: string) {
  const payload = await tripoFetch(`/v2/openapi/task/${taskId}`, {
    method: "GET",
  })

  const status = getNestedString(payload, ["status"]) ?? "processing"
  const output = getNestedRecord(payload, ["output", "result", "model"])

  return {
    taskId,
    status,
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
}
