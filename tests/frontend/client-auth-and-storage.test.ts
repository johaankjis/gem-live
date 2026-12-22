import assert from "node:assert/strict"
import { test } from "node:test"
import {
  authenticatedFetch,
  classifyProviderApiError,
  isProviderApiError,
  isSameOriginApiUrl,
  parseProviderApiError,
} from "@/lib/client/api-auth"
import { requestFaceBakedBodyModel } from "@/lib/client/body-model-face-bake"
import { createLiveToken } from "@/lib/client/gemini-live"
import { fetchModelTask, mergeBodyScanTask, mergeGarmentModelTask } from "@/lib/client/model-task"
import {
  BODY_SCAN_CAPTURE_STORAGE_KEY,
  BODY_SCAN_TASK_STORAGE_KEY,
  CLOSET_STATE_STORAGE_KEY,
  LIVE_BODY_SCAN_CAPTURE_STORAGE_KEY,
  LIVE_BODY_SCAN_TASK_STORAGE_KEY,
  LIVE_CAPTURE_STORAGE_KEY,
  MAX_IMAGE_UPLOAD_BYTES,
  clearCapturedMediaLocalStorage,
  formatUtcDateLabel,
  parseImageDataUrl,
  prepareWardrobeSourceImageForUpload,
  safeSetStorageItem,
  validateImageFileForUpload,
} from "@/lib/client/media-storage"
import { buildWardrobeSourceImagePath } from "@/lib/firebase/client"
import type { ClothingModel3d } from "@/lib/data"

const TINY_JPEG_DATA_URL = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString("base64")}`
const TINY_PNG_DATA_URL = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString("base64")}`
const TINY_WEBP_DATA_URL = `data:image/webp;base64,${Buffer.from("RIFFxxxxWEBP").toString("base64")}`

test("garment polling preserves saved assets on a terminal failure and ignores results for replaced tasks", async (t) => {
  const saved: ClothingModel3d = {
    provider: "tripo",
    taskId: "garment-task",
    status: "ready",
    modelUrl: "/fixtures/garment.glb",
    thumbnailUrl: "/fixtures/garment.jpg",
    previewUrl: "/fixtures/garment-preview.jpg",
    completedAt: "2026-01-01T00:00:00.000Z",
  }
  t.mock.method(globalThis, "fetch", async (url: string) => {
    assert.equal(url, "/api/wardrobe/model?taskId=garment-task")
    return Response.json({
      provider: "tripo",
      taskId: "garment-task",
      status: "failed",
      error: "Model generation failed",
    })
  })

  const result = await fetchModelTask("tripo", "garment-task")
  assert.deepEqual(mergeGarmentModelTask(saved, "garment-task", result), {
    ...saved,
    error: "Model generation failed",
  })
  const newer = { ...saved, taskId: "new-task" }
  assert.equal(mergeGarmentModelTask(newer, "garment-task", result), newer)
})

test("body model refresh keeps the saved model and metadata when the task is unavailable", async (t) => {
  const saved = {
    provider: "fal",
    taskId: "body-task",
    status: "ready",
    modelUrl: "/fixtures/body.glb",
    metadata: { yaw: 0 },
    extraAssetUrls: ["/fixtures/mesh.glb"],
  } as const
  const task = { ...saved, extraAssetUrls: [...saved.extraAssetUrls] }
  t.mock.method(globalThis, "fetch", async (url: string) => {
    assert.equal(url, "/api/body-scan/model?taskId=body-task")
    return Response.json({ error: "Task not found" }, { status: 404 })
  })

  await assert.rejects(fetchModelTask("fal", "body-task"), (error) => {
    assert.ok(isProviderApiError(error) && error.requiresRegeneration)
    assert.match(error.message, /new generation/i)
    assert.deepEqual(mergeBodyScanTask(task, "body-task", { status: "failed", error: error.message }), {
      ...task,
      error: error.message,
    })
    return true
  })
})

test("isSameOriginApiUrl accepts same-origin paths/URLs and blocks cross-origin or protocol-relative URLs", () => {
  assert.equal(isSameOriginApiUrl("/api/recommend"), true)
  assert.equal(isSameOriginApiUrl("/api/wardrobe/model?taskId=abc"), true)
  assert.equal(isSameOriginApiUrl("http://localhost:3000/api/style-check", "http://localhost:3000"), true)
  assert.equal(isSameOriginApiUrl("https://evil.example/api/style-check", "http://localhost:3000"), false)
  assert.equal(isSameOriginApiUrl("//evil.example/api/style-check", "http://localhost:3000"), false)
  assert.equal(isSameOriginApiUrl("/\\evil.example/api/style-check", "http://localhost:3000"), false)
  assert.equal(isSameOriginApiUrl(""), false)
})

test("authenticatedFetch attaches Bearer token only on same-origin requests and never in URL params", async () => {
  const captured: Array<{ url: string; auth: string | null; custom: string | null }> = []
  const mockFetch: typeof fetch = async (input, init) => {
    const headers = new Headers(init?.headers)
    captured.push({
      url: String(input),
      auth: headers.get("Authorization"),
      custom: headers.get("X-Test-Header"),
    })
    return Response.json({ ok: true })
  }

  await authenticatedFetch(
    "/api/style-check",
    { method: "POST", headers: { "X-Test-Header": "kept" } },
    {
      fetchImpl: mockFetch,
      getToken: async () => "dummy-id-token",
      origin: "http://localhost:3000",
    }
  )

  await authenticatedFetch(
    "https://external.example/upload",
    { method: "POST" },
    {
      fetchImpl: mockFetch,
      getToken: async () => "dummy-id-token",
      origin: "http://localhost:3000",
    }
  )

  await authenticatedFetch(
    "/api/recommend",
    { method: "POST" },
    {
      fetchImpl: mockFetch,
      getToken: async () => null,
      origin: "http://localhost:3000",
    }
  )

  assert.deepEqual(captured, [
    { url: "/api/style-check", auth: "Bearer dummy-id-token", custom: "kept" },
    { url: "https://external.example/upload", auth: null, custom: null },
    { url: "/api/recommend", auth: null, custom: null },
  ])
})

test("parseProviderApiError classifies 401, 404, 429, 503, 400, and non-JSON responses", async () => {
  const err401 = await parseProviderApiError(
    new Response(JSON.stringify({ error: "Authentication required" }), { status: 401 }),
    "Fallback",
    { feature: "Style Check" }
  )
  assert.equal(err401.code, "auth_required")
  assert.equal(err401.requiresSignIn, true)
  assert.equal(err401.status, 401)

  const err404 = await parseProviderApiError(
    new Response("not found", { status: 404 }),
    "Fallback",
    { feature: "3D body scan", resource: "task" }
  )
  assert.equal(err404.code, "not_found")
  assert.equal(err404.requiresRegeneration, true)
  assert.match(err404.message, /new generation/i)

  const err429 = classifyProviderApiError(429, undefined, "Fallback", { feature: "3D generation" })
  assert.equal(err429.code, "quota_exceeded")
  assert.equal(err429.retryable, true)

  const err503 = classifyProviderApiError(503, undefined, "Fallback", { feature: "Gemini Live" })
  assert.equal(err503.code, "service_unavailable")
  assert.equal(err503.retryable, true)

  const err400 = classifyProviderApiError(400, "Invalid image", "Fallback")
  assert.equal(err400.code, "bad_request")
  assert.equal(err400.message, "Invalid image")
})

test("buildWardrobeSourceImagePath enforces wardrobe-source-images/{uid}/{itemId}.jpg and safe segments", () => {
  assert.equal(
    buildWardrobeSourceImagePath("user_123-ABC", "item-456_xyz"),
    "wardrobe-source-images/user_123-ABC/item-456_xyz.jpg"
  )

  const maxSegment = "a".repeat(128)
  assert.equal(
    buildWardrobeSourceImagePath(maxSegment, maxSegment),
    `wardrobe-source-images/${maxSegment}/${maxSegment}.jpg`
  )

  assert.throws(() => buildWardrobeSourceImagePath("", "item-1"))
  assert.throws(() => buildWardrobeSourceImagePath("user-1", ""))
  assert.throws(() => buildWardrobeSourceImagePath("user/1", "item-1"))
  assert.throws(() => buildWardrobeSourceImagePath("user-1", "../escape"))
  assert.throws(() => buildWardrobeSourceImagePath("user-1", "item.png"))
  assert.throws(() => buildWardrobeSourceImagePath("user-1", "a".repeat(129)))
})

test("prepareWardrobeSourceImageForUpload keeps small JPEG and converts PNG/WebP to bounded JPEG", async () => {
  const jpegResult = await prepareWardrobeSourceImageForUpload(TINY_JPEG_DATA_URL)
  assert.equal(jpegResult.contentType, "image/jpeg")
  assert.equal(jpegResult.converted, false)
  assert.equal(jpegResult.dataUrl, TINY_JPEG_DATA_URL)
  assert.ok(jpegResult.byteLength > 0 && jpegResult.byteLength <= MAX_IMAGE_UPLOAD_BYTES)

  const convertCalls: Array<{ quality: number; maxDimension?: number }> = []
  const pngResult = await prepareWardrobeSourceImageForUpload(TINY_PNG_DATA_URL, {
    convertToJpeg: async (_input, opts) => {
      convertCalls.push(opts)
      return TINY_JPEG_DATA_URL
    },
  })
  assert.equal(pngResult.contentType, "image/jpeg")
  assert.equal(pngResult.converted, true)
  assert.equal(pngResult.dataUrl, TINY_JPEG_DATA_URL)
  assert.equal(convertCalls.length, 1)

  const webpResult = await prepareWardrobeSourceImageForUpload(TINY_WEBP_DATA_URL, {
    convertToJpeg: async () => TINY_JPEG_DATA_URL,
  })
  assert.equal(webpResult.contentType, "image/jpeg")
  assert.equal(webpResult.converted, true)
})

test("prepareWardrobeSourceImageForUpload enforces max byte limit with stepped retries and rejects oversized outputs", async () => {
  const largeBase64 = Buffer.alloc(600, 0xaa).toString("base64")
  const largeJpeg = `data:image/jpeg;base64,${largeBase64}`
  let attempts = 0

  const compressed = await prepareWardrobeSourceImageForUpload(largeJpeg, {
    maxBytes: 200,
    convertToJpeg: async () => {
      attempts += 1
      return attempts < 2 ? largeJpeg : TINY_JPEG_DATA_URL
    },
  })
  assert.equal(attempts, 2)
  assert.equal(compressed.converted, true)
  assert.ok(compressed.byteLength <= 200)

  await assert.rejects(
    () =>
      prepareWardrobeSourceImageForUpload(TINY_PNG_DATA_URL, {
        maxBytes: 100,
        convertToJpeg: async () => largeJpeg,
      }),
    /upload limit/i
  )

  await assert.rejects(() => prepareWardrobeSourceImageForUpload("not-a-data-url"), /valid base64 image/i)
  assert.equal(parseImageDataUrl("data:text/plain;base64,QQ=="), null)
})

test("validateImageFileForUpload enforces MIME type and file size limits", () => {
  assert.deepEqual(validateImageFileForUpload({ type: "image/jpeg", size: 1024 }), { ok: true })
  assert.deepEqual(validateImageFileForUpload({ type: "image/png", size: 1024 }), { ok: true })
  assert.deepEqual(validateImageFileForUpload({ type: "image/webp", size: 1024 }), { ok: true })

  const badType = validateImageFileForUpload({ type: "application/pdf", size: 1024 })
  assert.equal(badType.ok, false)

  const tooBig = validateImageFileForUpload({ type: "image/jpeg", size: 20 * 1024 * 1024 })
  assert.equal(tooBig.ok, false)
})

test("requestFaceBakedBodyModel sends taskId and face fields with Bearer auth and never sends modelUrl", async () => {
  let capturedUrl = ""
  let capturedAuth: string | null = null
  let capturedBody: Record<string, unknown> | null = null

  const mockFetch: typeof fetch = async (input, init) => {
    capturedUrl = String(input)
    capturedAuth = new Headers(init?.headers).get("Authorization")
    capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>
    return new Response(new Uint8Array([1, 2, 3]), {
      status: 200,
      headers: { "Content-Type": "model/gltf-binary" },
    })
  }

  const blob = await requestFaceBakedBodyModel(
    {
      taskId: "task-owned-123",
      faceImageDataUrl: TINY_JPEG_DATA_URL,
      modelMetadata: { yaw: 0 },
    },
    {
      fetchImpl: mockFetch,
      getToken: async () => "face-bake-token",
      prepareFace: async (url) => ({ dataUrl: url, prewarped: true }),
    }
  )

  assert.equal(capturedUrl, "/api/body-scan/model/face-texture")
  assert.equal(capturedAuth, "Bearer face-bake-token")
  assert.deepEqual(capturedBody, {
    taskId: "task-owned-123",
    faceImageDataUrl: TINY_JPEG_DATA_URL,
    faceImagePrewarped: true,
  })
  assert.equal("modelUrl" in (capturedBody ?? {}), false)
  assert.equal(blob.size, 3)

  await assert.rejects(
    () =>
      requestFaceBakedBodyModel(
        { taskId: "   ", faceImageDataUrl: TINY_JPEG_DATA_URL },
        { fetchImpl: mockFetch, getToken: async () => "face-bake-token" }
      ),
    /taskId is required/i
  )

  await assert.rejects(
    () =>
      requestFaceBakedBodyModel(
        { taskId: "legacy-task", faceImageDataUrl: TINY_JPEG_DATA_URL },
        {
          fetchImpl: async () => new Response(JSON.stringify({ error: "Task not found" }), { status: 404 }),
          getToken: async () => "face-bake-token",
          prepareFace: async (url) => ({ dataUrl: url, prewarped: false }),
        }
      ),
    (error) => isProviderApiError(error) && error.status === 404 && error.requiresRegeneration
  )
})

test("createLiveToken uses authenticated POST /api/gemini/live-token and maps provider errors", async () => {
  let capturedAuth: string | null = null
  let capturedMethod: string | undefined

  const token = await createLiveToken({
    getToken: async () => "live-user-token",
    fetchImpl: async (_input, init) => {
      capturedAuth = new Headers(init?.headers).get("Authorization")
      capturedMethod = init?.method
      return Response.json({ token: "ephemeral-live-token" })
    },
  })

  assert.equal(capturedMethod, "POST")
  assert.equal(capturedAuth, "Bearer live-user-token")
  assert.equal(token, "ephemeral-live-token")

  await assert.rejects(
    () =>
      createLiveToken({
        getToken: async () => null,
        fetchImpl: async () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
      }),
    (error) => isProviderApiError(error) && error.status === 401 && error.requiresSignIn
  )
})

test("safeSetStorageItem handles QuotaExceededError and clearCapturedMediaLocalStorage preserves closet state", (t) => {
  const store = new Map<string, string>()
  let throwQuota = false

  const mockStorage: Storage = {
    get length() {
      return store.size
    },
    clear() {
      store.clear()
    },
    getItem(key: string) {
      return store.get(key) ?? null
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null
    },
    removeItem(key: string) {
      store.delete(key)
    },
    setItem(key: string, value: string) {
      if (throwQuota) {
        const err = new Error("Storage quota exceeded")
        err.name = "QuotaExceededError"
        throw err
      }
      store.set(key, value)
    },
  }

  const previousWindow = (globalThis as { window?: unknown }).window
  ;(globalThis as { window?: unknown }).window = { localStorage: mockStorage }
  t.after(() => {
    if (previousWindow === undefined) {
      delete (globalThis as { window?: unknown }).window
    } else {
      ;(globalThis as { window?: unknown }).window = previousWindow
    }
  })

  assert.deepEqual(safeSetStorageItem(CLOSET_STATE_STORAGE_KEY, '{"items":[]}'), { ok: true, quotaExceeded: false })
  assert.deepEqual(safeSetStorageItem(LIVE_CAPTURE_STORAGE_KEY, "[]"), { ok: true, quotaExceeded: false })
  assert.deepEqual(safeSetStorageItem(BODY_SCAN_CAPTURE_STORAGE_KEY, "{}"), { ok: true, quotaExceeded: false })
  assert.deepEqual(safeSetStorageItem(BODY_SCAN_TASK_STORAGE_KEY, "{}"), { ok: true, quotaExceeded: false })
  assert.deepEqual(safeSetStorageItem(LIVE_BODY_SCAN_CAPTURE_STORAGE_KEY, "{}"), { ok: true, quotaExceeded: false })
  assert.deepEqual(safeSetStorageItem(LIVE_BODY_SCAN_TASK_STORAGE_KEY, "{}"), { ok: true, quotaExceeded: false })

  throwQuota = true
  assert.deepEqual(safeSetStorageItem("overflow", "x"), { ok: false, quotaExceeded: true })
  throwQuota = false

  clearCapturedMediaLocalStorage()

  assert.equal(store.has(CLOSET_STATE_STORAGE_KEY), true)
  assert.equal(store.has(LIVE_CAPTURE_STORAGE_KEY), false)
  assert.equal(store.has(BODY_SCAN_CAPTURE_STORAGE_KEY), false)
  assert.equal(store.has(BODY_SCAN_TASK_STORAGE_KEY), false)
  assert.equal(store.has(LIVE_BODY_SCAN_CAPTURE_STORAGE_KEY), false)
  assert.equal(store.has(LIVE_BODY_SCAN_TASK_STORAGE_KEY), false)
})

test("formatUtcDateLabel formats ISO dates deterministically in UTC", () => {
  assert.equal(formatUtcDateLabel("2026-03-01T00:30:00.000Z"), "Mar 1")
  assert.equal(
    formatUtcDateLabel("2026-03-01T00:30:00.000Z", { weekday: "long", month: "short", day: "numeric" }),
    "Sunday, Mar 1"
  )
  assert.equal(formatUtcDateLabel(undefined), "—")
  assert.equal(formatUtcDateLabel("not-a-date"), "—")
})
