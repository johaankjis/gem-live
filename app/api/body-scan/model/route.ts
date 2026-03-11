import { NextResponse } from "next/server"
import { getHumanModelProvider } from "@/lib/server/model-providers"

function isHttpUrl(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === "http:" || url.protocol === "https:"
  } catch {
    return false
  }
}

function isDataUri(value: string) {
  return /^data:[^;]+;base64,/i.test(value)
}

function isSupportedImageSource(value: string) {
  return isHttpUrl(value) || isDataUri(value)
}

export async function POST(request: Request) {
  try {
    const provider = getHumanModelProvider()
    if (!provider.isConfigured()) {
      return NextResponse.json({ error: "Human 3D provider is not configured" }, { status: 503 })
    }

    const body = (await request.json()) as {
      imageUrl?: string
      renderImageUrl?: string
      maskUrl?: string
      exportMeshes?: boolean
      include3dKeypoints?: boolean
    }

    if (!body.imageUrl) {
      return NextResponse.json({ error: "imageUrl is required" }, { status: 400 })
    }

    if (!isSupportedImageSource(body.imageUrl)) {
      return NextResponse.json(
        { error: "imageUrl must be a public http(s) URL or a base64 data URI" },
        { status: 400 }
      )
    }

    if (body.renderImageUrl && !isSupportedImageSource(body.renderImageUrl)) {
      return NextResponse.json(
        { error: "renderImageUrl must be a public http(s) URL or a base64 data URI" },
        { status: 400 }
      )
    }

    if (body.maskUrl && !isSupportedImageSource(body.maskUrl)) {
      return NextResponse.json(
        { error: "maskUrl must be a public http(s) URL or a base64 data URI" },
        { status: 400 }
      )
    }

    const generationImageUrl = body.renderImageUrl ?? body.imageUrl

    const task = await provider.createTask({
      imageUrl: generationImageUrl,
      maskUrl: body.maskUrl,
      exportMeshes: body.exportMeshes,
      include3dKeypoints: body.include3dKeypoints,
    })

    return NextResponse.json({
      provider: task.provider,
      taskId: task.taskId,
      status: task.status,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to start human 3D generation"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

export async function GET(request: Request) {
  try {
    const provider = getHumanModelProvider()
    if (!provider.isConfigured()) {
      return NextResponse.json({ error: "Human 3D provider is not configured" }, { status: 503 })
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
      metadata: task.metadata,
      extraAssetUrls: task.extraAssetUrls,
      error: task.error,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to fetch human 3D generation status"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
