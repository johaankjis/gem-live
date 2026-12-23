import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { GoogleGenAI } from "@google/genai"
import { POST as token } from "@/app/api/gemini/live-token/route"
import { POST as live } from "@/app/api/live/route"
import { POST as recommend } from "@/app/api/recommend/route"
import { POST as scan } from "@/app/api/scan/route"
import { POST as style } from "@/app/api/style-check/route"
import { generateOutfitRecommendations } from "@/lib/wardrobe-intelligence"
import { clearWeather, wardrobe } from "../wardrobe-fixture"
import { mockAdmin, png, request, setEnv } from "./fixtures"

const image = { imageDataUrl: png }
const input = { items: wardrobe, weather: clearWeather, occasion: "Casual" }

function geminiResponse(text: string) {
  return Response.json({ candidates: [{ content: { parts: [{ text }] } }] })
}

function setup(t: TestContext, respond: () => Promise<Response> = async () => { throw new Error("private detail") }) {
  const admin = mockAdmin(t)
  setEnv(t, "GEMINI_API_KEY", "dummy")
  const authTokens = new GoogleGenAI({ apiKey: "dummy" }).authTokens
  const mint = t.mock.method(Object.getPrototypeOf(authTokens), "create", async () => ({ name: "ephemeral" }))
  const fetch = t.mock.method(globalThis, "fetch", respond)
  return { ...admin, mint, fetch }
}

test("signed-out recommendations and live use local results even with a Gemini key", async (t) => {
  const { verify, docs, fetch } = setup(t)
  const local = await recommend(request(input, null))
  assert.deepEqual(await local.json(), { recommendations: generateOutfitRecommendations(input) })
  const fallback = await live(request({}, null))
  assert.equal(fallback.status, 200)
  assert.deepEqual((await fallback.json()).matchSuggestions, [])
  assert.equal(verify.mock.callCount(), 0)
  assert.equal(fetch.mock.callCount(), 0)
  assert.equal(docs.size, 0)
})

test("protected Gemini paths reject missing identity, invalid tokens and unavailable config before paid work", async (t) => {
  const { verify, docs, fetch, mint } = setup(t)
  for (const route of [scan, style, token]) {
    assert.equal((await route(request(undefined, null))).status, 401)
  }
  for (const route of [scan, style, token, recommend, live]) {
    const response = await route(request(route === recommend ? input : route === live ? {} : image, "invalid"))
    assert.equal(response.status, 401)
    assert.deepEqual(await response.json(), { error: "Sign in required" })
  }
  setEnv(t, "FIREBASE_ADMIN_PROJECT_ID")
  assert.equal((await scan(request(image))).status, 503)
  assert.equal((await live(request({}))).status, 200)
  setEnv(t, "FIREBASE_ADMIN_PROJECT_ID", "demo-wardrobe")
  setEnv(t, "GEMINI_API_KEY")
  for (const route of [scan, style, token]) assert.equal((await route(request())).status, 503)
  assert.equal(verify.mock.callCount(), 5)
  assert.equal(docs.size, 0)
  assert.equal(fetch.mock.callCount(), 0)
  assert.equal(mint.mock.callCount(), 0)
})

test("invalid image types, fields, sizes, prompts and excessive planner work are rejected before quota", async (t) => {
  const { docs, fetch, mint } = setup(t)
  for (const imageDataUrl of [null, "", 1, "data:text/plain;base64,QQ==", "data:image/png;base64,AA==",
    png.replace("png", "jpeg"), png + "!", "data:image/png;base64," + "A".repeat(7_000_000)]) {
    assert.equal((await scan(request({ imageDataUrl }))).status, 400)
  }
  assert.equal((await style(request({ ...image, weather: [] }))).status, 400)
  assert.equal((await style(request({ ...image, occasion: "a".repeat(129) }))).status, 400)
  assert.equal((await live(request({ prompt: "x".repeat(2001) }))).status, 400)
  assert.equal((await token(request({ uid: "alice" }))).status, 400)
  assert.equal((await token(request("x".repeat(1024)))).status, 400)
  const oversized = request({})
  oversized.headers.set("content-length", "1025")
  assert.equal((await token(oversized)).status, 400)
  for (const body of [{ items: [null] }, { items: Array(12).fill(wardrobe).flat() },
    { ...input, limit: 9 }, { ...input, weather: { ...clearWeather, condition: false } }]) {
    assert.equal((await recommend(request(body))).status, 400)
  }
  assert.equal(docs.size, 0)
  assert.equal(fetch.mock.callCount(), 0)
  assert.equal(mint.mock.callCount(), 0)
})

test("verified scan, style, legacy live and single-use token requests reach mocks after quota", async (t) => {
  const { docs, fetch, mint } = setup(t, async () => {
    const text = JSON.stringify({
      items: [{ name: "Shirt", category: "Tops" }],
      scores: { overall: 85 },
      assistantMessage: "Pair it with jeans.",
    })
    return geminiResponse(text)
  })
  assert.equal((await (await scan(request(image))).json()).items[0].name, "Shirt")
  assert.equal((await (await style(request(image))).json()).scores.overall, 85)
  assert.equal((await (await live(request({}))).json()).assistantMessage, "Pair it with jeans.")
  const response = await token(request())
  assert.equal(response.status, 200)
  assert.match(response.headers.get("cache-control") ?? "", /no-store/)
  assert.deepEqual(await response.json(), { token: "ephemeral" })
  assert.equal(mint.mock.calls[0].arguments[0].config.uses, 1)
  assert.equal(fetch.mock.callCount(), 3)
  assert.equal(docs.size, 4)
})

test("scan keeps usable items, normalizes categories and defaults malformed fields", async (t) => {
  setup(t, async () => geminiResponse(JSON.stringify({
    imageAccepted: true,
    items: [
      { name: " Tee ", category: " shirt ", color: " Navy ", material: " Cotton ", warmth: 0, formality: 12,
        confidence: 89, tags: [" soft ", null, {}, "", 12, "blue", "a", "b", "c", "d", "extra"] },
      null, "garbage", { name: "No category" }, { name: "Boot", category: [] },
      { name: 3, category: "Tops" }, { name: "  ", category: "Tops" }, { name: "Hat", category: " " },
      { name: "Boots", category: "boots", color: {}, material: false, tags: "leather",
        warmth: "hot", formality: true, confidence: [100] },
    ],
  })))
  const response = await scan(request(image))
  assert.equal(response.status, 200)
  const { imageAccepted, items } = await response.json()
  assert.equal(imageAccepted, true)
  assert.equal(items.length, 2)
  assert.match(items[0].id, /^detected-\d+-0$/)
  assert.match(items[1].id, /^detected-\d+-1$/)
  assert.deepEqual(items, [
    { id: items[0].id, name: "Tee", category: "Tops", color: "Navy", material: "Cotton", warmth: 1, formality: 10,
      confidence: 89, tags: ["soft", "blue", "a", "b", "c", "d"], approved: true },
    { id: items[1].id, name: "Boots", category: "Shoes", color: "Unknown", material: "Unknown", warmth: 5,
      formality: 5, confidence: 65, tags: [], approved: true },
  ])
})

test("scan honors explicit rejections and accepts an empty detection list", async (t) => {
  let result: unknown
  setup(t, async () => geminiResponse(JSON.stringify(result)))
  for (const [reason, expected] of [
    [" Person present ", "Person present"],
    [{}, "Use a flat lay or hanger photo with the clothing item by itself."],
  ]) {
    result = { imageAccepted: false, rejectionReason: reason, items: [{ name: "Tee", category: "Top" }] }
    assert.deepEqual(await (await scan(request(image))).json(), { imageAccepted: false, rejectionReason: expected, items: [] })
  }
  result = { items: [] }
  assert.deepEqual(await (await scan(request(image))).json(), { imageAccepted: true, items: [] })
})

test("style filters unusable suggestions before applying limits and preserves score defaults", async (t) => {
  setup(t, async () => geminiResponse(JSON.stringify({
    scores: { overall: 85, fit: -1, colorHarmony: 101, occasionMatch: "bad", weatherApprop: false },
    recommendations: [null, {}, " ", 42, " Layer up ", "B", "C", "D", "E", "extra"],
    alternatives: [null, 42, {}, { name: [] }, { name: " " }, { name: " Coat ", reason: " Warmth " },
      { name: "Boots" }, { reason: "More color" }, { name: "Scarf" }, { name: "extra" }],
  })))
  const response = await style(request(image))
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), {
    scores: { overall: 85, fit: 1, colorHarmony: 100, occasionMatch: 70, weatherApprop: 70 },
    recommendations: ["Layer up", "B", "C", "D", "E"],
    alternatives: [
      { name: "Coat", reason: "Warmth" },
      { name: "Boots", reason: "Improves outfit balance" },
      { name: "Alternative item", reason: "More color" },
      { name: "Scarf", reason: "Improves outfit balance" },
    ],
  })
})

test("scan and style default overflowing JSON numbers and malformed scores without coercion", async (t) => {
  // JSON.stringify would replace infinities with null before they reached the routes.
  setup(t, async () => geminiResponse(`{
    "items":[{"name":"Hat","category":"Accessories","warmth":1e999,"formality":-1e999,"confidence":1e999}],
    "scores":{"overall":1e999,"fit":-1e999,"colorHarmony":{},"occasionMatch":[90]},
    "recommendations":{},"alternatives":"bad"
  }`))
  const [item] = (await (await scan(request(image))).json()).items
  assert.deepEqual([item.warmth, item.formality, item.confidence], [5, 5, 65])
  assert.deepEqual(await (await style(request(image))).json(), {
    scores: { overall: 70, fit: 70, colorHarmony: 70, occasionMatch: 70, weatherApprop: 70 },
    recommendations: [], alternatives: [],
  })
})

test("unusable scan and style results return sanitized provider failures after quota", async (t) => {
  let result: unknown
  const { docs, fetch } = setup(t, async () => geminiResponse(JSON.stringify(result)))
  const cases = [
    [scan, [[], {}, { items: "private detail" }, { imageAccepted: "false", items: [] }, { items: [null, {}] }]],
    [style, [[], {}, { scores: "private detail" }, { scores: [] }, { scores: null }]],
  ] as const
  for (const [route, results] of cases) {
    for (result of results) {
      const response = await route(request(image))
      assert.equal(response.status, 502)
      assert.deepEqual(await response.json(), { error: "Provider request failed" })
    }
  }
  assert.equal(fetch.mock.callCount(), 10)
  assert.deepEqual([...docs.values()].map((doc) => doc.dayCount), [5, 5])
})

test("provider failures are sanitized and legacy live still falls back", async (t) => {
  const { mint } = setup(t)
  mint.mock.mockImplementation(async () => { throw new Error("private detail") })
  for (const route of [scan, style, token]) {
    const response = await route(request(route === token ? undefined : image))
    assert.equal(response.status, 502)
    assert.deepEqual(await response.json(), { error: "Provider request failed" })
  }
  const fallback = await live(request({}))
  assert.equal(fallback.status, 200)
  assert.deepEqual((await fallback.json()).matchSuggestions, [])
})

test("concurrent token requests respect independent user, minute and daily limits", async (t) => {
  const { mint } = setup(t)
  let now = Date.UTC(2026, 1, 1)
  t.mock.method(Date, "now", () => now)
  const batch = await Promise.all(Array.from({ length: 5 }, () => token(request())))
  assert.deepEqual(batch.map((r) => r.status).sort(), [200, 200, 200, 429, 429])
  assert.equal((await token(request(undefined, "bob"))).status, 200)
  for (let i = 0; i < 17; i++) {
    now += 60_000
    assert.equal((await token(request())).status, 200)
  }
  now += 60_000
  assert.equal((await token(request())).status, 429)
  assert.equal(mint.mock.callCount(), 21)
  now += 86_400_000
  assert.equal((await token(request())).status, 200)
})

test("Firestore failure cannot admit paid work", async (t) => {
  const { database, fetch, mint } = setup(t)
  database.mock.mockImplementation(() => { throw new Error("private detail") })
  for (const route of [scan, style, live, recommend, token]) {
    const body = route === token || route === live ? {} : route === recommend ? input : image
    const response = await route(request(body))
    assert.equal(response.status, 503)
    assert.deepEqual(await response.json(), { error: "Service unavailable" })
  }
  assert.equal(fetch.mock.callCount(), 0)
  assert.equal(mint.mock.callCount(), 0)
})
