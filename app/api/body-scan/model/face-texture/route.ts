import { NextResponse } from "next/server"
import { bakeFaceTexturedBodyModel } from "@/lib/server/body-model-face-bake"

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      modelUrl?: string
      faceImageDataUrl?: string
      faceImagePrewarped?: boolean
      modelMetadata?: unknown
    }

    if (!body.modelUrl) {
      return NextResponse.json({ error: "modelUrl is required" }, { status: 400 })
    }

    if (!body.faceImageDataUrl) {
      return NextResponse.json({ error: "faceImageDataUrl is required" }, { status: 400 })
    }

    const bakedModel = await bakeFaceTexturedBodyModel({
      modelUrl: body.modelUrl,
      faceImageDataUrl: body.faceImageDataUrl,
      faceImagePrewarped: body.faceImagePrewarped,
      modelMetadata: body.modelMetadata,
    })

    return new Response(bakedModel, {
      status: 200,
      headers: {
        "Content-Type": "model/gltf-binary",
        "Content-Length": `${bakedModel.length}`,
        "Cache-Control": "no-store",
        "Content-Disposition": 'inline; filename="face-baked-body.glb"',
      },
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to bake face texture onto body model"
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
