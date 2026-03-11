import { NextResponse } from "next/server"
import { getGarmentModelProvider } from "@/lib/server/model-providers"

function isHttpUrl(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === "http:" || url.protocol === "https:"
  } catch {
    return false
  }
}

function inferFileType(imageUrl: string) {
  const pathname = new URL(imageUrl).pathname.toLowerCase()
  if (pathname.endsWith(".png")) return "png"
  if (pathname.endsWith(".webp")) return "webp"
  return "jpg"
}

export async function POST(request: Request) {
  try {
    const provider = getGarmentModelProvider()
    if (!provider.isConfigured()) {
      return NextResponse.json({ error: "Garment 3D provider is not configured" }, { status: 503 })
    }

    const body = (await request.json()) as { imageUrl?: string }
    if (!body.imageUrl) {
      return NextResponse.json({ error: "imageUrl is required" }, { status: 400 })
    }

    if (!isHttpUrl(body.imageUrl)) {
      return NextResponse.json(
        { error: "imageUrl must be a public http(s) URL that Tripo can fetch" },
        { status: 400 }
      )
    }

    const task = await provider.createTask({
      imageUrl: body.imageUrl,
      fileType: inferFileType(body.imageUrl),
    })

    return NextResponse.json({
      provider: task.provider,
      taskId: task.taskId,
      status: task.status,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to start 3D generation"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

export async function GET(request: Request) {
  try {
    const provider = getGarmentModelProvider()
    if (!provider.isConfigured()) {
      return NextResponse.json({ error: "Garment 3D provider is not configured" }, { status: 503 })
    }

    const { searchParams } = new URL(request.url)
    const taskId = searchParams.get("taskId")
    if (!taskId) {
      return NextResponse.json({ error: "taskId is required" }, { status: 400 })
    }

    const task = await provider.getTask(taskId)

    return NextResponse.json({
      provider: task.provider,
      taskId: task.taskId,
      status: task.status,
      modelUrl: task.modelUrl,
      thumbnailUrl: task.thumbnailUrl,
      previewUrl: task.previewUrl,
      error: task.error,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to fetch 3D generation status"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
