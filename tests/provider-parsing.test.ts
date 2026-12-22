import assert from "node:assert/strict"
import { test } from "node:test"
import { parseDataUrl } from "@/lib/server/gemini"
import { falHumanProvider } from "@/lib/server/model-providers/fal-human"
import { getFileUrl, normalizeTaskStatus } from "@/lib/server/model-providers/shared"

test("reads inline image metadata and rejects non-base64 inputs", () => {
  assert.deepEqual(parseDataUrl("data:image/webp;base64,AA=="), { mimeType: "image/webp", data: "AA==" })
  assert.equal(parseDataUrl("data:image/webp,AA=="), null)
  assert.equal(parseDataUrl("data:image/webp;base64,"), null)
})

test("normalizes provider status and ignores malformed file fields", () => {
  assert.equal(normalizeTaskStatus(" IN_QUEUE "), "queued")
  assert.equal(normalizeTaskStatus("COMPLETED"), "ready")
  assert.equal(normalizeTaskStatus("Canceled"), "failed")
  assert.equal(normalizeTaskStatus("unrecognized"), "processing")
  assert.equal(getFileUrl({ url: { href: "unexpected" } }), undefined)
  assert.equal(getFileUrl(null), undefined)
})

test("Fal parses a completed wrapped response and ignores malformed mesh assets", async (t) => {
  const previousKey = process.env.FAL_API_KEY
  process.env.FAL_API_KEY = "fal-test-placeholder"
  t.after(() => {
    if (previousKey === undefined) delete process.env.FAL_API_KEY
    else process.env.FAL_API_KEY = previousKey
  })

  const modelUrl = "https://assets.example.test/body.glb"
  const meshUrl = "https://assets.example.test/mesh.glb"
  const previewUrl = "https://assets.example.test/preview.png"
  const fetch = t.mock.method(globalThis, "fetch", async (input: string) => {
    if (new URL(input).pathname.endsWith("/status")) return Response.json({ status: "COMPLETED" })
    return Response.json({
      response: {
        model_glb: { url: modelUrl },
        visualization: { url: previewUrl },
        meshes: [null, { url: false }, { url: meshUrl }],
        metadata: ["unexpected"],
      },
    })
  })

  const result = await falHumanProvider.getTask("demo-task")
  assert.equal(fetch.mock.callCount(), 2)
  assert.equal(result.status, "ready")
  assert.equal(result.modelUrl, modelUrl)
  assert.equal(result.previewUrl, previewUrl)
  assert.deepEqual(result.extraAssetUrls, [meshUrl])
  assert.equal(result.metadata, undefined)
})
