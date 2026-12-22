import assert from "node:assert/strict"
import { test } from "node:test"
import { falHumanProvider as fal } from "@/lib/server/model-providers/fal-human"
import { json, mockDeadline, mockProvider, rejects, secret, setEnv } from "./fixtures"

const imageUrl = "https://images.example.test/person.jpg"
const modelUrl = "https://assets.example.test/body.glb"
const visualUrl = "https://assets.example.test/visual.png"
const completed = json({ status: "COMPLETED", request_id: "task-1", error: null })

test("submits a request and reads only request_id as the task ID", async (t) => {
  const { calls } = mockProvider(t,
    json({ status: "IN_QUEUE", request_id: "task-1", queue_position: 0 }),
    json({ request_id: "task-1" }),
    json({ status: "IN_QUEUE", response_url: "https://queue.fal.run/x" }), json({ request_id: 5 }), json({ request_id: "a/b" }),
  )
  setEnv(t, "FAL_HUMAN_MODEL_ID", "/fal-ai/sam-3/3d-body/")
  assert.equal((await fal.createTask({ imageUrl })).status, "queued")
  assert.equal((await fal.createTask({ imageUrl, exportMeshes: false })).status, "processing")
  for (let i = 0; i < 3; i++) await rejects(fal.createTask({ imageUrl }), "malformed")
  assert.equal(calls[0].url.pathname, "/fal-ai/sam-3/3d-body")
  assert.deepEqual(JSON.parse(String(calls[1].init.body)), {
    image_url: imageUrl, export_meshes: false, include_3d_keypoints: true,
  })
})

test("falls back to the app path only on 405 and shares one deadline", async (t) => {
  const { timeout } = mockDeadline(t)
  const notAllowed = json({ detail: "Method Not Allowed" }, 405)
  const { calls } = mockProvider(t, notAllowed, completed, notAllowed, json({ model_glb: modelUrl }), notAllowed, notAllowed, json({}, 404))
  const result = await fal.getTask("task-1")
  assert.equal(result.modelUrl, modelUrl)
  assert.deepEqual(calls.map(({ url }) => url.pathname + url.search), [
    "/fal-ai/sam-3/3d-body/requests/task-1/status?logs=1", "/fal-ai/sam-3/requests/task-1/status?logs=1",
    "/fal-ai/sam-3/3d-body/requests/task-1", "/fal-ai/sam-3/requests/task-1",
  ])
  assert.equal(timeout.mock.callCount(), 1)
  assert.equal(new Set(calls.map(({ init }) => init.signal)).size, 1)
  await rejects(fal.getTask("task-1"), "http", { status: 405 })
  await rejects(fal.getTask("task-1"), "http", { status: 404 })
  assert.equal(calls.length, 7)
})

test("reports a pending job without requesting its result", async (t) => {
  const { calls } = mockProvider(t,
    json({ status: "IN_QUEUE", request_id: "task-1", queue_position: 3 }, 202),
    json({ status: "IN_PROGRESS", logs: [{ message: secret }] }, 202),
  )
  for (const status of ["queued", "processing"]) {
    const result = await fal.getTask("task-1")
    assert.equal(result.status, status)
    // Status and log strings are not errors.
    assert.equal(result.error, undefined)
  }
  assert.equal(calls.length, 2)
})

test("reports failed jobs as failed tasks without upstream text", async (t) => {
  const { calls } = mockProvider(t,
    json({ status: "COMPLETED", error: secret, error_type: "runner_disconnected" }),
    json({ status: "COMPLETED", error: secret }),
    completed, json({ detail: [{ msg: secret, input: secret, type: "no_person_detected" }] }, 422),
  )
  for (const code of [" (runner_disconnected)", "", " (no_person_detected)"]) {
    const result = await fal.getTask("task-1")
    assert.equal(result.status, "failed")
    assert.equal(result.error, `fal generation failed${code}`)
  }
  assert.equal(calls.length, 4)
})

test("keeps temporary result errors separate from failed jobs", async (t) => {
  mockProvider(t,
    completed, json({ detail: secret, error_type: "runner_connection_error" }, 503),
    completed, json({ detail: secret, type: "concurrent_requests_limit" }, 429),
  )
  await rejects(fal.getTask("task-1"), "http", { status: 503, reason: "runner_connection_error" })
  await rejects(fal.getTask("task-1"), "http", { status: 429, reason: "concurrent_requests_limit" })
})

test("reads a flat result and drops unusable optional fields", async (t) => {
  mockProvider(t,
    completed, json({ model_glb: { url: modelUrl }, visualization: { url: visualUrl }, meshes: null, metadata: { people: [] } }),
    completed, json({ model_glb: modelUrl, visualization: { url: "" }, meshes: { url: modelUrl }, metadata: null }),
  )
  const full = await fal.getTask("task-1")
  assert.deepEqual({ ...full, raw: undefined }, {
    provider: "fal", taskId: "task-1", status: "ready", modelUrl, thumbnailUrl: visualUrl, previewUrl: visualUrl,
    metadata: { people: [] }, extraAssetUrls: [], raw: undefined,
  })
  const minimal = await fal.getTask("task-1")
  assert.equal(minimal.modelUrl, modelUrl)
  assert.equal(minimal.thumbnailUrl, undefined)
  assert.equal(minimal.metadata, undefined)
  assert.deepEqual(minimal.extraAssetUrls, [])
})

test("treats a completed job without a usable GLB as failed", async (t) => {
  const results = [{ model_glb: null }, { model_glb: { url: 5 } }, { model_glb: "data:model/gltf-binary;base64,AA==" }, { response: [] }]
  mockProvider(t, ...results.flatMap((result) => [completed, json(result)]))
  for (let i = 0; i < results.length; i++) {
    const result = await fal.getTask("task-1")
    assert.equal(result.status, "failed")
    assert.equal(result.modelUrl, undefined)
    assert.equal(result.error, "fal finished without a usable model")
  }
})

test("rejects polls with no status or another request, and unsafe IDs before a request", async (t) => {
  const { calls } = mockProvider(t, json({ request_id: "task-1" }), json({ status: false }), json({ status: "COMPLETED", request_id: "task-2" }))
  for (let i = 0; i < 3; i++) await rejects(fal.getTask("task-1"), "malformed")
  for (const id of ["", "..", "../../other", "a/b", "a?b"]) await assert.rejects(fal.getTask(id), /Invalid fal task ID/)
  assert.equal(calls.length, 3)
})
