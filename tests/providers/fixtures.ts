import assert from "node:assert/strict"
import type { TestContext } from "node:test"
import { ProviderError, type ProviderErrorCode } from "@/lib/server/model-providers/upstream"

// Stands in for keys, prompts and media that must never reach an error message.
export const secret = "do-not-expose"

export type Call = { url: URL; init: RequestInit; headers: Headers }
type Reply = (call: Call) => Response | Promise<Response>

const variables = [
  "GEMINI_API_KEY", "GEMINI_API_BASE_URL", "GEMINI_MODEL", "TRIPO_API_KEY", "TRIPO_API_BASE_URL",
  "FAL_API_KEY", "FAL_KEY", "FAL_QUEUE_BASE_URL", "FAL_HUMAN_MODEL_ID",
]

export function setEnv(t: TestContext, key: string, value?: string) {
  const previous = process.env[key]
  if (value === undefined) delete process.env[key]
  else process.env[key] = value
  t.after(() => {
    if (previous === undefined) delete process.env[key]
    else process.env[key] = previous
  })
}

// Replaces fetch with one reply per expected request, so an extra request fails
// and nothing can reach the network. A developer's own settings are ignored.
export function mockProvider(t: TestContext, ...replies: Reply[]) {
  for (const variable of variables) setEnv(t, variable, variable.endsWith("_KEY") ? secret : undefined)
  const calls: Call[] = []
  const fetch = t.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    const call = { url: new URL(input), init, headers: new Headers(init.headers) }
    calls.push(call)
    const reply = replies[calls.length - 1]
    assert.ok(reply, `Unexpected request to ${call.url.pathname}`)
    return reply(call)
  })
  return { calls, fetch }
}

export const json = (body: unknown, status = 200) => () => Response.json(body, { status })
export const raw = (body: BodyInit | null, status = 200) => () => new Response(body, { status })

export async function rejects(work: Promise<unknown>, code: ProviderErrorCode, details: { status?: number; reason?: string } = {}) {
  await assert.rejects(work, (error) => {
    assert.ok(error instanceof ProviderError, String(error))
    assert.equal(error.code, code)
    assert.equal(error.status, details.status)
    assert.equal(error.reason, details.reason)
    assert.equal(error.cause, undefined)
    assert.ok(!error.message.includes(secret))
    return true
  })
}

// Lets a test expire the request deadline without waiting for it.
export function mockDeadline(t: TestContext) {
  const controllers: AbortController[] = []
  const timeout = t.mock.method(AbortSignal, "timeout", () => {
    const controller = new AbortController()
    controllers.push(controller)
    return controller.signal
  })
  return { timeout, expire: () => controllers.at(-1)?.abort(new DOMException("timed out", "TimeoutError")) }
}
