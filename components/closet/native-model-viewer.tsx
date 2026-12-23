"use client"

import React from "react"
import { AlertCircle, Loader2, Move3d } from "lucide-react"

type Point = {
  x: number
  y: number
}

type DetectorLandmark = {
  type?: string
  location?: Point
  locations?: Point[]
}

type DetectorFace = {
  boundingBox?: {
    x: number
    y: number
    width: number
    height: number
  }
  landmarks?: DetectorLandmark[]
}

type FaceDetectorInstance = {
  detect(input: ImageBitmapSource | HTMLImageElement): Promise<DetectorFace[]>
}

type FaceDetectorConstructor = new (options?: {
  fastMode?: boolean
  maxDetectedFaces?: number
}) => FaceDetectorInstance

type RuntimeTextureSampler = {
  setRotation(rotation: number | null): void
  setScale(scale: { x: number; y: number } | null): void
  setOffset(offset: { x: number; y: number } | null): void
}

type RuntimeTexture = {
  sampler: RuntimeTextureSampler
}

type RuntimeTextureInfo = {
  texture: RuntimeTexture | null
  setTexture(texture: RuntimeTexture | null): void
}

type RuntimePbrMetallicRoughness = {
  baseColorTexture: RuntimeTextureInfo
  setBaseColorFactor(rgba: [number, number, number, number] | string): void
}

type RuntimeMaterial = {
  name: string
  index: number
  pbrMetallicRoughness: RuntimePbrMetallicRoughness
  ensureLoaded(): Promise<void>
  setAlphaMode(mode: "OPAQUE" | "MASK" | "BLEND"): void
}

type RuntimeModel = {
  materials: RuntimeMaterial[]
  getMaterialByName(name: string): RuntimeMaterial | null
}

type RuntimeModelViewerElement = HTMLElement & {
  loaded: boolean
  model?: RuntimeModel
  createTexture(uri: string, type?: string): Promise<RuntimeTexture | null>
  materialFromPoint(pixelX: number, pixelY: number): RuntimeMaterial | null
}

function proxiedAssetUrl(url?: string) {
  if (!url) return undefined
  // Local, blob and data assets render directly; cross-origin assets go
  // through the same-origin proxy, which applies the server-side
  // approved-host policy. Any other scheme is never handed to the viewer.
  if (url.startsWith("/") && !url.startsWith("//")) return url
  if (url.startsWith("data:") || url.startsWith("blob:")) return url
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined
  } catch {
    return undefined
  }
  return `/api/wardrobe/model/asset?url=${encodeURIComponent(url)}`
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

function dedupeMaterials(materials: Array<RuntimeMaterial | null>) {
  const unique = new Map<number, RuntimeMaterial>()

  for (const material of materials) {
    if (!material) continue
    unique.set(material.index, material)
  }

  return [...unique.values()]
}

function materialNameScore(name: string) {
  const normalized = name.trim().toLowerCase()
  if (!normalized) return 0
  if (normalized.includes("face")) return 5
  if (normalized.includes("head")) return 4
  return 0
}

function pickFaceMaterial(viewer: RuntimeModelViewerElement) {
  const model = viewer.model
  if (!model) return null

  const namedCandidates = model.materials
    .map((material) => ({
      material,
      score: materialNameScore(material.name),
    }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)

  if (namedCandidates[0]) {
    return namedCandidates[0].material
  }

  const bounds = viewer.getBoundingClientRect()
  const headSamples = dedupeMaterials([
    viewer.materialFromPoint(bounds.width * 0.5, bounds.height * 0.12),
    viewer.materialFromPoint(bounds.width * 0.47, bounds.height * 0.15),
    viewer.materialFromPoint(bounds.width * 0.53, bounds.height * 0.15),
    viewer.materialFromPoint(bounds.width * 0.5, bounds.height * 0.18),
  ])
  const torsoSamples = dedupeMaterials([
    viewer.materialFromPoint(bounds.width * 0.5, bounds.height * 0.32),
    viewer.materialFromPoint(bounds.width * 0.44, bounds.height * 0.36),
    viewer.materialFromPoint(bounds.width * 0.56, bounds.height * 0.36),
  ])

  const torsoIndexes = new Set(torsoSamples.map((material) => material.index))
  const distinctHeadMaterial = headSamples.find((material) => !torsoIndexes.has(material.index))

  return distinctHeadMaterial ?? null
}

function getLargestFace(faces: DetectorFace[]) {
  return [...faces].sort((a, b) => {
    const areaA = (a.boundingBox?.width ?? 0) * (a.boundingBox?.height ?? 0)
    const areaB = (b.boundingBox?.width ?? 0) * (b.boundingBox?.height ?? 0)
    return areaB - areaA
  })[0]
}

function getLandmarkPoint(face: DetectorFace, names: string[]) {
  for (const landmark of face.landmarks ?? []) {
    if (!landmark.type || !names.includes(landmark.type)) continue
    if (landmark.location) return landmark.location
    if (landmark.locations?.[0]) return landmark.locations[0]
  }

  return undefined
}

async function loadImageElement(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.crossOrigin = "anonymous"
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error("Failed to load face image"))
    image.src = src
  })
}

async function extractFaceOnlyImage(src: string) {
  const image = await loadImageElement(src)
  const outputSize = 1024
  const fallbackBounds = {
    x: image.width * 0.14,
    y: image.height * 0.02,
    width: image.width * 0.72,
    height: image.height * 0.86,
  }

  let faceBounds = fallbackBounds
  let rotation = 0

  if (typeof window !== "undefined") {
    const FaceDetectorApi = (window as Window & { FaceDetector?: FaceDetectorConstructor }).FaceDetector

    if (FaceDetectorApi) {
      try {
        const detector = new FaceDetectorApi({
          fastMode: true,
          maxDetectedFaces: 1,
        })
        const faces = await detector.detect(image)
        const face = getLargestFace(faces)

        if (face?.boundingBox) {
          const { x, y, width, height } = face.boundingBox
          faceBounds = {
            x: x - width * 0.26,
            y: y - height * 0.42,
            width: width * 1.52,
            height: height * 1.95,
          }

          const leftEye = getLandmarkPoint(face, ["leftEye"])
          const rightEye = getLandmarkPoint(face, ["rightEye"])
          if (leftEye && rightEye) {
            rotation = Math.atan2(rightEye.y - leftEye.y, rightEye.x - leftEye.x)
          }
        }
      } catch {
        // Fall back to a centered crop when browser face detection is unavailable.
      }
    }
  }

  const cropX = clamp(faceBounds.x, 0, image.width)
  const cropY = clamp(faceBounds.y, 0, image.height)
  const cropWidth = clamp(faceBounds.width, 1, image.width - cropX)
  const cropHeight = clamp(faceBounds.height, 1, image.height - cropY)

  const canvas = document.createElement("canvas")
  canvas.width = outputSize
  canvas.height = outputSize
  const context = canvas.getContext("2d")

  if (!context) {
    return src
  }

  context.clearRect(0, 0, canvas.width, canvas.height)
  context.save()
  context.translate(canvas.width / 2, canvas.height / 2)
  context.rotate(-rotation)

  const drawWidth = outputSize * 0.82
  const drawHeight = outputSize * 1.04
  context.drawImage(
    image,
    cropX,
    cropY,
    cropWidth,
    cropHeight,
    -drawWidth / 2,
    -drawHeight * 0.56,
    drawWidth,
    drawHeight
  )
  context.restore()

  context.save()
  context.globalCompositeOperation = "destination-in"
  const gradient = context.createRadialGradient(
    outputSize * 0.5,
    outputSize * 0.52,
    outputSize * 0.2,
    outputSize * 0.5,
    outputSize * 0.52,
    outputSize * 0.5
  )
  gradient.addColorStop(0, "rgba(255,255,255,1)")
  gradient.addColorStop(0.82, "rgba(255,255,255,1)")
  gradient.addColorStop(1, "rgba(255,255,255,0)")
  context.fillStyle = gradient
  context.beginPath()
  context.ellipse(
    outputSize * 0.5,
    outputSize * 0.54,
    outputSize * 0.31,
    outputSize * 0.42,
    0,
    0,
    Math.PI * 2
  )
  context.fill()
  context.restore()

  return canvas.toDataURL("image/png")
}

async function applyFaceTextureToModel(
  viewer: RuntimeModelViewerElement,
  faceTextureUri: string
) {
  const targetMaterial = pickFaceMaterial(viewer)
  if (!targetMaterial) {
    return false
  }

  await targetMaterial.ensureLoaded()

  const runtimeTexture = await viewer.createTexture(faceTextureUri, "image/png")
  if (!runtimeTexture) {
    return false
  }

  targetMaterial.setAlphaMode("BLEND")
  targetMaterial.pbrMetallicRoughness.setBaseColorFactor([1, 1, 1, 1])
  targetMaterial.pbrMetallicRoughness.baseColorTexture.setTexture(runtimeTexture)
  runtimeTexture.sampler.setRotation(0)
  runtimeTexture.sampler.setScale({ x: 1, y: 1 })
  runtimeTexture.sampler.setOffset({ x: 0, y: 0 })

  return true
}

export function NativeModelViewer({
  src,
  alt,
  poster,
  className,
  faceOverlayUrl,
  faceOverlayAlt,
}: {
  src: string
  alt: string
  poster?: string
  className?: string
  faceOverlayUrl?: string
  faceOverlayAlt?: string
}) {
  const modelViewerRef = React.useRef<RuntimeModelViewerElement | null>(null)
  const [faceRenderSrc, setFaceRenderSrc] = React.useState<string | undefined>(undefined)
  const [moduleError, setModuleError] = React.useState<string | null>(null)
  const [viewerState, setViewerState] = React.useState<{
    key: string
    status: "loading" | "ready" | "error"
    error?: string
  } | null>(null)
  const modelSrc = proxiedAssetUrl(src) ?? ""
  const posterSrc = proxiedAssetUrl(poster)
  const faceSrc = proxiedAssetUrl(faceOverlayUrl)
  const viewerKey = `${modelSrc}::${faceRenderSrc ?? "no-face"}`

  React.useEffect(() => {
    let active = true
    void import("@google/model-viewer").catch(() => {
      if (active) {
        setModuleError("3D viewer could not be initialized in this browser.")
      }
    })
    return () => {
      active = false
    }
  }, [])

  React.useEffect(() => {
    let active = true

    if (!faceSrc) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Removing the image source resets the imperative model viewer texture.
      setFaceRenderSrc(undefined)
      return () => {
        active = false
      }
    }

    void (async () => {
      try {
        const extractedFace = await extractFaceOnlyImage(faceSrc)
        if (active) {
          setFaceRenderSrc(extractedFace)
        }
      } catch {
        if (active) {
          setFaceRenderSrc(faceSrc)
        }
      }
    })()

    return () => {
      active = false
    }
  }, [faceSrc])

  React.useEffect(() => {
    const modelViewer = modelViewerRef.current
    if (!modelViewer || !modelSrc || moduleError) {
      return
    }

    let active = true

    const handleLoad = () => {
      if (!active) return
      setViewerState({ key: viewerKey, status: "ready" })
    }

    const handleError = () => {
      if (!active) return
      setViewerState({
        key: viewerKey,
        status: "error",
        error: "Unable to load 3D model.",
      })
    }

    if (modelViewer.loaded) {
      queueMicrotask(handleLoad)
    }

    modelViewer.addEventListener("load", handleLoad)
    modelViewer.addEventListener("error", handleError)

    return () => {
      active = false
      modelViewer.removeEventListener("load", handleLoad)
      modelViewer.removeEventListener("error", handleError)
    }
  }, [viewerKey, modelSrc, moduleError])

  React.useEffect(() => {
    const modelViewer = modelViewerRef.current
    if (!modelViewer || !faceRenderSrc) {
      return
    }

    let active = true

    const tryApply = async () => {
      if (!active) return

      try {
        const applied = await applyFaceTextureToModel(modelViewer, faceRenderSrc)
        if (!applied) {
          console.warn("NativeModelViewer: could not find a distinct face/head material for texturing.")
        }
      } catch (error) {
        console.warn("NativeModelViewer: failed to apply face texture.", error)
      }
    }

    const handleLoad = () => {
      void tryApply()
    }

    if (modelViewer.loaded) {
      void tryApply()
    }

    modelViewer.addEventListener("load", handleLoad)

    return () => {
      active = false
      modelViewer.removeEventListener("load", handleLoad)
    }
  }, [faceRenderSrc, modelSrc])

  const currentViewerState = viewerState?.key === viewerKey ? viewerState : null
  const effectiveStatus: "loading" | "ready" | "error" =
    !modelSrc || moduleError ? "error" : currentViewerState?.status ?? "loading"
  const effectiveError = !modelSrc
    ? "This 3D model URL cannot be loaded."
    : moduleError ?? currentViewerState?.error ?? "Unable to load 3D model."

  return (
    <div className={`relative ${className ?? ""}`} data-viewer-state={effectiveStatus}>
      {modelSrc && !moduleError && effectiveStatus !== "error"
        ? React.createElement("model-viewer", {
            key: viewerKey,
            ref: modelViewerRef,
            src: modelSrc,
            alt,
            poster: posterSrc,
            className: "h-full w-full bg-transparent",
            style: {
              width: "100%",
              height: "100%",
              backgroundColor: "transparent",
              ["--poster-color" as string]: "transparent",
            } as React.CSSProperties,
            loading: "eager",
            reveal: "auto",
            exposure: "1.05",
            "shadow-intensity": "1",
            "camera-controls": true,
            "auto-rotate": true,
            "interaction-prompt": "none",
            "touch-action": "pan-y",
          } as Record<string, unknown>)
        : null}

      {effectiveStatus === "error" ? (
        <div
          role="alert"
          className="relative flex h-full w-full flex-col items-center justify-center overflow-hidden bg-secondary/60 p-6 text-center"
        >
          {posterSrc ? (
            <img
              src={posterSrc}
              alt={alt}
              className="absolute inset-0 h-full w-full object-cover opacity-25"
            />
          ) : null}
          <div className="relative z-10 flex max-w-xs flex-col items-center gap-2 rounded-2xl border bg-background/90 px-4 py-3 shadow-sm backdrop-blur">
            <AlertCircle className="size-5 text-destructive" />
            <p className="text-sm font-medium text-foreground">3D preview unavailable</p>
            <p className="text-xs text-muted-foreground">{effectiveError}</p>
          </div>
        </div>
      ) : null}

      {effectiveStatus === "loading" ? (
        <div
          aria-live="polite"
          className="pointer-events-none absolute inset-x-3 bottom-3 flex items-center justify-between rounded-full border border-white/20 bg-black/55 px-3 py-2 text-[11px] font-medium tracking-[0.2em] text-white/90 uppercase backdrop-blur"
        >
          <span className="flex items-center gap-2">
            <Loader2 className="size-3.5 animate-spin" />
            Loading 3D model
          </span>
          <span>Please wait</span>
        </div>
      ) : null}

      {effectiveStatus === "ready" ? (
        <div className="pointer-events-none absolute inset-x-3 bottom-3 flex items-center justify-between rounded-full border border-white/20 bg-black/45 px-3 py-2 text-[11px] font-medium tracking-[0.2em] text-white/80 uppercase backdrop-blur">
          <span className="flex items-center gap-2">
            <Move3d className="size-3.5" />
            3D Render
          </span>
          <span>Drag to rotate</span>
        </div>
      ) : null}
    </div>
  )
}
