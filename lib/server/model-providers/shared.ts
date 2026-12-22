export type JsonRecord = Record<string, unknown>

export type NormalizedTaskStatus = "queued" | "processing" | "ready" | "failed"

export function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

// Only a string stored under one of the keys counts. Returning any nested string
// would turn, for example, a status into a task ID when the ID is missing.
export function getNestedString(value: unknown, keys: string[]): string | undefined {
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

export function getNestedRecord(value: unknown, keys: string[]): JsonRecord | undefined {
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

// Accepts a URL or a file object with one. Browsers load these, so require HTTPS.
export function getFileUrl(value: unknown): string | undefined {
  const url = isRecord(value) ? value.url : value
  if (typeof url !== "string") return undefined
  return URL.parse(url)?.protocol === "https:" ? url.trim() : undefined
}

export function normalizeTaskStatus(status?: string): NormalizedTaskStatus {
  const normalized = status?.trim().toLowerCase()
  if (!normalized) return "processing"
  if (["queued", "pending", "submitted", "in_queue"].includes(normalized)) return "queued"
  if (["running", "processing", "in_progress", "executing"].includes(normalized)) return "processing"
  if (["success", "succeeded", "done", "completed", "ready"].includes(normalized)) return "ready"
  if (["failed", "error", "cancelled", "canceled", "banned", "expired"].includes(normalized)) return "failed"
  return "processing"
}
