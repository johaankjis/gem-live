import { z } from "zod"
import { requireUser } from "@/lib/server/security/firebase"
import { failure, readBody } from "@/lib/server/security/http"
import { garmentSource } from "@/lib/server/security/images"
import { createdTask, modelProvider, poll } from "@/lib/server/security/models"
import { reserve } from "@/lib/server/security/usage"

const schema = z.object({ imageUrl: z.string().max(2048) }).strict()

export async function POST(request: Request) {
  try {
    const provider = modelProvider("tripo")
    const uid = await requireUser(request, provider.isConfigured())
    const body = await readBody(request, schema, 4096)
    const imageUrl = garmentSource(body.imageUrl, uid)
    await reserve(uid, "tripo")
    const task = await provider.createTask({ imageUrl, fileType: "jpg" })
    return await createdTask(uid, provider.provider, task)
  } catch (error) {
    return failure(error)
  }
}

export function GET(request: Request) {
  return poll(request, "tripo")
}
