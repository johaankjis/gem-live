import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { GET as pollHuman, POST as human } from "@/app/api/body-scan/model/route"
import { POST as bake } from "@/app/api/body-scan/model/face-texture/route"
import { GET as pollGarment, POST as garment } from "@/app/api/wardrobe/model/route"
import { falHumanProvider } from "@/lib/server/model-providers/fal-human"
import { tripoGarmentProvider } from "@/lib/server/model-providers/tripo-garment"
import type { ModelProviderName, ModelTaskResult } from "@/lib/server/model-providers/types"
import { mockAdmin, png, request, setEnv } from "./fixtures"

const taskId = "example-id"
const query = `?taskId=${taskId}`
const imageUrl = "https://firebasestorage.googleapis.com/v0/b/demo.test/o/wardrobe-source-images%2Falice%2Fscan-1.jpg?alt=media&token=dummy"
const modelUrl = "https://v3.fal.media/files/fixture.glb"
const face = { taskId, faceImageDataUrl: png, faceImagePrewarped: true }

function result(provider: ModelProviderName): ModelTaskResult {
  return { provider, taskId, status: "ready", modelUrl, metadata: { people: [] }, raw: { internal: true } }
}

function setup(t: TestContext) {
  const admin = mockAdmin(t)
  setEnv(t, "NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET", "demo.test")
  setEnv(t, "FAL_API_KEY", "dummy")
  setEnv(t, "TRIPO_API_KEY", "dummy")
  const fetch = t.mock.method(globalThis, "fetch", async () => { throw new Error("unexpected download") })
  const falCreate = t.mock.method(falHumanProvider, "createTask", async () => result("fal"))
  const falGet = t.mock.method(falHumanProvider, "getTask", async () => result("fal"))
  const tripoCreate = t.mock.method(tripoGarmentProvider, "createTask", async () => result("tripo"))
  const tripoGet = t.mock.method(tripoGarmentProvider, "getTask", async () => result("tripo"))
  return { ...admin, fetch, falCreate, falGet, tripoCreate, tripoGet }
}

test("model creation, polling and bake reject anonymous or invalid identity without provider calls", async (t) => {
  const { docs, fetch, falCreate, falGet, tripoCreate, tripoGet } = setup(t)
  for (const token of [null, "invalid"]) {
    assert.equal((await garment(request({ imageUrl }, token))).status, 401)
    assert.equal((await human(request({ imageUrl: png }, token))).status, 401)
    assert.equal((await pollGarment(request(undefined, token, query))).status, 401)
    assert.equal((await pollHuman(request(undefined, token, query))).status, 401)
    assert.equal((await bake(request(face, token))).status, 401)
  }
  setEnv(t, "FAL_API_KEY", "")
  setEnv(t, "TRIPO_API_KEY", "")
  assert.equal((await garment(request({ imageUrl }))).status, 503)
  assert.equal((await human(request({ imageUrl: png }))).status, 503)
  assert.equal((await bake(request(face))).status, 503)
  assert.equal(docs.size, 0)
  for (const mock of [fetch, falCreate, falGet, tripoCreate, tripoGet]) assert.equal(mock.mock.callCount(), 0)
})

test("invalid creation fields, unowned storage URLs and malformed task IDs do no work", async (t) => {
  const { docs, falCreate, falGet, tripoCreate, tripoGet } = setup(t)
  for (const body of [
    { imageUrl: "https://example.test/photo.png" }, { imageUrl: png, maskUrl: "invalid" },
    { imageUrl: png, renderImageUrl: 12 }, { imageUrl: png, exportMeshes: "true" },
    { imageUrl: png, uid: "alice" }, { imageUrl: png, include3dKeypoints: [] },
  ]) assert.equal((await human(request(body))).status, 400)
  for (const url of [
    png, "http://example.test/image.jpg", imageUrl.replace("alice", "bob"),
    imageUrl.replace("demo.test", "another.test"), imageUrl.replace("alice%2F", ""),
    imageUrl.replace("firebasestorage.googleapis.com", "example.test"),
  ]) assert.equal((await garment(request({ imageUrl: url }))).status, 400)
  for (const value of ["?taskId=", "?taskId=one&taskId=two", "?taskId=bad%20id", "?taskId=" + "a".repeat(129)]) {
    for (const route of [pollHuman, pollGarment]) {
      assert.equal((await route(request(undefined, "alice", value))).status, 400)
    }
  }
  assert.equal(docs.size, 0)
  for (const mock of [falCreate, tripoCreate, falGet, tripoGet]) assert.equal(mock.mock.callCount(), 0)
})

test("task IDs are bound once and isolated by provider and verified user", async (t) => {
  const { falCreate, falGet, tripoCreate, tripoGet } = setup(t)
  const owner = () => request(undefined, "alice", query)
  const other = () => request(undefined, "bob", query)
  assert.equal((await pollGarment(owner())).status, 404)
  const created = await garment(request({ imageUrl }))
  assert.deepEqual(await created.json(), { provider: "tripo", taskId, status: "ready" })
  assert.deepEqual(tripoCreate.mock.calls[0].arguments[0], { imageUrl, fileType: "jpg" })
  assert.equal((await pollGarment(other())).status, 404)
  assert.equal((await pollHuman(owner())).status, 404)
  assert.equal(tripoGet.mock.callCount(), 0)
  assert.equal(falGet.mock.callCount(), 0)
  const polled = await pollGarment(owner())
  assert.deepEqual(await polled.json(), { provider: "tripo", taskId, status: "ready", modelUrl })
  assert.equal(tripoGet.mock.callCount(), 1)

  assert.equal((await human(request({ imageUrl: png, exportMeshes: true }, "bob"))).status, 200)
  assert.deepEqual(falCreate.mock.calls[0].arguments[0], {
    imageUrl: png, exportMeshes: true, maskUrl: undefined, include3dKeypoints: undefined,
  })
  assert.equal((await human(request({ imageUrl: png }))).status, 503)
  assert.equal((await pollHuman(owner())).status, 404)
  assert.equal(falGet.mock.callCount(), 0)
  const response = await pollHuman(other())
  assert.deepEqual(await response.json(), {
    provider: "fal", taskId, status: "ready", modelUrl, metadata: { people: [] },
  })
  assert.equal(falGet.mock.callCount(), 1)
})

test("creation quota is charged on attempts, malformed provider IDs are never bound and failures stay private", async (t) => {
  const { falCreate, falGet } = setup(t)
  t.mock.method(Date, "now", () => Date.UTC(2026, 1, 1))
  falCreate.mock.mockImplementationOnce(async () => { throw new Error("internal detail") })
  falCreate.mock.mockImplementationOnce(async () => ({ ...result("fal"), taskId: "bad id" }), 1)
  for (const status of [502, 502, 429]) {
    const response = await human(request({ imageUrl: png }))
    assert.equal(response.status, status)
    assert.equal((await response.text()).includes("internal detail"), false)
  }
  assert.equal(falCreate.mock.callCount(), 2)
  assert.equal((await pollHuman(request(undefined, "alice", query))).status, 404)
  assert.equal(falGet.mock.callCount(), 0)
})

test("polling hides raw error fields and fails closed on mismatched provider results", async (t) => {
  const { falGet } = setup(t)
  await human(request({ imageUrl: png }))
  falGet.mock.mockImplementationOnce(async () => ({ ...result("fal"), status: "failed" as const, error: "private detail" }))
  const failed = await pollHuman(request(undefined, "alice", query))
  const body = await failed.json()
  assert.equal(body.error, "Model generation failed")
  assert.equal(body.raw, undefined)
  falGet.mock.mockImplementationOnce(async () => ({ ...result("fal"), taskId: "other" }))
  assert.equal((await pollHuman(request(undefined, "alice", query))).status, 502)
})

test("bake accepts only face fields and a bound Fal task and never downloads an unapproved result", async (t) => {
  const { falGet, fetch } = setup(t)
  assert.equal((await bake(request(face))).status, 404)
  await human(request({ imageUrl: png }))
  assert.equal((await bake(request(face, "bob"))).status, 404)
  for (const body of [
    { ...face, modelUrl }, { ...face, modelMetadata: {} }, { ...face, taskId: undefined },
    { ...face, faceImagePrewarped: 1 }, { ...face, faceImageDataUrl: "invalid" },
  ]) assert.equal((await bake(request(body))).status, 400)
  assert.equal(falGet.mock.callCount(), 0)
  falGet.mock.mockImplementationOnce(async () => ({ ...result("fal"), status: "processing" as const }))
  falGet.mock.mockImplementationOnce(async () => ({ ...result("fal"), modelUrl: "https://example.test/file.glb" }), 1)
  assert.equal((await bake(request(face))).status, 502)
  assert.equal((await bake(request(face))).status, 502)
  assert.equal(fetch.mock.callCount(), 0)
})

// Two synthetic triangles exercise the real local baker without a provider asset.
function tinyGlb() {
  const positions = new Float32Array([-1, 0, 0, 1, 0, 0, 0, 1, 0, -1, 9, 1, 1, 9, 1, 0, 10, 1])
  const bytes = positions.byteLength
  const json = JSON.stringify({
    asset: { version: "2.0" },
    buffers: [{ byteLength: bytes }],
    bufferViews: [{ buffer: 0, byteLength: bytes }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 6, type: "VEC3" }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
  })
  const chunk = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4))
  const words = (...values: number[]) => Buffer.from(Uint32Array.from(values).buffer)
  return Buffer.concat([
    Buffer.from("glTF"), words(2, 28 + bytes + chunk.length, chunk.length), Buffer.from("JSON"), chunk,
    words(bytes), Buffer.from("BIN\0"), Buffer.from(positions.buffer),
  ])
}

test("owner bake resolves a ready task and downloads only its provider model", async (t) => {
  const { falGet, fetch } = setup(t)
  fetch.mock.mockImplementation(async () => new Response(tinyGlb()))
  await human(request({ imageUrl: png }))
  const response = await bake(request(face))
  assert.equal(response.status, 200)
  assert.equal(response.headers.get("content-type"), "model/gltf-binary")
  assert.match(response.headers.get("cache-control") ?? "", /no-store/)
  assert.equal(Buffer.from(await response.arrayBuffer()).toString("ascii", 0, 4), "glTF")
  assert.equal(falGet.mock.calls[0].arguments[0], taskId)
  assert.equal(fetch.mock.callCount(), 1)
  assert.equal(fetch.mock.calls[0].arguments[0], modelUrl)
})
