export const CLOSET_STATE_STORAGE_KEY = "closet-copilot-state-v1"
export const LIVE_CAPTURE_STORAGE_KEY = "closet-copilot-live-captures-v1"
export const BODY_SCAN_CAPTURE_STORAGE_KEY = "body-scan:capture-assets"
export const BODY_SCAN_TASK_STORAGE_KEY = "body-scan:task"
export const LIVE_BODY_SCAN_CAPTURE_STORAGE_KEY = "live-body-scan:capture-assets"
export const LIVE_BODY_SCAN_TASK_STORAGE_KEY = "live-body-scan:task"

const BODY_SCAN_STORAGE_KEYS = [
  BODY_SCAN_CAPTURE_STORAGE_KEY,
  BODY_SCAN_TASK_STORAGE_KEY,
  LIVE_BODY_SCAN_CAPTURE_STORAGE_KEY,
  LIVE_BODY_SCAN_TASK_STORAGE_KEY,
]
const CAPTURED_MEDIA_STORAGE_KEYS = [LIVE_CAPTURE_STORAGE_KEY, ...BODY_SCAN_STORAGE_KEYS]

export function mediaStorageKey(key: string, uid: string | null): string {
  return uid === null ? key : `${key}:uid:${encodeURIComponent(uid)}`
}

export const MAX_IMAGE_UPLOAD_BYTES = 10 * 1024 * 1024
const SUPPORTED_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
])

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage
  if (typeof window === "undefined") return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export function safeGetStorageItem(key: string, storage?: StorageLike | null): string | null {
  const target = resolveStorage(storage)
  if (!target) return null
  try {
    return target.getItem(key)
  } catch {
    return null
  }
}

export function safeSetStorageItem(
  key: string,
  value: string,
  storage?: StorageLike | null
): { ok: boolean; quotaExceeded: boolean } {
  const target = resolveStorage(storage)
  if (!target) return { ok: false, quotaExceeded: false }
  try {
    target.setItem(key, value)
    return { ok: true, quotaExceeded: false }
  } catch (error) {
    const isQuotaError =
      (error instanceof DOMException &&
        (error.name === "QuotaExceededError" ||
          error.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
          error.code === 22)) ||
      (error instanceof Error && error.name === "QuotaExceededError")
    return { ok: false, quotaExceeded: isQuotaError }
  }
}

export function safeRemoveStorageItem(key: string, storage?: StorageLike | null): void {
  const target = resolveStorage(storage)
  if (!target) return
  try {
    target.removeItem(key)
  } catch {
    // Ignore restricted storage cleanup errors.
  }
}

function hasMediaValue(key: string, value: string | null): value is string {
  if (!value) return false
  if (key !== LIVE_CAPTURE_STORAGE_KEY) return true
  try {
    const list = JSON.parse(value)?.liveCaptures
    return Array.isArray(list) && list.length > 0
  } catch {
    return false
  }
}

export function hasSignedOutMedia(storage?: StorageLike | null): boolean {
  return CAPTURED_MEDIA_STORAGE_KEYS.some((key) => hasMediaValue(key, safeGetStorageItem(key, storage)))
}

export function moveSignedOutMediaValue(
  key: string,
  uid: string,
  storage: StorageLike
): "skipped" | "occupied" | "moved" | "copied" | "failed" {
  let written = false
  try {
    const destination = mediaStorageKey(key, uid)
    const value = storage.getItem(key)
    if (!hasMediaValue(key, value)) return "skipped"
    if (storage.getItem(destination) !== null) return "occupied"

    storage.setItem(destination, value)
    written = true
    if (storage.getItem(key) !== value) return "copied"
    storage.removeItem(key)
    return "moved"
  } catch {
    return written ? "copied" : "failed"
  }
}

export function moveSignedOutMedia(uid: string, storage?: StorageLike | null) {
  const target = resolveStorage(storage)
  const result = { moved: [] as string[], occupied: false, failed: !target }
  if (!target) return result
  for (const key of CAPTURED_MEDIA_STORAGE_KEYS) {
    const outcome = moveSignedOutMediaValue(key, uid, target)
    if (outcome === "moved" || outcome === "copied") result.moved.push(key)
    if (outcome === "occupied") result.occupied = true
    if (outcome === "failed" || outcome === "copied") result.failed = true
  }
  return result
}

export function deleteSignedOutMedia(storage?: StorageLike | null): boolean {
  const target = resolveStorage(storage)
  if (!target) return false
  let ok = true
  for (const key of CAPTURED_MEDIA_STORAGE_KEYS) {
    try {
      target.removeItem(key)
    } catch {
      ok = false
    }
  }
  return ok
}

export function signedOutMediaDismissalKey(uid: string): string {
  return mediaStorageKey("closet-copilot-signed-out-media-dismissed", uid)
}

export function shouldPromptForSignedOutMedia(
  uid: string | null,
  storage?: StorageLike | null,
  session?: StorageLike | null
): boolean {
  return uid !== null &&
    !safeGetStorageItem(signedOutMediaDismissalKey(uid), session ?? null) &&
    hasSignedOutMedia(storage)
}

export function clearCapturedMediaLocalStorage(uid: string | null = null, storage?: StorageLike | null): void {
  for (const key of CAPTURED_MEDIA_STORAGE_KEYS) {
    safeRemoveStorageItem(mediaStorageKey(key, uid), storage)
    if (uid !== null) safeRemoveStorageItem(key, storage)
  }
}

export type ParsedImageDataUrl = {
  mimeType: string
  base64Data: string
  byteLength: number
}

export type PreparedWardrobeUploadImage = {
  dataUrl: string
  contentType: "image/jpeg"
  byteLength: number
  converted: boolean
}

export type JpegConverter = (
  dataUrl: string,
  options: { quality: number; maxDimension?: number }
) => Promise<string>

export function estimateBase64ByteLength(base64Data: string): number {
  const cleaned = base64Data.replace(/\s+/g, "")
  if (!cleaned) return 0
  const padding = cleaned.endsWith("==") ? 2 : cleaned.endsWith("=") ? 1 : 0
  return Math.max(0, Math.floor((cleaned.length * 3) / 4) - padding)
}

export function parseImageDataUrl(dataUrl: string): ParsedImageDataUrl | null {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl.trim())
  if (!match) return null

  const mimeType = match[1].toLowerCase()
  const base64Data = match[2]
  return {
    mimeType,
    base64Data,
    byteLength: estimateBase64ByteLength(base64Data),
  }
}

export async function convertImageDataUrlToJpeg(
  dataUrl: string,
  options: { quality: number; maxDimension?: number }
): Promise<string> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new Error("Image conversion to JPEG requires a browser environment.")
  }

  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const element = new Image()
    element.onload = () => resolve(element)
    element.onerror = () => reject(new Error("Could not decode image for JPEG conversion."))
    element.src = dataUrl
  })

  const sourceWidth = image.naturalWidth || image.width
  const sourceHeight = image.naturalHeight || image.height
  if (!sourceWidth || !sourceHeight) {
    throw new Error("Image has invalid dimensions.")
  }

  let targetWidth = sourceWidth
  let targetHeight = sourceHeight
  if (options.maxDimension && Math.max(sourceWidth, sourceHeight) > options.maxDimension) {
    const scale = options.maxDimension / Math.max(sourceWidth, sourceHeight)
    targetWidth = Math.max(1, Math.round(sourceWidth * scale))
    targetHeight = Math.max(1, Math.round(sourceHeight * scale))
  }

  const canvas = document.createElement("canvas")
  canvas.width = targetWidth
  canvas.height = targetHeight

  const context = canvas.getContext("2d")
  if (!context) {
    throw new Error("Could not initialize canvas for JPEG conversion.")
  }

  // Fill with white before drawing so transparent PNG/WebP areas stay clean in JPEG output.
  context.fillStyle = "#ffffff"
  context.fillRect(0, 0, targetWidth, targetHeight)
  context.drawImage(image, 0, 0, targetWidth, targetHeight)

  return canvas.toDataURL("image/jpeg", options.quality)
}

export async function prepareWardrobeSourceImageForUpload(
  imageDataUrl: string,
  options?: {
    maxBytes?: number
    convertToJpeg?: JpegConverter
  }
): Promise<PreparedWardrobeUploadImage> {
  const maxBytes = options?.maxBytes ?? MAX_IMAGE_UPLOAD_BYTES
  const parsed = parseImageDataUrl(imageDataUrl)
  if (!parsed || parsed.byteLength <= 0) {
    throw new Error("Provide a valid base64 image before uploading for 3D generation.")
  }

  if (parsed.mimeType === "image/jpeg" && parsed.byteLength <= maxBytes) {
    return {
      dataUrl: imageDataUrl.trim(),
      contentType: "image/jpeg",
      byteLength: parsed.byteLength,
      converted: false,
    }
  }

  const convertToJpeg = options?.convertToJpeg ?? convertImageDataUrlToJpeg
  const attempts: Array<{ quality: number; maxDimension?: number }> = [
    { quality: 0.92 },
    { quality: 0.82, maxDimension: 2048 },
    { quality: 0.72, maxDimension: 1600 },
  ]

  for (const attempt of attempts) {
    const convertedDataUrl = await convertToJpeg(imageDataUrl, attempt)
    const convertedParsed = parseImageDataUrl(convertedDataUrl)
    if (
      convertedParsed &&
      convertedParsed.mimeType === "image/jpeg" &&
      convertedParsed.byteLength > 0 &&
      convertedParsed.byteLength <= maxBytes
    ) {
      return {
        dataUrl: convertedDataUrl,
        contentType: "image/jpeg",
        byteLength: convertedParsed.byteLength,
        converted: true,
      }
    }
  }

  const maxMiB = Math.round(maxBytes / (1024 * 1024))
  throw new Error(`Image exceeds the ${maxMiB} MiB JPEG upload limit even after compression.`)
}

export function validateImageFileForUpload(
  file: { type?: string; size?: number },
  maxBytes = MAX_IMAGE_UPLOAD_BYTES
): { ok: true } | { ok: false; error: string } {
  const mimeType = file.type?.trim().toLowerCase() ?? ""
  if (mimeType && !SUPPORTED_IMAGE_MIME_TYPES.has(mimeType) && !mimeType.startsWith("image/")) {
    return {
      ok: false,
      error: "Please select a valid image file (JPEG, PNG, or WebP).",
    }
  }

  if (typeof file.size === "number" && file.size > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024))
    return {
      ok: false,
      error: `Image is too large. Choose an image under ${maxMb} MB.`,
    }
  }

  return { ok: true }
}

export function formatUtcDateLabel(
  dateString: string | undefined,
  options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }
): string {
  if (!dateString) return "—"
  const parsed = new Date(dateString)
  if (Number.isNaN(parsed.getTime())) return "—"
  return parsed.toLocaleDateString("en-US", {
    ...options,
    timeZone: "UTC",
  })
}
