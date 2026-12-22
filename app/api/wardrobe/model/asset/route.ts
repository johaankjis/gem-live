import { NextResponse } from "next/server"
import { ASSET_MAX_BYTES, AssetPolicyError, fetchApprovedAsset, limitStreamBytes } from "@/lib/server/asset-policy"

export async function GET(request: Request) {
  try {
    const assetUrl = new URL(request.url).searchParams.get("url")
    if (!assetUrl) {
      return NextResponse.json({ error: "A valid https asset url is required." }, { status: 400 })
    }

    // Exact-host HTTPS policy, bounded manual redirects, size/time limits and
    // Range validation all live in the shared asset helper. No credentials or
    // other client headers are forwarded upstream.
    const upstream = await fetchApprovedAsset(assetUrl, {
      range: request.headers.get("range"),
    })

    const headers = new Headers()
    const contentType = upstream.headers.get("content-type")
    const contentLength = upstream.headers.get("content-length")
    const contentRange = upstream.headers.get("content-range")
    headers.set("Content-Type", contentType ?? "application/octet-stream")
    const encoding = upstream.headers.get("content-encoding")
    if (contentLength && (!encoding || encoding === "identity")) headers.set("Content-Length", contentLength)
    if (contentRange) headers.set("Content-Range", contentRange)
    if (upstream.status === 206) headers.set("Accept-Ranges", "bytes")
    // Never propagate upstream caching or cookies for provider assets.
    headers.set("Cache-Control", "private, no-store")
    headers.set("Content-Security-Policy", "default-src 'none'; sandbox")
    headers.set("X-Content-Type-Options", "nosniff")

    return new Response(limitStreamBytes(upstream.body, ASSET_MAX_BYTES), {
      status: upstream.status,
      headers,
    })
  } catch (error) {
    if (error instanceof AssetPolicyError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    return NextResponse.json({ error: "Failed to proxy the model asset." }, { status: 502 })
  }
}
