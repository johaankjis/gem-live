"use client"

import {
  buildFaceWarpPointSet,
  DEFAULT_FACE_WARP_DESTINATION_POINTS,
  extractModelFaceWarpTargets,
  FACE_WARP_OUTPUT_SIZE,
  FACE_WARP_TRIANGLES,
  type Triangle,
  type Point,
} from "@/lib/shared/face-warp-targets"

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

type CanonicalWarpResult = {
  dataUrl: string
  prewarped: boolean
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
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

async function detectFace(image: HTMLImageElement) {
  const FaceDetectorApi = (window as Window & { FaceDetector?: FaceDetectorConstructor }).FaceDetector
  if (!FaceDetectorApi) return null

  const detector = new FaceDetectorApi({
    fastMode: true,
    maxDetectedFaces: 1,
  })

  const faces = await detector.detect(image)
  return getLargestFace(faces) ?? null
}

function buildSourcePoints(image: HTMLImageElement, face: DetectorFace | null) {
  const fallbackBox = {
    x: image.width * 0.19,
    y: image.height * 0.09,
    width: image.width * 0.62,
    height: image.height * 0.78,
  }

  const rawBox = face?.boundingBox
    ? {
        x: face.boundingBox.x,
        y: face.boundingBox.y,
        width: face.boundingBox.width,
        height: face.boundingBox.height,
      }
    : fallbackBox

  const expandedBox = {
    x: clamp(rawBox.x - rawBox.width * 0.26, 0, image.width),
    y: clamp(rawBox.y - rawBox.height * 0.24, 0, image.height),
    width: clamp(rawBox.width * 1.52, 1, image.width),
    height: clamp(rawBox.height * 1.58, 1, image.height),
  }

  expandedBox.width = Math.min(expandedBox.width, image.width - expandedBox.x)
  expandedBox.height = Math.min(expandedBox.height, image.height - expandedBox.y)

  const eyeDistanceFallback = rawBox.width * 0.34
  const mouthCenter =
    getLandmarkPoint(face ?? {}, ["mouth", "mouthCenter"]) ?? {
      x: rawBox.x + rawBox.width * 0.5,
      y: rawBox.y + rawBox.height * 0.78,
    }

  const leftEye =
    getLandmarkPoint(face ?? {}, ["leftEye"]) ?? {
      x: rawBox.x + rawBox.width * 0.34,
      y: rawBox.y + rawBox.height * 0.4,
    }

  const rightEye =
    getLandmarkPoint(face ?? {}, ["rightEye"]) ?? {
      x: rawBox.x + rawBox.width * 0.66,
      y: rawBox.y + rawBox.height * 0.4,
    }

  const detectedNose =
    getLandmarkPoint(face ?? {}, ["noseTip", "nose", "noseBase"]) ?? {
      x: rawBox.x + rawBox.width * 0.5,
      y: rawBox.y + rawBox.height * 0.59,
    }

  const eyeDistance = Math.max(Math.abs(rightEye.x - leftEye.x), eyeDistanceFallback, 1)
  const mouthHalfWidth = Math.max(eyeDistance * 0.34, rawBox.width * 0.13)

  const leftMouth =
    getLandmarkPoint(face ?? {}, ["mouthLeft", "leftMouth"]) ?? {
      x: mouthCenter.x - mouthHalfWidth,
      y: mouthCenter.y,
    }

  const rightMouth =
    getLandmarkPoint(face ?? {}, ["mouthRight", "rightMouth"]) ?? {
      x: mouthCenter.x + mouthHalfWidth,
      y: mouthCenter.y,
    }

  const chinPoint = {
    x: rawBox.x + rawBox.width * 0.5,
    y: rawBox.y + rawBox.height * 1.05,
  }

  const jawY = Math.max(mouthCenter.y + rawBox.height * 0.16, rawBox.y + rawBox.height * 0.84)
  const jawLeft = {
    x: rawBox.x + rawBox.width * 0.2,
    y: jawY,
  }
  const jawRight = {
    x: rawBox.x + rawBox.width * 0.8,
    y: jawY,
  }

  return [
    { x: expandedBox.x, y: expandedBox.y },
    { x: expandedBox.x + expandedBox.width, y: expandedBox.y },
    { x: expandedBox.x + expandedBox.width, y: expandedBox.y + expandedBox.height },
    { x: expandedBox.x, y: expandedBox.y + expandedBox.height },
    { x: rawBox.x + rawBox.width * 0.5, y: rawBox.y + rawBox.height * 0.08 },
    leftEye,
    rightEye,
    detectedNose,
    leftMouth,
    rightMouth,
    chinPoint,
    jawLeft,
    jawRight,
  ]
}

function invert3x3(matrix: number[]) {
  const [
    a, b, c,
    d, e, f,
    g, h, i,
  ] = matrix

  const A = e * i - f * h
  const B = -(d * i - f * g)
  const C = d * h - e * g
  const D = -(b * i - c * h)
  const E = a * i - c * g
  const F = -(a * h - b * g)
  const G = b * f - c * e
  const H = -(a * f - c * d)
  const I = a * e - b * d

  const determinant = a * A + b * B + c * C
  if (Math.abs(determinant) < 1e-8) {
    return null
  }

  return [A / determinant, D / determinant, G / determinant, B / determinant, E / determinant, H / determinant, C / determinant, F / determinant, I / determinant]
}

function multiply3x3(left: number[], right: number[]) {
  return [
    left[0] * right[0] + left[1] * right[3] + left[2] * right[6],
    left[0] * right[1] + left[1] * right[4] + left[2] * right[7],
    left[0] * right[2] + left[1] * right[5] + left[2] * right[8],
    left[3] * right[0] + left[4] * right[3] + left[5] * right[6],
    left[3] * right[1] + left[4] * right[4] + left[5] * right[7],
    left[3] * right[2] + left[4] * right[5] + left[5] * right[8],
    left[6] * right[0] + left[7] * right[3] + left[8] * right[6],
    left[6] * right[1] + left[7] * right[4] + left[8] * right[7],
    left[6] * right[2] + left[7] * right[5] + left[8] * right[8],
  ]
}

function getAffineTransform(source: Point[], destination: Point[]) {
  const sourceMatrix = [
    source[0].x, source[1].x, source[2].x,
    source[0].y, source[1].y, source[2].y,
    1, 1, 1,
  ]

  const destinationMatrix = [
    destination[0].x, destination[1].x, destination[2].x,
    destination[0].y, destination[1].y, destination[2].y,
    1, 1, 1,
  ]

  const inverseSource = invert3x3(sourceMatrix)
  if (!inverseSource) return null

  const transform = multiply3x3(destinationMatrix, inverseSource)
  return {
    a: transform[0],
    b: transform[3],
    c: transform[1],
    d: transform[4],
    e: transform[2],
    f: transform[5],
  }
}

function drawTriangleWarp(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement,
  sourcePoints: Point[],
  destinationPoints: Point[],
  triangle: Triangle
) {
  const sourceTriangle = triangle.map((index) => sourcePoints[index]) as Point[]
  const destinationTriangle = triangle.map((index) => destinationPoints[index]) as Point[]
  const transform = getAffineTransform(sourceTriangle, destinationTriangle)
  if (!transform) return

  context.save()
  context.beginPath()
  context.moveTo(destinationTriangle[0].x, destinationTriangle[0].y)
  context.lineTo(destinationTriangle[1].x, destinationTriangle[1].y)
  context.lineTo(destinationTriangle[2].x, destinationTriangle[2].y)
  context.closePath()
  context.clip()
  context.transform(transform.a, transform.b, transform.c, transform.d, transform.e, transform.f)
  context.drawImage(image, 0, 0)
  context.restore()
}

function drawSoftFaceMask(context: CanvasRenderingContext2D) {
  context.save()
  context.globalCompositeOperation = "destination-in"

  const gradient = context.createRadialGradient(
    FACE_WARP_OUTPUT_SIZE * 0.5,
    FACE_WARP_OUTPUT_SIZE * 0.54,
    FACE_WARP_OUTPUT_SIZE * 0.18,
    FACE_WARP_OUTPUT_SIZE * 0.5,
    FACE_WARP_OUTPUT_SIZE * 0.54,
    FACE_WARP_OUTPUT_SIZE * 0.52
  )
  gradient.addColorStop(0, "rgba(255,255,255,1)")
  gradient.addColorStop(0.82, "rgba(255,255,255,1)")
  gradient.addColorStop(1, "rgba(255,255,255,0)")

  context.fillStyle = gradient
  context.beginPath()
  context.ellipse(
    FACE_WARP_OUTPUT_SIZE * 0.5,
    FACE_WARP_OUTPUT_SIZE * 0.54,
    FACE_WARP_OUTPUT_SIZE * 0.34,
    FACE_WARP_OUTPUT_SIZE * 0.44,
    0,
    0,
    Math.PI * 2
  )
  context.fill()
  context.restore()
}

export async function prepareFaceImageForBake(
  faceImageDataUrl: string,
  options?: {
    modelMetadata?: unknown
  }
): Promise<CanonicalWarpResult> {
  try {
    const image = await loadImageElement(faceImageDataUrl)
    const face = await detectFace(image)
    if (!face?.boundingBox) {
      return { dataUrl: faceImageDataUrl, prewarped: false }
    }

    const sourcePoints = buildSourcePoints(image, face)
    const canvas = document.createElement("canvas")
    canvas.width = FACE_WARP_OUTPUT_SIZE
    canvas.height = FACE_WARP_OUTPUT_SIZE
    const context = canvas.getContext("2d")

    if (!context) {
      return { dataUrl: faceImageDataUrl, prewarped: false }
    }

    context.clearRect(0, 0, FACE_WARP_OUTPUT_SIZE, FACE_WARP_OUTPUT_SIZE)
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = "high"

    const modelTargets = extractModelFaceWarpTargets(options?.modelMetadata)
    const destinationPoints = modelTargets
      ? buildFaceWarpPointSet(modelTargets).destinationPoints
      : DEFAULT_FACE_WARP_DESTINATION_POINTS

    for (const triangle of FACE_WARP_TRIANGLES) {
      drawTriangleWarp(context, image, sourcePoints, destinationPoints, triangle)
    }

    drawSoftFaceMask(context)

    return {
      dataUrl: canvas.toDataURL("image/png"),
      prewarped: true,
    }
  } catch {
    return { dataUrl: faceImageDataUrl, prewarped: false }
  }
}
