export async function requestFaceBakedBodyModel(params: {
  modelUrl: string
  faceImageDataUrl: string
}) {
  const response = await fetch("/api/body-scan/model/face-texture", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(params),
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
