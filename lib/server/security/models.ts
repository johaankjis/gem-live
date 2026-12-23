import { z } from "zod"
import { getGarmentModelProvider, getHumanModelProvider } from "@/lib/server/model-providers"
import type { GarmentModelProvider, HumanModelProvider, ModelProviderName, ModelTaskResult } from "@/lib/server/model-providers/types"
import { requireUser } from "./firebase"
import { ApiError, failure, json } from "./http"
import { bindTask, reserve } from "./usage"

export const taskIdSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/)

export function modelProvider(name: "fal"): HumanModelProvider
export function modelProvider(name: "tripo"): GarmentModelProvider
export function modelProvider(name: ModelProviderName): HumanModelProvider | GarmentModelProvider
export function modelProvider(name: ModelProviderName) {
  try {
    return name === "fal" ? getHumanModelProvider() : getGarmentModelProvider()
  } catch {
    throw new ApiError(503)
  }
}

export async function createdTask(uid: string, provider: ModelProviderName, task: ModelTaskResult) {
  if (task.provider !== provider || !taskIdSchema.safeParse(task.taskId).success) throw new ApiError(502)
  await bindTask(uid, task)
  return json({ provider, taskId: task.taskId, status: task.status })
}

export async function ownedTask(uid: string, provider: ReturnType<typeof modelProvider>, taskId: string, action: "poll" | "bake") {
  await reserve(uid, action, { provider: provider.provider, taskId })
  const task = await provider.getTask(taskId)
  if (task.provider !== provider.provider || task.taskId !== taskId) throw new ApiError(502)
  return task
}

export async function poll(request: Request, name: ModelProviderName) {
  try {
    const provider = modelProvider(name)
    const uid = await requireUser(request, provider.isConfigured())
    const query = new URL(request.url).searchParams
    const id = taskIdSchema.safeParse(query.get("taskId"))
    if (!id.success || query.size !== 1) throw new ApiError(400)
    const task = await ownedTask(uid, provider, id.data, "poll")
    const summary = { provider: name, taskId: task.taskId, status: task.status }
    if (task.status === "failed") return json({ ...summary, error: "Model generation failed" })
    return json({
      ...summary,
      modelUrl: task.modelUrl,
      thumbnailUrl: task.thumbnailUrl,
      previewUrl: task.previewUrl,
      ...(name === "fal" && { metadata: task.metadata, extraAssetUrls: task.extraAssetUrls }),
    })
  } catch (error) {
    return failure(error)
  }
}
