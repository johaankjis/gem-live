import sharp from "sharp"
import { parseDataUrl } from "@/lib/server/gemini"
import {
  buildFaceWarpPointSet,
  extractModelFaceWarpTargets,
  FACE_WARP_OUTPUT_SIZE,
  FACE_WARP_TRIANGLES,
  type Point,
} from "@/lib/shared/face-warp-targets"

type GlbChunk = {
  length: number
  type: number
  data: Buffer
}

type GlbJson = {
  asset?: Record<string, unknown>
  accessors?: Array<Record<string, unknown>>
  bufferViews?: Array<Record<string, unknown>>
  buffers?: Array<Record<string, unknown>>
  extensionsUsed?: string[]
  images?: Array<Record<string, unknown>>
  materials?: Array<Record<string, unknown>>
  meshes?: Array<{
    primitives?: Array<Record<string, unknown>>
    name?: string
  }>
  samplers?: Array<Record<string, unknown>>
  textures?: Array<Record<string, unknown>>
}

type PrimitiveTarget = {
  meshIndex: number
  primitiveIndex: number
  positionAccessorIndex: number
  indicesAccessorIndex?: number
}

type BodyBounds = {
  minX: number
  maxX: number
  minY: number
  maxY: number
  minZ: number
  maxZ: number
}

type Point3 = {
  x: number
  y: number
  z: number
}

type FaceAnchors3d = {
  leftEye: Point3
  rightEye: Point3
  nose: Point3
  leftEar?: Point3
  rightEar?: Point3
  mouthLeft?: Point3
  mouthRight?: Point3
  chin?: Point3
  jawLeft?: Point3
  jawRight?: Point3
}

type FaceLiftVector = {
  axis: "x" | "z"
  direction: 1 | -1
}

type FaceSelection = {
  faceIndices: Uint16Array | Uint32Array
  faceVertexMask: Uint8Array
  faceBounds: BodyBounds
  bodyBounds: BodyBounds
  liftVector: FaceLiftVector
}

const GLB_MAGIC = "glTF"
const JSON_CHUNK_TYPE = 0x4e4f534a
const BIN_CHUNK_TYPE = 0x004e4942

const ACCESSOR_TYPE_COMPONENTS = {
  SCALAR: 1,
  VEC2: 2,
  VEC3: 3,
  VEC4: 4,
} as const

const COMPONENT_BYTES = {
  5121: 1,
  5123: 2,
  5125: 4,
  5126: 4,
} as const

function align4(value: number) {
  return (value + 3) & ~3
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message)
  }
}

function isHttpUrl(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === "http:" || url.protocol === "https:"
  } catch {
    return false
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

function maxIndexOf(values: ArrayLike<number>) {
  let max = 0

  for (let index = 0; index < values.length; index += 1) {
    max = Math.max(max, values[index] ?? 0)
  }

  return max
}

function point3FromUnknown(value: unknown) {
  const tuple =
    Array.isArray(value) && value.length >= 3
      ? { x: value[0], y: value[1], z: value[2] }
      : value && typeof value === "object"
        ? {
            x: (value as { x?: unknown }).x,
            y: (value as { y?: unknown }).y,
            z: (value as { z?: unknown }).z,
          }
        : undefined

  if (!tuple) return undefined

  const { x, y, z } = tuple
  if (typeof x !== "number" || !Number.isFinite(x)) return undefined
  if (typeof y !== "number" || !Number.isFinite(y)) return undefined
  if (typeof z !== "number" || !Number.isFinite(z)) return undefined
  return { x, y, z }
}

function point3FromNamedValue(named: Record<string, unknown>, aliases: string[]) {
  for (const alias of aliases) {
    const point = point3FromUnknown(named[alias])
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

function getNamedModelFaceAnchors3d(person: Record<string, unknown>) {
  const named =
    (person.keypoints_3d_by_name as Record<string, unknown> | undefined) ??
    (person.keypointsByName3d as Record<string, unknown> | undefined)

  if (!named || typeof named !== "object") return undefined

  const leftEye = point3FromNamedValue(named, ["left_eye", "leftEye"])
  const rightEye = point3FromNamedValue(named, ["right_eye", "rightEye"])
  const nose = point3FromNamedValue(named, ["nose", "nose_tip", "noseTip"])
  const leftEar = point3FromNamedValue(named, ["left_ear", "leftEar"])
  const rightEar = point3FromNamedValue(named, ["right_ear", "rightEar"])
  const mouthLeft = point3FromNamedValue(named, [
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
  const mouthRight = point3FromNamedValue(named, [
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
  const chin = point3FromNamedValue(named, ["chin", "chin_tip", "chinTip", "jaw_center", "jawCenter", "menton"])
  const jawLeft = point3FromNamedValue(named, ["jaw_left", "jawLeft", "left_jaw", "leftJaw", "left_jawline", "leftJawline"])
  const jawRight = point3FromNamedValue(named, ["jaw_right", "jawRight", "right_jaw", "rightJaw", "right_jawline", "rightJawline"])

  if (!leftEye || !rightEye || !nose) return undefined
  return { leftEye, rightEye, nose, leftEar, rightEar, mouthLeft, mouthRight, chin, jawLeft, jawRight }
}

function getIndexedModelFaceAnchors3d(person: Record<string, unknown>) {
  const keypoints3d = Array.isArray(person.keypoints_3d) ? person.keypoints_3d : undefined
  const pick = (index: number) => point3FromUnknown(keypoints3d?.[index])

  const nose = pick(0)
  const leftEye = pick(1)
  const rightEye = pick(2)
  const leftEar = pick(3)
  const rightEar = pick(4)

  if (!leftEye || !rightEye || !nose) return undefined
  return { leftEye, rightEye, nose, leftEar, rightEar }
}

function extractModelFaceAnchors3d(metadata?: unknown): FaceAnchors3d | undefined {
  const person = getPrimaryMetadataPerson(metadata)
  if (!person) return undefined

  return getNamedModelFaceAnchors3d(person) ?? getIndexedModelFaceAnchors3d(person)
}

function pointAxisValue(point: Point3, axis: "x" | "z") {
  return axis === "x" ? point.x : point.z
}

function typedArrayToBuffer(view: ArrayBufferView) {
  return Buffer.from(view.buffer, view.byteOffset, view.byteLength)
}

function computeBounds(positions: Float32Array, mask?: Uint8Array): BodyBounds {
  let minX = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  let minZ = Number.POSITIVE_INFINITY
  let maxZ = Number.NEGATIVE_INFINITY

  for (let index = 0; index < positions.length / 3; index += 1) {
    if (mask && !mask[index]) continue

    const offset = index * 3
    const x = positions[offset]
    const y = positions[offset + 1]
    const z = positions[offset + 2]

    minX = Math.min(minX, x)
    maxX = Math.max(maxX, x)
    minY = Math.min(minY, y)
    maxY = Math.max(maxY, y)
    minZ = Math.min(minZ, z)
    maxZ = Math.max(maxZ, z)
  }

  return { minX, maxX, minY, maxY, minZ, maxZ }
}

function parseGlb(buffer: Buffer) {
  assert(buffer.length >= 20, "Invalid GLB: file is too small")
  assert(buffer.toString("utf8", 0, 4) === GLB_MAGIC, "Invalid GLB header")

  const version = buffer.readUInt32LE(4)
  assert(version === 2, `Unsupported GLB version: ${version}`)

  let offset = 12
  const chunks: GlbChunk[] = []

  while (offset < buffer.length) {
    const length = buffer.readUInt32LE(offset)
    const type = buffer.readUInt32LE(offset + 4)
    const start = offset + 8
    const end = start + length
    chunks.push({
      length,
      type,
      data: buffer.subarray(start, end),
    })
    offset = end
  }

  const jsonChunk = chunks.find((chunk) => chunk.type === JSON_CHUNK_TYPE)
  const binChunk = chunks.find((chunk) => chunk.type === BIN_CHUNK_TYPE)
  assert(jsonChunk, "GLB is missing JSON chunk")
  assert(binChunk, "GLB is missing BIN chunk")

  const json = JSON.parse(jsonChunk.data.toString("utf8")) as GlbJson
  return {
    json,
    binChunk: binChunk.data,
  }
}

function buildGlb(json: GlbJson, binaryChunk: Buffer) {
  const rawJson = Buffer.from(JSON.stringify(json), "utf8")
  const jsonPadding = Buffer.alloc((4 - (rawJson.length % 4)) % 4, 0x20)
  const paddedJson = Buffer.concat([rawJson, jsonPadding])

  const binaryPadding = Buffer.alloc((4 - (binaryChunk.length % 4)) % 4)
  const paddedBinary = binaryPadding.length ? Buffer.concat([binaryChunk, binaryPadding]) : binaryChunk

  const totalLength = 12 + 8 + paddedJson.length + 8 + paddedBinary.length
  const header = Buffer.alloc(12)
  header.write(GLB_MAGIC, 0, "utf8")
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(totalLength, 8)

  const jsonHeader = Buffer.alloc(8)
  jsonHeader.writeUInt32LE(paddedJson.length, 0)
  jsonHeader.writeUInt32LE(JSON_CHUNK_TYPE, 4)

  const binaryHeader = Buffer.alloc(8)
  binaryHeader.writeUInt32LE(paddedBinary.length, 0)
  binaryHeader.writeUInt32LE(BIN_CHUNK_TYPE, 4)

  return Buffer.concat([header, jsonHeader, paddedJson, binaryHeader, paddedBinary])
}

function readAccessorData(json: GlbJson, binChunk: Buffer, accessorIndex: number) {
  const accessors = json.accessors ?? []
  const bufferViews = json.bufferViews ?? []
  const accessor = accessors[accessorIndex] as {
    bufferView?: number
    byteOffset?: number
    componentType: keyof typeof COMPONENT_BYTES
    count: number
    type: keyof typeof ACCESSOR_TYPE_COMPONENTS
  }

  assert(accessor, `Accessor ${accessorIndex} not found`)
  assert(accessor.bufferView !== undefined, `Accessor ${accessorIndex} has no bufferView`)

  const bufferView = bufferViews[accessor.bufferView] as {
    byteOffset?: number
    byteLength: number
    byteStride?: number
  }

  assert(bufferView, `BufferView ${accessor.bufferView} not found`)
  assert(!bufferView.byteStride, "Interleaved bufferViews are not supported in face bake pipeline")

  const componentByteLength = COMPONENT_BYTES[accessor.componentType]
  const componentCount = ACCESSOR_TYPE_COMPONENTS[accessor.type]
  const byteOffset = (bufferView.byteOffset ?? 0) + (accessor.byteOffset ?? 0)
  const itemCount = accessor.count * componentCount

  if (accessor.componentType === 5126) {
    return new Float32Array(binChunk.buffer, binChunk.byteOffset + byteOffset, itemCount)
  }

  if (accessor.componentType === 5125) {
    return new Uint32Array(binChunk.buffer, binChunk.byteOffset + byteOffset, itemCount)
  }

  if (accessor.componentType === 5123) {
    return new Uint16Array(binChunk.buffer, binChunk.byteOffset + byteOffset, itemCount)
  }

  if (accessor.componentType === 5121) {
    return new Uint8Array(binChunk.buffer, binChunk.byteOffset + byteOffset, itemCount)
  }

  throw new Error(
    `Unsupported accessor componentType ${accessor.componentType} (${componentByteLength} byte elements)`
  )
}

function findLargestBodyPrimitive(json: GlbJson): PrimitiveTarget {
  const meshes = json.meshes ?? []
  let winner: PrimitiveTarget | null = null
  let largestPositionCount = -1

  meshes.forEach((mesh, meshIndex) => {
    for (const [primitiveIndex, primitive] of (mesh.primitives ?? []).entries()) {
      const attributes = primitive.attributes as Record<string, number> | undefined
      const positionAccessorIndex = attributes?.POSITION
      if (positionAccessorIndex === undefined) continue

      const accessor = json.accessors?.[positionAccessorIndex] as { count?: number } | undefined
      const positionCount = accessor?.count ?? 0
      if (positionCount <= largestPositionCount) continue

      largestPositionCount = positionCount
      winner = {
        meshIndex,
        primitiveIndex,
        positionAccessorIndex,
        indicesAccessorIndex:
          typeof primitive.indices === "number" ? (primitive.indices as number) : undefined,
      }
    }
  })

  assert(winner, "Could not find a body mesh primitive to preprocess")
  return winner
}

function createSequentialIndices(vertexCount: number) {
  const IndexArray = vertexCount > 65_535 ? Uint32Array : Uint16Array
  const indices = new IndexArray(vertexCount)
  for (let index = 0; index < vertexCount; index += 1) {
    indices[index] = index
  }
  return indices
}

function selectFaceRegionFromMetadata(
  positions: Float32Array,
  indices: Uint32Array | Uint16Array,
  modelMetadata?: unknown
) {
  const anchors = extractModelFaceAnchors3d(modelMetadata)
  if (!anchors) {
    return undefined
  }

  const eyeCenter = {
    x: (anchors.leftEye.x + anchors.rightEye.x) / 2,
    y: (anchors.leftEye.y + anchors.rightEye.y) / 2,
    z: (anchors.leftEye.z + anchors.rightEye.z) / 2,
  }
  const horizontalNoseDelta = {
    x: anchors.nose.x - eyeCenter.x,
    z: anchors.nose.z - eyeCenter.z,
  }
  const frontAxis: FaceLiftVector["axis"] =
    Math.abs(horizontalNoseDelta.x) >= Math.abs(horizontalNoseDelta.z) ? "x" : "z"
  const rawFrontDelta = frontAxis === "x" ? horizontalNoseDelta.x : horizontalNoseDelta.z
  const frontDirection: FaceLiftVector["direction"] = rawFrontDelta >= 0 ? 1 : -1
  const sideAxis: FaceLiftVector["axis"] = frontAxis === "x" ? "z" : "x"

  const sideAndHeightAnchors = [
    anchors.leftEye,
    anchors.rightEye,
    anchors.nose,
    anchors.leftEar,
    anchors.rightEar,
    anchors.mouthLeft,
    anchors.mouthRight,
    anchors.chin,
    anchors.jawLeft,
    anchors.jawRight,
  ].filter((point): point is Point3 => Boolean(point))

  const frontAnchors = [
    anchors.leftEye,
    anchors.rightEye,
    anchors.nose,
    anchors.mouthLeft,
    anchors.mouthRight,
    anchors.chin,
    anchors.jawLeft,
    anchors.jawRight,
  ].filter((point): point is Point3 => Boolean(point))

  if (sideAndHeightAnchors.length < 3 || frontAnchors.length < 3) {
    return undefined
  }

  const yValues = sideAndHeightAnchors.map((point) => point.y)
  const minY = Math.min(...yValues)
  const maxY = Math.max(...yValues)
  const ySpan = Math.max(maxY - minY, Math.abs(anchors.leftEye.y - anchors.nose.y), 1e-4)

  const sideValues = sideAndHeightAnchors.map((point) => pointAxisValue(point, sideAxis))
  const sideMin = Math.min(...sideValues)
  const sideMax = Math.max(...sideValues)
  const sideSpan = Math.max(
    sideMax - sideMin,
    Math.abs(pointAxisValue(anchors.rightEye, sideAxis) - pointAxisValue(anchors.leftEye, sideAxis)),
    1e-4
  )

  const frontValues = frontAnchors.map((point) => pointAxisValue(point, frontAxis) * frontDirection)
  const frontMin = Math.min(...frontValues)
  const frontMax = Math.max(...frontValues)
  const frontSpan = Math.max(frontMax - frontMin, Math.abs(rawFrontDelta), 1e-4)

  const faceVertexMask = new Uint8Array(positions.length / 3)
  const selectedIndices: number[] = []
  const yMinThreshold = minY - ySpan * 0.28
  const yMaxThreshold = maxY + ySpan * 0.34
  const sideCenter = (sideMin + sideMax) / 2
  const sideHalfWidth = (sideMax - sideMin) / 2 + sideSpan * 0.22
  const frontThreshold = frontMin - frontSpan * 0.18

  for (let offset = 0; offset < indices.length; offset += 3) {
    const a = indices[offset]
    const b = indices[offset + 1]
    const c = indices[offset + 2]

    const ax = positions[a * 3]
    const ay = positions[a * 3 + 1]
    const az = positions[a * 3 + 2]
    const bx = positions[b * 3]
    const by = positions[b * 3 + 1]
    const bz = positions[b * 3 + 2]
    const cx = positions[c * 3]
    const cy = positions[c * 3 + 1]
    const cz = positions[c * 3 + 2]

    const centroidX = (ax + bx + cx) / 3
    const centroidY = (ay + by + cy) / 3
    const centroidZ = (az + bz + cz) / 3
    const centroidSide = sideAxis === "x" ? centroidX : centroidZ
    const centroidFront = (frontAxis === "x" ? centroidX : centroidZ) * frontDirection

    if (centroidY < yMinThreshold || centroidY > yMaxThreshold) continue
    if (Math.abs(centroidSide - sideCenter) > sideHalfWidth) continue
    if (centroidFront < frontThreshold) continue

    selectedIndices.push(a, b, c)
    faceVertexMask[a] = 1
    faceVertexMask[b] = 1
    faceVertexMask[c] = 1
  }

  if (selectedIndices.length === 0) {
    return undefined
  }

  const maxSelectedIndex = maxIndexOf(selectedIndices)
  const FaceIndexArray = maxSelectedIndex > 65_535 ? Uint32Array : Uint16Array

  return {
    faceIndices: FaceIndexArray.from(selectedIndices),
    faceVertexMask,
    faceBounds: computeBounds(positions, faceVertexMask),
    bodyBounds: computeBounds(positions),
    liftVector: {
      axis: frontAxis,
      direction: frontDirection,
    },
  }
}

function selectFaceRegionWithHeuristic(positions: Float32Array, indices: Uint32Array | Uint16Array): FaceSelection {
  const bodyBounds = computeBounds(positions)
  const bodyHeight = bodyBounds.maxY - bodyBounds.minY
  const headYThreshold = bodyBounds.minY + bodyHeight * 0.86

  const headMask = new Uint8Array(positions.length / 3)
  for (let index = 0; index < positions.length / 3; index += 1) {
    if (positions[index * 3 + 1] >= headYThreshold) {
      headMask[index] = 1
    }
  }

  const headBounds = computeBounds(positions, headMask)
  const headDepth = headBounds.maxZ - headBounds.minZ
  const headWidth = headBounds.maxX - headBounds.minX
  const headCenterX = (headBounds.minX + headBounds.maxX) / 2
  const faceZThreshold = headBounds.maxZ - headDepth * 0.45
  const faceHalfWidth = headWidth * 0.25

  const selectedIndices: number[] = []
  const faceVertexMask = new Uint8Array(positions.length / 3)

  for (let offset = 0; offset < indices.length; offset += 3) {
    const a = indices[offset]
    const b = indices[offset + 1]
    const c = indices[offset + 2]

    const ax = positions[a * 3]
    const ay = positions[a * 3 + 1]
    const az = positions[a * 3 + 2]
    const bx = positions[b * 3]
    const by = positions[b * 3 + 1]
    const bz = positions[b * 3 + 2]
    const cx = positions[c * 3]
    const cy = positions[c * 3 + 1]
    const cz = positions[c * 3 + 2]

    const centroidX = (ax + bx + cx) / 3
    const centroidY = (ay + by + cy) / 3
    const centroidZ = (az + bz + cz) / 3

    if (centroidY < headYThreshold) continue
    if (centroidZ < faceZThreshold) continue
    if (Math.abs(centroidX - headCenterX) > faceHalfWidth) continue

    selectedIndices.push(a, b, c)
    faceVertexMask[a] = 1
    faceVertexMask[b] = 1
    faceVertexMask[c] = 1
  }

  assert(selectedIndices.length > 0, "Could not isolate a face region on the body mesh")
  const maxSelectedIndex = maxIndexOf(selectedIndices)
  const FaceIndexArray = maxSelectedIndex > 65_535 ? Uint32Array : Uint16Array

  return {
    faceIndices: FaceIndexArray.from(selectedIndices),
    faceVertexMask,
    faceBounds: computeBounds(positions, faceVertexMask),
    bodyBounds,
    liftVector: {
      axis: "z",
      direction: 1,
    },
  }
}

function selectFaceRegion(
  positions: Float32Array,
  indices: Uint32Array | Uint16Array,
  modelMetadata?: unknown
): FaceSelection {
  return selectFaceRegionFromMetadata(positions, indices, modelMetadata) ?? selectFaceRegionWithHeuristic(positions, indices)
}

function computeBarycentricCoordinates(point: Point, triangle: [Point, Point, Point]) {
  const [a, b, c] = triangle
  const denominator =
    (b.y - c.y) * (a.x - c.x) +
    (c.x - b.x) * (a.y - c.y)

  if (Math.abs(denominator) < 1e-8) {
    return null
  }

  const alpha =
    ((b.y - c.y) * (point.x - c.x) +
      (c.x - b.x) * (point.y - c.y)) /
    denominator
  const beta =
    ((c.y - a.y) * (point.x - c.x) +
      (a.x - c.x) * (point.y - c.y)) /
    denominator
  const gamma = 1 - alpha - beta

  return { alpha, beta, gamma }
}

function createFeatureGuidedFaceUvAccessorData(
  positions: Float32Array,
  faceVertexMask: Uint8Array,
  modelMetadata: unknown
) {
  const targets = extractModelFaceWarpTargets(modelMetadata)
  if (!targets) {
    return undefined
  }

  const pointSet = buildFaceWarpPointSet(targets)
  const destinationUvs = pointSet.destinationPoints.map((point) => ({
    x: clamp(point.x / FACE_WARP_OUTPUT_SIZE, 0, 1),
    y: clamp(1 - point.y / FACE_WARP_OUTPUT_SIZE, 0, 1),
  }))
  const uvData = new Float32Array((positions.length / 3) * 2)
  const width = Math.max(pointSet.sourceBounds.right - pointSet.sourceBounds.left, 1e-6)
  const height = Math.max(pointSet.sourceBounds.bottom - pointSet.sourceBounds.top, 1e-6)

  for (let index = 0; index < positions.length / 3; index += 1) {
    if (!faceVertexMask[index]) continue

    const positionOffset = index * 3
    const uvOffset = index * 2
    const projectedPoint = {
      x: positions[positionOffset],
      y: pointSet.normalizeY(positions[positionOffset + 1]),
    }

    let mappedUv: Point | undefined

    for (const triangle of FACE_WARP_TRIANGLES) {
      const barycentric = computeBarycentricCoordinates(projectedPoint, [
        pointSet.sourcePoints[triangle[0]],
        pointSet.sourcePoints[triangle[1]],
        pointSet.sourcePoints[triangle[2]],
      ])

      if (!barycentric) continue

      const epsilon = 1e-4
      if (
        barycentric.alpha < -epsilon ||
        barycentric.beta < -epsilon ||
        barycentric.gamma < -epsilon
      ) {
        continue
      }

      const destinationA = destinationUvs[triangle[0]]
      const destinationB = destinationUvs[triangle[1]]
      const destinationC = destinationUvs[triangle[2]]
      mappedUv = {
        x:
          destinationA.x * barycentric.alpha +
          destinationB.x * barycentric.beta +
          destinationC.x * barycentric.gamma,
        y:
          destinationA.y * barycentric.alpha +
          destinationB.y * barycentric.beta +
          destinationC.y * barycentric.gamma,
      }
      break
    }

    if (!mappedUv) {
      mappedUv = {
        x: clamp((projectedPoint.x - pointSet.sourceBounds.left) / width, 0, 1),
        y: clamp(1 - (projectedPoint.y - pointSet.sourceBounds.top) / height, 0, 1),
      }
    }

    uvData[uvOffset] = mappedUv.x
    uvData[uvOffset + 1] = mappedUv.y
  }

  return uvData
}

function createFaceUvAccessorData(
  positions: Float32Array,
  faceVertexMask: Uint8Array,
  faceBounds: BodyBounds,
  modelMetadata?: unknown
) {
  const guidedUvData = modelMetadata
    ? createFeatureGuidedFaceUvAccessorData(positions, faceVertexMask, modelMetadata)
    : undefined

  if (guidedUvData) {
    return guidedUvData
  }

  const uvData = new Float32Array((positions.length / 3) * 2)
  const width = Math.max(faceBounds.maxX - faceBounds.minX, 1e-6)
  const height = Math.max(faceBounds.maxY - faceBounds.minY, 1e-6)

  for (let index = 0; index < positions.length / 3; index += 1) {
    if (!faceVertexMask[index]) continue

    const positionOffset = index * 3
    const uvOffset = index * 2
    const x = positions[positionOffset]
    const y = positions[positionOffset + 1]

    uvData[uvOffset] = clamp((x - faceBounds.minX) / width, 0, 1)
    uvData[uvOffset + 1] = clamp(1 - (y - faceBounds.minY) / height, 0, 1)
  }

  return uvData
}

function createLiftedFacePositions(
  positions: Float32Array,
  faceVertexMask: Uint8Array,
  bodyBounds: BodyBounds,
  liftVector: FaceLiftVector
) {
  const lifted = new Float32Array(positions)
  const axisExtent =
    liftVector.axis === "x" ? bodyBounds.maxX - bodyBounds.minX : bodyBounds.maxZ - bodyBounds.minZ
  const axisOffset = Math.max(axisExtent * 0.008, 0.0035)
  const componentIndex = liftVector.axis === "x" ? 0 : 2

  for (let index = 0; index < faceVertexMask.length; index += 1) {
    if (!faceVertexMask[index]) continue
    lifted[index * 3 + componentIndex] += axisOffset * liftVector.direction
  }

  return lifted
}

function computeMinMax(values: Float32Array, componentSize: 2 | 3) {
  const min = Array(componentSize).fill(Number.POSITIVE_INFINITY)
  const max = Array(componentSize).fill(Number.NEGATIVE_INFINITY)

  for (let index = 0; index < values.length; index += componentSize) {
    for (let component = 0; component < componentSize; component += 1) {
      const value = values[index + component]
      min[component] = Math.min(min[component], value)
      max[component] = Math.max(max[component], value)
    }
  }

  return { min, max }
}

async function createFaceTexturePng(faceImageDataUrl: string, options?: { prewarped?: boolean }) {
  const parsedFace = parseDataUrl(faceImageDataUrl)
  assert(parsedFace, "Invalid face image data URL")

  const sourceBuffer = Buffer.from(parsedFace.data, "base64")
  const textureSize = 1024

  if (options?.prewarped) {
    return sharp(sourceBuffer)
      .rotate()
      .resize(textureSize, textureSize, {
        fit: "contain",
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .png()
      .toBuffer()
  }

  const ellipseMask = Buffer.from(
    `<svg width="${textureSize}" height="${textureSize}" viewBox="0 0 ${textureSize} ${textureSize}" xmlns="http://www.w3.org/2000/svg">
      <rect width="${textureSize}" height="${textureSize}" fill="black"/>
      <ellipse cx="${textureSize / 2}" cy="${textureSize * 0.48}" rx="${textureSize * 0.28}" ry="${textureSize * 0.36}" fill="white"/>
    </svg>`
  )

  return sharp(sourceBuffer)
    .rotate()
    .resize(textureSize, textureSize, {
      fit: "cover",
      position: sharp.strategy.attention,
    })
    .composite([{ input: ellipseMask, blend: "dest-in" }])
    .png()
    .toBuffer()
}

async function downloadModelBuffer(modelUrl: string) {
  assert(isHttpUrl(modelUrl), "modelUrl must be a public http(s) URL")

  const response = await fetch(modelUrl, {
    cache: "no-store",
  })

  if (!response.ok) {
    throw new Error(`Failed to download body model (${response.status})`)
  }

  const arrayBuffer = await response.arrayBuffer()
  return Buffer.from(arrayBuffer)
}

function appendChunk(
  parts: Buffer[],
  json: GlbJson,
  currentLength: number,
  data: Buffer
) {
  const alignedOffset = align4(currentLength)
  const paddingLength = alignedOffset - currentLength

  if (paddingLength > 0) {
    parts.push(Buffer.alloc(paddingLength))
  }

  const byteOffset = alignedOffset
  parts.push(data)

  ;(json.bufferViews ??= []).push({
    buffer: 0,
    byteOffset,
    byteLength: data.length,
  })

  return {
    byteOffset,
    nextLength: byteOffset + data.length,
    bufferViewIndex: (json.bufferViews ?? []).length - 1,
  }
}

export async function bakeFaceTexturedBodyModel(params: {
  modelUrl: string
  faceImageDataUrl: string
  faceImagePrewarped?: boolean
  modelMetadata?: unknown
}) {
  const [modelBuffer, faceTextureBuffer] = await Promise.all([
    downloadModelBuffer(params.modelUrl),
    createFaceTexturePng(params.faceImageDataUrl, { prewarped: params.faceImagePrewarped }),
  ])

  const { json, binChunk } = parseGlb(modelBuffer)
  const target = findLargestBodyPrimitive(json)
  const positions = readAccessorData(json, binChunk, target.positionAccessorIndex) as Float32Array
  const sourceIndices = target.indicesAccessorIndex !== undefined
    ? readAccessorData(json, binChunk, target.indicesAccessorIndex)
    : createSequentialIndices(positions.length / 3)

  const indices =
    sourceIndices instanceof Uint16Array || sourceIndices instanceof Uint32Array
      ? sourceIndices
      : Uint32Array.from(sourceIndices)

  const faceSelection = selectFaceRegion(positions, indices, params.modelMetadata)
  const bakedPositions = createLiftedFacePositions(
    positions,
    faceSelection.faceVertexMask,
    faceSelection.bodyBounds,
    faceSelection.liftVector
  )
  const uvData = createFaceUvAccessorData(
    positions,
    faceSelection.faceVertexMask,
    faceSelection.faceBounds,
    params.modelMetadata
  )

  const { min: positionMin, max: positionMax } = computeMinMax(bakedPositions, 3)
  const uvExtents = computeMinMax(uvData, 2)

  const buffers = [binChunk]
  let binaryLength = binChunk.length

  const bakedPositionsChunk = appendChunk(buffers, json, binaryLength, typedArrayToBuffer(bakedPositions))
  binaryLength = bakedPositionsChunk.nextLength

  const bakedUvChunk = appendChunk(buffers, json, binaryLength, typedArrayToBuffer(uvData))
  binaryLength = bakedUvChunk.nextLength

  const faceIndicesChunk = appendChunk(buffers, json, binaryLength, typedArrayToBuffer(faceSelection.faceIndices))
  binaryLength = faceIndicesChunk.nextLength

  const faceTextureChunk = appendChunk(buffers, json, binaryLength, faceTextureBuffer)
  binaryLength = faceTextureChunk.nextLength

  ;(json.accessors ??= []).push({
    bufferView: bakedPositionsChunk.bufferViewIndex,
    componentType: 5126,
    count: bakedPositions.length / 3,
    type: "VEC3",
    min: positionMin,
    max: positionMax,
  })
  const bakedPositionAccessorIndex = json.accessors.length - 1

  json.accessors.push({
    bufferView: bakedUvChunk.bufferViewIndex,
    componentType: 5126,
    count: uvData.length / 2,
    type: "VEC2",
    min: uvExtents.min,
    max: uvExtents.max,
  })
  const bakedUvAccessorIndex = json.accessors.length - 1

  json.accessors.push({
    bufferView: faceIndicesChunk.bufferViewIndex,
    componentType: faceSelection.faceIndices instanceof Uint32Array ? 5125 : 5123,
    count: faceSelection.faceIndices.length,
    type: "SCALAR",
    min: [0],
    max: [maxIndexOf(faceSelection.faceIndices)],
  })
  const faceIndicesAccessorIndex = json.accessors.length - 1

  ;(json.samplers ??= []).push({
    magFilter: 9729,
    minFilter: 9729,
    wrapS: 33071,
    wrapT: 33071,
  })
  const samplerIndex = json.samplers.length - 1

  ;(json.images ??= []).push({
    bufferView: faceTextureChunk.bufferViewIndex,
    mimeType: "image/png",
    name: "baked-face-texture",
  })
  const imageIndex = json.images.length - 1

  ;(json.textures ??= []).push({
    sampler: samplerIndex,
    source: imageIndex,
    name: "baked-face-texture",
  })
  const textureIndex = json.textures.length - 1

  ;(json.materials ??= []).push({
    name: "baked-face-material",
    alphaMode: "BLEND",
    doubleSided: true,
    extensions: {
      KHR_materials_unlit: {},
    },
    pbrMetallicRoughness: {
      baseColorFactor: [1, 1, 1, 1],
      metallicFactor: 0,
      roughnessFactor: 1,
      baseColorTexture: {
        index: textureIndex,
      },
    },
  })
  const materialIndex = json.materials.length - 1

  const targetMesh = json.meshes?.[target.meshIndex]
  assert(targetMesh?.primitives, "Body mesh primitives are missing")
  const sourcePrimitive = targetMesh.primitives[target.primitiveIndex] as {
    attributes?: Record<string, number>
  }
  const inheritedAttributes = { ...(sourcePrimitive.attributes ?? {}) }

  delete inheritedAttributes.POSITION
  delete inheritedAttributes.TEXCOORD_0

  targetMesh.primitives.push({
    attributes: {
      ...inheritedAttributes,
      POSITION: bakedPositionAccessorIndex,
      TEXCOORD_0: bakedUvAccessorIndex,
    },
    indices: faceIndicesAccessorIndex,
    material: materialIndex,
    mode: 4,
  })

  if (!(json.extensionsUsed ?? []).includes("KHR_materials_unlit")) {
    json.extensionsUsed = [...(json.extensionsUsed ?? []), "KHR_materials_unlit"]
  }

  ;(json.buffers ??= [{ byteLength: 0 }])
  json.buffers[0] = {
    ...(json.buffers[0] ?? {}),
    byteLength: binaryLength,
  }

  return buildGlb(json, Buffer.concat(buffers))
}
