import { NextResponse } from "next/server"

function isHttpUrl(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === "http:" || url.protocol === "https:"
  } catch {
    return false
  }
}

function isBlockedHostname(hostname: string) {
  const normalized = hostname.toLowerCase()

  if (normalized === "localhost" || normalized.endsWith(".local")) return true
  if (normalized === "127.0.0.1" || normalized === "::1") return true
  if (normalized.startsWith("10.")) return true
  if (normalized.startsWith("192.168.")) return true

  const match172 = normalized.match(/^172\.(\d+)\./)
  if (match172) {
    const secondOctet = Number(match172[1])
    if (secondOctet >= 16 && secondOctet <= 31) return true
  }

  return false
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const assetUrl = searchParams.get("url")

    if (!assetUrl || !isHttpUrl(assetUrl)) {
      return NextResponse.json({ error: "A valid http(s) asset url is required." }, { status: 400 })
    }

    const parsedUrl = new URL(assetUrl)
    if (isBlockedHostname(parsedUrl.hostname)) {
      return NextResponse.json({ error: "This asset host is not allowed." }, { status: 400 })
    }

    const upstream = await fetch(parsedUrl, {
      headers: request.headers.get("range") ? { Range: request.headers.get("range")! } : undefined,
      cache: "no-store",
    })

    if (!upstream.ok && upstream.status !== 206) {
      return NextResponse.json(
        { error: `Failed to fetch model asset from upstream (${upstream.status}).` },
        { status: upstream.status }
      )
    }

    const headers = new Headers()
    const contentType = upstream.headers.get("content-type")
    const contentLength = upstream.headers.get("content-length")
    const contentRange = upstream.headers.get("content-range")
    const acceptRanges = upstream.headers.get("accept-ranges")
    const cacheControl = upstream.headers.get("cache-control")

    if (contentType) headers.set("Content-Type", contentType)
    if (contentLength) headers.set("Content-Length", contentLength)
    if (contentRange) headers.set("Content-Range", contentRange)
    if (acceptRanges) headers.set("Accept-Ranges", acceptRanges)
    if (cacheControl) {
      headers.set("Cache-Control", cacheControl)
    } else {
      headers.set("Cache-Control", "private, max-age=300")
    }

    return new Response(upstream.body, {
      status: upstream.status,
      headers,
    })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to proxy the model asset." },
      { status: 502 }
    )
  }
}
