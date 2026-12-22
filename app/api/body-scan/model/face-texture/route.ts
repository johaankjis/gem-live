import { z } from "zod"
import { bakeFaceTexturedBodyModel } from "@/lib/server/body-model-face-bake"
import { requireUser } from "@/lib/server/security/firebase"
import { ApiError, failure, readBody } from "@/lib/server/security/http"
import { imageBodyLimit, imageSource, validateImage } from "@/lib/server/security/images"
import { modelProvider, ownedTask, taskIdSchema } from "@/lib/server/security/models"

const schema = z.object({
  taskId: taskIdSchema,
  faceImageDataUrl: imageSource,
  faceImagePrewarped: z.boolean().optional(),
}).strict()

export async function POST(request: Request) {
  try {
    const provider = modelProvider("fal")
    const uid = await requireUser(request, provider.isConfigured())
    const body = await readBody(request, schema, imageBodyLimit)
    await validateImage(body.faceImageDataUrl)
    const task = await ownedTask(uid, provider, body.taskId, "bake")
    if (task.status !== "ready" || !task.modelUrl) throw new ApiError(502)

    // Initial origin check. The shared downloader must also constrain redirects and bytes.
    const model = URL.parse(task.modelUrl)
    if (!model || model.protocol !== "https:" || model.port || model.username || model.password ||
        !(model.hostname === "fal.media" || model.hostname.endsWith(".fal.media"))) {
      throw new ApiError(502)
    }
    const bakedModel = await bakeFaceTexturedBodyModel({
      modelUrl: model.href,
      faceImageDataUrl: body.faceImageDataUrl,
      faceImagePrewarped: body.faceImagePrewarped,
      modelMetadata: task.metadata,
    })

    return new Response(bakedModel, {
      headers: {
        "Content-Type": "model/gltf-binary",
        "Content-Length": String(bakedModel.length),
        "Cache-Control": "private, no-store",
        "Content-Disposition": 'inline; filename="face-baked-body.glb"',
      },
    })
  } catch (error) {
    return failure(error)
  }
}
