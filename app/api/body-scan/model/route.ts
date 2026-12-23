import { z } from "zod"
import { requireUser } from "@/lib/server/security/firebase"
import { failure, readBody } from "@/lib/server/security/http"
import { imageBodyLimit, imageSource, validateImage } from "@/lib/server/security/images"
import { createdTask, modelProvider, poll } from "@/lib/server/security/models"
import { reserve } from "@/lib/server/security/usage"

const schema = z.object({
  imageUrl: imageSource,
  renderImageUrl: imageSource.optional(),
  maskUrl: imageSource.optional(),
  exportMeshes: z.boolean().optional(),
  include3dKeypoints: z.boolean().optional(),
}).strict()

export async function POST(request: Request) {
  try {
    const provider = modelProvider("fal")
    const uid = await requireUser(request, provider.isConfigured())
    const body = await readBody(request, schema, 3 * imageBodyLimit)
    await validateImage(body.imageUrl)
    if (body.renderImageUrl) await validateImage(body.renderImageUrl)
    if (body.maskUrl) await validateImage(body.maskUrl)

    await reserve(uid, "fal")
    const task = await provider.createTask({
      imageUrl: body.renderImageUrl ?? body.imageUrl,
      maskUrl: body.maskUrl,
      exportMeshes: body.exportMeshes,
      include3dKeypoints: body.include3dKeypoints,
    })
    return await createdTask(uid, provider.provider, task)
  } catch (error) {
    return failure(error)
  }
}

export function GET(request: Request) {
  return poll(request, "fal")
}
