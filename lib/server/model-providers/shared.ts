export type JsonRecord = Record<string, unknown>

export type NormalizedTaskStatus = "queued" | "processing" | "ready" | "failed"

export function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function getNestedString(value: unknown, keys: string[]): string | undefined {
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

export function getFileUrl(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value
  if (!isRecord(value)) return undefined
  const url = value.url
  return typeof url === "string" && url.trim() ? url : undefined
}

export function normalizeTaskStatus(status?: string): NormalizedTaskStatus {
  const normalized = status?.trim().toLowerCase()
  if (!normalized) return "processing"
  if (["queued", "pending", "submitted", "in_queue"].includes(normalized)) return "queued"
  if (["running", "processing", "in_progress", "executing"].includes(normalized)) return "processing"
  if (["success", "succeeded", "done", "completed", "ready"].includes(normalized)) return "ready"
  if (["failed", "error", "cancelled", "canceled"].includes(normalized)) return "failed"
  return "processing"
}
