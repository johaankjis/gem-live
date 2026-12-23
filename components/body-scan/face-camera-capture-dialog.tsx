"use client"

import { useEffect, useRef, useState } from "react"
import { AlertCircle, Camera, Loader2, RotateCcw } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"

export type FaceCameraCaptureValue = {
  dataUrl: string
  fileName: string
}

function stopMediaStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop())
}

function getCameraErrorMessage(error: unknown) {
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError") {
      return "Camera permission was denied. Allow camera access to capture your face."
    }

    if (error.name === "NotFoundError") {
      return "No front camera was found on this device."
    }

    if (error.name === "NotReadableError") {
      return "The camera is already in use by another app."
    }
  }

  return error instanceof Error ? error.message : "Could not access the camera."
}

function capturePortraitDataUrl(video: HTMLVideoElement, canvas: HTMLCanvasElement) {
  const sourceWidth = video.videoWidth || 720
  const sourceHeight = video.videoHeight || 960
  const targetAspect = 4 / 5

  let cropWidth = sourceWidth
  let cropHeight = sourceHeight
  let offsetX = 0
  let offsetY = 0

  if (sourceWidth / sourceHeight > targetAspect) {
    cropWidth = sourceHeight * targetAspect
    offsetX = (sourceWidth - cropWidth) / 2
  } else {
    cropHeight = sourceWidth / targetAspect
    offsetY = Math.max(0, (sourceHeight - cropHeight) / 2)
  }

  canvas.width = 960
  canvas.height = 1200

  const context = canvas.getContext("2d")
  if (!context) {
    throw new Error("Could not capture the current camera frame.")
  }

  context.drawImage(video, offsetX, offsetY, cropWidth, cropHeight, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL("image/jpeg", 0.92)
}

export function FaceCameraCaptureDialog({
  open,
  onOpenChange,
  onCapture,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCapture: (capture: FaceCameraCaptureValue) => void
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [isStartingCamera, setIsStartingCamera] = useState(false)
  const [isCapturing, setIsCapturing] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null)

  useEffect(() => {
    if (!open) {
      stopMediaStream(streamRef.current)
      streamRef.current = null
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Closing the dialog stops the stream and clears the same capture session.
      setPreviewDataUrl(null)
      setErrorMessage(null)
      setIsStartingCamera(false)
      setIsCapturing(false)
      return
    }

    if (previewDataUrl) {
      stopMediaStream(streamRef.current)
      streamRef.current = null
      setIsStartingCamera(false)
      return
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorMessage("This browser does not support direct camera capture.")
      return
    }

    let cancelled = false

    void (async () => {
      try {
        setErrorMessage(null)
        setIsStartingCamera(true)

        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: "user",
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
          audio: false,
        })

        if (cancelled) {
          stopMediaStream(stream)
          return
        }

        streamRef.current = stream
        const video = videoRef.current
        if (video) {
          video.srcObject = stream
          await video.play().catch(() => undefined)
        }
      } catch (error) {
        if (cancelled) return
        setErrorMessage(getCameraErrorMessage(error))
      } finally {
        if (!cancelled) {
          setIsStartingCamera(false)
        }
      }
    })()

    return () => {
      cancelled = true
      stopMediaStream(streamRef.current)
      streamRef.current = null
    }
  }, [open, previewDataUrl])

  const handleCapturePreview = () => {
    const video = videoRef.current
    if (!video || video.readyState < 2) {
      setErrorMessage("Wait for the camera preview before capturing.")
      return
    }

    try {
      setIsCapturing(true)
      const canvas = canvasRef.current ?? document.createElement("canvas")
      canvasRef.current = canvas
      const dataUrl = capturePortraitDataUrl(video, canvas)
      setPreviewDataUrl(dataUrl)
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not capture the current frame.")
    } finally {
      setIsCapturing(false)
    }
  }

  const handleUseCapture = () => {
    if (!previewDataUrl) return

    onCapture({
      dataUrl: previewDataUrl,
      fileName: `face-camera-capture-${Date.now()}.jpg`,
    })
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col overflow-hidden p-0 sm:max-w-xl">
        <div className="shrink-0 border-b px-6 py-4">
          <DialogHeader className="text-left">
            <DialogTitle>Capture Face</DialogTitle>
            <DialogDescription>
              Use the front camera for a centered, verification-style face shot before baking it onto the avatar GLB.
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
          <div className="mx-auto w-full max-w-[280px] overflow-hidden rounded-3xl border bg-black sm:max-w-[320px]">
            {previewDataUrl ? (
              <div className="relative aspect-[4/5]">
                <img src={previewDataUrl} alt="Captured face preview" className="h-full w-full object-cover" />
              </div>
            ) : (
              <div className="relative aspect-[4/5] bg-black">
                <video ref={videoRef} autoPlay muted playsInline className="h-full w-full object-cover" />
                <div className="pointer-events-none absolute inset-0">
                  <div className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/55 to-transparent" />
                  <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/60 to-transparent" />
                  <div className="absolute left-1/2 top-1/2 h-[62%] w-[56%] -translate-x-1/2 -translate-y-1/2 rounded-[999px] border-2 border-white/85 shadow-[0_0_0_9999px_rgba(0,0,0,0.28)]" />
                  <div className="absolute inset-x-0 bottom-5 px-5 text-center text-xs font-medium text-white/88">
                    Center your face, keep a neutral expression, and look straight at the camera.
                  </div>
                </div>

                {isStartingCamera ? (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/40">
                    <div className="flex items-center gap-2 rounded-full bg-black/65 px-4 py-2 text-sm text-white">
                      <Loader2 className="size-4 animate-spin" />
                      <span>Starting camera...</span>
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </div>

          {errorMessage ? (
            <Alert variant="destructive">
              <AlertCircle />
              <AlertTitle>Camera unavailable</AlertTitle>
              <AlertDescription>{errorMessage}</AlertDescription>
            </Alert>
          ) : null}

          <div className="rounded-2xl bg-secondary/35 px-4 py-3 text-sm text-muted-foreground">
            A live camera shot usually gives the face bake cleaner skin and pose alignment than a cropped passport photo.
          </div>
        </div>

        <DialogFooter className="shrink-0 border-t px-6 py-4">
          {previewDataUrl ? (
            <>
              <Button type="button" variant="outline" className="gap-1.5" onClick={() => setPreviewDataUrl(null)}>
                <RotateCcw className="size-3.5" />
                Retake
              </Button>
              <Button type="button" className="gap-1.5" onClick={handleUseCapture}>
                <Camera className="size-3.5" />
                Use This Capture
              </Button>
            </>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                className="gap-1.5"
                onClick={handleCapturePreview}
                disabled={isStartingCamera || isCapturing || Boolean(errorMessage)}
              >
                {isCapturing ? <Loader2 className="size-3.5 animate-spin" /> : <Camera className="size-3.5" />}
                Capture Face
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
