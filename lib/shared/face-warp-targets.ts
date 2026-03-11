export type Point = {
  x: number
  y: number
}

export type Triangle = [number, number, number]

export type FaceWarpTargetAnchors = {
  leftEye: Point
  rightEye: Point
  nose: Point
  leftEar?: Point
  rightEar?: Point
  mouthLeft?: Point
  mouthRight?: Point
  chin?: Point
  jawLeft?: Point
  jawRight?: Point
}

type ResolvedFaceWarpTargetAnchors = {
  forehead: Point
  leftEye: Point
  rightEye: Point
  nose: Point
  leftEar: Point
  rightEar: Point
  mouthLeft: Point
  mouthRight: Point
  chin: Point
  jawLeft: Point
  jawRight: Point
}

export type FaceWarpPointSet = {
  sourcePoints: Point[]
  destinationPoints: Point[]
  normalizeY: (value: number) => number
  sourceBounds: {
    left: number
    right: number
    top: number
    bottom: number
  }
}

export const FACE_WARP_OUTPUT_SIZE = 1024

export const FACE_WARP_TRIANGLES: Triangle[] = [
  [0, 4, 5],
  [0, 5, 3],
  [4, 1, 6],
  [4, 6, 5],
  [3, 5, 11],
  [1, 12, 6],
  [5, 6, 7],
  [5, 11, 7],
  [6, 7, 12],
  [11, 7, 8],
  [8, 7, 9],
  [7, 9, 12],
  [3, 11, 10],
  [11, 8, 10],
  [8, 9, 10],
  [9, 12, 10],
  [1, 12, 2],
  [12, 10, 2],
]

const CANONICAL_FACE_TARGETS: ResolvedFaceWarpTargetAnchors = {
  forehead: { x: 0, y: -0.98 },
  leftEye: { x: -0.5, y: 0 },
  rightEye: { x: 0.5, y: 0 },
  nose: { x: 0, y: 0.67 },
  leftEar: { x: -1.22, y: -0.05 },
  rightEar: { x: 1.22, y: -0.05 },
  mouthLeft: { x: -0.32, y: 1.29 },
  mouthRight: { x: 0.32, y: 1.29 },
  chin: { x: 0, y: 2.13 },
  jawLeft: { x: -0.85, y: 1.74 },
  jawRight: { x: 0.85, y: 1.74 },
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

function pointFromUnknown(value: unknown) {
  const tuple =
    Array.isArray(value) && value.length >= 2
      ? { x: value[0], y: value[1] }
      : value && typeof value === "object"
        ? {
            x: (value as { x?: unknown }).x,
            y: (value as { y?: unknown }).y,
          }
        : undefined

  if (!tuple) return undefined

  const x = tuple.x
  const y = tuple.y
  if (typeof x !== "number" || !Number.isFinite(x)) return undefined
  if (typeof y !== "number" || !Number.isFinite(y)) return undefined
  return { x, y }
}

function pointFromNamedValue(named: Record<string, unknown>, aliases: string[]) {
  for (const alias of aliases) {
    const point = pointFromUnknown(named[alias])
    if (point) {
      return point
    }
  }

  return undefined
}

function getPrimaryMetadataPerson(metadata: unknown) {
  if (!metadata || typeof metadata !== "object") return undefined

  const people = (metadata as { people?: unknown }).people
  if (Array.isArray(people) && people[0] && typeof people[0] === "object") {
    return people[0] as Record<string, unknown>
  }

  return undefined
}

function getNamedModelFaceAnchors(person: Record<string, unknown>) {
  const named =
    (person.keypointsByName as Record<string, unknown> | undefined) ??
    (person.keypoints_3d_by_name as Record<string, unknown> | undefined) ??
    (person.keypoints_2d_by_name as Record<string, unknown> | undefined)

  if (!named || typeof named !== "object") return undefined

  const leftEye = pointFromNamedValue(named, ["left_eye", "leftEye"])
  const rightEye = pointFromNamedValue(named, ["right_eye", "rightEye"])
  const nose = pointFromNamedValue(named, ["nose", "nose_tip", "noseTip"])
  const leftEar = pointFromNamedValue(named, ["left_ear", "leftEar"])
  const rightEar = pointFromNamedValue(named, ["right_ear", "rightEar"])
  const mouthLeft = pointFromNamedValue(named, [
    "mouth_left",
    "mouthLeft",
    "left_mouth",
    "leftMouth",
    "left_mouth_corner",
    "leftMouthCorner",
    "mouth_left_corner",
    "mouthLeftCorner",
    "lip_left",
    "lipLeft",
    "left_lip",
    "leftLip",
  ])
  const mouthRight = pointFromNamedValue(named, [
    "mouth_right",
    "mouthRight",
    "right_mouth",
    "rightMouth",
    "right_mouth_corner",
    "rightMouthCorner",
    "mouth_right_corner",
    "mouthRightCorner",
    "lip_right",
    "lipRight",
    "right_lip",
    "rightLip",
  ])
  const chin = pointFromNamedValue(named, ["chin", "chin_tip", "chinTip", "jaw_center", "jawCenter", "menton"])
  const jawLeft = pointFromNamedValue(named, ["jaw_left", "jawLeft", "left_jaw", "leftJaw", "left_jawline", "leftJawline"])
  const jawRight = pointFromNamedValue(named, ["jaw_right", "jawRight", "right_jaw", "rightJaw", "right_jawline", "rightJawline"])

  if (!leftEye || !rightEye || !nose) return undefined
  return { leftEye, rightEye, nose, leftEar, rightEar, mouthLeft, mouthRight, chin, jawLeft, jawRight }
}

function getIndexedModelFaceAnchors(person: Record<string, unknown>) {
  const keypoints3d = Array.isArray(person.keypoints_3d) ? person.keypoints_3d : undefined
  const keypoints2d = Array.isArray(person.keypoints_2d) ? person.keypoints_2d : undefined

  const pick = (index: number) => pointFromUnknown(keypoints3d?.[index]) ?? pointFromUnknown(keypoints2d?.[index])

  const nose = pick(0)
  const leftEye = pick(1)
  const rightEye = pick(2)
  const leftEar = pick(3)
  const rightEar = pick(4)

  if (!leftEye || !rightEye || !nose) return undefined
  return { leftEye, rightEye, nose, leftEar, rightEar }
}

export function extractModelFaceWarpTargets(metadata?: unknown): FaceWarpTargetAnchors | undefined {
  const person = getPrimaryMetadataPerson(metadata)
  if (!person) return undefined

  return getNamedModelFaceAnchors(person) ?? getIndexedModelFaceAnchors(person)
}

function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y)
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

function applyAffineTransform(point: Point, transform: { a: number; b: number; c: number; d: number; e: number; f: number }) {
  return {
    x: transform.a * point.x + transform.c * point.y + transform.e,
    y: transform.b * point.x + transform.d * point.y + transform.f,
  }
}

function resolveModelFaceWarpTargets(targets: FaceWarpTargetAnchors) {
  const meanEyeY = (targets.leftEye.y + targets.rightEye.y) / 2
  const usesImageYAxis = targets.nose.y > meanEyeY
  const normalizeY = (value: number) => (usesImageYAxis ? value : -value)

  const normalizedTargets: FaceWarpTargetAnchors = {
    leftEye: { x: targets.leftEye.x, y: normalizeY(targets.leftEye.y) },
    rightEye: { x: targets.rightEye.x, y: normalizeY(targets.rightEye.y) },
    nose: { x: targets.nose.x, y: normalizeY(targets.nose.y) },
    leftEar: targets.leftEar ? { x: targets.leftEar.x, y: normalizeY(targets.leftEar.y) } : undefined,
    rightEar: targets.rightEar ? { x: targets.rightEar.x, y: normalizeY(targets.rightEar.y) } : undefined,
    mouthLeft: targets.mouthLeft ? { x: targets.mouthLeft.x, y: normalizeY(targets.mouthLeft.y) } : undefined,
    mouthRight: targets.mouthRight ? { x: targets.mouthRight.x, y: normalizeY(targets.mouthRight.y) } : undefined,
    chin: targets.chin ? { x: targets.chin.x, y: normalizeY(targets.chin.y) } : undefined,
    jawLeft: targets.jawLeft ? { x: targets.jawLeft.x, y: normalizeY(targets.jawLeft.y) } : undefined,
    jawRight: targets.jawRight ? { x: targets.jawRight.x, y: normalizeY(targets.jawRight.y) } : undefined,
  }

  const canonicalTransform = getAffineTransform(
    [CANONICAL_FACE_TARGETS.leftEye, CANONICAL_FACE_TARGETS.rightEye, CANONICAL_FACE_TARGETS.nose],
    [normalizedTargets.leftEye, normalizedTargets.rightEye, normalizedTargets.nose]
  )

  const eyeCenter = {
    x: (normalizedTargets.leftEye.x + normalizedTargets.rightEye.x) / 2,
    y: (normalizedTargets.leftEye.y + normalizedTargets.rightEye.y) / 2,
  }
  const eyeSpan = Math.max(distance(normalizedTargets.leftEye, normalizedTargets.rightEye), 1e-4)
  const projectCanonical = (point: Point) =>
    canonicalTransform ? applyAffineTransform(point, canonicalTransform) : point

  return {
    normalizeY,
    resolvedTargets: {
      forehead: projectCanonical(CANONICAL_FACE_TARGETS.forehead),
      leftEye: normalizedTargets.leftEye,
      rightEye: normalizedTargets.rightEye,
      nose: normalizedTargets.nose,
      leftEar:
        normalizedTargets.leftEar ??
        projectCanonical(CANONICAL_FACE_TARGETS.leftEar) ?? {
          x: normalizedTargets.leftEye.x - eyeSpan * 0.72,
          y: eyeCenter.y - eyeSpan * 0.05,
        },
      rightEar:
        normalizedTargets.rightEar ??
        projectCanonical(CANONICAL_FACE_TARGETS.rightEar) ?? {
          x: normalizedTargets.rightEye.x + eyeSpan * 0.72,
          y: eyeCenter.y - eyeSpan * 0.05,
        },
      mouthLeft:
        normalizedTargets.mouthLeft ??
        projectCanonical(CANONICAL_FACE_TARGETS.mouthLeft) ?? {
          x: normalizedTargets.nose.x - eyeSpan * 0.32,
          y: normalizedTargets.nose.y + eyeSpan * 0.62,
        },
      mouthRight:
        normalizedTargets.mouthRight ??
        projectCanonical(CANONICAL_FACE_TARGETS.mouthRight) ?? {
          x: normalizedTargets.nose.x + eyeSpan * 0.32,
          y: normalizedTargets.nose.y + eyeSpan * 0.62,
        },
      chin:
        normalizedTargets.chin ??
        projectCanonical(CANONICAL_FACE_TARGETS.chin) ?? {
          x: normalizedTargets.nose.x,
          y: normalizedTargets.nose.y + eyeSpan * 1.46,
        },
      jawLeft:
        normalizedTargets.jawLeft ??
        projectCanonical(CANONICAL_FACE_TARGETS.jawLeft) ?? {
          x: normalizedTargets.leftEye.x - eyeSpan * 0.35,
          y: normalizedTargets.nose.y + eyeSpan * 1.02,
        },
      jawRight:
        normalizedTargets.jawRight ??
        projectCanonical(CANONICAL_FACE_TARGETS.jawRight) ?? {
          x: normalizedTargets.rightEye.x + eyeSpan * 0.35,
          y: normalizedTargets.nose.y + eyeSpan * 1.02,
        },
    },
  }
}

export function buildFaceWarpPointSet(targets: FaceWarpTargetAnchors): FaceWarpPointSet {
  const { normalizeY, resolvedTargets } = resolveModelFaceWarpTargets(targets)
  const eyeSpan = Math.max(distance(resolvedTargets.leftEye, resolvedTargets.rightEye), 1e-4)

  const left = Math.min(resolvedTargets.leftEar.x, resolvedTargets.jawLeft.x, resolvedTargets.leftEye.x) - eyeSpan * 0.16
  const right = Math.max(resolvedTargets.rightEar.x, resolvedTargets.jawRight.x, resolvedTargets.rightEye.x) + eyeSpan * 0.16
  const top =
    Math.min(resolvedTargets.forehead.y, resolvedTargets.leftEar.y, resolvedTargets.rightEar.y, resolvedTargets.leftEye.y, resolvedTargets.rightEye.y) -
    eyeSpan * 0.16
  const bottom =
    Math.max(resolvedTargets.chin.y, resolvedTargets.jawLeft.y, resolvedTargets.jawRight.y) +
    eyeSpan * 0.16
  const width = Math.max(right - left, eyeSpan * 2.2)
  const height = Math.max(bottom - top, eyeSpan * 3)
  const padX = FACE_WARP_OUTPUT_SIZE * 0.086
  const padY = FACE_WARP_OUTPUT_SIZE * 0.086
  const usableWidth = FACE_WARP_OUTPUT_SIZE - padX * 2
  const usableHeight = FACE_WARP_OUTPUT_SIZE - padY * 2

  const toDestination = (point: Point) => ({
    x: padX + clamp((point.x - left) / width, 0, 1) * usableWidth,
    y: padY + clamp((point.y - top) / height, 0, 1) * usableHeight,
  })

  const sourcePoints = [
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
    resolvedTargets.forehead,
    resolvedTargets.leftEye,
    resolvedTargets.rightEye,
    resolvedTargets.nose,
    resolvedTargets.mouthLeft,
    resolvedTargets.mouthRight,
    resolvedTargets.chin,
    resolvedTargets.jawLeft,
    resolvedTargets.jawRight,
  ]

  return {
    sourcePoints,
    destinationPoints: sourcePoints.map(toDestination),
    normalizeY,
    sourceBounds: {
      left,
      right,
      top,
      bottom,
    },
  }
}

export const DEFAULT_FACE_WARP_DESTINATION_POINTS = buildFaceWarpPointSet(CANONICAL_FACE_TARGETS).destinationPoints
