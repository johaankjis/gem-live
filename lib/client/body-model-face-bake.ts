import { authenticatedFetch, parseProviderApiError } from "@/lib/client/api-auth"
import { prepareFaceImageForBake } from "@/lib/client/face-landmark-warp"

export type FaceBakeRequestOptions = {
  fetchImpl?: typeof fetch
  getToken?: () => Promise<string | null>
  prepareFace?: typeof prepareFaceImageForBake
}

export async function requestFaceBakedBodyModel(
  params: {
    taskId: string
    faceImageDataUrl: string
    modelMetadata?: unknown
  },
  options?: FaceBakeRequestOptions
) {
  const taskId = params.taskId.trim()
  if (!taskId) {
    throw new Error("A body scan taskId is required to bake the face texture.")
  }

  const prepareFace = options?.prepareFace ?? prepareFaceImageForBake
  const preparedFace = await prepareFace(params.faceImageDataUrl, {
    modelMetadata: params.modelMetadata,
  })

  const response = await authenticatedFetch(
    "/api/body-scan/model/face-texture",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        taskId,
        faceImageDataUrl: preparedFace.dataUrl,
        faceImagePrewarped: preparedFace.prewarped,
      }),
    },
    {
      fetchImpl: options?.fetchImpl,
      getToken: options?.getToken,
    }
  )

  if (!response.ok) {
    throw await parseProviderApiError(
      response,
      "Failed to bake face texture onto the body model.",
      {
        feature: "face texture baking",
        resource: "face-bake",
      }
    )
  }

  return response.blob()
}

