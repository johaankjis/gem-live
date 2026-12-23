import { authenticatedFetch, parseProviderApiError, readJsonSafe } from "@/lib/client/api-auth"
import type { ClothingModel3d } from "@/lib/data"

type Provider = "tripo" | "fal"
type TaskStatus = "queued" | "processing" | "ready" | "failed"
type TaskAssets = Pick<ClothingModel3d, "modelUrl" | "thumbnailUrl" | "previewUrl">

type TaskResult<P extends Provider> = TaskAssets & {
  provider: P
  taskId: string
  status: TaskStatus
  error?: string
  metadata?: unknown
  extraAssetUrls?: string[]
}

export type BodyScanTask = Omit<TaskResult<"fal">, "provider" | "status"> & {
  provider?: "fal"
  status: TaskStatus | "idle"
}

export async function fetchModelTask<P extends Provider>(
  provider: P,
  taskId: string,
  signal?: AbortSignal
): Promise<TaskResult<P>> {
  const endpoint = provider === "tripo" ? "/api/wardrobe/model" : "/api/body-scan/model"
  const message = "Could not refresh the 3D model status."
  const response = await authenticatedFetch(`${endpoint}?taskId=${encodeURIComponent(taskId)}`, {
    cache: "no-store",
    signal,
  })
  if (!response.ok) {
    throw await parseProviderApiError(response, message, {
      feature: provider === "tripo" ? "3D garment generation" : "3D body scan",
      resource: "task",
    })
  }

  const result = await readJsonSafe<TaskResult<P>>(response)
  if (
    result?.provider !== provider ||
    result.taskId !== taskId ||
    !["queued", "processing", "ready", "failed"].includes(result.status) ||
    (result.status === "ready" && (typeof result.modelUrl !== "string" || !result.modelUrl))
  ) {
    throw new Error(message)
  }
  return result
}

function refreshedAssets(current: TaskAssets, result: TaskAssets): TaskAssets {
  return {
    modelUrl: result.modelUrl ?? current.modelUrl,
    thumbnailUrl: result.thumbnailUrl ?? current.thumbnailUrl,
    previewUrl: result.previewUrl ?? current.previewUrl,
  }
}

export function mergeGarmentModelTask(
  current: ClothingModel3d | undefined,
  taskId: string,
  result: TaskAssets & Pick<ClothingModel3d, "status" | "error">
): ClothingModel3d | undefined {
  if (current?.taskId !== taskId) return current
  if (current.status === "ready" && current.modelUrl && result.status !== "ready") {
    return { ...current, error: result.error }
  }

  return {
    ...current,
    ...refreshedAssets(current, result),
    status: result.status,
    error: result.error,
    completedAt: result.status === "ready"
      ? current.completedAt ?? new Date().toISOString()
      : current.completedAt,
  }
}

export function mergeBodyScanTask(
  current: BodyScanTask | null,
  taskId: string,
  result: TaskAssets & Pick<BodyScanTask, "provider" | "status" | "error" | "metadata" | "extraAssetUrls">
): BodyScanTask | null {
  if (current?.taskId !== taskId) return current
  if (current.status === "ready" && current.modelUrl && result.status !== "ready") {
    return { ...current, error: result.error }
  }

  return {
    ...current,
    ...refreshedAssets(current, result),
    status: result.status,
    provider: result.provider ?? current.provider,
    metadata: result.metadata ?? current.metadata,
    extraAssetUrls: result.extraAssetUrls ?? current.extraAssetUrls,
    error: result.error,
  }
}
