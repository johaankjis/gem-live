import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { POST } from "@/app/api/recommend/route"
import { generateOutfitRecommendations } from "@/lib/wardrobe-intelligence"
import { mockAdmin } from "./backend/fixtures"
import { clearWeather, wardrobe } from "./wardrobe-fixture"

const input = { items: wardrobe, weather: clearWeather, occasion: "Casual", limit: 1 }
const request = (body: string) => new Request("http://localhost/api/recommend", {
  method: "POST", headers: { Authorization: "Bearer alice" }, body,
})

function mockGemini(t: TestContext, response: () => Promise<Response>, configured = true) {
  mockAdmin(t)
  const previousKey = process.env.GEMINI_API_KEY
  if (configured) process.env.GEMINI_API_KEY = "gemini-test-placeholder"
  else delete process.env.GEMINI_API_KEY
  t.after(() => {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY
    else process.env.GEMINI_API_KEY = previousKey
  })
  return t.mock.method(globalThis, "fetch", response)
}

function geminiResponse(text: string) {
  return Response.json({ candidates: [{ content: { parts: [{ text }] } }] })
}

function providerRecommendation(itemIds: string[], confidence: unknown = 120) {
  return { name: " Weekend outfit ", confidence, chips: [" Clean "], reasoning: " Works for today. ", itemIds }
}

test("parses fenced Gemini JSON and uses valid inventory items when another entry is malformed", async (t) => {
  const recommendations = [
    null,
    providerRecommendation(["shirt", "jeans", "sneakers", "missing"]),
  ]
  const fetch = mockGemini(t, async () => geminiResponse("```json\n" + JSON.stringify({ recommendations }) + "\n```"))
  const response = await POST(request(JSON.stringify(input)))
  assert.equal(response.status, 200)
  assert.equal(fetch.mock.callCount(), 1)
  const result = await response.json()
  assert.equal(result.recommendations.length, 1)
  const [outfit] = result.recommendations
  assert.equal(outfit.name, "Weekend outfit")
  assert.equal(outfit.confidence, 99)
  assert.deepEqual(outfit.chips, ["Clean"])
  assert.equal(outfit.reasoning, "Works for today.")
  assert.deepEqual(outfit.items, [
    { type: "Top", item: wardrobe[0] },
    { type: "Bottom", item: wardrobe[1] },
    { type: "Shoes", item: wardrobe[2] },
  ])
})

const unavailableResponses: Array<[string, () => Promise<Response>]> = [
  ["provider rejection", async () => Response.json({ error: { message: "Unavailable" } }, { status: 503 })],
  ["malformed JSON", async () => geminiResponse("No usable JSON")],
  ["malformed recommendations envelope", async () => geminiResponse('{"recommendations":{}}')],
  ["missing inventory items", async () => geminiResponse(JSON.stringify({
    recommendations: [providerRecommendation(["shirt", "jeans", "unknown-shoes"])],
  }))],
  ["invalid confidence", async () => geminiResponse(JSON.stringify({
    recommendations: [providerRecommendation(["shirt", "jeans", "sneakers"], "not numeric")],
  }))],
]

for (const [reason, respond] of unavailableResponses) {
  test(`uses deterministic local recommendations after ${reason}`, async (t) => {
    const fetch = mockGemini(t, respond)
    const response = await POST(request(JSON.stringify(input)))
    assert.equal(response.status, 200)
    assert.equal(fetch.mock.callCount(), 1)
    assert.deepEqual(await response.json(), { recommendations: generateOutfitRecommendations(input) })
  })
}

test("uses the local fallback without Gemini credentials or a network call", async (t) => {
  const fetch = mockGemini(t, async () => { throw new Error("Unexpected fetch") }, false)
  const response = await POST(request(JSON.stringify(input)))
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { recommendations: generateOutfitRecommendations(input) })
  assert.equal(fetch.mock.callCount(), 0)
})

test("handles invalid JSON and empty inventory before contacting Gemini", async (t) => {
  const fetch = mockGemini(t, async () => { throw new Error("Unexpected fetch") })
  const invalid = await POST(request("{"))
  assert.equal(invalid.status, 400)
  assert.deepEqual(await invalid.json(), { error: "Invalid JSON body" })
  const empty = await POST(request('{"items":[]}'))
  assert.equal(empty.status, 200)
  assert.deepEqual(await empty.json(), { recommendations: [] })
  assert.equal(fetch.mock.callCount(), 0)
})
