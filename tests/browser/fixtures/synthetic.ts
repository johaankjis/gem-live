import { deflateSync } from "node:zlib"
import type { Page } from "@playwright/test"

/**
 * Synthetic, dependency-free fixture helpers for the Gem Live Phase 1 browser
 * regression suite. Everything here is generated locally so the tests never
 * touch real provider credentials, network assets, or tracked binary fixtures.
 */

export const CLOSET_STATE_STORAGE_KEY = "closet-copilot-state-v1"
export const LIVE_CAPTURE_STORAGE_KEY = "closet-copilot-live-captures-v1"

/** Seed guard so a one-time localStorage seed is not re-applied over UI changes on reload. */
const SEED_GUARD_KEY = "__gem_live_seed_applied"

// ---------------------------------------------------------------------------
// CRC32 + PNG (tiny synthetic raster image)
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i += 1) {
    let c = i
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

function crc32(buf: Buffer): number {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length, 0)
  const typeBuf = Buffer.from(type, "ascii")
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([length, typeBuf, data, crc])
}

/** Build a tiny valid RGB PNG entirely in memory (no external assets). */
export function createSyntheticPng(
  width = 8,
  height = 8,
  rgb: [number, number, number] = [96, 132, 214]
): Buffer {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // color type: truecolor RGB
  ihdr[10] = 0 // compression
  ihdr[11] = 0 // filter
  ihdr[12] = 0 // interlace

  const rowStride = 1 + width * 3
  const raw = Buffer.alloc(rowStride * height)
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * rowStride
    raw[rowStart] = 0 // filter: none
    for (let x = 0; x < width; x += 1) {
      const px = rowStart + 1 + x * 3
      raw[px] = rgb[0]
      raw[px + 1] = rgb[1]
      raw[px + 2] = rgb[2]
    }
  }

  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ])
}

// ---------------------------------------------------------------------------
// Minimal glTF-Binary (GLB) so the <model-viewer> can reach a "ready" state
// ---------------------------------------------------------------------------

function padTo4(buf: Buffer, fill: number): Buffer {
  const remainder = buf.length % 4
  if (remainder === 0) return buf
  return Buffer.concat([buf, Buffer.alloc(4 - remainder, fill)])
}

/**
 * Build a minimal, valid GLB containing a single triangle. Enough structure
 * for three.js / @google/model-viewer to parse and fire a "load" event so the
 * wardrobe stage viewer can report `data-viewer-state="ready"`.
 */
export function createSyntheticGlb(): Buffer {
  const positions = Buffer.from(
    new Float32Array([-1, -1, 0, 1, -1, 0, 0, 1, 0]).buffer
  ) // 36 bytes

  const gltf = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 4 }] }],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126, // FLOAT
        count: 3,
        type: "VEC3",
        min: [-1, -1, 0],
        max: [1, 1, 0],
      },
    ],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: positions.length }],
    buffers: [{ byteLength: positions.length }],
  }

  const jsonBuf = padTo4(Buffer.from(JSON.stringify(gltf), "utf8"), 0x20)
  const binBuf = padTo4(positions, 0x00)

  const header = Buffer.alloc(12)
  header.write("glTF", 0, "ascii")
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(12 + 8 + jsonBuf.length + 8 + binBuf.length, 8)

  const jsonChunk = Buffer.alloc(8)
  jsonChunk.writeUInt32LE(jsonBuf.length, 0)
  jsonChunk.write("JSON", 4, "ascii")

  const binChunk = Buffer.alloc(8)
  binChunk.writeUInt32LE(binBuf.length, 0)
  binChunk.writeUInt32LE(0x004e4942, 4) // "BIN\0"

  return Buffer.concat([header, jsonChunk, jsonBuf, binChunk, binBuf])
}

export function toDataUrl(buffer: Buffer, mimeType: string): string {
  return `data:${mimeType};base64,${buffer.toString("base64")}`
}

export function syntheticPngDataUrl(): string {
  return toDataUrl(createSyntheticPng(), "image/png")
}

export function syntheticGlbDataUrl(): string {
  return toDataUrl(createSyntheticGlb(), "model/gltf-binary")
}

// ---------------------------------------------------------------------------
// Synthetic closet records (shape-compatible with lib/data.ts)
// ---------------------------------------------------------------------------

export type SyntheticClothingItem = {
  id: string
  name: string
  category: string
  colors: string[]
  material: string
  warmth: number
  formality: number
  tags: string[]
  wearCount: number
  lastWorn: string
  image: string
  sourceImage?: { kind: "data-url" | "remote-url"; url: string }
  model3d?: {
    provider: "tripo"
    status: "not_requested" | "queued" | "processing" | "ready" | "failed" | "blocked"
    taskId?: string
    modelUrl?: string
    thumbnailUrl?: string
    previewUrl?: string
    error?: string
    requestedAt?: string
    completedAt?: string
  }
  createdAt?: string
  season: "Summer" | "Winter" | "All"
}

export type SyntheticOutfit = {
  id: string
  name: string
  items: string[]
  tags: string[]
  occasion: string
  season: string
  lastWorn?: string
}

export function syntheticClothingItem(
  id: string,
  name: string,
  category: string,
  overrides: Partial<SyntheticClothingItem> = {}
): SyntheticClothingItem {
  return {
    id,
    name,
    category,
    colors: ["navy"],
    material: "cotton",
    warmth: 4,
    formality: 4,
    tags: [],
    wearCount: 0,
    lastWorn: "2025-01-01",
    image: syntheticPngDataUrl(),
    season: "All",
    createdAt: "2025-01-01",
    ...overrides,
  }
}

/**
 * Seed the app's local closet state once, before the first navigation, using
 * an init script guarded by sessionStorage. The guard prevents the seed from
 * being re-applied over UI-created changes when a test reloads the page.
 */
export async function seedClosetState(
  page: Page,
  state: { items?: SyntheticClothingItem[]; outfits?: SyntheticOutfit[] }
): Promise<void> {
  const payload = JSON.stringify({
    items: state.items ?? [],
    outfits: state.outfits ?? [],
    updatedAt: new Date().toISOString(),
  })

  await page.addInitScript(
    ([storageKey, data, guardKey]) => {
      try {
        const store = window.sessionStorage
        if (store.getItem(guardKey) === "1") return
        window.localStorage.setItem(storageKey, data)
        store.setItem(guardKey, "1")
      } catch {
        // Storage may be unavailable; tests will surface the failure.
      }
    },
    [CLOSET_STATE_STORAGE_KEY, payload, SEED_GUARD_KEY] as const
  )
}

/** Read the persisted closet state straight from localStorage for assertions. */
export async function readClosetState(page: Page): Promise<{
  items: SyntheticClothingItem[]
  outfits: SyntheticOutfit[]
} | null> {
  const raw = await page.evaluate((key) => window.localStorage.getItem(key), CLOSET_STATE_STORAGE_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw)
    return { items: parsed.items ?? [], outfits: parsed.outfits ?? [] }
  } catch {
    return null
  }
}
