import assert from "node:assert/strict"
import { test } from "node:test"
import { callGeminiJson } from "@/lib/server/gemini"
import { json, mockProvider, rejects, secret, setEnv } from "./fixtures"

const run = () => callGeminiJson<unknown>({ prompt: "Classify" })
const candidate = (parts: unknown, finishReason?: unknown) => ({ candidates: [{ content: { parts }, finishReason }] })
const text = (value: string, finishReason: unknown = "STOP") => candidate([{ text: value }], finishReason)

test("sends the prompt, image and generation settings", async (t) => {
  const { calls } = mockProvider(t, json(text("{}")), json(text("{}")))
  await callGeminiJson({ prompt: "Classify", image: { mimeType: "image/png", data: "AA==" }, maxOutputTokens: 1500 })
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), {
    contents: [{ role: "user", parts: [{ text: "Classify" }, { inlineData: { mimeType: "image/png", data: "AA==" } }] }],
    generationConfig: { temperature: 0.2, responseMimeType: "application/json", maxOutputTokens: 1500 },
  })
  setEnv(t, "GEMINI_MODEL", "models/../other?x=1")
  await run()
  assert.equal(calls[1].url.pathname, "/v1beta/models/models%2F..%2Fother%3Fx%3D1:generateContent")
})

test("reads JSON from the shapes Gemini returns", async (t) => {
  const cases: Array<[unknown, unknown]> = [
    [text('{"items":[]}'), { items: [] }],
    [text('[{"id":1}]', undefined), [{ id: 1 }]],
    [text('```json\n{"a":1}\n```'), { a: 1 }],
    [text('Here it is: {"a":1} Done.'), { a: 1 }],
    [text('{"a":"use ```code``` here"}'), { a: "use ```code``` here" }],
    // One JSON string can be split across parts, and thoughts are not output.
    [candidate([{ text: "Thinking {", thought: true }, { text: '{"a":"b' }, null, { text: 5 }, { text: 'c"}' }]), { a: "bc" }],
    [{ promptFeedback: { safetyRatings: [] }, ...text('{"a":1}') }, { a: 1 }],
  ]
  mockProvider(t, ...cases.map(([payload]) => json(payload)))
  for (const [, expected] of cases) assert.deepEqual(await run(), expected)
})

test("rejects unusable envelopes and model output without quoting them", async (t) => {
  const cases: Array<[unknown, string?]> = [
    [{ candidates: {} }], [{ candidates: [] }], [{ candidates: [null] }], [{ candidates: [{}] }],
    [{ candidates: [{ content: "text" }] }], [candidate({ text: "{}" })], [candidate([])],
    [text(secret), "STOP"], [text(""), "STOP"], [text("null"), "STOP"], [text("true"), "STOP"], [text('"text"'), "STOP"],
    [text(`{"items":[{"name":"${secret}"},{"na`, "MAX_TOKENS"), "MAX_TOKENS"],
  ]
  mockProvider(t, ...cases.map(([payload]) => json(payload)))
  for (const [, reason] of cases) await rejects(run(), "malformed", { reason })
})

test("reports blocked prompts, policy stops and API errors by code only", async (t) => {
  mockProvider(t,
    json({ promptFeedback: { blockReason: "SAFETY" } }),
    json(text('{"a":1}', "PROHIBITED_CONTENT")),
    json(text('{"a":1}', { unexpected: secret })),
    json({ error: { code: 429, message: secret, status: "RESOURCE_EXHAUSTED" } }, 429),
    json({ error: { status: `leaked ${secret}` } }, 400),
  )
  await rejects(run(), "rejected", { reason: "SAFETY" })
  await rejects(run(), "rejected", { reason: "PROHIBITED_CONTENT" })
  await rejects(run(), "rejected")
  await rejects(run(), "http", { status: 429, reason: "RESOURCE_EXHAUSTED" })
  await rejects(run(), "http", { status: 400 })
})
