import { getFirebaseIdToken } from "@/lib/firebase/client"

export type ProviderApiErrorCode =
  | "auth_required"
  | "bad_request"
  | "not_found"
  | "quota_exceeded"
  | "service_unavailable"
  | "server_error"

export type ProviderApiErrorContext = {
  feature?: string
  resource?: "task" | "model" | "face-bake" | "live-token" | "style-check" | "recommend"
}

export class ProviderApiError extends Error {
  readonly status: number
  readonly code: ProviderApiErrorCode
  readonly requiresSignIn: boolean
  readonly requiresRegeneration: boolean
  readonly retryable: boolean

  constructor(params: {
    message: string
    status: number
    code: ProviderApiErrorCode
    requiresSignIn?: boolean
    requiresRegeneration?: boolean
    retryable?: boolean
  }) {
    super(params.message)
    this.name = "ProviderApiError"
    this.status = params.status
    this.code = params.code
    this.requiresSignIn = Boolean(params.requiresSignIn)
    this.requiresRegeneration = Boolean(params.requiresRegeneration)
    this.retryable = Boolean(params.retryable)
  }
}

export function isProviderApiError(error: unknown): error is ProviderApiError {
  return error instanceof ProviderApiError
}

function resolveRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input
  if (input instanceof URL) return input.toString()
  return input.url
}

export function isSameOriginApiUrl(input: RequestInfo | URL, currentOrigin?: string): boolean {
  const rawUrl = resolveRequestUrl(input).trim()
  if (!rawUrl) return false

  if (rawUrl.startsWith("/")) {
    return !rawUrl.startsWith("//") && !rawUrl.includes("\\")
  }

  const origin =
    currentOrigin ?? (typeof window !== "undefined" ? window.location.origin : undefined)
  if (!origin) return false

  try {
    const parsed = new URL(rawUrl)
    return parsed.origin === origin
  } catch {
    return false
  }
}

export async function authenticatedFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
  options?: {
    getToken?: () => Promise<string | null>
    origin?: string
    fetchImpl?: typeof fetch
  }
): Promise<Response> {
  const fetchImpl = options?.fetchImpl ?? globalThis.fetch
  const headers = new Headers(init.headers)

  if (!headers.has("Authorization") && isSameOriginApiUrl(input, options?.origin)) {
    const tokenProvider = options?.getToken ?? (() => getFirebaseIdToken())
    const token = await tokenProvider()
    if (token) {
      headers.set("Authorization", `Bearer ${token}`)
    }
  }

  return fetchImpl(input, {
    ...init,
    headers,
  })
}

export async function readJsonSafe<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T
  } catch {
    return null
  }
}

export function classifyProviderApiError(
  status: number,
  serverError?: string,
  fallbackMessage = "Request failed.",
  context?: ProviderApiErrorContext
): ProviderApiError {
  const cleanedServerError = serverError?.trim() || undefined
  const feature = context?.feature ?? "this feature"
  const resource = context?.resource

  if (status === 401) {
    return new ProviderApiError({
      status,
      code: "auth_required",
      requiresSignIn: true,
      retryable: false,
      message: cleanedServerError || `Sign in with your account to use ${feature}.`,
    })
  }

  if (status === 404) {
    const isOwnedTaskResource =
      resource === "task" || resource === "model" || resource === "face-bake"
    return new ProviderApiError({
      status,
      code: "not_found",
      requiresRegeneration: isOwnedTaskResource,
      retryable: false,
      message:
        cleanedServerError ||
        (isOwnedTaskResource
          ? "This generation task was not found for your account or is a legacy local task. Start a new generation to continue."
          : "The requested resource was not found."),
    })
  }

  if (status === 429) {
    return new ProviderApiError({
      status,
      code: "quota_exceeded",
      retryable: true,
      message:
        cleanedServerError ||
        `Usage quota exceeded for ${feature}. Please wait before trying again.`,
    })
  }

  if (status === 503) {
    return new ProviderApiError({
      status,
      code: "service_unavailable",
      retryable: true,
      message:
        cleanedServerError ||
        `${feature.charAt(0).toUpperCase()}${feature.slice(1)} is currently unavailable or not configured on the server.`,
    })
  }

  if (status === 400) {
    return new ProviderApiError({
      status,
      code: "bad_request",
      retryable: false,
      message: cleanedServerError || fallbackMessage,
    })
  }

  return new ProviderApiError({
    status,
    code: "server_error",
    retryable: status >= 500,
    message: cleanedServerError || fallbackMessage,
  })
}

export async function parseProviderApiError(
  response: Response,
  fallbackMessage: string,
  context?: ProviderApiErrorContext
): Promise<ProviderApiError> {
  const payload = await readJsonSafe<{ error?: string }>(response)
  return classifyProviderApiError(response.status, payload?.error, fallbackMessage, context)
}
