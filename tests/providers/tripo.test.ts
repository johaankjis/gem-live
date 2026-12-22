import assert from "node:assert/strict"
import { test } from "node:test"
import { tripoGarmentProvider as tripo } from "@/lib/server/model-providers/tripo-garment"
import { json, mockProvider, rejects, secret } from "./fixtures"

const imageUrl = "https://images.example.test/shirt.png"
const modelUrl = "https://assets.example.test/model.glb"
const baseUrl = "https://assets.example.test/base.glb"
const renderUrl = "https://assets.example.test/render.webp"
const task = (data: object) => json({ code: 0, data: { task_id: "task-1", ...data } })

test("creates a task from the documented envelope", async (t) => {
  const { calls } = mockProvider(t, json({ code: 0, data: { task_id: "task-1" } }))
  const created = await tripo.createTask({ imageUrl, fileType: "png" })
  assert.equal(created.taskId, "task-1")
  assert.equal(created.status, "processing")
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), {
    type: "image_to_model", file: { type: "png", url: imageUrl }, face_limit: 10000,
  })
})

test("never takes another field for a missing or unsafe task ID", async (t) => {
  const payloads = [
    { code: 0, data: { status: "queued", message: "accepted" } }, { code: 0, data: { task_id: 42 } },
    { code: 0, data: { task_id: "../balance" } }, { code: 0, data: { task_id: "a".repeat(129) } },
    { code: 0, data: [] }, { code: 0, task_id: "task-1" },
  ]
  mockProvider(t, ...payloads.map((payload) => json(payload)))
  for (let i = 0; i < payloads.length; i++) await rejects(tripo.createTask({ imageUrl }), "malformed")
})

test("reports envelope and HTTP errors by numeric code", async (t) => {
  mockProvider(t,
    json({ code: 2010, message: secret }), json({ code: "0", data: { task_id: "task-1" } }),
    json({ code: 1007, message: secret, suggestion: secret }, 429),
  )
  await rejects(tripo.createTask({ imageUrl }), "rejected", { reason: "2010" })
  await rejects(tripo.createTask({ imageUrl }), "rejected", { reason: "0" })
  await rejects(tripo.getTask("task-1"), "http", { status: 429, reason: "1007" })
})

test("maps running and terminal states without inventing URLs or errors", async (t) => {
  const states = [
    ["queued", "queued"], ["running", "processing"], ["unknown", "processing"],
    ["failed", "failed"], ["cancelled", "failed"], ["banned", "failed"], ["expired", "failed"],
  ]
  mockProvider(t, ...states.map(([status]) => task({ status, output: {}, error_message: secret, error_code: 7 })))
  for (const [, expected] of states) {
    const { status, error, modelUrl } = await tripo.getTask("task-1")
    assert.deepEqual({ status, error, modelUrl }, {
      status: expected, error: expected === "failed" ? "Tripo generation failed (7)" : undefined, modelUrl: undefined,
    })
  }
})

test("reads model and render URLs from documented and legacy outputs", async (t) => {
  const outputs: Array<[object, string | undefined]> = [
    [{ output: { base_model: baseUrl, pbr_model: modelUrl, rendered_image: renderUrl } }, renderUrl],
    [{ output: { rendered_image: renderUrl, model: modelUrl } }, renderUrl],
    [{ output: { model: null }, result: { pbr_model: { type: "glb", url: modelUrl }, rendered_image: { url: renderUrl } } }, renderUrl],
    [{ output: { model_url: modelUrl, rendered_image_url: renderUrl } }, renderUrl],
    // The model must not double as its own thumbnail.
    [{ output: { model: modelUrl, rendered_image: "javascript:alert(1)" } }, undefined],
  ]
  mockProvider(t, ...outputs.map(([output]) => task({ status: "success", ...output })))
  for (const [, thumbnail] of outputs) {
    const result = await tripo.getTask("task-1")
    assert.equal(result.status, "ready")
    assert.equal(result.modelUrl, modelUrl)
    assert.equal(result.thumbnailUrl, thumbnail)
    assert.equal(result.previewUrl, thumbnail)
    assert.equal(result.error, undefined)
  }
})

test("treats success without a usable model as a failed task", async (t) => {
  const outputs = [
    {}, { output: null }, { output: [modelUrl] }, { output: { rendered_image: renderUrl } },
    { output: { model: 5 } }, { output: { model: "http://assets.example.test/model.glb" } }, { output: { model: "task-1" } },
  ]
  mockProvider(t, ...outputs.map((output) => task({ status: "success", ...output })))
  for (let i = 0; i < outputs.length; i++) {
    const result = await tripo.getTask("task-1")
    assert.equal(result.status, "failed")
    assert.equal(result.modelUrl, undefined)
    assert.equal(result.error, "Tripo finished without a usable model")
  }
})

test("rejects polls with no status or another task, and unsafe IDs before a request", async (t) => {
  const { calls } = mockProvider(t, task({}), task({ status: 1 }), task({ status: " " }), task({ status: "success", task_id: "task-2" }))
  for (let i = 0; i < 4; i++) await rejects(tripo.getTask("task-1"), "malformed")
  for (const id of ["", "../user/balance", "a b", "a?b=1", "a".repeat(129)]) {
    await assert.rejects(tripo.getTask(id), /Invalid Tripo task ID/)
  }
  assert.equal(calls.length, 4)
})
