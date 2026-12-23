import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { GET } from "@/app/api/wardrobe/model/asset/route"
import {
  AssetPolicyError,
  downloadApprovedBuffer,
  fetchApprovedAsset,
  parseApprovedAssetUrl,
  sanitizeRangeHeader,
} from "@/lib/server/asset-policy"

const falGlb = "https://v3.fal.media/files/fixture.glb"
const bytes = (text: string) => new TextEncoder().encode(text)

function mockFetch(t: TestContext, impl: (url: string, init?: RequestInit) => Promise<Response>) {
  const calls: Array<{ url: string; init?: RequestInit }> = []
  const fetchMock = t.mock.method(globalThis, "fetch", async (input: unknown, init?: RequestInit) => {
    const url = String(input)
    calls.push({ url, init })
    return impl(url, init)
  })
  return { calls, fetchMock }
}

function setBucket(t: TestContext) {
  const prevPublic = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET
  const prevBucket = process.env.FIREBASE_STORAGE_BUCKET
  delete process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET
  process.env.FIREBASE_STORAGE_BUCKET = "demo-bucket"
  t.after(() => {
    if (prevPublic === undefined) delete process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET
    else process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET = prevPublic
    if (prevBucket === undefined) delete process.env.FIREBASE_STORAGE_BUCKET
    else process.env.FIREBASE_STORAGE_BUCKET = prevBucket
  })
}

test("only exact approved HTTPS hosts pass; suffixes, http, IPs, credentials and ports are rejected", async (t) => {
  setBucket(t)
  for (const url of [
    falGlb,
    "https://firebasestorage.googleapis.com/v0/b/demo-bucket/o/x.glb?alt=media&token=t",
    "https://storage.googleapis.com/demo-bucket/model.glb",
    "https://demo-bucket.firebasestorage.app/model.glb",
  ]) {
    assert.equal(parseApprovedAssetUrl(url).href, new URL(url).href, url)
  }
  for (const url of [
    "http://v3.fal.media/files/fixture.glb",
    "https://evil.fal.media/files/fixture.glb",
    "https://fal.media.evil.test/files/fixture.glb",
    "https://v3.fal.media@evil.test/files/fixture.glb",
    "https://evil.test/files/fixture.glb",
    "https://127.0.0.1/files/fixture.glb",
    "https://[::1]/files/fixture.glb",
    "https://v3.fal.media:8443/files/fixture.glb",
    "https://storage.googleapis.com/other-bucket/model.glb",
    "https://firebasestorage.googleapis.com/v0/b/other-bucket/o/model.glb",
    "https://other-bucket.firebasestorage.app/model.glb",
    "not a url",
  ]) {
    assert.throws(
      () => parseApprovedAssetUrl(url),
      (error: unknown) => error instanceof AssetPolicyError && error.status === 400,
      url,
    )
  }
  // Env-configured exact host is honored (exact match only).
  const prev = process.env.APPROVED_ASSET_HOSTS
  process.env.APPROVED_ASSET_HOSTS = "cdn.provider.test"
  t.after(() => {
    if (prev === undefined) delete process.env.APPROVED_ASSET_HOSTS
    else process.env.APPROVED_ASSET_HOSTS = prev
  })
  assert.equal(parseApprovedAssetUrl("https://cdn.provider.test/a.glb").hostname, "cdn.provider.test")
  assert.throws(() => parseApprovedAssetUrl("https://sub.cdn.provider.test/a.glb"), AssetPolicyError)
})

test("redirects are manual, revalidated per hop, bounded, and never forward credentials", async (t) => {
  const { calls } = mockFetch(t, async (url) => {
    if (url === falGlb) {
      return new Response(null, { status: 302, headers: { location: "https://evil.test/x.glb" } })
    }
    throw new Error("must not fetch unapproved redirect target")
  })
  await assert.rejects(fetchApprovedAsset(falGlb), (error: unknown) => {
    return error instanceof AssetPolicyError && error.status === 400
  })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].init?.redirect, "manual")
  assert.equal(calls[0].init?.headers, undefined) // no credentials (or any client headers) forwarded

  // Approved -> approved redirect works once; a loop fails after the bound.
  const ok = mockFetch(t, async (url) => {
    if (url === falGlb) return new Response(null, { status: 302, headers: { location: "/files/final.glb" } })
    return new Response(bytes("glTF"), { headers: { "content-type": "model/gltf-binary" } })
  })
  const body = Buffer.from(await (await fetchApprovedAsset(falGlb, {})).arrayBuffer())
  assert.equal(body.toString(), "glTF")
  assert.equal(ok.calls.length, 2)
  assert.equal(ok.calls[1].url, "https://v3.fal.media/files/final.glb")
})

test("size bounds apply to Content-Length and to streamed bytes", async (t) => {
  mockFetch(t, async () =>
    new Response(bytes("12345"), { headers: { "content-length": "999999999" } }),
  )
  await assert.rejects(
    downloadApprovedBuffer(falGlb, { maxBytes: 4 }),
    (error: unknown) => error instanceof AssetPolicyError && error.status === 502,
  )
  mockFetch(t, async () => new Response(bytes("12345"), { headers: { "content-length": "5" } }))
  await assert.rejects(
    downloadApprovedBuffer(falGlb, { maxBytes: 4 }),
    (error: unknown) => error instanceof AssetPolicyError && error.status === 502,
  )
  mockFetch(t, async () => new Response(bytes("glTF")))
  assert.equal((await downloadApprovedBuffer(falGlb, { maxBytes: 4 })).toString(), "glTF")
})

test("timeout signal is passed to fetch and aborts a hanging upstream", async () => {
  const hanging = async (_url: string, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "TimeoutError" })))
    })
  await assert.rejects(
    fetchApprovedAsset(falGlb, { timeoutMs: 5, fetchImpl: hanging as typeof fetch }),
    (error: unknown) => error instanceof AssetPolicyError && error.status === 502,
  )
})

test("Range is validated before forwarding and malformed 206 responses are rejected", async (t) => {
  assert.equal(sanitizeRangeHeader("bytes=0-3"), "bytes=0-3")
  assert.equal(sanitizeRangeHeader("bytes=5-"), "bytes=5-")
  assert.equal(sanitizeRangeHeader("bytes=-10"), "bytes=-10")
  for (const bad of ["bytes=0-1,3-4", "bytes=9-2", "items=0-3", "bytes=", "bytes=a-b"]) {
    assert.equal(sanitizeRangeHeader(bad), undefined, bad)
  }

  const { calls } = mockFetch(t, async (_url, init) => {
    const range = (init?.headers as Record<string, string> | undefined)?.Range
    assert.equal(range, "bytes=0-3")
    return new Response(bytes("glTF"), {
      status: 206,
      headers: { "content-range": "bytes 0-3/999999999999", "content-length": "4" },
    })
  })
  await assert.rejects(
    fetchApprovedAsset(falGlb, { range: "bytes=0-3" }),
    (error: unknown) => error instanceof AssetPolicyError && error.status === 502,
  )
  await fetchApprovedAsset(falGlb, { range: "bogus" }).catch(() => undefined)
  assert.equal(calls[1].init?.headers, undefined)
})

test("dangerous content types are rejected through the proxy route", async (t) => {
  for (const contentType of ["text/html", "application/xml"]) {
    mockFetch(t, async () => new Response(bytes("unexpected content"), { headers: { "content-type": contentType } }))
    const response = await GET(new Request(`http://local.test/api/wardrobe/model/asset?url=${encodeURIComponent(falGlb)}`))
    assert.equal(response.status, 502)
    assert.equal((await response.text()).includes("unexpected content"), false)
  }
})

test("asset route proxies approved GLB with private no-store and drops upstream cookies/cache headers", async (t) => {
  mockFetch(t, async () =>
    new Response(bytes("glTF-syn"), {
      headers: {
        "content-type": "model/gltf-binary",
        "content-length": "9",
        "cache-control": "public, max-age=99999",
        "set-cookie": "session=secret",
      },
    }),
  )
  const response = await GET(new Request(`http://local.test/api/wardrobe/model/asset?url=${encodeURIComponent(falGlb)}`))
  assert.equal(response.status, 200)
  assert.equal(response.headers.get("content-type"), "model/gltf-binary")
  assert.equal(response.headers.get("cache-control"), "private, no-store")
  assert.equal(response.headers.get("x-content-type-options"), "nosniff")
  assert.equal(response.headers.get("set-cookie"), null)
  assert.equal(Buffer.from(await response.arrayBuffer()).toString(), "glTF-syn")
})

test("asset route rejects unapproved hosts without calling fetch", async (t) => {
  const { calls } = mockFetch(t, async () => new Response(bytes("glTF")))
  for (const url of ["https://evil.test/x.glb", "http://v3.fal.media/x.glb", "https://sub.fal.media/x.glb"]) {
    const response = await GET(new Request(`http://local.test/api/wardrobe/model/asset?url=${encodeURIComponent(url)}`))
    assert.equal(response.status, 400, url)
  }
  assert.equal(calls.length, 0)
})

test("asset route strips upstream failure detail", async (t) => {
  mockFetch(t, async () => new Response("internal detail", { status: 500 }))
  const response = await GET(new Request(`http://local.test/api/wardrobe/model/asset?url=${encodeURIComponent(falGlb)}`))
  assert.equal(response.status, 502)
  assert.equal((await response.text()).includes("internal detail"), false)
})
