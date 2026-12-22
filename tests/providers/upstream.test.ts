import assert from "node:assert/strict"
import { test } from "node:test"
import { callGeminiJson } from "@/lib/server/gemini"
import { falHumanProvider } from "@/lib/server/model-providers/fal-human"
import { tripoGarmentProvider } from "@/lib/server/model-providers/tripo-garment"
import type { ProviderErrorCode } from "@/lib/server/model-providers/upstream"
import { json, mockDeadline, mockProvider, raw, rejects, secret, setEnv, type Call } from "./fixtures"

const imageUrl = `https://images.example.test/${secret}.jpg`

const operations = [
  { name: "Gemini generate", run: () => callGeminiJson({ prompt: secret }), timeoutMs: 60_000, limit: 1 },
  { name: "Tripo create", run: () => tripoGarmentProvider.createTask({ imageUrl }), timeoutMs: 60_000, limit: 1 },
  { name: "Tripo poll", run: () => tripoGarmentProvider.getTask("task-1"), timeoutMs: 30_000, limit: 1 },
  { name: "fal create", run: () => falHumanProvider.createTask({ imageUrl }), timeoutMs: 60_000, limit: 8 },
  { name: "fal poll", run: () => falHumanProvider.getTask("task-1"), timeoutMs: 30_000, limit: 8 },
]

function hangUntilAborted({ init }: Call) {
  return new Promise<Response>((_, reject) => {
    init.signal?.addEventListener("abort", () => reject(init.signal?.reason))
  })
}

for (const { name, run, timeoutMs, limit } of operations) {
  test(`${name} fails in a controlled way without retrying`, async (t) => {
    const attempt = async (reply: (call: Call) => Response, code: ProviderErrorCode, details?: { status?: number; reason?: string }) => {
      await t.test(code, async (t) => {
        const { calls } = mockProvider(t, reply)
        await rejects(run(), code, details)
        assert.equal(calls.length, 1)
      })
    }

    const offline = Object.assign(new Error(`getaddrinfo ${secret}`), { code: "ENOTFOUND" })
    await attempt(() => { throw new TypeError("fetch failed", { cause: offline }) }, "network", { reason: "ENOTFOUND" })
    await attempt(() => { throw new TypeError(`"${secret}" is an invalid header value`) }, "network")
    for (const body of ["", "null", "[]", '"text"', "42", "<html>", '{"status":', "{}"]) await attempt(raw(body), "malformed")
    await attempt(raw(null, 204), "malformed")
    // Error bodies can echo the request, so only the status is kept.
    for (const body of [secret, "", "null", JSON.stringify({ message: secret, detail: secret, error: { message: secret } })]) {
      await attempt(raw(body, 503), "http", { status: 503 })
    }
  })

  test(`${name} stops waiting for headers or a stalled body at its deadline`, async (t) => {
    const deadline = mockDeadline(t)
    const { calls } = mockProvider(t, hangUntilAborted, ({ init }) => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("{"))
        init.signal?.addEventListener("abort", () => controller.error(init.signal?.reason))
      },
    })))
    for (let i = 0; i < 2; i++) {
      const work = rejects(run(), "timeout")
      await new Promise(setImmediate)
      deadline.expire()
      await work
    }
    assert.equal(calls.length, 2)
    assert.deepEqual(deadline.timeout.mock.calls.map((call) => call.arguments), [[timeoutMs], [timeoutMs]])
  })

  test(`${name} cancels a response over ${limit} MiB`, async (t) => {
    let chunks = 0
    let cancelled = false
    // Endless and without a Content-Length, so only counted bytes can stop it.
    mockProvider(t, () => new Response(new ReadableStream({
      pull(controller) {
        chunks++
        controller.enqueue(new Uint8Array(256 * 1024))
      },
      cancel() { cancelled = true },
    })))
    await rejects(run(), "too_large")
    assert.ok(cancelled)
    assert.ok(chunks <= limit * 4 + 2, `read ${chunks} chunks`)
  })
}

test("credentials travel only in headers and submissions never follow redirects", async (t) => {
  const { calls } = mockProvider(t, ...operations.map(() => json({}, 500)))
  for (const { run } of operations) await rejects(run(), "http", { status: 500 })
  assert.deepEqual(calls.map(({ url }) => url.origin + url.pathname), [
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
    "https://api.tripo3d.ai/v2/openapi/task",
    "https://api.tripo3d.ai/v2/openapi/task/task-1",
    "https://queue.fal.run/fal-ai/sam-3/3d-body",
    "https://queue.fal.run/fal-ai/sam-3/3d-body/requests/task-1/status",
  ])
  assert.deepEqual(calls.map(({ headers }) => headers.get("x-goog-api-key") ?? headers.get("authorization")), [
    secret, `Bearer ${secret}`, `Bearer ${secret}`, `Key ${secret}`, `Key ${secret}`,
  ])
  for (const { url, init } of calls) {
    assert.ok(!url.href.includes(secret))
    assert.equal(init.cache, "no-store")
    assert.equal(init.redirect, init.method === "POST" ? "error" : "follow")
  }
})

test("missing keys and unsafe base URLs stop before any request", async (t) => {
  const { fetch } = mockProvider(t)
  const [gemini, tripo, , fal] = operations
  for (const [variable, run] of [
    ["GEMINI_API_BASE_URL", gemini.run], ["TRIPO_API_BASE_URL", tripo.run], ["FAL_QUEUE_BASE_URL", fal.run],
  ] as const) {
    for (const value of ["not a url", "http://provider.example.test", "file:///etc/hosts"]) {
      setEnv(t, variable, value)
      await assert.rejects(run(), new RegExp(variable))
    }
    setEnv(t, variable)
  }
  for (const host of ["tripo3d.ai.example.test", "faketripo3d.ai", "example.test/tripo3d.ai"]) {
    setEnv(t, "TRIPO_API_BASE_URL", `https://${host}`)
    await assert.rejects(tripo.run(), /must point to api\.tripo3d\.ai/)
  }

  for (const key of ["GEMINI_API_KEY", "TRIPO_API_KEY", "FAL_API_KEY", "FAL_KEY"]) setEnv(t, key, " ")
  await assert.rejects(gemini.run(), /Missing GEMINI_API_KEY/)
  assert.equal(tripoGarmentProvider.isConfigured(), false)
  assert.equal(falHumanProvider.isConfigured(), false)
  setEnv(t, "TRIPO_API_BASE_URL")
  await assert.rejects(tripo.run(), /Missing TRIPO_API_KEY/)
  await assert.rejects(fal.run(), /Missing FAL_API_KEY/)

  // Copying .env.example leaves FAL_API_KEY blank, which must not hide FAL_KEY.
  setEnv(t, "FAL_API_KEY", "")
  setEnv(t, "FAL_KEY", secret)
  assert.equal(falHumanProvider.isConfigured(), true)
  assert.equal(fetch.mock.callCount(), 0)
})

test("a local mock server can be used over HTTP", async (t) => {
  const { calls } = mockProvider(t, json({ request_id: "task-1" }))
  setEnv(t, "FAL_QUEUE_BASE_URL", "http://127.0.0.1:4010/")
  await falHumanProvider.createTask({ imageUrl })
  assert.equal(calls[0].url.href, "http://127.0.0.1:4010/fal-ai/sam-3/3d-body")
})
