import type { ZodType, ZodTypeDef } from "zod"

const messages = {
  400: "Invalid request",
  401: "Sign in required",
  404: "Task not found",
  429: "Request limit exceeded",
  502: "Provider request failed",
  503: "Service unavailable",
}

export class ApiError extends Error {
  constructor(readonly status: keyof typeof messages) {
    super(messages[status])
  }
}

class InvalidJson extends ApiError {
  constructor() {
    super(400)
  }
}

export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } })
}

export function failure(error: unknown) {
  if (error instanceof InvalidJson) return json({ error: "Invalid JSON body" }, 400)
  const status = error instanceof ApiError ? error.status : 502
  return json({ error: messages[status] }, status)
}

export const MiB = 1024 * 1024

// Enforce the actual byte count even without a trustworthy Content-Length.
export async function readBody<T>(request: Request, schema: ZodType<T, ZodTypeDef, unknown>, limit: number, allowEmpty = false) {
  const length = request.headers.get("content-length")
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > limit)) throw new ApiError(400)

  const reader = request.body?.getReader()
  const decoder = new TextDecoder("utf-8", { fatal: true })
  let text = ""
  let bytes = 0
  try {
    while (reader) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > limit) {
        void reader.cancel().catch(() => {})
        throw new ApiError(400)
      }
      text += decoder.decode(value, { stream: true })
    }
    text += decoder.decode()
    const value: unknown = allowEmpty && bytes === 0 ? {} : JSON.parse(text)
    return schema.parse(value)
  } catch (error) {
    if (error instanceof SyntaxError) throw new InvalidJson()
    throw new ApiError(400)
  } finally {
    reader?.releaseLock()
  }
}
