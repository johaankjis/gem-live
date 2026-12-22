import { isRecord, type JsonRecord } from "./shared"

export type ProviderErrorCode = "timeout" | "network" | "too_large" | "malformed" | "rejected" | "http"

const messages: Record<ProviderErrorCode, string> = {
  timeout: "did not respond in time",
  network: "could not be reached",
  too_large: "returned a response over the size limit",
  malformed: "returned an unexpected response",
  rejected: "did not complete the request",
  http: "request failed",
}

type ProviderErrorOptions = { status?: number; reason?: unknown }

// Upstream error bodies can echo prompts, image URLs or whole data URIs, so only
// machine-readable codes are ever copied out of them.
export function safeReason(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isInteger(value)) return String(value)
  return typeof value === "string" && /^[\w.-]{1,64}$/.test(value) ? value : undefined
}

export class ProviderError extends Error {
  readonly status?: number
  readonly reason?: string

  constructor(provider: string, readonly code: ProviderErrorCode, options: ProviderErrorOptions = {}) {
    const reason = safeReason(options.reason)
    super(
      `${provider} ${messages[code]}` +
        (options.status === undefined ? "" : ` with status ${options.status}`) +
        (reason ? ` (${reason})` : "")
    )
    this.name = "ProviderError"
    this.status = options.status
    this.reason = reason
  }
}

// Credentials go to this origin, so plain HTTP is limited to a local mock server.
export function providerBaseUrl(variable: string, value: string): string {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error(`Invalid ${variable}`)
  }

  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) {
    throw new Error(`${variable} must use HTTPS`)
  }
  return url.toString().replace(/\/+$/, "")
}

export function isTaskId(value: unknown): value is string {
  return typeof value === "string" && /^[\w-]{1,128}$/.test(value)
}

// undici wraps a system error such as ENOTFOUND. The original is not kept as a
// cause because its message can quote a rejected header, meaning the API key.
function networkReason(error: unknown) {
  const cause = error instanceof Error ? error.cause : undefined
  return isRecord(cause) ? cause.code : undefined
}

async function readText(provider: string, response: Response, maxBytes: number) {
  const reader = response.body?.getReader()
  const chunks: Uint8Array[] = []
  let bytes = 0

  while (reader) {
    const { done, value } = await reader.read()
    if (done) break
    bytes += value.byteLength
    if (bytes > maxBytes) {
      void reader.cancel().catch(() => {})
      throw new ProviderError(provider, "too_large")
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString("utf8")
}

type JsonRequest = {
  provider: string
  url: string
  method: "GET" | "POST"
  headers: Record<string, string>
  body?: unknown
  // Covers the headers and the body. Share one signal to bound a sequence of requests.
  signal: AbortSignal
  maxBytes: number
  // Picks the machine-readable code out of an error body.
  errorReason: (payload: JsonRecord) => unknown
}

// Fetch a JSON object, failing only with ProviderError. Nothing is retried: a
// creation request that times out may already have been accepted and billed.
export async function requestJson(request: JsonRequest): Promise<JsonRecord> {
  const { provider, signal } = request
  const transportError = (error: unknown) => {
    if (error instanceof ProviderError) return error
    if (signal.aborted) return new ProviderError(provider, "timeout")
    if (error instanceof SyntaxError) return new ProviderError(provider, "malformed")
    return new ProviderError(provider, "network", { reason: networkReason(error) })
  }

  let response: Response
  try {
    response = await fetch(request.url, {
      method: request.method,
      headers: { "Content-Type": "application/json", ...request.headers },
      body: request.body === undefined ? undefined : JSON.stringify(request.body),
      cache: "no-store",
      // Never replay a submission, which can hold user media, against another URL.
      redirect: request.method === "POST" ? "error" : "follow",
      signal,
    })
  } catch (error) {
    throw transportError(error)
  }

  let payload: unknown
  let bodyError: ProviderError | undefined
  try {
    payload = JSON.parse(await readText(provider, response, request.maxBytes))
  } catch (error) {
    bodyError = transportError(error)
  }

  // The status matters more than an unreadable error page.
  if (!response.ok) {
    throw new ProviderError(provider, "http", {
      status: response.status,
      reason: isRecord(payload) ? request.errorReason(payload) : undefined,
    })
  }
  if (bodyError) throw bodyError
  if (!isRecord(payload)) throw new ProviderError(provider, "malformed")
  return payload
}
