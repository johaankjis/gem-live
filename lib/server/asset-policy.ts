// Shared outbound policy for provider-hosted model/poster assets.
// Only exact, verified hosts are fetched. Wildcard/suffix tenant matching is
// intentionally absent: suffix match on a multi-tenant CDN would let any
// tenant's host (or a look-alike registration) be proxied server-side.
// Operators verifying a new provider CDN host can add that exact hostname
// (comma-separated) via APPROVED_ASSET_HOSTS after verification.

export const DEFAULT_APPROVED_ASSET_HOSTS = [
  "firebasestorage.googleapis.com",
  "storage.googleapis.com",
  "v3.fal.media",
  "api.tripo3d.ai",
] as const

export const ASSET_MAX_BYTES = 50 * 1024 * 1024
export const ASSET_TIMEOUT_MS = 15_000
export const ASSET_MAX_REDIRECTS = 3

const HOSTNAME_RE = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/

export class AssetPolicyError extends Error {
  constructor(
    readonly status: 400 | 502,
    message: string,
  ) {
    super(message)
  }
}

function storageBucket(): string | undefined {
  const bucket =
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim() ||
    process.env.FIREBASE_STORAGE_BUCKET?.trim()
  return bucket && /^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/i.test(bucket) ? bucket.toLowerCase() : undefined
}

export function approvedAssetHosts(): Set<string> {
  const hosts = new Set<string>(DEFAULT_APPROVED_ASSET_HOSTS)
  const bucket = storageBucket()
  if (bucket) hosts.add(`${bucket}.firebasestorage.app`)

  const extra = process.env.APPROVED_ASSET_HOSTS
  if (extra) {
    for (const raw of extra.split(",")) {
      const host = raw.trim().toLowerCase().replace(/\.$/, "")
      if (HOSTNAME_RE.test(host) && !isIpLiteral(host)) hosts.add(host)
    }
  }
  return hosts
}

function isIpLiteral(host: string) {
  return /^(\d{1,3}\.){3}\d{1,3}$/.test(host) || host.includes(":")
}

/** Validate a candidate asset URL against the exact-host HTTPS policy. */
export function parseApprovedAssetUrl(value: string | URL): URL {
  let url: URL
  try {
    url = value instanceof URL ? new URL(value.href) : new URL(value)
  } catch {
    throw new AssetPolicyError(400, "A valid https asset url is required.")
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, "")
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    (url.port !== "" && url.port !== "443") ||
    isIpLiteral(host) ||
    !HOSTNAME_RE.test(host) ||
    !approvedAssetHosts().has(host)
  ) {
    throw new AssetPolicyError(400, "This asset host is not allowed.")
  }
  // storage.googleapis.com is multi-tenant: pin to the configured bucket.
  const bucket = storageBucket()
  if (
    (host === "storage.googleapis.com" && (!bucket || !url.pathname.startsWith(`/${bucket}/`))) ||
    (host === "firebasestorage.googleapis.com" && (!bucket || !url.pathname.startsWith(`/v0/b/${bucket}/o/`)))
  ) {
    throw new AssetPolicyError(400, "This asset host is not allowed.")
  }
  url.hash = ""
  return url
}

const RANGE_RE = /^bytes=(\d*)-(\d*)$/
const CONTENT_RANGE_RE = /^bytes (\d+)-(\d+)\/(\d+|\*)$/

/** Accept a single sane byte range; reject everything else. */
export function sanitizeRangeHeader(value: string | null): string | undefined {
  if (!value) return undefined
  const trimmed = value.trim()
  const match = RANGE_RE.exec(trimmed)
  if (!match || (!match[1] && !match[2])) return undefined
  const start = match[1] ? Number(match[1]) : undefined
  const end = match[2] ? Number(match[2]) : undefined
  if (start !== undefined && !Number.isSafeInteger(start)) return undefined
  if (end !== undefined && !Number.isSafeInteger(end)) return undefined
  if (start !== undefined && end !== undefined && end < start) return undefined
  if (end !== undefined && (start === undefined ? end === 0 || end > ASSET_MAX_BYTES : end - start + 1 > ASSET_MAX_BYTES)) return undefined
  return trimmed
}

function assertContentLengthWithin(bodyLength: number | null, maxBytes: number) {
  if (bodyLength !== null && (!Number.isSafeInteger(bodyLength) || bodyLength < 0 || bodyLength > maxBytes)) {
    throw new AssetPolicyError(502, "Asset exceeds the size limit.")
  }
}

function assert206Range(header: string | null, maxBytes: number) {
  const match = header ? CONTENT_RANGE_RE.exec(header.trim()) : null
  if (!match) throw new AssetPolicyError(502, "Invalid ranged asset response.")
  const start = Number(match[1])
  const end = Number(match[2])
  const total = match[3] === "*" ? undefined : Number(match[3])
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start ||
      end - start + 1 > maxBytes || (total !== undefined && (end >= total || total > maxBytes))) {
    throw new AssetPolicyError(502, "Asset exceeds the size limit.")
  }
}

const ASSET_CONTENT_TYPES = new Set([
  "application/octet-stream",
  "model/gltf-binary",
  "model/gltf+json",
  "image/avif",
  "image/gif",
  "image/jpeg",
  "image/png",
  "image/webp",
])

export function assertAllowedContentType(header: string | null) {
  if (!header) return
  const mediaType = header.split(";")[0].trim().toLowerCase()
  if (!ASSET_CONTENT_TYPES.has(mediaType)) {
    throw new AssetPolicyError(502, "Unexpected asset content type.")
  }
}

export type FetchApprovedAssetOptions = {
  range?: string | null
  maxBytes?: number
  timeoutMs?: number
  fetchImpl?: typeof fetch
}

/**
 * Fetch an approved asset following at most ASSET_MAX_REDIRECTS redirects,
 * revalidating the policy on every hop and never forwarding credentials.
 */
export async function fetchApprovedAsset(
  value: string | URL,
  options: FetchApprovedAssetOptions = {},
): Promise<Response> {
  const maxBytes = options.maxBytes ?? ASSET_MAX_BYTES
  const timeoutMs = options.timeoutMs ?? ASSET_TIMEOUT_MS
  const fetchImpl = options.fetchImpl ?? fetch
  const range = sanitizeRangeHeader(options.range ?? null)
  let url = parseApprovedAssetUrl(value)
  const signal = AbortSignal.timeout(timeoutMs)

  for (let hop = 0; ; hop += 1) {
    let response: Response
    try {
      response = await fetchImpl(url.href, {
        method: "GET",
        headers: range ? { Range: range } : undefined,
        redirect: "manual",
        cache: "no-store",
        signal,
      })
    } catch {
      throw new AssetPolicyError(502, "Failed to fetch asset from upstream.")
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location")
      void response.body?.cancel().catch(() => {})
      if (!location || hop >= ASSET_MAX_REDIRECTS) {
        throw new AssetPolicyError(502, "Failed to fetch asset from upstream.")
      }
      let next: URL
      try {
        next = new URL(location, url)
      } catch {
        throw new AssetPolicyError(502, "Failed to fetch asset from upstream.")
      }
      url = parseApprovedAssetUrl(next) // throws 400 for unapproved hops
      continue
    }

    try {
      if (response.status !== 200 && response.status !== 206) {
        throw new AssetPolicyError(502, "Failed to fetch asset from upstream.")
      }
      if (response.status === 206) {
        assert206Range(response.headers.get("content-range"), maxBytes)
      }
      const length = response.headers.get("content-length")
      assertContentLengthWithin(length === null ? null : Number(length), maxBytes)
      assertAllowedContentType(response.headers.get("content-type"))
      return response
    } catch (error) {
      void response.body?.cancel().catch(() => {})
      throw error
    }
  }
}

/** Wrap a stream so a lying/missing Content-Length cannot exceed maxBytes. */
export function limitStreamBytes(body: ReadableStream<Uint8Array> | null, maxBytes: number): ReadableStream<Uint8Array> | null {
  if (!body) return null
  let seen = 0
  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        seen += chunk.byteLength
        if (seen > maxBytes) {
          controller.error(new AssetPolicyError(502, "Asset exceeds the size limit."))
          return
        }
        controller.enqueue(chunk)
      },
    }),
  )
}

/** Download an approved asset fully into memory under the size/time bounds. */
export async function downloadApprovedBuffer(
  value: string | URL,
  options: FetchApprovedAssetOptions = {},
): Promise<Buffer> {
  const maxBytes = options.maxBytes ?? ASSET_MAX_BYTES
  const response = await fetchApprovedAsset(value, options)
  const reader = response.body?.getReader()
  if (!reader) return Buffer.from(await response.arrayBuffer())
  const chunks: Buffer[] = []
  let seen = 0
  try {
    for (;;) {
      const { done, value: chunk } = await reader.read()
      if (done) break
      seen += chunk.byteLength
      if (seen > maxBytes) {
        await reader.cancel().catch(() => {})
        throw new AssetPolicyError(502, "Asset exceeds the size limit.")
      }
      chunks.push(Buffer.from(chunk))
    }
  } catch (error) {
    if (error instanceof AssetPolicyError) throw error
    throw new AssetPolicyError(502, "Failed to fetch asset from upstream.")
  } finally {
    reader.releaseLock()
  }
  return Buffer.concat(chunks, seen)
}
