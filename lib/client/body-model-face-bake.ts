import { prepareFaceImageForBake } from "@/lib/client/face-landmark-warp"

export async function requestFaceBakedBodyModel(params: {
  modelUrl: string
  faceImageDataUrl: string
  modelMetadata?: unknown
}) {
  const preparedFace = await prepareFaceImageForBake(params.faceImageDataUrl, {
    modelMetadata: params.modelMetadata,
  })

  const response = await fetch("/api/body-scan/model/face-texture", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      modelUrl: params.modelUrl,
      faceImageDataUrl: preparedFace.dataUrl,
      faceImagePrewarped: preparedFace.prewarped,
      modelMetadata: params.modelMetadata,
    }),
  })

  if (!response.ok) {
    let errorMessage = "Failed to bake face texture onto the body model."

    try {
      const payload = (await response.json()) as { error?: string }
      if (payload.error) {
        errorMessage = payload.error
      }
    } catch {
      // Ignore JSON parsing failure and use the fallback message.
    }

    throw new Error(errorMessage)
  }

  return response.blob()
}
